const { app, BrowserWindow, Tray, Menu, screen, ipcMain, shell, nativeImage, dialog } = require('electron');
const fs = require('fs'), path = require('path'), net = require('net'), http = require('http'), os = require('os');
const { spawn, execFile, execFileSync } = require('child_process');
const { Agents } = require('./agents'); const CS = require('./claude-settings'); const Packs = require('./packs'); const { Updater, PORTABLE_PS1 } = require('./updater');

const WIN = process.platform === 'win32', PORT = +process.env.DESKPAL_PORT || 47655;
if (process.env.DESKPAL_DATA) app.setPath('userData', process.env.DESKPAL_DATA);
const DATA = app.getPath('userData'), RES = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..');
const exe = n => n + (WIN ? '.exe' : '');
const DESKTOP_LABELS = {
  // English first, then Russian. Each list can be extended in desktop-labels.json.
  stop: ['Stop response', 'Stop generating', 'Stop Claude', 'Stop', 'Interrupt', 'Interrupt Claude',
    'Остановить', 'Остановить ответ', 'Остановить генерацию', 'Остановить Claude', 'Прервать'],
  ask: ['Allow once', 'Always allow', 'Allow for this chat',
    'Разрешить один раз', 'Разрешить однократно', 'Всегда разрешать', 'Разрешить всегда', 'Разрешить для этого чата'],
  // The status line under a project thread while Claude works on it (seen in the Russian app:
  // "Claude работает", then "Ответ Claude завершен"). Never a bare word: those also match words in messages.
  working: ['Claude is working', 'Claude is working…', 'Claude is working...', 'Claude работает', 'Claude работает…', 'Claude работает...'],
};
const STALE_WORKING = ['Working', 'Working…', 'Working...', 'Thread is working', 'Работает', 'Работает…', 'Работает...', 'В работе', 'Выполняется', 'Выполняется…', 'Думает', 'Думает…'];
const BIN = app.isPackaged ? path.join(RES, 'bin') : path.join(RES, 'build/bin');
const HOOK = path.join(DATA, 'bin', exe('deskpal-hook'));

// The uninstaller calls this so Claude Code is not left with a hook that no longer exists.
if (process.argv.includes('--disconnect')) { try { CS.disconnect(); } catch {} app.exit(0); }
else if (!app.requestSingleInstanceLock()) app.exit(0);
else start();

