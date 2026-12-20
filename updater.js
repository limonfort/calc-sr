// Auto-update from GitHub Releases (limonfort/calc-sr).
//
// Windows: electron-updater (NSIS installer + latest.yml), the standard path.
// macOS:   Squirrel.Mac refuses unsigned apps, so we do it ourselves: read the latest
//          release, download the zip for this CPU, unpack it next to the running app,
//          and swap the bundle once the app has quit.
//
// The renderer is told about progress via 'update:status' and decides when to restart
// (never in the middle of a study session).

const { app, ipcMain } = require('electron');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const VERSION = require('./package.json').version;
const OWNER = 'limonfort';
const REPO = 'calc-sr';

let win = null;
let status = { state: 'idle', current: VERSION };
let macReady = null; // { version, newApp }

function send(patch) {
  status = { ...status, ...patch };
  win?.webContents.send('update:status', status);
}

function newer(a, b) {
  const pa = a.split('.').map(Number); const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return true;
    if ((pa[i] || 0) < (pb[i] || 0)) return false;
  }
  return false;
}

const run = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, (err, out) => (err ? rej(err) : res(out))));

function appBundlePath() {
  // .../Calculus SR.app/Contents/MacOS/Calculus SR -> .../Calculus SR.app
  return path.resolve(process.execPath, '..', '..', '..');
}

async function checkMac() {
  const bundle = appBundlePath();
  if (bundle.includes('AppTranslocation')) {
    return send({ state: 'error', error: 'Move Calculus SR to Applications to get updates.' });
  }
  const res = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'calculus-sr-updater' },
  });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  const rel = await res.json();
  const latest = String(rel.tag_name || '').replace(/^v/, '');
  if (!latest || !newer(latest, VERSION)) return send({ state: 'current' });

  const asset = (rel.assets || []).find((a) => a.name === `Calculus-SR-mac-${process.arch}.zip`);
  if (!asset) return send({ state: 'current' }); // release still uploading; try next launch

  send({ state: 'downloading', version: latest, progress: 0 });
  const dir = path.join(app.getPath('temp'), `calc-sr-update-${latest}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const zip = path.join(dir, 'update.zip');

  const dl = await fetch(asset.browser_download_url, { headers: { 'User-Agent': 'calculus-sr-updater' } });
  if (!dl.ok || !dl.body) throw new Error(`Download failed (${dl.status})`);
  const total = Number(dl.headers.get('content-length')) || asset.size || 0;
  const out = fs.createWriteStream(zip);
  let got = 0; let lastSent = 0;
  for await (const chunk of dl.body) {
    out.write(chunk);
    got += chunk.length;
    if (total && Date.now() - lastSent > 250) { lastSent = Date.now(); send({ progress: got / total }); }
  }
  await new Promise((r) => out.end(r));

  await run('/usr/bin/ditto', ['-x', '-k', zip, dir]);
  const newApp = path.join(dir, 'Calculus SR.app');
  if (!fs.existsSync(newApp)) throw new Error('Update archive is missing the app.');
  await run('/usr/bin/xattr', ['-cr', newApp]).catch(() => {});

  macReady = { version: latest, newApp };
  send({ state: 'ready', version: latest, progress: 1 });
}

function installMac(relaunch) {
  if (!macReady) return false;
  const bundle = appBundlePath();
  try { fs.accessSync(path.dirname(bundle), fs.constants.W_OK); } catch {
    send({ state: 'error', error: `Can't write to ${path.dirname(bundle)}.` });
    return false;
  }
  const q = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
  const script = [
    `while kill -0 ${process.pid} 2>/dev/null; do sleep 0.2; done`,
    `rm -rf ${q(bundle)}`,
    `/usr/bin/ditto ${q(macReady.newApp)} ${q(bundle)}`,
    `/usr/bin/xattr -cr ${q(bundle)} 2>/dev/null`,
    relaunch ? `/usr/bin/open ${q(bundle)}` : 'true',
  ].join(' && ');
  spawn('/bin/bash', ['-c', script], { detached: true, stdio: 'ignore' }).unref();
  macReady = null;
  return true;
}

function setupWindows() {
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', (i) => send({ state: 'downloading', version: i.version, progress: 0 }));
  autoUpdater.on('download-progress', (p) => send({ progress: (p.percent || 0) / 100 }));
  autoUpdater.on('update-downloaded', (i) => send({ state: 'ready', version: i.version, progress: 1 }));
  autoUpdater.on('update-not-available', () => send({ state: 'current' }));
  autoUpdater.on('error', (e) => send({ state: 'error', error: e?.message || String(e) }));
  autoUpdater.checkForUpdates().catch((e) => send({ state: 'error', error: e.message }));
  return autoUpdater;
}

function init(window) {
  win = window;
  ipcMain.handle('app:version', () => VERSION);
  ipcMain.handle('update:status', () => status);

  if (!app.isPackaged) return;

  let winUpdater = null;
  ipcMain.handle('update:install', () => {
    if (process.platform === 'win32') { winUpdater?.quitAndInstall(true, true); return true; }
    if (installMac(true)) { app.quit(); return true; }
    return false;
  });
  // If you quit before it restarted on its own, still apply the update on the way out.
  app.on('will-quit', () => { if (process.platform === 'darwin' && macReady) installMac(false); });

  const check = () => {
    if (process.platform === 'win32') winUpdater = winUpdater ? (winUpdater.checkForUpdates().catch(() => {}), winUpdater) : setupWindows();
    else if (process.platform === 'darwin') checkMac().catch((e) => send({ state: 'error', error: e.message }));
  };
  win.webContents.once('did-finish-load', check);
  // Long-running sessions: look again every 6 hours.
  setInterval(() => { if (status.state !== 'downloading' && status.state !== 'ready') check(); }, 6 * 3600 * 1000);
}

module.exports = { init };
