// "Make your own pet": any picture (or animated GIF) becomes a pet.
// Everything is drawn here, in the window: each picture is cut out from a plain background, trimmed, and placed
// standing on the floor of a square 512 × 512 frame. The app turns those frames into a normal character pack.
const $ = i => document.getElementById(i);
const SIZE = 512, FLOOR = Math.round(.965 * SIZE), FIT_W = .9 * SIZE, FIT_H = .84 * SIZE, MAX_IN = 1024, MAX_FRAMES = 12, MAX_BYTES = 60e6;
const SECS = [['walk', 'Walking', 'when it strolls around', 150], ['thinking', 'Thinking', 'while Claude thinks', 400], ['working', 'Working', 'while Claude uses a tool', 220], ['attention', 'Needs you', 'when Claude needs your OK', 260], ['celebrating', 'Done', 'when Claude finishes', 260]];
const S = { main: [], walk: [], thinking: [], working: [], attention: [], celebrating: [] }; // each: [{ raw: canvas, ms, g: group, out: canvas }]
let facing = 'ahead', group = 0, busy = false;
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const err = t => { $('err').textContent = t || ''; };

// ---- reading pictures, including every frame of an animated GIF / WebP / PNG ----
async function decode(file, cap) {
  if (!/^image\/(png|jpeg|gif|webp|bmp)$/.test(file.type) && !/\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name)) throw Error(`"${file.name}" is not a picture DeskPal can use. Try PNG, JPG, GIF, WebP or BMP.`);
  if (file.size > MAX_BYTES) throw Error(`"${file.name}" is too large.`);
  const fit = (src, w, h) => { const k = Math.min(1, MAX_IN / Math.max(w, h)), c = canvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c; };
  const type = file.type || ({ gif: 'image/gif', webp: 'image/webp', png: 'image/png' })[file.name.split('.').pop().toLowerCase()];
  if (window.ImageDecoder && /gif|webp|png/.test(type || '')) {
    try {
      const dec = new ImageDecoder({ data: await file.arrayBuffer(), type }); await dec.tracks.ready; const t = dec.tracks.selectedTrack;
      if (t && t.animated) {
        await dec.completed; const n = t.frameCount, pick = n <= cap ? [...Array(n).keys()] : [...Array(cap).keys()].map(i => Math.floor(i * n / cap)), out = [];
        for (const i of pick) { const { image: f } = await dec.decode({ frameIndex: i }); const step = n <= cap ? 1 : n / cap; out.push({ raw: fit(f, f.displayWidth, f.displayHeight), ms: f.duration ? f.duration / 1000 * step : null }); f.close(); }
        dec.close(); if (out.length > 1) return out;
      } else dec.close();
    } catch {}
  }
  let b; try { b = await createImageBitmap(file); } catch { throw Error(`"${file.name}" could not be opened. It may be damaged.`); }
  const r = fit(b, b.width, b.height); b.close(); return [{ raw: r, ms: null }];
}

// ---- cutting out a plain background ----
function cutOut(d, w, h) {
  const px = [], add = i => px.push(i); for (let x = 0; x < w; x++) { add(x); add((h - 1) * w + x); } for (let y = 1; y < h - 1; y++) { add(y * w); add(y * w + w - 1); }
  if (px.filter(i => d[i * 4 + 3] < 200).length > px.length * .1) return; // already see-through around the edge
  const bins = new Map(); for (const i of px) { const k = (d[i * 4] >> 4) << 8 | (d[i * 4 + 1] >> 4) << 4 | d[i * 4 + 2] >> 4; bins.set(k, (bins.get(k) || 0) + 1); }
  let best = 0, bk = 0; for (const [k, n] of bins) if (n > best) { best = n; bk = k; }
  if (best < px.length * .3) return; // no one background colour: leave the picture as it is
  let r = 0, g = 0, b = 0, n = 0; for (const i of px) { const k = (d[i * 4] >> 4) << 8 | (d[i * 4 + 1] >> 4) << 4 | d[i * 4 + 2] >> 4; if (k === bk) { r += d[i * 4]; g += d[i * 4 + 1]; b += d[i * 4 + 2]; n++; } }
  r /= n; g /= n; b /= n; const T = 42, dist = i => Math.hypot(d[i * 4] - r, d[i * 4 + 1] - g, d[i * 4 + 2] - b);
  const gone = new Uint8Array(w * h), stack = new Int32Array(w * h); let top = 0;
  for (const i of px) if (!gone[i] && dist(i) < T) { gone[i] = 1; stack[top++] = i; }
  while (top) { const i = stack[--top], x = i % w; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !gone[j] && dist(j) < T) { gone[j] = 1; stack[top++] = j; } }
  for (let i = 0; i < w * h; i++) {
    if (gone[i]) { d[i * 4 + 3] = 0; continue; }
    const x = i % w; if (!((x > 0 && gone[i - 1]) || (x < w - 1 && gone[i + 1]) || (i >= w && gone[i - w]) || (i + w < w * h && gone[i + w]))) continue;
    const k = Math.min(1, (dist(i) - T) / T); d[i * 4 + 3] = Math.round(d[i * 4 + 3] * Math.max(.15, k)); // soft edge where it meets the background
  }
}

