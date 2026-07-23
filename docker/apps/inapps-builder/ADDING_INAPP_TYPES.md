# Cómo agregar un tipo de inapp nuevo (con su icono de dashboard)

Guía de referencia para agregar un tipo de inapp nuevo (p. ej. "Tejo") al
constructor, siguiendo el mismo patrón usado para **Ruleta**. Úsala como
prompt/checklist en la próxima sesión — no hace falta releer todo el código,
basta con seguir estos pasos y mirar los archivos de Ruleta como ejemplo.

## 0. Punto de partida

- El tipo nuevo debe existir como plantilla en `INAPP-MASTER` (típicamente
  `templates/<id>.html` + su CSS dentro de `inappMaster.html` + opcionalmente
  un script de animación en el mismo `<script>` del raspable, después de un
  marcador tipo `/*SCRIPT <ID>*/`).
- Decide si el tipo tiene **variantes intercambiables** (como los 6 headers /
  3 deals de Raspa y Gana → usa el motor genérico de `manifests.js`) o si es
  una **plantilla fija** con campos propios (como Ruleta → módulo a mano,
  ver abajo). La mayoría de tipos nuevos serán plantillas fijas.

## 1. Modelo de datos — `src/types/<id>/model.ts`

- Define el zod schema con `...baseFields` (de `src/types/shared.ts`) +
  `type: z.literal('<id>')` + los campos propios del tipo.
- Exporta `create<Id>Design(name?)` con los defaults.
- Referencia: `src/types/ruleta/model.ts`.
- Registra el nuevo schema en el `z.discriminatedUnion` de `src/model.ts` y
  re-exporta `create<Id>Design`/el tipo TS ahí también.

## 2. Selectores del fragmento — `src/types/<id>/manifest.js` (+ `.d.ts`)

- Un objeto plano `{ nombreDeCampo: 'selector CSS' }` apuntando al fragmento
  real de `INAPP-MASTER` (fuente única de verdad, la consumen tanto
  `render.ts` como `sync-master.mjs`).
- Exporta también las listas de ids/clases núcleo de las que depende el
  script de animación del tipo (si tiene una), para que la validación de
  contrato las chequee.
- Referencia: `src/types/ruleta/manifest.js`.

## 3. Motor de render — `src/types/<id>/render.ts`

- Importa el fragmento sincronizado (`../../template/assets/fragments/<id>.html?raw`)
  y su script si aplica (`../../template/assets/<id>.script.js?raw`).
- `buildInner(design, mode)`: `DOMParser` + inyecta cada campo por selector.
  En modo `'preview'` estampa `data-slot`/`data-field`/`contenteditable` tanto
  en los nodos de texto/imagen **como en los contenedores de cada sección**
  (header, cuerpo, resultado…) — si solo se estampan los nodos hoja, un clic
  en el área no-textual de un botón "sube" hasta el `data-slot="bg"` del
  wrapper general y selecciona la pestaña equivocada. Ver el bug real que
  esto causó y su fix en `src/types/ruleta/render.ts`.
- Si un campo de imagen puede quedar vacío (URL opcional), nunca hagas
  `setAttribute('src', '')` — el navegador reinterpreta un `<img src="">`
  como "recarga el documento actual". Usa un pixel transparente inerte
  (`TRANSPARENT_PX` en `ruleta/render.ts`) en su lugar.
- `bodyScript(design, mode)`: el script que va al final del `<body>`.

## 4. Export PNG — `src/types/<id>/export.ts`

- `isRevealed(iframe)` / `applyRevealed(doc)`: cómo detectar y reproducir (sin
  correr la animación completa) el estado final del tipo para la captura PNG.
- Si el tipo usa `mask-image` en CSS (íconos recoloreados por tema, como los
  premios de la ruleta): `html-to-image` no lo soporta. Hay un override ya
  genérico en `src/export/exporters.ts` (`.icono-color-tema`) que lo
  reemplaza por `background-image` solo durante la captura — reutilízalo si
  el tipo nuevo usa la misma clase, o agrega un override similar si usa otra.

## 5. Panel de propiedades — `src/types/<id>/PropertiesPanel.tsx`

- Un componente con su propio `tabbar` + `prop-body` (no hay abstracción
  compartida de tabs entre tipos — cada tipo es dueño de su lista de tabs).
- Reusa los inputs genéricos de `src/components/inputs.tsx`
  (`Field/Text/Url/Area/Num/Check/Empty/BgEditor`) — no dupliques esos.
- Escribe los campos vía `setFieldValue('<id>.<path>.<a>.<b>', valor)` (el
  store resuelve dot-paths con índices numéricos de array genéricamente,
  ver `setByPath` en `src/store/store.ts`) — así la edición inline (WYSIWYG)
  desde el iframe y la edición desde el panel quedan sincronizadas gratis.

