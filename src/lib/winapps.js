'use strict';
/* Windows integration: detected installed apps, shell verbs, drives, WSL.
   All process execution uses execFile/spawn with argument arrays — paths are
   never interpolated into shell strings. Remaining PowerShell (explicit
   click only: shell verbs, drive/BitLocker details, admin terminal runas)
   receives plain-text -Command scripts with paths as JSON data — no
   encoded commands and no execution-policy flags anywhere (v0.4.6).
   Manage/Recycle Bin/system tools and non-admin terminals use the Windows
   shell / direct visible spawn, with no PowerShell middleman. */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { execFile, spawn } = require('child_process');
const logic = require('./logic');

const IS_WIN = process.platform === 'win32';

/* v0.4.2 spawn guard: EVERY child process goes through here with a reason
   tag naming the explicit user action that caused it. Background, idle,
   timer, watcher, startup and navigation code paths must never call these.
   Each spawn is logged to the console as [yz-spawn] <reason> <file>. */
const SPAWN_REASONS = new Set(['run-detected-app','shell-verb-click',
  'drive-details-explicit','bitlocker-details-pane','default-status-options-open',
  'default-reg-capture-click','folder-icon-explorer-click','wsl-linux-click','system-tool-click',
  'terminal-click','terminal-admin-click']);
