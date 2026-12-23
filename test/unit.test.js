const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { Engine } = require('../src/engine'); const { Agents, toolLabel } = require('../src/agents'); const CS = require('../src/claude-settings');
const pack = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/pack/opus55/pack.json')));
const bbox = Object.fromEntries(Object.keys(pack.poses).map(k => [k, { l: .3, t: .02, r: .7, b: .965 }])); bbox.climb_1.l = .012;
const seeded = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
const mk = (o = {}) => new Engine(pack, bbox, { rand: seeded(o.seed || 7), displays: [{ x: 0, y: 0, width: 1920, height: 1040 }], ...o });
const run = (e, ms, f) => { for (let t = 0; t < ms; t += 16) { e.tick(16); f && f(); } };

test('pack: every frame and next resolves to a real file', () => {
  for (const [n, a] of Object.entries(pack.animations)) { for (const [p, ms] of a.frames) { assert(pack.poses[p], n + ':' + p); assert(ms > 0); assert(fs.existsSync(path.join(__dirname, '../src/pack/opus55', pack.poses[p].file))); } if (a.next) assert(pack.animations[a.next]); }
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
const packFiles = (edit = () => {}, prefix = 'my/') => { const d = path.join(__dirname, '../src/pack/opus55'), j = JSON.parse(fs.readFileSync(d + '/pack.json')); j.id = 'opus56'; j.name = 'Opus 5.6'; const f = {}; for (const p of Object.values(j.poses)) f[prefix + p.file] = fs.readFileSync(path.join(d, p.file)); edit(j, f); f[prefix + 'pack.json'] = Buffer.from(JSON.stringify(j)); return f; };
const tmpd = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pk-')), zipAt = (d, f) => { const p = path.join(d, 'c.zip'); fs.writeFileSync(p, zipSync(f, { level: 0 })); return p; };
test('characters: add a zip, switch, update, remove', async () => {
  const d = tmpd(), P = d + '/packs'; assert.deepEqual(await Packs.add(P, zipAt(d, packFiles((j, f) => { f['my/evil.exe'] = Buffer.from('MZ'); f['__MACOSX/my/pack.json'] = Buffer.from('x'); }))), { id: 'opus56', name: 'Opus 5.6', updated: false });
  assert.deepEqual(Packs.list(P).map(p => p.name), ['Opus 5.5', 'Opus 5.6']); assert(!fs.existsSync(P + '/opus56/evil.exe')); assert.equal(Object.keys(Packs.load(P, 'opus56').img).length, 41); assert.equal(Packs.load(P, 'gone').pack.id, 'opus55');
  assert((await Packs.add(P, zipAt(d, packFiles(j => { j.name = 'New'; }, '')))).updated); Packs.remove(P, 'opus56'); assert.equal(Packs.list(P).length, 1); Packs.remove(P, 'opus55'); assert.equal(Packs.list(P).length, 1); assert.deepEqual(fs.readdirSync(P), []);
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
const POSES = path.join(__dirname, '../src/pack/opus55/poses'), poseBuf = n => fs.readFileSync(path.join(POSES, n + '.png'));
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
test('characters: a folder with a pack.json, and export to .zip and back', async () => {
  const d = tmpd(), P = d + '/packs', f = packFiles(); await Packs.add(P, folder(f, 'unzipped'));
  assert.equal(Packs.load(P, 'opus56').pack.name, 'Opus 5.6'); const z = Packs.exportZip(P, 'opus56', d + '/out.zip');
  const P2 = d + '/p2'; assert.deepEqual(await Packs.add(P2, z), { id: 'opus56', name: 'Opus 5.6', updated: false }); assert.equal(Object.keys(Packs.load(P2, 'opus56').img).length, 41);
});
