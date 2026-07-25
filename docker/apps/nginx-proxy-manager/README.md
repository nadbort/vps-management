# Nginx Proxy Manager (NPM)

Reverse proxy con panel web para gestionar dominios y certificados SSL (Let's Encrypt)
de todas las demás apps del VPS. **Preexistente** — no fue desplegado por este proyecto
de documentación, solo se documenta aquí para continuidad.

- Carpeta en el VPS: `/root/npm-docker`
- Panel de administración: `http://178.104.225.166:81` (o el dominio que se le haya
  puesto — verificar credenciales con el usuario, no se documentan aquí por seguridad)
- Puertos: 80 (HTTP), 443 (HTTPS), 81 (panel admin)

## docker-compose.yml (referencia, copia real está en el VPS)

```yaml
services:
  app:
    image: 'jc21/nginx-proxy-manager:latest'
    restart: unless-stopped
    ports:
      - '80:80'
      - '81:81'
      - '443:443'
    volumes:
      - ./data:/data
      - ./letsencrypt:/etc/letsencrypt
```

## Comandos útiles

```bash
ssh hetzner-vps
cd /root/npm-docker
docker compose logs -f
docker compose restart
```

## Importante

El puerto 81 (panel admin) está expuesto directamente a internet (ufw inactivo — ver
[`vps/inventory.md`](../../vps/inventory.md)). Cualquier dominio nuevo que se quiera
proxear (por ejemplo, si más adelante se expone algo de Hermes Agent) se configura
desde este panel.
