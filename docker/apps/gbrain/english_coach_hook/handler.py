import json
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path

import httpx
import yaml
from mcp import ClientSession
from mcp.client.streamable_http import streamablehttp_client

HERMES_HOME = Path("/opt/data")
LOG_FILE = Path(__file__).parent / "activity.log"

GBRAIN_URL = "http://127.0.0.1:3131/mcp"
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
CLASSIFIER_MODEL = "openai/gpt-4o-mini"

TAXONOMY = {
    "tiempo_verbal", "preposicion", "articulo", "orden_palabras",
    "concordancia", "colocacion", "falso_amigo", "calco_espanol",
    "registro", "forma_de_palabra",
}

PLATFORMS_WITH_CHAT_DELIVERY = {"telegram", "discord", "slack", "whatsapp", "signal", "teams", "google_chat"}

_EN_WORDS = {
    "the", "is", "are", "you", "and", "to", "of", "that", "this", "have", "has",
    "with", "for", "on", "be", "was", "were", "will", "would", "can", "could",
    "should", "not", "in", "at", "from", "about", "what", "when", "where", "how",
    "why", "which", "who", "there", "their", "they", "he", "she", "we", "need",
    "want", "like", "good", "today", "tomorrow", "yesterday", "i'm", "don't",
    "doesn't", "it's", "my", "your", "please", "thanks", "hello", "hi",
}
_ES_WORDS = {
    "que", "de", "la", "el", "en", "un", "una", "es", "para", "con", "no", "se",
    "su", "por", "mas", "como", "los", "las", "del", "al", "le", "lo", "mi",
    "tu", "esta", "este", "fue", "era", "sera", "puede", "cuando", "donde",
    "porque", "quien", "ellos", "ella", "nosotros", "necesito", "quiero",
    "hoy", "manana", "ayer", "senor", "gracias", "hola",
}


def _log(msg: str) -> None:
    try:
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(f"{datetime.now(timezone.utc).isoformat()} {msg}\n")
    except Exception:
        pass


def looks_english(text: str) -> bool:
    words = re.findall(r"[a-zA-Z']+", text.lower())
    if len(words) < 3:
        return False
    en = sum(1 for w in words if w in _EN_WORDS)
    es = sum(1 for w in words if w in _ES_WORDS)
    return en >= 2 and en > es


def _read_env_file(path: Path) -> dict:
    values = {}
    try:
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, _, v = line.partition("=")
            values[k.strip()] = v.strip().strip('"').strip("'")
    except FileNotFoundError:
        pass
    return values


def _get_credentials() -> dict:
    env = _read_env_file(HERMES_HOME / ".env")
    config = {}
    try:
        config = yaml.safe_load((HERMES_HOME / "config.yaml").read_text(encoding="utf-8")) or {}
    except FileNotFoundError:
        pass
    gbrain_auth = (
        config.get("mcp_servers", {})
        .get("gbrain", {})
        .get("headers", {})
        .get("Authorization", "")
    )
    gbrain_token = gbrain_auth.replace("Bearer ", "").strip()
    return {
        "openrouter_api_key": env.get("OPENROUTER_API_KEY", ""),
        "telegram_bot_token": env.get("TELEGRAM_BOT_TOKEN", ""),
        "gbrain_token": gbrain_token,
    }


def _extract_text(raw_message) -> str:
    if isinstance(raw_message, dict):
        return str(raw_message.get("text") or raw_message.get("content") or "")
    return str(raw_message or "")


async def classify_english(text: str, api_key: str) -> dict:
    system = (
        "Eres un clasificador estricto de errores de ingles para un "
        "hispanohablante que esta aprendiendo. Se te da un mensaje. "
        "Determina: word_count (entero, contando las palabras del mensaje) y "
        "una lista 'errors' con TODOS los errores de gramatica/vocabulario/"
        "estructura que encuentres (no omitas ninguno), cada uno con: "
        "original_fragment, correction, category (EXACTAMENTE uno de: "
        "tiempo_verbal, preposicion, articulo, orden_palabras, concordancia, "
        "colocacion, falso_amigo, calco_espanol, registro, forma_de_palabra), "
        "explanation (una linea, en espanol). Si el mensaje no tiene ningun "
        "error, errors debe ser una lista vacia []. Nunca inventes una "
        "categoria fuera de la lista dada. Responde SOLO con JSON valido: "
        '{"word_count": <int>, "errors": [...]}'
    )
    async with httpx.AsyncClient(timeout=30) as client:
        resp = await client.post(
            OPENROUTER_URL,
            headers={"Authorization": f"Bearer {api_key}"},
            json={
                "model": CLASSIFIER_MODEL,
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": text},
                ],
                "response_format": {"type": "json_object"},
                "temperature": 0,
            },
        )
        resp.raise_for_status()
        data = resp.json()
        raw = data["choices"][0]["message"]["content"]
        result = json.loads(raw)
        result["errors"] = [e for e in result.get("errors", []) if e.get("category") in TAXONOMY]
        return result


