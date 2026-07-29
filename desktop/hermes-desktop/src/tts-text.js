'use strict';
/**
 * Normalizacion de texto ANTES de mandarlo al TTS.
 *
 * Solo afecta a lo que se SINTETIZA. El texto que se pinta en el chat de la app
 * se deja intacto, con su markdown, sus tablas y sus cifras — son dos caminos
 * distintos a proposito.
 *
 * Por que es deterministico y no una llamada a un LLM: Kokoro local sintetiza
 * en ~0.4 s, asi que meter una llamada de red de 1-2 s para "limpiar el texto"
 * multiplicaria por cuatro la latencia y reintroduciria el coste por token que
 * precisamente queriamos quitar. Ademas, con numeros un LLM es MENOS fiable que
 * una tabla de conversion: puede redondear, omitir o inventar. Aqui todo es
 * exacto y se puede probar (ver test/tts-text.test.js).
 *
 * Sin dependencias de Electron: se ejercita con Node puro.
 */

// ─── Numeros a palabras (espanol) ──────────────────────────────────────────

const UNIDADES = [
  'cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho',
  'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis',
  'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós',
  'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete',
  'veintiocho', 'veintinueve',
];

const DECENAS = [
  '', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta',
  'ochenta', 'noventa',
];

const CENTENAS = [
  '', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos',
  'seiscientos', 'setecientos', 'ochocientos', 'novecientos',
];

