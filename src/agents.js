// Turns raw events (Claude Code hooks, claude.ai extension, Claude desktop watcher) into one pet state.
const { EventEmitter } = require('events');
const path = require('path');

const EDIT = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const ASK = new Set(['AskUserQuestion', 'ExitPlanMode']);
const RANK = { idle: 0, thinking: 1, working: 2, attention: 3 };
const CLOUD = 'Working in the cloud';
const base = p => typeof p === 'string' ? path.win32.basename(p).slice(0, 26) : '';

function toolLabel(name = '', input = {}) {
  input = input || {};
  if (EDIT.has(name)) return ('Editing ' + base(input.file_path || input.notebook_path)).trim();
  if (name === 'Read') return ('Reading ' + base(input.file_path)).trim();
  if (name === 'Bash' || name === 'PowerShell') return 'Running a command';
  if (name === 'Grep' || name === 'Glob' || name === 'LS' || name === 'ToolSearch') return 'Searching files';
  if (name === 'WebSearch' || name === 'web_search') return 'Searching the web';
  if (name === 'WebFetch' || name === 'web_fetch') return 'Reading a web page';
  if (name === 'Task' || name === 'Agent') return 'Starting a helper';
  if (/^(Todo|Task)/.test(name)) return 'Planning';
  if (/artifact|create_file|str_replace/i.test(name)) return 'Making an artifact';
  if (/repl|analysis|code_execution|bash_tool/i.test(name)) return 'Running code';
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name); if (mcp) return 'Using ' + mcp[1].replace(/_/g, ' ').slice(0, 20);
  return name ? 'Using ' + name.slice(0, 22) : 'Working';
}

// "claude-opus-5-6[1m]" -> "Opus 5.6". Works for any Claude model, including ones released later.
function modelName(id) {
  const m = /claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?![\d])/.exec(String(id || '')); return m ? m[1][0].toUpperCase() + m[1].slice(1) + ' ' + m[2] + (m[3] ? '.' + m[3] : '') : '';
}

class Agents extends EventEmitter {
  constructor(now = Date.now) { super(); this.now = now; this.sessions = new Map(); this.out = ''; this.lastCode = 0; }
  get(id, source) {
    let s = this.sessions.get(id);
    if (!s) this.sessions.set(id, s = { id, source, state: 'idle', label: '', inflight: new Map(), since: this.now() });
    s.last = this.now(); return s;
  }
  set(s, state, label) { if (s.state !== state) s.since = this.now(); s.state = state; s.label = label; }
  pulse(name, s) { this.emit('pulse', name, s); }

  hook(ev) { // Claude Code hook payload
    if (!ev || typeof ev !== 'object' || typeof ev.session_id !== 'string') return;
    const e = ev.hook_event_name, id = 'code:' + ev.session_id;
    if (e === 'SessionEnd') {
      if (!this.sessions.delete(id)) return;
      if (ev.reason !== 'clear' && ev.reason !== 'resume' && ![...this.sessions.values()].some(s => s.source !== 'desktop' || s.state !== 'idle')) this.emit('lastSessionEnded');
      return this.publish();
    }
    const s = this.get(id, 'code'); this.lastCode = this.now();
    if (ev.hwnd) s.hwnd = ev.hwnd;
    if (ev.cwd) s.project = base(ev.cwd);
    if (ev.model && !ev.agent_id) this.lastModel = modelName(typeof ev.model === 'string' ? ev.model : ev.model.id) || this.lastModel;
    const agent = ev.agent_id || '', tid = ev.tool_use_id || ev.tool_name;
    const approved = () => s.state === 'attention' && s.att && s.att.agent === agent && s.att.tool === ev.tool_name;
    switch (e) {
      case 'SessionStart': if (ev.source !== 'compact') { s.inflight.clear(); this.set(s, 'idle', ''); } this.emit('sessionStarted', s); break;
      case 'UserPromptSubmit': s.inflight.clear(); s.att = null; this.set(s, 'thinking', 'Thinking'); break;
      case 'PreToolUse': {
        s.inflight.set(tid, this.now()); const label = toolLabel(ev.tool_name, ev.tool_input);
        if (ASK.has(ev.tool_name)) { s.att = { agent, tool: ev.tool_name, t: this.now() }; this.set(s, 'attention', ev.tool_name === 'ExitPlanMode' ? 'Plan ready for you' : 'Has a question'); break; }
        // While an approval is open, only that same agent moving on means it was answered.
        if (s.state === 'attention' && s.att && (s.att.agent !== agent || this.now() - s.att.t < 1500)) break;
        s.att = null; this.set(s, 'working', label); break;
      }
      case 'PermissionRequest':
        s.att = { agent, tool: ev.tool_name, t: this.now() };
        this.set(s, 'attention', ev.tool_name === 'AskUserQuestion' ? 'Has a question' : ev.tool_name === 'ExitPlanMode' ? 'Plan ready for you' : 'Needs your OK'); break;
      case 'Notification':
        if (/^(permission_prompt|elicitation_dialog|elicitation_url_dialog|agent_needs_input)$/.test(ev.notification_type || '') && s.state !== 'attention') {
          s.att = { agent, tool: null, t: this.now() }; this.set(s, 'attention', 'Needs you');
        } break;
      case 'PostToolUse':
        s.inflight.delete(tid);
        if (approved()) { s.att = null; this.set(s, 'working', 'Working'); this.publish(); this.pulse('grateful', s); }
        else if (s.state === 'attention' && s.att && s.att.tool) break;
        else { s.att = null; this.set(s, 'working', s.state === 'working' ? s.label : 'Working'); }
        s.quiet = this.now(); break;
      case 'PostToolUseFailure':
        s.inflight.delete(tid);
        if (ev.is_interrupt) { s.att = null; this.set(s, 'idle', ''); break; }
        if (s.state === 'attention' && !approved()) break;
        s.att = null; this.set(s, 'working', 'Working'); s.quiet = this.now(); this.publish(); this.pulse('oops', s); break;
      case 'PermissionDenied': s.inflight.delete(tid); if (approved()) { s.att = null; this.set(s, 'working', 'Working'); } break;
      case 'SubagentStart': if (s.state !== 'attention') { this.set(s, 'working', 'Helper at work'); this.publish(); this.pulse('helper', s); } break;
      case 'SubagentStop': if (s.state !== 'attention') { this.set(s, 'working', 'Working'); s.quiet = this.now(); } break;
      case 'PreCompact': if (s.state !== 'attention') { this.publish(); this.pulse('compacting', s); } break;
      case 'Interrupt': s.att = null; s.inflight.clear(); this.set(s, 'idle', ''); break;
      case 'Stop': s.att = null; s.inflight.clear(); this.set(s, 'idle', ''); this.lastCodeStop = this.now(); this.publish(); this.pulse('celebrating', s); break;
      case 'StopFailure': s.att = null; s.inflight.clear(); this.set(s, 'idle', ''); this.lastCodeStop = this.now(); this.publish(); this.pulse('error', s); break;
    }
    this.publish();
  }

