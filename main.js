const { app, BrowserWindow, ipcMain, safeStorage, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const API = 'https://generativelanguage.googleapis.com/v1beta';

const dataDir = () => app.getPath('userData');
const dataFile = () => path.join(dataDir(), 'data.json');
const keyFile = () => path.join(dataDir(), 'gemini.key');

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function writeAtomic(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, contents);
  fs.renameSync(tmp, file);
}

// ---- API key: encrypted with the macOS Keychain via safeStorage when available
function loadKey() {
  try {
    const buf = fs.readFileSync(keyFile());
    if (buf.subarray(0, 6).toString() === 'plain:') return buf.subarray(6).toString();
    return safeStorage.decryptString(buf);
  } catch { return null; }
}

function saveKey(key) {
  if (!key) { try { fs.unlinkSync(keyFile()); } catch {} return; }
  const buf = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(key)
    : Buffer.from('plain:' + key);
  writeAtomic(keyFile(), buf);
}

// ---- Gemini
async function gemini(pathPart, { method = 'GET', body, key } = {}) {
  const apiKey = key || loadKey();
  if (!apiKey) return { ok: false, status: 0, error: 'No API key saved.' };
  for (let attempt = 0; attempt < 3; attempt++) {
    let res;
    try {
      res = await fetch(`${API}/${pathPart}`, {
        method,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(180000),
      });
    } catch (err) {
      if (attempt < 2) { await sleep(1500); continue; }
      return { ok: false, status: 0, error: 'Network error: ' + err.message };
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    if (res.ok) return { ok: true, status: res.status, data: json };
    // 500/503 = overloaded, worth one or two quiet retries. 429 = quota, don't hammer it.
    if ((res.status === 500 || res.status === 503) && attempt < 2) { await sleep(2500 * (attempt + 1)); continue; }
    return { ok: false, status: res.status, error: json?.error?.message || text.slice(0, 300) };
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

ipcMain.handle('key:get', () => !!loadKey());
ipcMain.handle('key:set', (_e, key) => { saveKey(key); return true; });
ipcMain.handle('gemini:models', (_e, key) => gemini('models?pageSize=200', { key }));
ipcMain.handle('gemini:generate', (_e, model, body) =>
  gemini(`models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', body }));

ipcMain.handle('data:load', () => readJSON(dataFile(), null));
ipcMain.handle('data:save', (_e, data) => { writeAtomic(dataFile(), JSON.stringify(data, null, 1)); return true; });
ipcMain.handle('badge:set', (_e, n) => { app.dock?.setBadge(n > 0 ? String(n) : ''); });
ipcMain.handle('open:external', (_e, url) => {
  if (/^https:\/\//.test(url)) shell.openExternal(url);
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1000,
    height: 760,
    minWidth: 640,
    minHeight: 480,
    backgroundColor: '#2c2c2c',
    title: 'Calculus SR',
    titleBarStyle: 'default',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.removeMenu?.();
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.setName('Calculus SR');
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
