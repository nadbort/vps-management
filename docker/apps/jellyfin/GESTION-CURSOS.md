# Guía rápida: gestionar cursos y portadas en Jellyfin

Todo se maneja creando/moviendo archivos dentro de tu Google Drive, en la carpeta:
**`NADTUBE/Learning/`** (que dentro de Jellyfin es la biblioteca **"Cursos"**).
Después de CUALQUIER cambio en Drive, hay que **reescanear** (ver el final).

---

## ➕ Agregar un curso

1. En Drive, dentro de `NADTUBE/Learning/`, crea **una carpeta con el nombre del curso**
   (ese nombre es el que se verá en Jellyfin).
2. Dentro, pon los videos nombrados en orden con el código `S01E01`, `S01E02`, ...
   **sin olvidar la extensión** (`.mp4`, `.mkv`, `.webm`...).
3. (Opcional) agrega la portada — ver sección de abajo.
4. **Reescanear.**

Ejemplo:
```
NADTUBE/Learning/
  Curso de Python/
    S01E01 - Introducción.mp4
    S01E02 - Variables.mp4
```

### Si el curso tiene módulos
Usa subcarpetas `Season 01`, `Season 02`... (cada módulo = una "temporada"):
```
NADTUBE/Learning/
  Curso de Python/
    Season 01/
      S01E01 - Intro.mp4
    Season 02/
      S02E01 - Funciones.mp4
```

---

## ➖ Eliminar un curso (o una lección)

1. Borra la carpeta del curso (o el archivo de la lección) en Drive.
2. **Reescanear.** Jellyfin quita lo que ya no existe.

> Si tras reescanear sigue apareciendo algo borrado, avísame y refresco el montaje
> (a veces Drive tarda ~1 min en reflejar el cambio, o hace falta reiniciar rclone).

---

## 🖼️ Agregar portadas (covers)

Las portadas son **archivos de imagen** (`.jpg` o `.png`) que pones **junto** a los
videos, con nombres específicos. Jellyfin los detecta solos (no busca en internet).

### Portada del CURSO (la carátula principal)
Pon una imagen llamada **`poster.jpg`** en la carpeta del curso:
```
NADTUBE/Learning/
  Curso de Python/
    poster.jpg            ← 🖼️ carátula del curso (ideal vertical, ~1000x1500)
    S01E01 - Intro.mp4
```
> También sirve `folder.jpg` o `cover.jpg`. Para un fondo/banner opcional, agrega
> `backdrop.jpg` (horizontal, 1920x1080).

### Miniatura de una LECCIÓN/capítulo individual
Pon una imagen con el **mismo nombre exacto del video**, cambiando solo la extensión:
```
  Curso de Python/
    S01E01 - Intro.mp4
    S01E01 - Intro.jpg    ← 🖼️ miniatura de ESA lección (horizontal 16:9)
```
⚠️ El nombre debe ser idéntico al del video (mismos espacios, mayúsculas, etc.), solo
cambia `.mp4` → `.jpg`.

### Portada de un MÓDULO (si usas subcarpetas Season)
Pon **`poster.jpg`** dentro de la carpeta `Season 0X/`. Si el curso NO usa subcarpetas
(una sola temporada), pon `season01-poster.jpg` en la carpeta del curso.

### Formatos y tamaños recomendados
| Imagen | Nombre | Proporción | Tamaño ideal |
|---|---|---|---|
| Carátula curso | `poster.jpg` | vertical 2:3 | 1000×1500 |
| Fondo curso | `backdrop.jpg` | horizontal 16:9 | 1920×1080 |
| Miniatura lección | `<mismo nombre>.jpg` | horizontal 16:9 | 1280×720 |

---

## 🔄 Reescanear (OBLIGATORIO tras cualquier cambio)

Jellyfin NO detecta los cambios de Google Drive al instante. Opciones:

**A) Pídeselo al agente:** solo di **"reescanea Jellyfin"**.

**B) Desde el panel de Jellyfin:** menú ☰ → Panel → Bibliotecas → 🔄 "Escanear todas".

**C) Por comando (SSH):**
```bash
ssh hetzner-vps
TOKEN=$(cut -d= -f2 /root/.jellyfin_scan_token)
curl -X POST "http://127.0.0.1:8096/Library/Refresh?api_key=$TOKEN"
```
Espera ~20-30 segundos y recarga Jellyfin.

> Si agregaste una portada y no aparece tras reescanear, en Jellyfin entra al curso →
> menú (⋮) → **"Actualizar metadatos" → "Buscar solo imágenes faltantes"** (o
> "Reemplazar todo"), que fuerza a releer las imágenes locales.
