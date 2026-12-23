// A plain stand-in character for tests, drawn here so the repository holds no character art.
// usage: node test/fixture-pack.js <folder> [id] [name]   writes <folder>/pack.json and <folder>/poses/*.png
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const FORMAT = require('../src/pack-format.json'), CANVAS = 512, TOP = 105, BOTTOM = 493; // floor .965, standing height .76

const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4), c = Buffer.alloc(4), td = Buffer.concat([Buffer.from(t, 'latin1'), d]); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
function png(name, size = CANVAS) { // a coloured rounded block standing on the floor line, different for every pose
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const s = size / CANVAS, top = Math.round(TOP * s), bottom = Math.round((BOTTOM + 1) * s) - 1, l = Math.round(176 * s), r = Math.round(336 * s), eye = top + Math.round((40 + h % 60) * s);
  const raw = Buffer.alloc((size * 4 + 1) * size), rgb = [80 + h % 150, 80 + (h >> 8) % 150, 80 + (h >> 16) % 150];
  for (let y = top; y <= bottom; y++) for (let x = l; x < r; x++) {
    const cx = Math.min(x - l, r - 1 - x), cy = Math.min(y - top, bottom - y), rad = 24 * s; if (cx < rad && cy < rad && Math.hypot(rad - cx, rad - cy) > rad) continue;
    const o = y * (size * 4 + 1) + 1 + x * 4, dark = Math.abs(y - eye) < 6 * s && (x - l) % Math.round(60 * s) > 30 * s; raw[o] = dark ? 20 : rgb[0]; raw[o + 1] = dark ? 20 : rgb[1]; raw[o + 2] = dark ? 20 : rgb[2]; raw[o + 3] = 255;
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}
const packJson = (id = 'tester', name = 'Tester') => ({ format: 'thatpet-pack/1', id, name, version: '1.0.0', author: 'DeskPal tests', canvas: CANVAS, floor: FORMAT.floor, scale_hint: 1,
  poses: Object.fromEntries(Object.entries(FORMAT.poses).map(([k, v]) => [k, { file: `poses/${k}.png`, ...v }])), animations: JSON.parse(JSON.stringify(FORMAT.animations)) });
function writePack(dir, id, name) {
  const j = packJson(id, name); fs.mkdirSync(path.join(dir, 'poses'), { recursive: true });
  for (const k of Object.keys(j.poses)) fs.writeFileSync(path.join(dir, j.poses[k].file), png(k)); fs.writeFileSync(path.join(dir, 'pack.json'), JSON.stringify(j, null, 1)); return j;
}
module.exports = { png, packJson, writePack, CANVAS };
if (require.main === module) { const [dir, id, name] = process.argv.slice(2); writePack(path.resolve(dir), id, name); console.log('wrote', dir); }
