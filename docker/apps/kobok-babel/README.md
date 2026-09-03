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

## Backend: InsForge COMPARTIDO, no dedicado a esta app

⚠️ Decisión 2026-09-01: la instancia de InsForge que usa esta app **no es
propia** — es una instancia compartida en `/root/insforge`, documentada en
`docker/apps/insforge/` de este mismo repo, pensada para servir también a
otros proyectos futuros. **Leer `docker/apps/insforge/README.md` antes de
desplegar** — ahí están las implicaciones reales de compartir instancia
(`auth.users` global entre proyectos, la API key admin bypassa RLS de todas
las tablas de todos los proyectos por igual, namespace de tablas
compartido). Esta app es simplemente el primer consumidor de esa instancia,
no su dueña.

El navegador del usuario y la extensión de Chrome le hablan a InsForge
**directamente**, sin pasar por ningún servidor intermedio, para las
operaciones de CRUD simples (lectura/escritura de vocabulario propio,
protegido por Row Level Security) — es un cambio de postura deliberado
frente al resto de este repo de infra (donde todo lo demás es loopback +
túnel SSH), necesario para que el modelo funcione, y se compensa con RLS
real. Ver la tabla de "Decisión de síntesis" en `docs/plan.md` (repo de la
app) para el razonamiento completo de qué sí y qué no pasa por un servidor
propio.

## Cuando se despliegue (pendiente)

**Prerrequisito**: la instancia compartida de InsForge (`docker/apps/insforge/`)
ya tiene que estar corriendo, con su API key admin y anon ya generadas.

```bash
ssh hetzner-vps
cd /root
git clone <url-del-repo-kobok-babel> kobok-babel
cd kobok-babel
cp .env.example .env && chmod 600 .env
# rellenar: OPENROUTER_API_KEY (reusa la misma que ya usan gbrain/hermes-agent),
# INSFORGE_API_KEY/INSFORGE_ANON_KEY (las YA generadas de la instancia
# compartida, no crear nuevas), NEXT_PUBLIC_INSFORGE_URL, DATABASE_URL
docker compose run --rm web bash scripts/migrate.sh   # solo tablas de kobok-babel
docker compose up -d --build
```

Actualizaciones posteriores: `node scripts/deploy.mjs` desde la máquina de
desarrollo — empaqueta con `tar`, sube por `ssh` al alias `hetzner-vps`
(excluye `node_modules`/`.env`/`insforge-local` del paquete), corre las
migraciones como paso one-off y recién después levanta el contenedor nuevo,
así el código nuevo nunca sirve contra un esquema viejo. El `.env` real con
los secrets nunca se toca en una actualización (excluido del paquete que se
sube, el archivo que ya vive en el servidor persiste tal cual).

Un Proxy Host propio en Nginx Proxy Manager: `babel.<dominio>` → `web:3000`.
El de la API (`api-babel.<dominio>` o `api.<dominio>` → `insforge:7130`) se
configura una sola vez como parte del despliegue de la instancia compartida
(ver `docker/apps/insforge/README.md`), no acá.

**Antes de recibir tráfico real**: crear el bucket de Storage de esta app
(`POST /api/storage/buckets` contra la instancia compartida, `isPublic:
true`, nombre `kobok-babel` — ver `INSFORGE_STORAGE_BUCKET` en
`.env.example`). Paso manual, pendiente de automatizar en
`scripts/migrate.sh`.

## Backup/restore

El backup es de la instancia compartida de InsForge, no específico de esta
app — ver `docker/apps/insforge/README.md` y `docker/apps/insforge/backup.sh`
en este mismo repo. Un restore de ese backup trae de vuelta los datos de
kobok-babel junto con los de cualquier otro proyecto que cuelgue de la misma
instancia; no hay manera de restaurar solo kobok-babel de forma aislada con
este mecanismo.
