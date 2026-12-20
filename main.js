const { app, BrowserWindow, ipcMain, safeStorage, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const updater = require('./updater');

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

// ---- API key
// macOS: a Keychain item written through /usr/bin/security. Its access list names that
// Apple-signed tool, not this app, so unsigned auto-updates don't trigger Keychain prompts.
// Windows: safeStorage (DPAPI, tied to your Windows account) in a file.
const KC = ['-s', 'Calculus SR Gemini key', '-a', 'gemini'];
let cachedKey;

function keychainGet() {
  try {
    return execFileSync('/usr/bin/security', ['find-generic-password', ...KC, '-w'], { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString().trim() || null;
  } catch { return null; }
}

function keychainSet(key) {
  try { execFileSync('/usr/bin/security', ['delete-generic-password', ...KC], { stdio: 'ignore' }); } catch {}
  if (key) execFileSync('/usr/bin/security', ['add-generic-password', ...KC, '-w', key], { stdio: 'ignore' });
}

function loadFileKey() {
  try {
    const buf = fs.readFileSync(keyFile());
    if (buf.subarray(0, 6).toString() === 'plain:') return buf.subarray(6).toString();
    return safeStorage.decryptString(buf);
  } catch { return null; }
}

function loadKey() {
  if (cachedKey !== undefined) return cachedKey;
  if (process.platform === 'darwin') {
    cachedKey = keychainGet();
    if (!cachedKey && fs.existsSync(keyFile())) {
      // One-time move from the old safeStorage file.
      const old = loadFileKey();
      if (old) { try { keychainSet(old); cachedKey = old; } catch {} }
      try { fs.unlinkSync(keyFile()); } catch {}
    }
  } else {
    cachedKey = loadFileKey();
  }
  return cachedKey;
}

function saveKey(key) {
  cachedKey = key || null;
  if (process.platform === 'darwin') {
    keychainSet(key);
    try { fs.unlinkSync(keyFile()); } catch {}
    return;
  }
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
  updater.init(win);
}

app.setName('Calculus SR');
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
