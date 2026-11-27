# KV Factory

App de nodos para crear Key Visuals (generación con APImart `gpt-image-2.5-sunburst`) + **tutor**:
Claude Code dentro de un contenedor con **Remote Control**, que se usa desde claude.ai/code o la app de
Claude con la suscripción Pro del usuario.

- **Código fuente**: `D:\PROJECTS\KV Factory` (máquina local) · repo privado `nadbort/kv-factory`.
  Dockerfile y compose versionados ahí (`Dockerfile`, `deploy/docker-compose.yml`).
- **Carpeta en VPS**: `/root/kv-factory` (`app/` código, `data/`, `tutor-home/`, `.env`, `docker-compose.yml`)
- **Contenedores** (misma imagen `kv-factory:latest`, Node 24 + pnpm + Claude Code fijo, sin autoupdate):
  - `kv-factory`: servidor Hono (API + web compilada), interno `8787`, red `npm-docker_default`, **sin puertos publicados**, `mem_limit: 768m`.
  - `kv-factory-tutor`: `claude remote-control --name "KV Factory"` (script `deploy/tutor.sh`), red propia `kv-factory_default`, `mem_limit: 1536m`. Corre como `node` (uid 1000) y solo ve `/app`: **no tiene acceso al resto del VPS** (a diferencia del Claude Code del host, que es root).
- **Dominio**: `kv-factory.testingnad.space` (registro A → 178.104.225.166). NPM proxy host #16 (cert Let's Encrypt #17, creados 2026-11-27): forward `kv-factory:8787`, Let's Encrypt + Force SSL + HTTP/2 + Block Common Exploits. Advanced:
  ```
  proxy_read_timeout 600s;
  proxy_send_timeout 600s;
  client_max_body_size 50m;
  ```
- **Agregado**: 2026-11-27

## Acceso

| Ruta | Auth |
|---|---|
| todo (web, `/api/*`, `/files/*`) | Basic Auth `KVF_USER` / `KVF_PASSWORD` |
| `/healthz` | público |

Ver usuario y contraseña: `ssh hetzner-vps "grep -E '^KVF_(USER|PASSWORD)=' /root/kv-factory/.env"`.

## Datos (`/root/kv-factory/data`, dueño uid 1000)

`projects/<kv>/` (manifest, dna, workflow, costs.jsonl, assets/, .cache/guide.jsonl del instructor),
`config/brands.json`, `config/formats.json` (biblioteca), `GAPS.md`. Los dos contenedores montan lo mismo.
`tutor-home/` = home de Claude Code en el tutor (login y sesiones). **Sin backup automático** (igual que el resto).

## Variables (`.env`, solo en el VPS, modo 600)

`APIMART_API_KEY`, `KVF_USER`, `KVF_PASSWORD` (generada con `openssl rand`), `KVF_PUBLIC_URL` (URL pública, la usa el tutor para decirle al usuario dónde abrir la app).

## Login del tutor (una vez)

```bash
ssh -t hetzner-vps docker exec -it kv-factory-tutor claude   # /login → copiar URL → pegar el código → /exit
ssh -t hetzner-vps docker attach kv-factory-tutor            # primera vez: responder "y" a "Enable Remote Control?"
                                                             # salir SIN parar el contenedor: Ctrl+P, Ctrl+Q
```

Mientras no hay sesión, el contenedor espera y lo avisa en `docker logs kv-factory-tutor`.

## Despliegue automático

`git push` a `main` de `nadbort/kv-factory` y nada más (igual que Life OS).

- `/root/kv-factory/app` es un clon del repo vía la deploy key de **solo lectura**
  `/root/.ssh/kv_factory_github_deploy_ed25519` (alias `github.com-kv-factory` en `/root/.ssh/config`;
  en GitHub: "hetzner-vps auto-deploy (solo lectura)").
- `/etc/systemd/system/kv-factory-deploy.timer` corre `kv-factory-deploy.service` cada minuto →
  `app/deploy/auto-deploy.sh`: `git ls-remote`; si hay commit nuevo, `merge --ff-only`, copia
  `deploy/docker-compose.yml` a `/root/kv-factory/`, `docker compose up -d --build` (app y tutor) y espera `/healthz`.
- Las unidades systemd están versionadas en el repo (`deploy/systemd/`).
- **Nunca editar archivos en `app/` a mano**: el merge ff-only fallaría.
- El tutor se reinicia en cada despliegue y Remote Control se reconecta solo (probado).

## Operación

```bash
systemctl status kv-factory-deploy.timer
journalctl -u kv-factory-deploy.service -n 30 --no-pager      # últimos despliegues
/root/kv-factory/app/deploy/auto-deploy.sh --force             # reconstruir sin commit nuevo
# o desde la máquina local (Git Bash, en D:\PROJECTS\KV Factory): bash deploy/deploy.sh [--force]
ssh hetzner-vps 'cd /root/kv-factory && docker compose logs --tail 30; docker exec npm-docker-app-1 curl -s http://kv-factory:8787/healthz'
```

## Renovar el login del tutor

Vence cada ~4 semanas (`docker exec kv-factory-tutor claude auth status --text` muestra la fecha). Renovar con
`ssh -t hetzner-vps docker exec -it kv-factory-tutor claude` → `/login` → `/exit`.
