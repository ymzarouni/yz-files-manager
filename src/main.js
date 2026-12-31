'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, nativeImage } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const BOOT_T0 = Date.now();
let AdmZip = null, ftp = null; // lazy: keep first paint fast
const getAdmZip = () => (AdmZip = AdmZip || require('adm-zip'));
const getFtp = () => (ftp = ftp || require('basic-ftp'));
const core = require('./lib/core');
const { CopyQueue, hashFile } = require('./lib/queue');
const winapps = require('./lib/winapps');
const logic = require('./lib/logic');
const { searchTree } = require('./lib/search');
const { migrateSettings } = require('./lib/migrate');

app.setName('YZ Files Manager');
if (process.platform === 'win32') app.setAppUserModelId('com.yz.filesmanager');
try { migrateSettings(app.getPath('userData')); } catch {}

let win = null;
const windows = new Set();
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');
function loadSettings() {
  try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); }
  catch { return { lang: 'en', theme: 'dark', dual: false, view: 'list', showHidden: false, verifyCopy: false, lastPaths: [] }; }
}
/* Settings: debounced + atomic (write temp, rename) so rapid UI changes
   coalesce into one write and a crash/AV quarantine cannot leave a torn
   settings.json. Flushed on quit. */
let pendingSettings = null, settingsTimer = null;
function flushSettings() {
  if (!pendingSettings) return;
  const s = pendingSettings; pendingSettings = null;
  try {
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    const tmp = settingsPath() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
    fs.renameSync(tmp, settingsPath());
  } catch {}
}
function saveSettings(s) {
  pendingSettings = s;
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(flushSettings, 400);
  if (settingsTimer.unref) settingsTimer.unref();
}
app.on('before-quit', flushSettings);

function validPath(p) {
  if (typeof p !== 'string' || !p || p.includes('\0')) throw new Error('Invalid path');
  return p;
}
function entryOf(dir, name, st) {
  return {
    name, path: path.join(dir, name), isDir: st.isDirectory(),
    size: st.isDirectory() ? 0 : st.size, mtime: st.mtimeMs, birthtime: st.birthtimeMs,
    sizeOnDisk: st.isDirectory() ? 0 : (st.blocks ? st.blocks * 512 : 0),
    ext: core.extOf(name), group: core.typeGroup(name, st.isDirectory()),
    hidden: name.startsWith('.'),
  };
}

const queue = new CopyQueue(update => { for (const w of windows) if (!w.isDestroyed()) w.webContents.send('queue:update', update); });
const searchTokens = new Map();
const ftpSessions = new Map(); // id -> {client, host, user}  (password never stored)

function createWindow(startPath) {
  const w = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 560,
    backgroundColor: '#07182b' /* replaced by theme in renderer */, title: 'YZ Files Manager',
    icon: path.join(__dirname, 'renderer', 'assets', 'yz-files-manager-logo.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  windows.add(w);
  w.on('closed', () => { windows.delete(w); if (win === w) win = [...windows][0] || null; });
  if (!win) win = w;
  w.loadFile(path.join(__dirname, 'renderer', 'index.html'),
    startPath ? { query: { path: startPath } } : undefined);
  return w;
}

function pathFromArgv(argv) {
  for (const a of argv.slice(1)) {
    if (typeof a === 'string' && !a.startsWith('-') && fs.existsSync(a)) {
      try { if (fs.statSync(a).isDirectory()) return a; } catch {}
    }
  }
  return null;
}
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    const target = pathFromArgv(argv);
    const w = win && !win.isDestroyed() ? win : createWindow(target);
    if (w.isMinimized()) w.restore();
    w.focus();
    if (target && w === win) w.webContents.send('app:openPath', target);
  });
  app.whenReady().then(() => {
    createWindow(pathFromArgv(process.argv));
    startDriveWatcher();
    console.log('[yz] window created in', Date.now() - BOOT_T0, 'ms');
  });
}
app.on('window-all-closed', () => app.quit());

ipcMain.handle('settings:get', () => loadSettings());
ipcMain.handle('settings:set', (_e, s) => { saveSettings(s); return true; });

