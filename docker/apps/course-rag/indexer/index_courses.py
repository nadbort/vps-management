#!/usr/bin/env python3
"""Indexa los .srt de /mnt/gdrive/Learning en Qdrant para el sistema RAG de cursos."""
import os
import re
import sys
import uuid
import glob
import json
import urllib.request
import urllib.parse

LEARNING_DIR = os.environ.get("LEARNING_DIR", "/mnt/gdrive/Learning")
QDRANT_URL = os.environ.get("QDRANT_URL", "http://qdrant:6333")
COLLECTION = os.environ.get("QDRANT_COLLECTION", "course_transcripts")
OPENROUTER_API_KEY = os.environ["OPENROUTER_API_KEY"]
EMBED_MODEL = os.environ.get("EMBED_MODEL", "openai/text-embedding-3-small")
JELLYFIN_URL = os.environ.get("JELLYFIN_URL", "http://jellyfin:8096")
JELLYFIN_TOKEN = os.environ["JELLYFIN_TOKEN"]
JELLYFIN_PUBLIC_BASE = os.environ.get("JELLYFIN_PUBLIC_BASE", "https://nadtube.testingnad.space")
CHUNK_SECONDS = float(os.environ.get("CHUNK_SECONDS", "20"))
CHUNK_MAX_WORDS = int(os.environ.get("CHUNK_MAX_WORDS", "90"))
CHUNK_OVERLAP_CUES = int(os.environ.get("CHUNK_OVERLAP_CUES", "1"))
EMBED_BATCH = 50
NAMESPACE = uuid.UUID("6f6a1e2a-8f2b-4b7c-9c8d-2a1f7e3b9d10")

VIDEO_EXTS = (".mp4", ".mkv", ".webm", ".avi", ".mov")


def http_json(url, data=None, headers=None, method=None):
    headers = headers or {}
    body = json.dumps(data).encode("utf-8") if data is not None else None
    if body is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=120) as resp:
        return json.loads(resp.read().decode("utf-8"))


def timecode_to_seconds(tc):
    h, m, s_ms = tc.split(":")
    s, ms = s_ms.split(",")
    return int(h) * 3600 + int(m) * 60 + int(s) + int(ms) / 1000.0


def parse_srt(path):
    for enc in ("utf-8-sig", "utf-8", "latin-1"):
        try:
            with open(path, "r", encoding=enc) as f:
                raw = f.read()
            break
        except UnicodeDecodeError:
            continue
    else:
        raise RuntimeError(f"No se pudo decodificar {path}")

    blocks = re.split(r"\n\s*\n", raw.strip())
    cues = []
    time_re = re.compile(r"(\d{2}:\d{2}:\d{2},\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2},\d{3})")
    for block in blocks:
        lines = [l for l in block.strip().splitlines() if l.strip()]
        if not lines:
            continue
        time_line_idx = None
        for i, line in enumerate(lines):
            if time_re.search(line):
                time_line_idx = i
                break
        if time_line_idx is None:
            continue
        m = time_re.search(lines[time_line_idx])
        start = timecode_to_seconds(m.group(1))
        end = timecode_to_seconds(m.group(2))
        text = " ".join(lines[time_line_idx + 1:]).strip()
        text = re.sub(r"<[^>]+>", "", text)
        text = re.sub(r"\s+", " ", text)
        if text:
            cues.append((start, end, text))
    return cues


def chunk_cues(cues, overlap_cues=None):
    """Agrupa cues en chunks cortos. Cada chunk nuevo arranca con las ultimas
    `overlap_cues` del chunk anterior como contexto (pero el timestamp guardado
    es el del primer cue *nuevo*, no el del solape, para no desviar el link).

    Devuelve tuplas (chunk_start, chunk_text, cue_list) donde cue_list conserva
    el timestamp individual de cada linea (start, text) — esto permite despues,
    al momento de responder, ubicar el segundo EXACTO donde aparece un termino
    en vez de solo el inicio del chunk."""
    if overlap_cues is None:
        overlap_cues = CHUNK_OVERLAP_CUES
    chunks = []
    current = []  # lista de cues (start, end, text)
    chunk_start = None
    for cue in cues:
        start, end, text = cue
        if chunk_start is None:
            chunk_start = start
        current.append(cue)
        duration = end - chunk_start
        words = sum(len(c[2].split()) for c in current)
        if duration >= CHUNK_SECONDS or words >= CHUNK_MAX_WORDS:
            chunk_text = " ".join(c[2] for c in current)
            cue_list = [{"start": c[0], "text": c[2]} for c in current]
            chunks.append((chunk_start, chunk_text, cue_list))
            current = current[-overlap_cues:] if overlap_cues else []
            chunk_start = None
    if current:
        chunk_text = " ".join(c[2] for c in current)
        cue_list = [{"start": c[0], "text": c[2]} for c in current]
        start_fallback = chunk_start if chunk_start is not None else current[0][0]
        chunks.append((start_fallback, chunk_text, cue_list))
    return chunks