// ---- placing a group of frames (one picture, or all frames of one GIF) on the floor of a square frame ----
function place(items, clear) {
  const cut = items.map(it => { const c = canvas(it.raw.width, it.raw.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(it.raw, 0, 0); if (clear) { const im = g.getImageData(0, 0, c.width, c.height); cutOut(im.data, c.width, c.height); g.putImageData(im, 0, 0); } return c; });
  let l = 1e9, t = 1e9, r = -1, b = -1;
  for (const c of cut) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 24) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; } }
  if (r < 0) { l = t = 0; r = cut[0].width - 1; b = cut[0].height - 1; }
  const w = r - l + 1, h = b - t + 1, k = Math.min(FIT_W / w, FIT_H / h), dw = w * k, dh = h * k;
  items.forEach((it, i) => { const o = canvas(SIZE, SIZE), g = o.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cut[i], l, t, w, h, (SIZE - dw) / 2, FLOOR - dh, dw, dh); it.out = o; });
}
function placeAll() { const clear = $('clear').checked, groups = new Map(); for (const list of Object.values(S)) for (const it of list) { if (!groups.has(it.g)) groups.set(it.g, []); groups.get(it.g).push(it); } for (const g of groups.values()) place(g, clear); }

// ---- the frames the pet gets ----
const flip = c => { const o = canvas(SIZE, SIZE), g = o.getContext('2d'); g.translate(SIZE, 0); g.scale(-1, 1); g.drawImage(c, 0, 0); return o; };
function stroll(c) { // no walking pictures: a little waddle made from the main picture
  return [[-4, 0], [0, 14], [4, 0], [0, 14]].map(([deg, lift]) => { const o = canvas(SIZE, SIZE), g = o.getContext('2d'); g.translate(SIZE / 2, FLOOR - lift); g.rotate(deg * Math.PI / 180); g.drawImage(c, -SIZE / 2, -FLOOR); return { out: o, ms: 150 }; });
}
function frames() {
  const walk = S.walk.length ? S.walk.map(it => ({ out: it.out, ms: it.ms })) : stroll(S.main[0].out), turned = walk.map(f => ({ out: flip(f.out), ms: f.ms }));
  const f = { idle: S.main, walk_left: facing === 'right' ? turned : walk, walk_right: facing === 'left' ? turned : walk };
  for (const [k] of SECS.slice(1)) if (S[k].length) f[k] = S[k];
  return f;
}

