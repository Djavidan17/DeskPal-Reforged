// Characters: finds installed packs, loads one, and adds new ones from a .zip, a .rar or a folder.
// A pack is only pictures and JSON. Nothing else in an archive or folder is ever written to disk.
// Pictures without a pack.json are turned into a pack ("thatpet-pack/1", the format ThatLev's app uses).
// DeskPal ships with no character: every pack lives in the user's own packs folder.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const MAX_FILE = 25e6, MAX_TOTAL = 300e6, MAX_ENTRIES = 3000;
const OPTIONAL = new Set(['tired_stand']);
const FORMAT = require('./pack-format.json'), builtin = () => JSON.parse(JSON.stringify(FORMAT)); // the standard poses and animations, no pictures
const bad = m => { throw new Error(m); };

function list(dir) {
  const out = []; let ds = []; try { ds = fs.readdirSync(dir); } catch {}
  for (const d of ds) { if (d[0] === '.') continue; try { const p = JSON.parse(fs.readFileSync(path.join(dir, d, 'pack.json'), 'utf8')); check(p); if (!out.some(o => o.id === p.id)) out.push({ id: p.id, name: String(p.name || p.id).slice(0, 60), dir: path.join(dir, d), json: p, added: true }); } catch {} }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
function check(p) {
  const obj = o => o && typeof o === 'object' && !Array.isArray(o);
  if (!obj(p) || p.format !== 'thatpet-pack/1') bad('pack.json is not in the "thatpet-pack/1" format.');
  if (typeof p.id !== 'string' || !/^[a-z0-9_-]{1,64}$/.test(p.id)) bad('pack.json needs an id made of lowercase letters, digits, - and _.');
  if (!Number.isInteger(p.canvas) || p.canvas < 16 || p.canvas > 4096) bad('"canvas" must be a whole number from 16 to 4096.');
  if (!(p.floor > 0.5 && p.floor <= 1)) bad('"floor" must be above 0.5 and at most 1.');
  if (p.stand_height !== undefined && !(p.stand_height > 0.1 && p.stand_height <= 1)) bad('"stand_height" must be above 0.1 and at most 1.');
  if (!obj(p.poses) || !obj(p.animations) || !p.animations.idle) bad('pack.json needs poses and an idle animation.');
  for (const k of Object.keys(FORMAT.poses)) if (!OPTIONAL.has(k) && !p.poses[k]) bad(`The pose "${k}" is missing from pack.json.`);
  for (const [k, v] of Object.entries(p.poses)) if (!obj(v) || typeof v.file !== 'string' || !/\.png$/i.test(v.file)) bad(`The pose "${k}" has no PNG file.`);
  for (const [k, a] of Object.entries(p.animations)) {
    if (k[0] === '_') continue;
    if (!obj(a) || !Array.isArray(a.frames) || !a.frames.length) bad(`The animation "${k}" has no frames.`);
    for (const f of a.frames) if (!Array.isArray(f) || !Object.hasOwn(p.poses, f[0]) || !(f[1] > 0)) bad(`The animation "${k}" uses a pose that is not in the pack, or a time of 0.`);
  }
}
function load(dir, id) { // null when no character is installed
  const all = list(dir), p = all.find(q => q.id === id) || all[0]; if (!p) return null; const std = FORMAT.animations, img = {}, anims = {};
  for (const [k, v] of Object.entries(p.json.poses)) { const f = path.resolve(p.dir, v.file); if (f.startsWith(p.dir + path.sep)) img[k] = fs.readFileSync(f); }
  for (const [k, a] of Object.entries({ ...std, ...p.json.animations })) if (k[0] !== '_' && a.frames.every(f => img[f[0]])) anims[k] = a;
  return { pack: { ...p.json, animations: anims }, img };
}

const norm = n => n.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
function walk(root, want) { // a folder, read the same way as an archive
  const out = new Map(), go = (d, rel, depth) => {
    if (depth > 4) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name[0] === '.') continue; const r = rel + e.name;
      if (e.isDirectory()) go(path.join(d, e.name), r + '/', depth + 1);
      else if (e.isFile()) { const f = path.join(d, e.name); if (want(r, fs.statSync(f).size)) out.set(r, fs.readFileSync(f)); }
    }
  };
  go(root, '', 0); return out;
}
async function unpack(file) { // name -> bytes, only .png and pack.json, held in memory
  if (fs.statSync(file).isDirectory()) { let total = 0, n = 0; return walk(file, (name, len) => { if (++n > MAX_ENTRIES) bad('That folder has too many files for a character.'); if (!/(\.png|(^|\/)pack\.json)$/i.test(name)) return false; total += len; if (len > MAX_FILE || total > MAX_TOTAL) bad('The pictures in that folder are too large.'); return true; }); }
  const size = fs.statSync(file).size; if (size > MAX_TOTAL) bad('That file is too large for a character.');
  const buf = fs.readFileSync(file), out = new Map(); let total = 0, n = 0;
  const want = (name, len) => { if (++n > MAX_ENTRIES) bad('That archive has too many files for a character.'); if (!/(\.png|(^|\/)pack\.json)$/i.test(norm(name)) || /(^|\/)(__MACOSX|\._)/.test(norm(name))) return false; total += len; if (len > MAX_FILE || total > MAX_TOTAL) bad('The pictures in that archive are too large.'); return true; };
  if (buf.length > 3 && buf[0] === 0x50 && buf[1] === 0x4b) {
    const got = require('fflate').unzipSync(buf, { filter: f => want(f.name, f.originalSize) });
    for (const [k, v] of Object.entries(got)) out.set(norm(k), v);
  } else if (buf.subarray(0, 4).toString('latin1') === 'Rar!') {
    const rar = await require('node-unrar-js').createExtractorFromData({ data: Uint8Array.from(buf).buffer });
    const listing = rar.getFileList(), heads = [...listing.fileHeaders]; // the list can only be opened once at a time
    if (listing.arcHeader.flags.headerEncrypted) bad('That archive is password protected.');
    const files = heads.filter(h => !h.flags.directory && want(h.name, h.unpSize)); if (files.some(h => h.flags.encrypted)) bad('That archive is password protected.');
    const names = new Set(files.map(h => h.name)); for (const f of rar.extract({ files: h => names.has(h.name) }).files) if (f.extraction) out.set(norm(f.fileHeader.name), f.extraction);
  } else bad('That is not a .zip or .rar file.');
  return out;
}
async function add(dir, file) {
  const folder = fs.statSync(file).isDirectory(); let files;
  try { files = await unpack(file); } catch (e) { throw /^(That|The)/.test(e.message) ? e : new Error('That archive could not be read. It may be damaged.'); }
  const packs = [...files.keys()].filter(k => /(^|\/)pack\.json$/i.test(k)).sort((a, b) => a.split('/').length - b.split('/').length);
  if (!packs.length) { // only pictures: make the pack.json from their names
    if (![...files.keys()].some(k => /\.png$/i.test(k))) bad(folder ? 'There are no PNG pictures in that folder.' : 'There is no pack.json in that archive, so it is not a character pack.');
    const base = path.basename(file).replace(/\.(zip|rar)$/i, ''), made = make(files, base);
    return { ...(await install(dir, made.pack, made.write)), made: made.report };
  }
  if (packs.length > 1) bad(`That ${folder ? 'folder' : 'archive'} holds more than one character. Add them one at a time.`);
  const root = packs[0].slice(0, -'pack.json'.length); let p;
  try { p = JSON.parse(Buffer.from(files.get(packs[0])).toString('utf8').replace(/^\uFEFF/, '')); } catch { bad(`The pack.json in that ${folder ? 'folder' : 'archive'} is not valid JSON.`); }
  check(p); const write = new Map();
  for (const [k, v] of Object.entries(p.poses)) {
    const rel = path.posix.normalize(norm(v.file)); if (rel.startsWith('../') || rel.startsWith('/') || /[:*?"<>|\0]/.test(rel)) bad(`The pose "${k}" points outside the character folder.`);
    const b = files.get(root + rel); if (!b) bad(`The picture for "${k}" (${rel}) is missing from the ${folder ? 'folder' : 'archive'}.`);
    const d = png(b, `The picture for "${k}"`); if (d.w !== p.canvas || d.h !== p.canvas) bad(`The picture for "${k}" must be ${p.canvas} × ${p.canvas} pixels.`);
    write.set(rel, d.buf);
  }
  return install(dir, p, write);
}
function png(b, what) {
  const d = Buffer.from(b); if (d.length < 24 || d.readUInt32BE(0) !== 0x89504e47 || d.readUInt32BE(12) !== 0x49484452) bad(`${what} is not a real PNG.`);
  return { buf: d, w: d.readUInt32BE(16), h: d.readUInt32BE(20) };
}
function install(dir, p, write) { // a failed add leaves the current one alone
  fs.mkdirSync(dir, { recursive: true }); const to = path.join(dir, p.id), tmp = fs.mkdtempSync(path.join(dir, '.adding-')), old = path.join(dir, '.old-' + p.id);
  try {
    for (const [rel, d] of write) { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, d); }
    fs.writeFileSync(path.join(tmp, 'pack.json'), JSON.stringify(p, null, 1));
    fs.rmSync(old, { recursive: true, force: true }); const had = fs.existsSync(to); if (had) fs.renameSync(to, old);
    try { fs.renameSync(tmp, to); } catch (e) { if (had) fs.renameSync(old, to); throw e; }
    fs.rmSync(old, { recursive: true, force: true }); return { id: p.id, name: String(p.name || p.id).slice(0, 60), updated: had };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// ---- making a pack from pictures ----
// Two ways to name them, and they mix:
//   pose pictures   idle_stand.png, walk_l_1.png, ...   one picture per pose, used in every animation that has that pose
//   animation folders  walk_left/1.png, walk_left/2.png, ...   any number of frames, played in number order
const key = s => s.toLowerCase().replace(/[\s-]+/g, '_');
const MAX_FRAMES = 60, MIN_MS = 40;
function make(files, base) {
  const std = builtin(), named = new Map(), folders = new Map(), ignored = []; let size = null;
  const pic = (rel, b) => { const d = png(b, `"${rel}"`); if (d.w !== d.h) bad(`"${rel}" is ${d.w} × ${d.h} pixels. Every picture must be square.`); if (d.w < 16 || d.w > 4096) bad(`"${rel}" must be 16 to 4096 pixels wide.`); if (size === null) size = d.w; else if (d.w !== size) bad(`"${rel}" is ${d.w} × ${d.w} pixels, but the others are ${size} × ${size}. They must all be the same size.`); return d.buf; };
  for (const [rel, b] of files) {
    if (!/\.png$/i.test(rel)) continue;
    const parts = rel.split('/'), stem = key(parts.at(-1).replace(/\.png$/i, '')), parent = parts.length > 1 ? key(parts.at(-2)) : '';
    if (Object.hasOwn(std.poses, stem)) { if (!named.has(stem)) named.set(stem, pic(rel, b)); }
    else if (Object.hasOwn(std.animations, parent) && parent[0] !== '_' && /\d/.test(stem)) { const l = folders.get(parent) || []; l.push({ n: +stem.match(/\d+/g).at(-1), rel, b }); folders.set(parent, l); }
    else ignored.push(rel);
  }
  const anims = JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(std.animations).filter(([k]) => k[0] !== '_')))), poses = {}, write = new Map(), mine = new Set();
  const addPose = (name, buf, like) => { const file = `poses/${name}.png`; poses[name] = { file, anchor: (std.poses[like] || {}).anchor || 'feet', mirror: !!(std.poses[like] || {}).mirror }; write.set(file, buf); };
  for (const [name, buf] of named) { addPose(name, buf, name); mine.add(name); }
  for (const [a, list] of folders) { // one folder replaces that animation's frames
    list.sort((x, y) => x.n - y.n || x.rel.localeCompare(y.rel)); if (list.length > MAX_FRAMES) bad(`The folder "${a}" has more than ${MAX_FRAMES} frames.`);
    const was = anims[a].frames, total = was.reduce((t, f) => t + f[1], 0), avg = total / was.length;
    const ms = i => Math.max(MIN_MS, Math.round(list.length === was.length ? was[i][1] : anims[a].loop ? avg : total / list.length));
    anims[a].frames = list.map((f, i) => { const name = `${a}_f${i + 1}`, like = was[Math.min(was.length - 1, Math.floor(i * was.length / list.length))][0]; addPose(name, pic(f.rel, f.b), like); return [name, ms(i)]; });
    for (const [i, [p]] of was.entries()) if (!poses[p]) poses[p] = { ...poses[anims[a].frames[Math.min(list.length - 1, Math.floor(i * list.length / was.length))][0]], anchor: std.poses[p].anchor, mirror: std.poses[p].mirror }; // the standard pose, for apps that look it up by name
  }
  const stand = poses.idle_stand ? 'idle_stand' : anims.idle.frames[0][0];
  if (!poses[stand]) bad('Add at least a standing picture: idle_stand.png, or a folder named "idle" with numbered frames.');
  const standIn = new Set();
  for (const [p, v] of Object.entries(std.poses)) if (!poses[p]) { poses[p] = { file: poses[stand].file, anchor: v.anchor, mirror: false }; standIn.add(p); }
  for (const a of Object.values(anims)) for (const f of a.frames) if (!poses[f[0]]) { f[0] = stand; }
  const uses = a => anims[a].frames.some(f => !standIn.has(f[0]) && (a === 'idle' || folders.has(a) || f[0] !== stand)), all = Object.keys(anims); // the standing picture alone does not count
  const m = measure(write.get(poses[stand].file)), id = key(base).replace(/[^a-z0-9_-]/g, '').slice(0, 40) || 'my_character';
  const pack = { format: 'thatpet-pack/1', id, name: base.slice(0, 60) || 'My character', version: '1.0.0', author: '', canvas: size, floor: m ? m.floor : std.floor, ...(m ? { stand_height: m.height } : {}), scale_hint: 1, poses, animations: anims };
  check(pack);
  return { pack, write, report: { yours: all.filter(uses), standIn: all.filter(a => !uses(a)), ignored: ignored.slice(0, 20) } };
}
// Where the feet are and how tall she stands, from the standing picture's see-through pixels.
function measure(buf) {
  try {
    let o = 8, ihdr, idat = [], pal = null;
    while (o < buf.length) { const n = buf.readUInt32BE(o), t = buf.toString('latin1', o + 4, o + 8), d = buf.subarray(o + 8, o + 8 + n); if (t === 'IHDR') ihdr = d; else if (t === 'IDAT') idat.push(d); else if (t === 'tRNS') pal = d; else if (t === 'IEND') break; o += 12 + n; }
    const w = ihdr.readUInt32BE(0), h = ihdr.readUInt32BE(4), depth = ihdr[8], type = ihdr[9];
    if (ihdr[12] || ![6, 4, 3].includes(type) || (type === 3 ? depth !== 8 : depth !== 8 && depth !== 16)) return null;
    const ch = { 6: 4, 4: 2, 3: 1 }[type], bpp = ch * depth / 8, stride = w * bpp, raw = zlib.inflateSync(Buffer.concat(idat)), row = Buffer.alloc(stride), prev = Buffer.alloc(stride);
    let top = -1, bottom = -1;
    for (let y = 0; y < h; y++) {
      const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? row[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0, x = src[i];
        row[i] = f === 0 ? x : f === 1 ? x + a : f === 2 ? x + b : f === 3 ? x + ((a + b) >> 1) : (() => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); })();
      }
      let seen = false;
      for (let px = 0; px < w && !seen; px++) { const alpha = type === 3 ? (pal && row[px] < pal.length ? pal[row[px]] : 255) : row[px * bpp + (ch - 1) * depth / 8]; if (alpha > 40) seen = true; }
      if (seen) { if (top < 0) top = y; bottom = y; }
      row.copy(prev);
    }
    if (top < 0) return null;
    const floor = Math.min(1, Math.max(0.51, (bottom + 1) / h)), height = Math.min(1, Math.max(0.11, (bottom - top + 1) / h));
    return { floor: +floor.toFixed(4), height: +height.toFixed(4) };
  } catch { return null; }
}
// The "Make your own pet" window sends finished frames: { name, frames: { idle: [{ png, ms? }], walk_left: [...], ... } }.
// They are square PNGs it drew itself; here they go through the same checks as a folder of pictures.
const MAKER = ['idle', 'walk_left', 'walk_right', 'thinking', 'working', 'attention', 'celebrating'], MAKER_MAX = 12;
async function makeFrom(dir, v) {
  const obj = o => o && typeof o === 'object' && !Array.isArray(o);
  if (!obj(v) || !obj(v.frames)) bad('Nothing to make.');
  const name = String(v.name || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 60) || 'My pet', files = new Map(), ms = {}; let total = 0;
  for (const [a, list] of Object.entries(v.frames)) {
    if (!MAKER.includes(a) || !Array.isArray(list)) bad(`"${a}" is not something a pet can do.`);
    if (list.length > MAKER_MAX) bad(`${a} has more than ${MAKER_MAX} pictures.`);
    list.forEach((f, i) => { const b = Buffer.from(f && f.png || []); total += b.length; if (b.length > MAX_FILE || total > MAX_TOTAL) bad('Those pictures are too large.'); files.set(`${a}/${i + 1}.png`, b); });
    if (list.length && list.every(f => Number.isFinite(f.ms))) ms[a] = list.map(f => Math.min(10000, Math.max(MIN_MS, Math.round(f.ms))));
  }
  if (!v.frames.idle || !v.frames.idle.length) bad('Add a picture of your pet first.');
  const made = make(files, name), taken = new Set(list(dir).map(p => p.id)); let id = made.pack.id === 'my_character' ? 'my_pet' : made.pack.id;
  for (let n = 2; taken.has(id); n++) id = `${made.pack.id.slice(0, 36)}_${n}`; // a new pet never replaces another one
  made.pack.id = id; made.pack.name = name;
  for (const [a, t] of Object.entries(ms)) made.pack.animations[a].frames.forEach((f, i) => { f[1] = t[i]; }); // an animated GIF keeps its own timing
  check(made.pack); return install(dir, made.pack, made.write);
}
function exportZip(dir, id, to) { // the pack as ThatLev's app and DeskPal take it: a folder with pack.json and its pictures
  const p = list(dir).find(q => q.id === id); if (!p) bad('That character is not installed.');
  const out = { [`${p.id}/pack.json`]: Buffer.from(JSON.stringify(p.json, null, 1)) };
  for (const v of Object.values(p.json.poses)) { const f = path.resolve(p.dir, v.file); if (f.startsWith(p.dir + path.sep) && fs.existsSync(f)) out[`${p.id}/${path.relative(p.dir, f).split(path.sep).join('/')}`] = fs.readFileSync(f); }
  fs.writeFileSync(to, require('fflate').zipSync(out, { level: 0 })); return to;
}
function remove(dir, id) { const p = list(dir).find(q => q.id === id); if (p) fs.rmSync(p.dir, { recursive: true, force: true }); }
module.exports = { list, load, add, makeFrom, remove, check, exportZip, measure };