function guardReason(reason) {
  if (!SPAWN_REASONS.has(reason)) throw new Error('Spawn blocked: no explicit user-action reason (' + reason + ')');
  return reason;
}
function execFileP(reason, file, args, opts = {}) {
  guardReason(reason);
  console.log('[yz-spawn]', reason, path.basename(String(file)));
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: opts.timeout || 15000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err && !opts.allowFail) { err.stdout = stdout; err.stderr = stderr; reject(err); }
        else resolve({ stdout: String(stdout || ''), stderr: String(stderr || ''), code: err ? (err.code || 1) : 0 });
      });
  });
}
function spawnDetached(reason, file, args, cwd, visible = false) {
  guardReason(reason);
  console.log('[yz-spawn]', reason, path.basename(String(file)));
  // windowsHide by default: no conhost flashes / process storms. Only an
  // explicitly requested terminal window is shown.
  const child = spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: !visible,
    cwd: cwd && fs.existsSync(cwd) ? cwd : undefined });
  child.on('error', e => console.log('[yz-spawn] failed', reason, path.basename(String(file)), e.message));
  child.unref();
  return child;
}
function powershell(reason, script, timeout = 20000) {
  // Plain-text -Command (v0.4.6): readable in any process audit, unlike
  // base64-encoded commands, which behaviour engines rightly distrust.
  return execFileP(reason, 'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    { timeout, allowFail: true });
}
/* Visible console/GUI spawn with honest failure: resolves ok once the
   child has spawned and survived a short grace window; an immediate
   error/non-zero exit (e.g. broken wt.exe alias) resolves not-ok so the
   caller can fall back. windowsHide:false is what allocates the console
   window for cmd/PowerShell (v0.4.4 hid it; v0.4.5 used PowerShell). */
function spawnVisible(reason, file, args, cwd) {
  guardReason(reason);
  console.log('[yz-spawn]', reason, path.basename(String(file)));
  return new Promise(resolve => {
    let child;
    try {
      child = spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: false,
        cwd: cwd && fs.existsSync(cwd) ? cwd : undefined });
    } catch (e) { resolve({ ok: false, detail: e.message }); return; }
    let settled = false;
    const done = r => { if (!settled) { settled = true; resolve(r); } };
    child.on('error', e => done({ ok: false, detail: e.message }));
    child.on('exit', code => { if (code) done({ ok: false, detail: 'exit code ' + code }); });
    setTimeout(() => { try { child.unref(); } catch {} done({ ok: true }); }, 700);
  });
}
const psJson = obj => JSON.stringify(obj).replace(/'/g, "''");

/* ---------- installed-app detection (cached) ---------- */
let appsCache = null;
const APP_DEFS = [
  { id: 'vlc', name: 'VLC media player', exeNames: ['vlc.exe'],
    relPaths: ['VideoLAN\\VLC\\vlc.exe'] },
  { id: 'winrar', name: 'WinRAR', exeNames: ['WinRAR.exe'],
    relPaths: ['WinRAR\\WinRAR.exe'] },
  { id: 'sevenzip', name: '7-Zip', exeNames: ['7z.exe'],
    relPaths: ['7-Zip\\7z.exe'] },
  { id: 'vscode', name: 'Visual Studio Code', exeNames: ['Code.exe'],
    relPaths: ['Microsoft VS Code\\Code.exe'], localRelPaths: ['Programs\\Microsoft VS Code\\Code.exe'] },
  { id: 'notepadpp', name: 'Notepad++', exeNames: ['notepad++.exe'],
    relPaths: ['Notepad++\\notepad++.exe'] },
  { id: 'gitbash', name: 'Git Bash', exeNames: ['git-bash.exe'],
    relPaths: ['Git\\git-bash.exe'] },
  { id: 'gitgui', name: 'Git GUI', exeNames: ['git-gui.exe'],
    relPaths: ['Git\\cmd\\git-gui.exe', 'Git\\mingw64\\libexec\\git-core\\git-gui.exe'] },
  { id: 'bitdefender', name: 'Bitdefender', exeNames: ['bdc.exe'],
    relPaths: ['Bitdefender\\Bitdefender Security\\bdc.exe', 'Bitdefender\\Bitdefender 2024\\bdc.exe'] },
  { id: 'defender', name: 'Microsoft Defender', exeNames: ['MpCmdRun.exe'],
    relPaths: ['Windows Defender\\MpCmdRun.exe'] },
  { id: 'terminal', name: 'Windows Terminal', exeNames: ['wt.exe'], pathOnly: true },
];
function findOnPathSync(exeName) {
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const p = path.join(dir.replace(/^"|"$/g, ''), exeName);
    if (fs.existsSync(p)) return p;
  }
  return null;
}
async function detectApps(force = false) {
  if (appsCache && !force) return appsCache;
  if (!IS_WIN) { appsCache = []; return appsCache; }
  // v0.4.1: pure filesystem checks. v0.4.0 spawned reg.exe (App Paths, up to
  // 2 per app) + where.exe for every candidate at idle — a process storm
  // that behaviour-based antivirus rightly dislikes. Standard install
  // folders + PATH cover the same apps with zero child processes.
  const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean);
  const local = process.env.LOCALAPPDATA || '';
  const found = [];
  for (const def of APP_DEFS) {
    let exe = null;
    if (!def.pathOnly) {
      for (const root of roots) for (const rel of def.relPaths || []) {
        const cand = path.join(root, rel);
        if (!exe && fs.existsSync(cand)) exe = cand;
      }
      for (const rel of def.localRelPaths || []) {
        const cand = path.join(local, rel);
        if (!exe && local && fs.existsSync(cand)) exe = cand;
      }
    }
    if (!exe) for (const name of def.exeNames) { exe = findOnPathSync(name); if (exe) break; }
    if (!exe && def.id === 'defender') {
      try {
        const base = path.join(process.env.ProgramData || 'C:\\ProgramData',
          'Microsoft', 'Windows Defender', 'Platform');
        const vers = (await fsp.readdir(base)).sort().reverse();
        for (const v of vers) {
          const cand = path.join(base, v, 'MpCmdRun.exe');
          if (fs.existsSync(cand)) { exe = cand; break; }
        }
      } catch {}
    }
    if (exe) found.push({ id: def.id, name: def.name, exe });
  }
  const sys32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  if (fs.existsSync(path.join(sys32, 'WindowsPowerShell', 'v1.0', 'powershell.exe')))
    found.push({ id: 'powershell', name: 'PowerShell', exe: path.join(sys32, 'WindowsPowerShell', 'v1.0', 'powershell.exe') });
  if (fs.existsSync(path.join(sys32, 'cmd.exe')))
    found.push({ id: 'cmd', name: 'Command Prompt', exe: path.join(sys32, 'cmd.exe') });
  appsCache = found;
  return found;
}
async function runApp(appId, action, paths, destDir) {
  const apps = await detectApps();
  const app = apps.find(a => a.id === appId);
  if (!app) throw new Error('App not detected on this PC: ' + appId);
  for (const p of paths) if (!fs.existsSync(p)) throw new Error('Path does not exist: ' + p);
  const cmd = logic.appCommand(appId, action, app.exe, paths, destDir);
  if (!cmd) throw new Error('Unsupported action: ' + appId + ':' + action);
  if (!cmd.wait) { // GUI apps must spawn visible (windowsHide hides them)
    spawnDetached('run-detected-app', cmd.file, cmd.args, cmd.cwd, true); return { ok: true, launched: app.name }; }
  const r = await execFileP('run-detected-app', cmd.file, cmd.args, { timeout: 10 * 60 * 1000, allowFail: true });
  return { ok: r.code === 0, code: r.code, stdout: r.stdout.slice(-4000), stderr: r.stderr.slice(-2000), app: app.name };
}

