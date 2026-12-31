'use strict';
/* Pure shared logic (UMD): used by renderer via <script>, main/tests via require. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.YZ_LOGIC = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const naturalCompare = (a, b) => collator.compare(String(a), String(b));
  function extOf(name) { const i = String(name).lastIndexOf('.'); return i > 0 ? String(name).slice(i + 1).toLowerCase() : ''; }

  function sortEntries(entries, key = 'name', dir = 1, foldersFirst = true) {
    return entries.slice().sort((a, b) => {
      if (foldersFirst && a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      let r = 0;
      if (key === 'size') r = (a.size || 0) - (b.size || 0);
      else if (key === 'compressedSize') r = ((a.compressedSize ?? a.sizeOnDisk ?? a.size) || 0) - ((b.compressedSize ?? b.sizeOnDisk ?? b.size) || 0);
      else if (key === 'mtime') r = (a.mtime || 0) - (b.mtime || 0);
      else if (key === 'birthtime') r = (a.birthtime || a.mtime || 0) - (b.birthtime || b.mtime || 0);
      else if (key === 'type') r = naturalCompare(extOf(a.name), extOf(b.name)) || naturalCompare(a.name, b.name);
      else if (key === 'extension') r = naturalCompare(extOf(a.name), extOf(b.name));
      if (!r) r = naturalCompare(a.name, b.name);
      return r * (dir < 0 ? -1 : 1);
    });
  }

  function dateBucket(ms, now = Date.now()) {
    if (!ms) return 'earlier';
    const d = new Date(ms), n = new Date(now);
    const startToday = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
    if (ms >= startToday) return 'today';
    if (ms >= startToday - 86400000) return 'yesterday';
    if (ms >= startToday - 7 * 86400000) return 'thisWeek';
    if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth()) return 'thisMonth';
    return 'earlier';
  }
  function sizeBucket(e) {
    if (e.isDir) return 'folders';
    const s = e.size || 0;
    if (s === 0) return 'empty';
    if (s < 16 * 1024) return 'tiny';
    if (s < 1024 * 1024) return 'small';
    if (s < 128 * 1024 * 1024) return 'medium';
    if (s < 1024 * 1024 * 1024) return 'large';
    return 'huge';
  }
  function nameBucket(name) {
    const c = String(name || '').trim().charAt(0).toUpperCase();
    if (c >= 'A' && c <= 'H') return 'A-H';
    if (c >= 'I' && c <= 'P') return 'I-P';
    if (c >= 'Q' && c <= 'Z') return 'Q-Z';
    return '0-9 / other';
  }
  const GROUP_ORDER = {
    date: ['today', 'yesterday', 'thisWeek', 'thisMonth', 'earlier'],
    size: ['folders', 'empty', 'tiny', 'small', 'medium', 'large', 'huge'],
    name: ['A-H', 'I-P', 'Q-Z', '0-9 / other'],
  };
  // Returns [{key, items:[entry...]}] preserving input order inside groups.
  function groupEntries(entries, groupBy, now = Date.now()) {
    if (!groupBy || groupBy === 'none') return [{ key: null, items: entries.slice() }];
    const map = new Map();
    for (const e of entries) {
      let k;
      if (groupBy === 'name') k = nameBucket(e.name);
      else if (groupBy === 'type') k = e.isDir ? 'folders' : (extOf(e.name) || 'no-extension');
      else if (groupBy === 'date') k = dateBucket(e.mtime, now);
      else if (groupBy === 'size') k = sizeBucket(e);
      else k = null;
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(e);
    }
    let keys = [...map.keys()];
    const order = GROUP_ORDER[groupBy];
    if (order) keys.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    else keys.sort(naturalCompare);
    return keys.map(k => ({ key: k, items: map.get(k) }));
  }

  /* ---- theme ---- */
  const THEME_KEYS = ['accent', 'accent2', 'bg', 'bg2', 'panel', 'panel2', 'sidebar', 'text', 'muted', 'border', 'selection'];
  const THEME_PRESETS = {
    yz: { name: 'YZ Navy / Teal', colors: { accent:'#14b8a6', accent2:'#2dd4bf', bg:'#07182b', bg2:'#0b2440', panel:'#0d2a47', panel2:'#103354', sidebar:'#0b2440', text:'#e8f2f8', muted:'#93aec4', border:'#1c4568', selection:'#155e63' } },
    royalblue: { name: 'YZ Royal Blue', colors: { accent:'#1e9bff', accent2:'#7fd0ff', bg:'#050d1d', bg2:'#0a1a33', panel:'#0d2242', panel2:'#12305c', sidebar:'#081831', text:'#eaf4ff', muted:'#9db8d6', border:'#1d4470', selection:'#0b4a7a' } },
    midnight: { name: 'Midnight', colors: { accent:'#6366f1', accent2:'#a78bfa', bg:'#09090f', bg2:'#10101c', panel:'#151527', panel2:'#1c1c33', sidebar:'#0d0d18', text:'#ececf4', muted:'#9a9ab0', border:'#2a2a44', selection:'#2e2a63' } },
    light: { name: 'Light', colors: { accent:'#0f766e', accent2:'#14b8a6', bg:'#f4f7fa', bg2:'#e8eef4', panel:'#ffffff', panel2:'#eef3f8', sidebar:'#e8eef4', text:'#14212e', muted:'#5b7183', border:'#c9d6e2', selection:'#bfe9e2' } },
    desert: { name: 'Desert Sand', colors: { accent:'#d97706', accent2:'#f59e0b', bg:'#1d1509', bg2:'#2a1e0e', panel:'#332512', panel2:'#403017', sidebar:'#251a0c', text:'#f7ead2', muted:'#c4a97e', border:'#5a4220', selection:'#6b4a12' } },
    royal: { name: 'Royal Purple', colors: { accent:'#a855f7', accent2:'#e879f9', bg:'#170b2b', bg2:'#221040', panel:'#2a1550', panel2:'#351b63', sidebar:'#1e0e38', text:'#f1e8fb', muted:'#b79fd4', border:'#4a2b7a', selection:'#4c2a7d' } },
    forest: { name: 'Forest', colors: { accent:'#22c55e', accent2:'#86efac', bg:'#071a10', bg2:'#0b2817', panel:'#0e3320', panel2:'#12402a', sidebar:'#092114', text:'#e6f5ea', muted:'#93b8a0', border:'#1e5238', selection:'#14532d' } },
    rose: { name: 'Rose', colors: { accent:'#f43f5e', accent2:'#fb7185', bg:'#200a12', bg2:'#2e101a', panel:'#3a1522', panel2:'#471b2c', sidebar:'#280d17', text:'#fbe9ee', muted:'#cf9aab', border:'#63283c', selection:'#6d2138' } },
    contrast: { name: 'High Contrast', colors: { accent:'#ffff00', accent2:'#00ffff', bg:'#000000', bg2:'#000000', panel:'#0a0a0a', panel2:'#111111', sidebar:'#000000', text:'#ffffff', muted:'#e8e8e8', border:'#ffffff', selection:'#0033cc' } },
  };
  function isHexColor(s) { return typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.trim()); }
  function normalizeTheme(input) {
    const base = { ...THEME_PRESETS.yz.colors };
    if (!input || typeof input !== 'object') return { preset: 'yz', colors: base };
    const src = input.colors && typeof input.colors === 'object' ? input.colors : input;
    const colors = { ...base };
    for (const k of THEME_KEYS) if (isHexColor(src[k])) colors[k] = src[k].trim().toLowerCase();
    return { preset: typeof input.preset === 'string' ? input.preset : 'custom', colors };
  }
  function luminance(hex) {
    const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrastRatio(a, b) {
    if (!isHexColor(a) || !isHexColor(b)) return 1;
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }
  function themeWarnings(colors) {
    const w = [];
    if (contrastRatio(colors.text, colors.bg) < 4.5) w.push('text-bg');
    if (contrastRatio(colors.text, colors.panel) < 4.5) w.push('text-panel');
    if (contrastRatio(colors.muted, colors.bg) < 3) w.push('muted-bg');
    if (contrastRatio(colors.text, colors.selection) < 3) w.push('text-selection');
    return w;
  }
  function onAccentColor(accent) {
    return contrastRatio('#ffffff', accent) >= contrastRatio('#06121f', accent) ? '#ffffff' : '#06121f';
  }

  /* ---- drag & drop decisions ---- */
  function driveOf(p) {
    const s = String(p || '');
    const m = s.match(/^([A-Za-z]:)/);
    if (m) return m[1].toUpperCase();
    if (s.startsWith('\\\\')) return 'UNC:' + s.split('\\').filter(Boolean)[0].toLowerCase();
    return '/';
  }
  // Explorer rules: same drive = move, different = copy, Ctrl = copy, Shift = move.
  function dropEffectFor({ sources = [], destDir = '', ctrl = false, shift = false } = {}) {
    if (ctrl && !shift) return 'copy';
    if (shift && !ctrl) return 'move';
    if (!sources.length || !destDir) return 'copy';
    return sources.every(s => driveOf(s) === driveOf(destDir)) ? 'move' : 'copy';
  }
  function normPath(p) { return String(p || '').replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase(); }
  function isSameOrDescendant(child, parent) {
    const c = normPath(child), par = normPath(parent);
    return c === par || c.startsWith(par + '/');
  }
  function canDropOn(sources, destDir) {
    if (!destDir) return false;
    return sources.every(s => !isSameOrDescendant(destDir, s));
  }

  /* ---- undo stack ---- */
  class UndoStack {
    constructor(limit = 50) { this.limit = limit; this.items = []; }
    push(entry) { if (!entry || typeof entry.undo !== 'function') return false;
      this.items.push(entry); while (this.items.length > this.limit) this.items.shift(); return true; }
    peek() { return this.items[this.items.length - 1] || null; }
    async undo() { const e = this.items.pop(); if (!e) return null; await e.undo(); return e; }
    clear() { this.items = []; }
    get size() { return this.items.length; }
  }

  /* ---- view layout math ---- */
  const VIEW_MODES = {
    xlIcons:     { cardW: 188, cardH: 176, icon: 96 },
    largeIcons:  { cardW: 148, cardH: 140, icon: 72 },
    mediumIcons: { cardW: 112, cardH: 112, icon: 48 },
    smallIcons:  { cardW: 84,  cardH: 92,  icon: 32 },
    list:        { cardW: 0,   cardH: 30,  icon: 18 },
    details:     { cardW: 0,   cardH: 30,  icon: 18 },
    tiles:       { cardW: 272, cardH: 80,  icon: 44 },
    content:     { cardW: 0,   cardH: 76,  icon: 44 },
  };
  function viewLayout(mode, width, compact = false) {
    const m = VIEW_MODES[mode] || VIEW_MODES.details;
    const rowH = compact && (mode === 'details' || mode === 'list') ? 24 : m.cardH;
    const cols = m.cardW ? Math.max(1, Math.floor((width || 800) / m.cardW)) : 1;
    return { mode: VIEW_MODES[mode] ? mode : 'details', cols, rowH, cardW: m.cardW, icon: m.icon };
  }
  function visibleRange(scrollTop, viewportH, rowH, totalRows, overscan = 4) {
    const start = Math.max(0, Math.floor(scrollTop / rowH) - overscan);
    const end = Math.min(totalRows, Math.ceil((scrollTop + viewportH) / rowH) + overscan);
    return { start, end };
  }
  function displayName(name, isDir, showExtensions) {
    if (showExtensions || isDir) return name;
    const i = String(name).lastIndexOf('.');
    return i > 0 ? String(name).slice(0, i) : name;
  }


  /* ---- v0.3: duration / queue timing ---- */
  function formatDuration(sec) {
    if (sec == null || !isFinite(sec) || sec < 0) return '—';
    sec = Math.round(sec);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s2 = sec % 60;
    const mm = h ? String(m).padStart(2, '0') : String(m);
    return (h ? h + ':' : '') + mm + ':' + String(s2).padStart(2, '0');
  }
  // Active (non-paused) elapsed seconds for a queue job timing record.
  function activeElapsedSec(job, now = Date.now()) {
    if (!job || job.startedAt == null) return 0;
    const end = job.finishedAt || now;
    let paused = job.pausedMs || 0;
    if (job.pauseStartedAt && !job.finishedAt) paused += Math.max(0, now - job.pauseStartedAt);
    return Math.max(0, (end - job.startedAt - paused) / 1000);
  }
  function avgSpeed(bytes, sec) { return sec > 0 ? bytes / sec : 0; }

  /* ---- v0.3: resizable columns ---- */
  const DEFAULT_COLUMN_WIDTHS = { name: 340, size: 100, compressedSize: 130, mtime: 170, birthtime: 170, type: 100, extension: 90 };
  const COLUMN_MIN = 56, COLUMN_MAX = 900;
  function clampColumnWidth(w) {
    w = Math.round(Number(w) || 0);
    return Math.max(COLUMN_MIN, Math.min(COLUMN_MAX, w));
  }
  function normalizeColumnWidths(input) {
    const out = { ...DEFAULT_COLUMN_WIDTHS };
    if (input && typeof input === 'object')
      for (const k of Object.keys(DEFAULT_COLUMN_WIDTHS))
        if (input[k] != null) out[k] = clampColumnWidth(input[k]);
    return out;
  }
  // Estimate an auto-fit width from sampled cell texts (~7px/char at 13px font + padding).
  function autofitWidth(texts, headerText = '') {
    let longest = String(headerText || '').length;
    for (const t of (texts || []).slice(0, 200)) longest = Math.max(longest, String(t || '').length);
    return clampColumnWidth(longest * 7.2 + 36);
  }
  function totalColumnsWidth(widths, columns) {
    const w = normalizeColumnWidths(widths);
    return w.name + (columns || []).reduce((a, c) => a + (w[c] || 100), 0) + 60;
  }

  /* ---- v0.3: drive capacity ---- */
  function driveCapacity(total, free) {
    total = Math.max(0, Number(total) || 0);
    free = Math.max(0, Math.min(total || Infinity, Number(free) || 0));
    const used = Math.max(0, total - free);
    const usedPct = total ? Math.round(used / total * 100) : 0;
    return { total, free, used, usedPct, level: usedPct >= 90 ? 'critical' : usedPct >= 75 ? 'warn' : 'ok' };
  }

  /* ---- v0.3: paths / quoting ---- */
  function quotePath(p, quoted) { return quoted ? '"' + String(p) + '"' : String(p); }
  function copyAsPathText(paths, quoted) { return (paths || []).map(p => quotePath(p, quoted)).join('\n'); }

  /* ---- v0.3: detected-app command building (execFile arg arrays, never shell strings) ---- */
  // Returns {file, args, wait} or null. Paths with spaces stay single args.
  function appCommand(appId, action, exe, paths, destDir) {
    if (!exe || !Array.isArray(paths) || !paths.length) return null;
    const dirOf = p => { const s = String(p).replace(/[\\/]+$/, ''); const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\')); return i > 0 ? s.slice(0, i) : s; };
    switch (appId + ':' + action) {
      case 'vlc:play': return { file: exe, args: paths.slice(), wait: false };
      case 'vlc:playlist': return { file: exe, args: ['--playlist-enqueue', ...paths], wait: false };
      case 'winrar:add': return destDir ? { file: exe, args: ['a', '-r', destDir, ...paths], wait: true } : null;
      case 'winrar:extract': return destDir ? { file: exe, args: ['x', paths[0], destDir.replace(/[\\/]+$/, '') + '\\'], wait: true } : null;
      case 'sevenzip:add': return destDir ? { file: exe, args: ['a', destDir, ...paths], wait: true } : null;
      case 'sevenzip:extract': return destDir ? { file: exe, args: ['x', paths[0], '-o' + destDir, '-y'], wait: true } : null;
      case 'gitbash:here': return { file: exe, args: ['--cd=' + paths[0]], wait: false };
      case 'gitgui:here': return { file: exe, args: ['--working-dir', paths[0]], wait: false };
      case 'vscode:open': return { file: exe, args: paths.slice(), wait: false };
      case 'notepadpp:open': return { file: exe, args: paths.slice(), wait: false };
      case 'defender:scan': return { file: exe, args: ['-Scan', '-ScanType', '3', '-File', paths[0], '-DisableRemediation'], wait: true };
      case 'bitdefender:scan': return { file: exe, args: ['/scan', paths[0]], wait: true };
      case 'terminal:here': return { file: exe, args: ['-d', paths[0]], wait: false, cwd: paths[0] };
      case 'powershell:here': return { file: exe, args: ['-NoExit'], wait: false, cwd: paths[0] };
      case 'cmd:here': return { file: exe, args: ['/K'], wait: false, cwd: paths[0] };
      default: return null;
    }
  }

  /* ---- v0.3: Send to targets ---- */
  function sendToTargets(places) {
    const by = id => (places || []).find(p => p.id === id);
    const out = [];
    if (by('desktop')) out.push({ id: 'desktopShortcut', path: by('desktop').path });
    if (by('documents')) out.push({ id: 'documents', path: by('documents').path });
    if (by('downloads')) out.push({ id: 'downloads', path: by('downloads').path });
    out.push({ id: 'zip' }, { id: 'mail' });
    return out;
  }

  /* ---- v0.3: context-menu model (ids only; renderer maps to labels/actions) ---- */
  // ctx: {tabType, selCount, singleIsDir, singleIsArchive, hasClipboard, apps:[ids], isDrive, isNetworkDrive}
  function contextMenuModel(ctx = {}) {
    const apps = new Set(ctx.apps || []);
    const sel = ctx.selCount || 0;
    if (ctx.isDrive) {
      const items = ['open', 'openNewTab', 'openNewWindow', 'pinQuick', 'sep', 'manageDrives'];
      if (ctx.isNetworkDrive) items.push('disconnectDrive');
      items.push('mapDrive', 'addNetworkLocation', 'sep', 'copy', 'paste', 'copyAsPath',
        { id:'terminalHere', submenu:['terminal:terminal','terminal:powershell','terminal:cmd','terminal:powershellAdmin','terminal:cmdAdmin'] }, 'changeIcon', 'sep');
      if (ctx.isRemovable) items.push('ejectDrive');
      items.push('formatDrive', 'properties');
      return items;
    }
    if (ctx.tabType === 'ftp') {
      const items = [];
      if (sel) items.push('download');
      items.push('newFolder', 'selectAll', 'invertSelection');
      if (sel) items.push('rename', 'delete');
      return items;
    }
    if (ctx.tabType === 'zip') return ['extractHere', 'selectAll', 'invertSelection', 'properties'];
    const items = [];
    if (sel === 1) items.push('open', 'openNewTab', 'openNewWindow', 'pinQuick');
    if (sel >= 1) {
      const openWith = [];
      if (apps.has('vscode')) openWith.push('vscode:open');
      if (apps.has('notepadpp')) openWith.push('notepadpp:open');
      if (apps.has('vlc')) openWith.push('vlc:play', 'vlc:playlist');
      if (openWith.length) items.push({ id: 'openWith', submenu: openWith });
      if (apps.has('winrar')) items.push({ id: 'winrar', submenu: ['winrar:add', ...(ctx.singleIsArchive ? ['winrar:extract'] : [])] });
      if (apps.has('sevenzip')) items.push({ id: 'sevenzip', submenu: ['sevenzip:add', ...(ctx.singleIsArchive ? ['sevenzip:extract'] : [])] });
      if (ctx.singleIsDir && apps.has('gitbash')) items.push('gitbash:here');
      if (ctx.singleIsDir && apps.has('gitgui')) items.push('gitgui:here');
      if (apps.has('defender')) items.push('defender:scan');
      if (apps.has('bitdefender')) items.push('bitdefender:scan');
      items.push('sep', 'shareNative', 'restorePrevious', 'pinToStartNative', 'copyAsPath', 'copyName', 'copyNameNoExt');
      items.push({ id: 'sendTo', submenu: ['sendto:desktopShortcut', 'sendto:documents', 'sendto:downloads', 'sendto:zip', 'sendto:mail'] });
      items.push('createShortcut', 'sep', 'cut', 'copy');
    }
    if (ctx.hasClipboard) items.push('paste');
    if (sel >= 1) items.push('sep');
    items.push('newFolder', 'newFile');
    if (sel === 1) items.push('rename');
    if (sel > 1) items.push('bulkRename');
    if (sel >= 1) items.push('delete', 'deletePerm');
    items.push('sep', 'selectAll', 'selectNone', 'invertSelection', 'sep',
      { id:'terminalHere', submenu:['terminal:terminal','terminal:powershell','terminal:cmd','terminal:powershellAdmin','terminal:cmdAdmin'] },
      'revealExplorer', 'checksum', 'duplicatesHere', 'diskUsageHere');
    if (sel === 1 && ctx.singleIsArchive) items.push('browseZip', 'extractHere');
    if (sel >= 1) items.push('zipCreate');
    items.push('showWindowsMenu');
    if (sel >= 1) items.push('changeIcon', 'properties');
    return items;
  }

  /* ---- v0.4: drives (fast list, cache, diff, labels) ---- */
  function driveLetter(root) { const m = String(root || '').match(/^([A-Za-z]):/); return m ? m[1].toUpperCase() + ':' : String(root || ''); }
  function driveLabel(d) {
    if (!d) return '';
    const letter = driveLetter(d.root);
    if (!letter.endsWith(':')) return d.label || d.root;
    const base = d.label && String(d.label).trim() ? String(d.label).trim()
      : (/removable|usb/i.test(d.driveType || '') ? 'USB Drive' : 'Local Disk');
    return base + ' (' + letter + ')';
  }
  function isRemovableDrive(d) {
    return !!d && (/removable|usb/i.test(d.driveType || '') || d.isRemovable === true);
  }
  function mergeDriveDetails(fast, details) {
    const byRoot = new Map((details || []).map(d => [driveLetter(d.root), d]));
    const out = (fast || []).map(d => ({ ...d, ...(byRoot.get(driveLetter(d.root)) || {}),
      total: (byRoot.get(driveLetter(d.root)) || {}).total || d.total || 0,
      free: (byRoot.get(driveLetter(d.root)) || {}).free != null && (byRoot.get(driveLetter(d.root)) || {}).total
        ? byRoot.get(driveLetter(d.root)).free : (d.free || 0) }));
    // v0.4.3: details only enrich drives present in the live probe; never
    // resurrect an ejected/unplugged drive from stale cached details.
    return out.sort((a, b) => String(a.root).localeCompare(String(b.root)));
  }
  function diffDrives(oldList, newList) {
    const oldMap = new Map((oldList || []).map(d => [driveLetter(d.root), d]));
    const newMap = new Map((newList || []).map(d => [driveLetter(d.root), d]));
    const added = [...newMap.keys()].filter(k => !oldMap.has(k));
    const removed = [...oldMap.keys()].filter(k => !newMap.has(k));
    const changed = [...newMap.keys()].filter(k => oldMap.has(k) &&
      JSON.stringify(oldMap.get(k)) !== JSON.stringify(newMap.get(k)));
    return { added, removed, changed, hasChanges: !!(added.length || removed.length || changed.length) };
  }
  function normalizeDriveCache(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(d => d && typeof d.root === 'string').slice(0, 32).map(d => ({
      root: d.root, label: String(d.label || ''), total: Number(d.total) || 0, free: Number(d.free) || 0,
      fileSystem: String(d.fileSystem || ''), driveType: String(d.driveType || 'Local'),
      isNetwork: !!d.isNetwork, networkPath: String(d.networkPath || ''), bitLocker: d.bitLocker || 'unknown',
    }));
  }
  function formatGuard(drive, systemDrive) {
    if (!drive || !drive.root) return { allowed: false, reason: 'no-drive' };
    const sys = driveLetter(systemDrive || 'C:');
    if (driveLetter(drive.root) === sys) return { allowed: false, reason: 'system-drive' };
    if (drive.isNetwork) return { allowed: false, reason: 'network-drive' };
    return { allowed: true, reason: null };
  }
  function ejectEligible(drive) { return isRemovableDrive(drive) && !drive.isNetwork; }

  /* ---- v0.4: command bar enablement ---- */
  function commandBarState(ctx = {}) {
    const sel = ctx.selCount || 0, local = !ctx.tabType || ctx.tabType === 'local';
    const thispc = ctx.tabType === 'thispc';
    return {
      new: local, cut: sel > 0 && local, copy: sel > 0 && (local || thispc),
      paste: !!ctx.hasClipboard && (local || thispc),
      rename: sel === 1 && local, share: sel > 0 && local,
      delete: sel > 0 && local, sort: true, view: true, overflow: true,
      // v0.4.4 Power Tools: queue always available; duplicates/disk usage
      // act on the selected folder/drive or the current local folder;
      // bulk rename needs a multi-selection in a local folder.
      queue: true,
      duplicates: local || (thispc && sel > 0),
      diskUsage: local || (thispc && sel > 0),
      bulkRename: sel >= 2 && local,
    };
  }
  /* v0.4.4: visible Power Tools buttons (command bar group + overflow). */
  function powerToolsModel() { return ['queue', 'duplicates', 'diskUsage', 'bulkRename']; }
  /* Badge/mini-progress for the Copy Queue button from queue job states. */
  function queueBadge(jobs) {
    const list = Array.isArray(jobs) ? jobs : [...(jobs || new Map()).values()];
    const active = list.filter(j => j && ['running', 'queued'].includes(j.state));
    const total = active.reduce((a, j) => a + (Number(j.totalBytes) || 0), 0);
    const done = active.reduce((a, j) => a + (Number(j.doneBytes) || 0), 0);
    const percent = total > 0 ? Math.max(0, Math.min(100, Math.round(done / total * 100)))
      : (active.length ? Math.round(active.reduce((a, j) => a + (Number(j.percent) || 0), 0) / active.length) : 0);
    return { active: active.length,
      running: active.some(j => j.state === 'running' && !j.paused),
      paused: active.length > 0 && active.every(j => j.paused || j.state === 'queued'),
      percent };
  }

  /* ---- v0.4: resizable layout ---- */
  const LAYOUT_LIMITS = { sidebarW: [150, 460, 230], sideW: [200, 560, 330],
    dualRatio: [0.2, 0.8, 0.5], queueH: [90, 520, 240] };
  function clampSplitter(key, value) {
    const [min, max, dflt] = LAYOUT_LIMITS[key] || [0, 10000, 0];
    const n = Number(value);
    return isFinite(n) ? Math.max(min, Math.min(max, n)) : dflt;
  }
  function normalizeLayout(input) {
    const out = {};
    for (const k of Object.keys(LAYOUT_LIMITS)) out[k] = clampSplitter(k, input && input[k] != null && Number.isFinite(Number(input[k])) ? Number(input[k]) : LAYOUT_LIMITS[k][2]);
    return out;
  }

  /* ---- v0.4: custom theme CRUD ---- */
  function normalizeCustomThemes(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set(); const out = [];
    for (const t of list.slice(0, 64)) {
      if (!t || typeof t.name !== 'string' || !t.name.trim()) continue;
      const id = String(t.id || ('custom-' + out.length)).replace(/[^\w-]/g, '').slice(0, 64) || ('custom-' + out.length);
      if (seen.has(id)) continue; seen.add(id);
      out.push({ id, name: t.name.trim().slice(0, 60), colors: normalizeTheme(t).colors });
    }
    return out;
  }
  function upsertCustomTheme(list, theme) {
    const themes = normalizeCustomThemes(list);
    const clean = normalizeCustomThemes([theme])[0];
    if (!clean) return themes;
    const i = themes.findIndex(t => t.id === clean.id);
    if (i >= 0) themes[i] = clean; else themes.push(clean);
    return themes;
  }
  function deleteCustomTheme(list, id) { return normalizeCustomThemes(list).filter(t => t.id !== id); }
  function duplicateThemeAsCustom(presetId, existing, name) {
    const p = THEME_PRESETS[presetId];
    if (!p) return null;
    let id = 'custom-' + Date.now().toString(36);
    const ids = new Set(normalizeCustomThemes(existing).map(t => t.id));
    while (ids.has(id)) id += 'x';
    return { id, name: (name || (p.name + ' copy')).slice(0, 60), colors: { ...p.colors } };
  }

  /* ---- v0.4: default file manager registry (pure command construction) ---- */
  const DEFAULT_MANAGER_KEYS = [
    'HKCU\\Software\\Classes\\Directory\\shell\\open\\command',
    'HKCU\\Software\\Classes\\Drive\\shell\\open\\command',
    'HKCU\\Software\\Classes\\Folder\\shell\\open\\command',
    'HKCU\\Software\\Classes\\Directory\\Background\\shell\\open\\command',
  ];
  function defaultManagerValue(exePath, key) {
    const exe = String(exePath || '');
    if (!/^[A-Za-z]:\\/.test(exe) || exe.includes('"')) return null;
    const arg = /Background/.test(key || '') ? '%V' : '%1';
    return '"' + exe + '" "' + arg + '"';
  }
  /* v0.4.1 hardening: the app NEVER writes the registry. It generates a
     .reg file the user reviews and applies themselves in Registry Editor. */
  function escapeRegString(v) {
    return String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }
  function regKeyPath(key) { return 'HKEY_CURRENT_USER' + String(key).slice(4); }
  function buildDefaultManagerRegFile(exePath) {
    if (!defaultManagerValue(exePath, DEFAULT_MANAGER_KEYS[0])) return null;
    const lines = ['Windows Registry Editor Version 5.00', '',
      '; YZ Files Manager — make it the default file manager (per-user, no admin).',
      '; Generated by YZ Files Manager. The app did not change your registry;',
      '; applying this file is your choice. Restore-Explorer-Default.reg undoes it.', ''];
    for (const key of DEFAULT_MANAGER_KEYS) {
      lines.push('[' + regKeyPath(key) + ']',
        '@="' + escapeRegString(defaultManagerValue(exePath, key)) + '"', '');
    }
    return lines.join('\r\n');
  }
  function buildRestoreRegFile(backup) {
    const lines = ['Windows Registry Editor Version 5.00', '',
      '; YZ Files Manager — restore Windows Explorer as the default file manager.',
      '; Restores the values captured before Make-YZ-Default.reg was generated',
      '; (or removes the per-user override where there was none).', ''];
    for (const key of DEFAULT_MANAGER_KEYS) {
      const prev = backup && typeof backup === 'object' ? backup[key] : null;
      lines.push('[' + regKeyPath(key) + ']',
        prev ? '@="' + escapeRegString(prev) + '"' : '@=-', '');
    }
    return lines.join('\r\n');
  }
  function parseRegDefaultValue(stdout) {
    const m = String(stdout || '').match(/REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m);
    return m ? m[1].trim() : null;
  }
  /* Explorer-style overflow (...) menu model (photo 11 order). */
  function overflowMenuModel() {
    return ['undo', 'connectMediaServer', 'addNetworkLocation', 'mapDrive',
      'disconnectDrive', 'selectAll', 'selectNone', 'invertSelection',
      'pinQuick', 'properties', 'systemAbout', 'folderOptions', 'options'];
  }
  function isDefaultManagerValue(value, exePath) {
    return !!value && !!exePath && String(value).toLowerCase().includes(String(exePath).toLowerCase());
  }

  /* ---- v0.4: custom icon mappings ---- */
  function normalizeIconMappings(input) {
    const out = { path: {}, ext: {}, drive: {}, type: {} };
    if (!input || typeof input !== 'object') return out;
    for (const scope of Object.keys(out)) {
      const src = input[scope];
      if (!src || typeof src !== 'object') continue;
      for (const [k, v] of Object.entries(src).slice(0, 512))
        if (typeof v === 'string' && v) out[scope][scope === 'ext' ? k.toLowerCase().replace(/^\./, '') : k] = v;
    }
    return out;
  }
  // Priority: exact path > drive letter > extension > type group.
  function resolveIcon(mappings, entry) {
    const m = normalizeIconMappings(mappings);
    if (!entry) return null;
    if (entry.path && m.path[entry.path]) return { scope: 'path', value: m.path[entry.path] };
    if (entry.drive && m.drive[driveLetter(entry.path)]) return { scope: 'drive', value: m.drive[driveLetter(entry.path)] };
    const ext = (entry.ext || extOf(entry.name || '')).toLowerCase();
    if (!entry.isDir && ext && m.ext[ext]) return { scope: 'ext', value: m.ext[ext] };
    const type = entry.drive ? 'drive' : entry.isDir ? 'folder' : (entry.group || 'file');
    if (m.type[type]) return { scope: 'type', value: m.type[type] };
    return null;
  }

  /* ---- v0.4: refresh targets after a queue job ---- */
  function panesToRefresh(panePaths, job) {
    const out = [];
    (panePaths || []).forEach((p, i) => {
      if (!p || !job) return;
      const np = normPath(p);
      if (np === normPath(job.destDir)) { out.push(i); return; }
      if (job.move && (job.sources || []).some(s => normPath(s).startsWith(np + '/') ||
          normPath(parentOf(s)) === np)) out.push(i);
    });
    return out;
  }
  function parentOf(p) {
    const s = String(p || '').replace(/[\\/]+$/, '');
    const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
    return i > 0 ? s.slice(0, i) : s;
  }


  /* ---- v0.4.3: This PC menu, eject removal, names ---- */
  function thisPcMenuModel() {
    return ['open','openNewTab','openNewWindow','refresh','sep','manageDrives',
      'mapDrive','disconnectDrive','addNetworkLocation','sep',
      { id:'terminalHere', submenu:['terminal:terminal','terminal:powershell','terminal:cmd','terminal:powershellAdmin','terminal:cmdAdmin'] },
      'changeIcon','sep','systemAbout','folderOptions','properties'];
  }
  function removeDrive(list, root) {
    const letter = driveLetter(root);
    return (list || []).filter(d => driveLetter(d.root) !== letter);
  }
  function nameWithoutExtension(name, isDir) {
    const n = String(name || '');
    if (isDir) return n;
    const i = n.lastIndexOf('.');
    return i > 0 ? n.slice(0, i) : n;
  }
  /* ---- v0.4.3: customizable shortcuts ---- */
  const SHORTCUT_ACTIONS = ['copy','cut','paste','rename','delete','deletePerm','refresh','search',
    'newFolder','newTab','closeTab','dualPane','preview','details','selectAll','undo','addressBar','selectNone','invertSelection',
    'copyQueue','findDuplicates','diskUsage','bulkRename'];
  const DEFAULT_SHORTCUTS = { copy:'Ctrl+C', cut:'Ctrl+X', paste:'Ctrl+V', rename:'F2', delete:'Delete',
    deletePerm:'Shift+Delete', refresh:'F5', search:'Ctrl+F', newFolder:'Ctrl+Shift+N', newTab:'Ctrl+T',
    closeTab:'Ctrl+W', dualPane:'Ctrl+Shift+D', preview:'Ctrl+Shift+P', details:'Ctrl+Shift+I',
    selectAll:'Ctrl+A', undo:'Ctrl+Z', addressBar:'Ctrl+L', selectNone:'Ctrl+Shift+A', invertSelection:'Ctrl+Shift+I',
    copyQueue:'Ctrl+Shift+Q', findDuplicates:'Ctrl+Shift+F', diskUsage:'Ctrl+Shift+U', bulkRename:'Ctrl+Shift+R' };
  // details/invert default clash resolved below in normalize (first wins for defaults check)
  DEFAULT_SHORTCUTS.invertSelection = 'Ctrl+Alt+I';
  function normalizeShortcut(v) {
    if (v === '' || v === null) return '';
    const parts = String(v || '').split('+').map(x => x.trim()).filter(Boolean);
    if (!parts.length) return '';
    const mods = [];
    let key = '';
    for (const part of parts) {
      const low = part.toLowerCase();
      if (['ctrl','control','cmd','meta'].includes(low)) { if (!mods.includes('Ctrl')) mods.push('Ctrl'); }
      else if (low === 'alt') { if (!mods.includes('Alt')) mods.push('Alt'); }
      else if (low === 'shift') { if (!mods.includes('Shift')) mods.push('Shift'); }
      else key = part.length === 1 ? part.toUpperCase()
        : part.charAt(0).toUpperCase() + part.slice(1);
    }
    if (!key || ['Control','Alt','Shift','Meta'].includes(key)) return '';
    const order = ['Ctrl','Alt','Shift'];
    return [...order.filter(m => mods.includes(m)), key].join('+');
  }
  function normalizeShortcuts(input) {
    const out = { ...DEFAULT_SHORTCUTS };
    if (input && typeof input === 'object')
      for (const a of SHORTCUT_ACTIONS)
        if (a in input) out[a] = normalizeShortcut(input[a]);
    return out;
  }
  function shortcutFromEvent(e) {
    if (!e || !e.key || ['Control','Alt','Shift','Meta'].includes(e.key)) return '';
    const key = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
    return normalizeShortcut([(e.ctrlKey || e.metaKey) ? 'Ctrl' : '', e.altKey ? 'Alt' : '',
      e.shiftKey ? 'Shift' : '', key].filter(Boolean).join('+'));
  }
  function shortcutConflicts(shortcuts) {
    const map = normalizeShortcuts(shortcuts); const byCombo = {};
    for (const [action, combo] of Object.entries(map)) {
      if (!combo) continue;
      (byCombo[combo] = byCombo[combo] || []).push(action);
    }
    return Object.entries(byCombo).filter(([, a]) => a.length > 1)
      .map(([combo, actions]) => ({ combo, actions }));
  }
  function actionForShortcut(shortcuts, combo) {
    const map = normalizeShortcuts(shortcuts);
    const c = normalizeShortcut(combo);
    return c ? (Object.keys(map).find(a => map[a] === c) || null) : null;
  }
  /* ---- v0.4.3: multi-AV false-positive reporting (official pages, verified 2026-12-27) ---- */
  const AV_REPORT_LINKS = [
    { id:'bitdefender', name:'Bitdefender', url:'https://www.bitdefender.com/consumer/support/answer/29358/' },
    { id:'defender', name:'Microsoft Defender', url:'https://www.microsoft.com/en-us/wdsi/filesubmission' },
    { id:'kaspersky', name:'Kaspersky', url:'https://opentip.kaspersky.com/' },
    { id:'avast', name:'Avast', url:'https://www.avast.com/report-false-positive' },
    { id:'avg', name:'AVG', url:'https://www.avg.com/en-ww/report-false-positive' },
    { id:'norton', name:'Norton', url:'https://support.norton.com/sp/en/us/home/curent/solutions/kb20090410134005EN' },
    { id:'eset', name:'ESET', url:'https://support.eset.com/en/kb141-submit-a-virus-website-or-potential-false-positive-sample-to-the-eset-lab' },
    { id:'mcafee', name:'McAfee', url:'https://www.mcafee.com/en-us/consumer-support/dispute-detection-allowlisting.html' },
    { id:'trendmicro', name:'Trend Micro', url:'https://helpcenter.trendlife.com/en-us/article/TMKA-14388/' },
    { id:'virustotal', name:'VirusTotal (vendor contacts)', url:'https://docs.virustotal.com/docs/false-positive-contacts' },
  ];
  const WSL_DOCS_URL = 'https://learn.microsoft.com/en-us/windows/wsl/install';
  /* ---- v0.4.5 beta fixes, v0.4.6 low-spawn launch construction ---- */
  // v0.4.6: system tools go through the Windows shell (Electron
  // shell.openPath = ShellExecute), NOT PowerShell Start-Process and NOT
  // a direct the MMC host spawn (v0.4.4 uncaught EACCES: .msc association
  // needs the shell, which also raises UAC itself for Manage/Disk Mgmt).
  // explorerTarget is only a visible-explorer fallback if the shell
  // route reports an error.
  function systemToolCommand(tool, systemRoot) {
    const win = String(systemRoot || 'C:\\Windows').replace(/[\\/]+$/, '');
    const sys32 = win + '\\System32';
    const explorer = win + '\\explorer.exe';
    switch (tool) {
      case 'manage': return { via: 'shell-openPath', target: sys32 + '\\compmgmt.msc', visible: true };
      case 'diskManagement': return { via: 'shell-openPath', target: sys32 + '\\diskmgmt.msc', visible: true };
      case 'folderOptions': return { via: 'shell-openPath', target: 'shell:::{6DFD7C5C-2451-11d3-A299-00C04F8EFB3E}',
        explorer, explorerArgs: ['shell:::{6DFD7C5C-2451-11d3-A299-00C04F8EFB3E}'], visible: true };
      case 'mapDrive': case 'disconnectDrive': case 'networkPlaces':
        return { via: 'shell-openPath', target: 'shell:NetworkPlacesFolder',
          explorer, explorerArgs: ['shell:NetworkPlacesFolder'], visible: true };
      case 'recycleBin': return { via: 'shell-openPath', target: 'shell:RecycleBinFolder',
        explorer, explorerArgs: ['shell:RecycleBinFolder'], visible: true };
      default: return null;
    }
  }
  /* Terminals: non-admin variants spawn the console executable directly
     with a visible window (windowsHide:false allocates a console;
     v0.4.4 hid it). No PowerShell middleman. Admin variants genuinely
     need ShellExecute runas, which Node/Electron cannot request, so
     they keep ONE minimal, plain-text PowerShell Start-Process -Verb
     RunAs on explicit click (no encoded commands anywhere). */
  function terminalLaunch(kind, opts = {}) {
    const win = String(opts.systemRoot || 'C:\\Windows').replace(/[\\/]+$/, '');
    const sys32 = win + '\\System32';
    const ps = sys32 + '\\WindowsPowerShell\\v1.0\\powershell.exe';
    const cmd = sys32 + '\\cmd.exe';
    const admin = /Admin$/.test(kind || '');
    const cwd = String(opts.cwd || '');
    const via = admin ? 'powershell-runas' : 'direct-spawn';
    if (kind === 'powershell' || kind === 'powershellAdmin')
      return { file: ps, args: ['-NoExit'], name: 'PowerShell', admin, via };
    if (kind === 'cmd' || kind === 'cmdAdmin')
      return { file: cmd, args: ['/K'], name: 'Command Prompt', admin, via };
    if (opts.wtPath)
      return { file: String(opts.wtPath), args: cwd ? ['-d', cwd] : [], name: 'Windows Terminal', admin, via };
    if (opts.psExists !== false)
      return { file: ps, args: ['-NoExit'], name: 'PowerShell', admin, via };
    return { file: cmd, args: ['/K'], name: 'Command Prompt', admin, via };
  }
  // Start-Process -ArgumentList joins with spaces; quote args containing
  // whitespace (e.g. wt -d "C:\My Folder") so they stay single arguments.
  // Only used by the admin (runas) terminal path in v0.4.6.
  function quoteStartProcessArgs(args) {
    return (args || []).map(a => /\s/.test(String(a)) ? '"' + String(a).replace(/"/g, '\\"') + '"' : String(a));
  }
  /* Search scope: local tab = its folder; This PC = every drive root
     (selected drive first); anything else = no search. */
  function searchRootsForTab(tabType, tabPath, driveRoots, selectedRoot) {
    if (tabType === 'local') return tabPath ? [tabPath] : [];
    if (tabType === 'thispc') {
      const roots = [...new Set((driveRoots || []).filter(r => typeof r === 'string' && r))];
      if (selectedRoot && roots.includes(selectedRoot))
        return [selectedRoot, ...roots.filter(r => r !== selectedRoot)];
      return roots;
    }
    return [];
  }
  /* PSD/PSB header (26 bytes): '8BPS', version, channels, height, width,
     depth, color mode. No dependency, header bytes only. */
  function parsePsdHeader(buf) {
    if (!buf || buf.length < 26) return null;
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (b[0] !== 0x38 || b[1] !== 0x42 || b[2] !== 0x50 || b[3] !== 0x53) return null; // 8BPS
    const u16 = o => (b[o] << 8) | b[o + 1];
    const u32 = o => ((b[o] * 0x1000000) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3]) >>> 0;
    const version = u16(4);
    if (version !== 1 && version !== 2) return null;
    const channels = u16(12), height = u32(14), width = u32(18), depth = u16(22), colorMode = u16(24);
    if (!width || !height || !channels) return null;
    const modes = { 0: 'Bitmap', 1: 'Grayscale', 2: 'Indexed', 3: 'RGB', 4: 'CMYK', 7: 'Multichannel', 8: 'Duotone', 9: 'Lab' };
    return { version, channels, width, height, depth, colorMode, colorModeName: modes[colorMode] || String(colorMode) };
  }
  /* Assigning a combo clears it from any other action (no silent
     conflicts); returns the new map plus which actions were cleared. */
  function assignShortcut(shortcuts, action, combo) {
    const map = normalizeShortcuts(shortcuts);
    const clean = normalizeShortcut(combo);
    const cleared = [];
    if (clean) for (const a of SHORTCUT_ACTIONS)
      if (a !== action && map[a] === clean) { map[a] = ''; cleared.push(a); }
    if (SHORTCUT_ACTIONS.includes(action)) map[action] = clean;
    return { map, cleared, combo: clean };
  }
  /* Shell.Application InvokeVerb silently no-ops for a verb the item does
     not offer (e.g. 'properties' on some items), so availability must be
     checked against the item's real verb list before invoking. */
  /* FTP host field: accept ftp://host[:port][/path], ftp:host, user@host,
     host:port, plain host. Returns {host, port, path, user} or {error}.
     Passwords in the URL are never kept or echoed. */
  function parseFtpInput(input, portField, pathField) {
    let s = String(input || '').trim();
    if (!s) return { error: 'empty' };
    let user = '', port = Number(portField) || 21, path = String(pathField || '/').trim() || '/';
    const scheme = s.match(/^ftp:\/\//i);
    if (scheme) {
      try {
        const u = new URL(s);
        if (!u.hostname) return { error: 'invalid' };
        return { host: u.hostname, port: u.port ? Number(u.port) : port,
          path: decodeURIComponent(u.pathname || '/') || '/',
          user: u.username ? decodeURIComponent(u.username) : '' };
      } catch { return { error: 'invalid' }; }
    }
    s = s.replace(/^ftp:/i, '').replace(/^\/\//, '');
    const slash = s.indexOf('/');
    if (slash >= 0) { path = s.slice(slash) || '/'; s = s.slice(0, slash); }
    const at = s.lastIndexOf('@');
    if (at >= 0) { user = s.slice(0, at).split(':')[0]; s = s.slice(at + 1); }
    const colon = s.lastIndexOf(':');
    if (colon > 0 && /^\d+$/.test(s.slice(colon + 1))) {
      port = Number(s.slice(colon + 1)); s = s.slice(0, colon);
    }
    const host = s.trim();
    if (!host || /[\s\\]/.test(host) || host.includes(':')) return { error: 'invalid' };
    if (!(port >= 1 && port <= 65535)) return { error: 'port' };
    if (!path.startsWith('/')) path = '/' + path;
    return { host, port, path, user };
  }
  /* UNC: //host/share and \\host\share normalize to \\host\share\ ;
     host-only \\host is flagged (share enumeration often fails without
     auth; the UI must say so instead of showing a silent empty list). */
  function normalizeUncPath(p) {
    const s = String(p || '').trim().replace(/\//g, '\\');
    const m = s.match(/^\\\\([^\\]+)(?:\\([^\\]+))?(\\.*)?$/);
    if (!m) return { path: String(p || ''), isUnc: false, hostOnly: false, host: '', share: '' };
    const host = m[1], share = m[2] || '', rest = (m[3] || '').replace(/\\+$/, '');
    return { isUnc: true, host, share, hostOnly: !share,
      path: '\\\\' + host + (share ? '\\' + share + (rest || '\\') : '\\') };
  }
  function shellVerbAvailable(availableNames, verbs) {
    const norm = s => String(s || '').replace(/&/g, '').trim().toLowerCase();
    const have = new Set((availableNames || []).map(norm));
    return (verbs || []).find(v => have.has(norm(v))) || null;
  }
  function falsePositiveReportText(version, hashes) {
    const h = hashes && typeof hashes === 'object'
      ? Object.entries(hashes).map(([k, v]) => k + ': ' + v).join('\n') : '';
    return ['False positive report — YZ Files Manager v' + (version || '0.4.6'),
      'Product: YZ Files Manager (portable Windows file manager by YZ, MIT license, open source).',
      'This build is not code-signed yet, which can trigger behaviour-based detections.',
      'Behaviour: browses local drives/folders, copies/moves files at the user request, opens programs the user selects.',
      'No telemetry, no accounts, no ads, no background helper processes; PowerShell/WSL/registry queries run only on explicit user clicks.',
      'The app never writes the registry itself; default-manager setup generates a .reg file the user applies manually.',
      h, 'Detection name / product / screenshot: (fill in from your antivirus alert)',
      'Please analyse and whitelist / correct the detection. Source code is available on request.']
      .filter(Boolean).join('\n');
  }

  return { naturalCompare, extOf, sortEntries, dateBucket, sizeBucket, nameBucket, groupEntries,
    THEME_KEYS, THEME_PRESETS, isHexColor, normalizeTheme, contrastRatio, themeWarnings, onAccentColor,
    driveOf, dropEffectFor, isSameOrDescendant, canDropOn, UndoStack,
    VIEW_MODES, viewLayout, visibleRange, displayName,
    formatDuration, activeElapsedSec, avgSpeed,
    DEFAULT_COLUMN_WIDTHS, clampColumnWidth, normalizeColumnWidths, autofitWidth, totalColumnsWidth,
    driveCapacity, quotePath, copyAsPathText, appCommand, sendToTargets, contextMenuModel,
    driveLetter, driveLabel, isRemovableDrive, mergeDriveDetails, diffDrives, normalizeDriveCache,
    formatGuard, ejectEligible, commandBarState, powerToolsModel, queueBadge, LAYOUT_LIMITS, clampSplitter, normalizeLayout,
    normalizeCustomThemes, upsertCustomTheme, deleteCustomTheme, duplicateThemeAsCustom,
    DEFAULT_MANAGER_KEYS, defaultManagerValue, buildDefaultManagerRegFile, buildRestoreRegFile,
    escapeRegString, parseRegDefaultValue, isDefaultManagerValue, overflowMenuModel, normalizeIconMappings, resolveIcon,
    panesToRefresh, parentOf, thisPcMenuModel, removeDrive, nameWithoutExtension,
    SHORTCUT_ACTIONS, DEFAULT_SHORTCUTS, normalizeShortcut, normalizeShortcuts, shortcutFromEvent,
    shortcutConflicts, actionForShortcut, AV_REPORT_LINKS, WSL_DOCS_URL, falsePositiveReportText,
    systemToolCommand, terminalLaunch, quoteStartProcessArgs, searchRootsForTab, parsePsdHeader,
    assignShortcut, shellVerbAvailable, parseFtpInput, normalizeUncPath };
});
