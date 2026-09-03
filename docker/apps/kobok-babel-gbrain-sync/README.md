# Kobok Babel → gbrain sync

Script de infraestructura (no un "app" con contenedor propio, no vendoreado
en ningún repo de app) que sincroniza las notas de lectura reales de la
cuenta `diegovisualcom@gmail.com` en Kobok Babel hacia gbrain, avisándole al
agente Hermes (que ya tiene la conexión MCP a gbrain) cada vez que una nota
se crea, edita o borra — Hermes decide con su propio criterio cómo
archivar/actualizar/borrar cada una en gbrain, esto no es un mapeo mecánico
nota→página.

- **Estado**: ✅ corriendo desde 2026-09-03.
- **Carpeta en el VPS**: `/root/kobok-babel-gbrain-sync` (`sync.py` +
  `state.json` + `sync.log`).
- **Trigger**: cron, cada 10 min —
  `*/10 * * * * /usr/bin/python3 /root/kobok-babel-gbrain-sync/sync.py >> /root/kobok-babel-gbrain-sync/sync.log 2>&1`
  (`crontab -l` de root).
- **Solo lee** de Kobok Babel: `docker exec` de solo lectura contra
  `insforge-postgres-1` (mismo patrón/nivel de confianza que
  `/root/insforge/backup.sh`, ver `docker/apps/insforge/README.md`). Solo
  filtra `highlights.note` no vacío — no sincroniza resaltados que son
  solo una cita marcada sin nota propia del usuario.
- **Avisa a Hermes** por su API server local (`http://127.0.0.1:<API_SERVER_PORT>/v1/responses`,
  típicamente 9120) — la API key se lee de `~/.hermes/.env`
  (`API_SERVER_KEY`) en cada corrida, nunca se copia ni se loguea. Cada
  aviso es una llamada independiente (sin `conversation` compartida — se
  probó con una y Hermes rompía pasados ~24 mensajes de historial
  acumulado); la continuidad real la da gbrain como memoria persistente, no
  el historial de chat.
- **Estado incremental**: `state.json` en esta misma carpeta —
  `{highlight_id: fila tal como estaba la última vez que se avisó a Hermes
  con éxito}`. Se guarda después de CADA evento confirmado (no solo al
  final), así una corrida cortada a mitad de camino no pierde lo ya
  sincronizado ni lo reprocesa.
- **Lock**: `.sync.lock` (`flock` no bloqueante) — si una corrida sigue en
  pie a los 10 min, la siguiente sale sin hacer nada en vez de solaparse.
- **Logs**: `sync.log` en esta carpeta, sin rotación configurada todavía.

## Dependencia de infra

Requiere `insforge-postgres-1` corriendo (ver
`docker/apps/insforge/README.md`) y Hermes con su API server habilitado
(ver `docker/apps/hermes-agent/README.md`). Si cualquiera de los dos está
caído, el cron falla silenciosamente hacia `sync.log` (no hay alerta
configurada) hasta la corrida en que ambos vuelvan a estar arriba — no
pierde eventos porque el diff se hace contra el estado real de Postgres en
cada corrida, no contra un stream de eventos.
