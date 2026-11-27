# Estado actual del VPS

> **Esta es la fuente de verdad.** Actualiza este archivo cada vez que instales,
> cambies o elimines algo en el servidor. Si algo aquí no coincide con lo que ves al
> conectarte (`docker ps -a`), confía en el servidor y corrige este archivo.

Última auditoría: **2026-09-16**

## Aplicaciones corriendo en Docker

| App | Carpeta en VPS | Puertos | Dominio | Estado | Notas |
|---|---|---|---|---|---|
| n8n | `/root/n8n-docker` | 5678 | `n8n.testingnad.space` (vía NPM) | Corriendo (preexistente) | Ver [`docker/apps/n8n/README.md`](../docker/apps/n8n/README.md) |
| Nginx Proxy Manager | `/root/npm-docker` | 80, 81, 443 | — (es el proxy) | Corriendo (preexistente) | Ver [`docker/apps/nginx-proxy-manager/README.md`](../docker/apps/nginx-proxy-manager/README.md) |
| Hermes Agent | `/root/hermes-agent` | host network; dashboard en `127.0.0.1:9119`, API server en `127.0.0.1:9120` (ambos loopback) | — | Corriendo, Telegram conectado. Modelo `deepseek-v4-flash` vía API directa de DeepSeek (migrado de `opencode-go` el 2026-09-03). API server habilitado para la app de escritorio | Ver [`docker/apps/hermes-agent/README.md`](../docker/apps/hermes-agent/README.md) |
| gbrain (MCP) | `/root/gbrain-docker` | `127.0.0.1:3131` (loopback) | — | Corriendo. Segundo cerebro de Hermes (PGLite + embeddings). Lo consumen Hermes, Codex CLI y el coach de inglés | Ver [`docker/apps/gbrain/README.md`](../docker/apps/gbrain/README.md) |
| Hermes voice-proxy | `/root/hermes-voice-proxy` | `127.0.0.1:9121` (loopback) | — | Corriendo. TTS/STT para la app de escritorio; ejecuta los mismos scripts que usa Telegram | Ver [`docker/apps/hermes-voice-proxy/README.md`](../docker/apps/hermes-voice-proxy/README.md) |
| Jellyfin | `/root/jellyfin-docker` | `127.0.0.1:8096` (proxeado por NPM) | `nadtube.testingnad.space` (HTTPS) | Corriendo; lee cursos de Google Drive; accesible públicamente con login | Ver [`docker/apps/jellyfin/README.md`](../docker/apps/jellyfin/README.md) |
| Qdrant | `/root/qdrant-docker` | `127.0.0.1:6333` | — (interno, solo n8n le habla) | Corriendo; base vectorial del sistema RAG de cursos | Ver [`docker/apps/course-rag/README.md`](../docker/apps/course-rag/README.md) |
| Course RAG (indexador) | `/root/course-rag/indexer` | — (contenedor on-demand, no queda corriendo) | — | Indexa `.srt` → Qdrant. Se corre manualmente (`docker compose run --rm indexer`) | Ver [`docker/apps/course-rag/README.md`](../docker/apps/course-rag/README.md) |
| Course RAG (chat) | Workflow de n8n `Buscador de Cursos (RAG)` | vía n8n (5678/webhook) | `n8n.testingnad.space/webhook/...` | Corriendo, publicado y probado end-to-end. **Sin autenticación** (pendiente) | Ver [`docker/apps/course-rag/README.md`](../docker/apps/course-rag/README.md) |
| In-Apps Builder | `/root/inapps-builder-docker` | ninguno (aislado; solo `npm-docker_default`) | `inapps.testingnad.space` (HTTPS, Let's Encrypt) | Corriendo. Constructor visual (React SPA) de in-apps Braze tipo Raspa y Gana; sin backend, todo en localStorage del navegador | Ver [`docker/apps/inapps-builder/README.md`](../docker/apps/inapps-builder/README.md) |
| In-Apps Builder (staging manual) | `/root/inapps-builder-test` | `8091` (directo al host) | — (IP:puerto) | Corriendo. Contenedor levantado a mano, no gestionado por docker-compose | Ver el apéndice de [`docker/apps/inapps-builder/ADDING_INAPP_TYPES.md`](../docker/apps/inapps-builder/ADDING_INAPP_TYPES.md) |
| Email Builder (staging) | `/root/email-builder-test` | `8092` (directo al host) | — (IP:puerto) | Corriendo (agregado 2026-08-06). Constructor visual (React SPA) de mails Rappi sobre el design system `jarvis-mail-system`; sin backend. Repo de contenido y repo de código son 2 clones git separados anidados (`app/` dentro del de contenido) — un hook `post-merge` reconstruye y redeploya el contenedor automáticamente cada vez que se hace `git pull` en el repo de contenido | Ver [`docker/apps/email-builder/README.md`](../docker/apps/email-builder/README.md) |
| InsForge (compartida) | `/root/insforge` | `127.0.0.1:5430/5432/7133` (loopback), 7130-7131 solo interno | `api-babel.testingnad.space` (vía NPM, HTTPS) | Corriendo (desplegado 2026-09-02). Backend self-hosted compartido (Postgres+PostgREST+Auth+Storage); primer consumidor es Kobok Babel, pensado para colgar más proyectos. Backup diario 3am por cron a `gdrive-backup:`, restore ya ensayado | Ver [`docker/apps/insforge/README.md`](../docker/apps/insforge/README.md) |
| Kobok Babel | `/root/kobok-babel` | ninguno (aislado; solo `insforge_default` + `npm-docker_default`) | `babel.testingnad.space` (vía NPM, HTTPS) | Corriendo (desplegado 2026-09-02). App de lectura asistida multi-idioma (Next.js), reemplazo moderno de Lute v3; usa InsForge compartido como backend | Ver [`docker/apps/kobok-babel/README.md`](../docker/apps/kobok-babel/README.md) |
| Kobok Babel → gbrain sync | `/root/kobok-babel-gbrain-sync` | — (script, sin puerto) | — | Corriendo (agregado 2026-09-03). Cron cada 10 min: sincroniza notas de lectura de Kobok Babel hacia gbrain vía Hermes | Ver [`docker/apps/kobok-babel-gbrain-sync/README.md`](../docker/apps/kobok-babel-gbrain-sync/README.md) |
| Kobok Lector | `/root/kobok-lector` | ninguno (aislado; solo `insforge_default` + `npm-docker_default`) | `lector.testingnad.space` (vía NPM, HTTPS) | Corriendo y público (desplegado 2026-09-08). Lector de obras complejas en español (filosofía/historia/sagas) con memoria de contexto de 3 niveles (Global/Universo/Libro) y lookup enciclopédico vía OpenRouter (DeepSeek + `:online`); fork de Kobok Babel, usa InsForge compartido con tablas propias `lector_*` | Ver [`docker/apps/kobok-lector/README.md`](../docker/apps/kobok-lector/README.md) |
| Nad-Budget | `/root/nad-budget` (CI) · `/root/dev/nad-budget` (código) | ninguno (aislado; `insforge_default` + `npm-docker_default`) | `budget.testingnad.space` (vía NPM, HTTPS) | Desplegado 2026-10-02 (contenedor `nad-budget-web`, deploy por push a `master`). Presupuesto personal con bot de Telegram + LLM; usa InsForge compartida con tablas `budget_*` | Ver [`docker/apps/nad-budget/README.md`](../docker/apps/nad-budget/README.md) |
| MEDICAI InsForge (dedicada) | `/root/medicai-insforge` | ninguno (aislado; solo `npm-docker_default`) | `api-medicai.testingnad.space` (vía NPM, HTTPS) | Corriendo y público (desplegado 2026-09-16). Instancia InsForge DEDICADA a MEDICAI (no comparte con `/root/insforge`); commit fijado a `246416b1` por un bug real de empaquetado en HEAD de upstream (`csv-parse` faltante en la imagen) | Ver [`docker/apps/medicai-insforge/README.md`](../docker/apps/medicai-insforge/README.md) |
| MEDICAI | `/root/medicai` | ninguno (aislado; solo `npm-docker_default` + `medicai-insforge_default`) | `medicai.testingnad.space` (vía NPM, HTTPS) | Corriendo y público (desplegado 2026-09-16), andamiaje inicial Next.js sin funcionalidad de producto todavía; `/api/health` verificado end-to-end en producción (`https://medicai.testingnad.space/api/health` → `{"status":"ok","insforge":"ok"}`) | Ver [`docker/apps/medicai/README.md`](../docker/apps/medicai/README.md) |
| NadPlay | `/root/nadplay` | ninguno (aislado; `npm-docker_default` + `insforge_default`) | `play.testingnad.space` (vía NPM, HTTPS) | Corriendo (2026-11-05). Clon de YouTube sobre `/mnt/gdrive`: subidas a `NADTUBE/Learning/Subidas`, títulos, miniaturas, playlists y cursos con lecciones en SQLite propio; login con cuenta de InsForge | Ver [`docker/apps/nadplay/README.md`](../docker/apps/nadplay/README.md) |
| KV Factory | `/root/kv-factory` (`app/` = clon de `nadbort/kv-factory`) | ninguno (`kv-factory` en `npm-docker_default`, interno 8787) | `kv-factory.testingnad.space` (NPM proxy host #16, Let's Encrypt #17, Force SSL, timeouts 600s) | Corriendo (agregado 2026-11-27). App de nodos para Key Visuals (APImart) con Basic Auth + contenedor `kv-factory-tutor` con Claude Code y Remote Control (suscripción Max). **Auto-deploy**: `kv-factory-deploy.timer` cada minuto (deploy key de solo lectura, alias `github.com-kv-factory`) | Ver [`docker/apps/kv-factory/README.md`](../docker/apps/kv-factory/README.md) |

## Clientes fuera del VPS

- **Hermes Desktop** (Windows, en la máquina del señor, no en el servidor):
  chat por texto y voz push-to-talk contra Hermes. Llega al VPS por túnel SSH
  (`19120→9120` API, `19121→9121` voz); no hay nada publicado a internet.
  Ver [`desktop/hermes-desktop/README.md`](../desktop/hermes-desktop/README.md).
- **Codex CLI / app de escritorio de Codex**: conectados a gbrain por MCP.
  Ver [`docker/apps/gbrain/README.md`](../docker/apps/gbrain/README.md).

## Infraestructura a nivel de sistema (no-Docker)

- **Swap:** 4 GB en `/swapfile` (persistente vía `/etc/fstab`), `vm.swappiness=10`. Red
  de seguridad ante picos de RAM. Ver [`vps/inventory.md`](inventory.md).
- **Montaje rclone de Google Drive:** `gdrive:NADTUBE` → `/mnt/gdrive` (read-only), vía
  el servicio systemd `rclone-gdrive.service`. Lo consume Jellyfin. Ver
  [`vps/rclone-gdrive.md`](rclone-gdrive.md).

## Redes Docker

- `n8n-docker_default` (n8n, y ahora también Qdrant — así n8n le habla por nombre
  de contenedor `qdrant`)
- `npm-docker_default` (la comparten NPM, Jellyfin, In-Apps Builder, InsForge,
  Kobok Babel y Kobok Lector)
- `insforge_default` (la crea el stack de InsForge; Kobok Babel y Kobok Lector
  se unen para hablarle a InsForge por nombre de contenedor — y cualquier
  proyecto futuro que cuelgue de la misma instancia compartida)
- `medicai-insforge_default` (la crea el stack de MEDICAI InsForge, instancia
  DEDICADA — solo MEDICAI se une; nombre explícito en el override para no
  chocar con `insforge_default`)
- El indexador de Course RAG (contenedor on-demand, no queda corriendo) se conecta
  a ambas redes para poder hablarle a Qdrant y a Jellyfin.
- Hermes usa `network_mode: host` (no crea red propia, comparte la red del host).
- gbrain y el voice-proxy también usan `network_mode: host`: ligan `127.0.0.1`
  dentro del contenedor, así que **no** se pueden pasar a `bridge` + `ports`
  (un port-publish no alcanzaría un socket en loopback).

## Convención de carpetas en el VPS

Cada app vive en `/root/<nombre>/` con su propio `docker-compose.yml`. Las apps
"ligeras" (imagen pre-construida, sin código fuente propio) usan el sufijo `-docker`
(`n8n-docker`, `npm-docker`). Hermes Agent es distinto: requiere clonar el repo
completo para construir su imagen (`build: .`), así que vive en `/root/hermes-agent`
sin sufijo.

## Pendientes / decisiones abiertas

- ufw sigue inactivo (ver [`vps/inventory.md`](inventory.md)) — no se ha decidido si
  endurecer el firewall.
- No hay backups automatizados configurados para los volúmenes de datos
  (`n8n_data`, `data`/`letsencrypt` de NPM, `~/.hermes`, `qdrant-docker/storage`).
- **Course RAG:** el reindexado (`docker compose run --rm indexer` en
  `/root/course-rag/indexer`) es manual — no se instaló cron automático porque no
  se confirmó con el usuario. El chat público de n8n
  (`n8n.testingnad.space/webhook/b827f701-040a-4ff6-bebb-ead128fa3481/chat`) no
  tiene autenticación — cualquiera con el link puede usarlo y gastar créditos de
  OpenRouter. Ver [`docker/apps/course-rag/README.md`](../docker/apps/course-rag/README.md).
