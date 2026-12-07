import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";

function crc32(buf) {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let i = 0; i < 8; i += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const name = Buffer.from(type);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([len, name, data, crc]);
}

function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = pixel(x, y, size);
      const i = row + 1 + x * 4;
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
      raw[i + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function scene(x, y, size) {
  const nx = x / size;
  const ny = y / size;
  const sky = ny < 0.72;
  let r = sky ? 110 + ny * 40 : 61;
  let g = sky ? 196 - ny * 30 : 154;
  let b = sky ? 255 - ny * 80 : 69;
  const hill = 0.58 + Math.sin(nx * 8) * 0.04;
  if (ny > hill && ny < 0.78) {
    r = 103; g = 184; b = 109;
  }
  const sun = (nx - 0.78) ** 2 + (ny - 0.22) ** 2;
  if (sun < 0.012) { r = 255; g = 214; b = 106; }
  const hx = nx - 0.5;
  const hy = ny - 0.56;
  if (hx * hx + hy * hy < 0.018) { r = 255; g = 225; b = 196; }
  if (hx * hx * 1.4 + (hy + 0.08) ** 2 < 0.012 && hy < -0.02) { r = 74; g = 52; b = 40; }
  if (Math.abs(hx) < 0.07 && ny > 0.62 && ny < 0.78) { r = 226; g = 91; b = 69; }
  if ((hx + 0.035) ** 2 + (hy + 0.01) ** 2 < 0.00035) { r = 29; g = 39; b = 51; }
  if ((hx - 0.035) ** 2 + (hy + 0.01) ** 2 < 0.00035) { r = 29; g = 39; b = 51; }
  const corner = Math.min(nx, ny, 1 - nx, 1 - ny);
  if (corner < 0.06) return [28, 38, 51, 255];
  return [r, g, b, 255];
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "icons");
mkdirSync(root, { recursive: true });
for (const size of [192, 512]) {
  writeFileSync(path.join(root, `icon-${size}.png`), png(size, scene));
}
console.log("Wrote icons to", root);