def parse_episode_meta(basename):
    m = re.match(r"S(\d+)E(\d+)\s*-\s*(.+)", basename)
    if m:
        return int(m.group(1)), int(m.group(2)), m.group(3)
    return None, None, basename


def build_jellyfin_index():
    url = (
        f"{JELLYFIN_URL}/Items?Recursive=true&IncludeItemTypes=Episode"
        f"&Fields=Path&api_key={urllib.parse.quote(JELLYFIN_TOKEN)}"
    )
    data = http_json(url)
    index = {}
    for item in data.get("Items", []):
        path = item.get("Path", "")
        if not path:
            continue
        base = os.path.splitext(os.path.basename(path))[0]
        index[base] = item["Id"]
    return index


def find_video_for_srt(srt_path):
    base = os.path.splitext(srt_path)[0]
    for ext in VIDEO_EXTS:
        candidate = base + ext
        if os.path.exists(candidate):
            return os.path.basename(candidate)
    return None


def embed_batch(texts):
    resp = http_json(
        "https://openrouter.ai/api/v1/embeddings",
        data={"model": EMBED_MODEL, "input": texts},
        headers={"Authorization": f"Bearer {OPENROUTER_API_KEY}"},
    )
    return [item["embedding"] for item in sorted(resp["data"], key=lambda d: d["index"])]


def upsert_points(points):
    http_json(
        f"{QDRANT_URL}/collections/{COLLECTION}/points?wait=true",
        data={"points": points},
        method="PUT",
    )


def main():
    print(f"Buscando .srt en {LEARNING_DIR} ...")
    srt_files = sorted(glob.glob(os.path.join(LEARNING_DIR, "**", "*.srt"), recursive=True))
    print(f"Encontrados {len(srt_files)} archivos .srt")

    print("Consultando Jellyfin para mapear items...")
    jellyfin_index = build_jellyfin_index()
    print(f"Jellyfin tiene {len(jellyfin_index)} episodios indexados")

    total_chunks = 0
    total_videos = 0
    skipped = []

    for srt_path in srt_files:
        rel = os.path.relpath(srt_path, LEARNING_DIR)
        parts = rel.split(os.sep)
        course = parts[0]
        video_filename = find_video_for_srt(srt_path)
        if not video_filename:
            skipped.append((rel, "sin video correspondiente"))
            continue

        video_base = os.path.splitext(video_filename)[0]
        jellyfin_item_id = jellyfin_index.get(video_base)
        if not jellyfin_item_id:
            skipped.append((rel, "sin item de Jellyfin"))
            continue

        season, episode, title = parse_episode_meta(video_base)

        cues = parse_srt(srt_path)
        if not cues:
            skipped.append((rel, "srt vacio o sin cues"))
            continue
        chunks = chunk_cues(cues)

        points = []
        texts = [t for _, t, _ in chunks]
        for batch_start in range(0, len(texts), EMBED_BATCH):
            batch_texts = texts[batch_start: batch_start + EMBED_BATCH]
            vectors = embed_batch(batch_texts)
            for i, vector in enumerate(vectors):
                idx = batch_start + i
                start_seconds, text, cue_list = chunks[idx]
                point_id = str(uuid.uuid5(NAMESPACE, f"{course}|{video_base}|{idx}"))
                jellyfin_link = (
                    f"{JELLYFIN_PUBLIC_BASE}/web/index.html#!/video"
                    f"?id={jellyfin_item_id}&startPositionTicks={int(start_seconds * 10_000_000)}"
                )
                points.append({
                    "id": point_id,
                    "vector": vector,
                    "payload": {
                        "course": course,
                        "video_filename": video_filename,
                        "episode_title": title,
                        "season": season,
                        "episode": episode,
                        "start_seconds": start_seconds,
                        "text": text,
                        "cues": cue_list,
                        "jellyfin_item_id": jellyfin_item_id,
                        "jellyfin_link": jellyfin_link,
                    },
                })

        if points:
            upsert_points(points)
            total_chunks += len(points)
            total_videos += 1
            print(f"  OK  {rel} -> {len(points)} chunks")

    print()
    print(f"Listo. Videos indexados: {total_videos}. Chunks totales: {total_chunks}.")
    if skipped:
        print(f"Omitidos ({len(skipped)}):")
        for rel, reason in skipped:
            print(f"  - {rel}: {reason}")


if __name__ == "__main__":
    main()
