# Kobok Babel

App de lectura asistida multi-idioma potenciada con LLM (reemplazo moderno de
Lute v3) — chat/lector con resaltado de vocabulario, extensión de Chrome
sincronizada, multi-usuario.

- **Repo**: `kobok-babel` (repo Git propio, separado de este — ver por qué en
  `docs/plan.md` §8 de ese repo). No vendoreado aquí: esta carpeta solo
  documenta el despliegue, igual que se hace con `hermes-agent`.
- **Arquitectura completa**: `docs/plan.md` dentro del repo de la app —
  esquema de datos, pipeline de EPUB/PDF, integración LLM, extensión de
  Chrome, todo con el razonamiento de cada decisión. Este README no lo repite.
- **Estado**: ⚠️ **NO DESPLEGADO TODAVÍA.** En desarrollo local. No agregar una
  entrada a `vps/state.md` hasta que esto corra de verdad en el VPS — ese
  archivo es la fuente de verdad de lo que está corriendo AHORA, no de lo
  planeado. `apps/web` (Next.js) ya tiene los 3 Route Handlers reales
  (`/api/lookup`, `/api/vocab-image`, `/api/books/import`), probados con
  `node --test` y verificados con un `next build` real. **Auth, Storage y el
  cliente de datos de InsForge ya están implementados de verdad y
  verificados end-to-end** contra una instancia real de InsForge levantada en
  local (2026-08-19) — ver `docs/plan.md` §12 en el repo de la app para el
  contrato exacto confirmado (tokens de usuario RS256 no HS256, sin rol
  `service_role`, se usa la API key admin de InsForge; los clientes hablan al
  gateway HTTP de InsForge en `/api/database/records/*`, no directo al
  contenedor de PostgREST). Ver el README del propio repo de la app para el
  detalle completo de qué está probado.

## Por qué necesita su propia instancia de InsForge

A diferencia de `gbrain`/`hermes-voice-proxy` (loopback + túnel SSH, nunca
público), esta app expone su backend de datos (InsForge: Postgres + PostgREST
+ Auth) **directamente a internet**, porque el navegador del usuario y la
extensión de Chrome le hablan sin pasar por ningún servidor intermedio para
las operaciones de CRUD simples (lectura/escritura de vocabulario propio,
protegido por Row Level Security). Es un cambio de postura deliberado frente
al resto de este repo — ver la tabla de "Decisión de síntesis" en el plan para
el razonamiento completo de qué sí y qué no pasa por un servidor propio.

## Cuando se despliegue (pendiente)

```bash
ssh hetzner-vps
cd /root
git clone <url-del-repo-kobok-babel> kobok-babel
cd kobok-babel
cp .env.example .env && chmod 600 .env
# rellenar: OPENROUTER_API_KEY (reusa la misma que ya usan gbrain/hermes-agent,
# no hace falta una key nueva), credenciales admin de InsForge, DEPLOY_SSH_HOST
docker compose run --rm web npm run migrate   # aplica db/schema.sql
docker compose up -d --build
```

Dos Proxy Hosts en Nginx Proxy Manager (ver plan §8):
- `babel.<dominio>` → `web:3000`
- `api-babel.<dominio>` → `insforge:7130`

**Antes de publicar el dominio**: confirmado (plan §12) que el dashboard admin
de InsForge (puerto `AUTH_PORT`, 7131) viene bind a `127.0.0.1` por defecto en
el compose oficial — puerto distinto al de la API de datos (`APP_PORT`, 7130).
Solo hace falta no crear un Proxy Host para 7131 (riesgo #1 del plan §10,
ya no es una incógnita).

## Backup/restore

Primer patrón formal de backup del repo (`vps/state.md` documenta que hoy no
existe ninguno para ningún volumen). Script y cron detallados en el plan §8:
`pg_dump` + tar del volumen de storage, subido por `rclone` al mismo remoto de
Google Drive que ya usa Jellyfin. **Se recomienda ensayar un restore completo
en local antes de confiar en el mecanismo** — es la única forma real de
validar la portabilidad, no solo asumirla.
