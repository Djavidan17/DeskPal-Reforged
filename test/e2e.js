// Real app on a virtual screen: real hook binary, real mouse, real Chromium extension against a stand-in claude.ai.
const { _electron, chromium } = require('playwright'); const { execFileSync, spawnSync } = require('child_process'); const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..'), out = process.argv[2] || os.tmpdir(), only = process.argv[3], tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-'));
const Fx = require('./fixture-pack'); Fx.writePack(tmp + '/data/packs/tester', 'tester', 'Tester'); // the app ships with no character
const gh = require('http').createServer((q, r) => { const u = `http://127.0.0.1:${gh.address().port}`; if (q.url.endsWith('/releases/latest')) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end(JSON.stringify({ tag_name: 'v9.0.0', body: '', assets: [{ name: 'DeskPal-Portable-Windows.zip', size: 5, browser_download_url: u + '/dl' }] })); } r.writeHead(200); r.end('hello'); }).listen(0, '127.0.0.1'); // stand-in GitHub
const port = +process.env.DESKPAL_PORT || 47655; const env = { ...process.env, DESKPAL_TEST: '1', DESKPAL_DATA: tmp + '/data', DESKPAL_SOCK: tmp + '/s.sock', CLAUDE_CONFIG_DIR: tmp + '/claude', DESKPAL_PORT: String(port) };
const zz = ms => new Promise(r => setTimeout(r, ms)); let pass = 0; const ok = (c, m) => { assert(c, m); pass++; console.log('  ok', m); };
const x = (...a) => execFileSync('xdotool', a.map(String), { env });
(async () => {
  await new Promise(r => gh.listening ? r() : gh.on('listening', r)); env.DESKPAL_UPDATE_API = 'http://127.0.0.1:' + gh.address().port;
  const app = await _electron.launch({ executablePath: root + '/node_modules/electron/dist/electron', args: ['--no-sandbox', root], env });
  app.process().stderr.on('data', d => { if (/Error|pipe/.test(d) && !/dbus|gpu|vaapi|GLib/i.test(d)) console.log('stderr', String(d).slice(0, 300)); });
  let pet, hub; for (let i = 0; i < 60 && !(pet && hub); i++) { for (const w of app.windows()) { if (w.url().includes('pet.html')) pet = w; if (w.url().includes('hub.html')) hub = w; } await zz(100); }
  for (const w of [pet, hub]) w.on('pageerror', e => { console.log('PAGEERROR', e.message); process.exitCode = 1; });
  await pet.waitForFunction(() => window.engine);
  const anim = () => pet.evaluate(() => engine.anim), until = async (f, m, t = 6000) => { const end = Date.now() + t; let v; while (Date.now() < end) { v = await f().catch(() => 0); if (v) return ok(true, m); await zz(40); } ok(false, m + ' (got ' + await anim() + ')'); };
  const is = (a, t) => until(async () => (await anim()) === a, 'plays ' + a, t); const shot = n => spawnSync('import', ['-window', 'root', `${out}/${n}.png`], { env });
  const bubble = () => pet.evaluate(() => document.querySelector('#b.on')?.textContent || '');
  await pet.evaluate(() => { engine.setWander(false); engine.rand = () => .5; });
  // connect from the UI, keep the user's own settings
  fs.mkdirSync(tmp + '/claude'); fs.writeFileSync(tmp + '/claude/settings.json', '{"model":"opus"}');
  await hub.click('#codeB'); await hub.waitForFunction(() => /^Connected/.test(document.getElementById('codeS').textContent));
  const cs = JSON.parse(fs.readFileSync(tmp + '/claude/settings.json')); ok(cs.model === 'opus' && cs.hooks.Stop[0].hooks[0].args[0] === 'Stop', 'connect button writes the hooks'); await zz(300); await hub.screenshot({ path: out + '/hub-connect.png' });
  const hook = (e, o = {}) => { const h = cs.hooks[e][0].hooks[0]; const r = spawnSync(h.command, h.args, { env, input: JSON.stringify({ session_id: 's1', cwd: '/home/me/my-site', hook_event_name: e, ...o }) }); assert.equal(r.status, 0); assert.equal(String(r.stdout), ''); };
  if (!only || only === 'code') {
    console.log('Claude Code'); hook('SessionStart', { source: 'startup' }); hook('UserPromptSubmit'); await is('thinking'); await zz(300); shot('thinking');
    hook('PreToolUse', { tool_name: 'Edit', tool_use_id: 'a', tool_input: { file_path: '/x/app.js' } }); await is('working'); await zz(250); ok(await bubble() === 'Editing app.js', 'bubble says Editing app.js'); shot('working');
    hook('PermissionRequest', { tool_name: 'Edit' }); await is('attention'); await zz(250); ok((await bubble()).startsWith('Needs your OK'), 'bubble asks for approval'); shot('attention');
    hook('PostToolUse', { tool_name: 'Edit', tool_use_id: 'a', tool_response: 'x'.repeat(3e6) }); await is('grateful'); await is('working');
    hook('PostToolUseFailure', { tool_name: 'Bash' }); await is('oops'); await zz(300); shot('oops'); hook('SubagentStart'); await is('helper'); hook('PreCompact'); await is('compacting'); hook('Stop'); await is('celebrating'); await zz(350); shot('done'); await is('idle');
    hook('UserPromptSubmit'); hook('StopFailure', { error: 'rate_limit' }); await is('error'); await is('idle');
    await app.evaluate(() => T.onUsage({ five_hour: { used_percentage: 92 } })); await is('tired'); await app.evaluate(() => T.onUsage({ five_hour: { used_percentage: 12 } })); await is('idle');
  }
  if (!only || only === 'mouse') {
    console.log('Mouse'); await hub.click('#done').catch(() => {}); await zz(500);
    const at = () => pet.evaluate(() => ({ x: engine.x, y: engine.y, S: engine.S, mode: engine.mode })); let p = await at(); const cy = p.y - p.S * .45;
    x('mousemove', p.x - p.S * .52, cy); await zz(250); ok(await pet.evaluate(() => document.getElementById('c').style.cursor !== 'grab'), 'beside her: clicks pass through');
    x('mousemove', p.x, cy); await until(() => pet.evaluate(() => document.getElementById('c').style.cursor === 'grab'), 'on her: she takes the mouse');
    x('mousedown', 1); for (let i = 1; i < 14; i++) { x('mousemove', p.x - i * 34, cy - i * 28); await zz(16); } ok(/^drag/.test(await anim()), 'dragging: ' + await anim()); await zz(500); shot('drag'); ok(await anim() === 'drag', 'held still she hangs'); x('mouseup', 1);
    await is('fall', 1500); await until(async () => /^land/.test(await anim()), 'lands: ' + await anim()); await until(async () => (await at()).mode === 'ground' && await anim() === 'idle', 'stands again'); p = await at();
    hook('UserPromptSubmit'); hook('PermissionRequest', { tool_name: 'Bash' }); await is('attention'); await app.evaluate(() => { for (const s of T.agents.sessions.values()) s.hwnd = 77; });
    x('mousemove', p.x, p.y - p.S * .4); await zz(200); x('click', 1); await zz(250); const j = await app.evaluate(() => T.jumped()); ok(j && j.hwnd === 77 && j.hit, 'click jumps to the waiting session'); hook('Stop');
    await is('idle'); await pet.evaluate(() => { engine.side = 'right'; engine.startClimb('right', engine.display()); engine.y -= 250; }); await zz(400); shot('climb'); await pet.evaluate(() => { engine.y = engine.climbTo = engine.ceilY(engine.display()); }); await is('ceiling'); await zz(400); shot('ceiling'); hook('UserPromptSubmit'); await is('thinking'); ok((await at()).mode === 'ground', 'drops down for work');
    hook('Stop'); await is('idle'); hook('SessionEnd', { reason: 'other' }); await until(() => app.evaluate(() => !T.pet().isVisible()), 'fades out after the last session'); hook('SessionStart', { source: 'startup' }); await until(() => app.evaluate(() => T.pet().isVisible()), 'comes back for the next one');
  }
  if (!only || only === 'chat') {
    console.log('Claude chat (real extension, stand-in claude.ai)');
    const ctx = await chromium.launchPersistentContext(tmp + '/chrome', { headless: false, env, args: [`--disable-extensions-except=${root}/extension`, `--load-extension=${root}/extension`, '--no-sandbox', '--window-size=600,400', '--window-position=0,0'] });
    const page = ctx.pages()[0]; await page.route('https://claude.ai/**', async r => r.request().method() === 'POST' ? r.fallback() : r.fulfill({ contentType: 'text/html', body: `<body><div id=u></div><script>
      const enc=new TextEncoder(),orig=null;window.go=(parts,o={})=>{window.__parts=parts;window.__o=o;return fetch('/api/organizations/o/chat_conversations/c/completion',{method:'POST',body:'{}',signal:o.signal}).then(async r=>{const t=await r.text();window.got=t.length;return r.status}).catch(e=>e.name)}</script>` }));
    // A streaming body the page controls, installed before the extension wraps fetch.
    await page.addInitScript(() => { const enc = new TextEncoder(); window.fetch = async (u, i) => { const o = window.__o; if (o.status) return new Response('no', { status: o.status }); return new Response(new ReadableStream({ async start(c) { i.signal?.addEventListener('abort', () => c.error(new DOMException('x', 'AbortError'))); for (const [ms, d] of window.__parts) { await new Promise(r => setTimeout(r, ms)); try { c.enqueue(enc.encode('event: x\ndata: ' + JSON.stringify(d) + '\n\n')); } catch { return; } } try { c.close(); } catch {} } })); }; });
    await page.goto('https://claude.ai/new'); const blk = (type, x) => ({ type: 'content_block_start', content_block: { type, ...x } }), del = { type: 'content_block_delta', delta: { text: 'SECRET' } };
    await until(() => app.evaluate(() => T.waiters() > 0), 'extension connects'); const wrapped = await page.evaluate(() => !/ReadableStream/.test(window.fetch.toString())); console.log('  stream layer active in page:', wrapped);
    const seen = []; await app.exposeFunction?.('noop', () => {}); await app.evaluate(() => { globalThis.S = []; T.agents.on('state', s => S.push(s.state + ':' + s.label)); T.agents.on('pulse', p => S.push('*' + p)); });
    page.evaluate(p => go(p), [[300, blk('thinking')], [900, blk('tool_use', { name: 'web_search' })], [900, blk('tool_result', { is_error: true })], [900, blk('text')], [100, del], [900, { type: 'message_stop' }]]);
    await is('thinking'); if (wrapped) { await is('working'); await until(async () => await bubble() === 'Searching the web', 'bubble: Searching the web'); await is('oops'); } await is('celebrating', 8000);
    const log = await app.evaluate(() => S); console.log('  ', log.join(' ')); if (wrapped) ok(log.includes('working:Writing a reply'), 'writing a reply'); ok(!JSON.stringify(log).includes('SECRET'), 'no chat text reaches the app');
    if (wrapped) { page.evaluate(() => go([], { status: 429 })); await is('error'); await is('idle'); await page.evaluate(() => { window.ac = new AbortController(); go([[5000, {}]], { signal: ac.signal }); }); await is('thinking'); await page.evaluate(() => ac.abort()); await is('idle'); ok(!(await app.evaluate(() => S.slice(-1)[0])).includes('*'), 'pressing Stop is not celebrated'); }
    console.log('  on-screen buttons only (stream format changed)');
    await page.evaluate(() => { u.innerHTML = '<button aria-label="Stop response">x</button>'; }); await is('thinking'); await is('working', 7000);
    await page.evaluate(() => { u.innerHTML = '<button>Allow once</button><button>Deny</button>'; }); await is('attention');
    const p2 = await ctx.newPage(); await p2.goto('about:blank'); await app.evaluate(() => T.jump()); await until(() => page.evaluate(() => document.visibilityState === 'visible'), 'click on the pet brings the chat tab forward');
    await page.evaluate(() => { u.innerHTML = '<button aria-label="Stop response">x</button>'; }); await is('grateful'); await page.evaluate(() => { u.innerHTML = ''; }); await is('celebrating');
    console.log('  project thread at work in the cloud (status line)');
    await page.evaluate(() => { u.innerHTML = '<div><b>Working</b> on it</div><span>Работает</span>'; }); await zz(3000); ok(await bubble() !== 'Working in the cloud', 'a bare Working in a message is ignored');
    await page.evaluate(() => { u.innerHTML = '<p>Claude is working</p><div><span>Claude is working…</span></div>'; }); await until(async () => await bubble() === 'Working in the cloud', 'bubble: Working in the cloud'); await is('working');
    await page.evaluate(() => { u.innerHTML = '<span>Done</span>'; }); await is('celebrating', 9000);
    await page.evaluate(() => { u.innerHTML = '<span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Claude is working</span><span hidden>Claude is working</span>'; }); await zz(3000); ok(await bubble() !== 'Working in the cloud', 'hidden and screen-reader-only Working is ignored');
    await page.evaluate(() => { u.innerHTML = '<span>Claude работает</span>'; }); await until(async () => await bubble() === 'Working in the cloud', 'Russian status line: Claude работает'); await page.evaluate(() => { u.innerHTML = ''; }); await is('celebrating', 9000);
    const evil = await page.request.post(`http://127.0.0.1:${port}/chat`, { data: {}, headers: { origin: 'https://evil.example' } }); ok(evil.status() === 403, 'other websites are refused');
    await page.close(); await until(() => app.evaluate(() => ![...T.agents.sessions.keys()].some(k => k.startsWith('chat:'))), 'closing the tab ends the session'); await ctx.close();
  }
  if (!only || only === 'settings') {
    console.log('Settings'); await app.evaluate(() => T.openHub('settings')); await zz(200); hub = app.windows().find(w => w.url().includes('hub.html')); await hub.click('[data-p=settings]'); await hub.fill('#size', '1.4'); await until(() => pet.evaluate(() => engine.size === 1.4), 'size changes live'); await hub.uncheck('[data-k=bubbles]'); await zz(200); ok(JSON.parse(fs.readFileSync(tmp + '/data/settings.json')).bubbles === false, 'settings are saved');
    Fx.writePack(tmp + '/opus56', 'opus56', 'Opus 5.6'); execFileSync('zip', ['-qr0', tmp + '/c.zip', 'opus56'], { cwd: tmp }); fs.writeFileSync(tmp + '/bad.zip', 'nope');
    const pick = f => app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: !f, filePaths: f ? [f] : [] }); }, f), msg = () => hub.textContent('#packS'), petId = () => pet.evaluate(() => api.init().then(r => r.pack.id));
    await pick(tmp + '/bad.zip'); await hub.click('#addB'); await until(async () => /not a .zip/.test(await msg()), 'a wrong file is explained'); await pick(null); await hub.click('#addB');
    await pick(tmp + '/c.zip'); await hub.click('#addB'); await until(async () => (await msg()) === 'Opus 5.6 was added.', 'Add character: zip'); await until(async () => (await petId()) === 'opus56' && await pet.evaluate(() => !!window.engine), 'she switches to it'); await hub.screenshot({ path: out + '/hub-character.png' });
    await hub.click('#rmB'); await until(async () => (await petId()) === 'tester', 'removing it brings back the other one');
    if (process.env.RAR) { await pick(process.env.RAR); await hub.click('#addB'); await until(async () => /^Opus 5.5 was added/.test(await msg()), 'Add character: the original .rar'); }
    const mk = tmp + '/Pip'; fs.mkdirSync(mk + '/walk_left', { recursive: true }); fs.writeFileSync(mk + '/idle_stand.png', Fx.png('idle_stand')); for (const i of [1, 2, 3, 4]) fs.writeFileSync(`${mk}/walk_left/${i}.png`, Fx.png('walk_l_' + (i % 3 + 1)));
    await pick(mk); await hub.click('#folderB');  await until(async () => /^Pip was added\. 2 of 29 animations use your pictures/.test(await msg()), 'Make from pictures: a folder of PNGs'); await until(async () => (await petId()) === 'pip' && await pet.evaluate(() => !!window.engine), 'she becomes the new character'); await hub.screenshot({ path: out + '/hub-made.png' });
    await app.evaluate(({ dialog, shell }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); shell.showItemInFolder = () => {}; }, tmp + '/pip.zip'); await hub.click('#expB'); await until(async () => /^Pip was saved as/.test(await msg()), 'Export saves a .zip'); ok(fs.statSync(tmp + '/pip.zip').size > 1000, 'the .zip has the pictures'); await hub.click('#rmB'); await until(async () => (await petId()) === 'tester', 'the made one can be removed');
    // Make your own pet: a photo on a plain background, and an animated GIF
    execFileSync('convert', ['-size', '640x480', 'xc:#f4f1ea', '-fill', '#c8742c', '-draw', 'ellipse 320 260 110 150 0 360', '-fill', '#222', '-draw', 'circle 290 200 290 212', '-draw', 'circle 350 200 350 212', '-quality', '88', tmp + '/cat.jpg']);
    execFileSync('convert', ['-delay', '20', '-size', '200x200', 'xc:white', '-fill', '#4a8', '-draw', 'rectangle 60 40 140 190', '(', '-size', '200x200', 'xc:white', '-fill', '#4a8', '-draw', 'rectangle 60 20 140 190', ')', '-loop', '0', tmp + '/think.gif']);
    await hub.click('#makeB'); let mw; for (let i = 0; i < 50 && !mw; i++) { mw = app.windows().find(w => w.url().includes('maker.html')); await zz(100); } ok(!!mw, 'Make your own pet opens'); mw.on('pageerror', e => { console.log('PAGEERROR', e.message); process.exitCode = 1; });
    ok(await mw.isDisabled('#ok'), 'Add Pet waits for a picture'); await mw.screenshot({ path: out + '/maker-empty.png' }); await mw.setInputFiles('#file', tmp + '/cat.jpg'); await until(() => mw.isEnabled('#ok'), 'a JPG becomes the pet');
    const corner = () => mw.evaluate(() => { const d = S.main[0].out.getContext('2d').getImageData(0, 0, 512, 512).data; return { corner: d[(480 * 512 + 60) * 4 + 3], middle: d[(300 * 512 + 256) * 4 + 3], floor: (() => { for (let y = 511; y >= 0; y--) if (d[(y * 512 + 256) * 4 + 3] > 24) return y; })() }; });
    let c = await corner(); ok(c.corner === 0 && c.middle === 255 && Math.abs(c.floor - 494) <= 2, 'the plain background is cut out and it stands on the floor ' + JSON.stringify(c));
    await mw.uncheck('#clear'); ok((await corner()).corner === 255, 'Transparent background off keeps it'); await mw.check('#clear');
    await mw.evaluate(() => { pickTarget = 'thinking'; }); await mw.setInputFiles('#more', tmp + '/think.gif'); await until(async () => (await mw.textContent('.sec[data-s=thinking] h4 small')) === '2/12', 'an animated GIF adds all its frames');
    await mw.click('[data-f=left]'); await mw.fill('#name', 'Biscuit'); await mw.evaluate(() => document.querySelector('main').scrollTo(0, 0)); await zz(1500); await mw.screenshot({ path: out + '/maker.png' }); await mw.hover('.sec[data-s=thinking]'); await zz(400); await mw.screenshot({ path: out + '/maker-thinking.png' }); await mw.mouse.move(5, 5);
    await mw.click('#ok'); await until(async () => /^Biscuit was added/.test(await msg()), 'Add Pet adds it'); await until(async () => (await petId()) === 'biscuit' && await pet.evaluate(() => !!window.engine), 'she becomes the new pet'); await until(async () => (await hub.inputValue('#pack')) === 'biscuit', 'Settings shows the new pet');
    const bj = JSON.parse(fs.readFileSync(tmp + '/data/packs/biscuit/pack.json')); ok(bj.animations.thinking.frames.length === 2 && bj.animations.walk_left.frames.length === 4 && bj.animations.thinking.frames[0][1] === 200, 'thinking frames, a waddle and the GIF timing are kept');
    await pet.evaluate(() => engine.setWander(true)); await zz(300); shot('made-pet'); await hub.click('#rmB'); await until(async () => (await petId()) === 'tester', 'the made pet can be removed');
    hook('SessionStart', { source: 'startup', model: 'claude-opus-5-6' }); await until(async () => { await hub.evaluate(() => act('refresh')); return /Opus 5\.6/.test(await hub.textContent('#codeS')); }, 'shows the Claude model in use'); hook('SessionEnd', { reason: 'other' });
    await hub.click('#useB'); await zz(200); ok(JSON.parse(fs.readFileSync(tmp + '/claude/settings.json')).statusLine.command.endsWith('deskpal-hook statusline'), 'usage line connects'); await hub.screenshot({ path: out + '/hub-settings.png' });
    await hub.click('[data-p=connect]'); await hub.click('#codeB'); await zz(300); assert.deepEqual(JSON.parse(fs.readFileSync(tmp + '/claude/settings.json')), { model: 'opus' }); ok(true, 'disconnect restores the original settings');
    await hub.click('[data-p=settings]'); await hub.click('#updB'); await until(async () => /DeskPal 9\.0\.0 is downloaded/.test(await hub.textContent('#updS')), 'Check now finds and downloads a new version'); ok(await hub.textContent('#updB') === 'Restart and update', 'offers to restart and update');
    ok((await app.evaluate(() => T.menu().items[0].label)) === 'Restart to update to 9.0.0', 'her menu offers the update too'); await hub.evaluate(() => document.getElementById('updC').scrollIntoView()); await hub.screenshot({ path: out + '/hub-update.png' });
    await hub.click('#rmB'); await until(() => pet.evaluate(() => api.init().then(r => r.pack === null)), 'removing the last character leaves none'); await until(() => app.evaluate(() => !T.pet().isVisible()), 'and she is hidden');
    await until(() => hub.isVisible('#noPack'), 'Settings asks for a character'); await hub.evaluate(() => scrollTo(0, 0)); await hub.screenshot({ path: out + '/hub-no-character.png' });
    const cpu = async () => (await app.evaluate(({ app }) => app.getAppMetrics().reduce((a, m) => a + m.cpu.percentCPUUsage, 0))); await cpu(); await zz(4000); console.log('  idle cpu % (software rendering here):', (await cpu()).toFixed(1));
  }
  console.log(pass + ' checks passed'); gh.close(); await app.evaluate(({ app }) => app.quit()).catch(() => {}); process.exit();
})().catch(e => { console.error('FAIL', e.message.slice(0, 800)); process.exit(1); });
