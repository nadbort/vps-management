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
- **Estado**: ✅ **Desplegado y corriendo** (desde 2026-09-02). Contenedor
  `kobok-babel-web-1`, publicado por NPM en `babel.testingnad.space` →
  `web:3000` (TLS Let's Encrypt). `apps/web` (Next.js) ya tiene los 3 Route Handlers reales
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

## Despliegue

Desplegado por primera vez 2026-09-02. Prerrequisito: la instancia compartida
de InsForge (`docker/apps/insforge/`) corriendo, con su API key admin y anon
ya generadas.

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

Proxy Hosts en Nginx Proxy Manager (ambos con TLS Let's Encrypt, ya creados):
`babel.testingnad.space` → `kobok-babel-web-1:3000` (esta app);
`api-babel.testingnad.space` → `insforge:7130` (configurado una sola vez
como parte del despliegue de la instancia compartida, ver
`docker/apps/insforge/README.md`).

⚠️ **`forward_host` corregido 2026-09-08** de `web` a `kobok-babel-web-1`
(nombre único del contenedor) — al desplegar `kobok-lector` (que también
llama `web` a su servicio compose) apareció un segundo contenedor
respondiendo al mismo alias `web` en la red compartida `npm-docker_default`,
con riesgo real de que NPM enrutara tráfico de esta app al contenedor
equivocado. Ver el detalle completo en
`docker/apps/kobok-lector/README.md` y la advertencia general en
`docker/apps/nginx-proxy-manager/README.md`.

El bucket de Storage de esta app (`kobok-babel`, público) ya está creado
contra la instancia compartida — ver `INSFORGE_STORAGE_BUCKET` en
`.env.example`.

## Feed de resaltados → Zettelkasten de NOTES AI (2026-10-15)

`GET https://babel.testingnad.space/api/zettelkasten/feed` — mismo contrato
e implementación que kobok-lector (ver `docker/apps/kobok-lector/README.md`),
sobre la tabla `highlights` (migración 0010). Lista COMPLETA de resaltados
con `send_to_zettelkasten = true`; ante un fallo de la base responde 5xx,
nunca `items: []`.

Variables en `/root/kobok-babel/.env` (gitignorado):
- `ZETTELKASTEN_FEED_TOKEN` — clave PROPIA (distinta de la de Lector); va en
  el `.env` de NOTES AI como `KOBOK_BABEL_FEED_TOKEN`. Vacía = ruta 404.
- `ZETTELKASTEN_FEED_USER_ID` — `0f8c7144-…` (diegovisualcom@gmail.com).
- `PUBLIC_BASE_URL=https://babel.testingnad.space`.

## Rendimiento de carga del lector (2026-10-15)

Abrir un libro tardaba varios segundos en el celular. No era el servidor
(Postgres 15 ms, Next 55 ms, VPS ocioso): el lector bajaba el
`content_html` de TODAS las secciones (5.8 MB en el libro más grande) y
ese JSON viajaba sin comprimir por NPM. Arreglado en dos partes:

- App (commit `7e05c7b` en kobok-babel): solo el capítulo actual, con
  prefetch del siguiente, y consultas en paralelo.
- Proxy: gzip de `application/json` en el host `api-babel`, ver el gotcha
  en `docker/apps/nginx-proxy-manager/README.md`.

## Audiolibro sincronizado (2026-10-16)

Botón 🎧 del lector: el usuario sube el MP3 del libro y el reproductor
resalta palabra por palabra (commit `efac952`). Mismo diseño que
kobok-lector — ver "Audiolibro sincronizado" en
`docker/apps/kobok-lector/README.md` para ffmpeg dentro del contenedor (con
`nice`), la carpeta temporal `AUDIO_WORK_DIR`, que un deploy corta un job
en curso, el Storage por capítulo y el costo de Whisper. Diferencias acá:

- Tablas `book_audio` + `book_section_audio` (migración `0011_book_audio.sql`).
- Whisper recibe el idioma del libro (`languages.code`); japonés/chino/
  tailandés se alinean carácter por carácter (medido: inglés 98% de palabras
  con tiempo exacto, japonés 85%).
- Las dos apps tienen su propia cola de un job a la vez: en el peor caso
  hay 2 procesamientos de audio en paralelo en el VPS.

## Admin + catálogo compartido de libros (2026-10-17)

Commit `070d5d4`, migración `0012_shared_catalog.sql`. Un admin importa libros, les agrega el
audio y los publica desde `/admin`; todo usuario con sesión ve los libros
publicados, pero su progreso, resaltados y notas son suyos. Las historias generadas siguen siendo privadas de quien las genera.

- **Quién es admin:** variable `ADMIN_EMAILS` en `/root/kobok-babel/.env`
  (separada por comas; hoy `diegovisualcom@gmail.com`). Solo emails que YA
  tienen cuenta: InsForge no exige verificar el email al registrarse, así
  que un email libre lo podría registrar cualquiera. Cambiarla requiere
  recrear el contenedor (`docker compose up -d` en `/root/kobok-babel`).
- **Catálogo abierto:** las cuentas de InsForge son compartidas, así que
  "todo usuario" incluye cualquier cuenta de cualquier app de la instancia.
- **Un libro publicado no se puede borrar** (trigger en la base): borrarlo
  arrastraría los datos de todos sus lectores. Primero se retira del catálogo.

## Backup/restore

El backup es de la instancia compartida de InsForge, no específico de esta
app — ver `docker/apps/insforge/README.md` y `docker/apps/insforge/backup.sh`
en este mismo repo. Un restore de ese backup trae de vuelta los datos de
kobok-babel junto con los de cualquier otro proyecto que cuelgue de la misma
instancia; no hay manera de restaurar solo kobok-babel de forma aislada con
este mecanismo.
