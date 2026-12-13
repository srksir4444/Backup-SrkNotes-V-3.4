import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const outPath = path.resolve('scripts/app-icon.png');
if (fs.existsSync(outPath)) {
  console.log('Custom scripts/app-icon.png found, skipping generator.');
  process.exit(0);
}

const width = 512;
const height = 512;
const raw = Buffer.alloc((width * 4 + 1) * height);

for (let y = 0; y < height; y++) {
  const rowStart = y * (width * 4 + 1);
  raw[rowStart] = 0;
  for (let x = 0; x < width; x++) {
    const px = rowStart + 1 + x * 4;
    const inRect = x >= 24 && x < width - 24 && y >= 84 && y < height - 84;
    const inBorder =
      inRect &&
      (x < 48 || x >= width - 48 || y < 108 || y >= height - 108);

    let r = 0, g = 0, b = 0, a = 0;
    if (inRect) {
      r = 22; g = 22; b = 22; a = 255;
      if (inBorder) {
        r = 56; g = 189; b = 248; a = 255;
      }
    }

    // Golden accent stroke inside the rectangular board
    const diagDist = Math.abs((x - 256) * 0.55 + (y - 256) * 0.83);
    if (x > 110 && x < 402 && y > 150 && y < 362 && diagDist < 20) {
      r = 255; g = 192; b = 52; a = 255;
    }

    raw[px] = r;
    raw[px + 1] = g;
    raw[px + 2] = b;
    raw[px + 3] = a;
  }
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(width, 0);
ihdr.writeUInt32BE(height, 4);
ihdr[8] = 8;
ihdr[9] = 6;
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const idat = zlib.deflateSync(raw, { level: 6 });
const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const png = Buffer.concat([
  signature,
  makeChunk('IHDR', ihdr),
  makeChunk('IDAT', idat),
  makeChunk('IEND', Buffer.alloc(0)),
]);

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, png);
console.log('Generated scripts/app-icon.png');
