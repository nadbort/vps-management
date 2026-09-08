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

## ⚠️ Gotcha real: alias Docker `web` compartido entre apps en `npm-docker_default`

Docker Compose le pone a cada contenedor un alias DNS igual al nombre de su
*servicio* (`web`, `app`, etc.) — y ese alias se registra en TODAS las
redes a las que se une el contenedor, **incluida esta red externa
compartida**. Si dos apps distintas nombran su servicio principal igual
(caso real: `kobok-babel` y `kobok-lector`, ambos con un servicio `web`),
terminan **dos contenedores respondiendo al mismo nombre `web`** en
`npm-docker_default` — un Proxy Host que apunte a `web` queda con
resolución DNS ambigua/no determinística entre ambos contenedores
(confirmado 2026-09-08, ver `docker/apps/kobok-lector/README.md`).

**Regla para cualquier Proxy Host nuevo**: configurar siempre `forward_host`
con el **nombre único del contenedor** (`docker ps` — típicamente
`<carpeta>-<servicio>-1`, p.ej. `kobok-babel-web-1`), nunca con el nombre
genérico del servicio compose (`web`, `app`, `api`, ...), aunque hoy no
choque con ninguna otra app — evita que una app futura con el mismo nombre
de servicio rompa silenciosamente el ruteo de una app ya en producción.
