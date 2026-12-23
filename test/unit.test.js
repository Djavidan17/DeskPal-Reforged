const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { Engine } = require('../src/engine'); const { Agents, toolLabel } = require('../src/agents'); const CS = require('../src/claude-settings');
const Fx = require('./fixture-pack'), pack = Fx.packJson(); // plain stand-in pictures: the repository holds no character art
const bbox = Object.fromEntries(Object.keys(pack.poses).map(k => [k, { l: .3, t: .02, r: .7, b: .965 }])); bbox.climb_1.l = .012;
const seeded = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
const mk = (o = {}) => new Engine(pack, bbox, { rand: seeded(o.seed || 7), displays: [{ x: 0, y: 0, width: 1920, height: 1040 }], ...o });
const run = (e, ms, f) => { for (let t = 0; t < ms; t += 16) { e.tick(16); f && f(); } };

test('pack format: every frame and next resolves to a pose', () => {
  for (const [n, a] of Object.entries(pack.animations)) { for (const [p, ms] of a.frames) { assert(pack.poses[p], n + ':' + p); assert(ms > 0); } if (a.next) assert(pack.animations[a.next]); }
});
test('the app ships with no character art', () => {
  assert(!fs.existsSync(path.join(__dirname, '../src/pack'))); const png = (d, out = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory() && !['node_modules', '.git'].includes(e.name)) png(path.join(d, e.name), out); else if (/\.png$/i.test(e.name)) out.push(path.relative(path.join(__dirname, '..'), path.join(d, e.name)).split(path.sep).join('/')); return out; };
  assert.deepEqual(png(path.join(__dirname, '..')).sort(), ['build/icon.png', 'extension/icon.png', 'src/icon.png'] /* the plain DeskPal icon */);
});
test('wandering for 4 simulated hours never leaves the screen and uses every movement', () => {
  const seen = new Set();
  for (const seed of [3, 11, 99]) { const e = mk({ seed }); let k = 0; run(e, 80 * 60e3, () => { if (++k % 6000 === 0) e.wake(); seen.add(e.anim); assert(e.x > 0 && e.x < 1920 && e.y <= 1040 && e.y > 0, `${e.mode} ${e.x},${e.y}`); const v = e.view(); assert(Number.isFinite(v.sx + v.sy + v.rot + v.dx + v.dy)); }); }
  for (const a of ['idle', 'idle_fidget', 'walk_left', 'walk_right', 'sit', 'climb', 'ceiling', 'jump_launch', 'jump_air', 'fall', 'land_good', 'land_hard', 'rare_surprise']) assert(seen.has(a), a);
});
test('sleeps after 5 minutes, wakes for a prompt', () => {
  const e = mk({ wander: false }); run(e, 5 * 60e3 + 20e3); assert.equal(e.anim, 'sleep'); e.setAgent('thinking'); e.tick(16); assert.equal(e.anim, 'thinking');
});
test('attention becomes urgent after 30 s', () => { const e = mk(); e.setAgent('attention'); run(e, 1000); assert.equal(e.anim, 'attention'); run(e, 30000); assert.equal(e.anim, 'attention_urgent'); });
test('work arriving on the wall drops her to the floor, then she types', () => {
  const e = mk(); e.startClimb('left', e.display()); run(e, 9000); assert.equal(e.mode, 'climb'); e.setAgent('working'); assert.equal(e.anim, 'fall'); run(e, 4000); assert.equal(e.anim, 'working'); assert.equal(e.y, 1040);
});
test('reactions play once then return to the current state', () => {
  const e = mk({ rand: () => .5 }); e.setAgent('working'); e.pulse('oops'); assert.equal(e.anim, 'oops'); run(e, 1200); assert.equal(e.anim, 'working');
  e.setAgent('idle'); e.pulse('celebrating'); assert.equal(e.anim, 'celebrating'); run(e, 2500); assert.equal(e.anim, 'idle');
});
test('3% of celebrations are the rare surprise', () => { const e = mk({ rand: () => .01 }); e.pulse('celebrating'); assert.equal(e.anim, 'rare_surprise'); });
test('drag, swing, throw and land', () => {
  for (const [speed, want] of [[0, 'land_hard'], [1500, 'land_hard'], [2500, 'land_flop']]) {
    const e = mk(); e.grab(600, 200); let x = 600; for (let i = 0; i < 20; i++) { x += speed * .016 * .5; e.dragTo(x, 200); e.tick(16); }
    if (speed) assert.equal(e.anim, 'drag_right'); for (let i = 0; i < 8; i++) { x += speed * .016; e.dragTo(x, 200); e.tick(16); }
    e.release(); assert.equal(e.anim, 'fall'); let land; run(e, 3000, () => { if (/^land/.test(e.anim)) land = land || e.anim; assert(e.x > 0 && e.x < 1920); }); assert.equal(land, want);
  }
  const e = mk(); e.grab(600, 900); e.release(); let l; run(e, 1500, () => { if (/^land/.test(e.anim)) l = l || e.anim; }); assert.equal(l, 'land_good');
});
test('thrown across to a second monitor', () => {
  const e = mk({ displays: [{ x: 0, y: 0, width: 1920, height: 1040 }, { x: 1920, y: 200, width: 1280, height: 800 }] }); e.grab(1700, 500); for (let i = 0, x = 1700; i < 10; i++) { x += 30; e.dragTo(x, 480); e.tick(16); } e.release(); run(e, 3000); assert(e.x > 1920); assert.equal(e.y, 1000);
});
test('unplugging a monitor brings her back', () => { const e = mk({ displays: [{ x: 0, y: 0, width: 800, height: 600 }, { x: 800, y: 0, width: 800, height: 600 }] }); e.x = 1500; e.setDisplays([{ x: 0, y: 0, width: 800, height: 600 }]); assert(e.x < 800); });

