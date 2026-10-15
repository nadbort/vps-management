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

### Segunda ocurrencia, esta vez rompiendo producción (2026-09-18): alias `insforge`

El riesgo que anticipaba la regla de arriba se materializó, y **no fue con
`web` sino con `insforge`** — la regla aplica a CUALQUIER nombre de
servicio, no solo a los obvios.

- El 2026-09-16 se levantó `medicai-insforge` como instancia DEDICADA para
  medicai. Su override evitó con cuidado el choque de *nombre de red*
  (`medicai-insforge_default` vs `insforge_default`), pero su servicio se
  sigue llamando `insforge`, así que ambos contenedores quedaron
  registrados bajo ese mismo alias en `npm-docker_default`:

  ```
  insforge-insforge-1          aliases: [insforge-insforge-1, insforge]         172.19.0.5
  medicai-insforge-insforge-1  aliases: [medicai-insforge-insforge-1, insforge] 172.19.0.8
  ```

- El Proxy Host `api-babel.testingnad.space` (id 5, creado el 2026-09-02,
  ANTES de que existiera esta regla) seguía apuntando al nombre genérico
  `insforge` — el único de los 8 hosts que no la cumplía. Resultado: **~50%
  de las peticiones de kobok-lector Y kobok-babel se iban a la InsForge de
  medicai**, que responde `{"error":"AUTH_UNAUTHORIZED","message":"Invalid
  token"}` (401) porque no conoce esos tokens. Síntoma para el usuario:
  401 intermitentes al azar (`GET lector_sagas -> HTTP 401`), con logins y
  refreshes fallando una de cada dos veces, y sin ningún 401 registrado en
  el log de la InsForge correcta (las peticiones perdidas ni llegaban ahí).

- Cómo verificar el round-robin, desde el propio contenedor de NPM:
  ```bash
  docker exec npm-docker-app-1 sh -c 'for i in $(seq 1 10); do getent hosts insforge; done'
  # 172.19.0.8 / 172.19.0.8 / 172.19.0.5 / 172.19.0.5 / ... alternando
  ```

**Arreglo aplicado**: `forward_host` del host 5 pasó de `insforge` a
`insforge-insforge-1`, tanto en el `.conf` generado (efecto inmediato, con
`nginx -t` + `nginx -s reload`, sin downtime) como en la tabla `proxy_host`
de `/data/database.sqlite` (para que sobreviva a cualquier regeneración de
config desde la UI o una renovación de certificado). Tras el cambio: 12/12
peticiones al contenedor correcto, login y refresh 200 consistentes.

**Dos aprendizajes para no repetirlo:**

1. Las apps NO se ven afectadas por dentro: `kobok-lector-web-1`,
   `kobok-babel-web-1` y `medicai-web-1` resuelven `insforge`
   correctamente (6/6 cada una) porque cada una está unida TAMBIÉN a la red
   privada de SU InsForge, que tiene prioridad sobre la compartida (Docker
   no hace round-robin entre redes distintas, solo dentro de una misma
   red). El único contenedor vulnerable es NPM, que vive SOLO en
   `npm-docker_default` — la única red donde conviven los dos. Por eso este
   bug se ve exclusivamente a través del proxy.
2. Declarar `aliases` explícitos en el compose **no** sirve como mitigación:
   Compose agrega el nombre del servicio igual, además de los tuyos
   (verificado: `aliases = [<contenedor>, insforge, <alias-custom>]`). La
   única defensa práctica sigue siendo la regla de arriba — `forward_host`
   con nombre de contenedor único, siempre.

**Estado de los 8 Proxy Hosts (auditados 2026-09-18): todos cumplen la
regla.** Auditoría rápida:
```bash
docker exec npm-docker-app-1 node -e "
const db=require('/app/node_modules/sqlite3').verbose();
new db.Database('/data/database.sqlite').all(
  'select id,domain_names,forward_host,forward_port from proxy_host where is_deleted=0 order by id',
  (e,r)=>r.forEach(x=>console.log(x.id,'|',x.domain_names,'->',x.forward_host+':'+x.forward_port)));
"
```

## ⚠️ Gotcha: NPM no comprime JSON por defecto (2026-10-15)

`nginx.conf` de NPM trae `gzip on` **sin** `gzip_types` (o sea, solo
`text/html`) y además `proxy_set_header Accept-Encoding ""` — el backend
nunca comprime y nginx tampoco comprime `application/json`. Toda API
detrás de NPM manda su JSON **crudo**. Caso real: el lector de kobok-babel
bajaba ~5.8 MB de JSON sin comprimir por libro (~0.7 MB con gzip), ver
`docker/apps/kobok-babel/README.md`.

**Aplicado solo al host 5 (`api-babel.testingnad.space`)**, vía la pestaña
*Advanced* del Proxy Host (campo `advanced_config` — persiste en
`/data/database.sqlite`, sobrevive a regeneraciones):

```nginx
gzip_types application/json;
gzip_proxied any;
gzip_min_length 1024;
gzip_vary on;
```

Se hizo con la API de NPM (`PUT /api/nginx/proxy-hosts/5`), que regenera
`5.conf`, corre `nginx -t` y recarga sin downtime — igual que guardar desde
el panel. Verificado: `/api/docs` (3485 B) llega `content-encoding: gzip`
en 536 B; babel y lector siguen en 200.

Si otra API con respuestas JSON grandes se nota lenta (p.ej.
`api-medicai`), copiar el mismo bloque en el *Advanced* de su host. **No
agregar `text/event-stream`** a `gzip_types` en hosts con SSE: gzip
bufferiza y rompe el streaming.
