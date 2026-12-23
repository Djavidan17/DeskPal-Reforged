const APP = 'http://127.0.0.1:47655';
const post = (p, b) => fetch(APP + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
let waiting = false;
// Keeps one request open so a click on the pet can bring the right tab forward.
async function wait() {
  if (waiting) return; waiting = true;
  try {
    for (;;) {
      const r = await (await post('/wait', {})).json();
      if (r.focus) { const t = await chrome.tabs.get(r.focus).catch(() => null); if (t) { await chrome.tabs.update(t.id, { active: true }); await chrome.windows.update(t.windowId, { focused: true }); } }
      if (!(await chrome.tabs.query({ url: 'https://claude.ai/*' })).length) break;
    }
  } catch {} // DeskPal is not running; the next message from a tab tries again
  waiting = false;
}
let chain = Promise.resolve(); // keeps messages in order
chrome.runtime.onMessage.addListener((m, from) => {
  if (!from.tab) return;
  wait(); if (m.kind === 'hello') return;
  // A project thread at work in the cloud is its own session, next to this tab's own chat.
  const cloud = /^cloud(-|$)/.test(m.kind), kind = cloud ? (m.kind.slice(6) || 'cloud') : m.kind;
  chain = chain.then(() => post('/chat', { session: (cloud ? 'cloud-' : 'tab-') + from.tab.id, tab: from.tab.id, kind, tool: m.tool })).catch(() => {});
});
chrome.tabs.onRemoved.addListener(id => { chain = chain.then(() => post('/chat', { session: 'tab-' + id, kind: 'closed' })).then(() => post('/chat', { session: 'cloud-' + id, kind: 'closed' })).catch(() => {}); });
