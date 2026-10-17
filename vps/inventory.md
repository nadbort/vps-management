# Inventario del VPS

| Campo | Valor |
|---|---|
| Proveedor | Hetzner |
| IP pública | 178.104.225.166 |
| Sistema operativo | Ubuntu 24.04.1 LTS (Noble Numbat) |
| Usuario de acceso | root |
| Disco | 150G total (`/dev/sda1` en `/`) |
| RAM | 7.6Gi |
| Swap | 4 GB en `/swapfile` (persistente, `vm.swappiness=10`) — agregado 2026-07-12 |
| CPU | 4 vCPU AMD EPYC-Genoa @ 2.0GHz (sin GPU) |
| Docker | 27.5.1 |
| Docker Compose | v2.32.4 |
| Firewall (ufw) | **inactivo** — todo lo que Docker mapea a un puerto queda expuesto directo a internet |

_Auditado por primera vez: 2026-07-12._

## Notas

- Ya hay 4 GB de swap como colchón (antes no había). Aun así, vigilar con `free -h` /
  `docker stats` si se despliegan apps pesadas.
- **Caché de builds de Docker:** cada deploy (kobok-lector, kobok-babel, etc.) la
  hace crecer — llegó a 21 GB sin uso (liberados 2026-10-17). Cron semanal en el
  crontab de root (domingo 4:30): `docker builder prune -f --filter until=168h`,
  conserva solo la de los últimos 7 días para que los deploys sigan rápidos.
  Ver uso con `docker system df`.
- **Sin GPU:** cualquier transcoding de video (Jellyfin) sería por CPU. Un 4K AV1 no se
  puede transcodificar en tiempo real aquí — depende de Direct Play en el cliente.
- El firewall está inactivo. Cualquier `ports:` en un `docker-compose.yml` queda
  accesible desde internet sin restricción. Si se quiere endurecer esto en el futuro,
  evaluar activar `ufw` permitiendo solo 22/80/443 (y los puertos de admin como 81 de
  NPM solo por IP o vía túnel SSH).
