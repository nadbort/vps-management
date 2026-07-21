# inapps-builder

Constructor visual (tipo Elementor) para armar mensajes **In-App de Braze** a
partir del design system `INAPP-MASTER`. Un dashboard inicial deja elegir el
tipo de inapp a crear — hoy **Raspa y Gana** y **Ruleta** (registrados en
`app/src/types/registry.tsx`; ver `ADDING_INAPP_TYPES.md` para agregar uno
nuevo). SPA 100% estática (React + Vite) servida por nginx. **No guarda nada
en el servidor**: los diseños viven en el `localStorage` del navegador.

- **Dominio:** `inapps.testingnad.space` (vía Nginx Proxy Manager, SSL Let's Encrypt)
- **Carpeta en el VPS:** `/root/inapps-builder-docker/`
- **Puertos al host:** ninguno (aislada; solo la alcanza NPM por red interna)
- **Redes Docker:** `default` propia + `npm-docker_default` (externa, solo para el proxy)

## Cómo funciona (relación con INAPP-MASTER)

El builder **no reescribe** los componentes: consume los archivos HTML reales de
`INAPP-MASTER` como datos (opción de sincronización "A"). Cada tipo de inapp
(Raspa y Gana, Ruleta) es un módulo independiente bajo `app/src/types/<id>/`,
enchufado en `app/src/types/registry.tsx`; `template/build.ts` arma el
esqueleto del documento (siempre el mismo) y le pide a `REGISTRY[tipo]` el
contenido interno — ver `ADDING_INAPP_TYPES.md` para el detalle de cómo
agregar un tipo nuevo.

1. Cada tipo declara su propio **contrato de selectores** (`manifests.js` para
   Raspa y Gana — 6 headers + 3 deals intercambiables —, `types/ruleta/manifest.js`
   para Ruleta, una plantilla fija). Es la fuente única que comparten el script
   de sync y la app (render + panel de propiedades).
2. `app/scripts/sync-master.mjs` copia desde `INAPP-MASTER` el `<style>` →
   `assets/master.css`, los scripts de animación (raspable + ruleta, tokenizados
   donde aplica) y los fragmentos de cada tipo → `assets/fragments/*.html`, y
   **valida el contrato** de todos los tipos registrados: cada selector debe
   resolver a 1 nodo, los temas y variables CSS deben existir. Si algo se rompió,
   **aborta sin escribir nada** (la app conserva la última versión buena).
3. El motor de render de cada tipo (`types/<id>/render.ts`) parsea su fragmento
   con `DOMParser`, inyecta los valores según su contrato y ensambla el
   documento final (mismo esqueleto que `inappMaster.html`).

**Cuando edites `INAPP-MASTER`** (estilos o estructura): corre `npm run deploy`
(o `npm run sync-master` en local). Los cambios de CSS y de estructura fluyen
solos mientras las clases de los puntos editables se conserven. Si renombras una
de esas clases, la validación te dice exactamente cuál, y actualizas 1 línea del
manifiesto.

Configura la ruta del master en `app/.env` (ver `app/.env.example`):
`INAPP_MASTER_PATH=C:\DIEGO\Rappi\INAPP-MASTER`.

## Desarrollo local

```bash
cd app
npm install
npm run dev      # corre sync-master automáticamente y abre Vite en :5173
```

`npm run build` compila a `app/dist/` (también corre sync-master antes).

## Despliegue

**Una sola vez (manual):**
1. DNS: registro `A` `inapps.testingnad.space` → `178.104.225.166`.
2. En NPM (`http://178.104.225.166:81`) crear un **Proxy Host**:
   - Domain: `inapps.testingnad.space`
   - Forward: `http://inapps-builder:80`
   - SSL: solicitar cert Let's Encrypt + Force SSL + HTTP/2.

**Cada vez que quieras publicar cambios:**
```bash
cd app
npm run deploy   # sync+valida → empaqueta (tar) → ssh al VPS → docker compose up -d --build
```
Requiere `tar` y `ssh` en el PATH (Windows 11 y Git Bash los traen). Config de
host/carpeta en `app/.env` (`DEPLOY_SSH_HOST`, `DEPLOY_REMOTE_DIR`).

El build de la imagen ocurre en el VPS con `build:docker` (sin sync: los assets
ya viajan generados dentro del paquete).

## Aislamiento

- Contenedor propio con su `docker-compose.yml` y su red `default` propia.
- **Sin `ports:`** mapeados al host (ufw inactivo en el VPS → nada expuesto).
- Se une a `npm-docker_default` **solo** para que NPM lo publique; no comparte
  red con n8n, Jellyfin, Qdrant ni ninguna otra app.
- El proxy `/img-proxy/` de nginx es stateless (no almacena nada); solo añade
  CORS a las imágenes de `braze-images.com` para poder exportar PNG.

## Notas

- Las imágenes NO se suben desde el builder: se suben a Braze aparte y se pega
  la URL (`braze-images.com/...`).
- El HTML exportado (~60 KB) se pega en Braze › Custom Code.
- En el preview, `brazeBridge` es un stub que muestra los eventos como toast;
  el raspado real usa el `brazeBridge` de Braze en producción.
