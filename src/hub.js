const $ = i => document.getElementById(i); let S;
const made = a => { const was = `${a.name} was ${a.updated ? 'updated' : 'added'}.`, m = a.made; if (!m) return was; const n = m.yours.length + m.standIn.length; return `${was} ${m.yours.length} of ${n} animations use your pictures${m.standIn.length ? `. Still showing your standing picture: ${m.standIn.join(', ')}` : ''}.${m.ignored.length ? ` Not used (name not recognised): ${m.ignored.join(', ')}.` : ''}`; };
const page = p => { p = p === 'settings' ? p : 'connect'; for (const b of document.querySelectorAll('nav button')) b.setAttribute('aria-selected', b.dataset.p === p); $('connect').hidden = p !== 'connect'; $('settings').hidden = p !== 'settings'; };
const st = (el, t, c = '') => { el.textContent = t; el.className = 'st ' + c; };
async function act(a, v) { const r = await api.hub(a, v); if (!r) return; $('err').textContent = r.error || ''; if (r.state) draw(r.state); return r; }
function draw(s) {
  S = s; const c = s.code;
  st($('codeS'), c.error || (c.connected && s.model ? `Connected. Last used with ${s.model}.` : c.connected ? 'Connected. New sessions pick it up; restart any that are open.' : c.found ? 'Found on this computer' : 'Not found yet. You can still connect it now.'), c.error ? 'bad' : c.connected ? 'ok' : '');
  $('codeB').textContent = c.connected ? 'Disconnect' : 'Connect'; $('codeB').className = c.connected ? 'q' : '';
  st($('extS'), s.portError ? 'Another program is using port 47655, so the browser cannot reach DeskPal.' : s.ext ? 'Connected' : 'Needs a small browser extension (one-time setup)', s.portError ? 'bad' : s.ext ? 'ok' : '');
  $('deskC').hidden = s.platform !== 'win32';
  st($('deskS'), !s.cfg.desktop ? 'Off' : s.desk.error ? 'Windows UI Automation is not available here, so this cannot work.' : s.desk.blocked ? 'Claude is running as administrator, so Windows hides it from DeskPal. Start Claude normally, or run DeskPal as administrator too.' : s.desk.present ? 'Connected to the open Claude window' : 'On. Waiting for the Claude app to open.', s.desk.blocked || s.desk.error ? 'bad' : s.desk.present && s.cfg.desktop ? 'ok' : '');
  for (const i of document.querySelectorAll('[data-k]')) i.checked = s.cfg[i.dataset.k];
  $('size').value = s.cfg.size; $('login').checked = s.login;
  $('pack').replaceChildren(...s.packs.map(p => new Option(p.name, p.id, false, p.id === s.cfg.pack)));
  $('noPack').hidden = s.packs.length > 0; $('rmB').hidden = $('expB').hidden = $('pack').hidden = !s.packs.length;
  const u = s.usage, w = x => x && Number.isFinite(x.used_percentage) ? Math.round(x.used_percentage) + '%' : '–';
  $('useS').textContent = c.usage ? (u ? `Plan used: 5 hours ${w(u.h5)}, week ${w(u.d7)}. She gets tired when it runs low.` : 'Connected. Waiting for Claude Code to report your plan usage.') : c.otherStatusLine ? 'You have your own Claude Code status line, and she needs that slot to read plan usage.' : 'She gets tired when your Claude plan runs low. Adds a usage line to Claude Code.';
  drawUpdate(s);
  $('useB').textContent = c.usage ? 'Disconnect' : 'Connect'; $('useB').className = c.usage ? 'q' : ''; $('useB').hidden = c.otherStatusLine;
}
function drawUpdate(s) {
  const u = s.update, busy = u.status === 'checking' || u.status === 'downloading', at = u.checkedAt ? ` Checked at ${new Date(u.checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : '';
  $('updM').hidden = $('updB').hidden = !u.enabled;
  st($('updS'), !u.enabled ? `Version ${s.version}. Updates work in the Windows app; when running from source, use git pull.`
    : u.status === 'checking' ? 'Checking for a new version…' : u.status === 'downloading' ? `Downloading DeskPal ${u.version}… ${Math.round((u.progress || 0) * 100)}%`
    : u.status === 'ready' ? `DeskPal ${u.version} is downloaded. Restart to update; it takes a few seconds.` : u.status === 'error' ? u.error
    : u.status === 'latest' ? `You have the latest version, ${s.version}.${u.note ? ' ' + u.note : ''}${at}` : `Version ${s.version}.`, u.status === 'ready' ? 'ok' : u.status === 'error' ? 'bad' : '');
  $('updB').textContent = u.status === 'ready' ? 'Restart and update' : 'Check now'; $('updB').className = u.status === 'ready' ? '' : 'q'; $('updB').disabled = busy;
}
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.p) page(b.dataset.p); else if (b.dataset.d) act('demo', b.dataset.d);
  else if (b.id === 'codeB') act(S.code.connected ? 'disconnect' : 'connect'); else if (b.id === 'useB') act('usage', !S.code.usage); else if (b.id === 'packB') act('packs'); else if (b.id === 'rmB') { await act('removePack', S.cfg.pack); st($('packS'), 'Removed.'); }
  else if (b.id === 'addB2' || b.id === 'makeB2') { page('settings'); $(b.id.slice(0, -1)).click(); }
  else if (b.id === 'makeB') { const r = await act('maker'); if (r && r.added) st($('packS'), `${r.added.name} was added and is on your desktop now.`, 'ok'); }
  else if (b.id === 'addB' || b.id === 'folderB') { b.disabled = true; try { const r = await act('addPack', b.id === 'folderB' ? 'folder' : 'file'); if (r && r.error) { $('err').textContent = ''; st($('packS'), r.error, 'bad'); } else if (r && r.added) st($('packS'), made(r.added), 'ok'); } finally { b.disabled = false; } }
  else if (b.id === 'expB') { const r = await act('exportPack'); if (r && r.error) { $('err').textContent = ''; st($('packS'), r.error, 'bad'); } else if (r && r.exported) st($('packS'), `${r.exported.name} was saved as ${r.exported.file}.`, 'ok'); }
  else if (b.id === 'updB') act(S.update.status === 'ready' ? 'updateInstall' : 'updateCheck');
  else if (b.id === 'done') act('done');
  else if (b.id === 'namesB') await act('desktopNames');
  else if (b.id === 'extB') { const r = await act('extension'); if (r && r.dir) { $('extD').textContent = r.dir; $('extH').hidden = false; } }
});
document.addEventListener('change', e => { const t = e.target; if (t.dataset.k) act('set', { key: t.dataset.k, value: t.checked }); else if (t.id === 'login') act('login', t.checked); else if (t.id === 'pack') act('set', { key: 'pack', value: t.value }); });
$('size').addEventListener('input', () => act('set', { key: 'size', value: +$('size').value }));
api.on('state', draw); api.on('page', page); page(location.hash.slice(1)); act('refresh'); setInterval(() => act('refresh'), 5000);