const MESES = [
  '', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

/** 0-999 en palabras. */
function centenasAPalabras(n) {
  if (n === 0) return '';
  if (n === 100) return 'cien';
  if (n < 30) return UNIDADES[n];
  if (n < 100) {
    const d = Math.floor(n / 10);
    const u = n % 10;
    return u === 0 ? DECENAS[d] : `${DECENAS[d]} y ${UNIDADES[u]}`;
  }
  const c = Math.floor(n / 100);
  const resto = n % 100;
  return resto === 0 ? CENTENAS[c] : `${CENTENAS[c]} ${centenasAPalabras(resto)}`;
}

/**
 * Apocope: delante de "mil" o "millon", "uno" se convierte en "un".
 * 21.000 → "veintiún mil" (no "veintiuno mil"); 31.000 → "treinta y un mil".
 */
function apocopar(palabras) {
  if (palabras === 'uno') return 'un';
  if (palabras.endsWith('veintiuno')) return palabras.replace(/veintiuno$/, 'veintiún');
  if (palabras.endsWith(' y uno')) return palabras.replace(/ y uno$/, ' y un');
  return palabras;
}

/** Entero (no negativo) en palabras. Soporta hasta billones. */
function enteroAPalabras(n) {
  if (!Number.isFinite(n) || n < 0) return String(n);
  if (n === 0) return 'cero';

  const escalas = [
    { valor: 1e12, singular: 'billón', plural: 'billones' },
    { valor: 1e9, singular: 'mil millones', plural: 'mil millones' },
    { valor: 1e6, singular: 'millón', plural: 'millones' },
    { valor: 1e3, singular: 'mil', plural: 'mil' },
  ];

  for (const { valor, singular, plural } of escalas) {
    if (n >= valor) {
      const cuantos = Math.floor(n / valor);
      const resto = n % valor;
      // "mil" no lleva "un" delante: 1000 es "mil", no "un mil".
      const prefijo =
        cuantos === 1 && valor === 1e3 ? '' : `${apocopar(enteroAPalabras(cuantos))} `;
      const escala = cuantos === 1 ? singular : plural;
      const cola = resto > 0 ? ` ${enteroAPalabras(resto)}` : '';
      return `${prefijo}${escala}${cola}`.trim();
    }
  }

  return centenasAPalabras(n);
}

/** Lee los decimales digito a digito: 7.25 → "siete punto dos cinco". */
function decimalesAPalabras(digitos) {
  return digitos
    .split('')
    .map((d) => UNIDADES[Number(d)])
    .join(' ');
}

// ─── Reconocimiento de patrones numericos ──────────────────────────────────

/**
 * Decide si un separador es de MILES o DECIMAL.
 *
 * En espanol el punto separa miles (7.000) y la coma decimales (7,2), pero en
 * la practica el agente mezcla ambas convenciones — y el señor pidio
 * explicitamente que "7.2" se leyera "siete punto dos". La heuristica:
 * exactamente 3 digitos despues del separador y sin mas separadores → miles;
 * cualquier otra cosa → decimal.
 */
function esSeparadorDeMiles(parteDecimal) {
  return /^\d{3}$/.test(parteDecimal);
}

/** Convierte una cadena numerica suelta ("7.000", "7,2", "1.234.567") a palabras. */
function numeroAPalabras(raw) {
  let texto = raw.trim();
  let signo = '';
  if (texto.startsWith('-')) {
    signo = 'menos ';
    texto = texto.slice(1);
  }

  // Agrupaciones de miles repetidas: 1.234.567 o 1,234,567
  if (/^\d{1,3}([.,]\d{3}){2,}$/.test(texto)) {
    return signo + enteroAPalabras(Number(texto.replace(/[.,]/g, '')));
  }

  // Un solo separador
  const m = texto.match(/^(\d+)[.,](\d+)$/);
  if (m) {
    const [, entera, decimal] = m;
    if (esSeparadorDeMiles(decimal)) {
      return signo + enteroAPalabras(Number(entera + decimal));
    }
    return `${signo}${enteroAPalabras(Number(entera))} punto ${decimalesAPalabras(decimal)}`;
  }

  // Entero pelado
  if (/^\d+$/.test(texto)) {
    return signo + enteroAPalabras(Number(texto));
  }

  return raw;
}

// ─── Normalizacion de markdown ─────────────────────────────────────────────

const RE_BLOQUE_CODIGO = /```[\s\S]*?```/g;
const RE_CODIGO_INLINE = /`([^`]+)`/g;
const RE_ENLACE = /\[([^\]]+)\]\([^)]*\)/g;
const RE_IMAGEN = /!\[([^\]]*)\]\([^)]*\)/g;
const RE_NEGRITA = /\*\*([^*]+)\*\*/g;
const RE_NEGRITA_ALT = /__([^_]+)__/g;
const RE_CURSIVA = /(?<!\*)\*(?!\*)([^*]+)\*(?!\*)/g;
const RE_TACHADO = /~~([^~]+)~~/g;
const RE_TITULO = /^#{1,6}\s*/gm;
const RE_VINETA = /^[ \t]*(?:[-*+]|\d+[.)])\s+/gm;
const RE_CITA = /^[ \t]*>+\s*/gm;
const RE_REGLA = /^[ \t]*([-*_])\s*\1\s*\1[\s\S]*?$/gm;
const RE_MENCION = /(?<!\w)@\w+/g;
const RE_CASILLA = /^[ \t]*\[[ xX]\]\s*/gm;

const RE_EMOJI = new RegExp(
  '[' +
    '\\u{1F1E6}-\\u{1F1FF}' +
    '\\u{1F300}-\\u{1FAFF}' +
    '\\u{2600}-\\u{27BF}' +
    '\\u{1F000}-\\u{1F0FF}' +
    '\\u{2B00}-\\u{2BFF}' +
    '\\u{2190}-\\u{21FF}' +
    '\\u{2700}-\\u{27BF}' +
    '\\u{FE0F}\\u{200D}' +
    ']+',
  'gu'
);

/**
 * Convierte una tabla markdown en frases habladas.
 *
 * El agente responde con tablas a menudo ("| Estado | Tarea |"). Leerlas tal
 * cual suena a ruido de tuberias; borrarlas perderia informacion. Se leen por
 * filas, emparejando cada celda con su encabezado:
 *   | Estado | Tarea |        →  "Estado: Pendiente. Tarea: Crear header."
 *   | Pendiente | Crear... |
 */
function tablasAFrases(texto) {
  const lineas = texto.split('\n');
  const salida = [];
  let i = 0;

  while (i < lineas.length) {
    const esFila = (l) => /^\s*\|.*\|\s*$/.test(l);
    const esSeparadora = (l) => /^\s*\|[\s:|-]+\|\s*$/.test(l);

    if (esFila(lineas[i]) && i + 1 < lineas.length && esSeparadora(lineas[i + 1])) {
      const celdas = (l) =>
        l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

      const encabezados = celdas(lineas[i]);
      i += 2; // saltar encabezado y separadora

      const frases = [];
      while (i < lineas.length && esFila(lineas[i]) && !esSeparadora(lineas[i])) {
        const valores = celdas(lineas[i]);
        const partes = valores
          .map((v, idx) => {
            if (!v) return null;
            const clave = encabezados[idx];
            return clave ? `${clave}: ${v}` : v;
          })
          .filter(Boolean);
        if (partes.length) frases.push(partes.join(', ') + '.');
        i += 1;
      }
      salida.push(frases.join(' '));
      continue;
    }

    salida.push(lineas[i]);
    i += 1;
  }

  return salida.join('\n');
}

// ─── Simbolos ──────────────────────────────────────────────────────────────

/**
 * Sustituye simbolos por su lectura, o los elimina.
 *
 * Los que se leen mal en voz alta se traducen; el resto se borra para dejar
 * solo letras, comas y puntos, como pidio el señor.
 */
function normalizarSimbolos(texto) {
  let t = texto;

  // Porcentaje y monedas (numero pegado al simbolo)
  t = t.replace(/(\d(?:[\d.,]*\d)?)\s*%/g, '$1 por ciento');
  t = t.replace(/(?:US\$|USD)\s*(\d(?:[\d.,]*\d)?)/gi, '$1 dólares');
  t = t.replace(/€\s*(\d(?:[\d.,]*\d)?)/g, '$1 euros');
  t = t.replace(/\$\s*(\d(?:[\d.,]*\d)?)/g, '$1 pesos');
  t = t.replace(/(\d(?:[\d.,]*\d)?)\s*°\s*C\b/g, '$1 grados');
  t = t.replace(/(\d(?:[\d.,]*\d)?)\s*°/g, '$1 grados');

  // Ordinales: 1º, 2ª, 3er
  t = t.replace(/\b1\s*[ºo]\b/gi, 'primero').replace(/\b1\s*[ªa]\b/gi, 'primera');
  t = t.replace(/\b2\s*[ºo]\b/gi, 'segundo').replace(/\b2\s*[ªa]\b/gi, 'segunda');
  t = t.replace(/\b3\s*[ºo]\b/gi, 'tercero').replace(/\b3\s*[ªa]\b/gi, 'tercera');

  // Operadores y simbolos sueltos que se leerian raro
  t = t.replace(/\s*&\s*/g, ' y ');
  t = t.replace(/(\d)\s*\+\s*(\d)/g, '$1 más $2');
  t = t.replace(/(\d)\s*=\s*(\d)/g, '$1 igual a $2');
  t = t.replace(/(\d)\s*\/\s*(\d)/g, '$1 entre $2');
  t = t.replace(/(\d)\s*x\s*(\d)/gi, '$1 por $2');
  t = t.replace(/\s*→\s*| -> /g, ', ');
  t = t.replace(/(?<!\w)@(?=\w)/g, ' arroba ');

  // Lo que queda y no aporta nada hablado
  t = t.replace(/[#*_~^|<>{}[\]\\/`"“”«»]/g, ' ');
  t = t.replace(/\s*[+=]\s*/g, ' ');
  t = t.replace(/\(\s*\)/g, ' ');
  // Guion entre palabras → pausa; guion suelto → fuera
  t = t.replace(/\s+[-–—]\s+/g, ', ');
  t = t.replace(/(?<!\d)[-–—](?!\d)/g, ' ');

  return t;
}

