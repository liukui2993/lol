/**
 * Generates a crisp 256x256 Hextech Gold-and-Navy PNG icon in build/icon.png
 * using pure Node.js zlib (zero native dependencies), used by electron-builder for Windows .exe!
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../build');
fs.mkdirSync(outDir, { recursive: true });

const W = 256;
const H = 256;
const raw = Buffer.alloc((W * 4 + 1) * H);

for (let y = 0; y < H; y++) {
  const rowStart = y * (W * 4 + 1);
  raw[rowStart] = 0; // filter byte
  for (let x = 0; x < W; x++) {
    const dx = x - W / 2;
    const dy = y - H / 2;
    const r = Math.hypot(dx, dy);
    let R = 9;
    let G = 20;
    let B = 40;
    let A = 255;

    if (r > 122) {
      A = 0;
    } else if (r > 106) {
      // Hextech gold outer ring
      R = 200;
      G = 155;
      B = 60;
    } else if (r > 96) {
      // Inner cyan glow ring
      R = 10;
      G = 200;
      B = 185;
    } else {
      // Subtle radial navy gradient
      const t = 1 - r / 96;
      R = Math.round(10 + t * 22);
      G = Math.round(24 + t * 44);
      B = Math.round(48 + t * 62);

      // Stylized golden "L" crest
      const inVert = x >= 88 && x <= 118 && y >= 62 && y <= 190;
      const inHoriz = x >= 88 && x <= 178 && y >= 160 && y <= 190;
      if (inVert || inHoriz) {
        R = 248;
        G = 215;
        B = 96;
      }
    }

    const idx = rowStart + 1 + x * 4;
    raw[idx] = R;
    raw[idx + 1] = G;
    raw[idx + 2] = B;
    raw[idx + 3] = A;
  }
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crcBuf]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const idat = zlib.deflateSync(raw, { level: 9 });
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', idat),
  chunk('IEND', Buffer.alloc(0)),
]);

const outPath = path.join(outDir, 'icon.png');
fs.writeFileSync(outPath, png);
console.log(`Generated ${outPath} (${png.length} bytes)`);