function rig() { let t = 1e6; const a = new Agents(() => t), log = []; a.on('state', s => log.push(s.state)); a.on('pulse', p => log.push('*' + p)); a.on('lastSessionEnded', () => log.push('fade')); return { a, log, wait: ms => { for (let i = 0; i < ms; i += 1000) { t += Math.min(1000, ms - i); a.sweep(); } }, h: (n, o) => a.hook({ hook_event_name: n, session_id: 's', ...o }) }; }
test('claude code: full turn with approval', () => {
  const { a, log, h, wait } = rig(); h('SessionStart', { source: 'startup' }); h('UserPromptSubmit'); h('PreToolUse', { tool_name: 'Bash', tool_use_id: '1', tool_input: {} }); h('PermissionRequest', { tool_name: 'Bash' });
  h('Notification', { notification_type: 'permission_prompt' }); assert.equal(a.top().label, 'Needs your OK'); wait(5000); h('PostToolUse', { tool_name: 'Bash', tool_use_id: '1' }); wait(5000); h('Stop'); h('SessionEnd', { reason: 'other' });
  assert.deepEqual(log, ['idle', 'thinking', 'working', 'attention', 'working', '*grateful', 'thinking', 'idle', '*celebrating', 'fade', 'idle']);
});
test('claude code: other agents do not clear a pending approval', () => {
  const { a, h, wait } = rig(); h('UserPromptSubmit'); h('PermissionRequest', { tool_name: 'Bash' }); wait(3000); h('PreToolUse', { tool_name: 'Read', agent_id: 'x' }); h('PostToolUse', { tool_name: 'Read', agent_id: 'x' }); assert.equal(a.top().state, 'attention'); h('PreToolUse', { tool_name: 'Read' }); assert.equal(a.top().state, 'working');
});
test('claude code: failure, interrupt, compact, helper, error, /clear', () => {
  const { log, h, a } = rig(); h('UserPromptSubmit'); h('PostToolUseFailure', { tool_name: 'Bash' }); h('SubagentStart'); h('PreCompact'); h('Interrupt'); assert.equal(a.top().state, 'idle'); h('UserPromptSubmit'); h('StopFailure', { error: 'rate_limit' }); h('SessionEnd', { reason: 'clear' });
  assert.deepEqual(log.filter(x => x[0] === '*'), ['*oops', '*helper', '*compacting', '*error']); assert(!log.includes('fade'));
});
test('chat: full turn, approval, vanished tab', () => {
  const { a, log, wait } = rig(); const c = (kind, tool) => a.chat({ session: 'tab-1', kind, tool }); c('thinking'); c('tool', 'web_search'); assert.equal(a.top().label, 'Searching the web'); c('attention'); c('approved'); c('writing'); c('done');
  assert.deepEqual(log, ['thinking', 'working', 'attention', 'working', '*grateful', 'working', 'idle', '*celebrating']); c('thinking'); wait(95000); assert.equal(a.sessions.size, 0);
  a.chat(null); a.chat({ session: '<x>', kind: 'done' }); a.hook(null); a.hook([]);
});
test('desktop app: turn, and silence while Claude Code reports itself', () => {
  const { a, log, h, wait } = rig(); const d = state => a.desktop({ present: true, state }); d('idle'); d('busy'); wait(5000); assert.equal(a.top().label, 'Replying'); d('attention'); d('busy'); d('idle'); assert.equal(log.filter(x => x === '*celebrating').length, 1);
  h('UserPromptSubmit'); d('busy'); h('Stop'); d('busy'); d('idle'); assert.equal(log.filter(x => x === '*celebrating').length, 2);
});
test('project threads in the cloud: desktop badge and browser badge', () => {
  const { a, log } = rig(); const d = (state, cloud) => a.desktop({ present: true, state, cloud });
  d('idle'); d('busy', true); assert.deepEqual([a.top().state, a.top().label], ['working', 'Working in the cloud']); d('busy', false); assert.equal(a.top().state, 'thinking'); d('busy', true); d('idle'); assert.equal(log.filter(x => x === '*celebrating').length, 1);
  const c = kind => a.chat({ session: 'cloud-3', kind }); c('cloud'); assert.equal(a.top().label, 'Working in the cloud'); c('alive'); c('done'); assert.equal(a.top().state, 'idle'); assert.equal(log.filter(x => x === '*celebrating').length, 2); c('closed'); assert(!a.sessions.has('chat:cloud-3'));
});
test('attention in one session outranks work in another', () => { const { a } = rig(); a.hook({ hook_event_name: 'PermissionRequest', session_id: 'a', tool_name: 'Bash' }); a.hook({ hook_event_name: 'PreToolUse', session_id: 'b', tool_name: 'Edit', tool_input: { file_path: 'C:\\x\\app.js' } }); assert.equal(a.top().state, 'attention'); assert.equal(toolLabel('Edit', { file_path: 'C:\\x\\app.js' }), 'Editing app.js'); });

