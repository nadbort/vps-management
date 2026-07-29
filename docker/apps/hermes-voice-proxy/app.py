#!/usr/bin/env python3
"""
Proxy de voz para la app de escritorio de Hermes.

No implementa NADA de TTS/STT por su cuenta: ejecuta los mismos scripts que ya
usa el gateway de Hermes para Telegram (`/scripts/grok_tts.py`,
`/scripts/openrouter_stt.py`, montados read-only desde `/root/.hermes/scripts`).
Eso garantiza que la voz de la app sea byte-a-byte la misma que la de Telegram:
mismo modelo, misma voz, misma condensacion previa. Si se cambia el TTS de
Telegram, este proxy hereda el cambio sin tocar nada.

La OPENROUTER_API_KEY nunca sale del VPS — la app de escritorio solo habla con
este proxy, y solo por el tunel SSH (liga 127.0.0.1).
"""
import asyncio
import os
import secrets
import sys
import tempfile
from pathlib import Path

from aiohttp import web

SCRIPTS_DIR = Path(os.environ.get("SCRIPTS_DIR", "/scripts"))
TTS_SCRIPT = SCRIPTS_DIR / os.environ.get("TTS_SCRIPT_NAME", "grok_tts.py")
STT_SCRIPT = SCRIPTS_DIR / os.environ.get("STT_SCRIPT_NAME", "openrouter_stt.py")

# Voz por defecto: la misma que `tts.providers.grok.voice` en config.yaml.
DEFAULT_VOICE = os.environ.get("TTS_VOICE", "leo")

# Mismo secreto que el API server de Hermes: la app de escritorio guarda una
# sola credencial y ambos servicios viven detras del mismo tunel SSH.
API_KEY = os.environ.get("API_SERVER_KEY", "")

# El TTS puede encadenar dos llamadas de red (condensar + sintetizar); el STT
# sube el audio completo. Margenes acordes a `timeout:` en config.yaml.
TTS_TIMEOUT = int(os.environ.get("TTS_TIMEOUT", "120"))
STT_TIMEOUT = int(os.environ.get("STT_TIMEOUT", "180"))

MAX_UPLOAD_BYTES = int(os.environ.get("MAX_UPLOAD_BYTES", str(25 * 1024 * 1024)))
MAX_TEXT_CHARS = int(os.environ.get("MAX_TEXT_CHARS", "4000"))


def _unauthorized() -> web.Response:
    return web.json_response({"error": "unauthorized"}, status=401)


def _check_auth(request: web.Request):
    """Bearer token en tiempo constante. Sin key configurada, se rechaza todo.

    Devuelve None si la peticion es valida, o la Response de error si no.
    ⚠️ Los llamadores DEBEN comprobar `is not None`: `web.Response` implementa
    `__len__` (0 en una respuesta sin preparar) y no `__bool__`, asi que
    `if auth_err:` es SIEMPRE falso y se salta la autenticacion entera.
    """
    if not API_KEY:
        return web.json_response(
            {"error": "server misconfigured: API_SERVER_KEY not set"}, status=503
        )
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        return _unauthorized()
    if not secrets.compare_digest(header[7:].strip(), API_KEY):
        return _unauthorized()
    return None


