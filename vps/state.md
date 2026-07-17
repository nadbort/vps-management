# Estado actual del VPS

> **Esta es la fuente de verdad.** Actualiza este archivo cada vez que instales,
> cambies o elimines algo en el servidor. Si algo aquí no coincide con lo que ves al
> conectarte (`docker ps -a`), confía en el servidor y corrige este archivo.

Última auditoría: **2026-07-12**

## Aplicaciones corriendo en Docker

| App | Carpeta en VPS | Puertos | Dominio | Estado | Notas |
|---|---|---|---|---|---|
| n8n | `/root/n8n-docker` | 5678 | `n8n.testingnad.space` (vía NPM) | Corriendo (preexistente) | Ver [`docker/apps/n8n/README.md`](../docker/apps/n8n/README.md) |
| Nginx Proxy Manager | `/root/npm-docker` | 80, 81, 443 | — (es el proxy) | Corriendo (preexistente) | Ver [`docker/apps/nginx-proxy-manager/README.md`](../docker/apps/nginx-proxy-manager/README.md) |
| Hermes Agent | `/root/hermes-agent` | host network (gateway); dashboard solo en `127.0.0.1:9119` | — | Corriendo, Telegram conectado (modelo `gpt-4o-mini`, sin créditos para modelos más caros) | Ver [`docker/apps/hermes-agent/README.md`](../docker/apps/hermes-agent/README.md) |
| Jellyfin | `/root/jellyfin-docker` | `127.0.0.1:8096` (proxeado por NPM) | `nadtube.testingnad.space` (HTTPS) | Corriendo; lee cursos de Google Drive; accesible públicamente con login | Ver [`docker/apps/jellyfin/README.md`](../docker/apps/jellyfin/README.md) |
| Qdrant | `/root/qdrant-docker` | `127.0.0.1:6333` | — (interno, solo n8n le habla) | Corriendo; base vectorial del sistema RAG de cursos | Ver [`docker/apps/course-rag/README.md`](../docker/apps/course-rag/README.md) |
| Course RAG (indexador) | `/root/course-rag/indexer` | — (contenedor on-demand, no queda corriendo) | — | Indexa `.srt` → Qdrant. Se corre manualmente (`docker compose run --rm indexer`) | Ver [`docker/apps/course-rag/README.md`](../docker/apps/course-rag/README.md) |
| Course RAG (chat) | Workflow de n8n `Buscador de Cursos (RAG)` | vía n8n (5678/webhook) | `n8n.testingnad.space/webhook/...` | Corriendo, publicado y probado end-to-end. **Sin autenticación** (pendiente) | Ver [`docker/apps/course-rag/README.md`](../docker/apps/course-rag/README.md) |
| In-Apps Builder | `/root/inapps-builder-docker` | ninguno (aislado; solo `npm-docker_default`) | `inapps.testingnad.space` (HTTPS, Let's Encrypt) | Corriendo. Constructor visual (React SPA) de in-apps Braze tipo Raspa y Gana; sin backend, todo en localStorage del navegador | Ver [`docker/apps/inapps-builder/README.md`](../docker/apps/inapps-builder/README.md) |

## Infraestructura a nivel de sistema (no-Docker)

- **Swap:** 4 GB en `/swapfile` (persistente vía `/etc/fstab`), `vm.swappiness=10`. Red
  de seguridad ante picos de RAM. Ver [`vps/inventory.md`](inventory.md).
- **Montaje rclone de Google Drive:** `gdrive:NADTUBE` → `/mnt/gdrive` (read-only), vía
  el servicio systemd `rclone-gdrive.service`. Lo consume Jellyfin. Ver
  [`vps/rclone-gdrive.md`](rclone-gdrive.md).

## Redes Docker

- `n8n-docker_default` (n8n, y ahora también Qdrant — así n8n le habla por nombre
  de contenedor `qdrant`)
- `npm-docker_default` (la comparten NPM, Jellyfin e In-Apps Builder)
- El indexador de Course RAG (contenedor on-demand, no queda corriendo) se conecta
  a ambas redes para poder hablarle a Qdrant y a Jellyfin.
- Hermes usa `network_mode: host` (no crea red propia, comparte la red del host).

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