/* ---------- shell verbs (native dialogs) ---------- */
// Allowlist: our id -> Explorer verb names tried in order. Verbs are
// locale-dependent in Windows; failure is reported honestly to the renderer,
// which falls back to YZ Files Manager's own dialog / Properties.
const SHELL_VERBS = {
  properties: ['properties'],
  share: ['share', 'Share', 'giveaccessto'],
  restorePrevious: ['restorepreviousversions', 'previousversions', 'Restore previous versions'],
  pinToStart: ['pintostart', 'Pin to Start'],
  format: ['format', 'Format'],
  eject: ['eject', 'Eject'],
};
async function shellVerb(verbId, targetPath) {
  if (!IS_WIN) throw new Error('Windows only');
  const verbs = SHELL_VERBS[verbId];
  if (!verbs) throw new Error('Verb not allowed: ' + verbId);
  if (!fs.existsSync(targetPath)) throw new Error('Path does not exist: ' + targetPath);
  const isDriveRoot = /^[A-Za-z]:\\?$/.test(targetPath);
  const parent = isDriveRoot ? '' : path.dirname(targetPath);
  const name = isDriveRoot ? targetPath.replace(/\\$/, '') : path.basename(targetPath);
  const script = `
$ErrorActionPreference='Stop'
$cfg = '${psJson({ parent, name, verbs })}' | ConvertFrom-Json
$shell = New-Object -ComObject Shell.Application
if ($cfg.parent) { $folder = $shell.Namespace($cfg.parent) } else { $folder = $shell.Namespace(17) }
if (-not $folder) { throw 'Namespace unavailable' }
$item = $folder.ParseName($cfg.name)
if (-not $item) { throw 'Item not found in shell namespace' }
$available = @($item.Verbs() | ForEach-Object { $_.Name -replace '&','' })
# v0.4.5: InvokeVerb silently no-ops for a verb the item does not offer
# (Properties did nothing, no fallback). Only invoke a verb that is
# actually in the item's verb list; otherwise report UNAVAILABLE so the
# renderer opens YZ's own Properties dialog instead.
$have = @($available | ForEach-Object { $_.Trim().ToLower() })
foreach ($v in $cfg.verbs) {
  if ($have -contains $v.Trim().ToLower()) {
    try { $item.InvokeVerb($v); Write-Output ('OK:' + $v); exit 0 } catch {}
  }
}
Write-Output ('UNAVAILABLE:' + ($available -join '|'))
exit 3`;
  const r = await powershell('shell-verb-click', script, 30000);
  if (r.stdout.includes('OK:')) return { ok: true, via: r.stdout.trim() };
  return { ok: false, unavailable: true, detail: (r.stdout + r.stderr).trim().slice(0, 500) };
}

