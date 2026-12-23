(async () => {
  const c = document.getElementById('c'), g = c.getContext('2d'), bub = document.getElementById('b');
  const { pack, img, cfg: cfg0, displays, tired } = await api.init(); let cfg = cfg0; if (!pack) return; // no character installed yet
  const pics = {}, bbox = {}, masks = {}, M = 128;
  await Promise.all(Object.entries(img).map(async ([k, b]) => { pics[k] = await createImageBitmap(new Blob([b], { type: 'image/png' })); }));
  { const t = new OffscreenCanvas(M, M).getContext('2d', { willReadFrequently: true });
    for (const k in pics) { t.clearRect(0, 0, M, M); t.drawImage(pics[k], 0, 0, M, M); const d = t.getImageData(0, 0, M, M).data, m = new Uint8Array(M * M); let l = M, r = 0, u = M, w = 0;
      for (let i = 0; i < M * M; i++) if (d[i * 4 + 3] > 40) { m[i] = 1; const x = i % M, y = i / M | 0; if (x < l) l = x; if (x > r) r = x; if (y < u) u = y; if (y > w) w = y; }
      masks[k] = m; bbox[k] = { l: l / M, t: u / M, r: (r + 1) / M, b: (w + 1) / M }; } }
  const e = window.engine = new Engine(pack, bbox, { size: cfg.size, wander: cfg.wander, displays });
  if (Number.isFinite(cfg.x)) { e.x = cfg.x; e.setDisplays(displays); } e.tired = tired;

  // ---- window geometry: (x,y) of the engine always lands on the same spot in the window ----
  let W, H, S, cx, fy, dpr, scaled = {};
  function layout() { dpr = devicePixelRatio || 1; S = e.S; W = Math.ceil(Math.max(S * 1.15, 250)); H = Math.ceil(S + 58); cx = W / 2; fy = H - 14 - S * (1 - pack.floor); c.width = W * dpr; c.height = H * dpr; c.style.width = W + 'px'; c.style.height = H + 'px'; scaled = {}; }
  layout();
  const pic = k => { if (scaled[k] === undefined) { scaled[k] = null; const px = Math.max(1, Math.round(S * dpr)), was = scaled; createImageBitmap(pics[k], { resizeWidth: px, resizeHeight: px, resizeQuality: 'high' }).then(b => { if (was === scaled) scaled[k] = b; }); } return scaled[k] || pics[k]; };

  // ---- events from the app ----
  let label = '', project = '', note = null, fade = false, alpha = 1;
  const SAY = { celebrating: 'Done!', rare_surprise: '', oops: 'Oops, that failed', error: 'Something went wrong', grateful: 'Thank you!', helper: 'A helper joins in', compacting: 'Tidying up memory' };
  api.on('agent', s => { label = s.label || ''; project = s.project || ''; e.setAgent(s.state); if (s.state === 'attention') note = null; });
  api.on('pulse', p => { note = SAY[p.name] ? { text: SAY[p.name], until: e.now + 4500, shot: p.name } : null; e.pulse(p.name); });
  api.on('displays', d => e.setDisplays(d)); api.on('tired', t => { e.tired = t; }); api.on('teleport', d => e.teleport(d));
  api.on('cfg', n => { const s = n.size !== cfg.size; cfg = n; e.setWander(n.wander); if (s) { e.setSize(n.size); layout(); } });
  api.on('fade', f => { fade = f; if (!f) alpha = 1; });
  api.on('pat', () => { e.wake(); if (e.mode === 'ground' && !e.busy() && !e.landing) { burst('hearts'); e.timed('idle_fidget'); } });

  // ---- mouse ----
  let hit = false, down = null, last = null;
  const inside = p => { if (!last) return false; const u = (p.x - (cx - S / 2)) / S, v = (p.y - (fy - S * pack.floor)) / S; let i = Math.floor((last.mirror ? 1 - u : u) * M); const j = Math.floor(v * M); if (i < 1 || j < 1 || i >= M - 1 || j >= M - 1) return false; const m = masks[last.pose]; return !!(m[j * M + i] || m[j * M + i + 1] || m[j * M + i - 1]); };
  api.on('cursor', p => { if (down) return; const n = p.inside && inside(p); if (n !== hit) { hit = n; api.send('hit', n); c.style.cursor = n ? 'grab' : 'default'; } });
  api.on('dragpos', p => { if (!down) return; if (!down.moved) { down.p0 = down.p0 || p; if (Math.hypot(p.x - down.p0.x, p.y - down.p0.y) < 6) return; down.moved = true; e.grab(p.x, p.y); } e.dragTo(p.x, p.y); });
  c.addEventListener('pointerdown', ev => { if (ev.button !== 0) return; down = { moved: false }; c.setPointerCapture(ev.pointerId); api.send('drag', true); });
  const up = () => { if (!down) return; const m = down.moved; down = null; api.send('drag', false); if (m) e.release(); else { e.wake(); api.send('click'); } };
  c.addEventListener('pointerup', ev => { if (ev.button === 0) up(); }); c.addEventListener('lostpointercapture', up);
  addEventListener('contextmenu', ev => { ev.preventDefault(); api.send('menu'); });

  // ---- particles ----
  let ps = []; const R = (a, b) => a + Math.random() * (b - a); let pKey = '', pNext = {};
  const headTop = () => fy - (pack.floor - (bbox[e.pose] || bbox.idle_stand).t) * S;
  function add(kind, o) { ps.push({ kind, x: 0, y: 0, vx: 0, vy: 0, g: 0, life: 1000, t: 0, size: 6, rot: 0, vr: 0, color: '#fff', ...o }); }
  function burst(k) {
    const z = Math.sqrt(e.size), hy = headTop(), mid = fy - S * .45;
    if (k === 'confetti') for (let i = 0; i < 30; i++) add(k, { x: cx + R(-20, 20), y: hy + 30, vx: R(-95, 95) * z, vy: R(-170, -60) * z, g: 260, life: R(900, 1400), size: R(3, 6) * z, rot: R(0, 6), vr: R(-9, 9), color: ['#f0702f', '#f6c445', '#8a63d2', '#2bb3a3'][i % 4] });
    if (k === 'hearts') for (let i = 0; i < 6; i++) add(k, { x: cx + R(-S * .26, S * .26), y: mid - R(0, S * .25), vy: R(-60, -35), life: R(900, 1400), size: R(6, 10) * z, color: '#ff6f9f' });
    if (k === 'sparkle' || k === 'sparkle_small') for (let i = 0; i < 7; i++) add('sparkle', { x: cx + R(-S * .34, S * .34), y: fy - R(S * .25, S * .8), life: R(600, 1200), t: -i * 60, size: (k === 'sparkle' ? R(6, 10) : R(3.5, 6)) * z, color: '#ffd35c' });
    if (k === 'sweat') add(k, { x: cx + S * .15, y: hy + S * .1, vy: 26, life: 950, size: 6 * z, color: '#62b6f0' });
    if (k === 'dust') for (let i = 0; i < 9; i++) add(k, { x: cx + R(-S * .12, S * .12), y: fy - 3, vx: R(-85, 85), vy: R(-24, -4), life: R(600, 900), size: R(5, 10) * z, color: '#b9b2ab' });
    if (k === 'poof') for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; add(k, { x: cx, y: mid, vx: Math.cos(a) * 110 * z, vy: Math.sin(a) * 110 * z, life: 620, size: 11 * z, color: '#ffffff' }); }
  }
  const LOOP = { zzz: 1300, exclaim: 0, thought_dots: 0 };
  function particles(v, ms) {
    const key = v.animKey + ':' + (v.t < (particles.t ?? 1e9) ? ++particles.n : particles.n); particles.t = v.t;
    if (key !== pKey) { pKey = key; pNext = {}; for (const k of v.particles) if (!(k in LOOP)) burst(k); }
    if (v.particles.includes('zzz') && (pNext.z = (pNext.z || 0) - ms) <= 0) { pNext.z = 1100; add('zzz', { x: cx + S * .1, y: headTop() + 6, vx: 9, vy: -20, life: 1400, size: 13 * Math.sqrt(e.size), color: '#8fa3d9' }); }
    for (const p of ps) { p.t += ms; if (p.t < 0) continue; const d = ms / 1000; p.vy += p.g * d; p.x += p.vx * d; p.y += p.vy * d; p.rot += p.vr * d; if (p.kind === 'dust' || p.kind === 'poof') { p.vx *= .94; p.vy *= .94; } } ps = ps.filter(p => p.t < p.life);
  }
  particles.n = 0;
  function drawParticles(v) {
    for (const p of ps) { if (p.t < 0) continue; const k = p.t / p.life; g.save(); g.globalAlpha = alpha * Math.min(1, (1 - k) * 2.2); g.translate(p.x, p.y); g.rotate(p.rot); g.fillStyle = p.color; const s = p.size; g.beginPath();
      if (p.kind === 'confetti') g.rect(-s / 2, -s / 3, s, s * .66);
      else if (p.kind === 'hearts') { g.scale(s / 10, s / 10); g.moveTo(0, 8); g.bezierCurveTo(-14, -2, -7, -12, 0, -5); g.bezierCurveTo(7, -12, 14, -2, 0, 8); }
      else if (p.kind === 'sparkle') { const q = s * Math.sin(Math.PI * k); for (let i = 0; i < 8; i++) { const r = i % 2 ? q * .3 : q, a = i * Math.PI / 4; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); }
      else if (p.kind === 'sweat') { g.moveTo(0, -s * 1.3); g.quadraticCurveTo(s, s * .3, 0, s * .8); g.quadraticCurveTo(-s, s * .3, 0, -s * 1.3); }
      else if (p.kind === 'zzz') { g.font = `700 ${s * (.7 + k * .5)}px "Segoe UI",sans-serif`; g.fillText('z', 0, 0); }
      else { g.globalAlpha *= .75; g.arc(0, 0, s * (.6 + k * .7), 0, 7); }
      g.fill(); g.restore(); }
    const z = Math.sqrt(e.size), hy = headTop();
    if (v.particles.includes('thought_dots')) for (let i = 0; i < 3; i++) { const q = .5 + .5 * Math.sin(v.t / 260 - i * .9); g.globalAlpha = alpha * (.45 + .55 * q); g.fillStyle = '#fffdf9'; g.strokeStyle = '#4a2a1c'; g.lineWidth = 1.2; g.beginPath(); g.arc(cx + S * .2 + i * 9 * z, hy + 8 - i * 5 * z, (2.2 + q * 1.4) * z, 0, 7); g.fill(); g.stroke(); }
    if (v.particles.includes('exclaim')) { const y = hy + S * .06 - Math.abs(Math.sin(v.t / 210)) * 7, x = cx + S * .3; g.globalAlpha = alpha; g.fillStyle = '#d9552b'; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 10 * z, 0, 7); g.fill(); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.roundRect(x - 1.5 * z, y - 5.5 * z, 3 * z, 6.5 * z, 1.5 * z); g.arc(x, y + 4 * z, 1.7 * z, 0, 7); g.fill(); }
    g.globalAlpha = 1;
  }

  // ---- draw ----
  function drawPose(k, v, a) { g.globalAlpha = a; g.drawImage(pic(k), cx - S / 2, fy - S * pack.floor, S, S); }
  function draw(v) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); g.imageSmoothingQuality = 'high';
    const b = bbox[v.pose], top = fy - S * pack.floor, py = v.anchor === 'feet' ? fy : v.anchor === 'top' ? top + (b.t + .02) * S : top + S * .5, px = v.anchor === 'wall' ? cx - S / 2 + b.l * S : cx;
    g.save(); if (v.mirror) { g.translate(2 * cx, 0); g.scale(-1, 1); }
    g.translate(px + v.dx, py + v.dy); g.rotate(v.rot * Math.PI / 180); g.scale(v.sx, v.sy); g.translate(-px, -py);
    const al = alpha * v.alpha; if (v.prev) { drawPose(v.prev, v, al * (1 - v.blend * v.blend)); drawPose(v.pose, v, al * Math.min(1, v.blend * 1.6)); } else drawPose(v.pose, v, al);
    g.restore(); g.globalAlpha = 1; drawParticles(v);
  }
  let bText = null;
  function bubble(v) {
    if (note && (e.now > note.until || (e.shot !== note.shot && !e.queue.includes(note.shot) && !e.landing && e.mode === 'ground'))) note = null;
    let t = ''; const grounded = e.mode === 'ground'; if (cfg.bubbles && grounded && alpha > .9) t = note ? note.text : e.busy() ? label : '';
    const p = t && e.agent.state === 'attention' ? project : '', id = t + '|' + p;
    if (id !== bText) { bText = id; if (t) { bub.textContent = t; if (p) { const s = document.createElement('small'); s.textContent = p; bub.append(s); } } bub.className = (t ? 'on ' : '') + (t && !note && e.agent.state === 'attention' ? 'attention' : ''); }
    if (t) { const y = Math.max(0, headTop() - bub.offsetHeight - 10); bub.style.transform = `translate(calc(-50% + ${shift}px),${Math.round(y)}px)`; }
  }
  let lx, ly, lw, lh, shift = 0, prev = performance.now(), acc = 0, placeT = 0;
  function frame(now) {
    requestAnimationFrame(frame); acc += now - prev; prev = now;
    if (devicePixelRatio !== dpr) layout();
    if (acc < (e.lively() || ps.length || fade || note ? 14 : 48)) return; // ~20 fps is plenty for breathing
    const ms = acc; acc = 0; for (let left = Math.min(ms, 2000); left > 0; left -= 50) e.tick(Math.min(50, left));
    if (fade && alpha > 0) { alpha = Math.max(0, alpha - ms / 1200); if (!alpha) api.send('faded'); }
    const x = Math.round(e.x - cx), y = Math.round(e.y - fy);
    if (x !== lx || y !== ly || W !== lw || H !== lh) { lx = x; ly = y; lw = W; lh = H; api.send('move', { x, y, w: W, h: H }); }
    const d = e.display(), half = bub.offsetWidth / 2; shift = Math.max(0, d.x + half + 4 - e.x) - Math.max(0, e.x + half + 4 - d.x - d.width); shift = Math.max(half - cx, Math.min(cx - half, shift));
    if ((placeT += ms) > 60000) { placeT = 0; api.send('place', e.x); }
    last = e.view(); particles(last, ms); draw(last); bubble(last);
  }
  requestAnimationFrame(frame); api.send('ready');
})();
