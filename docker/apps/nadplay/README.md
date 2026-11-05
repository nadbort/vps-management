# NadPlay

Clon de YouTube sobre la carpeta de Drive de NadTube: lee los videos de
`/mnt/gdrive`, sube videos nuevos, permite renombrar, elegir miniatura desde un
fotograma y crear playlists. No toca Jellyfin ni la base de InsForge.

- Carpeta y código: `/root/nadplay` (repo git local, sin remoto todavía).
- Contenedor: `nadplay`, sin puertos publicados; solo `npm-docker_default` +
  `insforge_default`.
- Redeploy: `cd /root/nadplay && docker compose up -d --build`. Tests: `npm test`.
- Dominio: https://play.testingnad.space (ver "Publicación").

## Cómo funciona

- **Lectura**: `/mnt/gdrive` montado read-only en `/media` (`rslave`). Escanea cada
  2 min; solo procesa videos nuevos. Un escaneo con 0 videos (montaje caído) no
  cambia nada.
- **Metadatos**: SQLite en `data/nadplay.db` + `data/thumbs/`. Copia cada 24 h a
  `NADTUBE/_nadplay-backup` en Drive. Renombrar solo cambia el título en NadPlay:
  no renombra el archivo en Drive ni se refleja en Jellyfin.
- **Subida**: fragmentos de 32 MB a `data/uploads/`, valida con ffprobe y envía con
  rclone a `NADTUBE/Learning/Subidas`. Queda reproducible en 1-2 min.
- **Reproducción**: directa con Range. Casi toda la biblioteca es HEVC/AV1; si el
  navegador no la decodifica, ffmpeg convierte en vivo a H.264 720p (uno a la vez,
  ~5.7x tiempo real, ~240 MB).
- **Login**: cuenta de InsForge + lista `ALLOWED_EMAILS` en `.env`. Cookie propia
  firmada con `SESSION_SECRET`, 30 días.

## ⚠️ rclone: subir SIEMPRE por ID de carpeta

`rclone/rclone.conf` (fuera de git) tiene solo tokens `drive.file`, copiados de
`gdrive-backup`. `drive.file` NO ve las carpetas que no creó, así que una ruta por
nombre como `nadtube:Learning/...` crea un `Learning` DUPLICADO dentro de NADTUBE
en vez de fallar (pasó el 2026-11-05 durante el desarrollo; ya corregido). Por eso:

- `nadtube-learning:` = `root_folder_id` del `Learning` original (subidas).
- `nadtube:` = `root_folder_id` de NADTUBE (solo `_nadplay-backup`).

El token comparte client_id con `gdrive-backup`, así que también alcanza los backups
de InsForge. Para aislarlo haría falta un OAuth client propio.

## Publicación (hecho 2026-11-05)

- DNS Namecheap: registro A `play` → `178.104.225.166`.
- NPM: Proxy Host id 12 `play.testingnad.space` → `nadplay:3000`, cert Let's Encrypt
  id 13 (renovación automática), Force SSL, HTTP/2, block exploits. En Advanced:

```nginx
proxy_buffering off;
proxy_request_buffering off;
proxy_read_timeout 3600s;
client_max_body_size 64m;
```