def _page_content(frontmatter: dict, body: str) -> str:
    fm = yaml.safe_dump(frontmatter, allow_unicode=True, default_flow_style=False, sort_keys=False)
    return f"---\n{fm}---\n\n{body}\n"


async def capture_to_gbrain(text: str, classification: dict, gbrain_token: str) -> list[dict]:
    now = datetime.now()
    ts = now.strftime("%Y-%m-%d-%H%M%S")
    suffix = uuid.uuid4().hex[:4]
    entry_slug = f"ingles/entradas/{ts}-{suffix}"
    date_str = now.strftime("%Y-%m-%d")

    entry_content = _page_content(
        {
            "type": "english_entry",
            "title": f"Entrada de ingles {ts}",
            "date": date_str,
            "modalidad": "texto",
            "palabras": classification.get("word_count", len(text.split())),
        },
        text,
    )

    async with streamablehttp_client(GBRAIN_URL, headers={"Authorization": f"Bearer {gbrain_token}"}) as (read, write, _):
        async with ClientSession(read, write) as session:
            await session.initialize()
            await session.call_tool("put_page", {"slug": entry_slug, "content": entry_content})
            await session.call_tool("add_tag", {"slug": entry_slug, "tag": "ingles"})

            captured_errors = []
            for i, err in enumerate(classification.get("errors", []), start=1):
                error_slug = f"ingles/errores/{ts}-{suffix}-{i:02d}"
                categoria = err.get("category")
                body = (
                    f"**Original:** \"{err.get('original_fragment', '')}\"\n\n"
                    f"**Correccion:** \"{err.get('correction', '')}\"\n\n"
                    f"**Explicacion:** {err.get('explanation', '')}"
                )
                error_content = _page_content(
                    {
                        "type": "english_error",
                        "title": f"Error de ingles ({categoria}) {ts}",
                        "date": date_str,
                        "categoria": categoria,
                    },
                    body,
                )
                await session.call_tool("put_page", {"slug": error_slug, "content": error_content})
                await session.call_tool("add_tag", {"slug": error_slug, "tag": "ingles"})
                await session.call_tool("add_tag", {"slug": error_slug, "tag": f"ingles-{categoria}"})
                await session.call_tool("add_link", {"from": error_slug, "to": entry_slug, "link_type": "derived_from"})
                captured_errors.append(err)

    return captured_errors


async def send_telegram_correction(chat_id: str, errors: list[dict], bot_token: str) -> None:
    if not errors or not bot_token or not chat_id:
        return
    shown = errors[:3]
    lines = ["English note, senor:"]
    for e in shown:
        lines.append(f"- \"{e.get('original_fragment', '')}\" -> \"{e.get('correction', '')}\"")
    if len(errors) > len(shown):
        lines.append(f"(+{len(errors) - len(shown)} more, saved for your weekly review)")
    text = "\n".join(lines)
    async with httpx.AsyncClient(timeout=15) as client:
        await client.post(
            f"https://api.telegram.org/bot{bot_token}/sendMessage",
            json={"chat_id": chat_id, "text": text},
        )


async def handle(event_type: str, context: dict):
    try:
        platform = context.get("platform")
        if platform not in PLATFORMS_WITH_CHAT_DELIVERY:
            return

        text = _extract_text(context.get("message")).strip()
        if not text or not looks_english(text):
            return

        creds = _get_credentials()
        if not creds["openrouter_api_key"] or not creds["gbrain_token"]:
            _log("skip: missing credentials")
            return

        classification = await classify_english(text, creds["openrouter_api_key"])
        errors = await capture_to_gbrain(text, classification, creds["gbrain_token"])
        _log(f"captured entry, {len(errors)} errors, platform={platform}")

        if platform == "telegram":
            await send_telegram_correction(context.get("user_id"), errors, creds["telegram_bot_token"])
    except Exception as exc:
        _log(f"error: {exc!r}")
