# MEDICAI InsForge (instancia DEDICADA)

Backend self-hosted (Postgres + PostgREST + Auth + Storage,
`github.com/InsForge/InsForge`) — **dedicado a MEDICAI**, a diferencia de
`/root/insforge` (instancia compartida entre kobok-babel/kobok-lector). Se
optó por una instancia propia en vez de colgar del InsForge compartido —
decisión 2026-09-16, sin necesidad documentada todavía de compartir
`auth.users`/tablas con esos otros proyectos.

- **Estado**: ✅ Desplegado, público y con HTTPS (desde 2026-09-16). 4
  contenedores (`medicai-insforge-insforge-1`, `medicai-insforge-postgres-1`,
  `medicai-insforge-postgrest-1`, `medicai-insforge-deno-1`), todos en
  loopback/red interna. Publicado por NPM en `api-medicai.testingnad.space`
  → `medicai-insforge-insforge-1:7130` (TLS Let's Encrypt).
- **Repo**: clon oficial sin modificar (`github.com/InsForge/InsForge`), NO
  vendoreado acá — igual que `docker/apps/insforge/`.
- **Carpeta en el VPS**: `/root/medicai-insforge`.
- **Consumidor**: solo `medicai` (`docker/apps/medicai/` en este mismo
  repo).

## ⚠️ Efecto colateral en kobok (2026-09-18) — ya resuelto, leer antes de tocar redes

Levantar esta instancia rompió a kobok-babel/kobok-lector durante dos días,
**sin que hubiera nada mal en la configuración de MEDICAI**: su servicio
compose también se llama `insforge`, así que al unirse a la red compartida
`npm-docker_default` quedó registrado bajo ese alias — el mismo que ya
usaba la instancia compartida. Desde NPM (único contenedor que vive solo en
esa red), `insforge` pasó a resolver en round-robin entre ambas, y ~50% de
las peticiones a `api-babel.testingnad.space` terminaban acá, devolviendo
401 `Invalid token` para tokens que esta instancia no conoce.

El Proxy Host de MEDICAI estaba bien desde el día uno (usa
`medicai-insforge-insforge-1`, ver más abajo). El que incumplía la regla
era el de `api-babel`, creado antes de que la regla existiera; se corrigió
el 2026-09-18. **Detalle completo del incidente, la verificación y los
aprendizajes**: `docker/apps/nginx-proxy-manager/README.md`.

Moraleja para la próxima instancia dedicada: el choque no es solo de
*nombre de red* (que acá se evitó bien con `medicai-insforge_default`),
sino también de *alias de servicio* en la red compartida — y ese no se
puede evitar desde el compose, solo apuntando cada Proxy Host al nombre
único del contenedor.

## ⚠️ Pin de versión — bug real en upstream

El HEAD de `InsForge` al momento de este despliegue (`fca20f3`,
2026-09-11) tiene un bug de empaquetado: `csv-parse` está declarado en
`backend/package.json` pero el build de producción (`Dockerfile`, stage
`runner`) no lo copia a la imagen — el contenedor `insforge` crashea al
arrancar con `ERR_MODULE_NOT_FOUND: Cannot find package 'csv-parse'`.
Confirmado con `docker run --rm --entrypoint sh <imagen> -c "ls
/app/node_modules"` — el paquete no está ni en `/app/node_modules` ni en
`/app/backend/node_modules`.

**Se fijó el commit `246416b1de6fc58f56a30360fb0cbccba6fedea0`** (2026-08-31,
13:12:13 -0700) — el mismo que corre la instancia compartida de
`/root/insforge` y sí funciona. Antes de actualizar este repo a un commit
más nuevo, verificar que el bug ya esté corregido upstream (buscar
`csv-parse` en `backend/package.json` de la imagen construida, no solo en
el código fuente).

```bash
cd /root/medicai-insforge
git log -1 --format="%H %ci"   # debe ser 246416b1... 2026-08-31, hasta que se confirme el fix upstream
```

## Diferencias vs. la instancia compartida (`docker/apps/insforge/`)

El `docker-compose.override.yml` de esta carpeta sigue el mismo patrón que
el de la instancia compartida (mismo gotcha de `ports: !reset []` por la
concatenación de listas de Compose), con dos diferencias:

1. **Red interna nombrada `medicai-insforge_default`** (no
   `insforge_default`) — evita colisión de nombre de red con la instancia
   compartida.
2. **También resetea los puertos loopback de `postgres`/`postgrest`/`deno`**
   (`5432`/`5430`/`7133` por defecto) — la instancia compartida ya los tiene
   tomados en el host (mismos defaults en el compose oficial), y ninguno de
   los dos hace falta publicarlo: todo el tráfico entre servicios va por la
   red interna `insforge-network`, y `backup.sh`/migraciones usan `docker
   exec`, no el puerto del host. Sin este reset, `docker compose up` falla
   con `Bind for 127.0.0.1:5432 failed: port is already allocated`
   (confirmado en el despliegue real).

**`.env` también fija `COMPOSE_PROJECT_NAME=medicai-insforge`** — el
`.env.example` oficial trae `COMPOSE_PROJECT_NAME=insforge` a secas; sin
sobreescribirlo, los nombres de contenedor de esta instancia hubieran sido
IDÉNTICOS a los de la compartida (`insforge-insforge-1`, etc.), chocando de
lleno con los contenedores ya corriendo.

## Despliegue

```bash
ssh hetzner-vps
cd /root
git clone https://github.com/InsForge/InsForge.git medicai-insforge
cd medicai-insforge
git checkout 246416b1de6fc58f56a30360fb0cbccba6fedea0   # ver bug de arriba
cp .env.example .env && chmod 600 .env
# rellenar (todos generados con openssl rand -hex, no reusar los de /root/insforge):
#   COMPOSE_PROJECT_NAME=medicai-insforge
#   POSTGRES_PASSWORD, JWT_SECRET, ENCRYPTION_KEY (separado de JWT_SECRET)
#   ROOT_ADMIN_USERNAME/ROOT_ADMIN_PASSWORD
#   ACCESS_API_KEY=ik_<hex>, ACCESS_ANON_KEY=anon_<hex> (fijados de antemano,
#   mismo motivo que la instancia compartida: no depender del log de startup)
#   API_BASE_URL / VITE_API_BASE_URL = https://api-medicai.testingnad.space
cp /ruta/a/este/repo/docker/apps/medicai-insforge/docker-compose.override.yml .
docker compose -f docker-compose.prod.yml -f docker-compose.override.yml up -d --build
```

Verificación real hecha en el despliegue (no solo "arrancó sin error"):
```bash
docker exec medicai-insforge-insforge-1 wget -qO- http://localhost:7130/api/health
# {"status":"ok","version":"2.3.1","service":"Insforge OSS Backend",...}

API_KEY=$(grep '^ACCESS_API_KEY=' .env | cut -d= -f2)
docker exec medicai-insforge-insforge-1 wget -qO- \
  --header="Authorization: Bearer $API_KEY" \
  http://localhost:7130/api/database/tables
# [] (instancia fresca, key admin válida)
```

Bucket de Storage de `medicai` (público) ya creado:
```bash
docker exec medicai-insforge-insforge-1 wget -qO- \
  --header="Authorization: Bearer $API_KEY" \
  --header="Content-Type: application/json" \
  --post-data='{"bucketName":"medicai","isPublic":true}' \
  http://localhost:7130/api/storage/buckets
```

## Proxy Host en Nginx Proxy Manager

Creado 2026-09-16 vía la API REST de NPM (ver el mismo procedimiento y el
gotcha del schema de `meta` de certificados en
`docker/apps/medicai/README.md`).

- Dominio: `api-medicai.testingnad.space`
- `forward_host`: `medicai-insforge-insforge-1` (nombre único del
  contenedor — **nunca** el alias genérico de servicio `insforge`, ver el
  gotcha de alias compartido en `docker/apps/nginx-proxy-manager/README.md`;
  la instancia compartida YA usa ese alias en `npm-docker_default`)
- Puerto: `7130`
- SSL: Let's Encrypt, `ssl_forced: true`

Verificado en producción: `curl https://api-medicai.testingnad.space/api/health`
→ `{"status":"ok","version":"2.3.1",...}`.

**No se creó Proxy Host para el puerto 7131 (auth)** — no está publicado ni
siquiera en loopback en esta instancia (reseteado por el override, ver
arriba).

## Backup/restore

Sin backup automatizado todavía (a diferencia de la instancia compartida,
que sí tiene cron diario — ver `docker/apps/insforge/README.md`). Pendiente
si MEDICAI llega a tener datos reales de usuarios.