ipcMain.handle('sys:places', async () => {
  const t0 = Date.now();
  const home = os.homedir();
  const places = [
    { id: 'home', label: 'Home', path: home },
    { id: 'desktop', label: 'Desktop', path: path.join(home, 'Desktop') },
    { id: 'documents', label: 'Documents', path: path.join(home, 'Documents') },
    { id: 'downloads', label: 'Downloads', path: path.join(home, 'Downloads') },
    { id: 'pictures', label: 'Pictures', path: path.join(home, 'Pictures') },
    { id: 'music', label: 'Music', path: path.join(home, 'Music') },
    { id: 'videos', label: 'Videos', path: path.join(home, 'Videos') },
  ].filter(p => fs.existsSync(p.path));
  // Fast drives only (statfs). Labels/types/WSL/apps load after first paint.
  const fast = await winapps.fastDrives();
  lastDrives = fast;
  return { places, drives: fast.map(d => ({ id: 'drive-' + d.root, label: d.root, path: d.root })),
    home, platform: process.platform, driveDetails: fast, wsl: [],
    timings: { bootMs: Date.now() - BOOT_T0, placesMs: Date.now() - t0 } };
});

/* Drive watcher: cheap letter/statfs poll, diff, push changes (USB in/out). */
let lastDrives = [];
let driveWatcher = null;
function startDriveWatcher() {
  if (driveWatcher) return;
  driveWatcher = setInterval(async () => {
    try {
      const fast = await winapps.fastDrives();
      const diff = logic.diffDrives(
        lastDrives.map(d => ({ root: d.root, total: d.total })),
        fast.map(d => ({ root: d.root, total: d.total })));
      if (diff.added.length || diff.removed.length) {
        lastDrives = fast;
        for (const w of windows) if (!w.isDestroyed()) w.webContents.send('drives:changed', { drives: fast, diff });
      } else lastDrives = fast;
    } catch {}
  }, 2000);
  if (driveWatcher.unref) driveWatcher.unref();
}

/* Folder watcher: renderer registers visible local folders; changes push
   a debounced refresh so drops/external edits appear without F5. */
const fsWatchers = new Map();
ipcMain.handle('fs:watch', (_e, dirs) => {
  const wanted = new Set((Array.isArray(dirs) ? dirs : []).filter(d => typeof d === 'string' && d));
  for (const [dir, w] of fsWatchers) if (!wanted.has(dir)) { try { w.close(); } catch {} fsWatchers.delete(dir); }
  for (const dir of wanted) {
    if (fsWatchers.has(dir)) continue;
    try {
      let timer = null;
      const w = fs.watch(dir, () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          for (const win2 of windows) if (!win2.isDestroyed()) win2.webContents.send('fs:changed', { path: dir });
        }, 350);
      });
      w.on('error', () => { try { w.close(); } catch {} fsWatchers.delete(dir); });
      fsWatchers.set(dir, w);
    } catch {}
  }
  return true;
});

// Streamed directory listing: chunks of entries via 'dir:chunk', resolves with totals.
ipcMain.handle('fs:list', async (event, req) => {
  const unc = logic.normalizeUncPath(validPath(req.path));
  const dir = unc.isUnc ? unc.path : req.path;
  const t0 = Date.now();
  let names;
  try { names = await fsp.readdir(dir); }
  catch (e) {
    // v0.4.5 (photo 30): never a silent empty network listing — explain.
    if (unc.isUnc) throw new Error(unc.hostOnly
      ? 'Cannot list shares on \\' + unc.host + ' (' + (e.code || e.message) + '). ' +
        'Windows may need sign-in first, or add the share directly: \\' + unc.host + '\\ShareName. ' +
        'Use "Open in Explorer" to sign in, then Retry.'
      : 'Cannot open ' + dir + ' (' + (e.code || e.message) + '). ' +
        'Check the share name, sign-in and that the device is reachable, or open it in Explorer first.');
    throw e;
  }
  let sent = 0;
  const CHUNK = 800;
  for (let i = 0; i < names.length; i += CHUNK) {
    const slice = names.slice(i, i + CHUNK);
    const entries = await Promise.all(slice.map(async name => {
      try { return entryOf(dir, name, await fsp.lstat(path.join(dir, name))); }
      catch { return { name, path: path.join(dir, name), isDir: false, size: 0, mtime: 0, ext: core.extOf(name), group: 'file', hidden: name.startsWith('.'), error: true }; }
    }));
    sent += entries.length;
    if (!event.sender.isDestroyed()) event.sender.send('dir:chunk', { requestId: req.requestId, entries });
    // Yield so the UI stays responsive on huge folders.
    await new Promise(r => setImmediate(r));
  }
  return { total: sent, ms: Date.now() - t0, path: dir };
});

