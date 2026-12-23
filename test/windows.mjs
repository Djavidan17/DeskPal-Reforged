// Installs and drives the finished app on real Windows. usage: node test/windows.mjs <release dir> <tools dir> <screenshot dir>
import fs from 'fs'; import path from 'path'; import os from 'os'; import assert from 'assert'; import { spawn, spawnSync } from 'child_process';
const [out, tools, shots] = process.argv.slice(2).map(p => path.resolve(p)), zz = ms => new Promise(r => setTimeout(r, ms)); fs.mkdirSync(shots, { recursive: true });
const ok = (c, m) => { assert(c, m); console.log('ok  ', m); };
const until = async (f, m, t = 15000) => { const end = Date.now() + t; for (;;) { let v; try { v = await f(); } catch {} if (v) return ok(true, m), v; if (Date.now() > end) ok(false, m); await zz(60); } };
const shot = n => spawnSync('powershell', ['-NoProfile', '-Command', `Add-Type -A System.Windows.Forms,System.Drawing; $b=[Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size); $i.Save('${shots}\\${n}.png')`], { stdio: 'inherit' });
async function attach(t) { const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; }); let n = 0; const w = {}; ws.onmessage = m => { const d = JSON.parse(m.data); w[d.id]?.(d); };
  return e => new Promise((r, j) => { w[++n] = d => d.result?.exceptionDetails ? j(Error(JSON.stringify(d.result.exceptionDetails).slice(0, 400))) : r(d.result.result.value); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression: e, awaitPromise: true, returnByValue: true } })); }); }
async function open(exe) { const p = spawn(exe, ['--remote-debugging-port=9333'], { stdio: 'inherit' }); let l;
  await until(async () => { l = await (await fetch('http://127.0.0.1:9333/json')).json(); return ['pet.html', 'hub.html'].every(x => l.some(t => t.url.includes(x))); }, 'app starts and opens its windows', 40000);
  return { p, pet: await attach(l.find(t => t.url.includes('pet.html'))), hub: await attach(l.find(t => t.url.includes('hub.html'))) }; }
const kill = () => { spawnSync('taskkill', ['/F', '/T', '/IM', 'DeskPal.exe']); };

const cfg = path.join(os.homedir(), '.claude', 'settings.json'); fs.mkdirSync(path.dirname(cfg), { recursive: true }); fs.writeFileSync(cfg, '{"model":"opus"}');
const dir = path.join(process.env.LOCALAPPDATA, 'Programs', 'DeskPal');
try {
  console.log('Installer'); const r = spawnSync(path.join(out, 'DeskPal-Setup.exe'), ['/S']); ok(r.status === 0 && fs.existsSync(dir + '\\DeskPal.exe'), 'installs without admin prompts');
  console.log('Characters (DeskPal ships with none)'); const P = path.join(process.env.APPDATA, 'DeskPal', 'packs'), ri = spawnSync(dir + '\\DeskPal.exe', ['-e', `require(process.resourcesPath + '/app.asar/src/packs.js').add(${JSON.stringify(P)}, ${JSON.stringify(tools + '\\character.zip')}).then(p => console.log(p.name))`], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
  console.log('     ', String(ri.stdout).trim(), String(ri.stderr).trim().slice(0, 300)); ok(ri.status === 0, 'packaged app imports a character zip');
  const { pet, hub } = await open(dir + '\\DeskPal.exe');
  ok(await hub("[...document.getElementById('pack').options].some(o => o.value === 'test-character')"), 'it is offered in Settings'); await until(() => pet('!!window.engine'), 'pet loads'); await pet('engine.setWander(false); engine.rand = () => .5; 1');
  const anim = () => pet('engine.anim'), is = (a, t) => until(async () => (await anim()) === a, 'plays ' + a, t); await is('idle'); await zz(1500); shot('1-start');

  console.log('Claude desktop app (stand-in window, real Windows accessibility)'); const fake = spawn(path.join(tools, 'claude.exe')); const seen = [], t0 = Date.now(); let card = '';
  let cloud = false;
  while (Date.now() - t0 < 22000) { const a = await anim(); if (seen.at(-1) !== a) seen.push(a); const c = await hub("document.getElementById('deskS').textContent"); if (/Connected/.test(c)) card = c; if (await pet("document.querySelector('#b.on')?.textContent || ''") === 'Working in the cloud') cloud = true; await zz(80); }
  console.log('     ', seen.join(' > ')); fake.kill(); ok(card, 'settings show the desktop app as connected'); for (const a of ['thinking', 'attention', 'grateful', 'celebrating']) ok(seen.includes(a), 'desktop app: ' + a);
  ok(seen.indexOf('thinking') >= 0 && seen.indexOf('thinking') < seen.indexOf('working'), 'desktop app: a hidden status line is ignored'); ok(cloud, 'desktop app: a project thread showing Claude работает'); ok(seen.lastIndexOf('celebrating') > seen.lastIndexOf('working'), 'desktop app: celebrates when the thread is done');

  console.log('Claude Code'); await hub("document.getElementById('codeB').click()"); await until(() => hub("/^Connected/.test(document.getElementById('codeS').textContent)"), 'connects');
  const hooks = JSON.parse(fs.readFileSync(cfg)).hooks, hook = (e, o = {}) => { const h = hooks[e][0].hooks[0], t = Date.now(), r = spawnSync(h.command, h.args, { input: JSON.stringify({ session_id: 's', hook_event_name: e, cwd: 'C:\\work\\my-site', ...o }) }); assert.equal(r.status, 0); assert.equal(String(r.stdout), ''); console.log(`      ${e} hook took ${Date.now() - t} ms`); };
  hook('UserPromptSubmit'); await is('thinking'); hook('PreToolUse', { tool_name: 'Edit', tool_use_id: '1', tool_input: { file_path: 'C:\\work\\app.js' } }); await is('working'); await zz(500); shot('2-working');
  hook('PermissionRequest', { tool_name: 'Edit' }); await is('attention'); await zz(500); shot('3-needs-you'); hook('PostToolUse', { tool_name: 'Edit', tool_use_id: '1' }); await is('grateful'); hook('Stop'); await is('celebrating'); await zz(300); shot('4-done'); await is('idle');
  await pet("engine.startClimb('left', engine.display()); 1"); await is('climb'); await zz(1500); shot('5-climbing');
  kill(); await zz(1500); const t = Date.now(); hook('Stop'); ok(Date.now() - t < 1500, 'hook is quick when the pet is closed');

  console.log('Uninstaller'); spawnSync(dir + '\\Uninstall DeskPal.exe', ['/S']); await until(() => !fs.existsSync(dir + '\\DeskPal.exe'), 'removes the app', 60000); assert.deepEqual(JSON.parse(fs.readFileSync(cfg)), { model: 'opus' }); ok(true, 'restores Claude Code settings');
  console.log('Portable'); const pd = path.join(os.tmpdir(), 'My Apps'); fs.mkdirSync(pd, { recursive: true }); ok(spawnSync('C:\\Windows\\System32\\tar.exe', ['-xf', out + '\\DeskPal-Portable-Windows.zip', '-C', pd], { stdio: 'inherit' }).status === 0, 'zip extracts');
  await zz(1000); const q = await open(pd + '\\DeskPal-Portable\\DeskPal.exe'); await until(() => q.pet('!!window.engine'), 'portable copy runs'); console.log('ALL PASSED');
} catch (e) { console.error('FAILED', e.message); shot('failure'); process.exitCode = 1; } finally { kill(); }
process.exit();
