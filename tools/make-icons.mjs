/**
 * Erzeugt die PNG-Symbole aus derselben Geometrie wie assets/icons/icon.svg.
 *
 * Warum ein eigenes Skript statt einer Bildbibliothek: das Projekt soll ohne
 * Abhaengigkeiten auskommen. Ein PNG mit zlib zu schreiben ist ueberschaubar,
 * und die erzeugten Dateien liegen fertig im Repository -- fuer GitHub Pages
 * wird das Skript nie gebraucht.
 *
 * Aufruf:  node tools/make-icons.mjs
 */

import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'icons');

const COLORS = {
  background: [27, 32, 39, 255],   // #1b2027
  keycap: [110, 162, 255, 255],    // #6ea2ff
  keycapDark: [29, 95, 208, 255],  // #1d5fd0
  line: [154, 166, 180, 255],      // #9aa6b4
  caret: [111, 211, 163, 255],     // #6fd3a3
};

/* --- Zeichnen -------------------------------------------------------- */

/** Abstand eines Punktes zu einem abgerundeten Rechteck; negativ = innen. */
function roundedRectDistance(px, py, x0, y0, x1, y1, radius) {
  const cx = Math.max(x0 + radius, Math.min(px, x1 - radius));
  const cy = Math.max(y0 + radius, Math.min(py, y1 - radius));
  const dx = px - cx;
  const dy = py - cy;
  return Math.sqrt(dx * dx + dy * dy) - radius;
}

function blend(target, offset, color) {
  const alpha = color[3] / 255;
  if (alpha >= 1) {
    target[offset] = color[0];
    target[offset + 1] = color[1];
    target[offset + 2] = color[2];
    target[offset + 3] = 255;
    return;
  }
  for (let i = 0; i < 3; i += 1) {
    target[offset + i] = Math.round(target[offset + i] * (1 - alpha) + color[i] * alpha);
  }
  target[offset + 3] = Math.max(target[offset + 3], color[3]);
}

/**
 * Rendert das Symbol. Es wird vierfach ueberabgetastet und danach verkleinert
 * -- das ergibt weiche Kanten ohne eigene Antialiasing-Logik.
 * @param {number} size Kantenlaenge in Pixeln
 * @param {{maskable?:boolean}} [options]
 */
function renderIcon(size, options = {}) {
  const scale = 4;
  const big = size * scale;
  const buffer = new Uint8Array(big * big * 4);

  // Formen in Einheitskoordinaten (0..1).
  const backgroundRadius = options.maskable ? 0 : 0.2;
  // Bei maskierbaren Symbolen bleibt aussen ein Sicherheitsrand frei.
  const inset = options.maskable ? 0.12 : 0;
  const map = (value) => inset + value * (1 - 2 * inset);

  const shapes = [
    { kind: 'rect', color: COLORS.background, box: [0, 0, 1, 1], radius: backgroundRadius },
    { kind: 'rect', color: COLORS.keycapDark, box: [map(0.20), map(0.16), map(0.80), map(0.60)], radius: map(0.10) - inset },
    { kind: 'rect', color: COLORS.keycap, box: [map(0.24), map(0.20), map(0.76), map(0.53)], radius: map(0.07) - inset },
    { kind: 'rect', color: COLORS.line, box: [map(0.20), map(0.70), map(0.62), map(0.76)], radius: 0.03 },
    { kind: 'rect', color: COLORS.caret, box: [map(0.66), map(0.65), map(0.72), map(0.83)], radius: 0.01 },
  ];

  for (let y = 0; y < big; y += 1) {
    const py = (y + 0.5) / big;
    for (let x = 0; x < big; x += 1) {
      const px = (x + 0.5) / big;
      const offset = (y * big + x) * 4;
      for (const shape of shapes) {
        const [x0, y0, x1, y1] = shape.box;
        if (roundedRectDistance(px, py, x0, y0, x1, y1, Math.max(0, shape.radius)) <= 0) {
          blend(buffer, offset, shape.color);
        }
      }
    }
  }

  // Verkleinern durch Mittelwertbildung.
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const sums = [0, 0, 0, 0];
      for (let sy = 0; sy < scale; sy += 1) {
        for (let sx = 0; sx < scale; sx += 1) {
          const offset = ((y * scale + sy) * big + (x * scale + sx)) * 4;
          for (let i = 0; i < 4; i += 1) sums[i] += buffer[offset + i];
        }
      }
      const target = (y * size + x) * 4;
      for (let i = 0; i < 4; i += 1) out[target + i] = Math.round(sums[i] / (scale * scale));
    }
  }
  return out;
}

/* --- PNG ------------------------------------------------------------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodePng(size, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;   // Bittiefe
  header[9] = 6;   // Farbtyp RGBA
  header[10] = 0;  // Kompression
  header[11] = 0;  // Filter
  header[12] = 0;  // kein Interlace

  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0; // Filtertyp "None"
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* --- Ausgabe --------------------------------------------------------- */

mkdirSync(OUT_DIR, { recursive: true });

const targets = [
  ['icon-192.png', 192, {}],
  ['icon-512.png', 512, {}],
  ['icon-maskable-512.png', 512, { maskable: true }],
  ['apple-touch-icon.png', 180, {}],
];

for (const [name, size, options] of targets) {
  const png = encodePng(size, renderIcon(size, options));
  writeFileSync(join(OUT_DIR, name), png);
  console.log(`${name} (${size}x${size}, ${png.length} Bytes)`);
}
