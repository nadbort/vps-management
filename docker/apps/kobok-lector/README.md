# Kobok Lector

Lector de obras complejas en español (filosofía, historia, sagas literarias
extensas) con memoria de contexto en 3 niveles — Global (Mundo Real) /
Universo o Saga / Libro específico — y búsqueda en cascada antes de gastar
una consulta nueva a un LLM. Fork de `kobok-babel` (app hermana de
aprendizaje de idiomas): reusa su pipeline de EPUB, el lector con
paginación/selección y el patrón de auth+deploy contra InsForge, pero es
una app completamente independiente con un propósito distinto — no hay
"vocabulario desconocido" que traducir, hay conceptos/referencias/lore que
vale la pena anotar una sola vez y no volver a pagar por redefinir.

- **Repo**: `kobok-lector` (`github.com/nadbort/kobok-lector`, privado),
  repo Git propio separado de este — mismo patrón que `kobok-babel`.
- **Arquitectura completa**: `docs/plan.md` y `CLAUDE.md` dentro del repo de
  la app.
- **Estado**: ✅ **Desplegado y público** (desde 2026-09-08). Contenedor
  `kobok-lector-web-1`, publicado por NPM en `lector.testingnad.space` →
  `kobok-lector-web-1:3000` (TLS Let's Encrypt). 104 tests (`node --test`,
  apps/web) + 21 (api-types) y `next build` real en verde antes de
  desplegar.

**2026-09-09**: dos cambios de producto sobre la memoria de 3 niveles
(`db/migrations/0002_*.sql` en el repo de la app, tablas vacías al migrar,
sin backfill necesario):
- Cada concepto guardado ahora trae `category` (persona/lugar/evento/
  objeto/organización/idioma_o_término/concepto/obra/otro — para íconos) y
  `related_terms` (0-6 términos conectados, clickeables en la UI para
  "saltar" a un lookup nuevo sin volver a seleccionar texto en el libro).
- **`lector_sagas` y `lector_concepts_saga` pasaron de compartidas entre
  todos los usuarios a PRIVADAS por usuario** — dos usuarios que lean la
  MISMA saga (ej. ambos crean "Canción de Hielo y Fuego") no se ven entre
  sí, cada uno arma su propia colección. `lector_concepts_global` (Mundo
  Real) sigue compartida sin cambios — un hecho histórico/filosófico real
  es objetivamente el mismo sin importar quién lo lee.
- **Import de PDF** (`@kobok-lector/pdf-import`): mismo pipeline de lectura
  que EPUB — extrae texto+imágenes con `pdfjs-dist` y las reconstruye como
  el mismo `content_html` tokenizado (una sección por página, sin OCR, sin
  reconstrucción de layout multi-columna, sin detección de capítulos).
- **Unificación de vocabulario+conceptos en un solo flujo**: `/api/lookup`
  y `/api/concepts/lookup` (dos pestañas separadas, "Vocabulario" con
  niveles Nueva/En progreso/Dominada/Ignorar + "Concepto/Referencia") se
  reemplazaron por un único `/api/context/lookup` — CUALQUIER selección de
  texto se clasifica en una de 12 categorías fijas (`general_vocabulary`,
  `technical_concept`, `real_person`, `fictional_character`,
  `real_location`, `fictional_location`, `real_historical_event`,
  `fictional_event`, `real_organization_movement`, `fictional_faction`,
  `fictional_system_magic`, `real_work_text`), y el nivel (global/saga/book)
  se DERIVA server-side de esa categoría (nunca se le pide `is_fictional`
  al LLM aparte — es 100% deducible del nombre de la categoría, evita
  respuestas internamente inconsistentes). El subrayado en el lector ahora
  colorea por categoría (12 colores fijos, ver `WordSheet.tsx`/
  `packages/selection`), no por nivel de dominio — el sistema de niveles
  (Nueva/En progreso/Dominada/Ignorar) se eliminó de la UI. El botón único
  "Agregar" es puramente visual (confirma "Guardado ✓"), no persiste nada
  nuevo — la memoria de 3 niveles ya guarda todo sola en la cascada.
  `lector_definitions`/`lector_terms`/`lector_term_meanings` quedan en el
  schema sin código que las use (aditivo, no se borraron). Sin migración de
  esquema — `category` ya era `text` sin CHECK constraint.
