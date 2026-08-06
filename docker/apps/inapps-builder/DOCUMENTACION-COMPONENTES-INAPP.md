# Documentación de Componentes In-App — Catálogo de Variaciones

> **Propósito de este documento:** Servir como contexto para un agente de IA que genera In-Apps mediante una herramienta de drag & drop sobre un canvas vacío. Describe **cada elemento arrastrable** y **todas sus variaciones** (props, valores permitidos, valores por defecto, dónde puede vivir y cómo reacciona al tema).
>
> **Fuente de verdad:** `inappMaster.html` (shell + todos los estilos), `moleculas/`, `organismos/`, `templates/`. Todo lo aquí descrito ya está en producción **excepto** *Raspa y Gana* y *Ruleta* (templates en desarrollo).
>
> **Regla mental para el agente:** una In-App = `Tema` + `Layout` + un `shell base` fijo + una pila vertical de **bloques** dentro de un **contenedor**. Cada bloque es un átomo/molécula/organismo de este catálogo con sus modificadores.

---

## 0. Índice

1. [Arquitectura y filosofía del sistema](#1-arquitectura-y-filosofía-del-sistema)
2. [Nivel canvas: Tema (`data-theme`)](#2-nivel-canvas-tema-data-theme)
3. [Nivel canvas: Layout / Posición](#3-nivel-canvas-layout--posición)
4. [Shell base (siempre presente, no arrastrable)](#4-shell-base-siempre-presente-no-arrastrable)
5. [Contenedores estructurales (dónde se sueltan los bloques)](#5-contenedores-estructurales-dónde-se-sueltan-los-bloques)
6. [ÁTOMOS](#6-átomos)
   - 6.1 Texto
   - 6.2 Imagen
   - 6.3 Logo
   - 6.4 Ícono
   - 6.5 Tag / Píldora / Sello
   - 6.6 CTA (botón)
   - 6.7 Overlay de fondo
   - 6.8 Spacer
7. [MOLÉCULAS](#7-moléculas)
   - 7.1 Headers (combinaciones)
   - 7.2 Ícono + texto
   - 7.3 Grillas de logos
   - 7.4 Footer
8. [ORGANISMOS](#8-organismos)
   - 8.1 Deal Imagen
   - 8.2 Deal HTML (con precios)
   - 8.3 Caja HTML libre
9. [TEMPLATES INTERACTIVOS](#9-templates-interactivos)
   - 9.1 Raspa y Gana *(en desarrollo)*
   - 9.2 Ruleta *(en desarrollo)*
10. [Apéndice: tabla maestra de tokens (machine-readable)](#10-apéndice-tabla-maestra-de-tokens-machine-readable)
11. [Apéndice: reglas de composición y validación](#11-apéndice-reglas-de-composición-y-validación)

---

## 1. Arquitectura y filosofía del sistema

Es **Atomic Design** puro. Jerarquía de anidamiento (de fuera hacia dentro):

```
body[data-theme]                        ← Tema (colores)
└─ .contenedorfondo-flex .inapp-*        ← Layout (posición del popup)
   ├─ .backdrop-cierre                   ← click-fuera cierra
   ├─ .contenedor-tag-flotante           ← wrapper para el tag que "sobresale"
   │  ├─ .tag-flotante-slot              ← slot opcional (tag colgando del borde)
   │  └─ .contenedorinapp-flex           ← LA TARJETA (fondo del tema o imagen)
   │     ├─ .overlay-base .overlay-*     ← degradado sobre imagen de fondo
   │     ├─ .cintillo                    ← franja decorativa (solo temas turbo)
   │     └─ [CONTENEDOR DE CONTENIDO]    ← aquí se sueltan los bloques
   │        └─ ...bloques (átomos/moléculas/organismos)
   └─ .close                             ← botón X de cierre
```

**Principios que el generador DEBE respetar:**

- **Todo es responsivo en `vw`** (viewport width). Nunca uses `px` para tamaños visibles; el sistema escala a cualquier ancho de pantalla. Los `px` solo aparecen en detalles finos (bordes, gaps internos de `.text-group`).
- **El color NUNCA se hardcodea** en los bloques. Se hereda del tema vía variables CSS (`--color-texto`, `--color-destacado`, `--subtono-1`, etc.). Cambiar `data-theme` re-pinta toda la In-App.
- **Clases = props.** Cada variación es una clase CSS combinable. El generador construye un elemento eligiendo: `[clase-base] + [tamaño] + [peso] + [alineación] + [color/modificadores]`.
- **Contenido y estructura separados.** Un mismo contenedor puede alojar cualquier bloque.

---

## 2. Nivel canvas: Tema (`data-theme`)

**Dónde se aplica:** atributo `data-theme` en `<body>`. Es global; afecta a todos los bloques.

**Valores permitidos (11 temas):**

| `data-theme` | Fondo In-App (`--bg-inapp`) | `--color-texto` | `--color-destacado` | `--subtono-1` | `--subtono-2` | Notas |
|---|---|---|---|---|---|---|
| `neon` *(default)* | degradado naranja→rojo→rosa | `#FFF4F2` | `#FFFFFF` | `#E02E19` | `#9E190D` | Marca Rappi clásica |
| `beige` | `#FFF0DD` | `#633D11` | `#B7762D` | `#F2D3AE` | `#D89950` | |
| `morado` | `#E5DCFF` | `#0B1066` | `#5C33B3` | `#C2AEF2` | `#7C52D8` | |
| `turbo` | `#248F63` (verde) | `#D1F4E4` | `#FFFFFF` | `#1F7A54` | `#15543A` | Activa `.cintillo` |
| `turbo-rest` | `#F2ED93` (amarillo) | `#534E1B` | `#302B0F` | `#DDD76D` | `#A49D36` | Activa `.cintillo` |
| `blanco` | `#FFFFFF` | `#000000` | `#000000` | `#C0C0C0` | `#2b2a2a` | |
| `pro` | `#262626` (oscuro) | `#F9F9F9` | `#F8B76F` (dorado) | `#1D1D1D` | `#191919` | **CTA y tags con estilo propio** |
| `pro-black` | `#E8E8E8` | `#646464` | `#000000` | `#FFFFFF` | `#0F0F0F` | **CTA y tags con estilo propio** |
| `celeste` | `#D9F1FF` | `#1A566F` | `#0F3749` | `#BBDEFB` | `#90CAF9` | |
| `rts-diamante` | degradado gris→negro | `#e2e2e2` | `#FFFFFF` | `#2F2F2F` | `#808080` | Restaurantes premium |
| `oscuro` | `#000000` | `#FFFFFF` | `#FFFFFF` | `#212121` | `#9c9c9c` | |

**Variables adicionales de cada tema (contenedores internos: deals, premios, ruleta):**

| Variable | Rol | Valor típico | Excepción `pro`/`pro-black` |
|---|---|---|---|
| `--fondo-contenedor` | fondo de cajas internas | `#ffffff` | `#1D1D1D` / `#D8D9D9` |
| `--cantidad-transparencia` | opacidad de ese fondo | `0.25` | `0.94` |
| `--border-contenedor` | borde de cajas internas | `#F7F8F9` | `transparent` / `#D2D2D2` |

**Semántica de las variables (cómo las usa el agente):**
- `--color-texto`: color por defecto de TODO texto.
- `--color-destacado`: color del texto resaltado (`.text-destacado`), íconos teñidos, CTA `cta-tema`, centro de ruleta.
- `--subtono-1`: fondo de deals, cajas de premio, ruleta y franja de precios.
- `--subtono-2`: acentos secundarios.

> ⚠️ **Los temas `pro` y `pro-black` tienen reglas propias** para CTA (dorado en vez de verde) y para el tag de descuento. El agente no necesita gestionarlas: se aplican solas por CSS. Solo hay que saber que **existen** para no forzar colores.

---

## 3. Nivel canvas: Layout / Posición

**Dónde se aplica:** clase en `.contenedorfondo-flex` (junto a la clase base). Define cómo aparece el popup sobre la pantalla.

| Clase | Posición | Ancho tarjeta | Border-radius | Botón X | Uso típico |
|---|---|---|---|---|---|
| `inapp-center` *(default)* | Centrado vertical | `90vw` | `8vw` (todo) | debajo de la tarjeta | Modal clásico |
| `inapp-bottom` | Pegado abajo (sheet) | `100vw` | `10vw` (solo arriba) | encima de la tarjeta | Bottom sheet |
| `inapp-top` | Pegado arriba | `90vw` | `6vw` (todo) | esquina sup. derecha | Banner superior |
| `inapp-full-screen` | Pantalla completa | `100vw` | `0` | flotante abajo-centro | Takeover total |

**Reglas de layout:**
- `inapp-bottom`: el footer añade `padding-bottom: 20vw` extra (para el gesto de cierre).
- `inapp-full-screen`: `min-height: 100vh`, contenido centrado verticalmente; suele combinarse con **imagen de fondo + overlay + `.safe-area-content`**.

---

## 4. Shell base (siempre presente, no arrastrable)

Estos elementos **se generan siempre** en toda In-App; el usuario no los arrastra pero el agente debe emitirlos:

| Elemento | Clase | Función | Configurable |
|---|---|---|---|
| Backdrop | `.backdrop-cierre` | capa oscura semitransparente que cierra al click | no |
| Wrapper tag flotante | `.contenedor-tag-flotante` | permite que el tag flotante sobresalga del borde | no |
| Slot tag flotante | `.tag-flotante-slot` | vacío por defecto (`:empty { display:none }`) | sí (ver 6.5) |
| Tarjeta | `.contenedorinapp-flex` | el "papel" con fondo del tema o imagen | fondo (ver abajo) + `con-padding-top` (ver 6.5) |
| Overlay | `.overlay-base .overlay-*` | degradado sobre imagen de fondo | sí (ver 6.7) |
| Cintillo | `.cintillo` | franja decorativa; **solo visible en `turbo`/`turbo-rest`** | no |
| Botón cerrar | `.close` | la X | no |

**Fondo de la tarjeta — 2 modos:**
1. **Color del tema (default):** no se hace nada, usa `var(--bg-inapp)`.
2. **Imagen de fondo:** se inyecta la variable inline:
   ```html
   <div class="contenedorinapp-flex" style="--bg-image: url('URL-IMAGEN-FONDO');">
   ```
   La imagen va `center / cover` sobre el color del tema. **Al usar imagen de fondo casi siempre se activa un `.overlay-*`** para legibilidad del texto.

---

## 5. Contenedores estructurales (dónde se sueltan los bloques)

Antes de soltar cualquier átomo/molécula, debe existir un **contenedor de contenido** dentro de la tarjeta. Es la "zona soltable".

| Clase | Padding | Alineación hijos | Cuándo usar |
|---|---|---|---|
| `contenedor-padding-centrado` | `5vw` lados, gap vertical | centrados, columna | **El más común.** Textos, botones, listas. |
| `contenedor-padding-izquierda` | `5vw`, `width: fit-content` | pegados a la izquierda | Contenido alineado a la izquierda |
| `contenedor-no-padding` | `0` | full-width | Imágenes full-bleed, carruseles |

**Modificadores de espaciado (gap entre bloques hijos):**

| Clase | Gap |
|---|---|
| `gap-xs` | `2vw` |
| `gap-sm` | `3vw` |
| `gap-md` | `4vw` |
| `gap-lg` | `6vw` |

**Modificadores de padding:**
- `sin-padding-top` → `padding-top: 0`
- `sin-padding-bottom` → `padding-bottom: 0`
- `con-padding-bottom` → agrega `padding-bottom: 5vw`
- `con-padding-top` → agrega `padding-top: 5vw`. Se usa sobre `.contenedorinapp-flex` para separar el contenido del tag flotante que sobresale por el borde superior (ver 6.5 y 11.11)

**Modificadores de alineación (Flexbox) reutilizables:**
- `items-center` → hijos centrados (default)
- `items-start` → hijos a la izquierda (además reposiciona imágenes/logos a `left`)
- `container-fit` → contenedor se ajusta al ancho del contenido
- `invertir-orden` → `flex-direction: row-reverse`. Invierte el orden de los hijos en cualquier contenedor flex **en fila** (ej. en `mol-fila-icono` pasa el ícono de la izquierda a la derecha). No usar en contenedores en **columna** (ej. `mol-columna-icono`): ahí invertiría verticalmente en vez de lateralmente.

**Agrupador lógico:** `.text-group` (con `gap-*`) agrupa textos que deben ir juntos (ej. antetítulo + título) sin separarse del resto del layout.

**Ejemplo de zona soltable típica:**
```html
<div class="contenedor-padding-centrado gap-lg">
  <!-- aquí se sueltan los bloques -->
</div>
```

---

## 6. ÁTOMOS

### 6.1 Texto

**Elemento base:** `<span>`, `<h1>`…`<h6>` o `<p>` (semántica libre). Recibe: **[tamaño] + [peso] + [alineación] + [color opcional]**.

**Variación — Tamaño (obligatorio, 1):**

| Clase | font-size | line-height | Rol semántico |
|---|---|---|---|
| `text-h1` | `13.5vw` | `13.7vw` | Display gigante (número/precio protagonista) |
| `text-h2` | `8vw` | `8.16vw` | Título principal |
| `text-h3` | `5.4vw` | `6.21vw` | Subtítulo / título medio |
| `text-h4` | `4.6vw` | `5.29vw` | Título pequeño |
| `text-body1` | `3.8vw` | `4.94vw` | Cuerpo estándar |
| `text-body2` | `3vw` | `3.9vw` | Cuerpo secundario |
| `text-legal` | `1.8vw` | `2vw` | Términos y condiciones |

**Variación — Peso / fuente (obligatorio, 1):**

| Clase | Fuente | Uso |
|---|---|---|
| `regular` | PP Object Sans | Cuerpo |
| `medium` | PP Object Sans Medium | Énfasis suave |
| `bold` | PP Object Sans Bold | Títulos |
| `heavy` | PP Object Sans Heavy | Máximo impacto (precios) |

**Variación — Alineación (opcional, 1):**
`align-left` · `align-center` · `align-right` · `align-justify`

**Variación — Color (opcional):**

| Clase | Efecto |
|---|---|
| *(ninguna)* | `var(--color-texto)` — color base del tema |
| `text-destacado` | `var(--color-destacado)` — color de acento del tema |
| `text-tachado` | tachado (`line-through`), para precio anterior |

**Ejemplos:**
```html
<h1 class="text-h1 align-center bold">¡Gánate un iPhone!</h1>
<span class="text-h3 regular">¡Hoy es tu día de suerte!</span>
<span class="text-h2 bold text-destacado">Raspa y gana</span>
<span class="text-body1 regular text-tachado">Antes $49.000</span>
<span class="text-legal align-center">Aplican términos y condiciones.</span>
```

---

### 6.2 Imagen

Dos familias según cómo manejan la altura. **Elige familia + tamaño + alineación.**

**Estructura HTML:**
```html
<div class="[familia-tamaño] [alineación]">
  <img src="URL">
</div>
```

**Familia A — `img-estatica-*` (contenedor rígido, recorta con `object-fit: cover`):**

| Clase | Ancho | Aspect-ratio | Radius | Uso |
|---|---|---|---|---|
| `img-estatica-xs` | `40vw` | `1/1` | `4vw` | Miniatura cuadrada |
| `img-estatica-sm` | `60vw` | `1/1` | `4vw` | Imagen producto cuadrada |
| `img-estatica-md` | `65vw` | `72/55` | `4vw` | Imagen horizontal |
| `img-estatica-full` | `100%` | `2/1` | `0` | Banner full-width |

**Familia B — `img-auto-*` (ancho fijo, alto libre con `object-fit: contain`, NO recorta):**

| Clase | Ancho | Altura | Uso |
|---|---|---|---|
| `img-auto-xs` | `30vw` | automática | Ilustración pequeña con transparencia |
| `img-auto-sm` | `40vw` | automática | Ilustración media |
| `img-auto-md` | `65vw` | automática | Ilustración grande |
| `img-auto-full` | `100%` | automática | Imagen que conserva su proporción |

> **Regla de decisión:** ¿la imagen debe llenar un marco exacto aunque se recorte? → `img-estatica-*`. ¿Es un PNG con transparencia / debe verse completa? → `img-auto-*`.

**Variación — Alineación (opcional):** `align-left` · `align-center` *(default)* · `align-right` (o los equivalentes `img-align-left/center/right`).

---

### 6.3 Logo

Marca del aliado. Cuatro presentaciones:

| Clase | Forma | Tamaño | Posición | Uso |
|---|---|---|---|---|
| `logo-panoramico` | rectángulo | `50vw × 9vw`, radius `2vw` | en flujo | Logo horizontal |
| `logo-cuadrado` | cuadrado | `20vw × 20vw`, radius `2vw` | en flujo | Logo cuadrado |
| `atomo-logo-flotante` | cuadrado | `14vw × 14vw`, radius `1.5vw` | **absoluto**, esquina sup-izq | Logo sobre una imagen/deal |
| `logo-cuadrado-fluido` | cuadrado | 100% de su celda | dentro de grilla | Para grillas de logos (ver 7.3) |

**Estructura:**
```html
<!-- Logo cuadrado en flujo -->
<div class="atomo-logo-wrapper">
  <div class="logo-cuadrado"><img src="URL"></div>
</div>

<!-- Logo flotante (dentro de un deal / imagen) -->
<div class="atomo-logo-flotante"><img src="URL"></div>
```
La imagen hija se ajusta sola con `object-fit: cover`.

---

### 6.4 Ícono

Imagen pequeña, normalmente SVG. Puede ir suelto o dentro de una molécula ícono+texto (7.2).

**Elemento base:** `<img>` o `<span>` con clase `atomo-icono` + **[tamaño]**.

**Variación — Tamaño:**

| Clase | Tamaño |
|---|---|
| `icon-sm` | `4vw` |
| `icon-md` | `8vw` |
| `icon-lg` | `12vw` |
| `icon-xl` | `18vw` |

**Variación — Color / teñido (opcional pero potente):**

| Modo | Cómo | Resultado |
|---|---|---|
| Original | `<img class="atomo-icono icon-sm" src="URL">` | Ícono con sus colores originales |
| Teñido con tema | `<span class="atomo-icono icon-lg icono-color-tema" style="--icono-url: url('URL-SVG')">` | Silueta pintada con `--color-destacado` (usa el SVG como máscara) |

**Ejemplos:**
```html
<!-- Ícono a color original -->
<img src="URL-check.svg" class="atomo-icono icon-sm" alt="Check">

<!-- Ícono teñido con el color del tema -->
<span class="atomo-icono icon-lg icono-color-tema"
      style="--icono-url: url('URL-descuento.svg');"
      role="img" aria-label="Descuento"></span>
```

---

### 6.5 Tag / Píldora / Sello

Elementos gráficos de etiqueta (normalmente imágenes PNG/SVG con el texto ya renderizado).

| Elemento | Clase | Tamaño máx | Posición | Uso |
|---|---|---|---|---|
| Píldora / Tag | `pildora-tag-img` | alto `9vw`, ancho `80vw` | en flujo | "Exclusivo Pro", "Nuevo", etc. |
| Sello | `sellos-img` | alto `10vw`, ancho `80vw` | en flujo | Sello de garantía/marca |
| Tag flotante | contenido del `.tag-flotante-slot` | igual que píldora | **flotando sobre el borde superior** de la tarjeta | Tag que "cuelga" medio dentro/medio fuera |
| Tag de descuento (deal) | `atomo-tag-top-right` | texto | **absoluto**, esquina sup-der de un banner | "50% OFF" sobre un deal (ver 8.2) |

**Estructura:**
```html
<!-- Píldora / tag normal (en flujo) -->
<img src="URL-TAG" class="pildora-tag-img" alt="Exclusivo Pro">

<!-- Sello -->
<img src="URL-SELLO" class="sellos-img" alt="Sello">

<!-- Tag flotante (va DENTRO de #tag-flotante-slot del shell base) -->
<div class="tag-flotante-slot" id="tag-flotante-slot">
  <img src="URL-TAG-FLOTANTE" class="pildora-tag-img" alt="Tag">
</div>
```

> El tag de descuento (`atomo-tag-top-right`) cambia solo de color en temas `pro`/`pro-black` (fondo gris claro). Por defecto es mostaza `#E8B900` con texto negro.

**Checkbox "Tag de RTS flotante":**

Es un caso particular y predefinido del tag flotante (no un tag genérico configurable por URL). Cuando el usuario activa el checkbox correspondiente en la herramienta:

1. Se inyecta este bloque fijo dentro de `.contenedor-tag-flotante` (dentro de `#tag-flotante-slot`):
   ```html
   <div class="tag-flotante-slot" id="tag-flotante-slot">
     <img src="https://braze-images.com/appboy/communication/assets/image_assets/images/6a5fa754d985e50088052cbb/original.png?1784653652" class="pildora-tag-img" alt="Exclusivo Pro">
   </div>
   ```
2. Se agrega la clase `con-padding-top` a `.contenedorinapp-flex` **por defecto**, para separar el contenido de la tarjeta del tag que sobresale por el borde superior (sin esto, el contenido queda pegado contra el tag).

**Select independiente — quitar el espacio (`con-padding-top`):**
Además del checkbox del tag, debe existir un control aparte (select/checkbox) que permita **remover `con-padding-top` de `.contenedorinapp-flex`** sin desactivar el tag flotante. Por defecto ese espacio queda activado; si el usuario lo desactiva, el tag sigue flotando igual (traslape 50/50 sobre el borde) pero el contenido de la tarjeta ya no tiene el aire extra arriba.

---

### 6.6 CTA (botón)

Botón de acción. Estructura: contenedor `.atomo-caja-cta` → `<a>` con `.cta-base` + **[variante de color]** → `<span class="txt-gradiente">` con el texto.

**Estructura:**
```html
<div class="atomo-caja-cta">
  <a class="cta-base cta-default" href="URL-DESTINO"
     onclick="brazeBridge.logClick('0');">
    <span class="txt-gradiente">Texto del botón</span>
  </a>
</div>
```

**Variación — Color:**

| Clase | Fondo | Texto | Notas |
|---|---|---|---|
| `cta-default` *(recomendado)* | verde `#34C85A` | blanco | **En `pro`/`pro-black` cambia solo a dorado.** Es el "inteligente". |
| `cta-tema` | `var(--color-destacado)` | contraste automático | Se adapta al tema |
| `cta-verde` | `#34C85A` | blanco | Verde forzado |
| `cta-neon` | `#FE3F23` | blanco | Rojo neón forzado |
| `cta-pro` | dorado `#EDAD5B` | negro | Dorado forzado |
| `cta-blanco` | blanco + sombra | — | Requiere `.txt-gradiente` para texto degradado naranja→rosa |

- El botón siempre es `width: 100%`, radius `10vw` (píldora), `font-size: 4.5vw`.
- `href` = destino/deeplink (ej. `rappi://...`). El `onclick` debe llevar solo `brazeBridge.logClick('0');` para registrar el clic. **IMPORTANTE:** No incluir `brazeBridge.closeMessage();` ni `return false;` en el CTA con redirección, ya que destruyen el webview o cancelan el evento antes de procesar el deeplink (el SDK de Braze cierra el in-app automáticamente al navegar).
- **Recomendación para el agente:** usar `cta-default` salvo petición explícita — se auto-adapta a los temas Pro.

---

### 6.7 Overlay de fondo

Degradado que se pone **sobre la imagen de fondo** de la tarjeta para dar legibilidad al texto. Solo tiene sentido si hay `--bg-image`.

**Estructura:** `<div class="overlay-base overlay-*"></div>` (justo dentro de `.contenedorinapp-flex`).

**Variación — Dirección:**

| Clase | Efecto |
|---|---|
| `overlay-none` *(default)* | sin overlay (oculto) |
| `overlay-bottom` | oscurece de abajo hacia arriba (texto abajo) |
| `overlay-top` | oscurece de arriba hacia abajo (texto arriba) |
| `overlay-center` | viñeta radial (foco central) |
| `overlay-full` | oscurece todo uniforme (`rgba(0,0,0,0.5)`) |
| `overlay-top-bottom` | oscurece arriba y abajo, centro limpio |

**Variación — Intensidad (opcional):** `intensidad-suave` (opacity 0.5) · `intensidad-fuerte` (opacity 1).

> Para In-Apps full-screen con imagen: combinar `overlay-*` con `.safe-area-content` (padding `12vw 5vw 10vw`, contenido anclado abajo).

---

### 6.8 Spacer

Espacio vertical vacío entre bloques (cuando el `gap-*` del contenedor no basta).

**Estructura:** `<div class="spacer-*"></div>`

| Clase | Altura |
|---|---|
| `spacer-xs` | `5vw` |
| `spacer-sm` | `10vw` |
| `spacer-md` | `20vw` |
| `spacer-lg` | `30vw` |
| `spacer-xl` | `50vw` |

---

## 7. MOLÉCULAS

### 7.1 Headers (combinaciones pre-armadas)

Bloques de encabezado que combinan **logo/sello/tag + grupo de texto**. Todos son un `.text-group gap-md`. El agente puede usarlos como preset o construirlos combinando átomos.

| Molécula (archivo) | Composición (orden vertical) |
|---|---|
| `header-text` | Solo grupo de texto (antetítulo + título) |
| `header-tag-text` | Tag → texto |
| `header-logo-text` | Logo cuadrado → texto |
| `header-logo-text-tag` | Logo → texto → tag |
| `header-sello-text` | Sello → texto |
| `header-sello-text-tag` | Sello → texto → tag |

**Ejemplo (`header-logo-text-tag`):**
```html
<div class="text-group gap-md">
  <div class="atomo-logo-wrapper">
    <div class="logo-cuadrado"><img src="URL-LOGO"></div>
  </div>
  <div class="text-group align-center">
    <span class="text-h3 regular">¡Hoy es tu día de suerte!</span>
    <span class="text-h2 bold text-destacado">Raspa y gana</span>
  </div>
  <img src="URL-TAG" class="pildora-tag-img" alt="Exclusivo Pro">
</div>
```

> El "texto" del header típicamente son 2 líneas: un **antetítulo** (`text-h3 regular`) y un **título** (`text-h2 bold text-destacado`). Es un patrón, no una regla.

---

### 7.2 Ícono + texto

Combina un ícono (6.4) con un texto (6.1). Dos layouts:

| Molécula | Dirección | Alineación | Uso |
|---|---|---|---|
| `mol-fila-icono` | fila (ícono ← texto), gap `3vw` | **la decide el contenedor padre:** centrada dentro de `contenedor-padding-centrado`, pegada a la izquierda dentro de `contenedor-padding-izquierda` | Listas / bullets |
| `mol-columna-icono` | columna (ícono arriba, texto abajo) | centrada, gap `2vw` | Mensaje de éxito/error, ícono protagonista |

> `mol-fila-icono` **no tiene variantes de alineación propias** (antes existían `-izquierda`/`-centrada`, unificadas). Su alineación es 100% heredada del contenedor estructural que la envuelve (5); no depende de `items-center`/`items-start`.

**Modificadores de `mol-fila-icono` (combinables, aditivos):**

| Clase | Efecto | Default sin la clase |
|---|---|---|
| `icono-arriba` | `align-items: flex-start` — ancla el ícono arriba en vez de centrarlo con el bloque de texto | centrado verticalmente (`align-items: center`) |
| `invertir-orden` | `flex-direction: row-reverse` — el ícono pasa de la izquierda a la derecha del texto | ícono a la izquierda |

**Ejemplos:**
```html
<!-- Bullet de lista (se alinea según el contenedor que lo envuelve) -->
<div class="mol-fila-icono">
  <img src="URL-check.svg" class="atomo-icono icon-sm" alt="Check">
  <p class="text-body1 align-left regular">Envío gratis en tu primer pedido.</p>
</div>

<!-- Texto largo (varias líneas): ícono anclado arriba -->
<div class="mol-fila-icono icono-arriba">
  <img src="URL-check.svg" class="atomo-icono icon-md" alt="Check">
  <p class="text-body1 align-left regular">Texto largo que ocupa varias líneas...</p>
</div>

<!-- Ícono a la derecha del texto -->
<div class="mol-fila-icono invertir-orden">
  <img src="URL-check.svg" class="atomo-icono icon-md" alt="Check">
  <p class="text-body1 align-left regular">Envío gratis en tu primer pedido.</p>
</div>

<!-- Ícono grande + título (éxito) -->
<div class="mol-columna-icono">
  <img src="URL-icono.png" class="atomo-icono icon-lg">
  <h3 class="text-h3 bold align-center">¡Felicidades!</h3>
</div>
```

**Caja con fondo (`inner-container`):** wrapper opcional para darle a cualquier molécula (típicamente `mol-fila-icono`) una tarjeta con fondo de color. No es exclusivo de ícono+texto — envuelve el contenido, no lo reemplaza.

| Clase | Efecto |
|---|---|
| `inner-container` | Base: `padding: 4vw`, `border-radius: 3vw`, sombra suave. Sin color propio. |
| `subtono-1` | Combinar con `inner-container` → fondo `var(--subtono-1)` |
| `subtono-2` | Combinar con `inner-container` → fondo `var(--subtono-2)` |

```html
<div class="mol-fila-icono inner-container subtono-1">
  <img src="URL-check.svg" class="atomo-icono icon-md" alt="Check">
  <p class="text-body1 align-left regular">Envío gratis en tu primer pedido.</p>
</div>
```

---

### 7.3 Grillas de logos

Rejilla de logos cuadrados fluidos (`logo-cuadrado-fluido`). Base `.mol-grilla-logos` + modificador de columnas.

| Molécula | Clase | Columnas | Ancho grilla |
|---|---|---|---|
| `grilla-2-col` | `grilla-2-cols` | 2 | `66%` (centrada) |
| `grilla-3-col` | `grilla-3-cols` | 3 | `100%` |
| `grilla-4-col` | `grilla-4-cols` | 4 | `100%` |

**Estructura:**
```html
<div class="mol-grilla-logos grilla-3-cols">
  <div class="logo-cuadrado-fluido"><img src="URL-1" alt="Logo 1"></div>
  <div class="logo-cuadrado-fluido"><img src="URL-2" alt="Logo 2"></div>
  <div class="logo-cuadrado-fluido"><img src="URL-3" alt="Logo 3"></div>
</div>
```
Gap entre logos: `2vw`. Cada celda es cuadrado perfecto (`aspect-ratio: 1/1`).

---

### 7.4 Footer

Bloque de cierre: CTA + legales. Es `.mol-footer` (padding `0 5vw 8vw`).

**Estructura:**
```html
<div class="mol-footer">
  <div class="atomo-caja-cta">
    <a class="cta-base cta-default" href="#"
       onclick="brazeBridge.logClick('0');">
      <span class="txt-gradiente">Activar Ahora</span>
    </a>
  </div>
  <span class="text-legal align-center">Aplican términos y condiciones.</span>
</div>
```
En `inapp-bottom` recibe `padding-bottom: 20vw` extra automáticamente.

---

## 8. ORGANISMOS

Componentes cerrados y complejos. Todos usan `--subtono-1` como fondo y la sombra compartida `--sombra-deal`.

### 8.1 Deal Imagen (`deal-img`)

Caja de premio: imagen del producto + logo del aliado flotando en la esquina.

**Estructura:**
```html
<div class="img-estatica-sm org-caja-deal">
  <div class="atomo-logo-flotante"><img src="URL-LOGO-ALIADO"></div>
  <img src="URL-IMAGEN-PREMIO"/>
</div>
```
- `img-estatica-sm` da el marco cuadrado (`60vw`); `org-caja-deal` aporta fondo `--subtono-1` + sombra.
- **Variación:** el marco puede ser cualquier `img-estatica-*` según el tamaño deseado.

### 8.2 Deal HTML con precios (`deal-html`)

Tarjeta de oferta completa: banner + tag de descuento + logo + franja de precios.

**Estructura:**
```html
<div class="org-caja-deal-html">
  <!-- Banner con logo y tag de descuento -->
  <div class="img-estatica-full">
    <div class="atomo-logo-flotante"><img src="URL-LOGO-ALIADO"></div>
    <div class="atomo-tag-top-right">50% OFF</div>
    <img src="URL-IMAGEN-BANNER">
  </div>
  <!-- Franja de precios -->
  <div class="mol-fila-precios">
    <div class="columna-precio">
      <span class="text-body1 regular text-tachado">Antes $49.000</span>
      <span class="text-h2 heavy">$24.900</span>
    </div>
    <div class="columna-producto">
      <span class="text-body1 regular">Mactrio mediano Big Mac</span>
    </div>
  </div>
</div>
```

**Partes configurables:**
- `atomo-tag-top-right`: texto del descuento (auto-color en temas Pro).
- `columna-precio`: precio tachado (`text-tachado`) + precio final (`text-h2 heavy`).
- `columna-producto`: nombre del producto, separado por una línea vertical (borde izquierdo).

### 8.3 Caja HTML libre (`org-caja-html-libre`)

Contenedor abierto: aporta la caja (fondo `--subtono-1`, radius `4vw`, sombra, alto controlado `~70vw`) y **admite cualquier HTML dentro** (imagen, ícono, texto…). Sin estructura interna fija.

```html
<div class="org-caja-html-libre">
  <!-- cualquier combinación de átomos/moléculas -->
</div>
```
- Crece hasta 5% sobre su alto nominal; pasado eso, recorta (`overflow: hidden`).
- Úsalo cuando ninguno de los deals predefinidos encaja.

---

## 9. TEMPLATES INTERACTIVOS

> ⚠️ **En desarrollo (aún NO en producción).** Requieren el `<script>` correspondiente del `inappMaster.html` y el bridge de Braze.

### 9.1 Raspa y Gana

Tarjeta raspable con canvas: el usuario "raspa" y se revela un premio; luego aparece el CTA.

**Anatomía:**
```
contenedor-padding-centrado
├─ text-group (tag + antetítulo + título "antes de raspar" + título "después de raspar")
├─ scratch-card-container            ← 74vw × 90vw
│  ├─ prize-layer                    ← capa del premio (debajo del canvas)
│  │  ├─ deal-img (org-caja-deal)    ← el premio
│  │  └─ atomo-caja-cta (.cta-principal) ← CTA que aparece al revelar
│  └─ canvas#scratch-canvas          ← la capa raspable (encima)
└─ text-legal
```

**Variaciones / puntos clave:**
- **Doble texto de título:** `.texto-antes-de-raspar` (visible inicial) y `.texto-despues-de-raspar` (`display:none` inicial, aparece con animación `pop` al revelar). El agente debe emitir ambos.
- **Capa raspable:** un `<canvas id="scratch-canvas">`; el degradado de raspado usa `--subtono-1` del tema; encima se dibuja un SVG (imagen raspable configurable en el script).
- **Trigger de revelado:** al raspar >70% del área **o** tras 3s de empezar a raspar → oculta canvas, muestra CTA, dispara `brazeBridge.logCustomEvent('Premio_Revelado', ...)`.
- **Premio:** cualquier `deal-img` / caja de premio va en `.prize-layer`.
- **Requiere:** el `<script>` de scratch del `inappMaster.html`.

### 9.2 Ruleta

Rueda giratoria con 4 premios; al girar, física de desaceleración; luego pantalla de resultado.

**Anatomía:**
```
contenedor-padding-centrado
├─ text-group#gira-ruleta-header (tag + título "Gira y gana")
├─ ruleta-container#container-rosca         ← círculo 90% del padre
│  ├─ ruleta-pointer (SVG aguja, teñida con --color-destacado)
│  └─ ruleta-wheel#rosca                     ← la rueda que gira
│     ├─ svg (círculo fondo --subtono-1 + 2 líneas divisorias + centro --color-destacado)
│     ├─ ruleta-centro-logo (opcional, display:none por defecto)
│     └─ premio-ruleta ×4 (premio-top / premio-left / premio-right / premio-bottom)
├─ mol-footer#girar-ruleta-footer (CTA "¡Haz tu jugada!" onclick=girarRuleta() + legales)
└─ pantalla-resultado-ruleta#pantalla-resultado-ruleta (oculta; se muestra al terminar)
   ├─ contenido-resultado-ruleta (tag + "¡Ganaste!" + deal-img del premio)
   └─ mol-footer (CTA "Quiero mi premio" + legales)
```

**Variaciones / puntos clave:**
- **4 premios fijos** anclados geométricamente: `.premio-top`, `.premio-left`, `.premio-right`, `.premio-bottom`. Cada uno es una `mol-columna-icono` con ícono teñido (`icono-color-tema`) + texto (`text-body2 medium`). Máx ancho de texto controlado (20–25vw).
- **Colores de la rueda** (variables editables en `.ruleta-wheel`): `--ruleta-color-fondo` (=`--subtono-1`), `--ruleta-transparencia-fondo` (0–1), `--ruleta-color-borde` (transparent), `--ruleta-color-centro` (=`--color-destacado`).
- **Logo central opcional:** `.ruleta-centro-logo` (círculo `16vw`); por defecto `display:none`, se activa cambiando a `display:flex` e inyectando `URL-LOGO-CENTRAL`.
- **Aguja (`ruleta-pointer`):** SVG teñido con `--color-destacado`; se anima con "golpes" (`pointer-click`) cada vez que la rueda cruza una división.
- **Animación (`girarRuleta()`):** giro de 9s, 3150° con easing de fricción exponencial; al terminar oculta rueda/footer/tag y muestra `pantalla-resultado-ruleta`.
- **Pantalla de resultado:** su propio header ("¡Ganaste!"), un `deal-img` con el premio y su propio footer (CTA "Quiero mi premio").
- **Requiere:** el `<script>` de ruleta del `inappMaster.html`.

---

## 10. Apéndice: tabla maestra de tokens (machine-readable)

Escala de referencia para que el generador valide props. Todos los valores en `vw` salvo indicación.

```yaml
temas: [neon, beige, morado, turbo, turbo-rest, blanco, pro, pro-black, celeste, rts-diamante, oscuro]
tema_default: neon

layouts: [inapp-center, inapp-bottom, inapp-top, inapp-full-screen]
layout_default: inapp-center

texto:
  tamaños: {text-h1: 13.5, text-h2: 8, text-h3: 5.4, text-h4: 4.6, text-body1: 3.8, text-body2: 3, text-legal: 1.8}
  pesos: [regular, medium, bold, heavy]
  alineacion: [align-left, align-center, align-right, align-justify]
  color: [null, text-destacado, text-tachado]

imagen:
  estatica: {img-estatica-xs: "40 / 1:1", img-estatica-sm: "60 / 1:1", img-estatica-md: "65 / 72:55", img-estatica-full: "100% / 2:1"}
  auto: {img-auto-xs: 30, img-auto-sm: 40, img-auto-md: 65, img-auto-full: "100%"}
  alineacion: [align-left, align-center, align-right]

logo: {logo-panoramico: "50x9", logo-cuadrado: "20x20", atomo-logo-flotante: "14x14", logo-cuadrado-fluido: "grid"}
grillas_logo: [grilla-2-cols, grilla-3-cols, grilla-4-cols]

icono:
  tamaños: {icon-sm: 4, icon-md: 8, icon-lg: 12, icon-xl: 18}
  teñido: icono-color-tema   # requiere --icono-url
  layouts: [mol-fila-icono, mol-columna-icono]   # mol-fila-icono: alineación heredada de contenedor-padding-centrado/-izquierda
  mol_fila_icono_mods: [icono-arriba, invertir-orden]   # icono-arriba: align-items:flex-start (default: center) | invertir-orden: flex-direction:row-reverse (default: icono a la izquierda)

inner_container:
  clase_base: inner-container   # padding 4vw, border-radius 3vw, sombra suave, sin color propio
  color: [subtono-1, subtono-2]   # combinable: <div class="inner-container subtono-1">
  uso_tipico: envolver mol-fila-icono para dar look de burbuja/caja de color

cta:
  variantes: [cta-default, cta-tema, cta-verde, cta-neon, cta-pro, cta-blanco]
  recomendada: cta-default

overlay:
  direcciones: [overlay-none, overlay-bottom, overlay-top, overlay-center, overlay-full, overlay-top-bottom]
  intensidad: [intensidad-suave, intensidad-fuerte]

tags: [pildora-tag-img, sellos-img, tag-flotante-slot, atomo-tag-top-right]

tag_flotante_rts:
  checkbox: "¿Quiere tag de RTS flotante?"
  default: false
  si_activo:
    inyecta_en: .contenedor-tag-flotante (dentro de #tag-flotante-slot)
    html: |
      <div class="tag-flotante-slot" id="tag-flotante-slot">
        <img src="https://braze-images.com/appboy/communication/assets/image_assets/images/6a5fa754d985e50088052cbb/original.png?1784653652" class="pildora-tag-img" alt="Exclusivo Pro">
      </div>
    agrega_clase: {selector: .contenedorinapp-flex, clase: con-padding-top, default: true}
  select_independiente:
    pregunta: "¿Quitar el espacio extra (con-padding-top) de la tarjeta?"
    afecta: .contenedorinapp-flex
    default: false   # con-padding-top permanece activo
    si_true: remueve con-padding-top de .contenedorinapp-flex; el tag sigue flotando (traslape 50/50) sin cambios

contenedores:
  tipos: [contenedor-padding-centrado, contenedor-padding-izquierda, contenedor-no-padding]
  gaps: {gap-xs: 2, gap-sm: 3, gap-md: 4, gap-lg: 6}
  padding_mod: [sin-padding-top, sin-padding-bottom, con-padding-bottom, con-padding-top]
  alineacion: [items-center, items-start, container-fit, invertir-orden]   # invertir-orden solo en contenedores flex-direction:row

spacers: {spacer-xs: 5, spacer-sm: 10, spacer-md: 20, spacer-lg: 30, spacer-xl: 50}

headers: [header-text, header-tag-text, header-logo-text, header-logo-text-tag, header-sello-text, header-sello-text-tag]

organismos: [deal-img, deal-html, org-caja-html-libre]

templates_interactivos: [raspa-gana, ruleta]   # en desarrollo, requieren <script>
```

---

## 11. Apéndice: reglas de composición y validación

Reglas que el agente generador **debe** cumplir para producir HTML válido:

1. **Jerarquía obligatoria:** `body[data-theme]` → `.contenedorfondo-flex .inapp-*` → shell base → `.contenedorinapp-flex` → contenedor de contenido → bloques. Nunca soltar un átomo directo en la tarjeta sin un contenedor.
2. **Un tamaño + un peso por texto.** Todo texto lleva exactamente una clase `text-*` (tamaño) y una de peso (`regular/medium/bold/heavy`).
3. **Color por tema, no hardcodeado.** No inyectar `color:` inline. Usar `text-destacado` para acentos; el resto hereda `--color-texto`.
4. **Imagen: elegir familia correcta.** `img-estatica-*` recorta (marco exacto); `img-auto-*` conserva proporción (PNG/transparencias). No mezclar.
5. **CTA:** preferir `cta-default` (se auto-adapta a temas Pro). Siempre dentro de `.atomo-caja-cta`, con `<span class="txt-gradiente">` para el texto y el patrón `onclick` de Braze.
6. **Overlay solo con imagen de fondo.** Si no hay `--bg-image`, usar `overlay-none` (o no emitirlo).
7. **Cintillo automático.** No emitir lógica: `.cintillo` solo se muestra en `turbo`/`turbo-rest` por CSS.
8. **Temas Pro se autogestionan.** No forzar colores de CTA/tag en `pro`/`pro-black`; el CSS ya los sobreescribe.
9. **Todo en `vw`.** Nunca introducir tamaños en `px` para elementos visibles.
10. **`brazeBridge`** es el puente nativo: `closeMessage()` (para botones de cierre X y backdrop), `logClick('n')` (para botones CTA con deeplink/href; no incluir `closeMessage()` ni `return false;` para no interrumpir la navegación), `logCustomEvent(...)` (eventos de juegos).
11. **Tag flotante** va exclusivamente dentro de `#tag-flotante-slot` (parte del shell); si no se usa, el slot queda vacío y se auto-oculta. El **tag de RTS flotante** (checkbox dedicado) inyecta un bloque fijo (imagen "Exclusivo Pro") y agrega `con-padding-top` a `.contenedorinapp-flex` **por defecto**; un control independiente permite quitar solo ese espacio sin desactivar el tag (ver 6.5).
12. **Templates interactivos requieren su `<script>`** (scratch / ruleta) del `inappMaster.html`; no funcionan solo con HTML.

---

*Generado a partir de `inappMaster.html`, `moleculas/`, `organismos/` y `templates/`. Mantener sincronizado si cambian los tokens o se agregan componentes.*