// ─── Fechas, horas y numeros dentro del texto ──────────────────────────────

/**
 * Fechas y horas. ⚠️ Tiene que correr ANTES que `normalizarSimbolos`: esa
 * funcion convierte "/" en " entre " (para fracciones), lo que destrozaria
 * 28/07/2026 dejandolo en "veintiocho entre siete entre dos mil veintiséis".
 */
function normalizarFechasYHoras(texto) {
  let t = texto;

  // Fechas ISO: 2026-07-28
  t = t.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, anio, mes, d) => {
    const nMes = Number(mes);
    if (nMes < 1 || nMes > 12) return m;
    return `${enteroAPalabras(Number(d))} de ${MESES[nMes]} de ${enteroAPalabras(Number(anio))}`;
  });

  // Fechas: 28/07/2026 o 28-07-2026
  t = t.replace(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/g, (m, d, mes, anio) => {
    const nMes = Number(mes);
    if (nMes < 1 || nMes > 12) return m;
    return `${enteroAPalabras(Number(d))} de ${MESES[nMes]} de ${enteroAPalabras(Number(anio))}`;
  });

  // Fechas cortas: 28/07
  t = t.replace(/\b(\d{1,2})\/(\d{1,2})\b(?!\s*\d)/g, (m, d, mes) => {
    const nMes = Number(mes);
    const nDia = Number(d);
    if (nMes < 1 || nMes > 12 || nDia < 1 || nDia > 31) return m;
    return `${enteroAPalabras(nDia)} de ${MESES[nMes]}`;
  });

  // Horas: 14:30 → "catorce treinta"; 14:00 → "catorce horas"
  t = t.replace(/\b(\d{1,2}):(\d{2})\b/g, (_m, h, min) => {
    const hh = enteroAPalabras(Number(h));
    if (min === '00') return `${hh} horas`;
    return `${hh} ${enteroAPalabras(Number(min))}`;
  });

  return t;
}