- **Botón "Eliminar"** reemplaza al "Agregar" original (que no hacía nada —
  el guardado ya es automático en la cascada): `/api/concepts/delete` borra
  la fila del nivel donde esté guardada y el lector quita el resaltado al
  instante. Para `scope: 'global'` borra la fila COMPARTIDA entre todos los
  usuarios (es una caché pública, no hay "mi copia" a nivel global) —
  aceptable con un solo usuario real hoy, revisar si la app suma más
  usuarios.
- **Bug real en producción, encontrado y corregido el mismo día**: un
  concepto cacheado ANTES de la unificación de taxonomía (categoría vieja
  tipo "persona"/"lugar") crasheaba toda la app al volver a mostrarlo —
  `WordSheet.tsx` accedía a `CATEGORY_INFO[categoría].color` sin verificar
  que la categoría fuera una de las 12 reconocidas. El usuario lo reportó
  con un video; se reprodujo con Playwright (mouse drag real de
  EXACTAMENTE 2 palabras en escritorio — con 3+ el flujo pasa por la barra
  de selección, otra rama de código, sin el bug). Corregido con un chequeo
  que degrada a "sin badge" ante cualquier categoría no reconocida en vez
  de reventar. 3 filas viejas encontradas y borradas en
  `lector_concepts_global` para que se regeneren frescas.

## Backend: InsForge COMPARTIDO con kobok-babel (mismo criterio, segunda app real)

La instancia de InsForge en `/root/insforge` (ver
`docker/apps/insforge/README.md`) ahora sirve a DOS proyectos reales:
kobok-babel y este. Mismas API keys (`INSFORGE_API_KEY`/
`NEXT_PUBLIC_INSFORGE_ANON_KEY`, no se generaron nuevas), mismo Postgres,
mismo schema `public` compartido.

