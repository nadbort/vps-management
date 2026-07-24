#!/bin/sh
# ============================================================================
# Arranque de gbrain como servidor MCP HTTP.
#  1. Inicializa el brain (PGLite + embeddings vía OpenRouter) SOLO la primera vez
#     — el volumen /root/.gbrain persiste, así que en reinicios no se re-inicializa.
#  2. Levanta el MCP HTTP server en 127.0.0.1:<GBRAIN_PORT> (loopback, no internet).
# ============================================================================
set -e
export PATH="/root/.bun/bin:$PATH"

PORT="${GBRAIN_PORT:-3131}"
BRAIN_DIR="${HOME}/.gbrain"
EMBED_MODEL="${GBRAIN_EMBED_MODEL:-openrouter:openai/text-embedding-3-small}"

if [ -z "$OPENROUTER_API_KEY" ]; then
  echo "[entrypoint] ERROR: falta OPENROUTER_API_KEY (embeddings + síntesis). Revisa el .env." >&2
  exit 1
fi

# Limpieza de lock stale de PGLite. gbrain registra en `.gbrain-lock` el PID del
# proceso que abrió la DB; su chequeo de "sigue vivo" ve el PID recordado y, como
# dentro de un contenedor el PID 1 SIEMPRE existe, cree que otra instancia la tiene
# y se niega a arrancar tras un reinicio no-limpio (crash-loop). En este diseño de
# UN solo contenedor nunca hay un holder legítimo concurrente, así que borrar el
# lock al arrancar es seguro y hace el reinicio robusto.
if [ -e "$BRAIN_DIR/brain.pglite/.gbrain-lock" ]; then
  echo "[entrypoint] Limpiando lock stale de PGLite..."
  rm -rf "$BRAIN_DIR/brain.pglite/.gbrain-lock" 2>/dev/null || true
fi

if [ ! -d "$BRAIN_DIR/brain.pglite" ]; then
  echo "[entrypoint] Brain no encontrado — inicializando (PGLite + $EMBED_MODEL)..."
  gbrain init --pglite --embedding-model "$EMBED_MODEL"
else
  echo "[entrypoint] Brain existente en $BRAIN_DIR — omito init."
fi

echo "[entrypoint] MCP HTTP server → http://127.0.0.1:${PORT}/mcp"
exec gbrain serve --http --port "$PORT" --public-url "http://127.0.0.1:${PORT}"