ipcMain.handle('fs:stat', async (_e, p) => {
  const st = await fsp.stat(validPath(p));
  return { isDir: st.isDirectory(), size: st.size, mtime: st.mtimeMs, birthtime: st.birthtimeMs };
});
ipcMain.handle('fs:open', async (_e, p) => { const err = await shell.openPath(validPath(p)); return { ok: !err, error: err || null }; });
ipcMain.handle('fs:reveal', (_e, p) => { shell.showItemInFolder(validPath(p)); return true; });
ipcMain.handle('fs:trash', async (_e, paths) => {
  const errors = [];
  for (const p of paths) { try { await shell.trashItem(validPath(p)); } catch (e) { errors.push(p + ': ' + e.message); } }
  return { errors };
});
ipcMain.handle('fs:deletePermanent', async (_e, paths) => {
  const errors = [];
  for (const p of paths) { try { await fsp.rm(validPath(p), { recursive: true, force: false }); } catch (e) { errors.push(p + ': ' + e.message); } }
  return { errors };
});
ipcMain.handle('fs:mkdir', async (_e, p) => { await fsp.mkdir(validPath(p)); return true; });
ipcMain.handle('fs:newFile', async (_e, p) => { await fsp.writeFile(validPath(p), '', { flag: 'wx' }); return true; });
ipcMain.handle('fs:rename', async (_e, from, to) => {
  validPath(from); validPath(to);
  if (fs.existsSync(to)) throw new Error('Target already exists: ' + path.basename(to));
  await fsp.rename(from, to); return true;
});
ipcMain.handle('fs:bulkRename', async (_e, dir, plan) => {
  validPath(dir);
  const collisions = core.renameCollisions(plan);
  if (collisions.length) throw new Error('Duplicate target names: ' + collisions.join(', '));
  const errors = []; let done = 0;
  // Two-phase via temp names so swaps/chains cannot clobber.
  const temps = [];
  for (const item of plan) {
    if (item.from === item.to) continue;
    const tmp = path.join(dir, '.yz-rename-' + Date.now() + '-' + temps.length + '-' + item.from);
    try { await fsp.rename(path.join(dir, item.from), tmp); temps.push({ tmp, to: path.join(dir, item.to) }); }
    catch (e) { errors.push(item.from + ': ' + e.message); }
  }
  for (const t of temps) {
    try {
      if (fs.existsSync(t.to)) throw new Error('Target exists');
      await fsp.rename(t.tmp, t.to); done++;
    } catch (e) { errors.push(path.basename(t.to) + ': ' + e.message); }
  }
  return { done, errors };
});
ipcMain.handle('fs:existsMany', (_e, dir, names) => names.filter(n => fs.existsSync(path.join(validPath(dir), n))));