test('settings: merge, idempotent, backup, clean removal, refuses broken files', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-')); process.env.CLAUDE_CONFIG_DIR = d; const f = path.join(d, 'settings.json');
  const orig = { model: 'opus', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'mine.sh' }] }], PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'guard' }] }] } };
  fs.writeFileSync(f, '\uFEFF' + JSON.stringify(orig)); CS.connect('C:\\Users\\A B\\deskpal-hook.exe'); CS.connect('C:\\Users\\A B\\deskpal-hook.exe'); const j = JSON.parse(fs.readFileSync(f)); assert.equal(j.hooks.Stop.length, 2); assert.equal(j.hooks.Stop[1].hooks[0].command, 'C:/Users/A B/deskpal-hook.exe'); assert(CS.status().connected);
  CS.connectUsage('/x/deskpal-hook'); assert(CS.status().usage); CS.disconnect(); assert.deepEqual(JSON.parse(fs.readFileSync(f)), orig); assert(fs.readdirSync(d).some(x => x.includes('backup')));
  fs.writeFileSync(f, JSON.stringify({ statusLine: { type: 'command', command: 'theirs' } })); assert.throws(() => CS.connectUsage('/x/deskpal-hook')); fs.writeFileSync(f, '{ // no'); assert.throws(() => CS.connect('x')); assert.equal(fs.readFileSync(f, 'utf8'), '{ // no');
  fs.unlinkSync(f); CS.connect('/x/deskpal-hook'); assert(CS.status().connected); CS.disconnect(); assert.deepEqual(JSON.parse(fs.readFileSync(f)), {});
});

