// Combines the reply stream (page.js) with what is on screen (Stop and approval buttons), so a
// change to either side of claude.ai does not leave the pet blind.
(() => {
  const STOP = /^stop\b.{0,20}$/i, ASK = /^(allow once|allow always|always allow|allow for this (chat|task)|allow)$/i, DENY = /^(deny|decline|don.t allow)$/i;
  let streams = 0, busy = false, asking = false, end = 'done', quietSince = 0, domSince = 0, netSeen = 0, wrote = false, dead = false;
  const send = (kind, tool) => { if (dead) return; try { chrome.runtime.sendMessage({ kind, tool }).catch(() => {}); } catch { dead = true; clearInterval(timer); } };
  const seen = b => b.getClientRects().length > 0;
  const stopShown = () => [...document.querySelectorAll('button[aria-label]')].some(b => STOP.test(b.getAttribute('aria-label').trim()) && seen(b));
  const askShown = () => { let a = false, d = false; for (const b of document.querySelectorAll('button')) { if (b.childElementCount > 6) continue; const t = (b.textContent || '').trim(); if (t.length > 24) continue; if (ASK.test(t) && seen(b)) a = true; else if (DENY.test(t) && seen(b)) d = true; } return a && d; };
  function start() { if (!busy) { busy = true; end = 'done'; wrote = false; send('thinking'); } quietSince = 0; }
  function finish() { busy = false; asking = false; quietSince = 0; domSince = 0; send(end); }
  function look(final) {
    const stop = stopShown(), ask = askShown(), now = Date.now();
    if (ask && !asking) { asking = true; busy = true; send('attention'); }
    else if (!ask && asking) { asking = false; send('approved'); }
    if (streams > 0 || stop || ask) {
      if (stop && !busy) { domSince = now; start(); }
      if (stop && !streams && domSince && !wrote && now - domSince > 4000) { wrote = true; send('writing'); } // no stream visible to us
      quietSince = 0;
    } else if (busy) { quietSince = quietSince || now; if (final || now - quietSince > 800) finish(); }
  }
  addEventListener('message', e => {
    if (e.source !== window || !e.data || e.data.deskpal !== 1) return;
    const { kind, tool } = e.data; netSeen = Date.now();
    if (kind === 'net-start') { streams++; busy = false; start(); }
    else if (kind === 'net-end' || kind === 'net-error' || kind === 'net-stopped') {
      streams = Math.max(0, streams - 1); if (kind === 'net-error') end = 'error'; if (kind === 'net-stopped') end = 'stopped';
      look(document.hidden); // timers are slowed down in background tabs, so decide right away there
    } else if (kind === 'alive' || (['thinking', 'writing', 'tool', 'toolfail'].includes(kind) && !asking)) send(kind, typeof tool === 'string' ? tool : undefined);
  });
  addEventListener('click', e => { const b = e.target.closest && e.target.closest('button[aria-label]'); if (b && busy && STOP.test(b.getAttribute('aria-label').trim())) end = 'stopped'; }, true);
  addEventListener('pagehide', () => send('closed'));
  let n = 0; const timer = setInterval(() => { look(false); if (++n % 20 === 0) send(busy ? 'alive' : 'hello'); }, 500);
  send('hello');
})();
