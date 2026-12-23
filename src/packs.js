// Characters: finds installed packs, loads one, and adds new ones from a .zip or .rar.
// A pack is only pictures and JSON. Nothing else in an archive is ever written to disk.
const fs = require('fs'), path = require('path');
const BUILTIN = path.join(__dirname, 'pack'), MAX_FILE = 25e6, MAX_TOTAL = 300e6, MAX_ENTRIES = 3000;
const OPTIONAL = new Set(['tired_stand']);
const builtin = () => JSON.parse(fs.readFileSync(path.join(BUILTIN, 'opus55', 'pack.json'), 'utf8'));
const bad = m => { throw new Error(m); };

function list(dir) { // an added pack wins over the built-in one with the same id
  const out = [];
  for (const [root, added] of [[dir, true], [BUILTIN, false]]) {
    let ds = []; try { ds = fs.readdirSync(root); } catch {}
    for (const d of ds) { if (d[0] === '.') continue; try { const p = JSON.parse(fs.readFileSync(path.join(root, d, 'pack.json'), 'utf8')); check(p); if (!out.some(o => o.id === p.id)) out.push({ id: p.id, name: String(p.name || p.id).slice(0, 60), dir: path.join(root, d), json: p, added }); } catch {} }
  }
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
  for (const k of Object.keys(builtin().poses)) if (!OPTIONAL.has(k) && !p.poses[k]) bad(`The pose "${k}" is missing from pack.json.`);
  for (const [k, v] of Object.entries(p.poses)) if (!obj(v) || typeof v.file !== 'string' || !/\.png$/i.test(v.file)) bad(`The pose "${k}" has no PNG file.`);
  for (const [k, a] of Object.entries(p.animations)) {
    if (k[0] === '_') continue;
    if (!obj(a) || !Array.isArray(a.frames) || !a.frames.length) bad(`The animation "${k}" has no frames.`);
    for (const f of a.frames) if (!Array.isArray(f) || !Object.hasOwn(p.poses, f[0]) || !(f[1] > 0)) bad(`The animation "${k}" uses a pose that is not in the pack, or a time of 0.`);
  }
}
function load(dir, id) {
  const all = list(dir), p = all.find(q => q.id === id) || all.find(q => !q.added) || all[0], std = builtin().animations, img = {}, anims = {};
  for (const [k, v] of Object.entries(p.json.poses)) { const f = path.resolve(p.dir, v.file); if (f.startsWith(p.dir + path.sep)) img[k] = fs.readFileSync(f); }
  for (const [k, a] of Object.entries({ ...std, ...p.json.animations })) if (k[0] !== '_' && a.frames.every(f => img[f[0]])) anims[k] = a;
  return { pack: { ...p.json, animations: anims }, img };
}

const norm = n => n.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
async function unpack(file) { // name -> bytes, only .png and pack.json, held in memory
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
  let files; try { files = await unpack(file); } catch (e) { throw /^(That|The)/.test(e.message) ? e : new Error('That archive could not be read. It may be damaged.'); }
  const packs = [...files.keys()].filter(k => /(^|\/)pack\.json$/i.test(k)).sort((a, b) => a.split('/').length - b.split('/').length);
  if (!packs.length) bad('There is no pack.json in that archive, so it is not a character pack.');
  if (packs.length > 1) bad('That archive holds more than one character. Add them one at a time.');
  const root = packs[0].slice(0, -'pack.json'.length); let p;
  try { p = JSON.parse(Buffer.from(files.get(packs[0])).toString('utf8').replace(/^\uFEFF/, '')); } catch { bad('The pack.json in that archive is not valid JSON.'); }
  check(p); const write = new Map();
  for (const [k, v] of Object.entries(p.poses)) {
    const rel = path.posix.normalize(norm(v.file)); if (rel.startsWith('../') || rel.startsWith('/') || /[:*?"<>|\0]/.test(rel)) bad(`The pose "${k}" points outside the character folder.`);
    const b = files.get(root + rel); if (!b) bad(`The picture for "${k}" (${rel}) is missing from the archive.`);
    const d = Buffer.from(b); if (d.length < 24 || d.readUInt32BE(0) !== 0x89504e47 || d.readUInt32BE(12) !== 0x49484452) bad(`The picture for "${k}" is not a real PNG.`);
    if (d.readUInt32BE(16) !== p.canvas || d.readUInt32BE(20) !== p.canvas) bad(`The picture for "${k}" must be ${p.canvas} × ${p.canvas} pixels.`);
    write.set(rel, d);
  }
  fs.mkdirSync(dir, { recursive: true }); const to = path.join(dir, p.id), tmp = fs.mkdtempSync(path.join(dir, '.adding-')), old = path.join(dir, '.old-' + p.id); // a failed add leaves the current one alone
  try {
    for (const [rel, d] of write) { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, d); }
    fs.writeFileSync(path.join(tmp, 'pack.json'), JSON.stringify(p, null, 1));
    fs.rmSync(old, { recursive: true, force: true }); const had = fs.existsSync(to); if (had) fs.renameSync(to, old);
    try { fs.renameSync(tmp, to); } catch (e) { if (had) fs.renameSync(old, to); throw e; }
    fs.rmSync(old, { recursive: true, force: true }); return { id: p.id, name: String(p.name || p.id).slice(0, 60), updated: had };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
function remove(dir, id) { const p = list(dir).find(q => q.id === id && q.added); if (p) fs.rmSync(p.dir, { recursive: true, force: true }); }
module.exports = { list, load, add, remove, check };
