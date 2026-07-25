# Jellyfin

Servidor de medios (tipo Netflix/YouTube privado) para ver los cursos en video que están
en Google Drive, con progreso, orden y botón "Siguiente". Alternativa liviana y sin
telemetría a Plex.

> 📘 **Para el día a día** (agregar/eliminar cursos y poner portadas), ver la guía
> corta: [`GESTION-CURSOS.md`](GESTION-CURSOS.md).

- Carpeta en el VPS: `/root/jellyfin-docker`
- Imagen: `jellyfin/jellyfin:latest`
- Biblioteca de video: lee de `/mnt/gdrive` (montaje read-only de Google Drive —
  ver [`vps/rclone-gdrive.md`](../../../vps/rclone-gdrive.md))

## Acceso

**Público con HTTPS:** https://nadtube.testingnad.space — desde cualquier lado (celular,
etc.). Protegido por el login de Jellyfin (usuario/contraseña que creaste en el asistente
inicial). Es lo único que lo protege, así que usa una contraseña fuerte.

**Local (para admin/debug), túnel SSH:**
```bash
ssh -L 8096:localhost:8096 hetzner-vps   # luego abrir http://localhost:8096
```

### Cómo se expuso (Nginx Proxy Manager)

- Registro DNS `A`: `nadtube.testingnad.space` → `178.104.225.166` (creado por el usuario
  en su proveedor de DNS).
- Proxy Host en NPM (id 2): `nadtube.testingnad.space` → `http://jellyfin:8096`
  (por nombre de contenedor, gracias a la red compartida `npm-docker_default`).
- SSL: certificado Let's Encrypt automático (`ssl_forced`, `allow_websocket_upgrade`,
  `http2`, `block_exploits`). Se renueva solo.
- Se configuró vía la API de NPM (`http://127.0.0.1:81/api`). Para reconfigurarlo, se
  puede usar el panel web de NPM (`178.104.225.166:81`) o su API.

## docker-compose.yml (resumen)

- Puerto: `127.0.0.1:8096:8096` (solo local, no internet).
- Volúmenes:
  - `./config` → configuración y base de datos de Jellyfin.
  - `./cache` → caché de Jellyfin.
  - `/mnt/gdrive` → `/media` **read-only**, con `propagation: rslave` (ver lección abajo).
- Red: `npm-docker_default` (externa, compartida con Nginx Proxy Manager).
- `TZ=America/Bogota`.

## ⚠️ Lección aprendida: propagación del montaje (rslave)

El volumen de Google Drive se monta con `propagation: rslave` en el compose. **Sin esto**
(con la propagación `rprivate` por defecto), cuando rclone reinicia o cambia el árbol de
carpetas del Drive, el contenedor se queda con una **vista congelada/desincronizada** —
se ve carpetas que ya no existen y no se puede entrar a las nuevas. Síntoma típico: un
video "desaparece" o "no reproduce" después de mover archivos en Drive.

Si vuelve a pasar un desajuste, la secuencia de reinicio limpio es:
```bash
ssh hetzner-vps
cd /root/jellyfin-docker && docker compose down
systemctl restart rclone-gdrive.service && sleep 5
mount --make-rshared /mnt/gdrive
docker compose up -d
```

## 📺 Cómo organizar los cursos (estructura de carpetas)

La biblioteca es tipo **"Shows / Series"**. Equivalencias:

| Concepto del curso | En Jellyfin | Carpeta / archivo |
|---|---|---|
| El curso completo | Serie | Carpeta del curso |
| Un módulo | Temporada (Season) | Subcarpeta `Season 0X` |
| Una lección | Episodio | Archivo `S0XE0Y - nombre` |

**La clave es el código `S01E01`** en el nombre del archivo — eso define el orden exacto.

Estructura ideal dentro de `NADTUBE/` (que es `/media`):

```
NADTUBE/
  Curso de N8N/
    Season 01/
      S01E01 - Introducción.mp4
      S01E02 - Instalación.mp4
    Season 02/
      S02E01 - Nodos básicos.mp4
      S02E02 - Webhooks.mp4
  Motion Design School/
    Season 01/
      S01E01 - Fundamentos.mp4
```

Reglas:
- Carpetas de módulo: `Season 01`, `Season 02`... (dos dígitos).
- Archivos empiezan con `S0XE0Y`; lo que sigue al guion es libre.
- Evitar duplicados con el mismo número (ej. original + doblado juntos → Jellyfin los ve
  como dos episodios). Separar en carpetas distintas o dejar una sola versión.