  chat(m) { // from the browser extension
    if (!m || typeof m !== 'object' || !/^[\w:.-]{1,80}$/.test(String(m.session))) return;
    const id = 'chat:' + m.session, had = this.sessions.get(id);
    if (m.kind === 'closed') { this.sessions.delete(id); return this.publish(); }
    if (m.kind === 'alive') { if (had) had.last = this.now(); return; }
    this.turn(this.get(id, 'chat'), m.kind, m.tool);
  }
  desktop(m) { // from the Claude desktop window watcher
    const id = 'desktop:claude';
    if (!m || !m.present) { this.sessions.delete(id); return this.publish(); }
    const s = this.get(id, 'desktop'); s.hwnd = m.hwnd;
    // Claude Code inside the desktop app already reports through hooks.
    const code = [...this.sessions.values()].some(q => q.source === 'code' && q.state !== 'idle') || this.now() - (this.lastCodeStop || -1e9) < 6000;
    if (code) { s.busy = false; this.set(s, 'idle', ''); return this.publish(); }
    if (m.state === 'attention') { s.busy = true; this.turn(s, 'attention'); }
    else if (m.state === 'busy') {
      if (s.state === 'attention') this.turn(s, 'approved');
      else if (m.cloud) { s.busy = true; this.turn(s, 'cloud'); } // a project thread at work in the cloud
      else if (!s.busy || s.label === CLOUD) { s.busy = true; this.turn(s, 'thinking'); }
    } else if (s.busy) { s.busy = false; this.turn(s, 'done'); }
  }
  turn(s, kind, tool) {
    switch (kind) {
      case 'thinking': this.set(s, 'thinking', 'Thinking'); break;
      case 'writing': this.set(s, 'working', 'Writing a reply'); break;
      case 'tool': this.set(s, 'working', toolLabel(String(tool || '').slice(0, 80))); break;
      case 'cloud': this.set(s, 'working', CLOUD); break;
      case 'attention': this.set(s, 'attention', 'Needs your OK'); break;
      case 'approved': if (s.state === 'attention') { this.set(s, 'working', 'Working'); this.publish(); this.pulse('grateful', s); } break;
      case 'toolfail': this.set(s, 'working', 'Working'); this.publish(); this.pulse('oops', s); break;
      case 'done': this.set(s, 'idle', ''); this.publish(); this.pulse('celebrating', s); break;
      case 'error': this.set(s, 'idle', ''); this.publish(); this.pulse('error', s); break;
      case 'stopped': case 'idle': this.set(s, 'idle', ''); break;
    }
    this.publish();
  }

  sweep() { // called about once a second
    const n = this.now();
    for (const s of this.sessions.values()) {
      const quiet = n - s.last;
      if (s.source === 'code') {
        if (s.state === 'working' && !s.inflight.size && n - (s.quiet || s.last) > 3500) this.set(s, 'thinking', 'Thinking'); // reasoning between steps
        if (s.state === 'thinking' && quiet > 10 * 60e3) this.set(s, 'idle', '');
        if (s.state !== 'idle' && quiet > 60 * 60e3) { s.inflight.clear(); this.set(s, 'idle', ''); }
        if (quiet > 24 * 3600e3) this.sessions.delete(s.id);
      } else if (s.source === 'chat' && quiet > 90e3) { // page closed or crashed: it pings every few seconds
        this.sessions.delete(s.id);
      } else if (s.source === 'desktop' && s.state === 'thinking' && n - s.since > 4000) this.set(s, 'working', 'Replying');
    }
    this.publish();
  }
  top() { let b = null; for (const s of this.sessions.values()) if (!b || RANK[s.state] > RANK[b.state] || (RANK[s.state] === RANK[b.state] && s.last > b.last)) b = s; return b; }
  publish() {
    const t = this.top(), st = { state: t ? t.state : 'idle', label: t ? t.label : '', project: t && t.project || '', source: t && t.source, id: t && t.id };
    const key = JSON.stringify(st); if (key !== this.out) { this.out = key; this.emit('state', st); }
  }
}
module.exports = { Agents, toolLabel, modelName };
