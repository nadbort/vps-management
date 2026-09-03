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
set -euo pipefail

BACKUP_DIR="/root/insforge-backups"
# gdrive-backup: (scope drive.file, dedicado) — NO gdrive: (solo lectura,
# el que monta Jellyfin). Ver .env.example de esta carpeta.
RCLONE_REMOTE="${RCLONE_REMOTE:-gdrive-backup:BACKUPS/insforge}"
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

echo "[$(date -Iseconds)] tar del volumen de storage..."
docker run --rm \
  -v insforge_storage-data:/data \
  -v "$BACKUP_DIR:/out" \
  alpine tar czf "/out/storage-$STAMP.tar.gz" -C /data .

echo "[$(date -Iseconds)] subiendo a $RCLONE_REMOTE..."
rclone copy "$BACKUP_DIR" "$RCLONE_REMOTE"

echo "[$(date -Iseconds)] purgando backups locales de más de 14 días..."
find "$BACKUP_DIR" -mtime +14 -delete

echo "[$(date -Iseconds)] listo."
