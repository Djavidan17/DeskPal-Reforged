// Adds / removes our hook in Claude Code's settings.json, leaving everything else alone.
const fs = require('fs'), path = require('path'), os = require('os');
const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest', 'PermissionDenied', 'Notification',
  'SubagentStart', 'SubagentStop', 'PreCompact', 'Interrupt', 'Stop', 'StopFailure', 'SessionEnd'];
const MARK = 'deskpal-hook';
const dir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const file = () => path.join(dir(), 'settings.json');
const ours = h => !!h && typeof h.command === 'string' && h.command.includes(MARK);

function read() {
  let raw; try { raw = fs.readFileSync(file(), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return { raw: null, json: {} }; throw e; }
  if (!raw.replace(/^\uFEFF/, '').trim()) return { raw, json: {} };
  let json; try { json = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch { throw new Error(`${file()} is not valid JSON, so I left it untouched. Fix it, then connect again.`); }
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error(`${file()} has an unexpected format, so I left it untouched.`);
  return { raw, json };
}
function strip(json) {
  if (json.hooks && typeof json.hooks === 'object') {
    for (const e of Object.keys(json.hooks)) {
      if (!Array.isArray(json.hooks[e])) continue;
      if (!json.hooks[e].some(g => g && Array.isArray(g.hooks) && g.hooks.some(ours))) continue;
      json.hooks[e] = json.hooks[e].map(g => g && Array.isArray(g.hooks) ? { ...g, hooks: g.hooks.filter(h => !ours(h)) } : g).filter(g => !(g && Array.isArray(g.hooks) && !g.hooks.length));
      if (!json.hooks[e].length) delete json.hooks[e];
    }
    if (!Object.keys(json.hooks).length) delete json.hooks;
  }
  return json;
}
function write(prev, json) {
  fs.mkdirSync(dir(), { recursive: true });
  let f = file(); try { f = fs.realpathSync(f); } catch {} // keep a symlinked settings file a symlink
  if (prev !== null) fs.writeFileSync(file() + '.deskpal-backup-' + new Date().toISOString().replace(/[:.]/g, '-'), prev);
  const tmp = f + '.deskpal-tmp'; fs.writeFileSync(tmp, JSON.stringify(json, null, 2) + '\n'); fs.renameSync(tmp, f);
}
function status() {
  try { const { json } = read(); return { found: fs.existsSync(dir()), connected: EVENTS.every(e => (json.hooks && json.hooks[e] || []).some(g => g && (g.hooks || []).some(ours))), usage: ours(json.statusLine), otherStatusLine: !!json.statusLine && !ours(json.statusLine) }; }
  catch (e) { return { found: true, connected: false, error: e.message }; }
}
function connect(exe) {
  const { raw, json } = read(); strip(json); json.hooks = json.hooks || {};
  const command = exe.replace(/\\/g, '/');
  for (const e of EVENTS) {
    if (json.hooks[e] !== undefined && !Array.isArray(json.hooks[e])) throw new Error(`hooks.${e} in ${file()} has an unexpected format, so I left it untouched.`);
    (json.hooks[e] = json.hooks[e] || []).push({ hooks: [{ type: 'command', command, args: [e], timeout: 5 }] });
  }
  write(raw, json);
}
function disconnect() { const { raw, json } = read(); if (raw === null) return; const before = JSON.stringify(json); strip(json); if (ours(json.statusLine)) delete json.statusLine; if (JSON.stringify(json) !== before) write(raw, json); }
function connectUsage(exe) {
  const { raw, json } = read();
  if (json.statusLine && !ours(json.statusLine)) throw new Error('You already have a custom Claude Code status line, so I left it alone. Tired mode needs that slot.');
  const command = exe.replace(/\\/g, '/'); if (/\s/.test(command)) throw new Error('The helper path contains a space, which the status line cannot use.');
  json.statusLine = { type: 'command', command: command + ' statusline' }; write(raw, json);
}
function disconnectUsage() { const { raw, json } = read(); if (ours(json.statusLine)) { delete json.statusLine; write(raw, json); } }
module.exports = { EVENTS, file, dir, status, connect, disconnect, connectUsage, disconnectUsage };
