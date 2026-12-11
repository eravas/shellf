// A minimal PNG writer for generated assets (shadow.png, brut's patterns): 8-bit RGBA, no
// filtering, zlib level 9. The compressed bytes depend on the zlib version, so check a
// committed file by its pixels (rawPixels), not byte for byte.
import { deflateSync, inflateSync } from "node:zlib";

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (const b of buf) {
    c = (crc ^ b) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

// rgba(x, y) → [r, g, b, a] (0..255 each), for a w×h image.
export function encodePng(w, h, rgba) {
  const raw = Buffer.alloc(h * (1 + 4 * w));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + 4 * w)] = 0;   // filter: none
    for (let x = 0; x < w; x++) {
      const p = rgba(x, y), o = y * (1 + 4 * w) + 1 + 4 * x;
      raw[o] = p[0]; raw[o + 1] = p[1]; raw[o + 2] = p[2]; raw[o + 3] = p[3];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;     // 8-bit RGBA
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

// The IHDR plus the uncompressed scanlines of a PNG written by encodePng.
export function rawPixels(png) {
  const idat = [];
  let ihdr = Buffer.alloc(0);
  for (let o = 8; o + 12 <= png.length;) {
    const n = png.readUInt32BE(o), type = png.toString("latin1", o + 4, o + 8), data = png.subarray(o + 8, o + 8 + n);
    if (type === "IHDR") ihdr = data;
    if (type === "IDAT") idat.push(data);
    o += n + 12;
  }
  return Buffer.concat([ihdr, inflateSync(Buffer.concat(idat))]);
}