async function createShortcut(targetPath, destDir, name, shellApi) {
  if (!IS_WIN) throw new Error('Windows only');
  if (!fs.existsSync(targetPath)) throw new Error('Path does not exist: ' + targetPath);
  const safeName = String(name || path.basename(targetPath)).replace(/[\\/:*?"<>|]/g, '_');
  const lnk = path.join(destDir, safeName.endsWith('.lnk') ? safeName : safeName + '.lnk');
  // v0.4.6: Electron shell.writeShortcutLink — no PowerShell/WScript spawn.
  if (!shellApi || typeof shellApi.writeShortcutLink !== 'function')
    throw new Error('Shortcut API unavailable');
  const ok = shellApi.writeShortcutLink(lnk, 'create',
    { target: targetPath, cwd: path.dirname(targetPath) });
  if (!ok) throw new Error('Shortcut failed: Windows refused to write ' + lnk);
  return { ok: true, lnk };
}

/* ---------- drives / This PC ---------- */
/* Fast drive list: letter probe + fs.statfs only. No PowerShell/WMI, so
   This PC and startup never block on it. Labels/types arrive via
   driveDetails() in the background and merge in place. */
async function fastDrives() {
  const drives = [];
  if (!IS_WIN) {
    try {
      const st = await fsp.statfs('/');
      drives.push({ root: '/', label: '', total: st.blocks * st.bsize, free: st.bavail * st.bsize,
        fileSystem: '', driveType: 'Local', isNetwork: false, bitLocker: 'unknown' });
    } catch {}
    return drives;
  }
  const letters = [];
  for (let c = 65; c <= 90; c++) letters.push(String.fromCharCode(c) + ':\\');
  const found = await Promise.all(letters.map(async root => {
    try {
      // v0.4.3: an ejected USB letter can still answer statfs with zero
      // size; require a readable root and non-zero capacity.
      await fsp.access(root, fs.constants.R_OK);
      const st = await fsp.statfs(root);
      if (!st.blocks || !st.bsize) return null;
      return { root, label: '', total: st.blocks * st.bsize, free: st.bavail * st.bsize,
        fileSystem: '', driveType: 'Local', isNetwork: false, bitLocker: 'unknown' };
    } catch { return null; }
  }));
  return found.filter(Boolean);
}

/* Batched label/type/network query (no BitLocker — that WMI namespace is
   slow and only needed in the Details pane).
   v0.4.2: explicit user action ONLY (Details pane for a drive, explicit
   Refresh/F5 in This PC, drive context menu, Format/Eject click).
   Session-cached with NO timer expiry; the drive watcher/USB diff and
   navigation/startup never call this. A newly inserted drive shows a
   generic label until the user explicitly refreshes/opens Details. */
let driveDetailsCache = null;
async function driveDetails(reason) {
  if (!IS_WIN) return fastDrives();
  if (reason !== 'explicit-refresh' && reason !== 'details-pane' &&
      reason !== 'drive-menu' && reason !== 'format-eject')
    return driveDetailsCache || []; // no explicit action -> no spawn, ever
  if (reason !== 'explicit-refresh' && driveDetailsCache) return driveDetailsCache;
  const script = `
$ErrorActionPreference='SilentlyContinue'
$vols = Get-Volume | Where-Object { $_.DriveLetter }
$out = foreach ($v in $vols) {
  $letter = [string]$v.DriveLetter
  $psd = Get-PSDrive -Name $letter -ErrorAction SilentlyContinue
  [pscustomobject]@{
    root = ($letter + ':\\'); label = $v.FileSystemLabel; fileSystem = $v.FileSystem
    total = [int64]$v.Size; free = [int64]$v.SizeRemaining
    driveType = [string]$v.DriveType
    displayRoot = if ($psd) { [string]$psd.DisplayRoot } else { '' }
  }
}
$out | ConvertTo-Json -Compress`;
  const drives = [];
  try {
    const r = await powershell('drive-details-explicit', script, 20000);
    const parsed = JSON.parse(r.stdout.trim());
    for (const d of (Array.isArray(parsed) ? parsed : [parsed])) {
      if (!d || !d.root) continue;
      drives.push({ root: d.root, label: d.label || '', fileSystem: d.fileSystem || '',
        total: Number(d.total) || 0, free: Number(d.free) || 0,
        driveType: d.driveType || 'Local',
        isNetwork: /network/i.test(d.driveType || '') || /^\\\\/.test(d.displayRoot || ''),
        networkPath: d.displayRoot || '', bitLocker: 'unknown' });
    }
  } catch {}
  drives.sort((a, b) => a.root.localeCompare(b.root));
  if (drives.length) driveDetailsCache = drives;
  return drives;
}

const bitLockerCache = new Map();
async function driveBitLocker(root) {
  if (!IS_WIN) return 'unknown';
  if (bitLockerCache.has(root)) return bitLockerCache.get(root);
  const letter = String(root || '').slice(0, 2);
  const script = `
$ErrorActionPreference='SilentlyContinue'
$v = Get-CimInstance -Namespace 'Root\\Cimv2\\Security\\MicrosoftVolumeEncryption' -ClassName Win32_EncryptableVolume |
  Where-Object { $_.DriveLetter -eq '${letter}' } | Select-Object -First 1
if ($v) { if ($v.ProtectionStatus -eq 1) { 'on' } else { 'off' } } else { 'unknown' }`;
  try {
    const r = await powershell('bitlocker-details-pane', script, 20000);
    const v = r.stdout.trim().split(/\r?\n/).pop();
    const out = ['on', 'off'].includes(v) ? v : 'unknown'; bitLockerCache.set(root, out); return out;
  } catch { return 'unknown'; }
}

async function driveInfo() {
  // No spawn: fast statfs list merged with session-cached details only.
  const fast = await fastDrives();
  return logic.mergeDriveDetails(fast, driveDetailsCache || []);
}

async function ejectDrive(root) {
  if (!IS_WIN) throw new Error('Windows only');
  return shellVerb('eject', root); // one PowerShell spawn, honest failure
}

async function formatDrive(root) {
  if (!IS_WIN) throw new Error('Windows only');
  const guard = logic.formatGuard({ root }, process.env.SystemDrive || 'C:');
  if (!guard.allowed) return { ok: false, blocked: guard.reason };
  // Shell verb only (native Windows format dialog). No legacy shell32 fallback:
  // if Windows does not offer the verb, say so honestly.
  return shellVerb('format', root);
}

/* ---- default file manager (v0.4.1: app never writes the registry) ----
   Status = ONE read-only reg query of the main key, cached 30 s, only when
   Options is opened / Verify is clicked. Making/restoring default =
   generating .reg files in Downloads for the USER to apply in Registry
   Editor. Previous values are captured read-only for the restore file. */
let dmStatusCache = null;
async function regQueryDefault(key, reason = 'default-status-options-open') {
  const r = await execFileP(reason, 'reg.exe', ['query', key, '/ve'], { timeout: 8000, allowFail: true });
  return r.code === 0 ? logic.parseRegDefaultValue(r.stdout) : null;
}
async function defaultManagerStatus(exePath, force = false) {
  if (!IS_WIN) return { isDefault: false, supported: false };
  // Session cache, no timer expiry; force only from the Verify button.
  if (!force && dmStatusCache) return dmStatusCache;
  const main = await regQueryDefault(logic.DEFAULT_MANAGER_KEYS[0]);
  dmStatusCache = { supported: true, isDefault: logic.isDefaultManagerValue(main, exePath) };
  return dmStatusCache;
}
async function writeRegFile(dir, name, content) {
  await fsp.mkdir(dir, { recursive: true });
  const file = path.join(dir, name);
  // .reg v5.00 is UTF-16LE with BOM.
  await fsp.writeFile(file, Buffer.concat([Buffer.from([0xff, 0xfe]),
    Buffer.from(content, 'utf16le')]));
  return file;
}
async function generateDefaultManagerRegFiles(exePath, outDir, existingBackup) {
  if (!IS_WIN) throw new Error('Windows only');
  const make = logic.buildDefaultManagerRegFile(exePath);
  if (!make) throw new Error('Cannot build .reg file for exe path: ' + exePath);
  let backup = existingBackup && typeof existingBackup === 'object' ? existingBackup : null;
  if (!backup) { // capture previous values read-only, once, on explicit click
    backup = {};
    for (const key of logic.DEFAULT_MANAGER_KEYS) backup[key] = await regQueryDefault(key, 'default-reg-capture-click');
  }
  const makeFile = await writeRegFile(outDir, 'Make-YZ-Default.reg', make);
  const restoreFile = await writeRegFile(outDir, 'Restore-Explorer-Default.reg',
    logic.buildRestoreRegFile(backup));
  dmStatusCache = null;
  return { ok: true, makeFile, restoreFile, backup };
}
async function generateRestoreRegFile(outDir, backup) {
  if (!IS_WIN) throw new Error('Windows only');
  const restoreFile = await writeRegFile(outDir, 'Restore-Explorer-Default.reg',
    logic.buildRestoreRegFile(backup || {}));
  dmStatusCache = null;
  return { ok: true, restoreFile };
}

/* ---- folder icon in Explorer via desktop.ini (opt-in, reversible) ---- */
async function applyFolderIconExplorer(folder, iconPath) {
  if (!IS_WIN) throw new Error('Windows only');
  const ini = path.join(folder, 'desktop.ini');
  let existing = '';
  try { existing = await fsp.readFile(ini, 'utf8'); } catch {}
  const ours = '[.ShellClassInfo]\r\nIconResource=' + iconPath + ',0\r\n';
  const stripped = existing.replace(/\[\.ShellClassInfo\][\s\S]*?(?=\[|$)/, '').trim();
  await fsp.writeFile(ini, ours + (stripped ? stripped + '\r\n' : ''));
  const sys32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  await execFileP('folder-icon-explorer-click', path.join(sys32, 'attrib.exe'), ['+s', '+h', ini], { allowFail: true });
  await execFileP('folder-icon-explorer-click', path.join(sys32, 'attrib.exe'), ['+r', folder], { allowFail: true });
  return { ok: true };
}
async function removeFolderIconExplorer(folder) {
  if (!IS_WIN) throw new Error('Windows only');
  const ini = path.join(folder, 'desktop.ini');
  let existing = '';
  try { existing = await fsp.readFile(ini, 'utf8'); } catch { return { ok: true }; }
  const stripped = existing.replace(/\[\.ShellClassInfo\][\s\S]*?(?=\[|$)/, '').trim();
  if (stripped) await fsp.writeFile(ini, stripped + '\r\n');
  else await fsp.rm(ini, { force: true });
  return { ok: true };
}

let wslCache = null;
async function wslDistros(reason) {
  if (!IS_WIN) return [];
  if (reason !== 'linux-click') return wslCache || []; // no idle/startup spawn
  if (wslCache) return wslCache;
  try {
    const { stdout, code } = await execFileP('wsl-linux-click', 'wsl.exe', ['-l', '-q'], { timeout: 10000, allowFail: true });
    if (code !== 0) return [];
    // wsl.exe output is UTF-16LE; execFile gives us a string already decoded
    // as utf8, so strip NULs.
    wslCache = stdout.replace(/\0/g, '').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
      .map(name => ({ name, path: '\\\\wsl.localhost\\' + name }));
    return wslCache;
  } catch { return []; }
}

async function openSystemTool(tool, shellApi) {
  if (!IS_WIN) throw new Error('Windows only');
  // Explicit user click only. v0.4.6 low-spawn: Windows shell route
  // (Electron shell.openPath = ShellExecute). Manage/Disk Management
  // open the .msc association — Windows raises UAC itself; no the MMC host
  // direct spawn (v0.4.4 uncaught EACCES), no PowerShell Start-Process
  // (v0.4.5), no legacy shell32. Recycle Bin / Network / Folder Options open
  // their shell: namespace; if the shell reports an error, fall back
  // to a VISIBLE explorer.exe spawn (never windowsHide). Failure is a
  // value the renderer toasts — never an uncaught dialog.
  const cmd = logic.systemToolCommand(tool, process.env.SystemRoot || 'C:\\Windows');
  if (!cmd) throw new Error('Unknown tool: ' + tool);
  guardReason('system-tool-click');
  console.log('[yz-spawn]', 'system-tool-click', tool, cmd.target);
  let detail = '';
  if (shellApi && typeof shellApi.openPath === 'function') {
    try { detail = await shellApi.openPath(cmd.target); } catch (e) { detail = e.message; }
    if (!detail) return { ok: true, tool };
  } else detail = 'shell API unavailable';
  if (cmd.explorer) {
    const r = await spawnVisible('system-tool-click', cmd.explorer, cmd.explorerArgs || [], null);
    if (r.ok) return { ok: true, tool };
    detail = r.detail || detail;
  }
  return { ok: false, tool, detail: String(detail || 'Windows could not open it').slice(0, 300) };
}


/* v0.4.3: forget an ejected/removed drive everywhere (session caches). */
function forgetDrive(root) {
  const letter = logic.driveLetter(root);
  if (driveDetailsCache) driveDetailsCache = logic.removeDrive(driveDetailsCache, root);
  bitLockerCache.delete(root); bitLockerCache.delete(letter + '\\');
  return true;
}
/* v0.4.6 terminal (explicit click only): non-admin variants spawn the
   console executable directly with a visible window — no PowerShell
   middleman. Admin variants keep one minimal plain-text PowerShell
   Start-Process -Verb RunAs, because neither Node nor Electron can
   request ShellExecute elevation; a helper binary/script would look
   worse to behaviour engines than this single auditable command.
   Fallback wt -> PowerShell on launch failure. */
function terminalPlan(kind, cwd) {
  const sys32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  return logic.terminalLaunch(kind, {
    systemRoot: process.env.SystemRoot || 'C:\\Windows',
    wtPath: findOnPathSync('wt.exe'),
    psExists: fs.existsSync(path.join(sys32, 'WindowsPowerShell', 'v1.0', 'powershell.exe')),
    cwd,
  });
}
async function adminLaunch(plan, cwd) {
  const args = logic.quoteStartProcessArgs(plan.args);
  const script = `
$ErrorActionPreference='Stop'
$cfg = '${psJson({ file: plan.file, args, cwd })}' | ConvertFrom-Json
try {
  Start-Process -FilePath $cfg.file -ArgumentList @($cfg.args) -WorkingDirectory $cfg.cwd -Verb RunAs
  Write-Output 'OK'
} catch { Write-Output ('FAILED:' + $_.Exception.Message); exit 3 }`;
  const r = await powershell('terminal-admin-click', script, 60000);
  return r.stdout.includes('OK')
    ? { ok: true }
    : { ok: false, detail: (r.stdout + r.stderr).trim().slice(0, 300) };
}
async function launchTerminalPlan(plan, cwd) {
  return plan.admin ? adminLaunch(plan, cwd)
    : spawnVisible('terminal-click', plan.file, plan.args, cwd);
}
async function openTerminal(kind, dir, homeDir) {
  if (!IS_WIN) throw new Error('Windows only');
  let cwd = dir && fs.existsSync(dir) ? dir : (homeDir && fs.existsSync(homeDir) ? homeDir : null);
  try { if (cwd && !fs.statSync(cwd).isDirectory()) cwd = path.dirname(cwd); } catch { cwd = homeDir || null; }
  if (!cwd) throw new Error('Folder does not exist: ' + dir);
  let plan = terminalPlan(kind, cwd);
  let r = await launchTerminalPlan(plan, cwd);
  if (!r.ok && plan.name === 'Windows Terminal') {
    plan = terminalPlan('powershell', cwd); // wt alias can fail; fall back once
    r = await launchTerminalPlan(plan, cwd);
  }
  if (r.ok) return { ok: true, launched: plan.name + (plan.admin ? ' (Admin)' : ''), cwd };
  return { ok: false, declined: plan.admin, detail: r.detail };
}

module.exports = { detectApps, runApp, shellVerb, createShortcut, driveInfo, fastDrives, driveDetails,
  driveBitLocker, ejectDrive, formatDrive, defaultManagerStatus, generateDefaultManagerRegFiles, generateRestoreRegFile,
  applyFolderIconExplorer, removeFolderIconExplorer, wslDistros, openSystemTool, forgetDrive, openTerminal, IS_WIN };
