# MEDICAI

Proyecto nuevo (andamiaje inicial, 2026-09-16) — Next.js 16 (App Router,
TypeScript, `pnpm`), sin funcionalidad de producto todavía. Sin repo Git
remoto propio por ahora — vive directo en `/root/medicai` con `git init`
local (hecho por `create-next-app`).

- **Estado**: ✅ Desplegado, público y con HTTPS (desde 2026-09-16).
  Contenedor `medicai-web-1`, build de Docker verificado de verdad (no solo
  build local), publicado por NPM en `medicai.testingnad.space` →
  `medicai-web-1:3000` (TLS Let's Encrypt). `/api/health` confirmado en
  producción real: `curl https://medicai.testingnad.space/api/health` →
  `{"status":"ok","insforge":"ok"}`.
- **Carpeta en el VPS**: `/root/medicai`.

## Backend: InsForge DEDICADO, no compartido

A diferencia de kobok-babel/kobok-lector (que cuelgan del InsForge
compartido en `/root/insforge`), MEDICAI tiene su propia instancia —
decisión 2026-09-16, ver `docker/apps/medicai-insforge/README.md` para el
despliegue completo (incluye un pin de versión por un bug real de upstream,
leer antes de tocar esa carpeta).

`web` llega a InsForge por la red externa `medicai-insforge_default`
(la crea y nombra el stack de `/root/medicai-insforge`). El navegador le
habla directo a InsForge por HTTPS pública (`api-medicai.testingnad.space`)
para auth/CRUD simple, mismo patrón que kobok-babel — ver el `.env.example`
de la app para el detalle de qué variable usa cada lado.

## Despliegue

```bash
ssh hetzner-vps
cd /root/medicai
cp .env.example .env && chmod 600 .env
# rellenar INSFORGE_API_KEY (ik_...) y NEXT_PUBLIC_INSFORGE_ANON_KEY (anon_...)
# con las keys YA generadas de /root/medicai-insforge/.env — no crear nuevas
docker compose up -d --build
```

Verificación real hecha en el despliegue: `docker exec medicai-web-1 wget
-qO- http://127.0.0.1:3000/api/health` → `{"status":"ok","insforge":"ok"}`
(el campo `insforge` confirma que el contenedor alcanza de verdad a InsForge
por la red interna, no solo que Next.js levantó). **Gotcha del build**: la
imagen usa `pnpm` vía `corepack`; `pnpm-workspace.yaml` trae un bloque
`allowBuilds` (nuevo en pnpm 12) que por defecto llegó con `sharp` y
`unrs-resolver` en `false` — sin ponerlos en `true` y commitear ese archivo,
`pnpm install --frozen-lockfile` falla en el build de Docker con
`ERR_PNPM_IGNORED_BUILDS`.

## Proxy Host en Nginx Proxy Manager

Creado 2026-09-16, vía la **API REST de NPM** (`POST /api/tokens` +
`POST/PUT /api/nginx/proxy-hosts` + `POST /api/nginx/certificates`) en vez
del panel — más rápido para un despliegue con dos dominios nuevos, y deja
el `forward_host` documentado en texto en vez de solo en una captura.
Requirió las credenciales de admin del panel (no se guardan en este repo).

- Dominio: `medicai.testingnad.space`
- `forward_host`: `medicai-web-1` (nombre único de contenedor, fijado por
  `container_name:` en el compose — ver el gotcha de alias compartido en
  `docker/apps/nginx-proxy-manager/README.md`)
- Puerto: `3000`
- SSL: Let's Encrypt (emitido por API, `dns_challenge: false` — requiere
  que el DNS ya apunte a `178.104.225.166` antes del `POST
  /api/nginx/certificates`, si no el challenge HTTP-01 falla), `ssl_forced: true`

**Gotcha real del schema de la API de certificados**: `POST
/api/nginx/certificates` con `meta.letsencrypt_email` /
`meta.letsencrypt_agree` falla con `400 additionalProperties` — el schema
real (`/app/schema/components/certificate-object.json` dentro del
contenedor `npm-docker-app-1`) solo acepta `dns_challenge`,
`dns_provider`/`dns_provider_credentials`, `propagation_seconds`,
`key_type`, `certificate`/`certificate_key` bajo `meta`. Basta con `{"meta":
{"dns_challenge": false}}`.

DNS: registro A agregado por el usuario en el panel del registrador
(`registrar-servers.com`) apuntando a `178.104.225.166` — mismo proveedor
que el resto de subdominios `*.testingnad.space` (no hay wildcard, cada
subdominio es un registro A propio).

Ver también `api-medicai.testingnad.space` en
`docker/apps/medicai-insforge/README.md` (mismo procedimiento).

## Backup/restore

Sin datos de usuario todavía — nada que respaldar. Cuando haya, el backup
sigue al de `docker/apps/medicai-insforge/` (instancia dedicada, no
compartida).
