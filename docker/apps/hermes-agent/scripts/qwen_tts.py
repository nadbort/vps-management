#!/usr/bin/env python3
import json
import os
import re
import sys
import urllib.error
import urllib.request

API_URL = "https://openrouter.ai/api/v1/audio/speech"
DEFAULT_MODEL = "qwen/qwen-audio-3.0-tts-flash"
DEFAULT_VOICE = "loongjohn"

# Pre-pass que condensa el texto ANTES de mandarlo al modelo de TTS (que se
# cobra por caracter/token de audio, mucho mas caro que un modelo de texto
# barato). El objetivo no es acortar por acortar: es que la voz sea directa
# y puntual mientras el mensaje de texto en el chat se manda completo, sin tocar.
CONDENSE_API_URL = "https://openrouter.ai/api/v1/chat/completions"
CONDENSE_MODEL = "qwen/qwen3-8b"
CONDENSE_SKIP_BELOW_CHARS = 220  # ya es breve; no vale la pena otra llamada
CONDENSE_SYSTEM_PROMPT = (
    "Vas a preparar un texto para ser leido en voz alta por un mayordomo "
    "formal que trata de usted. Reescribe el mensaje del usuario en el "
    "mismo idioma, mismo tono formal, pero reducelo a 1-3 frases cortas y "
    "directas con la idea esencial -- nada de listas, rodeos ni relleno. "
    "Responde solo con el texto final a leer, sin comillas ni comentarios."
)
_WRAPPING_QUOTES = re.compile(r'^["\'“”‘’]+|["\'“”‘’]+$')

# Markdown that reads badly aloud (bold/italic/code/links/headers/lists).
_MD_CODE_BLOCK = re.compile(r"```.*?```", re.DOTALL)
_MD_INLINE_CODE = re.compile(r"`([^`]+)`")
_MD_LINK = re.compile(r"\[([^\]]+)\]\([^)]+\)")
_MD_BOLD = re.compile(r"\*\*(.+?)\*\*")
_MD_ITALIC = re.compile(r"(?<!\*)\*(?!\*)(.+?)\*(?!\*)")
_MD_HEADER = re.compile(r"^#{1,6}\s*", re.MULTILINE)
_MD_LIST = re.compile(r"^[ \t]*[-*+]\s+", re.MULTILINE)

# @menciones estilo Telegram/Discord (@usuario) -- se eliminan por completo;
# un @ suelto que sobreviva (p.ej. en un correo) se lee como "arroba".
_MENTION = re.compile(r"(?<!\w)@\w+")

# Emojis y pictogramas (rangos Unicode habituales) + selectores de variacion
# y zero-width-joiner, que rompen el fonemizador y salen leidos como texto.
_EMOJI = re.compile(
    "["
    "\U0001F1E6-\U0001F1FF"
    "\U0001F300-\U0001FAFF"
    "\U00002600-\U000027BF"
    "\U0001F000-\U0001F0FF"
    "\U00002B00-\U00002BFF"
    "\U0000FE0F"
    "\U0000200D"
    "]+",
    flags=re.UNICODE,
)


def clean_text_for_tts(text: str) -> str:
    text = _MD_CODE_BLOCK.sub(" ", text)
    text = _MD_LINK.sub(r"\1", text)
    text = _MD_BOLD.sub(r"\1", text)
    text = _MD_ITALIC.sub(r"\1", text)
    text = _MD_INLINE_CODE.sub(r"\1", text)
    text = _MD_HEADER.sub("", text)
    text = _MD_LIST.sub("", text)
    text = _MENTION.sub("", text)
    text = text.replace("@", " arroba ")
    text = _EMOJI.sub("", text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def condense_for_speech(text: str, api_key: str) -> str:
    if len(text) <= CONDENSE_SKIP_BELOW_CHARS:
        return text

    body = json.dumps({
        "model": CONDENSE_MODEL,
        "messages": [
            {"role": "system", "content": CONDENSE_SYSTEM_PROMPT},
            {"role": "user", "content": text},
        ],
        "temperature": 0.3,
        "max_tokens": 200,
    }).encode("utf-8")

    req = urllib.request.Request(
        CONDENSE_API_URL,
        data=body,
        method="POST",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read())
        condensed = data["choices"][0]["message"]["content"].strip()
        condensed = _WRAPPING_QUOTES.sub("", condensed).strip()
    except Exception as exc:
        print(f"TTS condensation failed, using full text: {exc}", file=sys.stderr)
        return text

    return condensed or text


def main() -> int:
    input_path, output_path = sys.argv[1], sys.argv[2]
    voice = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] else DEFAULT_VOICE

    api_key = os.environ.get("OPENROUTER_API_KEY", "")
    if not api_key:
        print("OPENROUTER_API_KEY not set in environment", file=sys.stderr)
        return 1

    raw_text = open(input_path, encoding="utf-8").read()
    text = clean_text_for_tts(raw_text)
    if not text:
        print("Nothing left to speak after cleaning TTS text", file=sys.stderr)
        return 1

    text = condense_for_speech(text, api_key)

    body = json.dumps({
        "model": DEFAULT_MODEL,
        "input": text,
        "voice": voice,
        "response_format": "mp3",
    }).encode("utf-8")

    req = urllib.request.Request(
        API_URL,
        data=body,
        method="POST",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            audio = resp.read()
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        print(f"OpenRouter TTS request failed: HTTP {exc.code} - {detail}", file=sys.stderr)
        return 1
    except urllib.error.URLError as exc:
        print(f"OpenRouter TTS request failed: {exc}", file=sys.stderr)
        return 1

    with open(output_path, "wb") as f:
        f.write(audio)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