ipcMain.handle('dialog:pickFolder', async () => {
  const r = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow() || win, { properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});

// Recursive search: parallel, name-only fast path, streamed, cancellable,
// capped, cached per root+query (root mtime invalidation).
const searchCache = new Map();
ipcMain.handle('search:start', async (event, req) => {
  // v0.4.5: This PC search passes every drive root; local search one root.
  const roots = (Array.isArray(req.roots) && req.roots.length ? req.roots : [req.root]).map(validPath);
  const root = roots[0];
  const q = String(req.query || '');
  const opts = { exact: !!req.exact, subfolders: req.subfolders !== false,
    showHidden: !!req.showHidden, cap: 5000 };
  const token = { cancelled: false };
  searchTokens.set(req.requestId, token);
  const send = (ch, data) => { if (!event.sender.isDestroyed()) event.sender.send(ch, data); };
  let rootMtime = 0;
  try { rootMtime = (await fsp.stat(root)).mtimeMs; } catch {}
  const cacheKey = [roots.join(','), q.toLowerCase(), opts.exact, opts.subfolders, opts.showHidden].join('|');
  const cached = searchCache.get(cacheKey);
  if (cached && cached.rootMtime === rootMtime) {
    const t0 = Date.now();
    for (let i = 0; i < cached.entries.length; i += 500)
      send('search:chunk', { requestId: req.requestId, entries: cached.entries.slice(i, i + 500) });
    searchTokens.delete(req.requestId);
    send('search:done', { requestId: req.requestId, found: cached.entries.length,
      capped: cached.capped, cancelled: false, ms: Date.now() - t0, cached: true });
    return true;
  }
  const collected = [];
  // Roots searched in order (selected drive first), streamed, shared
  // cancellation token and shared 5,000 cap across all roots.
  const searchAllRoots = async () => {
    let found = 0, scannedEntries = 0, capped = false; const t0 = Date.now();
    for (const r of roots) {
      if (token.cancelled || found >= opts.cap) break;
      const res = await searchTree(r, q, { ...opts, cap: opts.cap - found, token }, batch => {
        const entries = batch.map(e => ({ ...e, ext: core.extOf(e.name),
          group: core.typeGroup(e.name, e.isDir), hidden: e.name.startsWith('.'),
          sizeOnDisk: 0 }));
        collected.push(...entries);
        send('search:chunk', { requestId: req.requestId, entries });
      });
      found += res.found; scannedEntries += res.scannedEntries; capped = capped || res.capped;
    }
    return { found, capped: capped || found >= opts.cap, cancelled: !!token.cancelled,
      scannedEntries, ms: Date.now() - t0 };
  };
  searchAllRoots().then(r => {
    if (!r.cancelled) {
      if (searchCache.size > 20) searchCache.clear();
      searchCache.set(cacheKey, { rootMtime, entries: collected, capped: r.capped });
    }
    searchTokens.delete(req.requestId);
    send('search:done', { requestId: req.requestId, found: r.found, capped: r.capped,
      cancelled: r.cancelled, ms: r.ms, scannedEntries: r.scannedEntries });
  }).catch(err => {
    searchTokens.delete(req.requestId);
    send('search:done', { requestId: req.requestId, found: collected.length,
      capped: false, cancelled: false, ms: 0, error: String(err && err.message || err) });
  });
  return true;
});
ipcMain.handle('search:cancel', (_e, requestId) => {
  const t = searchTokens.get(requestId); if (t) t.cancelled = true; return true;
});

ipcMain.handle('queue:enqueue', (_e, job) => {
  job.sources = job.sources.map(validPath); job.destDir = validPath(job.destDir);
  if (!['skip', 'overwrite', 'keepBoth'].includes(job.conflict)) job.conflict = 'keepBoth';
  return queue.enqueue(job);
});
ipcMain.handle('queue:control', (_e, id, action) => queue.control(id, action));

// ZIP browse / extract / create (pure JS via adm-zip).
ipcMain.handle('zip:list', (_e, p) => {
  const zip = new (getAdmZip())(validPath(p));
  return zip.getEntries().map(e => ({
    name: e.entryName, isDir: e.isDirectory, size: e.header.size,
    compressedSize: e.header.compressedSize,
    mtime: e.header.time ? new Date(e.header.time).getTime() : 0,
    birthtime: e.header.time ? new Date(e.header.time).getTime() : 0,
  }));
});
ipcMain.handle('zip:extract', async (_e, p, destDir) => {
  validPath(p); validPath(destDir);
  const zip = new (getAdmZip())(p);
  // Zip-slip guard: every entry must resolve inside destDir.
  for (const e of zip.getEntries()) {
    if (!core.isPathInside(path.join(destDir, e.entryName), destDir))
      throw new Error('Unsafe archive entry: ' + e.entryName);
  }
  await fsp.mkdir(destDir, { recursive: true });
  zip.extractAllTo(destDir, false);
  return { entries: zip.getEntries().length };
});
ipcMain.handle('zip:create', async (_e, sources, destZip) => {
  validPath(destZip);
  const zip = new (getAdmZip())();
  for (const s of sources.map(validPath)) {
    const st = await fsp.stat(s);
    if (st.isDirectory()) zip.addLocalFolder(s, path.basename(s));
    else zip.addLocalFile(s);
  }
  await fsp.mkdir(path.dirname(destZip), { recursive: true });
  zip.writeZip(destZip);
  return { ok: true };
});

ipcMain.handle('tools:hash', async (_e, p) => ({ path: p, sha256: await hashFile(validPath(p)) }));

async function collectFiles(root, cap, token) {
  const files = []; const stack = [root];
  while (stack.length && files.length < cap && !(token && token.cancelled)) {
    const dir = stack.pop();
    let names; try { names = await fsp.readdir(dir); } catch { continue; }
    for (const name of names) {
      const full = path.join(dir, name);
      let st; try { st = await fsp.lstat(full); } catch { continue; }
      if (st.isDirectory()) stack.push(full);
      else { files.push({ path: full, name, size: st.size, mtime: st.mtimeMs, birthtime: st.birthtimeMs }); if (files.length >= cap) break; }
    }
    await new Promise(r => setImmediate(r));
  }
  return files;
}

ipcMain.handle('tools:duplicates', async (_e, root) => {
  const files = await collectFiles(validPath(root), 20000, null);
  const candidates = core.duplicateCandidates(files);
  const hashed = [];
  for (const { group } of candidates)
    for (const f of group) { try { hashed.push({ ...f, hash: await hashFile(f.path) }); } catch {} }
  const groups = core.duplicateGroups(hashed);
  return { scanned: files.length, groups: groups.map(g => ({ size: g[0].size, files: g.map(f => f.path) })) };
});

async function subtreeSize(p, budget) {
  let total = 0, count = 0;
  const stack = [p];
  while (stack.length && count < budget) {
    const dir = stack.pop();
    let names; try { names = await fsp.readdir(dir); } catch { continue; }
    for (const name of names) {
      const full = path.join(dir, name);
      let st; try { st = await fsp.lstat(full); } catch { continue; }
      count++;
      if (st.isDirectory()) stack.push(full); else total += st.size;
    }
  }
  return { total, count, capped: count >= budget };
}

ipcMain.handle('tools:diskUsage', async (_e, root) => {
  validPath(root);
  const names = await fsp.readdir(root);
  const rows = [];
  for (const name of names) {
    const full = path.join(root, name);
    let st; try { st = await fsp.lstat(full); } catch { continue; }
    if (st.isDirectory()) {
      const s = await subtreeSize(full, 100000);
      rows.push({ name, path: full, isDir: true, size: s.total, count: s.count, capped: s.capped });
    } else rows.push({ name, path: full, isDir: false, size: st.size, count: 1 });
  }
  rows.sort((a, b) => b.size - a.size);
  return { rows, total: rows.reduce((a, r) => a + r.size, 0) };
});
ipcMain.handle('tools:folderSize', async (_e, p) => subtreeSize(validPath(p), 200000));

// Preview payloads, size-capped.
ipcMain.handle('preview:read', async (_e, p) => {
  validPath(p);
  const st = await fsp.stat(p);
  const group = core.typeGroup(path.basename(p), st.isDirectory());
  const base = { path: p, name: path.basename(p) || p, size: st.size, mtime: st.mtimeMs,
    birthtime: st.birthtimeMs, group, isDir: st.isDirectory(),
    readOnly: !(st.mode & 0o200), hidden: path.basename(p).startsWith('.') };
  if (st.isDirectory()) {
    const s2 = await subtreeSize(p, 200000);
    return { ...base, kind: 'folder', totalSize: s2.total, itemCount: s2.count, capped: s2.capped };
  }
  if (group === 'image' && st.size <= 25 * 1024 * 1024) {
    const ext = core.extOf(p) === 'jpg' ? 'jpeg' : core.extOf(p);
    const data = await fsp.readFile(p);
    return { ...base, kind: 'image', dataUrl: `data:image/${ext};base64,` + data.toString('base64') };
  }
  if ((group === 'text' || group === 'code') && st.size <= 2 * 1024 * 1024) {
    const buf = await fsp.readFile(p);
    return { ...base, kind: 'text', text: buf.slice(0, 512 * 1024).toString('utf8'), truncated: st.size > 512 * 1024 };
  }
  if (core.extOf(p) === 'pdf') return { ...base, kind: 'pdf', fileUrl: 'file:///' + p.replace(/\\/g, '/').replace(/^\//, '') };
  if (['psd', 'psb'].includes(core.extOf(p))) {
    // Header-only parse (26 bytes); info always returned even if invalid.
    let psd = null;
    try {
      const fh = await fsp.open(p, 'r');
      try { const buf = Buffer.alloc(26); await fh.read(buf, 0, 26, 0); psd = logic.parsePsdHeader(buf); }
      finally { await fh.close(); }
    } catch {}
    return { ...base, kind: 'psd', psd };
  }
  return { ...base, kind: 'info' };
});

// Lazy image thumbnails for icon views (capped, resized in main).
ipcMain.handle('thumb:read', async (_e, p) => {
  validPath(p);
  const group = core.typeGroup(path.basename(p), false);
  if (group !== 'image') return null;
  const st = await fsp.stat(p);
  if (st.size > 30 * 1024 * 1024) return null;
  try {
    const img = nativeImage.createFromPath(p);
    if (img.isEmpty()) return null;
    const { width, height } = img.getSize();
    const scale = Math.min(1, 256 / Math.max(width, height, 1));
    const thumb = scale < 1 ? img.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }) : img;
    return thumb.toDataURL();
  } catch { return null; }
});

// Drag OUT to Explorer / other apps (Alt+drag in renderer; internal drag is HTML5).
ipcMain.on('drag:start', (event, paths) => {
  try {
    const files = (Array.isArray(paths) ? paths : [paths]).map(validPath);
    if (!files.length) return;
    let icon = nativeImage.createFromPath(path.join(__dirname, 'renderer', 'assets', 'yz-files-manager-logo.png'));
    if (!icon.isEmpty()) icon = icon.resize({ width: 64, height: 64 });
    event.sender.startDrag({ file: files[0], files, icon });
  } catch {}
});

// FTP — password is used for connect only, never stored or logged.
ipcMain.handle('ftp:connect', async (_e, cfg) => {
  // v0.4.5 (photo 29): normalize ftp://, ftp:host, user@host, host:port
  // in main too (defense in depth); friendly errors, password never echoed.
  const parsed = logic.parseFtpInput(cfg.host, cfg.port, cfg.path);
  if (parsed.error) throw new Error('Enter a valid FTP host, e.g. ftp.example.com or ftp://ftp.example.com:21/path');
  const client = new (getFtp()).Client(30000);
  try {
    await client.access({
      host: parsed.host, port: parsed.port,
      user: String(cfg.user || parsed.user || 'anonymous'), password: String(cfg.password || ''),
      secure: false, // plaintext FTP — LAN only; UI warns about this
    });
  } catch (e) {
    const msg = String(e && e.message || e);
    if (/ENOTFOUND|EAI_AGAIN/.test(msg)) throw new Error('FTP host not found: ' + parsed.host + ' — check the host name (no ftp: prefix needed).');
    if (/ECONNREFUSED/.test(msg)) throw new Error('FTP connection refused by ' + parsed.host + ':' + parsed.port + ' — check the port and that FTP is enabled.');
    if (/ETIMEDOUT|timeout/i.test(msg)) throw new Error('FTP connection timed out: ' + parsed.host + ':' + parsed.port + ' — device unreachable or port blocked.');
    if (/530|login|auth/i.test(msg)) throw new Error('FTP login failed for ' + parsed.host + ' — check user name and password.');
    throw new Error('FTP connect failed (' + parsed.host + '): ' + msg.slice(0, 200));
  }
  const id = 'ftp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  ftpSessions.set(id, { client, host: parsed.host, user: String(cfg.user || parsed.user || 'anonymous') });
  return { sessionId: id };
});
function ftpSession(id) {
  const s = ftpSessions.get(id);
  if (!s) throw new Error('FTP session closed — reconnect');
  return s;
}
ipcMain.handle('ftp:list', async (_e, id, remotePath) => {
  const { client } = ftpSession(id);
  const list = await client.list(remotePath || '/');
  return list.map(f => ({
    name: f.name, isDir: f.isDirectory, size: f.size || 0,
    mtime: f.modifiedAt ? new Date(f.modifiedAt).getTime() : 0,
    ext: core.extOf(f.name), group: core.typeGroup(f.name, f.isDirectory),
    path: (remotePath === '/' ? '' : remotePath.replace(/\/$/, '')) + '/' + f.name,
  }));
});
ipcMain.handle('ftp:download', async (event, id, remotePath, localDir) => {
  const { client } = ftpSession(id);
  validPath(localDir);
  const local = path.join(localDir, path.posix.basename(remotePath));
  client.trackProgress(info => {
    if (!event.sender.isDestroyed()) event.sender.send('ftp:progress', { name: info.name, bytes: info.bytes, bytesOverall: info.bytesOverall });
  });
  try { await client.downloadTo(local, remotePath); }
  finally { client.trackProgress(); }
  return { local };
});
ipcMain.handle('ftp:upload', async (event, id, localPath, remoteDir) => {
  const { client } = ftpSession(id);
  validPath(localPath);
  client.trackProgress(info => {
    if (!event.sender.isDestroyed()) event.sender.send('ftp:progress', { name: info.name, bytes: info.bytes, bytesOverall: info.bytesOverall });
  });
  try {
    await client.cd(remoteDir || '/');
    await client.uploadFrom(localPath, path.basename(localPath));
  } finally { client.trackProgress(); }
  return true;
});
ipcMain.handle('ftp:mkdir', async (_e, id, remotePath) => { await ftpSession(id).client.ensureDir(remotePath); return true; });
ipcMain.handle('ftp:rename', async (_e, id, from, to) => { await ftpSession(id).client.rename(from, to); return true; });
ipcMain.handle('ftp:delete', async (_e, id, remotePath, isDir) => {
  const { client } = ftpSession(id);
  if (isDir) await client.removeDir(remotePath); else await client.remove(remotePath);
  return true;
});
ipcMain.handle('ftp:disconnect', (_e, id) => {
  const s = ftpSessions.get(id);
  if (s) { try { s.client.close(); } catch {} ftpSessions.delete(id); }
  return true;
});


/* ---------- v0.3: Windows integration ---------- */
ipcMain.handle('apps:detect', async () => {
  const apps = await winapps.detectApps();
  return apps.map(a => ({ id: a.id, name: a.name })); // exe paths stay in main
});
ipcMain.handle('apps:run', async (_e, req) => {
  const paths = (req.paths || []).map(validPath);
  const destDir = req.destDir ? validPath(req.destDir) : null;
  return winapps.runApp(String(req.appId), String(req.action), paths, destDir);
});
ipcMain.handle('shell:verb', async (_e, verbId, p) => winapps.shellVerb(String(verbId), validPath(p)));
ipcMain.handle('shell:shortcut', async (_e, target, destDir, name) =>
  winapps.createShortcut(validPath(target), validPath(destDir), name ? String(name) : null, shell));
ipcMain.handle('shell:openWindow', (_e, p) => { createWindow(validPath(p)); return true; });
ipcMain.handle('shell:tool', (_e, tool) => winapps.openSystemTool(String(tool), shell));
ipcMain.handle('shell:mailto', async (_e, subject, body) => {
  const url = 'mailto:?subject=' + encodeURIComponent(String(subject || '').slice(0, 200)) +
    '&body=' + encodeURIComponent(String(body || '').slice(0, 4000));
  await shell.openExternal(url);
  return true;
});
ipcMain.handle('sys:drives', async () => winapps.driveInfo());
ipcMain.handle('sys:driveDetails', async (_e, reason) => {
  // v0.4.2: reason must name an explicit user action or no process spawns.
  const details = await winapps.driveDetails(String(reason || ''));
  return logic.mergeDriveDetails(lastDrives.length ? lastDrives : await winapps.fastDrives(), details);
});
ipcMain.handle('sys:driveBitLocker', async (_e, root) => winapps.driveBitLocker(validPath(root)));
ipcMain.handle('shell:ejectDrive', async (_e, root) => {
  validPath(root);
  const r = await winapps.ejectDrive(root);
  if (r && r.ok) {
    winapps.forgetDrive(root);
    lastDrives = logic.removeDrive(lastDrives, root);
    for (const w of windows) if (!w.isDestroyed())
      w.webContents.send('drives:changed', { drives: lastDrives, diff: { added: [], removed: [logic.driveLetter(root)] } });
  }
  return r;
});
ipcMain.handle('shell:terminal', async (_e, kind, dir) =>
  winapps.openTerminal(String(kind || 'terminal'), dir ? validPath(dir) : os.homedir(), os.homedir()));
ipcMain.handle('shell:formatDrive', async (_e, root) => winapps.formatDrive(validPath(root)));
ipcMain.handle('shell:openExternal', async (_e, url) => {
  const u = String(url || '');
  const allowed = /^ms-settings:[a-z-]+$/i.test(u) ||
    logic.AV_REPORT_LINKS.some(l => l.url === u) || u === logic.WSL_DOCS_URL;
  if (!allowed) throw new Error('External URL not allowed');
  await shell.openExternal(u);
  return true;
});
// v0.4.1: status is one cached read-only query; enable/restore only
// generate .reg files in Downloads for the user to apply themselves.
ipcMain.handle('defaultManager:status', async (_e, force) =>
  winapps.defaultManagerStatus(app.getPath('exe'), !!force));
ipcMain.handle('defaultManager:enable', async (_e, backup) =>
  winapps.generateDefaultManagerRegFiles(app.getPath('exe'), app.getPath('downloads'), backup || null));
ipcMain.handle('defaultManager:restore', async (_e, backup) =>
  winapps.generateRestoreRegFile(app.getPath('downloads'), backup || {}));
ipcMain.handle('dialog:pickFile', async (_e, filters) => {
  const r = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow() || win,
    { properties: ['openFile'], filters: Array.isArray(filters) ? filters : undefined });
  return r.canceled ? null : r.filePaths[0];
});
/* Custom icons: chosen image copied into userData/icons, served as data URL. */
ipcMain.handle('icons:import', async (_e, sourcePath) => {
  validPath(sourcePath);
  const ext = path.extname(sourcePath).toLowerCase();
  if (!['.ico', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'].includes(ext))
    throw new Error('Unsupported icon image type: ' + ext);
  const st = await fsp.stat(sourcePath);
  if (st.size > 5 * 1024 * 1024) throw new Error('Icon image too large (max 5 MB)');
  const dir = path.join(app.getPath('userData'), 'icons');
  await fsp.mkdir(dir, { recursive: true });
  const name = 'icon-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7) + ext;
  const dest = path.join(dir, name);
  await fsp.copyFile(sourcePath, dest);
  return { stored: name, path: dest };
});
ipcMain.handle('icons:read', async (_e, stored) => {
  const name = path.basename(String(stored || ''));
  if (!name || name !== stored) return null;
  const p = path.join(app.getPath('userData'), 'icons', name);
  try {
    const img = nativeImage.createFromPath(p);
    if (!img.isEmpty()) {
      const { width, height } = img.getSize();
      const scale = Math.min(1, 128 / Math.max(width, height, 1));
      const out = scale < 1 ? img.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }) : img;
      return out.toDataURL();
    }
    // .ico may not decode via nativeImage on all builds; serve raw bytes.
    const data = await fsp.readFile(p);
    if (data.length > 2 * 1024 * 1024) return null;
    return 'data:image/x-icon;base64,' + data.toString('base64');
  } catch { return null; }
});
ipcMain.handle('icons:applyExplorer', async (_e, folder, stored) => {
  validPath(folder);
  const iconPath = path.join(app.getPath('userData'), 'icons', path.basename(String(stored || '')));
  return winapps.applyFolderIconExplorer(folder, iconPath);
});
ipcMain.handle('icons:removeExplorer', async (_e, folder) => winapps.removeFolderIconExplorer(validPath(folder)));
ipcMain.handle('sys:timings', () => ({ bootMs: Date.now() - BOOT_T0 }));
ipcMain.handle('sys:wsl', async (_e, reason) => winapps.wslDistros(String(reason || '')));

