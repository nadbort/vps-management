#!/usr/bin/env python3
import json
import mimetypes
import os
import sys
import urllib.error
import urllib.request
import uuid

API_URL = "https://openrouter.ai/api/v1/audio/transcriptions"
MODEL = "openai/whisper-1"


def build_multipart_body(file_path: str, model: str) -> tuple[bytes, str]:
    boundary = uuid.uuid4().hex
    filename = os.path.basename(file_path) or "audio"
    content_type = mimetypes.guess_type(filename)[0] or "application/octet-stream"

    with open(file_path, "rb") as f:
        file_bytes = f.read()

    parts = []
    parts.append(
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="model"\r\n\r\n'
        f"{model}\r\n".encode("utf-8")
    )
    parts.append(
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
        f"Content-Type: {content_type}\r\n\r\n".encode("utf-8")
    )
    parts.append(file_bytes)
    parts.append(f"\r\n--{boundary}--\r\n".encode("utf-8"))

    body = b"".join(parts)
    return body, boundary


def main() -> int:
    input_path, output_path = sys.argv[1], sys.argv[2]

    api_key = os.environ.get("OPENROUTER_API_KEY", "")
    if not api_key:
        print("OPENROUTER_API_KEY not set in environment", file=sys.stderr)
        return 1

    body, boundary = build_multipart_body(input_path, MODEL)

    req = urllib.request.Request(
        API_URL,
        data=body,
        method="POST",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            result = json.loads(resp.read())
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        print(f"OpenRouter STT request failed: HTTP {exc.code} - {detail}", file=sys.stderr)
        return 1
    except urllib.error.URLError as exc:
        print(f"OpenRouter STT request failed: {exc}", file=sys.stderr)
        return 1

    text = (result.get("text") or "").strip()
    with open(output_path, "w", encoding="utf-8") as f:
        f.write(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
