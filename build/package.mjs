// Builds the Windows app folder from the official Electron zip. usage: node package.mjs <electron zip> <out dir>
import fs from 'fs'; import path from 'path'; import { execFileSync } from 'child_process'; import * as asar from '@electron/asar'; import * as RE from 'resedit';
const [zip, out] = process.argv.slice(2), root = path.resolve(import.meta.dirname, '..'), app = path.join(out, 'DeskPal'), stage = path.join(out, 'stage');
fs.rmSync(app, { recursive: true, force: true }); fs.rmSync(stage, { recursive: true, force: true }); fs.mkdirSync(app, { recursive: true });
execFileSync('unzip', ['-q', zip, '-d', app]); fs.rmSync(app + '/resources/default_app.asar', { force: true });
for (const f of fs.readdirSync(app + '/locales')) if (f !== 'en-US.pak') fs.rmSync(app + '/locales/' + f);
fs.cpSync(root + '/src', stage + '/src', { recursive: true }); const { name, productName, version, main } = JSON.parse(fs.readFileSync(root + '/package.json')); fs.writeFileSync(stage + '/package.json', JSON.stringify({ name, productName, version, main }));
for (const d of ['fflate', 'node-unrar-js']) fs.cpSync(root + '/node_modules/' + d, stage + '/node_modules/' + d, { recursive: true });
await asar.createPackage(stage, app + '/resources/app.asar'); fs.rmSync(stage, { recursive: true });
fs.mkdirSync(app + '/resources/bin'); for (const f of ['deskpal-hook.exe', 'deskpal-watch.exe']) fs.copyFileSync(root + '/build/bin/' + f, app + '/resources/bin/' + f);
fs.cpSync(root + '/extension', app + '/resources/extension', { recursive: true });
const exe = RE.NtExecutable.from(fs.readFileSync(app + '/electron.exe')), res = RE.NtExecutableResource.from(exe), ico = RE.Data.IconFile.from(fs.readFileSync(root + '/build/icon.ico'));
const g = RE.Resource.IconGroupEntry.fromEntries(res.entries); RE.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g[0].id, g[0].lang, ico.icons.map(i => i.data));
const vi = RE.Resource.VersionInfo.fromEntries(res.entries)[0]; const v = version.split('.').map(Number); vi.setFileVersion(...v, 0); vi.setProductVersion(...v, 0); vi.setStringValues({ lang: 1033, codepage: 1200 }, { ProductName: 'DeskPal', FileDescription: 'DeskPal', CompanyName: 'DeskPal (personal build)', LegalCopyright: '', OriginalFilename: 'DeskPal.exe', InternalName: 'DeskPal' }); vi.outputToResourceEntries(res.entries);
res.outputResource(exe); fs.writeFileSync(app + '/DeskPal.exe', Buffer.from(exe.generate())); fs.rmSync(app + '/electron.exe'); console.log('ok', app);