const Packs = require('../src/packs'), { zipSync } = require('fflate'); const { modelName } = require('../src/agents');
const packFiles = (edit = () => {}, prefix = 'my/') => { const j = Fx.packJson('opus56', 'Opus 5.6'), f = {}; for (const [k, p] of Object.entries(j.poses)) f[prefix + p.file] = Fx.png(k); edit(j, f); f[prefix + 'pack.json'] = Buffer.from(JSON.stringify(j)); return f; };
const tmpd = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pk-')), zipAt = (d, f) => { const p = path.join(d, 'c.zip'); fs.writeFileSync(p, zipSync(f, { level: 0 })); return p; };
test('characters: add a zip, switch, update, remove', async () => {
  const d = tmpd(), P = d + '/packs'; assert.deepEqual(await Packs.add(P, zipAt(d, packFiles((j, f) => { f['my/evil.exe'] = Buffer.from('MZ'); f['__MACOSX/my/pack.json'] = Buffer.from('x'); }))), { id: 'opus56', name: 'Opus 5.6', updated: false });
  assert.deepEqual(Packs.list(P).map(p => p.name), ['Opus 5.6']); assert(!fs.existsSync(P + '/opus56/evil.exe')); assert.equal(Object.keys(Packs.load(P, 'opus56').img).length, 41); assert.equal(Packs.load(P, 'gone').pack.id, 'opus56');
  assert((await Packs.add(P, zipAt(d, packFiles(j => { j.name = 'New'; }, '')))).updated); Packs.remove(P, 'opus56'); assert.equal(Packs.list(P).length, 0); assert.equal(Packs.load(P, 'opus56'), null); assert.deepEqual(fs.readdirSync(P), []);
  assert.equal(Packs.load(d + '/nothing-here', ''), null);
});
test('characters: clear refusals, and the old one survives a failed update', async () => {
  const d = tmpd(), P = d + '/packs'; await Packs.add(P, zipAt(d, packFiles())); const no = async (edit, re) => { await assert.rejects(Packs.add(P, zipAt(d, packFiles(edit))), re); assert.equal(Packs.load(P, 'opus56').pack.name, 'Opus 5.6'); };
  await no(j => { j.id = '../x'; }, /id made of/); await no(j => { j.poses.fall.file = '../../x.png'; }, /outside/); await no(j => { j.poses.fall.file = 'C:/x.png'; }, /outside/); await no((j, f) => { delete f['my/poses/fall.png']; }, /missing/); await no((j, f) => { f['my/poses/fall.png'] = Buffer.from('hello, not a picture at all'); }, /real PNG/); await no(j => { j.canvas = 256; }, /256/); await no(j => { delete j.poses.climb_1; }, /climb_1/); await no(j => { j.animations.idle.frames = [['nope', 1]]; }, /idle/); await no((j, f) => { f['two/pack.json'] = Buffer.from('{}'); }, /more than one/);
  fs.writeFileSync(d + '/n.zip', 'plain text'); await assert.rejects(Packs.add(P, d + '/n.zip'), /not a .zip/); fs.writeFileSync(d + '/n.zip', zipSync({ 'a.txt': Buffer.from('x') })); await assert.rejects(Packs.add(P, d + '/n.zip'), /no pack.json/); fs.writeFileSync(d + '/n.zip', 'PK\x03\x04junk'); await assert.rejects(Packs.add(P, d + '/n.zip'), /could not be read/); fs.writeFileSync(d + '/n.rar', 'Rar!junk'); await assert.rejects(Packs.add(P, d + '/n.rar'), /could not be read/);
  assert(!fs.readdirSync(P).some(x => x[0] === '.'));
});
test('model names, including Opus 5.6', () => { for (const [a, b] of [['claude-opus-5-6', 'Opus 5.6'], ['claude-opus-5-6[1m]', 'Opus 5.6'], ['claude-haiku-4-5-20251001', 'Haiku 4.5'], ['claude-opus-4-20250514', 'Opus 4'], ['us.anthropic.claude-sonnet-5-6-v1:0', 'Sonnet 5.6'], ['other', '']]) assert.equal(modelName(a), b); });
if (process.env.RAR) test('characters: the original .rar file', async () => { const d = tmpd(); assert.equal((await Packs.add(d, process.env.RAR)).name, 'Opus 5.5'); assert.equal(Object.keys(Packs.load(d, 'opus55').img).length, 41); });