## 6. Registrar el tipo — `src/types/registry.tsx`

Agrega una entrada a `REGISTRY` con `id/label/description/icon/createDesign/
buildInner/bodyScript/isRevealed/applyRevealed/PropertiesPanel`. Esto es lo
único que necesitan tocar `build.ts`, `exporters.ts`, `PropertiesPanel.tsx` y
`Dashboard.tsx` — todos despachan por `REGISTRY[design.type]`.

## 7. Sync-master — `scripts/sync-master.mjs`

- Copia el fragmento del tipo nuevo a `assets/fragments/<id>.html`.
- Si tiene script de animación propio, extráelo del `<script>` compartido
  (mismo patrón que `/*SCRIPT RULETA*/`) → `assets/<id>.script.js`.
- Valida sus selectores (`flattenSelectors()` del manifest del tipo) y sus
  clases núcleo en el CSS, igual que ya se hace para Ruleta.
- Corre `node scripts/sync-master.mjs` y confirma que reporta el tipo nuevo
  sin errores antes de seguir.

## 8. Icono de la card del dashboard

```bash
# 1. Agrega una entrada a ICON_SPECS en app/scripts/generate-dashboard-icons.mjs:
#    { id: '<id>', prompt: '<descripción visual>. ${STYLE_SUFFIX}' }
# 2. Corre el script (la API key de OpenRouter NUNCA se commitea):
cd app
OPENROUTER_API_KEY=sk-... node scripts/generate-dashboard-icons.mjs <id>
```

Notas importantes (aprendidas generando los iconos de Raspa y Gana/Ruleta):
- El modelo usado es **`openai/gpt-image-2`** vía OpenRouter
  (`POST https://openrouter.ai/api/v1/images`, ver el script para el request
  exacto). **No soporta fondo transparente real** en este proveedor —
  `background: 'transparent'` da 400 ("Accepted: auto, opaque"). Por eso el
  prompt le pide un **fondo sólido oscuro `#1e222b`** (el mismo color de
  `--panel-2` en `index.css`) en vez de transparencia — así el icono se
  integra en la card sin caja blanca alrededor.
- El script genera a 1024×1024; conviene reducirlo (256×256 basta, se
  muestra a 72×72 en la card) con `sharp` instalado **temporalmente**
  (`npm install --no-save sharp`, resize + `png({ compressionLevel: 9 })`,
  **sin** pasar `quality`/`palette` — esas opciones fuerzan cuantización a
  paleta y en nuestras pruebas eso perdía el canal alfa; como ahora el fondo
  es sólido no hace falta alfa, pero igual evita esas opciones si algún tipo
  futuro sí necesita transparencia real de otro proveedor). Desinstala
  `sharp` (`npm uninstall sharp`) al terminar — no es una dependencia del
  proyecto.
- El resultado (`src/assets/dashboard-icons/<id>.png`, unos 50-90 KB) sí se
  commitea — es un asset estático, no un secreto.

## 9. Verificación

- `npm run sync-master` sin errores.
- `npm run build` (tsc + vite) sin errores.
- Dashboard: la card nueva aparece, crea un diseño del tipo correcto.
- Preview: click-to-edit en cada sección selecciona la pestaña correcta;
  escribir inline en el iframe se refleja en el panel (y viceversa).
- Export HTML pegado en Braze (o abierto suelto) funciona igual que el preview.
- Export PNG antes y después del estado "revelado" luce como el preview.

---

## Apéndice: tipos de CANVAS LIBRE (no plantilla fija) — el "Inapp estático"

Los pasos de arriba asumen un tipo **plantilla fija** (Raspa y Gana, Ruleta:
estructura predefinida con campos concretos). El **Inapp estático**
(`src/types/estatico/`) es un patrón distinto — **canvas libre**: una lista
ordenada de bloques arbitrarios que el usuario arrastra, reordena y edita.
Si necesitas otro tipo así (o extender este), ten en cuenta:

- **Catálogo, no fragmentos del master.** `estatico/catalog.ts` define cada
  bloque (átomo/molécula/organismo) con sus `fields`, `defaults` y una función
  `render(props, ctx)` que arma el HTML **concatenando clases**. Se usan
  plantillas inline (derivadas de `DOCUMENTACION-COMPONENTES-INAPP.md` + los
  fragmentos reales del master) en vez del motor por-selector porque:
  1. los átomos (texto, imagen, ícono, spacer…) **no existen** como fragmentos
     en el master, y
  2. las **variaciones por clase** (tamaño/peso/alineación/color, familia de
     imagen…) se modelan como campos `select` cuyo `value` ES la clase CSS — el
     motor por-selector inyecta valores, no alterna clases. Por eso no toca
     `manifests.js` ni `sync-master.mjs` (pero sí depende de que las clases del
     catálogo existan en el CSS del master; sync-master ya valida las núcleo).
