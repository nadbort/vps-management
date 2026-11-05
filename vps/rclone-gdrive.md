# Montaje de Google Drive con rclone

Infraestructura a nivel de sistema (NO es un contenedor Docker) que monta una carpeta
de Google Drive como si fuera un disco local en `/mnt/gdrive`, en modo **solo lectura**.
Lo usa Jellyfin como biblioteca de video, pero cualquier app podría leer de ahí.

## Resumen

| Cosa | Valor |
|---|---|
| Binario | `rclone` v1.74.4 (instalado con `curl https://rclone.org/install.sh | bash`) |
| Remote | `gdrive` (tipo `drive`, scope `drive.readonly`) |
| Carpeta de Drive montada | `gdrive:NADTUBE` |
| Punto de montaje | `/mnt/gdrive` (read-only) |
| Servicio | systemd: `rclone-gdrive.service` (auto-arranca al bootear, se reinicia si falla) |
| Caché VFS | `/var/cache/rclone` (hasta 20G, para streaming fluido y seek) |
| Config | `/root/.config/rclone/rclone.conf` (⚠️ contiene client_id/secret/token — solo vive en el servidor) |
| Log | `/var/log/rclone-gdrive.log` |

## Autenticación (client_id propio)

Se creó un **client_id propio de Google** (NO el compartido de rclone, que Google retira
en 2026). Proyecto en Google Cloud Console: `rclone-jellyfin`.

- Tipo de credencial OAuth: **Desktop app**.
- Estado de la pantalla de consentimiento: **In production / Publicado** (crítico: en
  "Testing" el token caduca cada 7 días).
- La cuenta de Google autorizada es la del dueño del VPS (la que tiene los videos).
- Scope: `drive.readonly` → rclone NUNCA puede borrar ni modificar nada en el Drive.
- **Este mismo client_id/secret lo usa también `gdrive-backup:`** (backup de
  InsForge, scope `drive.file`, token propio) desde 2026-10-19 — ver
  `docker/apps/insforge/README.md`. Borrar o rotar este client en Google Cloud
  rompe los DOS: el montaje de Jellyfin y el backup.

Si el token dejara de funcionar (revocado, etc.), regenerarlo así:
1. En una máquina con navegador (ej. el PC del usuario) con rclone instalado:
   ```
   rclone authorize "drive" --drive-client-id "<CLIENT_ID>" --drive-client-secret "<SECRET>" --drive-scope drive.readonly
   ```
2. Copiar el bloque `{...}` que imprime.
3. En el servidor, editar el campo `token = {...}` en `/root/.config/rclone/rclone.conf`
   y reiniciar: `systemctl restart rclone-gdrive.service`.

## ⚠️ Lecciones aprendidas (importantes para no repetir errores)

**1. `rclone config create/update` se cuelga en esta versión.** Al pasarle el `token`
por línea de comandos, rclone intenta abrir un servidor web de OAuth interactivo (que en
un servidor sin navegador nunca responde) y se queda colgado ocupando el puerto 53682.
**Solución que funcionó:** escribir `/root/.config/rclone/rclone.conf` directamente como
archivo de texto (es un simple INI). Ejemplo del bloque:
```ini
[gdrive]
type = drive
client_id = xxxxx.apps.googleusercontent.com
client_secret = GOCSPX-xxxxx
scope = drive.readonly
token = {"access_token":"...","refresh_token":"...","expiry":"..."}
```

**2. NO usar `pkill -f "rclone ..."` para matar procesos rclone colgados.** El patrón
`-f` coincide con la línea de comando COMPLETA, incluyendo el propio comando `pkill` que
contiene el texto "rclone" → se auto-mata y la sesión SSH devuelve error 255. Usar en su
lugar `pkill -x rclone` (match exacto del nombre del binario).

**3. Detección de cambios NO es en tiempo real.** Si mueves/agregas/borras archivos en
Google Drive, `/mnt/gdrive` tarda en reflejarlo (hay `--dir-cache-time 72h` con
`--poll-interval 1m`). Y las apps que leen el montaje (Jellyfin) necesitan reescanear.
Si algo "no aparece", forzar refresco:
```
systemctl restart rclone-gdrive.service
```

**3b. Con `drive.file`, nunca escribir por nombre en carpetas ajenas.** Ese scope no ve
las carpetas que no creó: una ruta como `Learning/x` crea un `Learning` duplicado en vez
de fallar. Usar `root_folder_id` con el ID real (ver `docker/apps/nadplay/README.md`).

**4. `user_allow_other` habilitado en `/etc/fuse.conf`** — necesario para que el montaje
use `--allow-other` y así los contenedores Docker (que corren con otros UID) puedan leer
`/mnt/gdrive`.

## Comandos útiles

```bash
ssh hetzner-vps
systemctl status rclone-gdrive.service      # estado
journalctl -u rclone-gdrive.service -n 50   # logs del servicio
tail -f /var/log/rclone-gdrive.log          # log de rclone
rclone lsd gdrive:                          # listar carpetas de la raiz del Drive
ls /mnt/gdrive                              # ver el contenido montado
systemctl restart rclone-gdrive.service     # reiniciar el montaje
```

## El servicio systemd (`/etc/systemd/system/rclone-gdrive.service`)

Flags clave del `rclone mount`:
- `--read-only` — el montaje es de solo lectura.
- `--allow-other` — para que Docker pueda leerlo.
- `--vfs-cache-mode full` + `--cache-dir /var/cache/rclone` — cachea en disco los trozos
  de video que se van viendo, para que el streaming y el "adelantar" sean fluidos.
- `--vfs-cache-max-size 20G`, `--vfs-cache-max-age 168h` — límites de la caché.
- `--dir-cache-time 72h`, `--poll-interval 1m` — cachea la estructura de carpetas y
  chequea cambios cada minuto.
- `--umask 022` — archivos legibles por todos (para Docker).