// ---- making a character from a folder of pictures ----
const poseBuf = n => Fx.png(n);
const folder = (files, name = 'My Pal') => { const d = path.join(tmpd(), name); for (const [rel, b] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true }); fs.writeFileSync(path.join(d, rel), b); } return d; };
const pngOf = (w, h) => { const b = Buffer.from(poseBuf('idle_stand')); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
const wanderOk = p => { const { pack: pk } = p, bb = Object.fromEntries(Object.keys(pk.poses).map(k => [k, { l: .3, t: .02, r: .7, b: .965 }])); const e = new Engine(pk, bb, { rand: seeded(5), displays: [{ x: 0, y: 0, width: 1920, height: 1040 }] }); run(e, 20 * 60e3, () => assert(e.x > 0 && e.x < 1920 && e.y <= 1040)); for (const s of ['thinking', 'working', 'attention', 'idle']) { e.setAgent(s); run(e, 2000); } for (const r of ['celebrating', 'oops', 'error', 'grateful']) { e.pulse(r); run(e, 5000); } };
test('make a character: pictures named after the poses', async () => {
  const P = tmpd() + '/packs', all = Object.fromEntries(Object.keys(pack.poses).map(k => [`poses/${k}.png`, poseBuf(k)]));
  const r = await Packs.add(P, folder({ ...all, 'notes.txt': Buffer.from('x'), 'extra/whatever.png': poseBuf('fall') }));
  assert.equal(r.id, 'my_pal'); assert.equal(r.name, 'My Pal'); assert.deepEqual(r.made.standIn, []); assert.deepEqual(r.made.ignored, ['extra/whatever.png']);
  const j = Packs.list(P).find(p => p.id === 'my_pal').json; assert.equal(j.format, 'thatpet-pack/1'); assert.equal(j.canvas, 512); assert(Math.abs(j.floor - pack.floor) < .002); assert(Math.abs(j.stand_height - .76) < .01);
  assert.deepEqual(j.animations.walk_left, pack.animations.walk_left); assert.equal(Object.keys(Packs.load(P, 'my_pal').img).length, 41);
});
test('make a character: one standing picture is enough, the rest stand in', async () => {
  const P = tmpd() + '/packs', r = await Packs.add(P, folder({ 'idle_stand.png': poseBuf('idle_stand'), 'Walk-R-1.png': poseBuf('walk_r_1') }, 'Tiny'));
  assert(r.made.yours.includes('idle') && r.made.yours.includes('walk_right') && r.made.standIn.includes('climb') && !r.made.standIn.includes('idle'));
  const l = Packs.load(P, 'tiny'); assert.equal(Object.keys(l.img).length, 41); assert.equal(fs.readdirSync(P + '/tiny/poses').length, 2); Packs.check(Packs.list(P).find(p => p.id === 'tiny').json); wanderOk(l);
});
test('make a character: animation folders with any number of frames', async () => {
  const f = { 'idle/1.png': poseBuf('idle_stand'), 'idle/2.png': poseBuf('idle_blink') };
  for (let i = 1; i <= 6; i++) f[`walk_left/${i}.png`] = poseBuf('walk_l_' + (i % 3 + 1)); for (const n of [10, 2, 1]) f[`celebrating/frame ${n}.png`] = poseBuf('celebrate_' + (n % 2 + 1)); f['drag/1.png'] = poseBuf('drag_hang');
  const P = tmpd() + '/packs', r = await Packs.add(P, folder(f, 'Frames')), j = Packs.list(P).find(p => p.id === 'frames').json;
  assert.deepEqual(j.animations.walk_left.frames, [1, 2, 3, 4, 5, 6].map(i => ['walk_left_f' + i, 150])); // loops keep their pace
  assert.deepEqual(j.animations.celebrating.frames.map(x => x[1]), [753, 753, 753]); assert.equal(j.animations.celebrating.next, 'idle'); // reactions keep their length
  assert.equal(j.poses.drag_hang.file, j.poses.drag_f1.file); assert.equal(j.poses.drag_hang.anchor, 'top'); assert.equal(j.poses.idle_stand.file, 'poses/idle_f1.png');
  assert(r.made.yours.includes('drag') && r.made.yours.includes('celebrating') && r.made.standIn.includes('thinking')); wanderOk(Packs.load(P, 'frames'));
});
test('make a character: clear refusals', async () => {
  const P = tmpd() + '/packs', no = (files, re) => assert.rejects(Packs.add(P, folder(files)), re);
  await no({ 'a.txt': Buffer.from('x') }, /no PNG pictures/); await no({ 'fall.png': poseBuf('fall') }, /at least a standing picture/);
  await no({ 'idle_stand.png': pngOf(512, 400) }, /must be square/); await no({ 'idle_stand.png': poseBuf('idle_stand'), 'fall.png': pngOf(256, 256) }, /same size/);
  await no({ 'idle_stand.png': Buffer.from('not a png') }, /not a real PNG/); assert(!fs.existsSync(P) || !fs.readdirSync(P).length);
});
test('make your own pet: frames from the maker window', async () => {
  const P = tmpd() + '/packs', fr = (n, ms) => ({ png: poseBuf(n), ...(ms ? { ms } : {}) });
  const r = await Packs.makeFrom(P, { name: 'Biscuit', frames: { idle: [fr('idle_stand', 90), fr('idle_blink', 120)], walk_left: [1, 2, 3, 4].map(i => fr('walk_l_' + (i % 3 + 1), 150)), walk_right: [1, 2, 3, 4].map(i => fr('walk_r_' + (i % 3 + 1), 150)), thinking: [fr('thinking_1'), fr('thinking_2')] } });
  assert.deepEqual(r, { id: 'biscuit', name: 'Biscuit', updated: false });
  const j = Packs.list(P)[0].json; assert.deepEqual(j.animations.idle.frames, [['idle_f1', 90], ['idle_f2', 120]]); assert.equal(j.animations.walk_right.frames.length, 4); assert.equal(j.poses.thinking_1.file, 'poses/thinking_f1.png');
  wanderOk(Packs.load(P, 'biscuit'));
  const again = await Packs.makeFrom(P, { name: 'Biscuit', frames: { idle: [fr('idle_stand')] } }); assert.equal(again.id, 'biscuit_2'); // never replaces another pet
  assert.equal((await Packs.makeFrom(P, { name: '  ', frames: { idle: [fr('idle_stand')] } })).name, 'My pet');
  await assert.rejects(Packs.makeFrom(P, { name: 'x', frames: { thinking: [fr('thinking_1')] } }), /picture of your pet/);
  await assert.rejects(Packs.makeFrom(P, { name: 'x', frames: { idle: [fr('idle_stand')], climb: [fr('climb_1')] } }), /not something/);
  await assert.rejects(Packs.makeFrom(P, { name: 'x', frames: { idle: Array(13).fill(fr('idle_stand')) } }), /more than 12/);
  await assert.rejects(Packs.makeFrom(P, { name: 'x', frames: { idle: [{ png: Buffer.from('nope') }] } }), /not a real PNG/);
});
test('characters: a folder with a pack.json, and export to .zip and back', async () => {
  const d = tmpd(), P = d + '/packs', f = packFiles(); await Packs.add(P, folder(f, 'unzipped'));
  assert.equal(Packs.load(P, 'opus56').pack.name, 'Opus 5.6'); const z = Packs.exportZip(P, 'opus56', d + '/out.zip');
  const P2 = d + '/p2'; assert.deepEqual(await Packs.add(P2, z), { id: 'opus56', name: 'Opus 5.6', updated: false }); assert.equal(Object.keys(Packs.load(P2, 'opus56').img).length, 41);
});

// ---- updates from GitHub releases (a stand-in GitHub on this computer) ----
const { Updater, newer } = require('../src/updater'), http = require('http'), crypto = require('crypto');
test('updates: version order', () => { for (const [a, b, w] of [['1.2.0', '1.1.0', true], ['v1.10.0', '1.9.9', true], ['1.1.0', '1.1.0', false], ['1.0.9', '1.1.0', false], ['2.0.0', '1.99.99', true], ['junk', '1.0.0', false]]) assert.equal(newer(a, b), w, a + ' ' + b); });
test('updates: check, download, verify, and every way it can go wrong', async () => {
  const exe = crypto.randomBytes(300000), zip = crypto.randomBytes(1000), sha = b => 'sha256:' + crypto.createHash('sha256').update(b).digest('hex'); let rel = 200, repo = 200, tag = 'v1.2.0', digest = sha(exe), hits = 0, web = false;
  const srv = http.createServer((q, r) => {
    const base = `http://127.0.0.1:${srv.address().port}`; if (q.headers['user-agent'] !== 'DeskPal') { r.writeHead(400); return r.end(); }
    if (q.url === '/repos/me/app/releases/latest') { r.writeHead(rel, { 'content-type': 'application/json' }); return r.end(rel === 200 ? JSON.stringify({ tag_name: tag, body: 'New things', assets: [{ name: 'DeskPal-Setup.exe', size: exe.length, digest, browser_download_url: base + '/dl/setup' }, { name: 'DeskPal-Portable-Windows.zip', size: zip.length, browser_download_url: base + '/dl/zip' }] }) : '{}'); }
    if (q.url === '/repos/me/app') { r.writeHead(repo); return r.end('{}'); }
    if (q.url === '/dl/setup') { hits++; r.writeHead(302, { location: '/storage/setup' }); return r.end(); }
    if (q.url === '/storage/setup') { r.writeHead(200, { 'content-length': exe.length }); return r.end(exe); }
    if (q.url === '/dl/zip') { r.writeHead(200); return r.end(zip); }
    if (q.url === '/me/app/releases/latest') { r.writeHead(web ? 302 : 429, web ? { location: base + '/me/app/releases/tag/v1.2.5' } : {}); return r.end(); }
    if (q.url === '/me/app/releases/download/v1.2.5/DeskPal-Setup.exe') { r.writeHead(200, { 'content-length': exe.length }); return r.end(exe); }
    r.writeHead(404); r.end();
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const api = `http://127.0.0.1:${srv.address().port}`, dir = tmpd() + '/updates';
  const up = (kind = 'installed', current = '1.1.0') => new Updater({ current, dir, kind, api, web: api, repo: 'me/app' });
  try {
    let u = up(), seen = []; u.on('change', s => seen.push(s.status)); const s = await u.check();
    assert.equal(s.status, 'ready', s.error); assert.equal(s.version, '1.2.0'); assert.equal(s.notes, 'New things'); assert(fs.readFileSync(s.file).equals(exe)); assert.deepEqual([...new Set(seen)], ['checking', 'downloading', 'ready']);
    assert.equal((await u.check()).status, 'ready'); assert.equal(hits, 1, 'no second download once ready');
    u = up(); assert.equal((await u.check()).status, 'ready'); assert.equal(hits, 1, 'a finished download is reused after a restart');
    assert.equal((await up('installed', '1.2.0').check()).status, 'latest'); assert(!fs.existsSync(dir), 'old downloads are cleaned up once up to date');
    const p = await up('portable').check(); assert.equal(p.status, 'ready'); assert(fs.readFileSync(p.file).equals(zip)); assert(/Portable-Windows-1\.2\.0\.zip$/.test(p.file));
    digest = sha(Buffer.from('something else')); const bad = await up().check(); assert.equal(bad.status, 'error'); assert.match(bad.error, /damaged/); assert.deepEqual(fs.readdirSync(dir), [], 'a damaged download is not kept');
    digest = undefined; assert.equal((await up().check()).status, 'ready', 'releases without a digest are checked by size');
    rel = 404; assert.match((await up().check()).note, /No releases yet/); repo = 404; assert.match((await up().check()).error, /cannot find/);
    rel = 403; assert.match((await up().check()).error, /limiting/);
    web = true; const w = await up().check(); assert.equal(w.status, 'ready', w.error); assert.equal(w.version, '1.2.5'); assert(fs.readFileSync(w.file).equals(exe), 'rate-limited: falls back to the release page');
    assert.equal((await up('installed', '1.2.5').check()).status, 'latest'); web = false; rel = 200; tag = 'v1.3.0'; digest = sha(exe);
    const off = new Updater({ current: '1.1.0', dir, kind: 'installed', api: 'http://127.0.0.1:1', repo: 'me/app' }); assert.match((await off.check()).error, /internet/);
    const two = up(); const [x, y] = await Promise.all([two.check(), two.check()]); assert.equal(x, y); assert.equal(x.version, '1.3.0');
  } finally { srv.close(); }
});
