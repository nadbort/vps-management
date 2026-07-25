# Course RAG — buscador semántico de cursos (tipo NotebookLM)

Sistema tipo NotebookLM: indexa los subtítulos (`.srt`) de los cursos que sirve
Jellyfin, los vectoriza, y expone un chat en n8n donde se pregunta algo y responde
citando el **curso, video y minuto exacto**, con un link que abre Jellyfin directo
en ese punto del video.

## Componentes

| Pieza | Dónde vive | Qué hace |
|---|---|---|
| **Qdrant** | `/root/qdrant-docker` (contenedor `qdrant`) | Base de datos vectorial. Colección `course_transcripts` (1536 dims, coseno). Red `n8n-docker_default`, puerto solo en `127.0.0.1:6333`. |
| **Indexador** | `/root/course-rag/indexer` | Script Python (`index_courses.py`) que recorre `/mnt/gdrive/Learning`, busca `.srt`, los agrupa en chunks cortos (~20s / 90 palabras, con 1 cue de solape entre chunks para no cortar frases), guarda además cada línea de subtítulo individual (`cues: [{start, text}]`) dentro del payload, los vectoriza con OpenRouter y los sube a Qdrant. Corre como contenedor on-demand (`docker compose run --rm indexer`), no queda corriendo. |
| **Workflow de n8n** | n8n → workflow **"Buscador de Cursos (RAG)"** (`jAVS0S1Qr8yEbk9I`) | Chat Trigger público → **expande/traduce la pregunta con `gpt-4o-mini`** (los cursos están en inglés, el usuario pregunta en español) → embed de la pregunta expandida → búsqueda vectorial en Qdrant (top 10) **+** búsqueda por palabra clave/raíz sobre todos los chunks → fusiona y arma contexto (hasta 14 chunks) → pregunta a `gpt-4o-mini` (respuesta detallada, paso a paso, `max_tokens: 1500`) → responde con la fuente y el link a Jellyfin. |

### Estilo de respuesta

El prompt le pide a `gpt-4o-mini` una explicación **detallada y en formato paso a
paso** (no un resumen de una línea), desarrollando el qué y el por qué de cada
paso, combinando información de varios fragmentos de contexto cuando aportan
detalles complementarios sobre lo mismo. Sigue prohibido rellenar con
conocimiento general — si el contexto deja un paso incompleto, el modelo debe
decirlo explícitamente en vez de inventarlo. La lista de "Videos relacionados"
con sus timestamps se arma aparte, en el nodo "Formatear respuesta" (no la
genera el LLM), así que siempre queda al final y con formato consistente.

## Modelos usados (vía OpenRouter, misma cuenta/key que usa Hermes)

- Embeddings: `openai/text-embedding-3-small` ($0.02 / millón de tokens — indexar
  toda la biblioteca actual cuesta fracciones de centavo).
- Respuesta del chat: `openai/gpt-4o-mini` (mismo modelo que ya usa Hermes).
- Credential en n8n: **"OpenRouter API"** (tipo Header Auth, `Authorization: Bearer
  <key>`), cargada desde `/root/.hermes/.env` — es la misma key que usa Hermes,
  reutilizada a propósito.

## Cómo reindexar (cuando se agregan cursos/subtítulos nuevos)

```bash
ssh hetzner-vps
# 1) Si agregaste videos nuevos, primero reescanea Jellyfin (necesita el item id):
TOKEN=$(cut -d= -f2 /root/.jellyfin_scan_token)
curl -X POST "http://127.0.0.1:8096/Library/Refresh?api_key=$TOKEN"
sleep 25

# 2) Reindexar
cd /root/course-rag/indexer
docker compose run --rm indexer
```

Es **idempotente**: los IDs de los puntos en Qdrant son determinísticos
(`uuid5(curso|video|chunk)`), así que correrlo de nuevo sobre contenido que no
cambió simplemente sobreescribe los mismos puntos, no duplica.

> ⚠️ Reindexado automático (cron) — **no está configurado todavía**. Se decidió no
> instalarlo sin confirmar primero con el usuario (queda como pendiente abierto,
> ver `vps/state.md`).

### Probar la búsqueda semántica sin pasar por n8n (debug)

```bash
ssh hetzner-vps
cd /root/course-rag/indexer
set -a && source index.env && set +a
python3 test_search.py "tu pregunta en texto libre"
```

## Cómo se arma el link a Jellyfin (timestamp exacto, no solo el inicio del chunk)

Cada chunk guarda `jellyfin_item_id` (resuelto contra la API de Jellyfin, matcheando
por nombre de archivo), `start_seconds` (inicio del chunk, ~20s de ventana) y,
desde la mejora de precisión, también `cues`: la lista de líneas de subtítulo
individuales que componen el chunk, cada una con su propio timestamp.

Al responder, el nodo "Construir contexto" (función `pickTimestamp` en el Code
node) no usa directamente `start_seconds` — primero corre el mismo detector de
keywords/combos de teclado sobre **cada cue del chunk por separado** y usa el
timestamp de la cue con mejor puntaje. Si el match fue solo semántico/vectorial
(ninguna cue puntual matcheó), cae de vuelta a `start_seconds` del chunk como
antes. Resultado: para preguntas con keyword claro (atajos de teclado, términos
técnicos) el link salta al **segundo exacto de la frase**, no a un punto ~10-20s
antes.

El link final:

```
https://nadtube.testingnad.space/web/index.html#!/video?id=<item_id>&startPositionTicks=<segundos*10000000>
```

`startPositionTicks` es el formato de Jellyfin (1 segundo = 10,000,000 ticks).

> Limite conocido: esta precisión depende de que el keyword/combo se detecte
> textualmente en alguna cue. Para preguntas puramente conceptuales sin un
> término léxico claro (que solo encuentran el chunk por similitud semántica),
> no hay forma de acotar más sin embeddings por cue individual — mucho más caro
> (10-20x más llamadas de embedding) y no se justifica hoy con el tamaño de la
> biblioteca.

## Acceder al chat

**URL pública:** https://n8n.testingnad.space/webhook/b827f701-040a-4ff6-bebb-ead128fa3481/chat

⚠️ **Sin autenticación.** Cualquiera con el link puede usarlo (y consumir créditos
de OpenRouter). Es un pendiente abierto — ver `vps/state.md`. Si se quiere
proteger, el Chat Trigger de n8n soporta Basic Auth nativo (`authentication:
basicAuth` en el nodo).

## Búsqueda híbrida + traducción (por qué no alcanzaba solo con embeddings)

Problemas detectados en producción, en orden:

1. **Atajos de teclado casi idénticos para el embedding.** "Ctrl+O" vs "Ctrl+M"
   son semánticamente casi lo mismo para el modelo de embeddings — el chat decía
   "no hay información" para preguntas que sí estaban en las transcripciones, en
   un video distinto al que devolvía la búsqueda vectorial.
2. **Los cursos están narrados en inglés, el usuario pregunta en español.** Un
   término técnico como "precomposición" no siempre asocia bien con "precomp" o
   "precomposition" solo por similitud semántica cross-idioma.
3. **El keyword-match original era substring exacto y unidireccional** — la
   keyword "precomposition" (generada por el LLM al traducir) nunca hace match
   contra el texto real "precomp" (abreviatura), porque "precomposition" no es
   substring de "precomp".

Solución final, en el nodo "Construir contexto" y los que lo alimentan:

1. **Expansión/traducción de la consulta** (nodos "Expandir consulta" +
   "Parsear expansion"): antes de buscar, se le pide a `gpt-4o-mini` que traduzca
   la pregunta al inglés (`search_query`, usado para el embedding) y genere 3-8
   palabras clave/jerga técnica en inglés (`keywords`, ej. para "precomposición"
   devuelve `precomposition`, `precomposing`, `nested composition`).
2. **Búsqueda vectorial** (nodo "Buscar en Qdrant", top 8) sobre `search_query`
   ya traducida, no sobre el texto original.
3. **Búsqueda por palabra clave/raíz** (nodo "Traer todos los chunks" — trae todo
   el corpus, hoy ~237 chunks — y el Code node hace matching). El match es por
   **prefijo de 6 caracteres** en vez de substring exacto (`precomposition` y
   `precomposing` comparten los primeros 6 caracteres — `precom` — con
   `precomp`, así que matchean), y junta palabras separadas por guion
   (`pre-compose` → `precompose`) antes de comparar. Palabras cortas (<5
   caracteres) exigen match exacto para no generar ruido. Los combos de teclado
   (`Ctrl+O`, etc.) se siguen detectando aparte, por substring exacto de variantes
   `ctrl`/`control` × separador `-`/espacio/`+`, que es más preciso para ese caso.

Los resultados de ambas búsquedas se fusionan (sin duplicados, prioridad a los
matches de keyword) y se cortan a 10 chunks antes de mandarlos al LLM. El prompt
del LLM también se endureció para que no rellene con conocimiento general de
After Effects cuando el contexto no tiene el procedimiento exacto — antes se
detectó un caso donde citaba una fuente real pero describía el procedimiento de
memoria en vez de leerlo del contexto.

> Nota de escala: "Traer todos los chunks" pide hasta 1000 puntos a Qdrant en cada
> pregunta — con la biblioteca actual (~237 chunks) es instantáneo y sin costo
> extra de OpenRouter (el filtrado es JS local, no otra llamada al LLM). Si la
> biblioteca crece a varios miles de chunks, esto hay que revisarlo (paginar, o
> mover el filtro de keywords a un índice de texto completo dentro de Qdrant en
> vez de traer todo a n8n). La expansión de consulta sí agrega una llamada extra
> a `gpt-4o-mini` por pregunta (además de la de respuesta final) — costo
> despreciable pero duplica la latencia del LLM en cada búsqueda.

## Notas técnicas / decisiones

- El indexador corre en su propio contenedor (`python:3.12-slim`, sin
  dependencias externas — solo `urllib`/`json`/`re` de la stdlib) con
  `/mnt/gdrive/Learning` montado **read-only**.
- El indexador se conecta a dos redes Docker (`n8n-docker_default` para llegar a
  Qdrant, `npm-docker_default` para llegar a Jellyfin por nombre de contenedor).
- El workflow de n8n tiene un segundo disparador manual ("Disparador de prueba" +
  "Simular pregunta") que alimenta la misma cadena de nodos — sirve para probar
  el pipeline con `n8n execute` sin depender del webhook. No se usa en producción,
  no hace falta borrarlo.
- Tras publicar/activar un workflow con `n8n publish:workflow`, **hay que
  reiniciar el contenedor de n8n** (`docker compose restart` en
  `/root/n8n-docker`) para que el webhook quede realmente activo — el proceso en
  memoria no recarga solo.