// ---- preview: it strolls, turns around, and shows each moment when you point at it ----
const pv = $('pv'), pg = pv.getContext('2d'); let show = null, pos = 0, dir = 1, pause = 1200, clock = 0, last = 0;
function tick(now) {
  const dt = Math.min(60, now - (last || now)); last = now; clock += dt;
  const W = pv.clientWidth, H = pv.clientHeight, dpr = devicePixelRatio || 1; if (pv.width !== W * dpr || pv.height !== H * dpr) { pv.width = W * dpr; pv.height = H * dpr; }
  pg.setTransform(dpr, 0, 0, dpr, 0, 0); pg.clearRect(0, 0, W, H);
  $('empty').hidden = !!S.main.length;
  if (S.main.length) {
    const f = frames(), sz = Math.min(W * .78, H * .62), floorY = H * .78, room = Math.max(0, (W - sz * .7) / 2);
    let list = f.idle, label = '';
    if (show) { list = show === 'walk' ? (facing === 'left' ? f.walk_left : f.walk_right) : S[show].length ? S[show] : S.main; label = SECS.find(s => s[0] === show)[1] + (show !== 'walk' && !S[show].length ? ': uses the main picture for now' : ''); }
    else if (pause > 0) pause -= dt;
    else { pos += dir * dt * .045; list = dir < 0 ? f.walk_left : f.walk_right; if (Math.abs(pos) >= room) { pos = Math.sign(pos) * room; dir = -dir; pause = 1400; } }
    const per = list.map(x => x.ms || (show ? SECS.find(s => s[0] === show)[3] : list === f.idle ? 500 : 150)), total = per.reduce((a, b) => a + b, 0); let t = clock % total, i = 0; while (t >= per[i]) t -= per[i++];
    const x = W / 2 + (show ? 0 : pos);
    pg.fillStyle = 'rgba(0,0,0,.28)'; pg.beginPath(); pg.ellipse(x, floorY, sz * .3, sz * .045, 0, 0, 7); pg.fill();
    pg.drawImage(list[Math.min(i, list.length - 1)].out, x - sz / 2, floorY - sz * FLOOR / SIZE, sz, sz);
    $('doing').textContent = label;
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// ---- page ----
function thumb(it, size = 128) { const c = canvas(size, size); c.getContext('2d').drawImage(it.out, 0, 0, size, size); return c; }
function draw() {
  const has = !!S.main.length; $('dropEmpty').hidden = has; $('mainThumb').hidden = $('dropFull').hidden = !has; $('ok').disabled = !has || busy;
  if (has) { const g = $('mainThumb').getContext('2d'); g.clearRect(0, 0, 208, 208); g.drawImage(S.main[0].out, 0, 0, 208, 208); }
  for (const [k] of SECS) {
    const box = document.querySelector(`.sec[data-s=${k}]`); box.querySelector('h4 small').textContent = `${S[k].length}/${MAX_FRAMES}`;
    const tiles = S[k].map((it, i) => { const d = document.createElement('div'); d.className = 'tile'; d.append(thumb(it)); const x = document.createElement('button'); x.className = 'x'; x.textContent = '×'; x.title = 'Remove'; x.setAttribute('aria-label', `Remove frame ${i + 1}`); x.addEventListener('click', () => { S[k].splice(i, 1); draw(); }); d.append(x); return d; });
    if (S[k].length < MAX_FRAMES) { const d = document.createElement('div'); d.className = 'tile'; const b = document.createElement('button'); b.className = 'add'; b.textContent = '+'; b.setAttribute('aria-label', `Add a ${SECS.find(s => s[0] === k)[1]} frame`); b.addEventListener('click', () => pickFor(k)); d.append(b, 'Add frame'); tiles.push(d); }
    box.querySelector('.frames').replaceChildren(...tiles);
  }
}
for (const [k, title, what] of SECS) {
  const d = document.createElement('div'); d.className = 'sec'; d.dataset.s = k; const h = document.createElement('h4'); h.append(title, document.createElement('small')); const w = document.createElement('span'); w.className = 'what'; w.textContent = what; h.append(w);
  const f = document.createElement('div'); f.className = 'frames'; d.append(h, f); $('secs').append(d);
  d.addEventListener('mouseenter', () => { show = k; }); d.addEventListener('mouseleave', () => { show = null; }); d.addEventListener('focusin', () => { show = k; }); d.addEventListener('focusout', () => { show = null; });
  drop(d, files => addTo(k, files));
}
async function setMain(file) {
  if (!file) return; err('');
  try { const got = await decode(file, MAX_FRAMES), g = ++group; for (const it of got) it.g = g; place(got, $('clear').checked); S.main = got; $('mainName').textContent = file.name + (got.length > 1 ? ` · ${got.length} frames` : ''); draw(); }
  catch (e) { err(e.message); }
}
async function addTo(k, files) {
  err('');
  for (const file of files) {
    const room = MAX_FRAMES - S[k].length; if (room <= 0) { err(`${SECS.find(s => s[0] === k)[1]} has room for ${MAX_FRAMES} frames.`); break; }
    try { const got = await decode(file, room), g = ++group; for (const it of got) it.g = g; place(got, $('clear').checked); S[k].push(...got); draw(); } catch (e) { err(e.message); }
  }
}
let pickTarget = null;
function pickFor(k) { pickTarget = k; $('more').value = ''; $('more').click(); }
$('more').addEventListener('change', () => { if (pickTarget) addTo(pickTarget, [...$('more').files]); });
$('file').addEventListener('change', () => setMain($('file').files[0]));
$('drop').addEventListener('click', () => { $('file').value = ''; $('file').click(); });
$('drop').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('drop').click(); } });
function drop(el, f) {
  el.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation(); el.classList.add('over'); });
  el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('over'); });
  el.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); el.classList.remove('over'); const fs = [...e.dataTransfer.files]; if (fs.length) f(fs); });
}
drop($('drop'), fs => setMain(fs[0]));
document.addEventListener('dragover', e => e.preventDefault()); document.addEventListener('drop', e => { e.preventDefault(); if (!S.main.length && e.dataTransfer.files[0]) setMain(e.dataTransfer.files[0]); });
$('clear').addEventListener('change', () => { placeAll(); draw(); });
for (const b of document.querySelectorAll('[data-f]')) b.addEventListener('click', () => { facing = b.dataset.f; for (const o of document.querySelectorAll('[data-f]')) o.setAttribute('aria-pressed', o === b); });
$('cancel').addEventListener('click', () => api.maker('cancel'));
addEventListener('keydown', e => { if (e.key === 'Escape') api.maker('cancel'); });
const png = c => new Promise(r => c.toBlob(b => b.arrayBuffer().then(a => r(new Uint8Array(a))), 'image/png'));
$('ok').addEventListener('click', async () => {
  if (!S.main.length || busy) return; busy = true; draw(); $('ok').textContent = 'Adding…'; err('');
  try {
    const out = {}; for (const [k, list] of Object.entries(frames())) out[k] = await Promise.all(list.map(async f => ({ png: await png(f.out), ...(Number.isFinite(f.ms) ? { ms: f.ms } : {}) })));
    const r = await api.maker('make', { name: $('name').value.trim() || 'My pet', frames: out }); if (r && r.error) err(r.error);
  } catch (e) { err(e.message); } finally { busy = false; $('ok').textContent = 'Add Pet'; draw(); }
});
draw();