## Biblioteca "Cursos" (config actual)

- Nombre: **Cursos** · Tipo: **Shows/Series** · Ruta: **`/media/Learning`**.
- **Metadatos de internet APAGADOS** (`MetadataFetchers: []` para Series/Season/Episode).
  Esto es clave: sin esto, Jellyfin intenta emparejar los nombres de carpeta con series
  de TV reales de internet e inventa coincidencias absurdas (ej. una carpeta "Learning"
  la identificó como la serie "Acampados"). Con los fetchers vacíos, usa los nombres de
  tus carpetas/archivos tal cual.

## API key para automatizar escaneos (sin interfaz)

Se creó una API key insertándola directamente en la base de datos (la interfaz de
Jellyfin no permite crearla sin navegar). Está guardada en el servidor en
`/root/.jellyfin_scan_token` (formato `TOKEN=xxxx`). Con ella se dispara un reescaneo
sin tocar la interfaz:

```bash
ssh hetzner-vps
TOKEN=$(cut -d= -f2 /root/.jellyfin_scan_token)
curl -X POST "http://127.0.0.1:8096/Library/Refresh?api_key=$TOKEN"
```

> Nota: es una API key con permisos de admin. Vive solo en el servidor. Si se quiere
> revocar: Dashboard → API Keys en la interfaz, o borrarla de la tabla `ApiKeys` en
> `config/data/jellyfin.db`.

## Reescanear la biblioteca (tras mover/agregar videos)

Jellyfin NO detecta cambios en Google Drive al instante. Después de reorganizar en Drive:

- **Vía API** (recomendado, ver arriba): `curl -X POST ".../Library/Refresh?api_key=$TOKEN"`.
- **Vía interfaz:** menú ☰ → **Panel/Dashboard** → **Bibliotecas** → 🔄 "Escanear todas".

⚠️ Si moviste archivos y el contenedor da error `Transport endpoint is not connected` o
no ve los cambios, es el problema de sincronización rclone↔Docker: usar la secuencia de
reinicio limpio de la sección "Lección aprendida: propagación" de arriba.

## 🎥 Nota sobre formatos de video y transcoding (IMPORTANTE)

**El VPS no tiene tarjeta gráfica (GPU).** Todo transcoding sería por CPU (software).

- **Direct Play (ideal):** si el dispositivo/navegador soporta el formato del video,
  Jellyfin solo reenvía el archivo → consumo casi nulo. Funciona perfecto.
- **Transcoding (a evitar):** si el cliente NO soporta el formato, Jellyfin intenta
  convertirlo al vuelo. En este servidor, un video **4K en AV1** (formato de algunos de
  los videos de NADTUBE) **NO se puede transcodificar en tiempo real** — el CPU no da.
  Resultado: no reproduce / se queda cargando.

Los videos AV1 4K **sí reproducen** en clientes que soportan AV1 nativamente
(Chrome/Edge/Firefox de escritorio, dispositivos modernos). Si un video no reproduce en
un dispositivo pero sí en el navegador del PC → es cosa del códec en ese dispositivo, NO
del servidor. Para máxima compatibilidad universal, guardar los cursos en **H.264** desde
el origen.

## Comandos útiles

```bash
ssh hetzner-vps
cd /root/jellyfin-docker
docker compose ps
docker compose logs -f
docker compose restart
# ver qué archivos ve Jellyfin dentro del montaje:
docker exec jellyfin find /media -type f -iname "*.mp4"
```

## Estado de verificación (2026-07-12)

- ✅ Jellyfin desplegado, corriendo, responde HTTP 200 en `127.0.0.1:8096`.
- ✅ Asistente inicial completado, usuario admin creado.
- ✅ Biblioteca **"Cursos"** → `/media/Learning`, metadatos internet OFF.
- ✅ Primer curso organizado y escaneado: serie **"Videos GPT Learning"** → Temporada 1
  → episodio **S01E01 - Chat GPT Learning Mode** (visible y limpio para el usuario).
- ✅ Reproducción verificada por el usuario (navegador de escritorio).
- ✅ Expuesto en `https://nadtube.testingnad.space` con SSL Let's Encrypt vía NPM.
- ℹ️ Quedan registros huérfanos en la DB de escaneos previos (rutas fuera de
  `/media/Learning`); NO son visibles al navegar por usuario. Inofensivos.
