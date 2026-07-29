# VPS Management Agent

Documentación viva para administrar el VPS de Hetzner. Este directorio es el punto de
partida para cualquier persona o agente (Claude Code, etc.) que necesite seguir
administrando el servidor sin perder contexto.

## Orden de lectura recomendado

1. [`vps/inventory.md`](vps/inventory.md) — qué es el servidor, specs, proveedor.
2. [`vps/connection.md`](vps/connection.md) — cómo conectarse por SSH.
3. [`vps/state.md`](vps/state.md) — qué está corriendo AHORA MISMO en el VPS (fuente de verdad, actualizar cada vez que algo cambia).
4. [`vps/rclone-gdrive.md`](vps/rclone-gdrive.md) — montaje de Google Drive en `/mnt/gdrive` (infra a nivel de sistema, la usa Jellyfin).
5. [`docker/apps/`](docker/apps/) — una carpeta por aplicación desplegada, con su propia config y notas.
6. [`desktop/`](desktop/) — clientes que corren FUERA del VPS (en la máquina del
   usuario), no en el servidor. Hoy: [`hermes-desktop`](desktop/hermes-desktop/README.md),
   la app de chat por texto y voz con Hermes.

## Filosofía de este proyecto

- **Todo se despliega en Docker.** Cada aplicación vive en su propia carpeta en el VPS
  bajo `/root/<nombre>/` con su `docker-compose.yml`. Nunca se instala software directo
  sobre el sistema operativo salvo lo mínimo (Docker, ufw, fail2ban, etc.).
- **Los secretos nunca se guardan en texto plano en este repo local.** Los archivos
  `.env` reales con API keys viven SOLO en el VPS. Aquí solo se guardan `.env.example`
  (plantillas sin valores) y notas de qué variables se configuraron.
- **`vps/state.md` es la fuente de verdad.** Antes de instalar algo nuevo, léelo. Después
  de instalar/cambiar algo, actualízalo. Si `state.md` y la realidad del servidor
  difieren, confía en el servidor y corrige el archivo.
- **Cada app tiene su propia carpeta con README.** No mezclamos configuración de
  distintas apps en un solo archivo.

## Acceso rápido

```
ssh hetzner-vps
```

(alias configurado en `~/.ssh/config` de esta máquina — ver [`vps/connection.md`](vps/connection.md))
