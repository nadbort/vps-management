# Nad-Budget

App personal de presupuesto: reparte cada ingreso en 4 categorías (esencial /
no esencial / imprevisto / ahorro) con planeación base cero, captura de gastos
por Telegram clasificados por un LLM (OpenRouter) y dashboard planeado vs
gastado.

- **Repo**: `github.com/nadbort/Nad-Budget` (privado). Rama principal: **`master`**
  (no `main`). Código en `/root/dev/nad-budget`; `/root/nad-budget` es el checkout
  gestionado por CI (`git reset --hard origin/master` en cada deploy — no editar a mano).
- **Estado**: desplegado 2026-10-02. Contenedor `nad-budget-web` (nginx: dashboard
  React/Vite estático + proxy del webhook de Telegram). Dominio previsto
  `budget.testingnad.space` (ver "Pendiente").
- **Backend**: InsForge COMPARTIDA (`/root/insforge`), tablas `budget_*`
  (`budget_macro_categories`, `budget_concepts`, `budget_periods`,
  `budget_allocations`, `budget_transactions`, `budget_telegram_link`,
  `budget_schema_migrations`). Migraciones: `insforge/migrations/*.sql` en el repo,
  aplicadas por `scripts/migrate.sh` vía `docker exec insforge-postgres-1 psql`.

## Deploy (push a `master`)

`.github/workflows/deploy.yml` → SSH con llave dedicada (`github-actions-deploy-nad-budget`,
restringida con `command=` en `authorized_keys` a `scripts/remote-deploy.sh`; secretos
`DEPLOY_SSH_KEY`/`DEPLOY_SSH_HOST` en el repo) → `remote-deploy.sh`: git reset →
migrar (con el dashboard viejo sirviendo) → desplegar edge function → `docker compose
build` + `up -d`. `/root/nad-budget/.env` (no versionado) trae `VITE_INSFORGE_URL` y
`VITE_INSFORGE_ANON_KEY` (se hornean en el build).

## Edge function del bot

`budget-telegram-webhook` (código en el repo), desplegada por `scripts/deploy-function.sh`
(upsert vía API admin: **POST** crea, **PUT** solo actualiza una existente — un PUT a
una función nueva da 404). Telegram le pega a `https://<dominio>/budget-telegram-webhook`;
el nginx del contenedor lo proxea a `insforge-deno-1:7133` (nombre único a propósito:
el alias `deno` existe también en `medicai-insforge`). Solo POST (GET → 403).

**Los secretos de InsForge son globales a la instancia**, por eso llevan prefijo:
`BUDGET_TELEGRAM_BOT_TOKEN`, `BUDGET_TELEGRAM_LINK_SECRET`, `BUDGET_OPENROUTER_API_KEY`,
`BUDGET_LLM_MODEL` y `BUDGET_STT_MODEL` (opcionales; modelo de clasificación y de transcripción de notas de voz), `BUDGET_APP_USER_ID` (uuid del usuario en `auth.users`).
Se crean con `POST /api/secrets`.

## Backup

Sin sistema propio: el `backup.sh` diario (3am) de la InsForge compartida respalda la
instancia entera. Verificado 2026-10-02: un dump manual incluye las 7 tablas `budget_*` y
subió a `gdrive-backup:BACKUPS/insforge`. Restore de la instancia entera, no por proyecto
(ver `docker/apps/insforge/README.md`). El código y la edge function viven en git.

## Publicación (hecho 2026-10-02)

- DNS Namecheap: registro A `budget` → `178.104.225.166`.
- NPM: Proxy Host id 9 `budget.testingnad.space` → `nad-budget-web:80`, cert Let's Encrypt
  id 10 (vence 2026-12-31, renovación automática de NPM), Force SSL + HTTP/2.
  (Esta versión de NPM rechaza `letsencrypt_agree`/email en `meta` al crear el cert por API:
  solo acepta `{"dns_challenge": false}`.)
- Secretos creados: `BUDGET_TELEGRAM_BOT_TOKEN`, `BUDGET_TELEGRAM_LINK_SECRET`,
  `BUDGET_OPENROUTER_API_KEY` (misma key que usa kobok-lector).
- Webhook de Telegram → `https://budget.testingnad.space/budget-telegram-webhook`
  (antes apuntaba a un túnel cloudflared de la PC de desarrollo).

## Pendiente

- Vincular el chat: `/start <BUDGET_TELEGRAM_LINK_SECRET>` en @nadBudgetBot (el usuario dueño,
  `BUDGET_APP_USER_ID`, ya está fijado — es la cuenta global `diegovisualcom@gmail.com`,
  creada 2026-09-03 desde Kobok).
