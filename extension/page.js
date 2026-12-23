// Runs in the claude.ai page. Watches only the shape of the reply stream (which kind of block
// started, when it ended). Message text is never read out, stored or sent.
(() => {
  const real = window.fetch, isTurn = u => /\/(completion|retry_completion)(\?|$)/.test(u);
  const say = (kind, tool) => window.postMessage({ deskpal: 1, kind, tool }, location.origin);
  async function follow(res) {
    const rd = res.body.getReader(), dec = new TextDecoder(); let buf = '', failed = false, last = 0;
    try {
      for (;;) {
        const { value, done } = await rd.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
          const line = buf.slice(0, i); if (!line.startsWith('data:')) continue;
          if (line.includes('_delta"')) { if (Date.now() - last > 4000) { last = Date.now(); say('alive'); } continue; }
          let e; try { e = JSON.parse(line.slice(5)); } catch { continue; }
          const b = e.content_block;
          if (e.type === 'content_block_start' && b) {
            if (b.type === 'thinking') say('thinking'); else if (b.type === 'text') say('writing');
            else if (/tool_use$/.test(b.type)) say('tool', String(b.name || '').slice(0, 80));
            else if (/tool_result$/.test(b.type) && b.is_error) say('toolfail');
          } else if (e.type === 'error') failed = true;
        }
      }
      say(failed ? 'net-error' : 'net-end');
    } catch (e) { say(e && e.name === 'AbortError' ? 'net-stopped' : 'net-error'); }
  }
  window.fetch = function (input, init) {
    let turn = false;
    try { const u = typeof input === 'string' ? input : input.url || String(input), m = (init && init.method) || input.method || 'GET'; turn = m.toUpperCase() === 'POST' && isTurn(u); } catch {}
    const p = real.apply(this, arguments);
    if (turn) {
      say('net-start');
      p.then(r => { if (!r.ok) say('net-error'); else if (r.body) follow(r.clone()); else say('net-end'); }, e => say(e && e.name === 'AbortError' ? 'net-stopped' : 'net-error'));
    }
    return p;
  };
})();
