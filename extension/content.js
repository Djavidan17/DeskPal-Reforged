// Combines the reply stream (page.js) with what is on screen (Stop and approval buttons), so a
// change to either side of claude.ai does not leave the pet blind.
(() => {
  const STOP = /^(stop\b|остановить|прервать).{0,20}$/i, ASK = /^(allow once|allow always|always allow|allow for this (chat|task)|allow|разрешить( один раз| однократно| всегда| для этого чата)?|всегда разрешать)$/i, DENY = /^(deny|decline|don.t allow|отклонить|запретить|не разрешать)$/i;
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
  addEventListener('pagehide', () => { send('closed'); if (cloud) send('cloud-closed'); });
  // Project threads run in the cloud, so no reply streams through this page: a visible "Working"
  // badge (a whole element with just that word, or that aria-label) is the sign one is at work.
  const WORK = /^(working|claude is working|thread is working|работает|в работе|выполняется|claude работает)(…|\.\.\.)?$/i;
  const workX = "//*[not(*)][string-length(normalize-space(.)) < 24][starts-with(translate(normalize-space(.), 'WORKINGCLADEHTРВЫ', 'workingcladehtрвы'), 'working') or contains(translate(normalize-space(.), 'WORKINGCLADEHTРВЫ', 'workingcladehtрвы'), 'is working') or contains(translate(normalize-space(.), 'РВЫ', 'рвы'), 'работ') or starts-with(translate(normalize-space(.), 'РВЫ', 'рвы'), 'выполняется')]";
  // Only a badge a person can see: screen-reader-only text (1 px, clipped) and hidden copies don't count.
  const shown = e => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < innerHeight && (!e.checkVisibility || e.checkVisibility({ opacityProperty: true, visibilityProperty: true })); };
  function workShown() {
    for (const e of document.querySelectorAll('[aria-label]')) if (WORK.test(e.getAttribute('aria-label').trim()) && shown(e)) return true;
    const r = document.evaluate(workX, document.body || document.documentElement, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (let i = 0; i < r.snapshotLength; i++) { const e = r.snapshotItem(i); if (WORK.test(e.textContent.trim()) && !e.closest('[contenteditable],textarea,pre,code,p') && shown(e)) return true; }
    return false;
  }
  let cloud = false, cloudOff = 0;
  function lookCloud() {
    const on = workShown(), now = Date.now();
    if (on) { cloudOff = 0; if (!cloud) { cloud = true; send('cloud'); } }
    else if (cloud) { cloudOff = cloudOff || now; if (now - cloudOff > 3000) { cloud = false; send('cloud-done'); } } // ride out re-renders
  }
  let n = 0; const timer = setInterval(() => {
    look(false); if (++n % 4 === 0) lookCloud();
    if (n % 20 === 0) { send(busy ? 'alive' : 'hello'); if (cloud) send('cloud-alive'); }
  }, 500);
  send('hello');
})();