async def _run_script(script: Path, args: list[str], timeout: int) -> tuple[int, str]:
    """Ejecuta un script de Hermes heredando el entorno (OPENROUTER_API_KEY)."""
    proc = await asyncio.create_subprocess_exec(
        sys.executable,
        str(script),
        *args,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        _, stderr = await asyncio.wait_for(proc.communicate(), timeout=timeout)
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        return 1, f"timeout tras {timeout}s"
    return proc.returncode or 0, stderr.decode("utf-8", errors="replace").strip()


async def handle_health(request: web.Request) -> web.Response:
    """Sin auth a proposito: la app lo usa para saber si el tunel esta arriba."""
    return web.json_response(
        {
            "status": "ok",
            "tts_script": TTS_SCRIPT.name,
            "tts_script_present": TTS_SCRIPT.is_file(),
            "stt_script": STT_SCRIPT.name,
            "stt_script_present": STT_SCRIPT.is_file(),
            "voice": DEFAULT_VOICE,
        }
    )


async def handle_tts(request: web.Request) -> web.Response:
    """POST /tts  {"text": "...", "voice": "leo"}  ->  audio/mpeg"""
    auth_err = _check_auth(request)
    if auth_err is not None:
        return auth_err

    try:
        body = await request.json()
    except Exception:
        return web.json_response({"error": "invalid JSON body"}, status=400)

    text = (body.get("text") or "").strip()
    if not text:
        return web.json_response({"error": "missing 'text'"}, status=400)
    if len(text) > MAX_TEXT_CHARS:
        # Mismo tope que `max_text_length` en config.yaml.
        text = text[:MAX_TEXT_CHARS]

    voice = (body.get("voice") or DEFAULT_VOICE).strip()
    if not voice.replace("_", "").replace("-", "").replace(".", "").isalnum():
        return web.json_response({"error": "invalid 'voice'"}, status=400)

    if not TTS_SCRIPT.is_file():
        return web.json_response(
            {"error": f"TTS script no encontrado: {TTS_SCRIPT}"}, status=503
        )

    with tempfile.TemporaryDirectory() as tmp:
        in_path = Path(tmp) / "in.txt"
        out_path = Path(tmp) / "out.mp3"
        in_path.write_text(text, encoding="utf-8")

        code, stderr = await _run_script(
            TTS_SCRIPT, [str(in_path), str(out_path), voice], TTS_TIMEOUT
        )
        if code != 0 or not out_path.is_file() or out_path.stat().st_size == 0:
            return web.json_response(
                {"error": "TTS fallo", "detail": stderr or "sin salida"}, status=502
            )
        audio = out_path.read_bytes()

    return web.Response(
        body=audio,
        content_type="audio/mpeg",
        headers={"Cache-Control": "no-store"},
    )


async def handle_stt(request: web.Request) -> web.Response:
    """POST /stt  (multipart, campo 'file')  ->  {"text": "..."}"""
    auth_err = _check_auth(request)
    if auth_err is not None:
        return auth_err

    if not STT_SCRIPT.is_file():
        return web.json_response(
            {"error": f"STT script no encontrado: {STT_SCRIPT}"}, status=503
        )

    try:
        reader = await request.multipart()
    except Exception:
        return web.json_response({"error": "se esperaba multipart/form-data"}, status=400)

    field = await reader.next()
    while field is not None and field.name != "file":
        field = await reader.next()
    if field is None:
        return web.json_response({"error": "falta el campo 'file'"}, status=400)

    # La extension importa: openrouter_stt.py deduce el Content-Type del nombre.
    raw_name = (field.filename or "audio.webm").strip()
    suffix = Path(raw_name).suffix.lower()
    if suffix not in {".webm", ".ogg", ".oga", ".mp3", ".m4a", ".wav", ".mp4", ".mpga"}:
        suffix = ".webm"

    with tempfile.TemporaryDirectory() as tmp:
        in_path = Path(tmp) / f"audio{suffix}"
        out_path = Path(tmp) / "out.txt"

        size = 0
        with open(in_path, "wb") as fh:
            while True:
                chunk = await field.read_chunk()
                if not chunk:
                    break
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    return web.json_response({"error": "audio demasiado grande"}, status=413)
                fh.write(chunk)

        if size == 0:
            return web.json_response({"error": "audio vacio"}, status=400)

        code, stderr = await _run_script(
            STT_SCRIPT, [str(in_path), str(out_path)], STT_TIMEOUT
        )
        if code != 0 or not out_path.is_file():
            return web.json_response(
                {"error": "STT fallo", "detail": stderr or "sin salida"}, status=502
            )
        text = out_path.read_text(encoding="utf-8").strip()

    return web.json_response({"text": text, "bytes": size})


def main() -> None:
    app = web.Application(client_max_size=MAX_UPLOAD_BYTES + 1024 * 1024)
    app.router.add_get("/health", handle_health)
    app.router.add_post("/tts", handle_tts)
    app.router.add_post("/stt", handle_stt)

    host = os.environ.get("VOICE_PROXY_HOST", "127.0.0.1")
    port = int(os.environ.get("VOICE_PROXY_PORT", "9121"))
    print(f"[voice-proxy] escuchando en http://{host}:{port}", flush=True)
    print(f"[voice-proxy] TTS -> {TTS_SCRIPT} (voz {DEFAULT_VOICE})", flush=True)
    print(f"[voice-proxy] STT -> {STT_SCRIPT}", flush=True)
    web.run_app(app, host=host, port=port, print=None)


if __name__ == "__main__":
    main()