function normalizarNumeros(texto) {
  // Cualquier cifra que quede, con o sin separadores
  return texto.replace(/-?\d+(?:[.,]\d+)*/g, (m) => numeroAPalabras(m));
}

// ─── Pipeline ──────────────────────────────────────────────────────────────

/**
 * Deja el texto listo para Kokoro: prosa plana, sin markdown ni simbolos, con
 * las cifras escritas en palabras. Solo comas y puntos como puntuacion.
 */
function normalizeForTts(texto) {
  if (!texto) return '';
  let t = String(texto);

  // 1. Estructura markdown
  t = t.replace(RE_BLOQUE_CODIGO, ' ');
  t = tablasAFrases(t);
  t = t.replace(RE_IMAGEN, '$1');
  t = t.replace(RE_ENLACE, '$1');
  t = t.replace(RE_NEGRITA, '$1').replace(RE_NEGRITA_ALT, '$1');
  t = t.replace(RE_CURSIVA, '$1').replace(RE_TACHADO, '$1');
  t = t.replace(RE_CODIGO_INLINE, '$1');
  t = t.replace(RE_REGLA, ' ');
  t = t.replace(RE_TITULO, '');
  t = t.replace(RE_CASILLA, '');
  t = t.replace(RE_VINETA, '');
  t = t.replace(RE_CITA, '');
  t = t.replace(RE_MENCION, '');
  t = t.replace(RE_EMOJI, ' ');

  // 2. Fechas y horas primero: usan "/" y ":" que los pasos siguientes tocan.
  t = normalizarFechasYHoras(t);

  // 3. Simbolos: "50%" necesita ver el 50 todavia en cifra.
  t = normalizarSimbolos(t);

  // 4. Cifras sueltas a palabras
  t = normalizarNumeros(t);

  // "siete millones pesos" no es espanol: las escalas grandes piden "de".
  // (En cambio "mil quinientos pesos" es correcto y no lleva "de".)
  t = t.replace(/\b(millón|millones|billón|billones)\s+(pesos|dólares|euros)\b/g, '$1 de $2');

  // 5. Puntuacion final: SOLO comas y puntos, como pidio el señor.
  //    Los dos puntos y el punto y coma se leen como pausa → coma.
  //    Los parentesis tambien: "(un 12%)" suena mejor como inciso entre comas.
  t = t.replace(/\s*\(\s*/g, ', ').replace(/\s*\)\s*/g, ', ');
  t = t.replace(/[;:]/g, ',');
  t = t.replace(/[¡!¿?]/g, '.');
  t = t.replace(/\.{2,}/g, '.');
  t = t.replace(/\s+([,.])/g, '$1');
  t = t.replace(/,\s*,+/g, ',');
  t = t.replace(/\.\s*\.+/g, '.');
  t = t.replace(/,\s*\./g, '.');

  // 5. Espacios y saltos: cada parrafo termina en punto para que module bien
  t = t.replace(/[ \t]+/g, ' ');
  t = t
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => (/[.,]$/.test(l) ? l : l + '.'))
    .join(' ');
  t = t.replace(/\s+/g, ' ').trim();

  return t;
}

module.exports = {
  normalizeForTts,
  // exportados para las pruebas
  enteroAPalabras,
  numeroAPalabras,
  tablasAFrases,
  normalizarNumeros,
  normalizarSimbolos,
};