function start() {
  const DEFAULTS = { size: 1, wander: true, bubbles: true, follow: false, fade: true, desktop: true, energy: true, pack: '', welcomed: false, x: null, autoUpdate: true };
  const cfgFile = path.join(DATA, 'settings.json');
  let cfg = { ...DEFAULTS }; try { cfg = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(cfgFile, 'utf8')) }; } catch {}
  const save = () => { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(cfgFile + '.tmp', JSON.stringify(cfg, null, 2)); fs.renameSync(cfgFile + '.tmp', cfgFile); };
  const agents = new Agents(); let pet, hub, tray, hiddenByUser = false, faded = false, extSeen = 0, desk = { present: false }, usage = null, quitting = false;
  app.setAppUserModelId('app.deskpal');

  // ---- characters ----
  const PACKS = path.join(DATA, 'packs'), packs = () => Packs.list(PACKS), hasPack = () => packs().length > 0; // DeskPal ships with no character
  async function addCharacter(parent, folder) { // a pack as .zip/.rar, or a folder: Lev-style with pack.json, or just pictures
    const opt = folder ? { title: 'Make a character from a folder of pictures', buttonLabel: 'Use this folder', properties: ['openDirectory'] }
      : { title: 'Add a character', buttonLabel: 'Add', properties: ['openFile'], filters: [{ name: 'Character pack', extensions: ['zip', 'rar'] }] };
    const r = await (parent ? dialog.showOpenDialog(parent, opt) : dialog.showOpenDialog(opt)); if (r.canceled || !r.filePaths[0]) return null;
    const p = await Packs.add(PACKS, r.filePaths[0]); set('pack', p.id); hiddenByUser = false; show(); return p;
  }
  async function exportCharacter(parent) {
    const p = packs().find(q => q.id === cfg.pack) || packs()[0]; if (!p) throw Error('There is no character to export yet.');
    const r = await dialog.showSaveDialog(parent, { title: 'Export character', defaultPath: path.join(app.getPath('desktop'), p.name.replace(/[\\/:*?"<>|]/g, '') + '.zip'), filters: [{ name: 'Character pack', extensions: ['zip'] }] });
    if (r.canceled || !r.filePath) return null; Packs.exportZip(PACKS, p.id, r.filePath); shell.showItemInFolder(r.filePath); return { name: p.name, file: r.filePath };
  }
  // ---- "Make your own pet": any picture becomes a pet ----
  let maker = null, makerDone = [], madePet = null;
  function openMaker(parent) { // resolves with the new pet, or null when the window is closed without one
    return new Promise(res => {
      makerDone.push(res); if (maker && !maker.isDestroyed()) { maker.show(); maker.focus(); return; }
      maker = new BrowserWindow({ width: 1000, height: 720, minWidth: 760, minHeight: 520, show: false, title: 'Make Your Own Pet', backgroundColor: '#1e1e1e', autoHideMenuBar: true, icon: path.join(__dirname, 'icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true } });
      maker.setMenu(null); maker.webContents.on('will-navigate', e => e.preventDefault()); maker.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      maker.once('ready-to-show', () => maker.show()); maker.loadFile(path.join(__dirname, 'maker.html'));
      maker.on('closed', () => { const p = madePet; maker = madePet = null; makerDone.splice(0).forEach(r => r(p)); });
    });
  }
  const fromMaker = e => maker && !maker.isDestroyed() && e.sender === maker.webContents;
  ipcMain.handle('maker', async (e, act, v) => {
    if (!fromMaker(e)) return;
    if (act === 'cancel') { maker.close(); return {}; }
    if (act !== 'make') return;
    try { const p = await Packs.makeFrom(PACKS, v); madePet = p; set('pack', p.id); hiddenByUser = false; show(); setTimeout(() => { if (maker && !maker.isDestroyed()) maker.close(); }, 50); return { added: p }; }
    catch (err) { return { error: err.message }; }
  });
  const madeNote = p => p && p.made ? `${p.name} was made from your pictures. ${p.made.yours.length} of ${p.made.yours.length + p.made.standIn.length} animations use them${p.made.standIn.length ? '; the others show your standing picture for now' : ''}.` : '';

  // ---- pet window ----
  const areas = () => screen.getAllDisplays().map(d => d.workArea);
  const send = (ch, v) => { if (pet && !pet.isDestroyed()) pet.webContents.send(ch, v); };
  function createPet() {
    pet = new BrowserWindow({ width: 260, height: 290, x: -4000, y: -4000, show: false, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, alwaysOnTop: true, focusable: false, hasShadow: false, title: 'DeskPal', icon: path.join(__dirname, 'icon.png'), type: process.platform === 'linux' ? 'notification' : undefined,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false, sandbox: true } });
    pet.setAlwaysOnTop(true, 'screen-saver'); pet.setIgnoreMouseEvents(true); pet.setVisibleOnAllWorkspaces(true);
    pet.webContents.on('will-navigate', e => e.preventDefault()); pet.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    pet.webContents.on('render-process-gone', () => { if (!quitting) { pet.destroy(); createPet(); } });
    pet.loadFile(path.join(__dirname, 'pet.html'));
  }
  const show = () => { if (!pet || pet.isDestroyed() || !hasPack()) return; faded = false; send('fade', false); if (!hiddenByUser && !pet.isVisible()) pet.showInactive(); };
  const setHidden = h => { hiddenByUser = h; if (h) pet.hide(); else show(); buildTray(); };
  let dragging = false, over = false;
  setInterval(() => { // tells the pet where the mouse is, so clicks beside her pass through to other windows
    if (!pet || pet.isDestroyed() || !pet.isVisible() || dragging) return;
    const c = screen.getCursorScreenPoint(), b = pet.getBounds(), inside = c.x >= b.x && c.y >= b.y && c.x < b.x + b.width && c.y < b.y + b.height;
    if (inside || over) send('cursor', { x: c.x - b.x, y: c.y - b.y, inside }); over = inside;
  }, 40);
  let dragTimer;
  const fromPet = e => pet && e.sender === pet.webContents, fromHub = e => hub && !hub.isDestroyed() && e.sender === hub.webContents;
  ipcMain.handle('pet:init', e => fromPet(e) && { ...(Packs.load(PACKS, cfg.pack) || { pack: null, img: {} }), cfg, displays: areas(), tired: isTired() });
  ipcMain.on('pet:ready', e => { if (!fromPet(e)) return; show(); const t = agents.top(); send('agent', t ? { state: t.state, label: t.label, project: t.project } : { state: 'idle' }); });
  ipcMain.on('pet:move', (e, r) => { if (fromPet(e) && [r.x, r.y, r.w, r.h].every(Number.isFinite)) { pet.setBounds({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.w), height: Math.round(r.h) }); } });
  ipcMain.on('pet:hit', (e, on) => { if (fromPet(e)) pet.setIgnoreMouseEvents(!on); });
  ipcMain.on('pet:drag', (e, on) => { if (!fromPet(e)) return; dragging = on; clearInterval(dragTimer); if (on) { const f = () => send('dragpos', screen.getCursorScreenPoint()); f(); dragTimer = setInterval(f, 10); } });
  ipcMain.on('pet:click', e => { if (fromPet(e)) jump(); });
  ipcMain.on('pet:menu', e => { if (fromPet(e)) menu().popup({ window: pet }); });
  ipcMain.on('pet:faded', e => { if (fromPet(e) && faded) pet.hide(); });
  ipcMain.on('pet:place', (e, x) => { if (fromPet(e) && Number.isFinite(x)) { cfg.x = Math.round(x); save(); } });

  // ---- jump back to whoever needs you ----
  let waiters = [], jumped = null;
  const watchExe = path.join(BIN, 'deskpal-watch.exe');
  function jump() {
    const s = agents.top(); let hit = false;
    if (s) {
      if (s.source === 'chat' && s.tab) { hit = true; const go = () => { waiters.splice(0).forEach(r => r({ focus: s.tab })); }; if (WIN) spawn(watchExe, ['focus', 'any'], { windowsHide: true }).on('close', go).on('error', go); else go(); }
      else if (s.hwnd) { hit = true; if (WIN) spawn(watchExe, ['focus', String(s.hwnd)], { windowsHide: true }).on('error', () => {}); }
    }
    jumped = { source: s && s.source, hwnd: s && s.hwnd, hit };
    if (!s || s.state === 'idle') send('pat');
  }

  // ---- events in: Claude Code hooks (local pipe) ----
  const user = os.userInfo().username; let h = 2166136261; for (const b of Buffer.from(user)) { h ^= b; h = Math.imul(h, 16777619) >>> 0; }
  const PIPE = WIN ? `\\\\.\\pipe\\deskpal-${h.toString(16).padStart(8, '0')}` : process.env.DESKPAL_SOCK || `/tmp/deskpal-${process.getuid()}.sock`;
  const pipe = net.createServer(c => {
    const parts = []; let n = 0; c.setTimeout(8000, () => c.destroy()); c.on('error', () => {});
    c.on('data', d => { n += d.length; if (n > 64e6) c.destroy(); else parts.push(d); });
    c.on('end', () => {
      try {
        const buf = Buffer.concat(parts), i = buf.indexOf(10), head = JSON.parse(buf.subarray(0, i).toString()), body = JSON.parse(buf.subarray(i + 1).toString());
        if (head.ev === 'statusline') return onUsage(body.rate_limits);
        agents.hook({ ...body, hwnd: head.hwnd || undefined, hook_event_name: body.hook_event_name || head.ev });
      } catch {}
    });
  });
  if (!WIN) try { fs.unlinkSync(PIPE); } catch {}
  pipe.on('error', e => console.error('pipe', e.message)); pipe.listen(PIPE);

  // ---- events in: claude.ai extension (loopback only, our extension only) ----
  const EXT = 'chrome-extension://' + require('./extension-id.json');
  let portError = null;
  const server = http.createServer((q, r) => {
    const end = (c, o) => { r.writeHead(c, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
    if (q.method !== 'POST' || q.headers.origin !== EXT || q.headers.host !== `127.0.0.1:${PORT}`) return end(403, {});
    let b = ''; q.on('data', d => { b += d; if (b.length > 4096) q.destroy(); });
    q.on('end', () => {
      const first = Date.now() - extSeen > 45000; extSeen = Date.now(); if (first) hubState();
      if (q.url === '/wait') { let t; const f = o => { clearTimeout(t); waiters = waiters.filter(x => x !== f); if (!r.writableEnded) end(200, o); }; t = setTimeout(() => f({}), 20000); waiters.push(f); r.on('close', () => { clearTimeout(t); waiters = waiters.filter(x => x !== f); }); return; }
      if (q.url !== '/chat') return end(404, {});
      try { const m = JSON.parse(b); agents.chat(m); const s = agents.sessions.get('chat:' + m.session); if (s && Number.isInteger(m.tab)) s.tab = m.tab; end(200, {}); } catch { end(400, {}); }
    });
  });
  server.on('error', e => { portError = e.code; hubState(); }); server.listen(PORT, '127.0.0.1');

  // ---- events in: Claude desktop app (Windows accessibility API) ----
  let watcher;
  function watchDesktop() {
    if (!WIN || !cfg.desktop || watcher || quitting) return;
    const labels = desktopLabels();
    const w = watcher = spawn(watchExe, ['watch', labels.stop.join(';'), labels.ask.join(';'), labels.working.join(';')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); let buf = '';
    w.stdout.on('data', d => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) try { const m = JSON.parse(buf.slice(0, i)); if (m.error) { desk = { present: false, error: m.error }; hubState(); continue; } const ch = m.present !== desk.present || m.blocked !== desk.blocked; desk = m; if (!m.blocked) agents.desktop(m); if (ch) hubState(); } catch {} });
    w.on('error', () => {}); w.stdin.on('error', () => {});
    w.on('close', () => { if (watcher === w) watcher = null; agents.desktop(null); if (!quitting) setTimeout(watchDesktop, 15000); });
  }
  // stop: Stop buttons of a reply in progress. ask: approval buttons. working: badges of a project
  // thread at work in the cloud (any element with exactly that name). The file adds to these lists.
  function desktopLabels() {
    const def = DESKTOP_LABELS, lf = path.join(DATA, 'desktop-labels.json'); let mine = {};
    try { mine = JSON.parse(fs.readFileSync(lf, 'utf8')); } catch {}
    // 1.4.0 and 1.4.1 wrote guessed bare words (Working, Работает…) into the file; they matched words in messages.
    const stale = Array.isArray(mine.working) && mine.working.some(x => STALE_WORKING.includes(x)); if (stale) mine.working = mine.working.filter(x => !STALE_WORKING.includes(x));
    const out = {}; for (const k in def) out[k] = [...new Set([...def[k], ...(Array.isArray(mine[k]) ? mine[k].filter(x => typeof x === 'string' && x && !x.includes(';')) : [])])];
    try { if (stale || !fs.existsSync(lf) || !Array.isArray(mine.working)) { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(lf, JSON.stringify(out, null, 2)); } } catch {}
    return out;
  }
  function stopWatch() { const w = watcher; watcher = null; if (w) w.stdin.end(); desk = { present: false }; agents.desktop(null); }

  // ---- energy ----
  function onUsage(r) { if (!r) return; usage = { h5: r.five_hour, d7: r.seven_day }; send('tired', isTired()); }
  function isTired() { const now = Date.now() / 1000, low = (w, k) => !!w && w.used_percentage >= k && (!w.resets_at || w.resets_at > now); return !!(cfg.energy && usage && (low(usage.h5, 85) || low(usage.d7, 90))); }

  // ---- state out ----
  agents.on('state', s => { if (s.state !== 'idle') show(); send('agent', s); });
  agents.on('pulse', (name, s) => { show(); send('pulse', { name, project: s && s.project }); });
  agents.on('sessionStarted', () => show());
  agents.on('lastSessionEnded', () => { if (cfg.fade && Date.now() - extSeen > 60000 && !desk.present) { faded = true; send('fade', true); } });
  setInterval(() => agents.sweep(), 1000); setInterval(() => send('tired', isTired()), 60000);
  let awayT = 0; setInterval(() => { if (!cfg.follow || dragging) return; const c = screen.getCursorScreenPoint(), a = screen.getDisplayNearestPoint(c).workArea, b = pet.getBounds(), p = screen.getDisplayMatching(b).workArea; if (a.x === p.x && a.y === p.y) awayT = 0; else if (++awayT >= 6) { awayT = 0; send('teleport', a); } }, 1000);

  // ---- Claude Code connection ----
  function installHook() { fs.mkdirSync(path.dirname(HOOK), { recursive: true }); const src = path.join(BIN, exe('deskpal-hook')); try { fs.copyFileSync(src, HOOK); } catch (e) { if (!fs.existsSync(HOOK)) throw e; } if (!WIN) fs.chmodSync(HOOK, 0o755); }
  const spaceless = p => { if (WIN && /\s/.test(p)) try { return execFileSync(watchExe, ['short', p], { windowsHide: true }).toString(); } catch {} return p; };
  function setUsage(on) { if (on) { installHook(); CS.connectUsage(spaceless(HOOK).replace(/deskpa~\d+\.exe$/i, 'deskpal-hook.exe')); } else CS.disconnectUsage(); }
  function extensionDir() { // unpacked copy outside the app folder, so updates do not break the browser's reference
    const to = path.join(DATA, 'browser-extension'); fs.cpSync(path.join(RES, 'extension'), to, { recursive: true }); return to;
  }

  // ---- updates from the repository's GitHub releases ----
  const { Notification } = require('electron');
  const UPDATABLE = (WIN && app.isPackaged) || !!process.env.DESKPAL_UPDATE_API;
  const KIND = fs.existsSync(path.join(path.dirname(process.execPath), 'Uninstall DeskPal.exe')) ? 'installed' : 'portable';
  const updater = new Updater({ current: app.getVersion(), dir: path.join(DATA, 'updates'), kind: KIND, ...(process.env.DESKPAL_UPDATE_API ? { api: process.env.DESKPAL_UPDATE_API } : {}) });
  let told = null;
  updater.on('change', s => { hubState(); buildTray(); if (s.status === 'ready' && told !== s.version && Notification.isSupported()) { told = s.version; const n = new Notification({ title: `DeskPal ${s.version} is ready`, body: 'Restart to update: right-click her, or open Settings.', icon: path.join(__dirname, 'icon.png') }); n.on('click', () => openHub('settings')); n.show(); } });
  const autoCheck = () => { if (UPDATABLE && cfg.autoUpdate && !quitting) updater.check(); };
  setTimeout(autoCheck, 20000); setInterval(autoCheck, 4 * 3600e3);
  function installUpdate() {
    const s = updater.state; if (!UPDATABLE || s.status !== 'ready' || !fs.existsSync(s.file)) return;
    if (KIND === 'installed') spawn(s.file, ['/S', '/RELAUNCH'], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref(); // the installer closes DeskPal, updates it in place and starts it again
    else { const ps = path.join(path.dirname(s.file), 'apply.ps1'); fs.writeFileSync(ps, PORTABLE_PS1);
      spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', ps, '-Wait', String(process.pid), '-Zip', s.file, '-Dest', path.dirname(process.execPath), '-Work', path.join(os.tmpdir(), 'deskpal-update')], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); }
    app.quit();
  }
  const updState = () => { const { file, ...s } = updater.state; return { ...s, enabled: UPDATABLE, kind: KIND }; };

  // ---- welcome / settings window ----
  const state = () => ({ cfg, platform: process.platform, version: app.getVersion(), code: CS.status(), codeSeen: agents.lastCode, ext: Date.now() - extSeen < 45000, portError, desk, usage, packs: packs().map(({ id, name, added }) => ({ id, name, added })), model: agents.lastModel, update: updState(), login: app.getLoginItemSettings().openAtLogin });
  function hubState() { if (hub && !hub.isDestroyed()) hub.webContents.send('state', state()); }
  function openHub(page) {
    if (hub && !hub.isDestroyed()) { hub.show(); hub.focus(); hub.webContents.send('page', page); return; }
    hub = new BrowserWindow({ width: 760, height: 660, minWidth: 560, minHeight: 480, show: false, title: 'DeskPal', backgroundColor: '#1e1e1e', autoHideMenuBar: true, icon: path.join(__dirname, 'icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true } });
    hub.setMenu(null); hub.webContents.on('will-navigate', e => e.preventDefault()); hub.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    hub.once('ready-to-show', () => hub.show()); hub.loadFile(path.join(__dirname, 'hub.html'), { hash: page });
  }
  ipcMain.handle('hub', async (e, act, v) => {
    if (!fromHub(e)) return;
    try {
      switch (act) {
        case 'connect': installHook(); CS.connect(HOOK); break;
        case 'disconnect': CS.disconnect(); break;
        case 'usage': setUsage(!!v); break;
        case 'desktopNames': { // what the Claude window shows, to add a missing label to desktop-labels.json
          if (!WIN) return {};
          const out = await new Promise(r => execFile(watchExe, ['names'], { windowsHide: true, timeout: 20000, maxBuffer: 4e6 }, (e, so) => r(String(so || ''))));
          const f = path.join(DATA, 'claude-window-names.txt'); desktopLabels();
          fs.writeFileSync(f, 'Names of buttons and badges in the Claude window right now. To teach DeskPal one, add it to\r\n' + path.join(DATA, 'desktop-labels.json') + '\r\n(under "working" for a project thread at work), then turn the desktop setting off and on.\r\n\r\n' + out.replace(/\r?\n/g, '\r\n'));
          shell.openPath(f); return { file: f };
        }
        case 'extension': { const d = extensionDir(); require('electron').clipboard.writeText(d); shell.openPath(d); return { dir: d }; }
        case 'maker': return { state: state(), added: await openMaker(hub) };
        case 'addPack': { const p = await addCharacter(hub, v === 'folder'); return { state: state(), added: p }; }
        case 'exportPack': return { state: state(), exported: await exportCharacter(hub) };
        case 'removePack': Packs.remove(PACKS, String(v)); set('pack', cfg.pack === v && !packs().some(p => p.id === v) ? (packs()[0] || { id: '' }).id : cfg.pack); break;
        case 'packs': fs.mkdirSync(PACKS, { recursive: true }); shell.openPath(PACKS); break;
        case 'set': if (v && v.key in DEFAULTS && typeof v.value === typeof DEFAULTS[v.key]) set(v.key, v.value); break;
        case 'login': app.setLoginItemSettings({ openAtLogin: !!v }); break;
        case 'demo': if (/^[a-z_]+$/.test(v)) demo(v); break;
        case 'updateCheck': if (UPDATABLE) await updater.check(); break;
        case 'updateInstall': installUpdate(); break;
        case 'done': cfg.welcomed = true; save(); hub.close(); return;
      }
    } catch (err) { return { error: err.message, state: state() }; }
    return { state: state() };
  });
  function demo(v) { show(); if (['thinking', 'working', 'attention'].includes(v)) { const L = { thinking: 'Thinking', working: 'Editing app.js', attention: 'Needs your OK' }; send('agent', { state: v, label: L[v] }); setTimeout(() => { agents.out = ''; agents.publish(); }, 4500); } else send('pulse', { name: v }); }
  function set(k, v) {
    if (k === 'size') v = Math.min(2.5, Math.max(0.5, v));
    cfg[k] = v; save(); send('cfg', cfg);
    if (k === 'pack') { if (!hasPack()) pet.hide(); pet.webContents.reload(); } if (k === 'desktop') v ? watchDesktop() : stopWatch(); if (k === 'energy') send('tired', isTired()); if (k === 'autoUpdate' && v) autoCheck();
    buildTray(); hubState();
  }

  function menu() {
    const chk = (label, k) => ({ label, type: 'checkbox', checked: cfg[k], click: () => set(k, !cfg[k]) });
    const u = updater.state;
    return Menu.buildFromTemplate([
      ...(u.status === 'ready' ? [{ label: `Restart to update to ${u.version}`, click: installUpdate }, { type: 'separator' }] : []),
      hasPack() ? { label: hiddenByUser ? 'Show her' : 'Hide her', click: () => setHidden(!hiddenByUser) } : { label: 'Add a character…', click: () => openHub('settings') },
      { label: 'Play surprise', click: () => { hiddenByUser = false; show(); send('pulse', { name: 'rare_surprise' }); } },
      { type: 'separator' }, chk('Walk around', 'wander'), chk('Speech bubbles', 'bubbles'),
      { label: 'Size', submenu: [['Small', .75], ['Normal', 1], ['Large', 1.4], ['Huge', 1.9]].map(([label, v]) => ({ label, type: 'radio', checked: cfg.size === v, click: () => set('size', v) })) },
      { label: 'Characters', submenu: [...packs().map(p => ({ label: p.name, type: 'radio', checked: p.id === cfg.pack, click: () => set('pack', p.id) })), { type: 'separator' }, { label: 'Add character from file…', click: () => addCharacter().catch(e => dialog.showErrorBox('Could not add that character', e.message)) }, { label: 'Make your own pet…', click: () => openMaker() }, { label: 'Make character from a folder of pictures…', click: () => addCharacter(null, true).then(p => { const n = madeNote(p); if (n) dialog.showMessageBox({ type: 'info', title: 'DeskPal', message: n }); }).catch(e => dialog.showErrorBox('Could not make that character', e.message)) }, { label: 'Open characters folder', click: () => { fs.mkdirSync(PACKS, { recursive: true }); shell.openPath(PACKS); } }] },
      { type: 'separator' }, { label: 'Connect Claude…', click: () => openHub('connect') }, { label: 'Settings…', click: () => openHub('settings') },
      { type: 'separator' }, { label: 'Quit DeskPal', click: () => app.quit() }]);
  }
  function buildTray() { if (tray) tray.setContextMenu(menu()); }

  app.on('second-instance', () => { hiddenByUser = false; show(); openHub('connect'); });
  app.on('window-all-closed', () => {}); app.on('before-quit', () => { quitting = true; if (watcher) watcher.stdin.end(); if (!WIN) try { fs.unlinkSync(PIPE); } catch {} });
  app.whenReady().then(() => {
    createPet();
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: WIN ? 32 : 22 })); tray.setToolTip('DeskPal'); buildTray(); tray.on('click', () => !hasPack() ? openHub('settings') : hiddenByUser || faded ? setHidden(false) : openHub('connect'));
    for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, () => send('displays', areas()));
    if (CS.status().connected) try { installHook(); } catch {}
    try { if (fs.existsSync(path.join(DATA, 'browser-extension'))) extensionDir(); } catch {}
    watchDesktop(); if (!cfg.welcomed) openHub('connect'); else if (!hasPack()) openHub('settings');
  });
  if (process.env.DESKPAL_TEST) global.T = { agents, openMaker, maker: () => maker, cfg: () => cfg, state, pet: () => pet, openHub, send, jumped: () => jumped, jump, onUsage, waiters: () => waiters.length, menu, updater };
}