// Gallery: recursive images under a root (Pictures), capped.
ipcMain.handle('fs:gallery', async (_e, root) => {
  validPath(root);
  const files = await collectFiles(root, 4000, null);
  return files
    .filter(f => core.typeGroup(f.name, false) === 'image')
    .slice(0, 2000)
    .map(f => ({ name: f.name, path: f.path, isDir: false, size: f.size,
      mtime: f.mtime || 0, birthtime: f.birthtime || 0, ext: core.extOf(f.name), group: 'image', hidden: false }));
});

// Media metadata that is cheap: image dimensions. Duration is not faked.
ipcMain.handle('media:meta', async (_e, p) => {
  validPath(p);
  const group = core.typeGroup(path.basename(p), false);
  if (['psd', 'psb'].includes(core.extOf(p))) {
    try {
      const fh = await fsp.open(p, 'r');
      try { const buf = Buffer.alloc(26); await fh.read(buf, 0, 26, 0);
        const psd = logic.parsePsdHeader(buf); if (psd) return psd; }
      finally { await fh.close(); }
    } catch {}
    return {};
  }
  if (group === 'image') {
    try {
      const img = nativeImage.createFromPath(p);
      if (!img.isEmpty()) { const { width, height } = img.getSize(); return { width, height }; }
    } catch {}
  }
  return {};
});
