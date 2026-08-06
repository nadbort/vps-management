# email-builder

Constructor visual (React + Vite) para armar **mails de Rappi** a partir del
design system **J.A.R.V.I.S. Mail System** (`jarvis-mail-system`). SPA 100%
estática servida por nginx.

- **Servidor:** `hetzner-vps` (178.104.225.166)
- **URL de staging:** `http://178.104.225.166:8092/`
- **Carpeta en el VPS:** `/root/email-builder-test/`
- **Repo de contenido (maestro):** `https://github.com/ext-dcortes-rpp/jarvis-mail-system.git`
- **Repo de la app:** `https://github.com/diegonarvaezrappi/Email-Builder.git`

## Cómo funciona (relación con jarvis-mail-system)

Igual patrón que `inapps-builder`/`INAPP-MASTER`, pero con una diferencia clave:
`app/scripts/sync-master.mjs` **no usa una variable de entorno** para ubicar
el maestro — asume que `app/` vive **anidado dentro** del repo de contenido
(`MASTER_DIR = path.resolve(APP_DIR, '..')`). Por eso, en el VPS, la
estructura de carpetas es obligatoria:

```
/root/email-builder-test/        ← clon de jarvis-mail-system (repo de CONTENIDO)
├── 01-foundations/
├── 02-components/
├── 03-templates/
├── 04-assets/
├── 05-docs/
├── 06-examples/
├── app/                         ← clon de Email-Builder (repo de CÓDIGO, aparte)
├── Dockerfile
├── nginx.conf
└── .dockerignore
```

`app/` es un repo git **separado** anidado dentro del de contenido (no un
submódulo) — exactamente igual que en local. El `.gitignore` de
jarvis-mail-system no lo excluye por nombre; simplemente nunca se agrega.

`npm run build` dispara `prebuild` → `sync-master.mjs`, que lee `../` (el
contenido), valida el contrato (ver comentario en el propio script — anclas,
placeholders, cantidad de temas, etc.) y solo si todo resuelve genera
`app/src/assets/templates/*`. Si algo del maestro rompe el contrato, el build
**aborta sin escribir nada**.

## Actualización de contenido — solo `git pull`

Este es el comportamiento que pediste: el editor de contenido (David / equipo
de mails) solo necesita correr, **en el servidor**, dentro de
`/root/email-builder-test/`:

```bash
git pull
```

Un hook `post-merge` (`.git/hooks/post-merge`, no versionado por git — hay que
volver a instalarlo si se re-clona la carpeta) se dispara automáticamente
cada vez que el pull trae commits nuevos, y hace:

```bash
docker build -t email-builder-test:latest .
docker rm -f email-builder-test
docker run -d --name email-builder-test -p 8092:80 email-builder-test:latest
```

Sin pasos manuales adicionales. Si el contenido nuevo rompe el contrato de
`sync-master.mjs`, el `docker build` falla dentro del hook y el contenedor
**viejo sigue corriendo** (no se llega al `docker rm`/`docker run`).

**Importante — esto NO actualiza el código de la app.** Si cambia algo en
`app/` (el repo `Email-Builder`, no el de contenido), hace falta aparte:
```bash
cd app && git pull && cd ..
docker build -t email-builder-test:latest . && docker rm -f email-builder-test && docker run -d --name email-builder-test -p 8092:80 email-builder-test:latest
```
(o simplemente volver a correr `.git/hooks/post-merge` a mano tras el pull de `app/`).

## Desarrollo local

```bash
cd app
npm install
npm run dev      # corre sync-master automáticamente y abre Vite en :5173
```

Requiere que `app/` viva anidado dentro de un clon de `jarvis-mail-system`
(como en `C:\DIEGO\Rappi\APP-MAIL-BUILDER\app`) — sync-master lee `../`.

`npm run build` compila a `app/dist/` (también corre sync-master antes).
`npm test` corre la suite de Vitest.

## Estado del despliegue

- **Solo staging por ahora** (puerto directo `:8092`, sin dominio ni NPM —
  igual patrón que `inapps-builder-test:8091`). No hay producción configurada
  todavía; si se necesita, replicar el patrón de dominio+NPM de `inapps-builder`.
- Puerto expuesto directo al host (ufw inactivo en el VPS → alcanzable desde
  internet sin restricción, igual que el resto de puertos mapeados).
