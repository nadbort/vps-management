#!/usr/bin/env bash
# Backup diario de la instancia COMPARTIDA de InsForge (todos los proyectos
# que cuelguen de ella a la vez — ver README.md de esta carpeta para qué
# implica que sea compartida). Vive en /root/insforge/backup.sh en el VPS,
# cron diario 3am:
#   0 3 * * * /root/insforge/backup.sh >> /root/insforge-backups/backup.log 2>&1
#
# Nombres de contenedor/volumen asumidos (proyecto de compose = nombre del
# directorio, `insforge`, sin container_name explícito en el compose oficial
# ni en el override): `insforge-postgres-1`, volumen `insforge_storage-data`.
# Verificar con `docker ps` / `docker volume ls` tras el primer `up` si esto
# no calza (por ejemplo si se clona el repo con otro nombre de carpeta).
#
# Storage: espejo INCREMENTAL en Drive (desde 2026-10-17), no un tar diario.
# Antes se hacía un `tar czf` del volumen entero cada noche y se guardaban 14
# en el VPS: el audio de los audiolibros ya viene comprimido, así que cada
# audiolibro terminaba ocupando ~16 veces su tamaño en disco. Ahora:
#   - `storage/`                  espejo exacto del volumen (solo sube lo
#                                 nuevo/cambiado);
#   - `storage-archive/<fecha>/`  lo que ese día se borró o se sobrescribió
#                                 del espejo (--backup-dir), así un borrado
#                                 accidental no se pierde; se purga a los
#                                 STORAGE_ARCHIVE_DAYS días.
# Nada del storage queda en el disco del VPS.
set -euo pipefail

BACKUP_DIR="/root/insforge-backups"
# gdrive-backup: (scope drive.file, dedicado) — NO gdrive: (solo lectura,
# el que monta Jellyfin). Ver .env.example de esta carpeta.
# Desde 2026-10-19 usa el client_id propio (proyecto rclone-jellyfin), no el
# compartido de rclone. Con drive.file cada client_id solo ve lo que creó, así
# que el destino es una carpeta nueva: BACKUPS/insforge (la del client_id
# viejo) sigue en Drive, accesible solo con el remote gdrive-backup-legacy:.
RCLONE_REMOTE="${RCLONE_REMOTE:-gdrive-backup:BACKUPS-VPS/insforge}"
STORAGE_VOLUME_DIR="$(docker volume inspect insforge_storage-data --format '{{.Mountpoint}}')"
STORAGE_ARCHIVE_DAYS=30
STAMP="$(date +%Y%m%d)"

mkdir -p "$BACKUP_DIR"

echo "[$(date -Iseconds)] pg_dump..."
# SIN -t: asignar un pseudo-TTY a un `docker exec` cuyo stdout es binario
# (formato -Fc de pg_dump) corrompe el archivo — confirmado 2026-09-02 en el
# primer ensayo real de restore (`pg_restore` fallaba con "could not read
# from input file: end of file" pese a que el archivo llegaba íntegro al
# VPS, checksum idéntico — el dump ya nacía corrupto en el propio `docker
# exec -t`). Sin `-t`, stdout es un pipe crudo, no una pty.
docker exec insforge-postgres-1 pg_dump -U postgres -Fc insforge \
  > "$BACKUP_DIR/db-$STAMP.dump"

echo "[$(date -Iseconds)] subiendo dumps a $RCLONE_REMOTE..."
rclone copy "$BACKUP_DIR" "$RCLONE_REMOTE" --include 'db-*.dump'

echo "[$(date -Iseconds)] espejo del storage ($STORAGE_VOLUME_DIR) -> $RCLONE_REMOTE/storage..."
rclone sync "$STORAGE_VOLUME_DIR" "$RCLONE_REMOTE/storage" --create-empty-src-dirs \
  --backup-dir "$RCLONE_REMOTE/storage-archive/$STAMP"

echo "[$(date -Iseconds)] purgando storage-archive de más de $STORAGE_ARCHIVE_DAYS días..."
# Por el NOMBRE de la carpeta (fecha del día en que se archivó), no con
# --min-age: los archivos movidos a --backup-dir conservan su fecha de
# modificación original, así que --min-age los borraría el mismo día.
CUTOFF="$(date -d "-$STORAGE_ARCHIVE_DAYS days" +%Y%m%d)"
# `|| true`: la carpeta no existe hasta el primer día en que algo se borra o
# se pisa, y sin esto `set -e` + pipefail cortan el script acá.
{ rclone lsf --dirs-only "$RCLONE_REMOTE/storage-archive" 2>/dev/null || true; } | tr -d '/' | while read -r day; do
  if [[ "$day" =~ ^[0-9]{8}$ && "$day" < "$CUTOFF" ]]; then
    rclone purge "$RCLONE_REMOTE/storage-archive/$day"
  fi
done

echo "[$(date -Iseconds)] purgando dumps locales de más de 14 días..."
find "$BACKUP_DIR" -name 'db-*.dump' -mtime +14 -delete

echo "[$(date -Iseconds)] listo."