**Convención de prefijo de tabla, definida en la práctica por primera vez
acá** (el README de InsForge la dejaba pendiente "a definir con el segundo
proyecto real"): **todas** las tablas de kobok-lector van prefijadas
`lector_` — incluida la tabla de control de migraciones
(`lector_schema_migrations`, NO `schema_migrations`, que ya usa
kobok-babel para lo suyo en la misma base). Confirmado sin colisión
(`\dt public.*` muestra ambos juegos de tablas coexistiendo). Cualquier
proyecto futuro sobre esta misma instancia debería seguir el mismo patrón:
un prefijo corto y propio en TODAS sus tablas, sin excepción.

El bucket de Storage de esta app (`kobok-lector`, público) es propio —
creado vía `POST /api/storage/buckets {bucketName: "kobok-lector",
isPublic: true}` contra la instancia compartida.

## Modelo de lookup enciclopédico: DeepSeek + `:online` vía OpenRouter

El nivel nuevo (memoria de 3 niveles, `/api/concepts/lookup`) NO usa
Perplexity ni ningún servicio separado — usa OpenRouter con el modelo
`deepseek/deepseek-v4.1-flash:online` (env `OPENROUTER_CONCEPT_MODEL`;
reemplazó a `deepseek-v4-flash-0731` el 2026-10-06 — ~25% más rápido, misma
precisión),
mismo `OPENROUTER_API_KEY` que el resto de las llamadas. El sufijo
`:online` agrega búsqueda web real (vía Exa) a cualquier modelo de
OpenRouter — mucho más barato que un modelo con búsqueda nativa tipo Sonar
Pro (~$0.0076 por consulta grounded, confirmado con pruebas reales, contra
~$15/M tokens de salida de Sonar Pro). El id del modelo va **pineado a una
versión concreta** — el alias `deepseek/deepseek-v4-flash-latest` NO es
invocable en OpenRouter (probado: HTTP 400 "not a valid model ID") —
actualizar `OPENROUTER_CONCEPT_MODEL` a mano cuando DeepSeek saque una
versión nueva de la familia "flash".

Las citas que devuelve el modelo vienen en
`choices[0].message.annotations[].url_citation.{url,title}` (confirmado
contra la API real, no documentado en ningún lado de OpenRouter) — siempre
trae un número fijo (5 en las pruebas), sin relación con la relevancia real
del término, así que la UI las muestra como "fuentes de referencia"
secundarias, nunca como prueba de verificación.

Prompt de clasificación probado con 8 casos reales (filosofía —
Spinoza/Kant—, lore de sagas ficticias —Canción de Hielo y Fuego—, hechos
históricos reales dentro de una novela —Cien años de soledad—, y spoilers
puntuales de trama) — clasificó los 8 correctamente, incluidos los casos
ambiguos a propósito (evento histórico real narrado dentro de ficción →
'global'; cargo ficticio recurrente en la saga → 'saga'; giro de trama
puntual → 'book').

## Despliegue

Desplegado por primera vez 2026-09-08.

```bash
ssh hetzner-vps
cd /root
git clone git@github.com:nadbort/kobok-lector.git
cd kobok-lector
cp apps/web/.env.example .env && chmod 600 .env
# rellenar: OPENROUTER_API_KEY (reusa la de kobok-babel/gbrain/hermes-agent),
# INSFORGE_API_KEY/NEXT_PUBLIC_INSFORGE_ANON_KEY (las YA generadas de la
# instancia compartida, no crear nuevas), NEXT_PUBLIC_INSFORGE_URL
# (reusa https://api-babel.testingnad.space, ver abajo), DATABASE_URL
# (mismo host/password que kobok-babel, host "postgres" en insforge_default)
ssh hetzner-vps bash /root/insforge/backup.sh   # backup puntual antes de migrar (instancia compartida)
docker compose build web
docker compose run --rm web bash scripts/migrate.sh   # solo tablas lector_*
docker compose up -d
```

Llave SSH de deploy dedicada y restringida (nueva, distinta de la de
kobok-babel): `github-actions-deploy-kobok-lector`, entrada en
`authorized_keys` del VPS con `command="bash
/root/kobok-lector/scripts/remote-deploy.sh"`. Secrets de GitHub Actions:
`DEPLOY_SSH_KEY`, `DEPLOY_SSH_HOST`. Deploy automático en cada push a
`main` (mismo mecanismo que kobok-babel: `git reset --hard` + build +
migrar + `docker compose up -d`).

**`NEXT_PUBLIC_INSFORGE_URL` reusa el gateway público que ya expone
kobok-babel** (`https://api-babel.testingnad.space`) — es instancia-wide,
no app-específico, así que no hace falta un Proxy Host nuevo solo para
esto (el nombre "babel" en la URL es cosmético/heredado, no funcional).

## Gotcha real encontrado al desplegar: colisión del alias Docker `web`

Docker Compose le da a cada contenedor un alias DNS igual al nombre de su
*servicio* (acá `web`, igual que en kobok-babel) — y ese alias se registra
en TODAS las redes a las que se une el contenedor, **incluida la red
externa compartida `npm-docker_default`**. Como kobok-babel y kobok-lector
llaman los dos `web` a su servicio, al desplegar este segundo contenedor
quedaron **dos contenedores respondiendo al mismo nombre `web`** en esa red
compartida — el Proxy Host de `babel.testingnad.space` (que apuntaba a
`web`) pasó a tener resolución DNS ambigua/no determinística, con riesgo
real de que NPM le mandara tráfico al contenedor equivocado de forma
intermitente.

**Corregido 2026-09-08** en ambos Proxy Hosts: usar el **nombre único del
contenedor** (`kobok-babel-web-1` / `kobok-lector-web-1`, siempre presente
además del alias de servicio) como `forward_host`, nunca el alias
compartido `web`. Ver la advertencia agregada en
`docker/apps/nginx-proxy-manager/README.md` — **cualquier app nueva que se
una a `npm-docker_default` con un servicio compose llamado `web` (u otro
nombre genérico ya usado por otra app) debe configurar su Proxy Host contra
el nombre del contenedor, no contra el nombre del servicio.**

## Import de PDF (2026-09-09), mismo pipeline de lectura que EPUB

Nuevo paquete `@kobok-lector/pdf-import`: extrae texto + imágenes
embebidas de un PDF con `pdfjs-dist` (sin renderizar páginas — nunca
`node-canvas`) y las reconstruye como el MISMO `content_html` tokenizado
(`.lt-tok`) que produce el import de EPUB, para que el lector no distinga
entre formatos. Una sección por página (sin detección de capítulos en
v1). Detalle completo del algoritmo y limitaciones (sin OCR, heurística de
párrafos por posición, sin multi-columna) en
`packages/pdf-import/README.md` del repo de la app.

**Tres gotchas reales de producción que solo aparecen en un build de
Docker de verdad** (nunca en local — si se toca este paquete a futuro,
verificar siempre contra un `docker build` real antes de dar por
resuelto):
1. `skipLibCheck: true` obligatorio — los tipos de `pdfjs-dist` 6.x asumen
   TS ≥5.7 (TypedArrays genéricos), este repo pinea TS 5.6.
2. `pdfjs-dist/standard_fonts/*.pfb` (sustitución de glifos para PDFs sin
   fuentes embebidas, el caso más común) no sobrevive el tracer de
   `output: standalone` de Next.js — Turbopack empaqueta el JS de pdfjs
   dentro de un chunk, así que esos archivos de DATOS (leídos por ruta en
   runtime, no importados) quedan invisibles para el tracer. Corregido
   copiándolos a mano en `apps/web/Dockerfile` a `/app/pdfjs-standard-fonts/`.
3. El "fake worker" de pdfjs-dist (SIEMPRE necesita uno, hasta en Node)
   tampoco se resolvía — `import()` dinámico apuntando a una ruta que no
   existe en el bundle. Corregido con un import estático de efecto lateral
   de `pdf.worker.mjs` al principio de `pdf-import/src/index.ts`.

Verificado de punta a punta contra un `docker build` real (imagen de
prueba, contenedor corriendo, import real vía HTTP) antes de desplegar, y
de nuevo contra producción real después de desplegar — no solo tests
unitarios.

## Feed de resaltados → Zettelkasten de NOTES AI (2026-10-10)

`GET https://lector.testingnad.space/api/zettelkasten/feed` devuelve la
lista COMPLETA de resaltados con `send_to_zettelkasten = true` (interruptor
"Enviar al Zettelkasten" en el editor de resaltados; migración 0004). Lo
consume el bridge de NOTES AI desde el PC del usuario cada 5 min (conexión
saliente, nada que abrir en el VPS). Kobok nunca escribe en el vault.

Variables en `/root/kobok-lector/.env` (gitignorado):
- `ZETTELKASTEN_FEED_TOKEN` — Bearer compartido con el bridge (va en el
  `.env` de NOTES AI como `KOBOK_LECTOR_FEED_TOKEN`). Vacía = ruta 404.
- `ZETTELKASTEN_FEED_USER_ID` — `0f8c7144-…` (diegovisualcom@gmail.com).
- `PUBLIC_BASE_URL=https://lector.testingnad.space`.

Ante un fallo de la base responde 5xx, nunca `items: []`: el bridge borra
las notas cuyos ids dejan de aparecer.

## Admin + catálogo compartido de libros (2026-10-17)

Commit `d29717c`, migración `0005_shared_catalog.sql`. Un admin importa libros, les agrega el
audio y los publica desde `/admin`; todo usuario con sesión ve los libros
publicados, pero su progreso, resaltados y notas son suyos. La memoria de conceptos de nivel Libro pasó a ser por usuario (`lector_concepts_book.user_id`) y cada lector elige su propia saga para un libro ajeno (`lector_user_book_sagas`).

- **Quién es admin:** variable `ADMIN_EMAILS` en `/root/kobok-lector/.env`
  (separada por comas; hoy `diegovisualcom@gmail.com`). Solo emails que YA
  tienen cuenta: InsForge no exige verificar el email al registrarse, así
  que un email libre lo podría registrar cualquiera. Cambiarla requiere
  recrear el contenedor (`docker compose up -d` en `/root/kobok-lector`).
- **Catálogo abierto:** las cuentas de InsForge son compartidas, así que
  "todo usuario" incluye cualquier cuenta de cualquier app de la instancia.
- **Un libro publicado no se puede borrar** (trigger en la base): borrarlo
  arrastraría los datos de todos sus lectores. Primero se retira del catálogo.

## Backup/restore

El backup es de la instancia compartida de InsForge, no específico de esta
app — ver `docker/apps/insforge/README.md` y `docker/apps/insforge/backup.sh`
en este mismo repo. Un restore de ese backup trae de vuelta los datos de
kobok-lector junto con los de kobok-babel y cualquier otro proyecto que
cuelgue de la misma instancia; no hay manera de restaurar solo kobok-lector
de forma aislada con este mecanismo.

## Rendimiento de carga del lector (2026-10-15)

Mismo problema y mismo arreglo que kobok-babel (ver "Rendimiento de carga
del lector" en `docker/apps/kobok-babel/README.md`): el lector bajaba el
`content_html` de todas las secciones (~5 MB en los libros más grandes).
Ahora pide solo el capítulo actual, con prefetch del siguiente (commit
`f1bdc42` en kobok-lector). El gzip de
JSON en el proxy `api-babel` ya cubre a esta app también, porque usa esa
misma API.

## Audiolibro sincronizado (2026-10-16)

Botón 🎧 del lector: el usuario sube el MP3 del libro (uno o varios
archivos) y el reproductor resalta palabra por palabra (commit `505db7b`).
Lo que importa a nivel servidor:

- **ffmpeg corre DENTRO del contenedor web** (`apk add ffmpeg` en el
  Dockerfile), con `nice -n 10` para no robarle CPU a las otras apps. Un
  job a la vez (cola en memoria del proceso).
- **Disco temporal:** la subida (partes de 5 MB, hasta 1.5 GB por libro) y
  los intermedios van a `AUDIO_WORK_DIR` (default `/tmp/kobok-audio`, dentro
  del contenedor, sin volumen). Se borra al terminar cada job.
- **Un deploy (o restart) mata un job en curso** — la UI lo marca como
  interrumpido a los 15 min sin progreso y el usuario lo vuelve a subir.
- **Resultado:** un `.m4a` (AAC mono 48 kbps, ~21 MB/h) por capítulo en el
  Storage de InsForge (`books/<bookId>/audio/<runId>/`, límite de InsForge
  50 MB por objeto) + tiempos por palabra en `lector_book_audio` y
  `lector_book_section_audio` (migración `0004_book_audio.sql` — comparte
  número con `0004_highlights_send_to_zettelkasten.sql`, sin problema
  porque `migrate.sh` registra el nombre completo del archivo). Al
  reemplazar un audio los `.m4a` viejos quedan en el Storage (sin borrado).
- **Sincronización:** Whisper vía OpenRouter (`OPENROUTER_STT_MODEL`,
  default `openai/whisper-large-v3-turbo`, ~US$0.012/hora de audio, mismo
  `OPENROUTER_API_KEY`) solo para obtener tiempos; el texto mostrado es el
  del EPUB. Ninguna variable nueva es obligatoria en el `.env`.