- **Modelo (anidado, con bloques-grupo):** `nodes: (ContainerNode | LooseNode)[]`.
  Un `ContainerNode` (`role:'container'`, `padding/gap/align`,
  `children: Block[]`) es un `contenedor-padding-*` que aloja componentes; un
  `LooseNode` (`role:'loose'`, `block`) es un bloque independiente (hoy solo el
  footer, ver `LOOSE_KINDS`). Regla de producto: **los componentes van dentro
  de un contenedor; el footer es de nivel superior.**
  Un `Block` es a su vez **recursivo**: puede traer sus propios
  `children?: Block[]` si su definición del catálogo marca `isGroup: true`
  (p.ej. la molécula `text-group`, que además restringe qué `kind`s admite via
  `allowedChildKinds` — ver `isKindAllowedIn()`). Esto da un tercer nivel:
  contenedor → grupo → átomos. Todo el código que ubica/mueve bloques usa
  helpers que funcionan a **cualquier profundidad**, no solo "hijo directo de
  un contenedor": `locateBlock(d, id)` → `{nodeIndex, path: number[]}` (path
  es la cadena de índices bajando por `children`, largo 1 = hijo directo, largo
  2 = nieto dentro de un grupo, etc.); `childrenArrayAt(d, loc)` → el array
  mutable + índice donde vive; `findChildrenArray(d, parentId)` → el array de
  hijos de un contenedor **o** de un bloque-grupo por su id (mismo helper para
  ambos casos); `parentIdOf(d, loc)` → el id del padre inmediato.
  La selección (`selectedSlot`) guarda el id de un contenedor, de un bloque (a
  cualquier profundidad), o `'bg'` (por eso `SlotId` se relajó a `string`).
  `activeContainerId()` decide dónde cae un componente nuevo al hacer clic: si
  el bloque seleccionado es él mismo un grupo, cae ahí dentro; si no, cae en su
  padre inmediato. Paths de edición inline se arman igual, con un segmento
  `.children.<k>` extra por cada nivel de anidamiento
  (`nodes.<i>.children.<j>.children.<k>.props.<key>`).
  Migración `v2→v3` en `migrations.ts` convierte el modelo plano anterior a
  esta estructura (sin bloques-grupo aún en ese momento).
- **Contenedor configurable:** `buildDocument` acepta un hook opcional
  `REGISTRY[type].containerClass(d)` (default `contenedor-padding-centrado
  gap-lg`); el estático lo usa para exponer padding/gap/alineación.
- **DnD:** paleta = `useDraggable` (`data.type='palette-*'`); lista de capas =
  filas `useDraggable` (handle) + `useDroppable` para reordenar sin
  `@dnd-kit/sortable` (no está instalado). Un bloque-grupo es droppable como
  `{drop:'node', role:'group'}` (= "entra en este grupo", igual que un
  contenedor) además de arrastrable como cualquier hijo — ver `BlockRow` en
  `LibraryPanel.tsx`, que se llama a sí mismo recursivamente para pintar los
  hijos de un grupo. `App.tsx#onDragEnd` resuelve el padre real con
  `locateBlock`/`parentIdOf` (no asume "el contenedor de nivel superior").
  Mutaciones en `store.ts`: `addComponent/removeChild/moveChild/
  duplicateChild/moveChildToContainer`, todas generalizadas sobre
  contenedor-o-grupo; `duplicateChild` clona profundo (`deepCloneBlock`) para
  que un grupo duplicado no comparta ids con sus hijos originales.
- **Edición inline:** cada bloque estampa `data-slot=<id>` en su raíz y
  `data-field="<blockPath>.props.<key>" contenteditable` en los textos; el
  `setByPath` genérico del store resuelve ese dot-path (con índice numérico),
  a cualquier profundidad.

### Staging (importante — NO es el mismo destino que `npm run deploy`)

`npm run deploy` publica a **producción** (`/root/inapps-builder-docker` →
NPM → `inapps.testingnad.space`). El **staging** es un contenedor aparte,
levantado **a mano** (el `docker-compose.yml` del dir NO lo describe):

```bash
# desde docker/apps/inapps-builder/  (build:docker NO corre sync-master —
# los assets ya deben estar sincronizados en app/src/template/assets/)
tar czf - --exclude=app/node_modules --exclude=app/dist --exclude=.env . \
  | ssh hetzner-vps "mkdir -p /root/inapps-builder-test && tar xzf - -C /root/inapps-builder-test"
ssh hetzner-vps "cd /root/inapps-builder-test \
  && docker build -t inapps-builder-test:latest . \
  && docker rm -f inapps-builder-test; \
  docker run -d --name inapps-builder-test -p 8091:80 inapps-builder-test:latest"
# Verificar: http://178.104.225.166:8091/
```
