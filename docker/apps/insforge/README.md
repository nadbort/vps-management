# InsForge (instancia compartida)

Backend self-hosted (Postgres + PostgREST + Auth + Storage, Apache 2.0,
`github.com/InsForge/InsForge`) — **compartido entre proyectos**, no
dedicado a uno solo. Decisión 2026-09-01: nace para servir a `kobok-babel`
pero está pensado desde el día uno para que otros proyectos futuros cuelguen
de la misma instancia en vez de levantar una por app.

- **Estado**: ✅ **Desplegado y corriendo** (desde 2026-09-02). 4 contenedores
  (`insforge-insforge-1`, `insforge-postgres-1`, `insforge-postgrest-1`,
  `insforge-deno-1`), todos en loopback/red interna. Publicado por NPM en
  `api-babel.testingnad.space` → `insforge:7130` (TLS Let's Encrypt).
- **Repo**: clon oficial sin modificar (`github.com/InsForge/InsForge`), NO
  vendoreado acá — esta carpeta solo documenta el despliegue, igual que
  `docker/apps/hermes-agent/`.
- **Carpeta en el VPS**: `/root/insforge` (nombre genérico, no
  `kobok-babel-insforge` — refleja que no es de una sola app).
- **Consumidores**: `kobok-babel` (primero, ver `docker/apps/kobok-babel/`
  en este mismo repo, y `docs/plan.md` §8/§12 del repo de esa app para el
  contrato de API completo, ya confirmado contra una instancia real) y
  `kobok-lector` (segundo, ver `docker/apps/kobok-lector/`) y
  `nad-budget` (tercero, tablas `budget_*`, ver `docker/apps/nad-budget/`).
  Ojo: los **secretos** de InsForge (`/api/secrets`) también son globales a la
  instancia — prefijarlos igual que las tablas (`BUDGET_*`).

## Implicaciones de ser compartida (leer antes de agregar un segundo proyecto)

- **`auth.users` es global.** Un usuario registrado en un proyecto puede
  loguearse en cualquier otro que use esta misma instancia — no hay
  aislamiento de identidad entre apps, solo entre los datos de un usuario y
  otro dentro de cada tabla (vía RLS).
- **La API key admin (`ik_...`) bypassa RLS de TODAS las tablas de TODOS los
  proyectos por igual.** Cada app que la reciba puede leer/escribir los
  datos de cualquier otra. Aceptable porque todos los proyectos que cuelguen
  de acá son del mismo mantenedor — reevaluar si eso deja de ser cierto.
- **Un solo schema `public` compartido.** Cada proyecto nuevo debe elegir
  nombres de tabla que no choquen con los de proyectos existentes. Sin
  convención de prefijo todavía (a definir con el segundo proyecto real).
- **Backup/restore es de la instancia entera** (ver `backup.sh` más abajo) —
  no se puede restaurar un solo proyecto de forma aislada con este mecanismo.
- **Buckets de Storage sí están namespaced de forma natural** (un bucket por
  proyecto, ej. `kobok-babel`) — no hay colisión ahí.

## Despliegue

```bash
ssh hetzner-vps
cd /root
git clone https://github.com/InsForge/InsForge.git insforge
cd insforge
cp .env.example .env && chmod 600 .env
# rellenar ROOT_ADMIN_USERNAME/ROOT_ADMIN_PASSWORD/JWT_SECRET/POSTGRES_PASSWORD
# y fijar ACCESS_API_KEY/ACCESS_ANON_KEY de antemano (ver .env.example de esta
# carpeta) para no depender del log de startup.
cp /ruta/a/este/repo/docker/apps/insforge/docker-compose.override.yml .
docker compose -f docker-compose.prod.yml -f docker-compose.override.yml up -d
```

El `docker-compose.override.yml` de esta carpeta hace dos cambios sobre el
compose oficial (`docker-compose.prod.yml`, sin tocar sus internos):

1. Le saca el `ports: "${APP_PORT:-7130}:7130"` público — con `ufw` inactivo
   en este VPS (ver `vps/inventory.md`), esa línea expondría InsForge sin
   TLS directo al puerto del host. En vez de eso se une a `npm-docker_default`
   para que Nginx Proxy Manager le hable por nombre de contenedor
   (`insforge:7130`), mismo patrón que Jellyfin/inapps-builder. **Gotcha
   confirmado 2026-09-01**: Compose CONCATENA listas como `ports:` al
   combinar archivos en vez de reemplazarlas — un `ports: []` ingenuo en el
   override NO anula el mapeo del compose oficial (verificado con `docker
   compose config` real: el puerto seguía publicado). Hace falta el tag
   `!reset` (`ports: !reset []`, Compose Specification, soportado desde
   Compose v2.24+) para forzar el reemplazo total.
2. Nombra la red interna del stack `insforge_default` explícito (en vez de
   dejar que Compose derive el nombre del directorio) — es el nombre que
   referencian como red externa los `docker-compose.yml` de los proyectos
   consumidores (ver `kobok-babel/docker-compose.yml` en el repo de esa app).

Un Proxy Host en Nginx Proxy Manager: `api.<dominio>` (o `api-babel.<dominio>`
si se prefiere mantener el nombre original del primer consumidor) →
`insforge:7130`. **No crear Proxy Host para `AUTH_PORT` (7131)** — viene bind
a `127.0.0.1` por defecto en el compose oficial (dashboard admin, confirmado
contra una instancia real, ver `docs/plan.md` §12 del repo de kobok-babel).

## Onboarding de un proyecto nuevo sobre esta misma instancia

1. Copiar `INSFORGE_URL=http://insforge:7130` + la API key admin/anon ya
   generadas (no crear nuevas) a su `.env`.
2. Su `docker-compose.yml` se une a la red externa `insforge_default` (igual
   que hace `kobok-babel/docker-compose.yml`) para resolver `insforge` por
   nombre de contenedor.
3. Elegir nombres de tabla propios que no choquen con los de proyectos
   existentes (ver "Implicaciones" arriba) y crear su propio bucket de
   Storage (`POST /api/storage/buckets`, body `{bucketName, isPublic:
   true}` — el campo se llama `bucketName`, no `name`). **Convención
   definida en la práctica con el segundo proyecto real (`kobok-lector`,
   2026-09-08)**: prefijar TODAS las tablas del proyecto con un prefijo
   corto y propio (`lector_` en ese caso) — **incluida la tabla de control
   de migraciones** (`lector_schema_migrations`, nunca `schema_migrations`
   a secas, que ya usa `kobok-babel` en la misma base). Sin este prefijo en
   ESA tabla en particular, dos proyectos que corran `scripts/migrate.sh`
   de forma independiente terminarían compartiendo (y corrompiendo) el
   mismo tracking de versiones aplicadas.
4. Sus propias migraciones corren aparte, con su propio script — no hay
   coordinación de esquema centralizada todavía.

## Backup/restore

✅ **Configurado, corriendo (cron diario 3am) y con un restore real
ensayado 2026-09-02** — primer patrón formal de backup de este VPS
(`vps/state.md` documentaba que antes no existía ninguno para ningún app).
Respalda la instancia COMPLETA (todos los proyectos que cuelguen de ella a
la vez, no solo uno). Ver `backup.sh` en esta carpeta — `pg_dump` diario +
espejo incremental del volumen de storage, subidos por `rclone` a un remoto
DEDICADO (`gdrive-backup:`, ver abajo).

**Layout en Drive (`gdrive-backup:BACKUPS-VPS/insforge/`), desde 2026-10-17
(carpeta `BACKUPS-VPS` desde 2026-10-19, ver "Remote de rclone"):**
- `db-AAAAMMDD.dump` — un dump por día (también quedan 14 días en
  `/root/insforge-backups` del VPS; son ~5 MB cada uno).
- `storage/` — espejo exacto del volumen `insforge_storage-data`
  (`rclone sync`: cada noche sube solo lo nuevo o cambiado).
- `storage-archive/AAAAMMDD/` — lo que ese día se borró o se sobrescribió
  en el espejo (`--backup-dir`); se purga a los 30 días.
- Los tars completos del esquema viejo (`storage-AAAAMMDD.tar.gz`, hasta
  2026-10-17) y los dumps hasta 2026-10-18 quedaron en la carpeta VIEJA
  `BACKUPS/insforge` (solo visible con `gdrive-backup-legacy:`).

**Por qué ya no hay tar diario:** se guardaban 14 tars completos del storage
en el VPS y el audio de los audiolibros (kobok-lector/kobok-babel) ya viene
comprimido, así que cada audiolibro ocupaba ~16 veces su tamaño en disco.
Ahora el storage no ocupa nada extra en el VPS.

**Restaurar el storage:** `rclone copy gdrive-backup:BACKUPS-VPS/insforge/storage
<carpeta>` y montar/copiar esa carpeta como volumen `insforge_storage-data`
(estructura `<bucket>/<key>`). Para recuperar un archivo borrado o pisado,
buscarlo en `storage-archive/<fecha del día siguiente>/`.

**Remote de rclone**: `gdrive:` (el que monta Jellyfin, `vps/rclone-gdrive.md`)
es `scope=drive.readonly` — no puede escribir. Se usa `gdrive-backup:`,
un remote separado con `scope=drive.file` (solo puede tocar sus propios
archivos, nunca los de Jellyfin ni el resto del Drive).

**Client_id propio desde 2026-10-19** (el compartido de rclone se retira
durante 2026): `gdrive-backup:` reusa el client_id/secret de `gdrive:`
(proyecto de Google Cloud `rclone-jellyfin`, Desktop app, consentimiento
**publicado** — en "Testing" el token caducaría a los 7 días). Mismo
proyecto, distinto token y distinto scope (`drive.file` acá,
`drive.readonly` en Jellyfin).

⚠️ Con `drive.file`, Google limita cada client_id a los archivos que creó
ESE client_id: al cambiar de client_id el remote deja de ver todo lo que
subió el anterior. Por eso el backup arrancó de cero en
`BACKUPS-VPS/insforge`. El remote viejo quedó como `gdrive-backup-legacy:`
(client_id compartido, scope drive.file) solo para leer/borrar la carpeta
`BACKUPS/insforge` mientras el client_id compartido siga funcionando.

Regenerar el token (si se revoca): el VPS no tiene navegador, así que el
flujo OAuth se hace con un túnel SSH desde el PC:
```bash
# En el VPS (deja rclone esperando el callback en 127.0.0.1:53682):
rclone authorize drive "<CLIENT_ID>" "<CLIENT_SECRET>" --drive-scope drive.file --auth-no-open-browser
# En el PC, en otra terminal (y dejarla abierta):
ssh -L 53682:127.0.0.1:53682 hetzner-vps
# Abrir en el navegador del PC la URL http://127.0.0.1:53682/auth?state=...
# que imprimió rclone, entrar con la cuenta de Google de los backups y aceptar.
```
Pegar el JSON que imprime rclone en el campo `token` de `[gdrive-backup]`
en `/root/.config/rclone/rclone.conf`, editando el archivo directamente
(`rclone config create/update` se cuelga en esta versión, ver
`vps/rclone-gdrive.md`).

**Gotcha crítico encontrado en el primer rehearsal real (2026-09-02)**: la
versión original de `pg_dump` en `backup.sh` usaba `docker exec -t` (con
pseudo-TTY) para capturar stdout binario a un archivo — el `-t` corrompe
ese output silenciosamente. El dump resultante parecía íntegro (tamaño
razonable, checksum estable en la transferencia) pero `pg_restore`/`pg_restore -l`
fallaban con `could not read from input file: end of file`. **Nunca usar
`-t`/`-it` en un `docker exec` cuyo stdout se redirige a un archivo
binario.** Ya corregido en `backup.sh` (sin `-t`).

**Segundo gotcha**: la imagen `ghcr.io/insforge/postgres:v15.13.4` trae
servidor 15.18 pero `pg_dump`/`pg_restore` embebidos son **18.4** — el dump
queda en formato 1.16, ilegible para un `postgres:15` genérico. Restaurar
de verdad requiere esta MISMA imagen (o un cliente `pg_restore` ≥18), no
alcanza con "cualquier Postgres 15".

**Restore real verificado** (no solo "corrió sin error"): dump bajado del
VPS, restaurado con `pg_restore` contra un contenedor descartable de la
misma imagen — las tablas de `kobok-babel` (`books`, `terms`,
`schema_migrations` con las 5 migraciones en orden, etc.) restauraron
íntegras. Quedaron 7 errores no-fatales de `pg_cron`/schema `cron` por no
montar el `postgresql.conf` custom del compose real en el contenedor de
prueba — limitación del rehearsal simplificado, no del mecanismo de backup.

~~**Pendiente menor**: client_id compartido de rclone~~ — resuelto
2026-10-19 (ver "Client_id propio" arriba).
