// Updates from this repository's GitHub releases: checks for a newer version, downloads it in the background, then hands over to the installer.
// Releases are public, so no sign-in is needed.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { EventEmitter } = require('events'), { Readable } = require('stream'), { pipeline } = require('stream/promises');

const REPO = 'Djavidan17/DeskPal-Reforged', API = 'https://api.github.com', WEB = 'https://github.com';
const ASSET = { installed: 'DeskPal-Setup.exe', portable: 'DeskPal-Portable-Windows.zip' };
const parse = v => { const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v).trim()); return m && m.slice(1).map(Number); };
const newer = (a, b) => { const x = parse(a), y = parse(b); if (!x || !y) return false; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

class Updater extends EventEmitter {
  // opts: current version, dir for downloads, kind ('installed' | 'portable'), plus api/repo/fetch for tests
  constructor(o) { super(); this.o = { api: API, web: WEB, repo: REPO, fetch: (...a) => fetch(...a), ...o }; this.state = { status: 'idle' }; this.busy = null; }
  set(s) { this.state = { ...s, checkedAt: s.checkedAt || this.state.checkedAt }; this.emit('change', this.state); }
  async get(p) { const r = await this.o.fetch(this.o.api + p, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'DeskPal', 'x-github-api-version': '2022-11-28' } }); return { r, j: r.ok ? await r.json() : null }; }

  check() { return this.busy || (this.busy = this._check().finally(() => { this.busy = null; })); }
  async _check() {
    if (this.state.status === 'ready') return this.state; const prev = this.state; this.set({ status: 'checking' });
    try {
      const { r, j } = await this.get(`/repos/${this.o.repo}/releases/latest`), now = Date.now();
      if (r.status === 404) {
        const repo = await this.get(`/repos/${this.o.repo}`);
        if (repo.r.ok) return this.set({ status: 'latest', checkedAt: now, note: 'No releases yet.' }), this.state;
        throw Error('GitHub cannot find the DeskPal repository. It may have been made private or renamed.');
      }
      let rel = j;
      if (r.status === 403 || r.status === 429) rel = await this.fromWebsite(); // the API allows 60 checks an hour per network
      else if (!r.ok) throw Error(`GitHub answered ${r.status}. Try again later.`);
      const version = String(rel.tag_name).replace(/^v/, ''), asset = (rel.assets || []).find(a => a.name === ASSET[this.o.kind]);
      if (!newer(version, this.o.current)) { fs.rmSync(this.o.dir, { recursive: true, force: true }); return this.set({ status: 'latest', checkedAt: now }), this.state; }
      if (!asset) throw Error(`DeskPal ${version} is out, but its release has no ${ASSET[this.o.kind]}.`);
      return await this.download({ version, notes: String(rel.body || '').slice(0, 4000), asset, checkedAt: now });
    } catch (e) { this.set({ status: 'error', error: e.cause ? 'Could not reach GitHub. Check your internet connection.' : e.message, version: prev.version }); return this.state; }
  }

  // When the API is rate-limited: the release page's redirect names the newest tag, and its files have
  // fixed addresses. Size and checksum are then unknown, so the download is checked against its length.
  async fromWebsite() {
    const limited = Error('GitHub is limiting requests from this network. DeskPal will try again later.'), base = `${this.o.web}/${this.o.repo}/releases`;
    let r; try { r = await this.o.fetch(base + '/latest', { redirect: 'manual', headers: { 'user-agent': 'DeskPal' } }); } catch { throw limited; }
    const tag = /\/releases\/tag\/(v?\d+\.\d+\.\d+)$/.exec(r.headers.get('location') || '');
    if (r.status < 300 || r.status > 399 || !tag) throw limited;
    return { tag_name: tag[1], body: '', assets: Object.values(ASSET).map(name => ({ name, size: null, browser_download_url: `${base}/download/${tag[1]}/${name}` })) };
  }

  async download({ version, notes, asset, checkedAt }) {
    const dir = this.o.dir, file = path.join(dir, asset.name.replace(/(\.\w+)$/, `-${version}$1`)), part = file + '.part';
    fs.mkdirSync(dir, { recursive: true }); for (const f of fs.readdirSync(dir)) if (f !== path.basename(file)) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
    const want = /^sha256:([0-9a-f]{64})$/.exec(asset.digest || '');
    if (asset.size != null && fs.existsSync(file) && fs.statSync(file).size === asset.size && (!want || hash(file) === want[1])) return this.set({ status: 'ready', version, notes, file, checkedAt }), this.state;
    this.set({ status: 'downloading', version, notes, progress: 0, checkedAt });
    const r = await this.o.fetch(asset.browser_download_url, { headers: { 'user-agent': 'DeskPal' } });
    if (!r.ok || !r.body) throw Error(`The download failed (GitHub answered ${r.status}).`);
    const length = +r.headers.get('content-length') || null, size = asset.size ?? length, total = size || 1e8, h = crypto.createHash('sha256'); let got = 0, shown = 0;
    const count = async function* (src) { for await (const c of src) { got += c.length; h.update(c); if (got - shown > total / 50) { shown = got; this.set({ ...this.state, progress: got / total }); } yield c; } }.bind(this);
    await pipeline(Readable.fromWeb(r.body), count, fs.createWriteStream(part));
    if ((size != null && got !== size) || !got || (want && h.digest('hex') !== want[1])) { fs.rmSync(part, { force: true }); throw Error('The download was damaged. DeskPal will try again later.'); }
    fs.renameSync(part, file); this.set({ status: 'ready', version, notes, file, checkedAt }); return this.state;
  }
}
const hash = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

// PowerShell that waits for DeskPal to close, copies the new portable files over the old folder (never deleting anything), and starts it again.
const PORTABLE_PS1 = `param([int]$Wait, [string]$Zip, [string]$Dest, [string]$Work)
try { Wait-Process -Id $Wait -Timeout 30 -ErrorAction SilentlyContinue } catch {}
Remove-Item -LiteralPath $Work -Recurse -Force -ErrorAction SilentlyContinue; New-Item -ItemType Directory -Path $Work | Out-Null
& "$env:SystemRoot\\System32\\tar.exe" -xf $Zip -C $Work
$src = Get-ChildItem -LiteralPath $Work -Directory | Select-Object -First 1
if ($LASTEXITCODE -eq 0 -and $src -and (Test-Path (Join-Path $src.FullName 'DeskPal.exe'))) { robocopy $src.FullName $Dest /E /R:10 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null }
Start-Process -FilePath (Join-Path $Dest 'DeskPal.exe')
Remove-Item -LiteralPath $Work -Recurse -Force -ErrorAction SilentlyContinue
`;

module.exports = { Updater, newer, ASSET, REPO, PORTABLE_PS1 };
