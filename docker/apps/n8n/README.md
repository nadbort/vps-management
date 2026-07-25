# n8n

Automatización de workflows (n8n.io). **Preexistente** — no fue desplegado por este
proyecto de documentación, solo se documenta aquí para continuidad.

- Carpeta en el VPS: `/root/n8n-docker`
- Dominio: `https://n8n.testingnad.space/` (proxeado por Nginx Proxy Manager)
- Puerto interno: 5678 (mapeado 1:1 al host)

## docker-compose.yml (referencia, copia real está en el VPS)

```yaml
services:
  n8n:
    image: docker.n8n.io/n8nio/n8n
    restart: always
    ports:
      - "5678:5678"
    environment:
      - GENERIC_TIMEZONE=America/Bogota
      - TZ=America/Bogota
      - WEBHOOK_URL=https://n8n.testingnad.space/
    volumes:
      - ./n8n_data:/home/node/.n8n
```

## Comandos útiles

```bash
ssh hetzner-vps
cd /root/n8n-docker
docker compose logs -f      # ver logs
docker compose restart      # reiniciar
docker compose pull && docker compose up -d   # actualizar a la última imagen
```

Los datos (workflows, credenciales, ejecuciones) están en `./n8n_data` — respaldar esa
carpeta si se necesita backup.
