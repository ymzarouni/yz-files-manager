'use strict';
/* YZ Files Manager renderer. No Node access — everything via window.yz preload whitelist. */
const $ = sel => document.querySelector(sel);
const ICONS = { folder:'📁', image:'🖼️', video:'🎬', audio:'🎵', archive:'🗜️', doc:'📄', text:'📝', code:'💻', exe:'⚙️', file:'📦', drive:'💽' };
const L = window.YZ_LOGIC;
const APP_VERSION = '0.4.6';
const DEFAULT_SETTINGS = { lang:'en', dual:false, view:'details', defaultView:'details', paneViews:['details','details'],
  showHidden:false, showExtensions:true, checkBoxes:false, compact:false, verifyCopy:false, confirmDelete:true,
  detailsPane:false, previewPane:false, columns:['size','mtime','type'], sortKey:'name', sortDir:1,
  foldersFirst:true, groupBy:'none', quickAccess:[], networkLocations:[], lastPaths:[],
  columnWidths:null, copyAsPathQuoted:false, thisPcExpanded:true,
  startAt:null, layout:null, customThemes:[], commandBarLabels:true,
  iconMappings:{ path:{}, ext:{}, drive:{}, type:{} }, driveCache:[],
  folderOptions:{ sameWindow:true, singleClick:false, showRecent:true, searchSubfolders:true, searchExact:false },
  defaultManagerBackup:null, recentPaths:[], safetySeen:false, shortcuts:null,
  theme: L.normalizeTheme(null) };
let settings = { ...DEFAULT_SETTINGS };
const undoStack = new L.UndoStack(50);
const thumbCache = new Map(); // path -> dataUrl|null (capped)
let dragState = null; // {paths:[], pane} internal HTML5 drag
const pendingJobUndo = new Map(); // jobId -> {move, sources, destDir}
let places = [], drives = [], homePath = '', driveDetails = [], wslDistros = [], detectedApps = [];
let bootTimings = {}; const iconDataCache = new Map(); // stored name -> dataUrl
let editingThemeId = null;
let clipboard = null; // {mode:'copy'|'cut', paths:[], ftpSessionId:null, ftpPaths:null}
let activePane = 0;
const panes = [makePane(), makePane()];
let tabSeq = 0, reqSeq = 0;
const pendingLists = new Map(); // requestId -> {pane, tab}
const queueJobs = new Map();

function t(k) { return (window.YZ_I18N[settings.lang] || window.YZ_I18N.en)[k] || window.YZ_I18N.en[k] || k; }
function saveSettings() { window.yz.settingsSet(settings); }
function paneView(i) { return (settings.paneViews && settings.paneViews[i]) || settings.defaultView || 'details'; }
function setPaneView(i, mode) {
  settings.paneViews = settings.paneViews || ['details','details'];
  settings.paneViews[i] = mode; settings.defaultView = mode; saveSettings();
  renderColHead(i); renderList(i, true);
}
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function fmtBytes(n) {
  if (!n) return '—';
  const u = ['B','KB','MB','GB','TB']; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return n.toFixed(n >= 100 || i === 0 ? 0 : 1) + ' ' + u[i];
}
function fmtDate(ms) { return ms ? new Date(ms).toLocaleString(settings.lang === 'ar' ? 'ar-AE' : 'en-GB', {dateStyle:'medium', timeStyle:'short'}) : '—'; }
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.remove('hidden'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.add('hidden'), 3800); }
function baseName(p) { const s = String(p).replace(/[\\/]+$/, ''); const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\')); return i >= 0 ? s.slice(i + 1) : s; }
function parentPath(p) {
  const s = String(p).replace(/[\\/]+$/, '');
  const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  if (i < 0) return s;
  if (/^[A-Za-z]:$/.test(s.slice(0, i))) return s.slice(0, i) + '\\';
  return i === 0 ? '/' : s.slice(0, i);
}
function joinPath(dir, name) {
  if (dir.includes('://') || dir.startsWith('/')) return dir.replace(/\/$/, '') + '/' + name;
  return dir.replace(/[\\/]+$/, '') + '\\' + name;
}

function makePane() { return { tabs: [], active: 0, el: null }; }
function makeTab(loc) {
  return { id: ++tabSeq, type: loc.type || 'local', path: loc.path, ftpSessionId: loc.ftpSessionId || null,
    host: loc.host || '', entries: [], displayed: [], selection: new Set(), anchor: -1, focusIdx: 0,
    history: [loc.path], histIdx: 0, sortKey: settings.sortKey || 'name', sortDir: settings.sortDir || 1,
    foldersFirst: settings.foldersFirst !== false, groupBy: loc.type === 'thispc' ? 'none' : (settings.groupBy || 'none'), collapsed: new Set(),
    rows: [], filter: '', loading: false, listMs: null, searchId: null };
}
function curTab(p = activePane) { const pane = panes[p]; return pane.tabs[pane.active]; }
function tabTitle(tab) {
  if (tab.type === 'ftp') return 'FTP ' + tab.host + tab.path;
  if (tab.type === 'zip') return '🗜 ' + baseName(tab.path);
  if (tab.type === 'thispc') return '🖥 ' + t('thisPc');
  if (tab.type === 'gallery') return '🖼 ' + t('gallery');
  return baseName(tab.path) || tab.path;
}
function driveEntry(d) {
  const cap = L.driveCapacity(d.total, d.free);
  const label = d.label && String(d.label).trim() ? d.label
    : (L.isRemovableDrive(d) ? t('usbDrive') : t('localDisk'));
  return { name: label + ' (' + L.driveLetter(d.root) + ')',
    path: d.root, isDir: true, size: cap.used, mtime: 0, birthtime: 0, ext: '', group: 'drive',
    hidden: false, drive: { ...d, ...cap } };
}

/* ---------- rendering panes ---------- */
function buildPanes() {
  const wrap = $('#panes'); wrap.innerHTML = '';
  const count = settings.dual ? 2 : 1;
  for (let i = 0; i < count; i++) {
    const pane = panes[i];
    if (!pane.tabs.length) pane.tabs.push(makeTab({ path: homePath || '/' }));
    const el = document.createElement('section');
    el.className = 'pane' + (i === activePane ? ' active' : '');
    el.innerHTML = `
      <div class="tabs"></div>
      <div class="toolbar">
        <button class="navbtn" data-act="back">◀</button>
        <button class="navbtn" data-act="fwd">▶</button>
        <button class="navbtn" data-act="up">⬆</button>
        <button class="navbtn" data-act="refresh">⟳</button>
        <input class="address" spellcheck="false">
        <input class="filter" type="search" placeholder="${esc(t('filter'))}">
        <button class="navbtn" data-act="view" aria-label="${esc(t('view'))}">${esc(t('view'))} ▾</button>
        <button class="navbtn" data-act="sort" aria-label="${esc(t('sort'))}">${esc(t('sort'))} ▾</button>
        <button class="navbtn" data-act="overflow" aria-label="${esc(t('more'))}">⋯</button>
        <button class="navbtn" data-act="newtab" title="Ctrl+T">＋</button>
      </div>
      <div class="crumbs"></div>
      <div class="colhead"></div>
      <div class="listwrap" tabindex="0"><div class="spacer"></div><div class="empty-state hidden"></div></div>
      <div class="statusbar"></div>`;
    if (i === 1) {
      const sp = document.createElement('div');
      sp.className = 'splitter v'; sp.id = 'splitDual'; sp.tabIndex = 0;
      sp.setAttribute('role', 'separator'); sp.setAttribute('aria-orientation', 'vertical');
      sp.title = 'Drag to resize · Double-click to reset';
      wrap.appendChild(sp);
    }
    wrap.appendChild(el);
    pane.el = el;
    wirePane(i);
    renderTabs(i); renderCrumbs(i); renderColHead(i); renderList(i, true); renderStatus(i);
  }
  applyLayout(); wireSplitters(); renderCommandBar(); registerWatchers();
}

function wirePane(i) {
  const pane = panes[i], el = pane.el;
  el.addEventListener('mousedown', () => setActivePane(i));
  el.querySelector('[data-act=back]').onclick = () => navHistory(i, -1);
  el.querySelector('[data-act=fwd]').onclick = () => navHistory(i, 1);
  el.querySelector('[data-act=up]').onclick = () => { const tab = curTab(i); if (tab.type !== 'zip') navigate(i, parentPath(tab.path)); };
  el.querySelector('[data-act=refresh]').onclick = () => refreshPane(i, true, true); // explicit Refresh
  el.querySelector('[data-act=newtab]').onclick = () => newTab(i, curTab(i).path, curTab(i));
  const addr = el.querySelector('.address');
  addr.addEventListener('keydown', e => { if (e.key === 'Enter') addressGo(i, addr.value); });
  const filter = el.querySelector('.filter');
  filter.addEventListener('input', () => { curTab(i).filter = filter.value; applyDisplay(i); });
  el.querySelector('[data-act=view]').onclick = e => { e.stopPropagation(); showViewMenu(i, e.currentTarget); };
  el.querySelector('[data-act=sort]').onclick = e => { e.stopPropagation(); showSortMenu(i, e.currentTarget); };
  el.querySelector('[data-act=overflow]').onclick = e => { e.stopPropagation(); showOverflowMenu(i, e.currentTarget); };
  const wrap = el.querySelector('.listwrap');
  wrap.addEventListener('scroll', () => { renderRows(i); const h = el.querySelector('.colhead'); if (h) h.scrollLeft = wrap.scrollLeft; });
  wrap.addEventListener('keydown', e => onListKey(i, e));
  wrap.addEventListener('contextmenu', e => { e.preventDefault(); showCtx(i, e.clientX, e.clientY, e); });
  wrap.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const modes = ['smallIcons','mediumIcons','largeIcons','xlIcons'];
    const cur = modes.indexOf(paneView(i));
    if (cur < 0) { if (e.deltaY < 0) setPaneView(i, 'mediumIcons'); return; }
    const next = Math.max(0, Math.min(modes.length - 1, cur + (e.deltaY < 0 ? 1 : -1)));
    if (next !== cur) setPaneView(i, modes[next]);
  }, { passive: false });
  wireDropTarget(el, () => { const tab = curTab(i); return tab && tab.type === 'local' ? tab.path : null; }, i);
  new ResizeObserver(() => { if (panes[i].el === el) renderList(i, false); }).observe(wrap);
}

function setActivePane(i) {
  activePane = i; renderCommandBar(); markSidebarActive();
  panes.forEach((p, j) => { if (p.el) p.el.classList.toggle('active', j === i); });
}

function renderTabs(i) {
  const pane = panes[i]; if (!pane.el) return;
  const bar = pane.el.querySelector('.tabs'); bar.innerHTML = '';
  pane.tabs.forEach((tab, idx) => {
    const d = document.createElement('div');
    d.className = 'tab' + (idx === pane.active ? ' active' : '');
    d.innerHTML = `<span class="tname">${esc(tabTitle(tab))}</span><button class="tclose">✕</button>`;
    d.addEventListener('contextmenu', ev => { ev.preventDefault(); if (tab.type === 'thispc') showThisPcMenu(i, ev.clientX, ev.clientY); });
    d.onclick = () => { pane.active = idx; setActivePane(i); renderTabs(i); renderCrumbs(i); renderColHead(i); renderList(i, true); renderStatus(i); syncToolbar(i); };
    wireDropTarget(d, () => tab.type === 'local' ? tab.path : null, i);
    d.querySelector('.tclose').onclick = e => { e.stopPropagation(); closeTab(i, idx); };
    bar.appendChild(d);
  });
}
function syncToolbar(i) {
  const tab = curTab(i); if (!tab || !panes[i].el) return;
  panes[i].el.querySelector('.address').value =
    tab.type === 'ftp' ? `ftp://${tab.host}${tab.path}` : tab.type === 'zip' ? 'zip://' + tab.path : tab.type === 'thispc' ? t('thisPc') : tab.path;
  panes[i].el.querySelector('.filter').value = tab.filter || '';
  panes[i].el.querySelector('[data-act=back]').disabled = tab.histIdx <= 0;
  panes[i].el.querySelector('[data-act=fwd]').disabled = tab.histIdx >= tab.history.length - 1;
}
function renderCrumbs(i) {
  const tab = curTab(i); if (!tab || !panes[i].el) return;
  const c = panes[i].el.querySelector('.crumbs'); c.innerHTML = '';
  if (tab.type !== 'local') { c.textContent = tab.type === 'thispc' ? t('devicesAndDrives') : tabTitle(tab); return; }
  const parts = tab.path.split(/[\\/]+/).filter(Boolean);
  let acc = tab.path.startsWith('\\\\') ? '\\\\' : (/^[A-Za-z]:/.test(tab.path) ? '' : '/');
  parts.forEach((part, idx) => {
    acc = acc && !acc.endsWith('\\') && !acc.endsWith('/') ? acc + '\\' + part : acc + part;
    const target = acc;
    const b = document.createElement('button'); b.textContent = part;
    b.onclick = () => navigate(i, target);
    c.appendChild(b);
    if (idx < parts.length - 1) c.appendChild(document.createTextNode('›'));
  });
}
function renderStatus(i) { if (i === activePane) renderCommandBar();
  const tab = curTab(i); if (!tab || !panes[i].el) return;
  const selSize = tab.displayed.filter(e => tab.selection.has(e.path)).reduce((a, e) => a + (e.size || 0), 0);
  panes[i].el.querySelector('.statusbar').innerHTML =
    `<span>${tab.displayed.length} ${esc(t('items'))}</span>` +
    `<span>| ${tab.selection.size} ${esc(t('selected'))}${selSize ? ' (' + fmtBytes(selSize) + ')' : ''}</span>` +
    (tab.loading ? `<span>⏳</span>` : '') +
    (tab.listMs != null ? `<span>${esc(t('listedIn'))} ${tab.listMs} ms</span>` : '');
}

/* Virtualized rendering for all view modes + group headers.
   tab.rows = visual rows [{height, top, header?, items:[{e, idx, x}]}] */
const COLUMN_DEFS = {
  size: { label: 'size', cls: 'col-size', val: e => e.isDir ? '—' : fmtBytes(e.size) },
  compressedSize: { label: 'compressedSize', cls: 'col-compressed', val: e => e.isDir ? '—' : fmtBytes(e.compressedSize ?? e.sizeOnDisk ?? e.size) },
  mtime: { label: 'dateModified', cls: 'col-date', val: e => fmtDate(e.mtime) },
  birthtime: { label: 'dateCreated', cls: 'col-date', val: e => fmtDate(e.birthtime || e.mtime) },
  type: { label: 'type', cls: 'col-type', val: e => e.isDir ? t('folders') : (e.ext || '').toUpperCase() },
  extension: { label: 'extension', cls: 'col-ext', val: e => e.isDir ? '' : (e.ext || '') },
};
function columnWidths() {
  settings.columnWidths = L.normalizeColumnWidths(settings.columnWidths);
  return settings.columnWidths;
}
function renderColHead(i) {
  const pane = panes[i]; if (!pane.el) return;
  const head = pane.el.querySelector('.colhead');
  const mode = paneView(i);
  const tb0 = curTab(i);
  head.style.display = (mode === 'details' && (!tb0 || tb0.type !== 'thispc')) ? 'flex' : 'none';
  if (mode !== 'details' || (tb0 && tb0.type === 'thispc')) return;
  const tab = curTab(i);
  const widths = columnWidths();
  const arrow = k => tab && tab.sortKey === k ? (tab.sortDir > 0 ? ' ▲' : ' ▼') : '';
  const cols = ['name', ...(settings.columns || []).filter(c => COLUMN_DEFS[c])];
  head.innerHTML = cols.map(c => {
    const label = c === 'name' ? t('name') : t(COLUMN_DEFS[c].label);
    return `<span class="colh" data-sort="${c}" style="width:${widths[c]}px;flex:0 0 ${widths[c]}px">${esc(label)}${arrow(c)}<span class="col-resize" data-resize="${c}" title="↔"></span></span>`;
  }).join('');
  head.style.minWidth = L.totalColumnsWidth(widths, settings.columns) + 'px';
  head.querySelectorAll('[data-sort]').forEach(h => h.onclick = ev => {
    if (ev.target.dataset.resize) return;
    const tb = curTab(i);
    if (tb.sortKey === h.dataset.sort) tb.sortDir *= -1; else { tb.sortKey = h.dataset.sort; tb.sortDir = 1; }
    applyDisplay(i);
  });
  head.oncontextmenu = ev => {
    ev.preventDefault();
    showMenu([
      { label: t('chooseColumns'), fn: () => columnChooserModal(i) },
      { label: t('resetColumns'), fn: () => { settings.columnWidths = null; saveSettings(); renderColHead(i); renderRows(i); } },
    ], ev.clientX, ev.clientY);
  };
  head.querySelectorAll('[data-resize]').forEach(handle => {
    handle.addEventListener('mousedown', ev => {
      ev.preventDefault(); ev.stopPropagation();
      const col = handle.dataset.resize;
      const startX = ev.clientX, startW = columnWidths()[col];
      const rtl = document.documentElement.dir === 'rtl';
      const move = mv => {
        const dx = (mv.clientX - startX) * (rtl ? -1 : 1);
        settings.columnWidths[col] = L.clampColumnWidth(startW + dx);
        renderColHead(i); renderRows(i);
      };
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        saveSettings();
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
    handle.addEventListener('dblclick', ev => {
      ev.preventDefault(); ev.stopPropagation();
      const col = handle.dataset.resize;
      const tab2 = curTab(i);
      const texts = tab2.displayed.slice(0, 200).map(e =>
        col === 'name' ? e.name : COLUMN_DEFS[col] ? COLUMN_DEFS[col].val(e) : '');
      settings.columnWidths[col] = L.autofitWidth(texts, col === 'name' ? t('name') : t(COLUMN_DEFS[col].label));
      saveSettings(); renderColHead(i); renderRows(i);
    });
  });
  // Keep header horizontally synced with the list.
  const wrap = pane.el.querySelector('.listwrap');
  head.scrollLeft = wrap.scrollLeft;
}
function layoutFor(i) {
  const wrap = panes[i].el.querySelector('.listwrap');
  return L.viewLayout(paneView(i), wrap.clientWidth || 800, settings.compact);
}
function buildRows(i) {
  const tab = curTab(i); if (!tab) return;
  const mode = paneView(i);
  const lay = tab.type === 'thispc'
    ? { cols: Math.max(1, Math.floor((panes[i].el.querySelector('.listwrap').clientWidth || 900) / 310)), rowH: 96, cardW: 310, icon: 44 }
    : layoutFor(i);
  const rows = []; let top = 0;
  const idxOf = new Map(tab.displayed.map((e, idx) => [e, idx]));
  for (const group of L.groupEntries(tab.displayed, tab.type === 'thispc' ? 'none' : tab.groupBy)) {
    if (group.key !== null) {
      rows.push({ height: 30, top, header: group.key, count: group.items.length,
        collapsed: tab.collapsed.has(group.key), items: [] });
      top += 30;
      if (tab.collapsed.has(group.key)) continue;
    }
    for (let r = 0; r < group.items.length; r += lay.cols) {
      const slice = group.items.slice(r, r + lay.cols);
      rows.push({ height: lay.rowH, top, items: slice.map((e, c) => ({ e, idx: idxOf.get(e), x: c * (lay.cardW || 0) })) });
      top += lay.rowH;
    }
  }
  tab.rows = rows; tab.rowsHeight = top;
}
function renderEmptyState(i) {
  const tab = curTab(i); if (!tab || !panes[i].el) return;
  const el = panes[i].el.querySelector('.empty-state'); if (!el) return;
  const show = !tab.loading && !tab.displayed.length && (tab.error || tab.type === 'local');
  el.classList.toggle('hidden', !show);
  if (!show) { el.innerHTML = ''; return; }
  const isUnc = L.normalizeUncPath(tab.path || '').isUnc;
  el.innerHTML = `<div class="es-icon">${tab.error ? '⚠' : '📂'}</div>
    <div class="es-msg">${esc(tab.error || t('emptyFolder'))}</div>
    <div class="es-actions">
      <button class="btn" data-es="retry">⟳ ${esc(t('refresh'))}</button>
      ${isUnc || tab.error ? `<button class="btn" data-es="explorer">🧭 ${esc(t('revealExplorer'))}</button>` : ''}
    </div>`;
  el.querySelector('[data-es=retry]').onclick = () => loadTab(i, tab);
  const ex = el.querySelector('[data-es=explorer]');
  if (ex) ex.onclick = async () => {
    const r = await window.yz.open(tab.path);
    if (r && !r.ok) toast('⚠ ' + r.error);
  };
}
function renderList(i, resetScroll) {
  const tab = curTab(i); if (!tab || !panes[i].el) return;
  const wrap = panes[i].el.querySelector('.listwrap');
  if (resetScroll) wrap.scrollTop = 0;
  buildRows(i);
  const spacer = wrap.querySelector('.spacer');
  spacer.style.height = (tab.rowsHeight || 0) + 'px';
  spacer.style.minWidth = (paneView(i) === 'details' && tab.type !== 'thispc')
    ? L.totalColumnsWidth(columnWidths(), settings.columns) + 'px' : '';
  renderRows(i); renderEmptyState(i);
}
function renderRows(i) {
  const pane = panes[i], tab = curTab(i); if (!tab || !pane.el) return;
  const wrap = pane.el.querySelector('.listwrap'), spacer = wrap.querySelector('.spacer');
  const rows = tab.rows || [];
  const viewTop = wrap.scrollTop - 240, viewBottom = wrap.scrollTop + wrap.clientHeight + 240;
  // Binary search first row with top+height > viewTop.
  let lo = 0, hi = rows.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (rows[mid].top + rows[mid].height <= viewTop) lo = mid + 1; else hi = mid; }
  spacer.innerHTML = '';
  const frag = document.createDocumentFragment();
  for (let r = lo; r < rows.length && rows[r].top < viewBottom; r++) {
    const row = rows[r];
    if (row.header !== undefined && row.header !== null) { frag.appendChild(groupHeadEl(i, row)); continue; }
    for (const item of row.items) frag.appendChild(rowEl(i, item.e, item.idx, row, item.x));
  }
  spacer.appendChild(frag);
}
function groupLabel(key) {
  const known = { today:'today', yesterday:'yesterday', thisWeek:'thisWeek', thisMonth:'thisMonth', earlier:'earlier',
    folders:'folders', empty:'empty', tiny:'tiny', small:'small', medium:'medium', large:'large', huge:'huge',
    'no-extension':'noExtension' };
  if (known[key]) return t(known[key]);
  if (/^[A-Z]-[A-Z]$/.test(key) || key.startsWith('0-9')) return key;
  return '.' + key; // extension group
}
function groupHeadEl(i, row) {
  const tab = curTab(i);
  const d = document.createElement('div');
  d.className = 'group-head';
  d.style.top = row.top + 'px'; d.style.height = row.height + 'px';
  d.innerHTML = `<span>${row.collapsed ? '▸' : '▾'}</span><span>${esc(groupLabel(row.header))}</span><span class="count">${row.count} ${esc(t('items'))}</span>`;
  d.onclick = () => {
    tab.collapsed.has(row.header) ? tab.collapsed.delete(row.header) : tab.collapsed.add(row.header);
    renderList(i, false);
  };
  return d;
}
function customIconFor(e) {
  const r = L.resolveIcon(settings.iconMappings, e);
  return r ? r.value : null;
}
function iconHtml(e, px) {
  const custom = customIconFor(e);
  let inner = ICONS[e.group] || '📦';
  if (custom) {
    if (custom.startsWith('glyph:')) inner = esc(custom.slice(6));
    else if (iconDataCache.has(custom)) {
      const url = iconDataCache.get(custom);
      if (url) inner = `<img class="custom-icon" src="${url}" alt="">`;
    } else {
      iconDataCache.set(custom, null);
      window.yz.iconRead(custom).then(url => {
        iconDataCache.set(custom, url || null);
        if (url) panes.forEach((pn, j) => { if (pn.el) renderRows(j); });
      }).catch(() => {});
    }
  }
  return `<span class="icon" style="width:${px}px;height:${px}px;font-size:${Math.round(px * 0.82)}px;line-height:${px}px">${inner}</span>`;
}
function driveIconHtml(d, px = 44) {
  const e = { path: d.root, name: d.root, isDir: true, group: 'drive', drive: d };
  const custom = customIconFor(e);
  if (custom && custom.startsWith('glyph:')) return `<span style="font-size:${px}px">${esc(custom.slice(6))}</span>`;
  if (custom && iconDataCache.get(custom)) return `<img src="${iconDataCache.get(custom)}" alt="" style="width:${px}px;height:${px}px;object-fit:contain">`;
  if (custom && !iconDataCache.has(custom)) {
    iconDataCache.set(custom, null);
    window.yz.iconRead(custom).then(url => { iconDataCache.set(custom, url || null); renderSidebar(); }).catch(() => {});
  }
  return '💽';
}
function maybeThumbnail(i, e, el) {
  const tab = curTab(i);
  if (!tab || tab.type !== 'local' || e.isDir || e.group !== 'image') return;
  const iconEl = el.querySelector('.icon'); if (!iconEl) return;
  const apply = url => { if (url && iconEl.isConnected) iconEl.innerHTML = `<img src="${url}" alt="">`; };
  if (thumbCache.has(e.path)) { apply(thumbCache.get(e.path)); return; }
  if (thumbCache.size > 300) thumbCache.clear();
  thumbCache.set(e.path, null);
  window.yz.thumbnail(e.path).then(url => { thumbCache.set(e.path, url || null); apply(url); }).catch(() => {});
}
function checkHtml(e) {
  return settings.checkBoxes ? `<input type="checkbox" class="check" ${e._sel ? 'checked' : ''} aria-label="Select">` : '';
}
function rowEl(i, e, idx, row, x) {
  const tab = curTab(i), mode = paneView(i), lay = layoutFor(i);
  const d = document.createElement('div');
  const sel = tab.selection.has(e.path); e._sel = sel;
  const name = L.displayName(e.name, e.isDir, settings.showExtensions !== false);
  d.style.top = row.top + 'px'; d.style.height = row.height + 'px';
  if (mode.endsWith('Icons')) {
    d.className = 'card' + (sel ? ' selected' : '');
    d.style.insetInlineStart = x + 'px'; d.style.width = lay.cardW + 'px';
    d.innerHTML = checkHtml(e) + iconHtml(e, lay.icon) + `<div class="name">${esc(name)}</div>` +
      (mode !== 'smallIcons' && !e.isDir ? `<div class="sub">${fmtBytes(e.size)}</div>` : '');
  } else if (mode === 'tiles') {
    d.className = 'tile' + (sel ? ' selected' : '');
    d.style.insetInlineStart = x + 'px'; d.style.width = lay.cardW + 'px';
    d.innerHTML = checkHtml(e) + iconHtml(e, lay.icon) +
      `<div class="meta"><div class="name">${esc(name)}</div><div class="sub">${e.isDir ? esc(t('folders')) : esc((e.ext || '').toUpperCase() + ' · ' + fmtBytes(e.size))}</div><div class="sub">${fmtDate(e.mtime)}</div></div>`;
  } else if (mode === 'content') {
    d.className = 'content-row' + (sel ? ' selected' : '');
    d.innerHTML = checkHtml(e) + iconHtml(e, lay.icon) +
      `<div class="meta"><div class="name">${esc(name)}</div><div class="sub">${esc(e.path)}</div></div>` +
      `<div class="sub">${e.isDir ? '' : fmtBytes(e.size)}<br>${fmtDate(e.mtime)}</div>`;
  } else { // details / list
    d.className = 'row' + (sel ? ' selected' : '');
    const widths = columnWidths();
    let cells = checkHtml(e) + iconHtml(e, lay.icon) +
      `<span class="name" ${mode === 'details' ? `style="width:${Math.max(60, widths.name - 40)}px;flex:0 0 ${Math.max(60, widths.name - 40)}px"` : ''}>${esc(name)}</span>`;
    if (mode === 'details') {
      cells += (settings.columns || []).filter(c => COLUMN_DEFS[c])
        .map(c => `<span class="${COLUMN_DEFS[c].cls.replace('col-', '')}" style="width:${widths[c]}px;flex:0 0 ${widths[c]}px">${esc(COLUMN_DEFS[c].val(e))}</span>`).join('');
    } else if (!e.isDir) cells += `<span class="size">${fmtBytes(e.size)}</span>`;
    d.innerHTML = cells;
  }
  if (e.drive) {
    const dcap = e.drive;
    d.className = 'drive-tile' + (sel ? ' selected' : '');
    d.style.insetInlineStart = x + 'px'; d.style.width = '300px';
    d.innerHTML = `<div class="drive-icon">${driveIconHtml(dcap)}</div><div class="meta">
      <div class="name">${esc(e.name)}${dcap.isNetwork ? ' 🌐' : ''}</div>
      <div class="cap-bar"><div class="cap-fill ${dcap.level}" style="width:${dcap.usedPct}%"></div></div>
      <div class="sub">${fmtBytes(dcap.free)} ${esc(t('freeOf'))} ${fmtBytes(dcap.total)}</div></div>`;
  }
  d.title = e.name;
  d.draggable = tab.type === 'local';
  d.addEventListener('dragstart', ev => onDragStart(i, e, idx, ev));
  d.addEventListener('click', ev => {
    if (ev.target.classList.contains('check')) {
      ev.stopPropagation(); setActivePane(i);
      tab.selection.has(e.path) ? tab.selection.delete(e.path) : tab.selection.add(e.path);
      tab.anchor = idx; tab.focusIdx = idx;
      renderRows(i); renderStatus(i); updateSidePanes();
      return;
    }
    onRowClick(i, idx, ev);
    if (settings.folderOptions && settings.folderOptions.singleClick && !ev.ctrlKey && !ev.shiftKey && !ev.metaKey)
      openEntry(i, e);
  });
  d.addEventListener('dblclick', () => openEntry(i, e));
  d.addEventListener('contextmenu', () => { if (!tab.selection.has(e.path)) selectOnly(i, idx); });
  if (e.isDir && tab.type === 'local') wireDropTarget(d, () => e.path, i);
  maybeThumbnail(i, e, d);
  return d;
}
function selectOnly(i, idx) {
  const tab = curTab(i);
  tab.selection = new Set([tab.displayed[idx].path]); tab.anchor = idx; tab.focusIdx = idx;
  renderRows(i); renderStatus(i); updatePreviewPane();
}
function onRowClick(i, idx, ev) {
  setActivePane(i);
  const tab = curTab(i), e = tab.displayed[idx];
  if (ev.shiftKey && tab.anchor >= 0) {
    const [a, b] = [Math.min(tab.anchor, idx), Math.max(tab.anchor, idx)];
    if (!ev.ctrlKey && !ev.metaKey) tab.selection.clear();
    for (let k = a; k <= b; k++) tab.selection.add(tab.displayed[k].path);
  } else if (ev.ctrlKey || ev.metaKey) {
    tab.selection.has(e.path) ? tab.selection.delete(e.path) : tab.selection.add(e.path);
    tab.anchor = idx;
  } else {
    tab.selection = new Set([e.path]); tab.anchor = idx;
  }
  tab.focusIdx = idx;
  renderRows(i); renderStatus(i); updatePreviewPane();
}

function applyDisplay(i) {
  const tab = curTab(i); if (!tab) return;
  const q = (tab.filter || '').toLowerCase();
  const list = tab.entries.filter(e => (settings.showHidden || !e.name.startsWith('.')) && (!q || e.name.toLowerCase().includes(q)));
  tab.displayed = L.sortEntries(list, tab.sortKey, tab.sortDir, tab.foldersFirst);
  renderColHead(i);
  renderList(i, false); renderStatus(i);
}


/* ---------- v0.4: command bar, layout splitters, refresh ---------- */
function refreshPane(i, preserve = true, explicit = false) {
  const tab = curTab(i); if (!tab) return;
  // v0.4.2: only an explicit Refresh/F5 in This PC may spawn PowerShell
  // for drive labels. Automatic refreshes (watcher, queue, drag-drop) don't.
  if (explicit && tab.type === 'thispc') refreshDriveDetails('explicit-refresh');
  const sel = preserve ? new Set(tab.selection) : null;
  const wrap = panes[i].el && panes[i].el.querySelector('.listwrap');
  const scroll = wrap ? wrap.scrollTop : 0;
  loadTab(i, tab).then(() => {
    if (sel) { tab.selection = new Set([...sel].filter(pth => tab.entries.some(e => e.path === pth))); }
    if (wrap) wrap.scrollTop = scroll;
    renderRows(i); renderStatus(i); updateCommandBar(); updateSidePanes();
  });
}
function refreshAllPanes() { panes.forEach((pn, j) => { if (pn.el) refreshPane(j); }); }
function registerWatchers() {
  const dirs = panes.filter(pn => pn.el).map((pn, j) => curTab(j))
    .filter(tb => tb && tb.type === 'local').map(tb => tb.path);
  window.yz.watchDirs([...new Set(dirs)]).catch(() => {});
}
async function shareSelected(i) {
  const sel = selectedEntries(i);
  if (!sel.length) return;
  if (navigator.share) {
    try { await navigator.share({ title: sel.map(e => e.name).join(', '), text: sel.map(e => e.path).join('\n') }); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  await nativeVerb('share', sel[0]);
}

/* ---------- v0.4.4 visible Power Tools buttons ---------- */
const POWER_ICONS = {
  queue: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  duplicates: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="9" r="6"/><circle cx="15" cy="15" r="6"/></svg>',
  diskUsage: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12A9 9 0 1 1 12 3v9z"/><path d="M15 2.5A9 9 0 0 1 21.5 9H15z"/></svg>',
  bulkRename: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7V5h16v2"/><path d="M12 5v14"/><path d="M9 19h6"/></svg>',
};
function toggleQueueDrawer() {
  const drawer = $('#queueDrawer'), split = $('#splitQueue');
  const show = drawer.classList.contains('hidden');
  drawer.classList.toggle('hidden', !show);
  split.classList.toggle('hidden', !show);
  if (show) { renderQueue(); applyLayout(); }
  updateQueueBadge();
}
function updateQueueBadge() {
  const b = document.querySelector('#commandBar [data-cmd="queue"]');
  if (!b) return;
  const badge = L.queueBadge(queueJobs);
  const count = b.querySelector('.cmd-badge');
  const bar = b.querySelector('.cmd-progress > i');
  if (count) { count.textContent = badge.active ? String(badge.active) : ''; count.classList.toggle('hidden', !badge.active); }
  if (bar) bar.style.width = badge.percent + '%';
  b.classList.toggle('has-active', badge.active > 0);
  b.setAttribute('aria-pressed', String(!$('#queueDrawer').classList.contains('hidden')));
  const hint = shortcutLabel('copyQueue');
  b.title = t('queue') + (badge.active ? ' — ' + badge.active + ' ' + t('queueActive') + ' · ' + badge.percent + '%' : ' — ' + t('queueTip')) + (hint ? ' (' + hint + ')' : '');
}
function renderCommandBar() {
  const bar = $('#commandBar'); if (!bar) return;
  bar.classList.toggle('no-labels', settings.commandBarLabels === false);
  const i = activePane, tab = curTab(i);
  const sel = tab ? selectedEntries(i) : [];
  const st = L.commandBarState({ selCount: sel.length, hasClipboard: !!clipboard, tabType: tab ? tab.type : 'local' });
  const btn = (id, icon, label, hint, enabled, fn) =>
    `<button class="cmd-btn" data-cmd="${id}" ${enabled ? '' : 'disabled'} title="${esc(label)}${hint ? ' (' + hint + ')' : ''}" aria-label="${esc(label)}"><span class="cmd-icon">${icon}</span><span class="cmd-label">${esc(label)}</span></button>`;
  bar.innerHTML =
    btn('new', '➕', t('newItem'), '', st.new) +
    '<span class="cmd-sep"></span>' +
    btn('cut', '✂', t('cut'), shortcutLabel('cut'), st.cut) +
    btn('copy', '📋', t('copy'), shortcutLabel('copy'), st.copy) +
    btn('paste', '📌', t('paste'), shortcutLabel('paste'), st.paste) +
    btn('rename', '✏', t('rename'), shortcutLabel('rename'), st.rename) +
    btn('share', '↗', t('share'), '', st.share) +
    btn('delete', '🗑', t('trash'), shortcutLabel('delete'), st.delete) +
    '<span class="cmd-sep"></span>' +
    btn('sort', '↕', t('sort'), '', st.sort) +
    btn('view', '▦', t('view'), '', st.view) +
    btn('refresh', '⟳', t('refresh'), shortcutLabel('refresh'), true) +
    '<span class="cmd-sep"></span>' +
    '<span class="cmd-power" role="group" aria-label="' + esc(t('powerTools')) + '">' +
    '<span class="cmd-group-label">' + esc(t('powerTools')) + '</span>' +
    btn('queue', POWER_ICONS.queue, t('queue'), shortcutLabel('copyQueue'), st.queue) +
    btn('duplicates', POWER_ICONS.duplicates, t('duplicatesShort'), shortcutLabel('findDuplicates'), st.duplicates) +
    btn('diskUsage', POWER_ICONS.diskUsage, t('diskUsageShort'), shortcutLabel('diskUsage'), st.diskUsage) +
    btn('bulkRename', POWER_ICONS.bulkRename, t('bulkRenameShort'), shortcutLabel('bulkRename'), st.bulkRename) +
    '</span>' +
    btn('overflow', '⋯', t('more'), '', st.overflow);
  // Queue button carries an active-job badge + mini progress bar.
  const qBtn = bar.querySelector('[data-cmd="queue"]');
  if (qBtn) {
    qBtn.insertAdjacentHTML('beforeend',
      '<span class="cmd-badge hidden"></span><span class="cmd-progress"><i></i></span>');
    qBtn.title = t('queue') + ' — ' + t('queueTip') +
      (shortcutLabel('copyQueue') ? ' (' + shortcutLabel('copyQueue') + ')' : '');
  }
  const dupBtn = bar.querySelector('[data-cmd="duplicates"]');
  if (dupBtn) dupBtn.title = t('duplicates') + ' — ' + t('duplicatesTip') +
    (shortcutLabel('findDuplicates') ? ' (' + shortcutLabel('findDuplicates') + ')' : '');
  const duBtn = bar.querySelector('[data-cmd="diskUsage"]');
  if (duBtn) duBtn.title = t('diskUsage') + ' — ' + t('diskUsageTip') +
    (shortcutLabel('diskUsage') ? ' (' + shortcutLabel('diskUsage') + ')' : '');
  const brBtn = bar.querySelector('[data-cmd="bulkRename"]');
  if (brBtn) brBtn.title = t('bulkRename') + ' — ' + t('bulkRenameTip') +
    (shortcutLabel('bulkRename') ? ' (' + shortcutLabel('bulkRename') + ')' : '');
  const on = (id, fn) => { const b = bar.querySelector(`[data-cmd="${id}"]`); if (b) b.onclick = e => fn(e, b); };
  on('new', (e, b) => menuAt([
    { label: t('newFolder'), icon: '📁', fn: () => newItem(i, true) },
    { label: t('newFile'), icon: '📄', fn: () => newItem(i, false) },
    { label: t('createShortcut'), icon: '🔗', disabled: !sel.length, fn: async () => {
      for (const en of sel) await window.yz.shellShortcut(en.path, tab.path, en.name);
      toast('🔗 ' + t('shortcutCreated')); refreshPane(i); } },
  ], b));
  on('cut', () => copySelected(i, 'cut'));
  on('copy', () => copySelected(i, 'copy'));
  on('paste', () => pasteInto(i));
  on('rename', () => renameSelected(i));
  on('share', () => shareSelected(i));
  on('delete', () => deleteSelected(i, false));
  on('sort', (e, b) => showSortMenu(i, b));
  on('view', (e, b) => showViewMenu(i, b));
  on('refresh', () => refreshPane(i, true, true)); // explicit Refresh button
  on('queue', () => toggleQueueDrawer());
  on('duplicates', () => toolDuplicates(i));
  on('diskUsage', () => toolDiskUsage(i));
  on('bulkRename', () => bulkRenameModal(i));
  on('overflow', (e, b) => showOverflowMenu(i, b));
  updateQueueBadge();
}
const updateCommandBar = renderCommandBar;

function applyLayout() {
  settings.layout = L.normalizeLayout(settings.layout);
  const lay = settings.layout;
  const sb = $('#sidebar'); if (sb) sb.style.width = lay.sidebarW + 'px';
  const sp = $('#sidePanes'); if (sp) sp.style.width = lay.sideW + 'px';
  const q = $('#queueDrawer'); if (q) q.style.height = lay.queueH + 'px';
  panes.forEach((pn, j) => {
    if (!pn.el) return;
    pn.el.style.flex = settings.dual ? (j === 0 ? lay.dualRatio : 1 - lay.dualRatio) + ' 1 0' : '1 1 0';
  });
  const sideVisible = !!(settings.detailsPane || settings.previewPane);
  $('#splitSide').classList.toggle('hidden', !sideVisible);
}
function wireSplitter(el, key, axis, invert) {
  if (!el || el._wired) return; el._wired = true;
  const dflt = L.LAYOUT_LIMITS[key][2];
  el.addEventListener('dblclick', () => {
    settings.layout = L.normalizeLayout(settings.layout);
    settings.layout[key] = dflt; saveSettings(); applyLayout();
    panes.forEach((pn, j) => { if (pn.el) renderList(j, false); });
  });
  el.addEventListener('keydown', e => {
    const step = (e.key === 'ArrowLeft' || e.key === 'ArrowUp') ? -10
      : (e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 10 : 0;
    if (!step) return;
    e.preventDefault();
    settings.layout = L.normalizeLayout(settings.layout);
    const delta = key === 'dualRatio' ? step / 1000 : step;
    settings.layout[key] = L.clampSplitter(key, settings.layout[key] + delta * (invert ? -1 : 1));
    saveSettings(); applyLayout();
  });
  el.addEventListener('mousedown', e => {
    e.preventDefault();
    el.classList.add('dragging');
    const startPos = axis === 'x' ? e.clientX : e.clientY;
    settings.layout = L.normalizeLayout(settings.layout);
    const startVal = settings.layout[key];
    const totalW = $('#panes').clientWidth || 1;
    const rtl = document.documentElement.dir === 'rtl';
    const move = mv => {
      let d = (axis === 'x' ? mv.clientX : mv.clientY) - startPos;
      if (axis === 'x' && rtl) d = -d;
      if (invert) d = -d;
      const next = key === 'dualRatio' ? startVal + d / totalW : startVal + d;
      settings.layout[key] = L.clampSplitter(key, next);
      applyLayout();
    };
    const up = () => {
      el.classList.remove('dragging');
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      saveSettings();
      panes.forEach((pn, j) => { if (pn.el) renderList(j, false); });
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  });
}
function wireSplitters() {
  wireSplitter($('#splitSidebar'), 'sidebarW', 'x', false);
  wireSplitter($('#splitSide'), 'sideW', 'x', true);
  wireSplitter($('#splitQueue'), 'queueH', 'y', true);
  const dual = $('#splitDual');
  if (dual) wireSplitter(dual, 'dualRatio', 'x', false);
}

/* Drives: instant from cache/fast list, details merge in background. */
/* Explicit user action only: 'explicit-refresh' | 'details-pane' |
   'drive-menu' | 'format-eject'. Never called from timers/idle/watchers. */
async function refreshDriveDetails(reason) {
  try {
    const merged = await window.yz.driveDetails(reason);
    if (merged && merged.length) {
      driveDetails = merged;
      settings.driveCache = L.normalizeDriveCache(merged);
      saveSettings();
      renderSidebar();
      panes.forEach((pn, j) => {
        const tb = curTab(j);
        if (pn.el && tb && tb.type === 'thispc') {
          const sel = new Set(tb.selection);
          tb.entries = driveDetails.map(driveEntry);
          tb.selection = sel;
          applyDisplay(j);
        }
      });
    }
  } catch {}
}
function onDrivesChanged(fast) {
  const merged = L.mergeDriveDetails(fast, driveDetails);
  driveDetails = merged;
  settings.driveCache = L.normalizeDriveCache(merged);
  saveSettings();
  renderSidebar();
  panes.forEach((pn, j) => {
    const tb = curTab(j);
    if (pn.el && tb && tb.type === 'thispc') { tb.entries = driveDetails.map(driveEntry); applyDisplay(j); }
  });
  // v0.4.2: USB in/out spawns nothing. New drive shows a generic label
  // until the user explicitly refreshes or opens its Details pane.
}

/* ---------- navigation / loading ---------- */
async function loadTab(i, tab) {
  tab.loading = true; tab.entries = []; tab.selection.clear(); tab.anchor = -1; tab.error = null;
  renderStatus(i);
  try {
    if (tab.type === 'thispc') {
      const t0 = performance.now();
      // Instant: cache/fast list already in memory; details refresh async.
      if (!driveDetails.length) driveDetails = L.normalizeDriveCache(settings.driveCache);
      tab.entries = driveDetails.map(driveEntry);
      tab.listMs = Math.round(performance.now() - t0);
      // No spawn on navigation: cached/generic drive labels only.
    } else if (tab.type === 'gallery') {
      const t0 = performance.now();
      tab.entries = await window.yz.gallery(tab.path);
      tab.listMs = Math.round(performance.now() - t0);
    } else if (tab.type === 'ftp') {
      const t0 = performance.now();
      tab.entries = await window.yz.ftpList(tab.ftpSessionId, tab.path);
      tab.listMs = Math.round(performance.now() - t0);
    } else if (tab.type === 'zip') {
      const t0 = performance.now();
      const raw = await window.yz.zipList(tab.path);
      tab.entries = raw.map(e => { const ext = e.isDir ? '' : (e.name.split('.').pop() || '').toLowerCase();
        const grp = e.isDir ? 'folder' : ({jpg:'image',jpeg:'image',png:'image',gif:'image',webp:'image',mp4:'video',mkv:'video',mp3:'audio',wav:'audio',zip:'archive',pdf:'doc',txt:'text',md:'text',exe:'exe'}[ext] || 'file');
        return { ...e, path: e.name, ext, group: grp }; });
      tab.listMs = Math.round(performance.now() - t0);
    } else {
      const requestId = 'list-' + (++reqSeq);
      pendingLists.set(requestId, { pane: i, tab });
      const res = await window.yz.listDir({ path: tab.path, requestId });
      pendingLists.delete(requestId);
      tab.listMs = res.ms;
    }
  } catch (e) {
    tab.error = String(e.message || e).replace(/^Error invoking remote method '[^']+': Error: /, '');
    toast('⚠ ' + tab.error);
  }
  tab.loading = false;
  applyDisplay(i); syncToolbar(i); renderCrumbs(i); renderTabs(i);
  markSidebarActive(); registerWatchers(); updateSidePanes();
  settings.lastPaths = panes.map(p => { const tb = p.tabs[p.active]; return tb && tb.type === 'local' ? tb.path : null; }).filter(Boolean);
  window.yz.settingsSet(settings);
}
window.yz.onDirChunk(({ requestId, entries }) => {
  const ctx = pendingLists.get(requestId); if (!ctx) return;
  ctx.tab.entries.push(...entries);
  if (ctx.tab.entries.length % 4000 < 800) applyDisplay(ctx.pane);
});
function navigate(i, pathStr, opts = {}) {
  const tab = curTab(i);
  if (opts.type && opts.type !== tab.type) { /* type change handled by caller creating tab */ }
  tab.path = pathStr;
  if (!opts.skipHistory) {
    tab.history = tab.history.slice(0, tab.histIdx + 1);
    tab.history.push(pathStr); tab.histIdx = tab.history.length - 1;
  }
  loadTab(i, tab);
}
function navHistory(i, delta) {
  const tab = curTab(i);
  const next = tab.histIdx + delta;
  if (next < 0 || next >= tab.history.length) return;
  tab.histIdx = next;
  navigate(i, tab.history[next], { skipHistory: true });
}
function newTab(i, pathStr, fromTab) {
  const pane = panes[i];
  const tab = makeTab(fromTab && fromTab.type !== 'local'
    ? { type: fromTab.type, path: pathStr, ftpSessionId: fromTab.ftpSessionId, host: fromTab.host }
    : { path: pathStr });
  pane.tabs.splice(pane.active + 1, 0, tab);
  pane.active++;
  renderTabs(i); loadTab(i, tab);
}
function closeTab(i, idx) {
  const pane = panes[i];
  if (pane.tabs.length === 1) return;
  pane.tabs.splice(idx, 1);
  pane.active = Math.max(0, Math.min(pane.active, pane.tabs.length - 1));
  renderTabs(i); renderCrumbs(i); renderColHead(i); renderList(i, true); renderStatus(i); syncToolbar(i);
}
async function addressGo(i, value) {
  const s = value.trim(); if (!s) return;
  if (/^ftp:/i.test(s)) {
    try {
      const parsed = L.parseFtpInput(s, 21, '/');
      if (parsed.error) { toast('⚠ ' + t('ftpHostInvalid')); return; }
      await ftpPrompt(i, { host: parsed.host, port: parsed.port,
        user: parsed.user, path: parsed.path });
    } catch (e) { toast('⚠ ' + e.message); }
    return;
  }
  if (/^zip:\/\//i.test(s)) { openZipTab(i, s.slice(6)); return; }
  const tab = curTab(i);
  if (tab.type !== 'local') { const pane = panes[i]; pane.tabs[pane.active] = makeTab({ path: s }); renderTabs(i); loadTab(i, curTab(i)); return; }
  navigate(i, s);
}
function openZipTab(i, zipPath) {
  const pane = panes[i];
  const tab = makeTab({ type: 'zip', path: zipPath });
  pane.tabs.splice(pane.active + 1, 0, tab); pane.active++;
  renderTabs(i); loadTab(i, tab);
}
async function openEntry(i, e) {
  const tab = curTab(i);
  if (tab.type === 'thispc') {
    const pane = panes[i];
    pane.tabs[pane.active] = makeTab({ path: e.path });
    renderTabs(i); loadTab(i, curTab(i));
    return;
  }
  if (e.isDir) {
    if (settings.folderOptions && settings.folderOptions.sameWindow === false) newTab(i, e.path);
    else navigate(i, e.path);
    return;
  }
  if (tab.type === 'ftp') { await ftpDownload(i, [e]); return; }
  if (tab.type === 'zip') { toast(t('extractHere')); return; }
  if ((e.ext || '').toLowerCase() === 'zip') { openZipTab(i, e.path); return; }
  const r = await window.yz.open(e.path);
  if (!r.ok) toast('⚠ ' + r.error);
}


/* ---------- v0.4.3 customizable shortcuts ---------- */
function shortcuts() { return L.normalizeShortcuts(settings.shortcuts); }
function shortcutLabel(action) { return shortcuts()[action] || ''; }
function runShortcutAction(action, i) {
  const tab = curTab(i); if (!tab) return true;
  switch (action) {
    case 'copy': copySelected(i, 'copy'); break;
    case 'cut': copySelected(i, 'cut'); break;
    case 'paste': pasteInto(i); break;
    case 'rename': renameSelected(i); break;
    case 'delete': deleteSelected(i, false); break;
    case 'deletePerm': deleteSelected(i, true); break;
    case 'refresh': refreshPane(i, true, true); break;
    case 'search': { const el = $('#globalSearch'); el.focus(); el.select(); break; }
    case 'newFolder': newItem(i, true); break;
    case 'newTab': newTab(i, tab.path, tab); break;
    case 'closeTab': closeTab(i, panes[i].active); break;
    case 'dualPane': toggleDual(); break;
    case 'preview': settings.previewPane = !settings.previewPane; saveSettings(); updateSidePanes(); applyLayout(); break;
    case 'details': settings.detailsPane = !settings.detailsPane; saveSettings(); updateSidePanes(); applyLayout(); break;
    case 'selectAll': selectAll(i); break;
    case 'selectNone': selectNone(i); break;
    case 'invertSelection': invertSelection(i); break;
    case 'undo': doUndo(); break;
    case 'copyQueue': toggleQueueDrawer(); break;
    case 'findDuplicates': toolDuplicates(i); break;
    case 'diskUsage': toolDiskUsage(i); break;
    case 'bulkRename': bulkRenameModal(i); break;
    case 'addressBar': { const el = panes[i].el && panes[i].el.querySelector('.address'); if (el) { el.focus(); el.select(); } break; }
    default: return false;
  }
  return true;
}
function handleShortcut(e, i) {
  const combo = L.shortcutFromEvent(e);
  if (!combo) return false;
  const action = L.actionForShortcut(settings.shortcuts, combo);
  if (!action) return false;
  e.preventDefault();
  return runShortcutAction(action, i);
}

/* ---------- keyboard ---------- */
function onListKey(i, e) {
  const tab = curTab(i);
  const cols = layoutFor(i).cols;
  const move = d => {
    e.preventDefault();
    const idx = Math.max(0, Math.min(tab.displayed.length - 1, tab.focusIdx + d));
    if (e.shiftKey && tab.anchor >= 0) {
      tab.selection.clear();
      const [a, b] = [Math.min(tab.anchor, idx), Math.max(tab.anchor, idx)];
      for (let k = a; k <= b; k++) tab.selection.add(tab.displayed[k].path);
      tab.focusIdx = idx; renderRows(i); renderStatus(i);
    } else selectOnly(i, idx);
    const wrap = panes[i].el.querySelector('.listwrap');
    const row = (tab.rows || []).find(r => r.items.some(it => it.idx === idx));
    if (row) {
      if (row.top < wrap.scrollTop) wrap.scrollTop = row.top;
      else if (row.top + row.height > wrap.scrollTop + wrap.clientHeight) wrap.scrollTop = row.top - wrap.clientHeight + row.height;
    }
    renderRows(i);
  };
  if (e.key === 'ArrowDown') move(cols);
  else if (e.key === 'ArrowUp') move(-cols);
  else if (e.key === 'ArrowRight' && layoutFor(i).cols > 1) move(1);
  else if (e.key === 'ArrowLeft' && layoutFor(i).cols > 1) move(-1);
  else if (e.key === 'Enter' && tab.displayed[tab.focusIdx]) openEntry(i, tab.displayed[tab.focusIdx]);
  else if (e.key === 'Backspace') { e.preventDefault(); if (tab.type !== 'zip') navigate(i, parentPath(tab.path)); }
  else if (e.key === ' ' && tab.displayed[tab.focusIdx]) { e.preventDefault(); previewModal(tab.displayed[tab.focusIdx]); }
  else handleShortcut(e, i);
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { hideModal(); hideMenus(); return; }
  if (e.target.matches('input,textarea,select')) return; // typing: native edit keys win
  if (e.target.closest && e.target.closest('.listwrap')) return; // onListKey handles
  handleShortcut(e, activePane);
});

/* ---------- modal helpers ---------- */
function showModal(html) { $('#modal').innerHTML = html; $('#modalBackdrop').classList.remove('hidden'); }
function hideModal() { $('#modalBackdrop').classList.add('hidden'); $('#modal').innerHTML = ''; }
$('#modalBackdrop').addEventListener('mousedown', e => { if (e.target.id === 'modalBackdrop') hideModal(); });
function confirmModal(message, danger) {
  return new Promise(resolve => {
    showModal(`<h2>${esc(message)}</h2><div class="modal-actions">
      <button class="btn" id="mCancel">${esc(t('cancel'))}</button>
      <button class="btn ${danger ? 'danger' : 'primary'}" id="mOk">${esc(t('ok'))}</button></div>`);
    $('#mCancel').onclick = () => { hideModal(); resolve(false); };
    $('#mOk').onclick = () => { hideModal(); resolve(true); };
  });
}
function promptModal(title, label, initial = '', password = false, opts = {}) {
  return new Promise(resolve => {
    showModal(`<h2>${esc(title)}</h2><label>${esc(label)}</label>
      <input id="mInput" type="${password ? 'password' : 'text'}" value="${esc(initial)}">
      <div class="modal-actions"><button class="btn" id="mCancel">${esc(t('cancel'))}</button>
      <button class="btn primary" id="mOk">${esc(t('ok'))}</button></div>`);
    const input = $('#mInput'); input.focus();
    // Explorer rename: select basename, keep extension unselected.
    if (opts.selectBasename) {
      const dot = initial.lastIndexOf('.');
      input.setSelectionRange(0, dot > 0 ? dot : initial.length);
    } else input.select();
    // Right-click edit menu inside the input (Cut/Copy/Paste/Select all).
    input.addEventListener('contextmenu', ev => {
      ev.preventDefault(); ev.stopPropagation();
      // Capture selection now: clicking the menu moves focus and can
      // collapse it. Menu z-index is above the modal (v0.4.5 fix).
      const selStart = input.selectionStart, selEnd = input.selectionEnd;
      const hasSel = selStart !== selEnd;
      const selectedText = input.value.slice(selStart, selEnd);
      const copyText = async txt => {
        input.focus(); input.setSelectionRange(selStart, selEnd);
        try { if (document.execCommand('copy')) return true; } catch {}
        try { await navigator.clipboard.writeText(txt); return true; } catch { return false; }
      };
      showMenu([
        { label: t('cut'), icon: '✂', disabled: !hasSel, fn: async () => {
          if (await copyText(selectedText)) {
            input.setRangeText('', selStart, selEnd, 'end'); input.focus();
          } } },
        { label: t('copy'), icon: '📋', disabled: !hasSel, fn: async () => {
          if (await copyText(selectedText)) toast('📋 ' + t('nameCopied'));
          input.focus(); input.setSelectionRange(selStart, selEnd); } },
        { label: t('paste'), icon: '📌', fn: async () => {
          input.focus(); input.setSelectionRange(selStart, selEnd);
          try { if (!document.execCommand('paste')) throw new Error('paste');
          } catch {
            try { const txt = await navigator.clipboard.readText();
              input.setRangeText(txt, selStart, selEnd, 'end'); } catch {}
          }
          input.focus(); } },
        { label: t('selectAll'), icon: '☑', fn: () => { input.focus(); input.select(); } },
      ], ev.clientX, ev.clientY);
    });
    const done = v => { hideModal(); resolve(v); };
    $('#mCancel').onclick = () => done(null);
    $('#mOk').onclick = () => done(input.value);
    input.onkeydown = e => { if (e.key === 'Enter') done(input.value); };
  });
}


/* ---------- generic menus (View / Sort / overflow / submenus) ---------- */
function buildMenuEl(menu, items, level) {
  menu.innerHTML = '';
  for (const item of items) {
    if (item.sep) { const d = document.createElement('div'); d.className = 'sep'; menu.appendChild(d); continue; }
    const b = document.createElement('button');
    b.disabled = !!item.disabled;
    if (item.title) b.title = item.title;
    b.innerHTML = `<span class="check">${item.checked ? '●' : ''}</span>` +
      `<span class="micon">${item.icon || ''}</span><span class="mlabel">${esc(item.label)}</span>` +
      (item.hint ? `<span class="mhint">${esc(item.hint)}</span>` : '') +
      (item.submenu ? '<span class="submenu-arrow">›</span>' : '');
    const openSub = () => {
      if (!item.submenu) return;
      const r = b.getBoundingClientRect();
      const rtl = document.documentElement.dir === 'rtl';
      showMenu(item.submenu, rtl ? r.left - 250 : r.right - 4, r.top - 5, level + 1);
    };
    b.onclick = ev => {
      if (item.submenu) { openSub(); return; }
      hideMenus(); if (item.fn) item.fn(ev);
    };
    if (item.submenu) b.onmouseenter = openSub;
    else if (level === 0) b.onmouseenter = () => $('#ctxSubmenu').classList.add('hidden');
    b.onkeydown = ev => {
      const btns = [...menu.querySelectorAll('button:not(:disabled)')];
      const idx = btns.indexOf(b);
      if (ev.key === 'ArrowDown') { ev.preventDefault(); (btns[idx + 1] || btns[0]).focus(); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); (btns[idx - 1] || btns[btns.length - 1]).focus(); }
      else if (ev.key === 'ArrowRight' && item.submenu) { ev.preventDefault(); openSub();
        const sub = $('#ctxSubmenu').querySelector('button:not(:disabled)'); if (sub) sub.focus(); }
      else if (ev.key === 'ArrowLeft' && level > 0) { ev.preventDefault(); $('#ctxSubmenu').classList.add('hidden');
        const first = $('#ctxMenu').querySelector('button:not(:disabled)'); if (first) first.focus(); }
      else if (ev.key === 'Escape') { ev.preventDefault(); hideMenus(); }
    };
    menu.appendChild(b);
  }
}
function showMenu(items, x, y, level = 0) {
  if (level === 0) hideMenus();
  const menu = level === 0 ? $('#ctxMenu') : $('#ctxSubmenu');
  buildMenuEl(menu, items, level);
  menu.classList.remove('hidden');
  const w = Math.max(240, menu.offsetWidth || 240);
  menu.style.left = Math.max(6, Math.min(x, innerWidth - w - 8)) + 'px';
  menu.style.top = Math.max(6, Math.min(y, innerHeight - menu.offsetHeight - 10)) + 'px';
  menu.style.maxHeight = (innerHeight - 16) + 'px';
  if (level === 0) { const first = menu.querySelector('button:not(:disabled)'); if (first) first.focus({ preventScroll: true }); }
}
function menuAt(items, anchorEl) {
  const r = anchorEl.getBoundingClientRect();
  showMenu(items, r.left, r.bottom + 4);
}
const VIEW_MENU = [['xlIcons','xlIcons'],['largeIcons','largeIcons'],['mediumIcons','mediumIcons'],
  ['smallIcons','smallIcons'],['list','list'],['details','details'],['tiles','tiles'],['content','content']];
function showViewMenu(i, anchor) {
  const mode = paneView(i);
  const items = VIEW_MENU.map(([m, label]) => ({ label: t(label), checked: mode === m, fn: () => setPaneView(i, m) }));
  items.push({ sep: true });
  items.push({ label: t('detailsPane'), checked: !!settings.detailsPane, fn: () => { settings.detailsPane = !settings.detailsPane; saveSettings(); updateSidePanes(); } });
  items.push({ label: t('previewPane'), checked: !!settings.previewPane, fn: () => { settings.previewPane = !settings.previewPane; saveSettings(); updateSidePanes(); } });
  items.push({ label: t('show'), submenu: [
    { label: t('hiddenItems'), checked: !!settings.showHidden, fn: () => { settings.showHidden = !settings.showHidden; saveSettings(); panes.forEach((p, j) => { if (p.el) applyDisplay(j); }); } },
    { label: t('extensions'), checked: settings.showExtensions !== false, fn: () => { settings.showExtensions = !(settings.showExtensions !== false); saveSettings(); panes.forEach((p, j) => { if (p.el) renderRows(j); }); } },
    { label: t('checkBoxes'), checked: !!settings.checkBoxes, fn: () => { settings.checkBoxes = !settings.checkBoxes; saveSettings(); panes.forEach((p, j) => { if (p.el) renderRows(j); }); } },
    { label: t('compact'), checked: !!settings.compact, fn: () => { settings.compact = !settings.compact; saveSettings(); panes.forEach((p, j) => { if (p.el) renderList(j, false); }); } },
  ]});
  menuAt(items, anchor);
}
function showSortMenu(i, anchor) {
  const tab = curTab(i);
  const hasCompressed = tab.type === 'zip' || tab.entries.some(e => e.sizeOnDisk > 0 || e.compressedSize != null);
  const sortItem = (key, label, extra = {}) => ({ label: t(label), checked: tab.sortKey === key,
    fn: () => { tab.sortKey = key; settings.sortKey = key; saveSettings(); applyDisplay(i); }, ...extra });
  const groupItem = (g, label) => ({ label: t(label), checked: tab.groupBy === g,
    fn: () => { tab.groupBy = g; tab.collapsed.clear(); settings.groupBy = g; saveSettings(); applyDisplay(i); } });
  menuAt([
    sortItem('name', 'name'),
    sortItem('mtime', 'dateModified'),
    sortItem('birthtime', 'dateCreated'),
    sortItem('type', 'type'),
    sortItem('size', 'size'),
    sortItem('compressedSize', 'compressedSize', hasCompressed ? { title: t('compressedLocalNote') } : { disabled: true, title: t('compressedLocalNote') }),
    { label: t('more') + '…', fn: () => columnChooserModal(i) },
    { sep: true },
    { label: t('ascending'), checked: tab.sortDir > 0, fn: () => { tab.sortDir = 1; settings.sortDir = 1; saveSettings(); applyDisplay(i); } },
    { label: t('descending'), checked: tab.sortDir < 0, fn: () => { tab.sortDir = -1; settings.sortDir = -1; saveSettings(); applyDisplay(i); } },
    { label: t('foldersFirst'), checked: tab.foldersFirst, fn: () => { tab.foldersFirst = !tab.foldersFirst; settings.foldersFirst = tab.foldersFirst; saveSettings(); applyDisplay(i); } },
    { sep: true },
    { label: t('groupBy'), submenu: [
      groupItem('none', 'groupNone'), groupItem('name', 'groupName'), groupItem('type', 'groupType'),
      groupItem('date', 'groupDate'), groupItem('size', 'groupSize'),
    ]},
  ], anchor);
}
function columnChooserModal(i) {
  const all = ['size', 'compressedSize', 'mtime', 'birthtime', 'type', 'extension'];
  showModal(`<h2>${esc(t('chooseColumns'))}</h2>` +
    all.map(c => `<label class="checkline"><input type="checkbox" data-col="${c}" ${(settings.columns || []).includes(c) ? 'checked' : ''}> ${esc(t(COLUMN_DEFS[c].label))}</label>`).join('') +
    `<p style="color:var(--muted);font-size:12px;margin-top:10px">${esc(t('compressedLocalNote'))}</p>
    <div class="modal-actions"><button class="btn" id="mResetCols">${esc(t('resetColumns'))}</button>
    <button class="btn" id="mCancel">${esc(t('cancel'))}</button>
    <button class="btn primary" id="mOk">${esc(t('ok'))}</button></div>`);
  $('#mResetCols').onclick = () => { settings.columnWidths = null; saveSettings(); renderColHead(i); renderRows(i); };
  $('#mCancel').onclick = hideModal;
  $('#mOk').onclick = () => {
    settings.columns = all.filter(c => document.querySelector(`[data-col="${c}"]`).checked);
    saveSettings(); hideModal();
    setPaneView(i, 'details');
  };
}
function selectAll(i) { const tab = curTab(i); tab.selection = new Set(tab.displayed.map(e => e.path)); renderRows(i); renderStatus(i); updateSidePanes(); }
function selectNone(i) { const tab = curTab(i); tab.selection.clear(); renderRows(i); renderStatus(i); updateSidePanes(); }
function invertSelection(i) {
  const tab = curTab(i);
  tab.selection = new Set(tab.displayed.filter(e => !tab.selection.has(e.path)).map(e => e.path));
  renderRows(i); renderStatus(i); updateSidePanes();
}
async function doUndo() {
  const top = undoStack.peek();
  if (!top) { toast(t('nothingToUndo')); return; }
  try { await undoStack.undo(); toast('↩ ' + t('undoDone') + ': ' + top.label); }
  catch (e) { toast('⚠ ' + (e.message || e)); }
  const tab = curTab(); if (tab && tab.type === 'local') loadTab(activePane, tab);
}
function showOverflowMenu(i, anchor) {
  const tab = curTab(i), sel = selectedEntries(i);
  const top = undoStack.peek();
  const tool = name => async () => {
    try { await window.yz.shellTool(name); } catch (e) { toast('⚠ ' + (e.message || e)); } };
  menuAt([
    { label: t('undo') + (top ? ' — ' + top.label : ''), icon: '↩', disabled: !top, title: t('deleteNoUndo'), fn: doUndo },
    { sep: true },
    { label: t('connectMediaServer'), icon: '📡', fn: async () => { toast(t('mediaServerNote')); await tool('networkPlaces')(); } },
    { label: t('addNetworkLocation'), icon: '➕', fn: () => addNetworkLocation() },
    { label: t('mapDrive'), icon: '🌐', fn: tool('mapDrive') },
    { label: t('disconnectDrive'), icon: '🚫', fn: tool('disconnectDrive') },
    { sep: true },
    { label: t('selectAll'), icon: '☑', fn: () => selectAll(i) },
    { label: t('selectNone'), icon: '☐', fn: () => selectNone(i) },
    { label: t('invertSelection'), fn: () => invertSelection(i) },
    { sep: true },
    { label: t('pinQuick'), icon: '📌', disabled: tab.type !== 'local', fn: () => pinToQuickAccess(i) },
    { label: t('properties'), icon: 'ℹ', disabled: !sel.length, title: 'Show the properties for the selected item.', fn: () => propertiesModal(sel[0]) },
    { label: t('systemAbout'), icon: '🖥', fn: async () => {
      try { await window.yz.openExternal('ms-settings:about'); } catch (e) { toast('⚠ ' + (e.message || e)); } } },
    { label: t('folderOptions'), icon: '⚙', fn: () => folderOptionsModal() },
    { label: t('options'), fn: () => optionsModal() },
    { sep: true },
    { label: t('powerTools') + ': ' + t('queue') +
        (L.queueBadge(queueJobs).active ? ' (' + L.queueBadge(queueJobs).active + ')' : ''),
      hint: shortcutLabel('copyQueue'), fn: () => toggleQueueDrawer() },
    { label: t('powerTools') + ': ' + t('duplicates'), hint: shortcutLabel('findDuplicates'),
      disabled: !(tab.type === 'local' || (tab.type === 'thispc' && sel.length)),
      fn: () => toolDuplicates(i) },
    { label: t('powerTools') + ': ' + t('diskUsage'), hint: shortcutLabel('diskUsage'),
      disabled: !(tab.type === 'local' || (tab.type === 'thispc' && sel.length)),
      fn: () => toolDiskUsage(i) },
    { label: t('powerTools') + ': ' + t('bulkRename'), hint: shortcutLabel('bulkRename'),
      disabled: !(tab.type === 'local' && sel.length >= 2), fn: () => bulkRenameModal(i) },
  ], anchor);
}
function pinToQuickAccess(i) {
  const tab = curTab(i), sel = selectedEntries(i).filter(e => e.isDir);
  const targets = sel.length ? sel.map(e => ({ name: e.name, path: e.path }))
    : (tab.type === 'local' ? [{ name: baseName(tab.path) || tab.path, path: tab.path }] : []);
  settings.quickAccess = settings.quickAccess || [];
  for (const tg of targets)
    if (!settings.quickAccess.some(q => q.path === tg.path)) settings.quickAccess.push(tg);
  saveSettings(); renderQuickAccess();
  toast('📌 ' + t('pinned'));
}
function renderQuickAccess() {
  const wrap = $('#quickAccess'); if (!wrap) return;
  wrap.innerHTML = '';
  // All drives live in Quick access (live-updated by the drive watcher).
  for (const d of driveDetails) {
    const entry = driveEntry(d);
    const b = sideButton(entry.name, driveIconHtml(d, 20), () => gotoLocal(d.root));
    b.dataset.nav = d.root; b.title = d.root;
    b.addEventListener('contextmenu', ev => {
      ev.preventDefault(); ev.stopPropagation();
      showDriveMenu(ev.clientX, ev.clientY, d.root, d);
    });
    wireDropTarget(b, () => d.root, activePane);
    wrap.appendChild(b);
  }
  (settings.quickAccess || []).forEach((q, idx) => {
    const b = sideButton(q.name, '📌', () => gotoLocal(q.path));
    b.title = q.path; b.dataset.nav = q.path;
    b.draggable = true;
    b.addEventListener('dragstart', ev => { ev.dataTransfer.setData('text/yz-quick', String(idx)); ev.stopPropagation(); });
    b.addEventListener('dragover', ev => { if ([...ev.dataTransfer.types].includes('text/yz-quick')) ev.preventDefault(); });
    b.addEventListener('drop', ev => {
      const from = +ev.dataTransfer.getData('text/yz-quick');
      if (isNaN(from) || from === idx) return;
      ev.preventDefault(); ev.stopPropagation();
      const [moved] = settings.quickAccess.splice(from, 1);
      settings.quickAccess.splice(idx, 0, moved);
      saveSettings(); renderQuickAccess();
    });
    b.addEventListener('contextmenu', ev => {
      ev.preventDefault();
      showMenu([{ label: t('unpinQuick'), fn: () => {
        settings.quickAccess.splice(idx, 1); saveSettings(); renderQuickAccess(); toast(t('unpinned'));
      } }], ev.clientX, ev.clientY);
    });
    wireDropTarget(b, () => q.path, activePane);
    wrap.appendChild(b);
  });
}

/* ---------- context menu ---------- */
function hideMenus() { $('#ctxMenu').classList.add('hidden'); $('#ctxSubmenu').classList.add('hidden'); $('#toolsMenu').classList.add('hidden'); }
document.addEventListener('mousedown', e => { if (!e.target.closest('.menu') && e.target.id !== 'btnTools') hideMenus(); });
async function runDetected(appId, action, paths, destDir) {
  try {
    toast('⏳ ' + appId + '…');
    const r = await window.yz.appsRun({ appId, action, paths, destDir: destDir || null });
    if (action === 'scan') {
      showModal(`<h2>🛡 ${esc(t('scanDone'))} — ${esc(r.app || appId)}</h2>
        <p>${r.ok ? esc(t('scanClean')) : esc(t('scanFound'))}</p>
        ${r.stdout || r.stderr ? `<pre style="white-space:pre-wrap;word-break:break-all;background:var(--bg);padding:10px;border-radius:8px;margin-top:10px;font-size:11px;max-height:40vh;overflow:auto">${esc((r.stdout || '') + (r.stderr || ''))}</pre>` : ''}
        <div class="modal-actions"><button class="btn primary" id="mOk">${esc(t('close'))}</button></div>`);
      $('#mOk').onclick = hideModal;
    } else if (destDir) {
      toast('✓ ' + destDir);
      const tab = curTab(); if (tab && tab.type === 'local') loadTab(activePane, tab);
    } else toast('▶ ' + (r.launched || appId));
  } catch (e) { toast('⚠ ' + (e.message || e)); }
}
async function nativeVerb(verbId, entry) {
  try {
    const r = await window.yz.shellVerb(verbId, entry.path);
    if (r.ok) return;
    toast('⚠ ' + t('nativeUnavailable'));
    propertiesModal(entry);
  } catch (e) { toast('⚠ ' + t('nativeUnavailable')); propertiesModal(entry); }
}
async function nativeProperties(entry) {
  try {
    const r = await window.yz.shellVerb('properties', entry.path);
    if (!r.ok) propertiesModal(entry);
  } catch { propertiesModal(entry); }
}
function placePath(id) { const pl = places.find(x => x.id === id); return pl ? pl.path : null; }
async function sendToAction(i, kind, sel) {
  const tab = curTab(i);
  const paths = sel.map(e => e.path);
  try {
    if (kind === 'desktopShortcut') {
      const desk = placePath('desktop');
      for (const e of sel) await window.yz.shellShortcut(e.path, desk, e.name);
      toast('🔗 ' + t('shortcutCreated'));
    } else if (kind === 'documents' || kind === 'downloads') {
      await enqueueCopy(paths, placePath(kind), false);
    } else if (kind === 'zip') {
      const name = (sel.length === 1 ? sel[0].name.replace(/\.[^.]+$/, '') : 'archive') + '.zip';
      const dest = joinPath(tab.path, name);
      await window.yz.zipCreate(paths, dest);
      toast('🗜 ' + t('archiveCreated') + ': ' + name);
      loadTab(i, tab);
    } else if (kind === 'mail') {
      await window.yz.mailto(sel.map(e => e.name).join(', '), paths.join('\n'));
    }
  } catch (e) { toast('⚠ ' + (e.message || e)); }
}
async function archiveWithApp(i, appId, sel) {
  const tab = curTab(i);
  const ext = appId === 'winrar' ? '.rar' : '.7z';
  const name = await promptModal(t(appId === 'winrar' ? 'winrarAdd' : 'sevenZipAdd'), t('zipName'),
    (sel.length === 1 ? sel[0].name.replace(/\.[^.]+$/, '') : 'archive') + ext);
  if (!name) return;
  await runDetected(appId, 'add', sel.map(e => e.path), joinPath(tab.path, name));
}
async function extractWithApp(i, appId, entry) {
  const dest = await window.yz.pickFolder();
  if (!dest) return;
  await runDetected(appId, 'extract', [entry.path], dest);
  navigate(i, dest);
}
function terminalDir(i, sel) {
  const tab = curTab(i);
  if (sel && sel.length === 1 && sel[0].isDir) return sel[0].path;
  if (tab.type === 'local') return tab.path;
  return homePath; // This PC / gallery / zip -> home
}
async function shellToolAction(tool) {
  try {
    const r = await window.yz.shellTool(tool);
    if (r && r.ok === false) toast('⚠ ' + (r.detail || t('nativeUnavailable')));
  } catch (e) { toast('⚠ ' + String(e.message || e).replace(/^Error invoking remote method '[^']+': Error: /, '')); }
}
async function openTerminalKind(kind, dir) {
  try {
    const r = await window.yz.openTerminal(kind, dir || homePath);
    if (r && r.ok) toast('💻 ' + r.launched);
    else toast('⚠ ' + t('adminDeclined'));
  } catch (e) { toast('⚠ ' + (e.message || e)); }
}
function terminalMenuItems(dir) {
  return [
    { label: t('terminalHere'), icon: '💻', fn: () => openTerminalKind('terminal', dir) },
    { label: t('powershellHere'), icon: '🔷', fn: () => openTerminalKind('powershell', dir) },
    { label: t('cmdHere'), icon: '⬛', fn: () => openTerminalKind('cmd', dir) },
    { sep: true },
    { label: t('powershellAdminHere'), icon: '🛡', disabled: false, fn: () => openTerminalKind('powershellAdmin', dir) },
    { label: t('cmdAdminHere'), icon: '🛡', disabled: false, fn: () => openTerminalKind('cmdAdmin', dir) },
  ];
}
function terminalHere(i, sel) { openTerminalKind('terminal', terminalDir(i, sel)); }
const CTX_ICONS = { open:'📂', openNewTab:'🗂', openNewWindow:'🪟', pinQuick:'📌', openWith:'▶',
  winrar:'🗜', sevenzip:'🗜', shareNative:'👥', restorePrevious:'🕘', pinToStartNative:'📌',
  copyAsPath:'🔗', sendTo:'➡', createShortcut:'🔗', cut:'✂', copy:'📋', paste:'📌',
  newFolder:'📁', newFile:'📄', rename:'✏', bulkRename:'✏', delete:'🗑', deletePerm:'⛔',
  selectAll:'☑', selectNone:'☐', invertSelection:'🔀', terminalHere:'💻', revealExplorer:'🧭',
  checksum:'🔐', duplicatesHere:'👯', diskUsageHere:'📊', browseZip:'🗜', extractHere:'📦',
  zipCreate:'🗜', showWindowsMenu:'⊞', properties:'⚙', download:'⬇',
  manageDrives:'🛠', mapDrive:'🌐', disconnectDrive:'🚫', addNetworkLocation:'➕',
  ejectDrive:'⏏', formatDrive:'💿', changeIcon:'🎨' };
let appsDetectStarted = false;
function ensureDetectedApps() {
  // Pure-filesystem detection (zero spawns), deferred to first explicit
  // context-menu open instead of idle/startup.
  if (appsDetectStarted) return; appsDetectStarted = true;
  window.yz.appsDetect().then(apps => { detectedApps = apps || []; }).catch(() => {});
}
function showCtx(i, x, y, ev) {
  ensureDetectedApps();
  const tab = curTab(i);
  const sel = selectedEntries(i);
  const single = sel.length === 1 ? sel[0] : null;
  const isArchive = !!(single && !single.isDir && ['zip','rar','7z','tar','gz','xz'].includes((single.ext || '').toLowerCase()));
  const model = L.contextMenuModel({
    tabType: tab.type, selCount: sel.length,
    singleIsDir: !!(single && single.isDir), singleIsArchive: isArchive,
    hasClipboard: !!clipboard, apps: detectedApps.map(a => a.id),
    isDrive: tab.type === 'thispc' && !!single && !!single.drive,
    isNetworkDrive: !!(single && single.drive && single.drive.isNetwork),
    isRemovable: !!(single && single.drive && L.isRemovableDrive(single.drive)),
  });
  const paths = sel.map(e => e.path);
  const appLabel = id => {
    const [appId, action] = id.split(':');
    if (appId === 'vlc') return t(action === 'play' ? 'playVlc' : 'addVlcPlaylist');
    if (appId === 'winrar') return 'WinRAR — ' + t(action === 'add' ? 'winrarAdd' : 'winrarExtract');
    if (appId === 'sevenzip') return '7-Zip — ' + t(action === 'add' ? 'sevenZipAdd' : 'sevenZipExtract');
    if (appId === 'gitbash') return t('gitBashHere');
    if (appId === 'gitgui') return t('gitGuiHere');
    if (appId === 'vscode') return t('openVsCode');
    if (appId === 'notepadpp') return t('openNotepadpp');
    if (appId === 'defender') return t('scanDefender');
    if (appId === 'bitdefender') return t('scanBitdefender');
    return id;
  };
  const actions = {
    open: () => openEntry(i, single),
    openNewTab: () => { if (single && single.isDir) newTab(i, single.path); else if (single) openEntry(i, single); },
    openNewWindow: () => window.yz.openWindow(single && single.isDir ? single.path : tab.path),
    pinQuick: () => pinToQuickAccess(i),
    shareNative: () => nativeVerb('share', single),
    restorePrevious: () => nativeVerb('restorePrevious', single),
    pinToStartNative: () => nativeVerb('pinToStart', single),
    copyName: () => { navigator.clipboard.writeText(sel.map(e => e.name).join('\n')); toast('📋 ' + t('nameCopied')); },
    copyNameNoExt: () => { navigator.clipboard.writeText(sel.map(e => L.nameWithoutExtension(e.name, e.isDir)).join('\n')); toast('📋 ' + t('nameCopied')); },
    copyAsPath: () => {
      const quoted = !!(ev && ev.shiftKey) !== !!settings.copyAsPathQuoted;
      navigator.clipboard.writeText(L.copyAsPathText(paths, quoted));
      toast('🔗 ' + t('pathCopied'));
    },
    createShortcut: async () => {
      try {
        for (const e of sel) await window.yz.shellShortcut(e.path, tab.path, e.name);
        toast('🔗 ' + t('shortcutCreated')); loadTab(i, tab);
      } catch (e) { toast('⚠ ' + (e.message || e)); }
    },
    cut: () => copySelected(i, 'cut'),
    copy: () => copySelected(i, 'copy'),
    paste: () => pasteInto(i),
    newFolder: () => newItem(i, true),
    newFile: () => newItem(i, false),
    rename: () => renameSelected(i),
    bulkRename: () => bulkRenameModal(i),
    delete: () => deleteSelected(i, false),
    deletePerm: () => deleteSelected(i, true),
    selectAll: () => selectAll(i),
    selectNone: () => selectNone(i),
    invertSelection: () => invertSelection(i),
    terminalHere: () => terminalHere(i, sel),
    revealExplorer: () => window.yz.reveal(single ? single.path : tab.path),
    checksum: () => toolChecksum(i),
    duplicatesHere: () => toolDuplicates(i),
    diskUsageHere: () => toolDiskUsage(i),
    browseZip: () => openZipTab(i, single.path),
    extractHere: () => extractZip(i, tab.type === 'zip' ? { path: tab.path } : single),
    zipCreate: () => toolZipCreate(i),
    showWindowsMenu: () => window.yz.reveal(single ? single.path : tab.path),
    properties: () => (tab.type === 'local' || tab.type === 'thispc') && single ? nativeProperties(single) : propertiesModal(single),
    download: () => ftpDownload(i, sel),
    manageDrives: () => shellToolAction('manage'),
    mapDrive: () => shellToolAction('mapDrive'),
    disconnectDrive: () => shellToolAction('disconnectDrive'),
    addNetworkLocation: () => addNetworkLocation(),
    changeIcon: () => changeIconModal(single),
  };
  const labels = {
    open: t('open'), openNewTab: t('openNewTab'), openNewWindow: t('openNewWindow'),
    pinQuick: t('pinQuick'), openWith: t('openWith'), winrar: 'WinRAR', sevenzip: '7-Zip',
    shareNative: t('shareNative'), restorePrevious: t('restorePrevious'),
    pinToStartNative: t('pinToStartNative'), copyAsPath: t('copyAsPath') + ((ev && ev.shiftKey) !== !!settings.copyAsPathQuoted ? ' ""' : ''),
    sendTo: t('sendTo'), createShortcut: t('createShortcut'), cut: t('cut'), copy: t('copy'),
    paste: t('paste'), newFolder: t('newFolder'), newFile: t('newFile'), rename: t('rename'),
    bulkRename: t('bulkRename'), delete: t('trash'), deletePerm: t('deletePerm'),
    selectAll: t('selectAll'), selectNone: t('selectNone'), invertSelection: t('invertSelection'),
    terminalHere: t('terminalHere'), copyName: t('copyName'), copyNameNoExt: t('copyNameNoExt'),
    revealExplorer: t('revealExplorer'), checksum: t('checksum'),
    duplicatesHere: t('duplicates'), diskUsageHere: t('diskUsage'), browseZip: t('browseZip'),
    extractHere: t('extractHere'), zipCreate: t('zipCreate'), showWindowsMenu: t('showWindowsMenu'),
    properties: t('properties'), download: t('download'), manageDrives: t('manageDrives'),
    mapDrive: t('mapDrive'), disconnectDrive: t('disconnectDrive'),
    addNetworkLocation: t('addNetworkLocation'), changeIcon: t('changeIcon'),
  };
  const sendLabels = { desktopShortcut: t('sendDesktopShortcut'), documents: t('sendDocuments'),
    downloads: t('sendDownloads'), zip: t('sendZip'), mail: t('sendMail') };
  const toItem = node => {
    if (node === 'sep') return { sep: true };
    if (typeof node === 'object') {
      if (node.id === 'terminalHere')
        return { label: t('terminalHere'), icon: '💻', submenu: terminalMenuItems(terminalDir(i, sel)) };
      return { label: labels[node.id] || node.id, icon: CTX_ICONS[node.id] || '',
        submenu: node.submenu.map(toItem) };
    }
    if (node.startsWith('sendto:')) {
      const kind = node.slice(7);
      return { label: sendLabels[kind] || kind, icon: '➡', fn: () => sendToAction(i, kind, sel) };
    }
    if (node.includes(':')) {
      const [appId, action] = node.split(':');
      return { label: appLabel(node), icon: appId === 'vlc' ? '🔶' : appId === 'defender' ? '🛡' : appId === 'bitdefender' ? '🅱' : '▶',
        fn: () => {
          if (action === 'add') archiveWithApp(i, appId, sel);
          else if (action === 'extract') extractWithApp(i, appId, single);
          else if (action === 'here') runDetected(appId, 'here', [single.path]);
          else runDetected(appId, action, paths);
        } };
    }
    return { label: labels[node] || node, icon: CTX_ICONS[node] || '', fn: actions[node] };
  };
  if (tab.type === 'thispc' && single && single.drive) {
    showMenu(driveMenuItems(single.path, single.drive), x, y);
    return;
  }
  if (tab.type === 'thispc') { showThisPcMenu(i, x, y); return; }
  showMenu(model.map(toItem), x, y);
}

/* ---------- file operations ---------- */
function selectedEntries(i) { const tab = curTab(i); return tab.displayed.filter(e => tab.selection.has(e.path)); }
function copySelected(i, mode) {
  const tab = curTab(i), sel = selectedEntries(i);
  if (!sel.length) return;
  if (tab.type === 'thispc') {
    clipboard = { mode: 'copy', paths: sel.map(s2 => s2.path), ftpSessionId: null, ftpPaths: null };
    toast('📋 ' + sel.length + ' ' + t('items')); renderCommandBar(); return;
  }
  clipboard = tab.type === 'ftp'
    ? { mode: 'copy', paths: [], ftpSessionId: tab.ftpSessionId, ftpPaths: sel.map(s => s.path) }
    : { mode, paths: sel.map(s => s.path), ftpSessionId: null, ftpPaths: null };
  toast((mode === 'cut' ? '✂ ' : '📋 ') + sel.length + ' ' + t('items')); renderCommandBar();
}
async function pasteInto(i) {
  const tab = curTab(i);
  if (!clipboard) return;
  if (clipboard.ftpPaths) { // FTP -> local download
    if (tab.type !== 'local') return;
    for (const remote of clipboard.ftpPaths) {
      try { await window.yz.ftpDownload(clipboard.ftpSessionId, remote, tab.path); }
      catch (e) { toast('⚠ ' + e.message); }
    }
    loadTab(i, tab); return;
  }
  if (tab.type === 'ftp') { // local -> FTP upload
    for (const local of clipboard.paths) {
      try { await window.yz.ftpUpload(tab.ftpSessionId, local, tab.path); }
      catch (e) { toast('⚠ ' + e.message); }
    }
    loadTab(i, tab); return;
  }
  if (tab.type === 'thispc') {
    const sel = selectedEntries(i).filter(e => e.drive);
    if (!sel.length) { toast('⚠ ' + t('thisPc')); return; }
    await enqueueCopy(clipboard.paths.filter(pth => pth !== sel[0].path), sel[0].path, clipboard.mode === 'cut');
    if (clipboard.mode === 'cut') clipboard = null;
    renderCommandBar(); return;
  }
  if (tab.type !== 'local') return;
  await enqueueCopy(clipboard.paths, tab.path, clipboard.mode === 'cut');
  if (clipboard.mode === 'cut') clipboard = null;
}
async function enqueueCopy(sources, destDir, move) {
  const names = sources.map(s => baseName(s));
  const existing = await window.yz.existsMany(destDir, names);
  let conflict = 'keepBoth';
  if (existing.length) {
    conflict = await new Promise(resolve => {
      showModal(`<h2>${esc(t('conflict'))}</h2><p style="color:var(--muted)">${esc(existing.join(', '))}</p>
        <div class="modal-actions">
          <button class="btn" data-c="skip">${esc(t('skip'))}</button>
          <button class="btn" data-c="overwrite">${esc(t('overwrite'))}</button>
          <button class="btn primary" data-c="keepBoth">${esc(t('keepBoth'))}</button>
        </div>`);
      document.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { hideModal(); resolve(b.dataset.c); });
    });
  }
  const id = 'job-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
  pendingJobUndo.set(id, { move, sources: sources.slice(), destDir });
  $('#queueDrawer').classList.remove('hidden'); $('#splitQueue').classList.remove('hidden'); applyLayout();
  await window.yz.queueEnqueue({ id, sources, destDir, move, conflict, verify: !!settings.verifyCopy });
}
/* ---------- drag and drop ---------- */
function onDragStart(i, e, idx, ev) {
  const tab = curTab(i);
  if (!tab.selection.has(e.path)) selectOnly(i, idx);
  const paths = [...curTab(i).selection];
  if (ev.altKey) { // drag OUT to Explorer / other apps via native OS drag
    ev.preventDefault();
    window.yz.startDrag(paths);
    return;
  }
  dragState = { paths, pane: i };
  ev.dataTransfer.setData('text/yz-paths', JSON.stringify(paths));
  ev.dataTransfer.setData('text/plain', paths.join('\n'));
  ev.dataTransfer.effectAllowed = 'copyMove';
}
function dragPathsFromEvent(e) {
  if (dragState && dragState.paths.length) return dragState.paths;
  try { const p = JSON.parse(e.dataTransfer.getData('text/yz-paths') || '[]'); if (p.length) return p; } catch {}
  if (e.dataTransfer.files && e.dataTransfer.files.length)
    return [...e.dataTransfer.files].map(f => window.yz.getPathForFile(f)).filter(Boolean);
  return [];
}
let dropBadge = null;
function showDropBadge(e, effect) {
  if (!dropBadge) { dropBadge = document.createElement('div'); dropBadge.className = 'drop-badge'; document.body.appendChild(dropBadge); }
  dropBadge.textContent = effect === 'move' ? '➡ ' + t('dropMove') : '＋ ' + t('dropCopy');
  dropBadge.style.left = (e.clientX + 16) + 'px';
  dropBadge.style.top = (e.clientY + 16) + 'px';
  dropBadge.classList.remove('hidden');
}
function hideDropBadge() { if (dropBadge) dropBadge.classList.add('hidden'); }
document.addEventListener('dragend', () => { dragState = null; hideDropBadge(); });
document.addEventListener('drop', () => { dragState = null; hideDropBadge(); });
function wireDropTarget(el, getDestDir, paneIdx) {
  el.addEventListener('dragover', e => {
    const dest = getDestDir();
    if (!dest) return;
    const types = [...(e.dataTransfer.types || [])];
    if (!types.includes('text/yz-paths') && !types.includes('Files')) return;
    const sources = dragState ? dragState.paths : [];
    if (sources.length && !L.canDropOn(sources, dest)) { e.dataTransfer.dropEffect = 'none'; hideDropBadge(); return; }
    e.preventDefault(); e.stopPropagation();
    const effect = L.dropEffectFor({ sources, destDir: dest, ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey });
    e.dataTransfer.dropEffect = effect;
    el.classList.add('drop-target');
    showDropBadge(e, effect);
  });
  el.addEventListener('dragleave', () => { el.classList.remove('drop-target'); hideDropBadge(); });
  el.addEventListener('drop', async e => {
    el.classList.remove('drop-target'); hideDropBadge();
    const dest = getDestDir();
    if (!dest) return;
    const paths = dragPathsFromEvent(e);
    if (!paths.length) return;
    e.preventDefault(); e.stopPropagation();
    if (!L.canDropOn(paths, dest)) { toast('⚠ ' + t('dropMove')); return; }
    const effect = L.dropEffectFor({ sources: paths, destDir: dest, ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey });
    const filtered = paths.filter(pth => parentPath(pth) !== dest || effect === 'copy');
    if (filtered.length) await enqueueCopy(filtered, dest, effect === 'move');
    dragState = null;
  });
}
async function deleteSelected(i, permanent) {
  const tab = curTab(i), sel = selectedEntries(i);
  if (!sel.length) return;
  if (permanent || settings.confirmDelete !== false) {
    const ok = await confirmModal(`${permanent ? t('confirmDelete') : t('confirmTrash')} (${sel.length})`, permanent);
    if (!ok) return;
  }
  try {
    if (tab.type === 'thispc') {
      const t0 = performance.now();
      // Instant: cache/fast list already in memory; details refresh async.
      if (!driveDetails.length) driveDetails = L.normalizeDriveCache(settings.driveCache);
      tab.entries = driveDetails.map(driveEntry);
      tab.listMs = Math.round(performance.now() - t0);
      // No spawn on navigation: cached/generic drive labels only.
    } else if (tab.type === 'gallery') {
      const t0 = performance.now();
      tab.entries = await window.yz.gallery(tab.path);
      tab.listMs = Math.round(performance.now() - t0);
    } else if (tab.type === 'ftp') {
      for (const s of sel) await window.yz.ftpDelete(tab.ftpSessionId, s.path, s.isDir);
    } else {
      const r = permanent ? await window.yz.deletePermanent(sel.map(s => s.path)) : await window.yz.trash(sel.map(s => s.path));
      if (r.errors.length) toast('⚠ ' + r.errors[0]);
    }
  } catch (e) { toast('⚠ ' + e.message); }
  if (!permanent && tab.type === 'local') toast('🗑 ' + t('deleteNoUndo'));
  loadTab(i, tab);
}
async function renameSelected(i) {
  const tab = curTab(i), sel = selectedEntries(i);
  if (sel.length !== 1) return;
  const name = await promptModal(t('rename'), t('fileName'), sel[0].name, false, { selectBasename: !sel[0].isDir });
  if (!name || name === sel[0].name) return;
  try {
    if (tab.type === 'ftp') await window.yz.ftpRename(tab.ftpSessionId, sel[0].path, joinPath(tab.path, name));
    else {
      const from = sel[0].path, to = joinPath(tab.path, name);
      await window.yz.rename(from, to);
      undoStack.push({ label: t('rename') + ' ' + name, undo: () => window.yz.rename(to, from) });
    }
    loadTab(i, tab);
  } catch (e) { toast('⚠ ' + e.message); }
}
async function newItem(i, isFolder) {
  const tab = curTab(i);
  const name = await promptModal(isFolder ? t('newFolder') : t('newFile'), isFolder ? t('folderName') : t('fileName'), '');
  if (!name) return;
  try {
    if (tab.type === 'thispc') {
      const t0 = performance.now();
      // Instant: cache/fast list already in memory; details refresh async.
      if (!driveDetails.length) driveDetails = L.normalizeDriveCache(settings.driveCache);
      tab.entries = driveDetails.map(driveEntry);
      tab.listMs = Math.round(performance.now() - t0);
      // No spawn on navigation: cached/generic drive labels only.
    } else if (tab.type === 'gallery') {
      const t0 = performance.now();
      tab.entries = await window.yz.gallery(tab.path);
      tab.listMs = Math.round(performance.now() - t0);
    } else if (tab.type === 'ftp') { if (isFolder) await window.yz.ftpMkdir(tab.ftpSessionId, joinPath(tab.path, name)); }
    else if (isFolder) await window.yz.mkdir(joinPath(tab.path, name));
    else await window.yz.newFile(joinPath(tab.path, name));
    if (tab.type === 'local') {
      const created = joinPath(tab.path, name);
      undoStack.push({ label: (isFolder ? t('newFolder') : t('newFile')) + ' ' + name,
        undo: async () => { const r = await window.yz.trash([created]); if (r.errors.length) throw new Error(r.errors[0]); } });
    }
    loadTab(i, tab);
  } catch (e) { toast('⚠ ' + e.message); }
}
function bulkRenameModal(i) {
  const tab = curTab(i), sel = selectedEntries(i);
  if (tab.type !== 'local' || sel.length < 2) { toast(t('noSelection')); return; }
  showModal(`<h2>${esc(t('bulkRename'))} (${sel.length})</h2>
    <label>${esc(t('find'))}</label><input id="brFind" type="text">
    <label>${esc(t('replace'))}</label><input id="brReplace" type="text">
    <label>${esc(t('prefix'))}</label><input id="brPrefix" type="text">
    <label>${esc(t('suffix'))}</label><input id="brSuffix" type="text">
    <label style="display:flex;gap:8px;align-items:center;margin-top:14px"><input id="brNum" type="checkbox"> ${esc(t('numbering'))}</label>
    <div class="result-list" id="brPreview" style="margin-top:12px"></div>
    <div class="modal-actions"><button class="btn" id="mCancel">${esc(t('cancel'))}</button>
    <button class="btn primary" id="mOk">${esc(t('apply'))}</button></div>`);
  const plan = () => sel.map((s, idx) => {
    const dot = s.name.lastIndexOf('.');
    let base = dot > 0 ? s.name.slice(0, dot) : s.name;
    const ext = dot > 0 ? s.name.slice(dot) : '';
    const find = $('#brFind').value;
    if (find) base = base.split(find).join($('#brReplace').value);
    let out = $('#brPrefix').value + base + $('#brSuffix').value;
    if ($('#brNum').checked) out += ' ' + String(idx + 1).padStart(3, '0');
    return { from: s.name, to: out + ext };
  });
  const draw = () => { $('#brPreview').innerHTML = plan().map(p => `<div class="rrow">${esc(p.from)} → <b>${esc(p.to)}</b></div>`).join(''); };
  ['brFind','brReplace','brPrefix','brSuffix','brNum'].forEach(id => $('#' + id).addEventListener('input', draw));
  draw();
  $('#mCancel').onclick = hideModal;
  $('#mOk').onclick = async () => {
    try {
      const applied = plan();
      const r = await window.yz.bulkRename(tab.path, applied);
      if (r.done) undoStack.push({ label: t('bulkRename') + ' (' + r.done + ')',
        undo: () => window.yz.bulkRename(tab.path, applied.map(p => ({ from: p.to, to: p.from }))) });
      hideModal();
      toast('✓ ' + r.done + (r.errors.length ? ' · ⚠ ' + r.errors[0] : ''));
      loadTab(i, tab);
    } catch (e) { toast('⚠ ' + e.message); }
  };
}
async function extractZip(i, entry) {
  const dest = await window.yz.pickFolder();
  if (!dest) return;
  try {
    const r = await window.yz.zipExtract(entry.path, dest);
    toast('✓ ' + r.entries + ' ' + t('items') + ' → ' + dest);
    navigate(i, dest);
  } catch (e) { toast('⚠ ' + e.message); }
}
async function propertiesModal(e) {
  let extra = '', dims = '';
  if (!e.isDir && ['psd','psb'].includes((e.ext || L.extOf(e.name || '')).toLowerCase())) {
    try { const m = await window.yz.mediaMeta(e.path);
      if (m.width) dims = `<div class="prop"><b>${esc(t('dimensions'))}</b><span>${m.width} × ${m.height} px · ${m.channels} ${esc(t('channels'))} · ${m.depth}-bit · ${esc(m.colorModeName || '')}</span></div>`;
    } catch {}
  }
  if (e.isDir && !e.path.includes('://')) {
    try { const s = await window.yz.folderSize(e.path); extra = `<div class="prop"><b>${esc(t('size'))}</b><span>${fmtBytes(s.total)} · ${s.count} ${esc(t('items'))}</span></div>`; } catch {}
  }
  showModal(`<h2>${ICONS[e.group] || '📦'} ${esc(e.name)}</h2>
    <div class="prop"><b>${esc(t('type'))}</b><span>${e.isDir ? esc(t('folders')) : esc(((e.ext || L.extOf(e.name || '')) || '').toUpperCase() + ' ' + t('type'))}</span></div>
    <div class="prop"><b>${esc(t('copyPath'))}</b><span style="word-break:break-all">${esc(e.path)}</span></div>${dims}
    ${e.isDir ? extra : `<div class="prop"><b>${esc(t('size'))}</b><span>${fmtBytes(e.size)} (${e.size} B)</span></div>`}
    <div class="prop"><b>${esc(t('dateModified'))}</b><span>${fmtDate(e.mtime)}</span></div>
    <div class="prop"><b>${esc(t('dateCreated'))}</b><span>${fmtDate(e.birthtime || e.mtime)}</span></div>
    ${!e.isDir && (e.compressedSize != null || e.sizeOnDisk) ? `<div class="prop"><b>${esc(t('compressedSize'))}</b><span>${fmtBytes(e.compressedSize ?? e.sizeOnDisk)}</span></div>` : ''}
    <div class="modal-actions"><button class="btn primary" id="mOk">${esc(t('close'))}</button></div>`);
  $('#mOk').onclick = hideModal;
}

/* ---------- queue UI ---------- */
window.yz.onQueueUpdate(job => {
  queueJobs.set(job.id, job);
  $('#queueDrawer').classList.remove('hidden'); $('#splitQueue').classList.remove('hidden'); applyLayout();
  renderQueue(); updateQueueBadge();
  if (['done', 'done-with-errors', 'cancelled', 'error'].includes(job.state)) {
    const paths = panes.map((pn, j) => pn.el && curTab(j) && curTab(j).type === 'local' ? curTab(j).path : null);
    for (const j of L.panesToRefresh(paths, { ...job, sources: (pendingJobUndo.get(job.id) || {}).sources || [] }))
      refreshPane(j);
    panes.forEach((pn, j) => { const tb = curTab(j); if (pn.el && tb && tb.type === 'thispc') refreshPane(j); });
    const pending = pendingJobUndo.get(job.id);
    if (pending && job.state.startsWith('done')) {
      pendingJobUndo.delete(job.id);
      const topMap = (job.topMap || []).filter(m => m.completed);
      if (topMap.length) {
        if (pending.move) {
          undoStack.push({ label: t('moving') + ' (' + topMap.length + ')', undo: async () => {
            const byParent = new Map();
            for (const m of topMap) {
              const parent = parentPath(m.source);
              if (!byParent.has(parent)) byParent.set(parent, []);
              byParent.get(parent).push(m.dest);
            }
            for (const [parent, dests] of byParent) await enqueueCopy(dests, parent, true);
          }});
        } else {
          const created = topMap.filter(m => !m.existedBefore).map(m => m.dest);
          if (created.length) undoStack.push({ label: t('copying') + ' (' + created.length + ')', undo: async () => {
            if (!(await confirmModal(t('undoCopyConfirm'), false))) throw new Error(t('cancel'));
            const r = await window.yz.trash(created);
            if (r.errors.length) throw new Error(r.errors[0]);
          }});
        }
      }
    } else if (pending) pendingJobUndo.delete(job.id);
  }
});
function fmtClock(ms) {
  return ms ? new Date(ms).toLocaleTimeString(settings.lang === 'ar' ? 'ar-AE' : 'en-GB',
    { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
}
function renderQueue() {
  const wrap = $('#queueJobs');
  const jobs = [...queueJobs.values()].slice(-8);
  if (!jobs.length) { wrap.innerHTML = '<div class="job-meta">' + esc(t('queueEmpty')) + '</div>'; return; }
  wrap.innerHTML = jobs.map(job => {
    const elapsed = L.activeElapsedSec(job);
    const finished = ['done', 'done-with-errors', 'cancelled', 'error'].includes(job.state);
    const timeBits = [];
    if (job.startedAt) timeBits.push('🕐 ' + t('startedAt') + ' ' + fmtClock(job.startedAt));
    if (!finished && job.startedAt)
      timeBits.push(t('elapsed') + ' ' + L.formatDuration(elapsed) +
        (job.paused ? ' (' + t('pausedLabel') + ')' : ''));
    if (!finished && job.eta != null && job.state === 'running' && !job.paused)
      timeBits.push(L.formatDuration(job.eta) + ' ' + t('remaining'));
    if (finished && job.finishedAt)
      timeBits.push(t('took') + ' ' + L.formatDuration(job.durationSec != null ? job.durationSec : elapsed) +
        ' · ' + t('finishedAt') + ' ' + fmtClock(job.finishedAt) +
        ' · ' + fmtBytes(job.avgSpeed || 0) + '/s ' + t('avgSpeed'));
    return `
    <div class="job">
      <div class="job-top">
        <strong>${job.move ? esc(t('moving')) : esc(t('copying'))} → ${esc(job.destDir)}</strong>
        <div class="bar"><div style="width:${job.percent}%"></div></div>
        <span>${job.percent}%</span>
        ${job.state === 'running' && !job.paused ? `<button class="btn" data-q="pause" data-id="${job.id}">${esc(t('pause'))}</button>` : ''}
        ${job.state === 'running' && job.paused ? `<button class="btn" data-q="resume" data-id="${job.id}">${esc(t('resume'))}</button>` : ''}
        ${['running','queued'].includes(job.state) ? `<button class="btn danger" data-q="cancel" data-id="${job.id}">${esc(t('cancel'))}</button>` : ''}
      </div>
      <div class="job-meta">${fmtBytes(job.doneBytes)} / ${fmtBytes(job.totalBytes)} · ${job.filesDone}/${job.fileCount} ${esc(t('items'))}
        ${!finished && job.speed ? ' · ' + fmtBytes(job.speed) + '/s' : ''}
        · ${esc(job.state === 'queued' ? t('queuedLabel') : job.state)}${job.currentFile ? ' · ' + esc(job.currentFile) : ''}</div>
      ${timeBits.length ? `<div class="job-meta job-time">${timeBits.map(esc).join(' · ')}</div>` : ''}
      ${job.errors.length ? `<div class="job-err">⚠ ${job.errors.map(esc).join('\n')}</div>` : ''}
    </div>`;
  }).join('');
  wrap.querySelectorAll('[data-q]').forEach(b => b.onclick = () => window.yz.queueControl(b.dataset.id, b.dataset.q));
}
// Live elapsed/ETA ticker while any job is running.
setInterval(() => {
  const anyRunning = [...queueJobs.values()].some(j => j.state === 'running');
  if (anyRunning) { updateQueueBadge(); if (!$('#queueDrawer').classList.contains('hidden')) renderQueue(); }
}, 500);
$('#queueClear').onclick = () => {
  for (const [id, job] of queueJobs)
    if (['done', 'done-with-errors', 'cancelled', 'error'].includes(job.state)) queueJobs.delete(id);
  renderQueue();
  if (!queueJobs.size) { $('#queueDrawer').classList.add('hidden'); $('#splitQueue').classList.add('hidden'); }
  updateQueueBadge();
};
$('#queueClose').onclick = () => { $('#queueDrawer').classList.add('hidden'); $('#splitQueue').classList.add('hidden'); updateQueueBadge(); };

/* ---------- preview ---------- */
async function previewHtml(e) {
  if (!e) return '';
  const tab = curTab();
  const propsBtn = `<div class="modal-actions"><button class="btn" data-preview-props>⚙ ${esc(t('properties'))}</button></div>`;
  if (e.drive) {
    const d = e.drive;
    return `<div style="text-align:center">${driveIconHtml(d, 96)}</div>
      <div style="text-align:center;font-weight:600;margin:8px 0">${esc(e.name)}</div>
      <div class="cap-bar"><div class="cap-fill ${d.level}" style="width:${d.usedPct}%"></div></div>
      <div class="prop"><b>${esc(t('spaceFree'))}</b><span>${fmtBytes(d.free)} ${esc(t('freeOf'))} ${fmtBytes(d.total)}</span></div>
      <div class="prop"><b>${esc(t('spaceUsed'))}</b><span>${d.usedPct}% · ${fmtBytes(d.used)}</span></div>
      <div class="prop"><b>${esc(t('fileSystem'))}</b><span>${esc(d.fileSystem || t('unknown'))}</span></div>
      <div class="prop"><b>${esc(t('type'))}</b><span>${esc(d.driveType || t('unknown'))}</span></div>` + propsBtn;
  }
  if (tab.type !== 'local') return `<div style="text-align:center;font-size:72px">${ICONS[e.group] || '📦'}</div>
    <div style="text-align:center;font-weight:600;margin:8px 0">${esc(e.name)}</div>
    <div class="prop"><b>${esc(t('size'))}</b><span>${e.isDir ? '—' : fmtBytes(e.size)}</span></div>
    <div class="prop"><b>${esc(t('dateModified'))}</b><span>${fmtDate(e.mtime)}</span></div>`;
  let p;
  try { p = await window.yz.preview(e.path); }
  catch { p = { kind: 'info', name: e.name, size: e.size, mtime: e.mtime, birthtime: e.birthtime }; }
  if (p.kind === 'folder') {
    return `<div style="text-align:center">${iconHtml(e, 96)}</div>
      <div style="text-align:center;font-weight:600;word-break:break-all;margin:8px 0">${esc(p.name)}</div>
      <div class="prop"><b>${esc(t('type'))}</b><span>${esc(t('folders'))}</span></div>
      <div class="prop"><b>${esc(t('location'))}</b><span>${esc(parentPath(e.path))}</span></div>
      <div class="prop"><b>${esc(t('size'))}</b><span>${fmtBytes(p.totalSize)}${p.capped ? '+' : ''}</span></div>
      <div class="prop"><b>${esc(t('items'))}</b><span>${p.itemCount}${p.capped ? '+' : ''}</span></div>
      <div class="prop"><b>${esc(t('dateModified'))}</b><span>${fmtDate(p.mtime)}</span></div>
      <div class="prop"><b>${esc(t('dateCreated'))}</b><span>${fmtDate(p.birthtime)}</span></div>
      <div class="prop"><b>${esc(t('attributes'))}</b><span>${p.readOnly ? esc(t('readOnly')) : ''}${p.hidden ? ' ' + esc(t('hiddenItems')) : ''}${!p.readOnly && !p.hidden ? '—' : ''}</span></div>` + propsBtn;
  }
  let body = '';
  if (p.kind === 'image') body = `<img src="${p.dataUrl}">`;
  else if (p.kind === 'text') body = `<pre>${esc(p.text)}${p.truncated ? '\n…' : ''}</pre>`;
  else if (p.kind === 'pdf') body = `<iframe src="${esc(p.fileUrl)}"></iframe>`;
  else body = `<div style="text-align:center">${iconHtml(e, 96)}</div>`;
  const psdRows = p.kind === 'psd' && p.psd ? `
    <div class="prop"><b>${esc(t('dimensions'))}</b><span>${p.psd.width} × ${p.psd.height} px</span></div>
    <div class="prop"><b>${esc(t('channels'))}</b><span>${p.psd.channels} · ${p.psd.depth}-bit · ${esc(p.psd.colorModeName)}</span></div>` : '';
  return body + `<div class="prop"><b>${esc(t('name'))}</b><span>${esc(p.name)}</span></div>
    <div class="prop"><b>${esc(t('type'))}</b><span>${esc(((e.ext || L.extOf(e.name)) || '').toUpperCase())} ${esc(t('type'))}</span></div>
    <div class="prop"><b>${esc(t('location'))}</b><span>${esc(parentPath(e.path))}</span></div>
    <div class="prop"><b>${esc(t('size'))}</b><span>${fmtBytes(p.size)} (${p.size} B)</span></div>` + psdRows + `
    <div class="prop"><b>${esc(t('dateModified'))}</b><span>${fmtDate(p.mtime)}</span></div>
    <div class="prop"><b>${esc(t('dateCreated'))}</b><span>${fmtDate(p.birthtime)}</span></div>` + propsBtn;
}
function wirePreviewProps(e) {
  const b = document.querySelector('[data-preview-props]');
  if (b && e) b.onclick = () => nativeProperties(e);
}
async function updateSidePanes() {
  const showDetails = !!settings.detailsPane, showPreview = !!settings.previewPane;
  $('#sidePanes').classList.toggle('hidden', !(showDetails || showPreview));
  $('#detailsPane').classList.toggle('hidden', !showDetails);
  $('#previewPane').classList.toggle('hidden', !showPreview);
  if (!showDetails && !showPreview) return;
  const sel = selectedEntries(activePane);
  const e = sel[0];
  const activeTab = curTab();
  const thisPcLogo = `<div class="thispc-logo"><img src="assets/yz-files-manager-logo.png" alt="YZ Files Manager">
    <div style="font-weight:700;margin-top:8px">YZ Files Manager</div>
    <div style="color:var(--muted);font-size:12px">v${APP_VERSION}</div></div>`;
  if (showPreview) {
    $('#previewBody').innerHTML = (activeTab && activeTab.type === 'thispc' && !e)
      ? thisPcLogo + `<p style="color:var(--muted);text-align:center">${esc(t('aboutThisPc'))}</p>`
      : e ? await previewHtml(e) : thisPcLogo;
    wirePreviewProps(e);
  }
  if (showDetails) {
    if (!e) {
      if (activeTab && activeTab.type === 'thispc') {
        const totalFree = driveDetails.reduce((a, d) => a + (d.free || 0), 0);
        const totalSize = driveDetails.reduce((a, d) => a + (d.total || 0), 0);
        $('#detailsBody').innerHTML = thisPcLogo +
          `<div class="prop"><b>${esc(t('devicesAndDrives'))}</b><span>${driveDetails.length}</span></div>
           <div class="prop"><b>${esc(t('totalSize'))}</b><span>${fmtBytes(totalSize)}</span></div>
           <div class="prop"><b>${esc(t('totalFree'))}</b><span>${fmtBytes(totalFree)}</span></div>`;
      } else $('#detailsBody').innerHTML = '';
      return;
    }
    const tab = curTab();
    if (e.drive) {
      const d = e.drive;
      // Explicit selection with Details pane open: session-cached fetch.
      if (!d.fileSystem) refreshDriveDetails('details-pane');
      $('#detailsBody').innerHTML =
        `<div style="font-size:64px;text-align:center">💽</div>
         <div style="text-align:center;font-weight:600;margin-bottom:8px">${esc(e.name)}</div>
         <div class="prop"><b>${esc(t('type'))}</b><span>${esc(d.driveType || t('unknown'))}${d.isNetwork ? ' 🌐' : ''}</span></div>
         <div class="prop"><b>${esc(t('spaceUsed'))}</b><span>${d.usedPct}% · ${fmtBytes(d.used)}</span></div>
         <div class="prop"><b>${esc(t('spaceFree'))}</b><span>${fmtBytes(d.free)}</span></div>
         <div class="prop"><b>${esc(t('totalSize'))}</b><span>${fmtBytes(d.total)}</span></div>
         <div class="prop"><b>${esc(t('fileSystem'))}</b><span>${esc(d.fileSystem || t('unknown'))}</span></div>
         <div class="prop"><b>${esc(t('bitLocker'))}</b><span>${d.bitLocker === 'on' ? esc(t('bitLockerOn')) : d.bitLocker === 'off' ? esc(t('bitLockerOff')) : esc(t('unknown'))}</span></div>
         <div class="modal-actions"><button class="btn" id="detailsProps">⚙ ${esc(t('properties'))}</button></div>`;
      $('#detailsProps').onclick = () => nativeProperties(e);
      if (d.bitLocker === 'unknown') {
        window.yz.driveBitLocker(d.root).then(v => {
          d.bitLocker = v;
          const dd = driveDetails.find(x => x.root === d.root);
          if (dd) dd.bitLocker = v;
          if (selectedEntries(activePane)[0] === e) updateSidePanes();
        }).catch(() => {});
      }
      return;
    }
    let folderExtra = '', dims = '', thumb = '';
    if (e.isDir && tab.type === 'local') {
      try { const fs2 = await window.yz.folderSize(e.path);
        folderExtra = `<div class="prop"><b>${esc(t('size'))}</b><span>${fmtBytes(fs2.total)} · ${fs2.count} ${esc(t('items'))}</span></div>`; } catch {}
    }
    if (!e.isDir && tab.type === 'local' && (e.group === 'image' || ['psd','psb'].includes((e.ext || '').toLowerCase()))) {
      try { const m = await window.yz.mediaMeta(e.path);
        if (m.width) dims = `<div class="prop"><b>${esc(t('dimensions'))}</b><span>${m.width} × ${m.height}</span></div>`; } catch {}
      if (thumbCache.has(e.path) && thumbCache.get(e.path))
        thumb = `<img src="${thumbCache.get(e.path)}" style="max-width:100%;border-radius:9px">`;
    }
    $('#detailsBody').innerHTML =
      `<div style="text-align:center">${thumb || `<span style="font-size:64px">${ICONS[e.group] || '📦'}</span>`}</div>
       <div style="text-align:center;font-weight:600;word-break:break-all;margin:8px 0">${esc(e.name)}</div>
       <div class="prop"><b>${esc(t('type'))}</b><span>${e.isDir ? esc(t('folders')) : esc((e.ext || '').toUpperCase() + ' ' + t('type'))}</span></div>
       <div class="prop"><b>${esc(t('location'))}</b><span>${esc(parentPath(e.path))}</span></div>` +
      (e.isDir ? folderExtra : `<div class="prop"><b>${esc(t('size'))}</b><span>${fmtBytes(e.size)} (${e.size} B)</span></div>`) +
      dims +
      (!e.isDir && (e.compressedSize != null || e.sizeOnDisk) ? `<div class="prop"><b>${esc(t('compressedSize'))}</b><span>${fmtBytes(e.compressedSize ?? e.sizeOnDisk)}</span></div>` : '') +
      `<div class="prop"><b>${esc(t('dateModified'))}</b><span>${fmtDate(e.mtime)}</span></div>
       <div class="prop"><b>${esc(t('dateCreated'))}</b><span>${fmtDate(e.birthtime || e.mtime)}</span></div>
       <div class="prop"><b>${esc(t('selected'))}</b><span>${sel.length}</span></div>
       <div class="modal-actions"><button class="btn" id="detailsProps">⚙ ${esc(t('properties'))}</button></div>`;
    $('#detailsProps').onclick = () => tab.type === 'local' ? nativeProperties(e) : propertiesModal(e);
  }
}
const updatePreviewPane = updateSidePanes;
async function previewModal(e) {
  showModal(`<h2>${esc(e.name)}</h2><div class="big-preview">${await previewHtml(e)}</div>
    <div class="modal-actions"><button class="btn primary" id="mOk">${esc(t('close'))}</button></div>`);
  $('#mOk').onclick = hideModal;
}

/* ---------- FTP (generic, public) ---------- */
function ftpPrompt(i, preset = {}) {
  return new Promise(resolve => {
    showModal(`<h2>${esc(t('ftpConnect'))}</h2>
      <div class="warn">⚠ ${esc(t('ftpWarn'))}</div>
      <label>${esc(t('host'))}</label><input id="ftpHost" type="text" placeholder="ftp.example.com" value="${esc(preset.host || '')}">
      <label>${esc(t('port'))}</label><input id="ftpPort" type="number" value="${preset.port || 21}">
      <label>${esc(t('user'))}</label><input id="ftpUser" type="text" placeholder="username" value="${esc(preset.user || '')}">
      <label>${esc(t('password'))}</label><input id="ftpPass" type="password" autocomplete="off">
      <label>${esc(t('name'))} / path</label><input id="ftpPath" type="text" placeholder="/" value="${esc(preset.path || '/')}">
      <label style="display:flex;gap:8px;align-items:center;margin-top:14px"><input id="ftpSave" type="checkbox"> Save as network location (password is never saved)</label>
      <div class="modal-actions"><button class="btn" id="mCancel">${esc(t('cancel'))}</button>
      <button class="btn primary" id="mOk">${esc(t('connect'))}</button></div>`);
    $('#ftpHost').focus();
    $('#mCancel').onclick = () => { hideModal(); resolve(false); };
    $('#mOk').onclick = async () => {
      const parsed = L.parseFtpInput($('#ftpHost').value, +$('#ftpPort').value || 21,
        $('#ftpPath').value.trim() || '/');
      if (parsed.error) { toast('⚠ ' + t('ftpHostInvalid')); $('#ftpHost').focus(); return; }
      // Reflect normalization back into the fields (ftp://, port, path).
      $('#ftpHost').value = parsed.host; $('#ftpPort').value = parsed.port;
      $('#ftpPath').value = parsed.path;
      if (parsed.user && !$('#ftpUser').value.trim()) $('#ftpUser').value = parsed.user;
      const cfg = { host: parsed.host, port: parsed.port,
        user: $('#ftpUser').value.trim() || parsed.user || 'anonymous', password: $('#ftpPass').value,
        path: parsed.path };
      try {
        const { sessionId } = await window.yz.ftpConnect(cfg);
        if ($('#ftpSave').checked) {
          settings.networkLocations = settings.networkLocations || [];
          settings.networkLocations.push({ name: cfg.host + cfg.path, type: 'ftp', host: cfg.host, port: cfg.port, user: cfg.user, path: cfg.path });
          window.yz.settingsSet(settings); renderNetwork();
        }
        hideModal();
        const pane = panes[i];
        const tab = makeTab({ type: 'ftp', path: cfg.path, ftpSessionId: sessionId, host: cfg.host });
        pane.tabs.splice(pane.active + 1, 0, tab); pane.active++;
        renderTabs(i); loadTab(i, tab);
        resolve(true);
      } catch (e) {
        toast('⚠ ' + String(e.message || e).replace(/^Error invoking remote method '[^']+': Error: /, ''));
      }
    };
  });
}
async function ftpDownload(i, entries) {
  const tab = curTab(i);
  const dest = await window.yz.pickFolder();
  if (!dest) return;
  for (const e of entries) {
    if (e.isDir) { toast('⚠ Folder download: open it and select files (v0.1)'); continue; }
    try { const r = await window.yz.ftpDownload(tab.ftpSessionId, e.path, dest); toast('⬇ ' + r.local); }
    catch (err) { toast('⚠ ' + err.message); }
  }
}
window.yz.onFtpProgress(info => { if (info.bytesOverall) toast('FTP ' + info.name + ' · ' + fmtBytes(info.bytesOverall)); });

/* ---------- tools ---------- */
async function toolSpeed(i) {
  const tab = curTab(i);
  if (tab.type !== 'local') { toast(t('noSelection')); return; }
  const t0 = performance.now();
  await loadTab(i, tab);
  const ms = Math.max(1, Math.round(performance.now() - t0));
  const n = tab.entries.length;
  showModal(`<h2>⚡ ${esc(t('speedTest'))}</h2>
    <div class="prop"><b>${esc(t('items'))}</b><span>${n}</span></div>
    <div class="prop"><b>${esc(t('listedIn'))}</b><span>${ms} ms</span></div>
    <div class="prop"><b>${esc(t('entriesPerSec'))}</b><span>${Math.round(n / (ms / 1000)).toLocaleString()}</span></div>
    <p style="color:var(--muted);font-size:12px;margin-top:10px">${esc(tab.path)}</p>
    <div class="modal-actions"><button class="btn primary" id="mOk">${esc(t('close'))}</button></div>`);
  $('#mOk').onclick = hideModal;
}
function powerToolTarget(i) {
  const tab = curTab(i), sel = selectedEntries(i);
  const dir = sel.find(e => e.isDir);
  if (dir) return dir.path;
  return tab && tab.type === 'local' ? tab.path : null;
}
async function toolDuplicates(i) {
  const target = powerToolTarget(i);
  if (!target) { toast(t('noSelection')); return; }
  toast('⏳ ' + t('duplicates') + '…');
  const r = await window.yz.duplicates(target);
  const wasted = r.groups.reduce((a, g) => a + g.size * (g.files.length - 1), 0);
  showModal(`<h2>👯 ${esc(t('duplicates'))}</h2>
    <p style="color:var(--muted)">${r.scanned} ${esc(t('scanned'))} · ${r.groups.length} ${esc(t('duplicatesFound'))} · ${fmtBytes(wasted)} ${esc(t('wasted'))}</p>
    <div class="result-list" style="margin-top:12px">${r.groups.map(g =>
      `<div class="rrow"><b>${fmtBytes(g.size)} × ${g.files.length}</b><br>${g.files.map(esc).join('<br>')}</div>`).join('') || '<div class="rrow">✓</div>'}</div>
    <div class="modal-actions"><button class="btn primary" id="mOk">${esc(t('close'))}</button></div>`);
  $('#mOk').onclick = hideModal;
}
async function toolDiskUsage(i) {
  const target = powerToolTarget(i);
  if (!target) { toast(t('noSelection')); return; }
  toast('⏳ ' + t('diskUsage') + '…');
  const r = await window.yz.diskUsage(target);
  showModal(`<h2>📊 ${esc(t('diskUsage'))}</h2>
    <p style="color:var(--muted)">${esc(t('total'))}: ${fmtBytes(r.total)} · ${esc(target)}</p>
    <div class="result-list" style="margin-top:12px">${r.rows.map(row => `
      <div class="rrow"><div style="display:flex;justify-content:space-between"><span>${row.isDir ? '📁' : '📦'} ${esc(row.name)}</span><b>${fmtBytes(row.size)}</b></div>
      <div class="usage-bar"><div style="width:${r.total ? Math.round(row.size / r.total * 100) : 0}%"></div></div></div>`).join('')}</div>
    <div class="modal-actions"><button class="btn primary" id="mOk">${esc(t('close'))}</button></div>`);
  $('#mOk').onclick = hideModal;
}
async function toolChecksum(i) {
  const sel = selectedEntries(i).filter(e => !e.isDir);
  if (!sel.length || curTab(i).type !== 'local') { toast(t('noSelection')); return; }
  toast('⏳ SHA-256…');
  const r = await window.yz.hash(sel[0].path);
  showModal(`<h2>🔐 SHA-256</h2><p style="word-break:break-all">${esc(r.path)}</p>
    <pre style="word-break:break-all;background:var(--navy);padding:12px;border-radius:8px;margin-top:10px">${esc(r.sha256)}</pre>
    <div class="modal-actions"><button class="btn" id="mCopy">${esc(t('copyPath'))}</button>
    <button class="btn primary" id="mOk">${esc(t('close'))}</button></div>`);
  $('#mCopy').onclick = () => { navigator.clipboard.writeText(r.sha256); toast(t('pathCopied')); };
  $('#mOk').onclick = hideModal;
}
async function toolZipCreate(i) {
  const tab = curTab(i), sel = selectedEntries(i);
  if (!sel.length || tab.type !== 'local') { toast(t('noSelection')); return; }
  const name = await promptModal(t('zipCreate'), t('zipName'), 'archive.zip');
  if (!name) return;
  const dest = joinPath(tab.path, name.endsWith('.zip') ? name : name + '.zip');
  try { await window.yz.zipCreate(sel.map(s => s.path), dest); toast('✓ ' + dest); loadTab(i, tab); }
  catch (e) { toast('⚠ ' + e.message); }
}

/* ---------- recursive search ---------- */
let activeSearch = null, searchDebounce = null, activeSearchTab = null;
async function startSearch(q) {
  const i = activePane;
  let tab = curTab(i);
  if (!q) return;
  const driveRoots = (driveDetails.length ? driveDetails.map(d => d.root) : drives.map(d => d.path));
  const selRoot = tab.type === 'thispc' && selectedEntries(i)[0] ? selectedEntries(i)[0].path : null;
  const roots = L.searchRootsForTab(tab.type, tab.path, driveRoots, selRoot);
  if (!roots.length) { toast('⚠ ' + t('searchNotHere')); return; }
  if (activeSearch) await window.yz.searchCancel(activeSearch);
  if (tab.type === 'thispc') {
    // Results are real files/folders: show them in a local results tab
    // (selected drive first), This PC stays one sidebar click away.
    const pane = panes[i];
    tab = makeTab({ path: roots[0] });
    tab.searchScope = t('thisPc');
    pane.tabs[pane.active] = tab;
    renderTabs(i); syncToolbar(i); renderCrumbs(i);
  }
  const requestId = 'search-' + (++reqSeq);
  activeSearch = requestId; activeSearchTab = tab;
  tab.entries = []; tab.displayed = []; tab.loading = true; tab.error = null;
  tab.searchRoot = roots.join(', ');
  toast('🔎 ' + (tab.searchScope ? t('searchingThisPc') : t('searching')));
  renderList(i, true); renderStatus(i);
  const fo = settings.folderOptions || {};
  await window.yz.searchStart({ root: roots[0], roots, query: q, requestId,
    exact: !!fo.searchExact, subfolders: true,
    showHidden: !!settings.showHidden });
}
$('#globalSearch').addEventListener('keydown', e => {
  if (e.key === 'Enter') { clearTimeout(searchDebounce); startSearch(e.target.value.trim()); }
});
$('#globalSearch').addEventListener('input', e => {
  clearTimeout(searchDebounce);
  const q = e.target.value.trim();
  if (q.length < 2) return;
  searchDebounce = setTimeout(() => startSearch(q), 350); // debounce typing
});
window.yz.onSearchChunk(({ requestId, entries }) => {
  if (requestId !== activeSearch || !activeSearchTab) return;
  activeSearchTab.entries.push(...entries);
  applyDisplay(activePane); // incremental: first results show immediately
});
window.yz.onSearchDone(({ requestId, found, capped, ms, cached, cancelled }) => {
  if (requestId !== activeSearch) return;
  activeSearch = null;
  const tab = activeSearchTab || curTab(); activeSearchTab = null;
  tab.loading = false; tab.listMs = ms != null ? ms : tab.listMs;
  if (cancelled) toast('🔎 ' + t('searchCancelled'));
  applyDisplay(activePane);
  toast('🔎 ' + found + ' ' + t('results') + (ms != null ? ' · ' + ms + ' ms' : '') +
    (cached ? ' · ' + t('cached') : '') + (capped ? ' · ' + t('showingFirst') + ' ' + found : ''));
});

/* ---------- sidebar / network locations (generic) ---------- */
function sideButton(label, icon, fn, onRemove) {
  const b = document.createElement('button');
  b.className = 'side-item';
  b.innerHTML = `<span>${icon}</span><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(label)}</span>` +
    (onRemove ? '<span class="rm" title="Remove">✕</span>' : '');
  b.onclick = fn;
  if (onRemove) b.querySelector('.rm').onclick = e => { e.stopPropagation(); onRemove(); };
  return b;
}
function markSidebarActive() {
  const tab = curTab();
  document.querySelectorAll('#sidebar .side-item').forEach(b => {
    const nav = b.dataset.nav || '';
    let active = false;
    if (tab) {
      if (nav === 'thispc') active = tab.type === 'thispc';
      else if (nav === 'gallery') active = tab.type === 'gallery';
      else if (nav) active = tab.type === 'local' && tab.path === nav;
    }
    b.classList.toggle('active', active);
  });
}
function renderSidebar() {
  const hg = $('#homeGallery'); hg.innerHTML = '';
  const home = places.find(x => x.id === 'home');
  if (home) {
    const b = sideButton(t('home'), '🏠', () => gotoLocal(home.path)); b.dataset.nav = home.path;
    wireDropTarget(b, () => home.path, activePane);
    hg.appendChild(b);
  }
  const pics = places.find(x => x.id === 'pictures');
  if (pics) { const gb = sideButton(t('gallery'), '🖼', () => gotoSpecial('gallery', pics.path)); gb.dataset.nav = 'gallery'; hg.appendChild(gb); }
  const p = $('#places'); p.innerHTML = '';
  const icons = { desktop:'🖥️', documents:'📄', downloads:'⬇️', pictures:'🖼️', music:'🎵', videos:'🎬' };
  const labels = { desktop:'Desktop', documents:'Documents', downloads:'Downloads', pictures:'Pictures', music:t('music'), videos:t('videos') };
  for (const place of places) {
    if (place.id === 'home') continue;
    const b = sideButton(labels[place.id] || place.label, icons[place.id] || '📁', () => gotoLocal(place.path)); b.dataset.nav = place.path;
    const pin = document.createElement('span');
    pin.className = 'side-pin'; pin.textContent = '📌';
    pin.title = t('pinQuick');
    pin.onclick = ev => {
      ev.stopPropagation();
      settings.quickAccess = settings.quickAccess || [];
      if (!settings.quickAccess.some(q => q.path === place.path))
        settings.quickAccess.push({ name: labels[place.id] || place.label, path: place.path });
      saveSettings(); renderQuickAccess(); toast('📌 ' + t('pinned'));
    };
    b.appendChild(pin);
    wireDropTarget(b, () => place.path, activePane);
    p.appendChild(b);
  }
  // This PC (expandable drives)
  const tp = $('#thisPcWrap'); tp.innerHTML = '';
  const expanded = settings.thisPcExpanded !== false;
  const tpBtn = sideButton(t('thisPc'), (expanded ? '▾ ' : '▸ ') + '🖥', () => gotoSpecial('thispc', '')); tpBtn.dataset.nav = 'thispc'; tpBtn.id = 'sideThisPc';
  tpBtn.addEventListener('contextmenu', ev => { ev.preventDefault(); ev.stopPropagation(); showThisPcMenu(activePane, ev.clientX, ev.clientY); });
  const toggle = document.createElement('span');
  toggle.className = 'side-pin'; toggle.textContent = expanded ? '▾' : '▸'; toggle.title = t('expand');
  toggle.onclick = ev => {
    ev.stopPropagation();
    settings.thisPcExpanded = !expanded; saveSettings(); renderSidebar();
  };
  tpBtn.appendChild(toggle);
  tp.appendChild(tpBtn);
  if (expanded) {
    const list = driveDetails.length ? driveDetails.map(d => ({ label: driveEntry(d).name, path: d.root, detail: d }))
      : drives.map(d => ({ label: t('localDisk') + ' (' + L.driveLetter(d.path) + ')', path: d.path, detail: null }));
    for (const drive of list) {
      const b = sideButton(drive.label, drive.detail ? driveIconHtml(drive.detail, 20) : '💽', () => gotoLocal(drive.path));
      b.dataset.nav = drive.path;
      b.classList.add('side-indent');
      b.addEventListener('contextmenu', ev => {
        ev.preventDefault(); ev.stopPropagation();
        const d = driveDetails.find(x => x.root === drive.path);
        showDriveMenu(ev.clientX, ev.clientY, drive.path, d);
      });
      wireDropTarget(b, () => drive.path, activePane);
      tp.appendChild(b);
    }
  }
  renderQuickAccess();
  renderNetwork();
  const lw = $('#linuxWrap'); lw.innerHTML = '';
  {
    // v0.4.2: generic Linux entry; wsl.exe runs only when clicked.
    const title = document.createElement('div');
    title.className = 'side-title'; title.textContent = t('linux');
    lw.appendChild(title);
    if (wslDistros.length) {
      for (const d of wslDistros) { const b = sideButton(d.name, '🐧', () => gotoLocal(d.path)); b.dataset.nav = d.path; lw.appendChild(b); }
    } else {
      lw.appendChild(sideButton(t('linux'), '🐧', async () => {
        try {
          wslDistros = await window.yz.wslDistros('linux-click') || [];
          if (wslDistros.length) { renderSidebar(); gotoLocal(wslDistros[0].path); }
          else {
            showModal(`<h2>🐧 ${esc(t('linux'))}</h2><p style="line-height:1.6;color:var(--muted)">${esc(t('linuxNotFound'))}</p>
              <div class="modal-actions"><button class="btn" id="mWslDocs">${esc(t('linuxInstallGuide'))}</button>
              <button class="btn primary" id="mOk">${esc(t('close'))}</button></div>`);
            $('#mOk').onclick = hideModal;
            $('#mWslDocs').onclick = () => window.yz.openExternal(L.WSL_DOCS_URL).catch(e => toast('⚠ ' + e.message));
          }
        } catch (e) { toast('⚠ ' + (e.message || e)); }
      }));
    }
  }
  const rw = $('#recycleWrap'); rw.innerHTML = '';
  rw.appendChild(sideButton(t('recycleBin'), '🗑', () => shellToolAction('recycleBin')));
  markSidebarActive();
}
async function formatDriveAction(detail, entry) {
  await refreshDriveDetails('format-eject');
  const guard = L.formatGuard(detail || { root: entry.path }, 'C:');
  if (!guard.allowed) {
    toast('⚠ ' + t(guard.reason === 'network-drive' ? 'formatBlockedNetwork' : 'formatBlockedSystem'));
    return;
  }
  if (!(await confirmModal(t('formatWarn') + ' (' + entry.name + ')', true))) return;
  try {
    const r = await window.yz.formatDrive(entry.path);
    if (!r.ok) toast('⚠ ' + t('formatBlockedSystem'));
  } catch (e) { toast('⚠ ' + (e.message || e)); }
}
async function ejectDriveAction(entry) {
  try {
    const r = await window.yz.ejectDrive(entry.path);
    if (r.ok) {
      // Remove immediately everywhere; watcher verifies. Never re-merge
      // stale details (that resurrected ejected drives in v0.4.2).
      driveDetails = L.removeDrive(driveDetails, entry.path);
      drives = drives.filter(d => L.driveLetter(d.path) !== L.driveLetter(entry.path));
      settings.driveCache = L.normalizeDriveCache(driveDetails);
      saveSettings();
      renderSidebar();
      panes.forEach((pn, j) => {
        const tb = curTab(j);
        if (pn.el && tb && tb.type === 'thispc') {
          tb.entries = driveDetails.map(driveEntry);
          tb.selection.delete(entry.path);
          applyDisplay(j);
        }
      });
      updateSidePanes();
      toast('⏏ ' + t('ejected') + ' ' + entry.name);
    } else toast('⚠ ' + t('ejectFailed'));
  } catch (e) { toast('⚠ ' + t('ejectFailed')); }
}
/* v0.4.3 point 18: This PC right-click (sidebar, tab, background). */
function showThisPcMenu(i, x, y) {
  ensureDetectedApps();
  const tool = name => () => shellToolAction(name);
  const items = L.thisPcMenuModel().map(node => {
    if (node === 'sep') return { sep: true };
    if (typeof node === 'object' && node.id === 'terminalHere')
      return { label: t('terminalHere'), icon: '💻', submenu: terminalMenuItems(homePath) };
    const map = {
      open: [t('open'), '🖥', () => gotoSpecial('thispc', '')],
      openNewTab: [t('openNewTab'), '🗂', () => { const pane = panes[i];
        const tab = makeTab({ type: 'thispc', path: '' });
        pane.tabs.splice(pane.active + 1, 0, tab); pane.active++;
        renderTabs(i); loadTab(i, tab); }],
      openNewWindow: [t('openNewWindow'), '🪟', () => window.yz.openWindow(homePath)],
      refresh: [t('refresh'), '⟳', () => refreshPane(i, true, true)],
      manageDrives: [t('manageDrives'), '🛠', tool('manage')],
      mapDrive: [t('mapDrive'), '🌐', tool('mapDrive')],
      disconnectDrive: [t('disconnectDrive'), '🚫', tool('disconnectDrive')],
      addNetworkLocation: [t('addNetworkLocation'), '➕', () => addNetworkLocation()],
      changeIcon: [t('changeIcon'), '🎨', () => changeIconModal(
        { name: t('thisPc'), path: 'thispc:', isDir: true, group: 'drive', drive: { root: 'thispc:' } })],
      systemAbout: [t('systemAbout'), '🖥', () =>
        window.yz.openExternal('ms-settings:about').catch(e => toast('⚠ ' + e.message))],
      folderOptions: [t('folderOptions'), '⚙', () => folderOptionsModal()],
      properties: [t('properties'), 'ℹ', () =>
        window.yz.openExternal('ms-settings:about').catch(e => toast('⚠ ' + e.message))],
    };
    const [label, icon, fn] = map[node] || [node, '', () => {}];
    return { label, icon, fn, hint: node === 'refresh' ? shortcutLabel('refresh') : '' };
  });
  showMenu(items, x, y);
}
function driveMenuItems(root, detail) {
  const entry = detail ? driveEntry(detail) : { name: root, path: root, isDir: true, group: 'drive', drive: detail || { root } };
  const model = L.contextMenuModel({ isDrive: true, selCount: 1,
    isNetworkDrive: !!(detail && detail.isNetwork),
    isRemovable: L.isRemovableDrive(detail) });
  const map = {
    open: [t('open'), () => gotoLocal(root)],
    openNewTab: [t('openNewTab'), () => newTab(activePane, root)],
    openNewWindow: [t('openNewWindow'), () => window.yz.openWindow(root)],
    pinQuick: [t('pinQuick'), () => {
      settings.quickAccess = settings.quickAccess || [];
      if (!settings.quickAccess.some(q => q.path === root))
        settings.quickAccess.push({ name: entry.name, path: root });
      saveSettings(); renderQuickAccess(); toast('📌 ' + t('pinned'));
    }],
    manageDrives: [t('manageDrives'), () => shellToolAction('manage')],
    mapDrive: [t('mapDrive'), () => shellToolAction('mapDrive')],
    disconnectDrive: [t('disconnectDrive'), () => shellToolAction('disconnectDrive')],
    addNetworkLocation: [t('addNetworkLocation'), () => addNetworkLocation()],
    copy: [t('copy'), () => {
      clipboard = { mode: 'copy', paths: [root], ftpSessionId: null, ftpPaths: null, driveRoot: root };
      toast('📋 ' + entry.name); renderCommandBar();
    }],
    paste: [t('paste'), async () => {
      if (!clipboard || !clipboard.paths.length) { toast('⚠ ' + t('paste')); return; }
      await enqueueCopy(clipboard.paths.filter(pth => pth !== root), root, clipboard.mode === 'cut');
      if (clipboard.mode === 'cut') clipboard = null;
      renderCommandBar();
    }],
    copyAsPath: [t('copyAsPath'), () => { navigator.clipboard.writeText(root); toast(t('pathCopied')); }],
    terminalHere: [t('terminalHere'), null],
    changeIcon: [t('changeIcon'), () => changeIconModal(entry)],
    ejectDrive: [t('ejectDrive'), () => ejectDriveAction(entry)],
    formatDrive: [t('formatDrive'), () => formatDriveAction(detail, entry)],
    properties: [t('properties'), () => nativeProperties(entry)],
  };
  return model.map(node => {
    if (node === 'sep') return { sep: true };
    if (typeof node === 'object' && node.id === 'terminalHere')
      return { label: t('terminalHere'), icon: '💻', submenu: terminalMenuItems(root) };
    const [label, fn] = map[node] || [node, () => {}];
    return { label, icon: CTX_ICONS[node] || '💽', fn,
      disabled: node === 'paste' && !clipboard };
  });
}
function showDriveMenu(x, y, root, detail) {
  ensureDetectedApps();
  // Explicit right-click: one session-cached drive-details fetch so
  // Eject/Format eligibility (removable/network) is accurate.
  refreshDriveDetails('drive-menu');
  showMenu(driveMenuItems(root, detail), x, y);
}
function gotoLocal(pathStr) {
  const i = activePane, tab = curTab(i);
  if (settings.folderOptions && settings.folderOptions.showRecent) {
    settings.recentPaths = [pathStr, ...(settings.recentPaths || []).filter(x => x !== pathStr)].slice(0, 20);
  }
  if (tab.type !== 'local') {
    const pane = panes[i];
    pane.tabs[pane.active] = makeTab({ path: pathStr });
    renderTabs(i); loadTab(i, curTab(i));
  } else navigate(i, pathStr);
}
function gotoSpecial(type, pathStr) {
  const i = activePane, pane = panes[i];
  const tab = makeTab({ type, path: pathStr || '' });
  if (type === 'gallery') { tab.groupBy = 'date'; }
  pane.tabs[pane.active] = tab;
  renderTabs(i); loadTab(i, tab);
}
function renderNetwork() {
  const n = $('#network'); if (!n) return;
  n.innerHTML = '';
  for (const loc of (settings.networkLocations || [])) {
    const nb = sideButton(loc.name, loc.type === 'ftp' ? '🌐' : '🗄', () => {
      if (loc.type === 'ftp') ftpPrompt(activePane, loc);
      else gotoLocal(loc.path);
    }, () => {
      settings.networkLocations = settings.networkLocations.filter(x => x !== loc);
      window.yz.settingsSet(settings); renderNetwork();
    });
    if (loc.type !== 'ftp') wireDropTarget(nb, () => loc.path, activePane);
    n.appendChild(nb);
  }
  n.appendChild(sideButton(t('ftpConnect'), '🌐', () => ftpPrompt(activePane, {})));
  n.appendChild(sideButton('Add network location…', '➕', addNetworkLocation));
}
async function addNetworkLocation() {
  showModal(`<h2>Network location</h2>
    <label>Name</label><input id="nlName" type="text" placeholder="My NAS">
    <label>Type</label><select id="nlType" style="width:100%"><option value="unc">SMB / UNC path (\\\\server\\share)</option><option value="ftp">FTP server</option></select>
    <label>Path or host</label><input id="nlPath" type="text" placeholder="\\\\server\\share  or  ftp.example.com">
    <label>${esc(t('user'))} (FTP only, optional)</label><input id="nlUser" type="text" placeholder="username">
    <div class="warn">⚠ ${esc(t('ftpWarn'))}</div>
    <div class="modal-actions"><button class="btn" id="mCancel">${esc(t('cancel'))}</button>
    <button class="btn primary" id="mOk">${esc(t('ok'))}</button></div>`);
  $('#mCancel').onclick = hideModal;
  $('#mOk').onclick = () => {
    const type = $('#nlType').value, val = $('#nlPath').value.trim();
    if (!val) return;
    settings.networkLocations = settings.networkLocations || [];
    if (type === 'ftp') {
      const parsed = L.parseFtpInput(val, 21, '/');
      if (parsed.error) { toast('⚠ ' + t('ftpHostInvalid')); return; }
      settings.networkLocations.push({ name: $('#nlName').value.trim() || parsed.host, type,
        host: parsed.host, port: parsed.port, user: $('#nlUser').value.trim() || parsed.user, path: parsed.path });
    } else {
      const unc = L.normalizeUncPath(val);
      settings.networkLocations.push({ name: $('#nlName').value.trim() || val, type,
        path: unc.isUnc ? unc.path : val });
    }
    window.yz.settingsSet(settings); renderNetwork(); hideModal();
  };
}



/* ---------- v0.4: Folder Options / default manager / custom icons ---------- */
function defaultManagerHtml() {
  return `<h3>${esc(t('defaultManager'))}</h3>
    <p id="dmStatus" style="color:var(--muted);font-size:13px">…</p>
    <div class="warn">⚠ ${esc(t('defaultWarn'))}</div>
    <div class="modal-actions" style="justify-content:flex-start;flex-wrap:wrap">
      <button class="btn primary" id="dmEnable">${esc(t('createRegFiles'))}</button>
      <button class="btn" id="dmRestore">${esc(t('createRestoreReg'))}</button>
      <button class="btn" id="dmVerify">${esc(t('verifyStatus'))}</button>
      <button class="btn" id="dmSettings">${esc(t('defaultAppsSettings'))}</button>
    </div>
    <p id="dmFiles" style="color:var(--muted);font-size:12px;word-break:break-all"></p>`;
}
async function wireDefaultManager() {
  const statusEl = $('#dmStatus'); if (!statusEl) return;
  const refresh = async force => {
    try {
      const st = await window.yz.defaultManagerStatus(force);
      statusEl.textContent = !st.supported ? t('unknown') : st.isDefault ? '✓ ' + t('isDefaultNow') : t('isNotDefault');
    } catch { statusEl.textContent = t('unknown'); }
  };
  refresh(false);
  const showFiles = (msg, files) => {
    const el = $('#dmFiles'); if (!el) return;
    el.innerHTML = esc(msg) + '<br>' + files.map(esc).join('<br>') +
      ` <button class="btn" id="dmOpenDl">${esc(t('openDownloads'))}</button>`;
    const b = $('#dmOpenDl');
    if (b) b.onclick = () => { hideModal(); gotoLocal((places.find(p => p.id === 'downloads') || {}).path || homePath); };
  };
  $('#dmEnable').onclick = async () => {
    try {
      const r = await window.yz.defaultManagerEnable(settings.defaultManagerBackup || null);
      if (!settings.defaultManagerBackup) settings.defaultManagerBackup = r.backup;
      saveSettings(); showFiles(t('regFilesCreated'), [r.makeFile, r.restoreFile]);
    } catch (e) { toast('⚠ ' + (e.message || e)); }
  };
  $('#dmRestore').onclick = async () => {
    try {
      const r = await window.yz.defaultManagerRestore(settings.defaultManagerBackup || {});
      showFiles(t('restoreRegCreated'), [r.restoreFile]);
    } catch (e) { toast('⚠ ' + (e.message || e)); }
  };
  $('#dmVerify').onclick = () => refresh(true);
  $('#dmSettings').onclick = () => window.yz.openExternal('ms-settings:defaultapps').catch(e => toast('⚠ ' + e.message));
}
function folderOptionsModal() {
  let tabName = 'general';
  const fo = () => settings.folderOptions = { sameWindow: true, singleClick: false, showRecent: true,
    searchSubfolders: true, searchExact: false, ...(settings.folderOptions || {}) };
  const draw = () => {
    fo();
    let body = '';
    if (tabName === 'general') {
      body = `
      <label class="checkline"><input type="radio" name="foWin" value="same" ${settings.folderOptions.sameWindow ? 'checked' : ''}> ${esc(t('optSameWindow'))}</label>
      <label class="checkline"><input type="radio" name="foWin" value="new" ${!settings.folderOptions.sameWindow ? 'checked' : ''}> ${esc(t('optNewWindow'))}</label>
      <label class="checkline"><input type="radio" name="foClick" value="single" ${settings.folderOptions.singleClick ? 'checked' : ''}> ${esc(t('optSingleClick'))}</label>
      <label class="checkline"><input type="radio" name="foClick" value="double" ${!settings.folderOptions.singleClick ? 'checked' : ''}> ${esc(t('optDoubleClick'))}</label>
      <label class="checkline"><input type="checkbox" id="foRecent" ${settings.folderOptions.showRecent ? 'checked' : ''}> ${esc(t('optRecent'))}</label>
      <label>${esc(t('startAt'))}</label>
      <select id="foStartAt" style="width:100%">
        <option value="thispc" ${settings.startAt === 'thispc' ? 'selected' : ''}>${esc(t('startThisPc'))}</option>
        <option value="home" ${settings.startAt === 'home' ? 'selected' : ''}>${esc(t('startHome'))}</option>
        <option value="last" ${settings.startAt === 'last' ? 'selected' : ''}>${esc(t('startLast'))}</option>
      </select>
      <label class="checkline"><input type="checkbox" id="foCmdLabels" ${settings.commandBarLabels !== false ? 'checked' : ''}> ${esc(t('commandBarLabels'))}</label>
      ${defaultManagerHtml()}`;
    } else if (tabName === 'view') {
      body = `
      <label class="checkline"><input type="checkbox" id="foHidden" ${settings.showHidden ? 'checked' : ''}> ${esc(t('hiddenItems'))}</label>
      <label class="checkline"><input type="checkbox" id="foExt" ${settings.showExtensions !== false ? 'checked' : ''}> ${esc(t('extensions'))}</label>
      <label class="checkline"><input type="checkbox" id="foCheck" ${settings.checkBoxes ? 'checked' : ''}> ${esc(t('checkBoxes'))}</label>
      <label class="checkline"><input type="checkbox" id="foCompact" ${settings.compact ? 'checked' : ''}> ${esc(t('compact'))}</label>
      <label class="checkline"><input type="checkbox" id="foDetails" ${settings.detailsPane ? 'checked' : ''}> ${esc(t('detailsPane'))}</label>
      <label class="checkline"><input type="checkbox" id="foPreview" ${settings.previewPane ? 'checked' : ''}> ${esc(t('previewPane'))}</label>
      <div class="modal-actions" style="justify-content:flex-start"><button class="btn" id="foResetView">${esc(t('resetSettings'))}</button></div>`;
    } else if (tabName === 'shortcuts') {
      body = shortcutsEditorHtml();
    } else {
      body = `
      <label class="checkline"><input type="checkbox" id="foSearchSub" ${settings.folderOptions.searchSubfolders ? 'checked' : ''}> ${esc(t('optSearchSub'))}</label>
      <label class="checkline"><input type="checkbox" id="foSearchExact" ${settings.folderOptions.searchExact ? 'checked' : ''}> ${esc(t('optSearchExact'))}</label>`;
    }
    showModal(`<h2>⚙ ${esc(t('folderOptions'))}</h2>
      <div class="opt-tabs">
        <button data-fotab="general" class="${tabName === 'general' ? 'active' : ''}">${esc(t('general'))}</button>
        <button data-fotab="view" class="${tabName === 'view' ? 'active' : ''}">${esc(t('view'))}</button>
        <button data-fotab="search" class="${tabName === 'search' ? 'active' : ''}">${esc(t('searchTab'))}</button>
        <button data-fotab="shortcuts" class="${tabName === 'shortcuts' ? 'active' : ''}">${esc(t('shortcutsTab'))}</button>
      </div>${body}
      <div class="modal-actions" style="justify-content:space-between">
        <button class="btn" id="foWindows">${esc(t('windowsFolderOptions'))}</button>
        <button class="btn primary" id="mOk">${esc(t('close'))}</button>
      </div>`);
    document.querySelectorAll('[data-fotab]').forEach(b => b.onclick = () => { tabName = b.dataset.fotab; draw(); });
    const bind = (id, fn) => { const el = $(id); if (el) el.addEventListener('change', () => fn(el)); };
    document.querySelectorAll('input[name=foWin]').forEach(r => r.addEventListener('change', () => {
      settings.folderOptions.sameWindow = r.value === 'same'; saveSettings(); }));
    document.querySelectorAll('input[name=foClick]').forEach(r => r.addEventListener('change', () => {
      settings.folderOptions.singleClick = r.value === 'single'; saveSettings(); }));
    bind('#foRecent', el => { settings.folderOptions.showRecent = el.checked; saveSettings(); });
    bind('#foStartAt', el => { settings.startAt = el.value; saveSettings(); });
    bind('#foCmdLabels', el => { settings.commandBarLabels = el.checked; saveSettings(); renderCommandBar(); });
    bind('#foHidden', el => { settings.showHidden = el.checked; saveSettings(); panes.forEach((pn, j) => { if (pn.el) applyDisplay(j); }); });
    bind('#foExt', el => { settings.showExtensions = el.checked; saveSettings(); panes.forEach((pn, j) => { if (pn.el) renderRows(j); }); });
    bind('#foCheck', el => { settings.checkBoxes = el.checked; saveSettings(); panes.forEach((pn, j) => { if (pn.el) renderRows(j); }); });
    bind('#foCompact', el => { settings.compact = el.checked; saveSettings(); panes.forEach((pn, j) => { if (pn.el) renderList(j, false); }); });
    bind('#foDetails', el => { settings.detailsPane = el.checked; saveSettings(); updateSidePanes(); applyLayout(); });
    bind('#foPreview', el => { settings.previewPane = el.checked; saveSettings(); updateSidePanes(); applyLayout(); });
    bind('#foSearchSub', el => { settings.folderOptions.searchSubfolders = el.checked; saveSettings(); });
    bind('#foSearchExact', el => { settings.folderOptions.searchExact = el.checked; saveSettings(); });
    const rv = $('#foResetView');
    if (rv) rv.onclick = () => {
      settings.showHidden = false; settings.showExtensions = true; settings.checkBoxes = false;
      settings.compact = false; saveSettings(); draw();
      panes.forEach((pn, j) => { if (pn.el) { applyDisplay(j); renderList(j, false); } });
    };
    if (tabName === 'general') wireDefaultManager();
    if (tabName === 'shortcuts') wireShortcutsEditor(draw);
    $('#foWindows').onclick = () => shellToolAction('folderOptions');
    $('#mOk').onclick = hideModal;
  };
  draw();
}

const BUILTIN_ICON_GLYPHS = ['📁','🗂','💽','🖥','🎮','🎵','🎬','🖼','📄','📦','🔐','⭐','❤','🔥','🌐','🏠','💼','🎓','🛠','☁'];
function changeIconModal(entry) {
  if (!entry) return;
  const isDrive = !!entry.drive;
  const ext = (entry.ext || L.extOf(entry.name || '')).toLowerCase();
  const typeKey = isDrive ? 'drive' : entry.isDir ? 'folder' : (entry.group || 'file');
  const scopes = [{ id: 'path', label: t('iconScopeItem') }];
  if (isDrive) scopes.push({ id: 'drive', label: t('iconScopeDrive') });
  if (!entry.isDir && ext) scopes.push({ id: 'ext', label: t('iconScopeExt') + ' (.' + ext + ')' });
  scopes.push({ id: 'type', label: t('iconScopeType') });
  showModal(`<h2>🎨 ${esc(t('changeIcon'))} — ${esc(entry.name)}</h2>
    <label>${esc(t('changeIcon'))}</label>
    <select id="iconScope" style="width:100%">${scopes.map(sc =>
      `<option value="${sc.id}">${esc(sc.label)}</option>`).join('')}</select>
    <h3>${esc(t('builtInIcons'))}</h3>
    <div class="icon-gallery">${BUILTIN_ICON_GLYPHS.map(g =>
      `<button data-glyph="${g}" aria-label="icon ${g}">${g}</button>`).join('')}</div>
    ${entry.isDir && !isDrive ? `<label class="checkline"><input type="checkbox" id="iconExplorer"> ${esc(t('iconExplorerToo'))}</label>` : ''}
    <div class="modal-actions" style="justify-content:space-between;flex-wrap:wrap">
      <span><button class="btn" id="iconPick">${esc(t('chooseIconFile'))}</button>
      <button class="btn danger" id="iconReset">${esc(t('resetIcon'))}</button></span>
      <button class="btn" id="mCancel">${esc(t('cancel'))}</button>
    </div>`);
  const applyValue = async value => {
    const scope = $('#iconScope').value;
    settings.iconMappings = L.normalizeIconMappings(settings.iconMappings);
    const key = scope === 'path' ? entry.path
      : scope === 'drive' ? L.driveLetter(entry.path)
      : scope === 'ext' ? ext : typeKey;
    if (value) settings.iconMappings[scope][key] = value;
    else delete settings.iconMappings[scope][key];
    saveSettings();
    const explorerToo = $('#iconExplorer') && $('#iconExplorer').checked;
    if (explorerToo && value && !value.startsWith('glyph:')) {
      try { await window.yz.iconApplyExplorer(entry.path, value); }
      catch (e) { toast('⚠ ' + (e.message || e)); }
    }
    if (explorerToo && !value) {
      try { await window.yz.iconRemoveExplorer(entry.path); } catch {}
    }
    hideModal();
    toast('🎨 ' + t('iconApplied'));
    renderSidebar();
    panes.forEach((pn, j) => { if (pn.el) renderRows(j); });
    updateSidePanes();
  };
  document.querySelectorAll('[data-glyph]').forEach(b =>
    b.onclick = () => applyValue('glyph:' + b.dataset.glyph));
  $('#iconPick').onclick = async () => {
    const file = await window.yz.pickFile([{ name: 'Icons', extensions: ['ico', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }]);
    if (!file) return;
    try {
      const r = await window.yz.iconImport(file);
      iconDataCache.delete(r.stored);
      await applyValue(r.stored);
    } catch (e) { toast('⚠ ' + (e.message || e)); }
  };
  $('#iconReset').onclick = () => applyValue(null);
  $('#mCancel').onclick = hideModal;
}

/* ---------- theme customizer + options ---------- */
function applyTheme(theme) {
  const normalized = L.normalizeTheme(theme);
  settings.theme = normalized;
  const root = document.documentElement;
  const c = normalized.colors;
  const vars = { accent:'--accent', accent2:'--accent2', bg:'--bg', bg2:'--bg2', panel:'--panel',
    panel2:'--panel2', sidebar:'--sidebar', text:'--text', muted:'--muted', border:'--border', selection:'--selection' };
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(v, c[k]);
  root.style.setProperty('--on-accent', L.onAccentColor(c.accent));
  root.dataset.themeLight = (parseInt(c.bg.slice(1, 3), 16) + parseInt(c.bg.slice(3, 5), 16) + parseInt(c.bg.slice(5, 7), 16)) > 380 ? '1' : '0';
  return normalized;
}
const THEME_LABELS = { accent:'accent', accent2:'accent2', bg:'background', bg2:'background2', panel:'panel',
  panel2:'panel2', sidebar:'sidebarColor', text:'textColor', muted:'mutedColor', border:'borderColor', selection:'selectionColor' };
function themeEditorHtml() {
  const c = settings.theme.colors;
  const presets = Object.entries(L.THEME_PRESETS).map(([id, p]) => `
    <button class="preset ${settings.theme.preset === id ? 'active' : ''}" data-preset="${id}">
      <span class="swatches">${['bg','panel2','accent','accent2','text'].map(k => `<span class="sw" style="background:${p.colors[k]}"></span>`).join('')}</span>
      ${esc(p.name)}</button>`).join('');
  const pickers = L.THEME_KEYS.map(k => `
    <div class="color-row"><label>${esc(t(THEME_LABELS[k]))}</label>
      <input type="color" data-theme-color="${k}" value="${c[k]}">
      <input type="text" data-theme-hex="${k}" value="${c[k]}" spellcheck="false"></div>`).join('');
  const warn = L.themeWarnings(c).length ? `<div class="warn">⚠ ${esc(t('contrastWarn'))}</div>` : '';
  const customs = L.normalizeCustomThemes(settings.customThemes);
  const customHtml = customs.length ? customs.map(ct => `
    <div class="theme-custom-row">
      <span class="swatches" style="display:flex;gap:3px">${['bg','panel2','accent','accent2'].map(k =>
        `<span class="sw" style="width:18px;height:18px;border-radius:5px;display:inline-block;background:${ct.colors[k]}"></span>`).join('')}</span>
      <span class="grow">${esc(ct.name)}${editingThemeId === ct.id ? ' ✏' : ''}</span>
      <button class="btn" data-custom-apply="${ct.id}">${esc(t('apply'))}</button>
      <button class="btn" data-custom-edit="${ct.id}">${esc(t('editTheme'))}</button>
      <button class="btn" data-custom-dup="${ct.id}">${esc(t('duplicateTheme'))}</button>
      <button class="btn danger" data-custom-del="${ct.id}">${esc(t('deleteTheme'))}</button>
    </div>`).join('')
    : `<p style="color:var(--muted);font-size:12px">${esc(t('noCustomThemes'))}</p>`;
  return `<h3>${esc(t('theme'))}</h3><div class="preset-grid">${presets}</div>
    <h3>${esc(t('customThemes'))}</h3>${customHtml}
    <h3>${esc(t('customTheme'))}</h3><div class="color-grid">${pickers}</div>
    <div class="modal-actions" style="justify-content:flex-start;flex-wrap:wrap">
      <button class="btn primary" id="themeSaveCustom">${esc(editingThemeId ? t('saveTheme') : t('addTheme'))}</button>
      <button class="btn" id="themeSaveAs">${esc(t('saveThemeAs'))}</button>
      ${editingThemeId ? `<button class="btn" id="themeCancelEdit">${esc(t('cancel'))}</button>` : ''}
    </div>
    <div id="themeWarn">${warn}</div>
    <div class="modal-actions" style="justify-content:flex-start">
      <button class="btn" id="themeReset">${esc(t('resetTheme'))}</button>
      <button class="btn" id="themeExport">${esc(t('exportTheme'))}</button>
      <button class="btn" id="themeImport">${esc(t('importTheme'))}</button>
      <input type="file" id="themeFile" accept=".json,application/json" class="hidden">
    </div>`;
}
function wireThemeEditor(rerender) {
  settings.customThemes = L.normalizeCustomThemes(settings.customThemes);
  const saveAs = async forceNew => {
    const existing = editingThemeId && !forceNew
      ? settings.customThemes.find(x => x.id === editingThemeId) : null;
    const name = await promptModal(t('themeName'), t('themeName'),
      existing ? existing.name : t('customThemes') + ' ' + (settings.customThemes.length + 1));
    if (!name || !name.trim()) return;
    const theme = { id: existing ? existing.id : 'custom-' + Date.now().toString(36),
      name: name.trim(), colors: { ...settings.theme.colors } };
    settings.customThemes = L.upsertCustomTheme(settings.customThemes, theme);
    editingThemeId = theme.id;
    applyTheme({ preset: theme.id, colors: theme.colors });
    saveSettings(); rerender(); toast('🎨 ' + theme.name);
  };
  const sc = $('#themeSaveCustom'); if (sc) sc.onclick = () => saveAs(false);
  const sa = $('#themeSaveAs'); if (sa) sa.onclick = () => saveAs(true);
  const ce = $('#themeCancelEdit'); if (ce) ce.onclick = () => { editingThemeId = null; rerender(); };
  document.querySelectorAll('[data-custom-apply]').forEach(b => b.onclick = () => {
    const ct = settings.customThemes.find(x => x.id === b.dataset.customApply);
    if (ct) { editingThemeId = ct.id; applyTheme({ preset: ct.id, colors: { ...ct.colors } }); saveSettings(); rerender(); }
  });
  document.querySelectorAll('[data-custom-edit]').forEach(b => b.onclick = () => {
    const ct = settings.customThemes.find(x => x.id === b.dataset.customEdit);
    if (ct) { editingThemeId = ct.id; applyTheme({ preset: ct.id, colors: { ...ct.colors } }); saveSettings(); rerender(); }
  });
  document.querySelectorAll('[data-custom-dup]').forEach(b => b.onclick = () => {
    const ct = settings.customThemes.find(x => x.id === b.dataset.customDup);
    if (!ct) return;
    const copy = { id: 'custom-' + Date.now().toString(36), name: ct.name + ' copy', colors: { ...ct.colors } };
    settings.customThemes = L.upsertCustomTheme(settings.customThemes, copy);
    saveSettings(); rerender();
  });
  document.querySelectorAll('[data-custom-del]').forEach(b => b.onclick = async () => {
    const ct = settings.customThemes.find(x => x.id === b.dataset.customDel);
    if (!ct || !(await confirmModal(t('deleteTheme') + ': ' + ct.name + '?', true))) return;
    settings.customThemes = L.deleteCustomTheme(settings.customThemes, ct.id);
    if (editingThemeId === ct.id) editingThemeId = null;
    saveSettings(); rerender();
  });
  document.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => {
    editingThemeId = null;
    applyTheme({ preset: b.dataset.preset, colors: { ...L.THEME_PRESETS[b.dataset.preset].colors } });
    saveSettings(); rerender();
  });
  const onColor = (key, value) => {
    if (!L.isHexColor(value)) return;
    const colors = { ...settings.theme.colors, [key]: value.toLowerCase() };
    applyTheme({ preset: 'custom', colors });
    saveSettings();
    const warnEl = $('#themeWarn');
    if (warnEl) warnEl.innerHTML = L.themeWarnings(colors).length ? `<div class="warn">⚠ ${esc(t('contrastWarn'))}</div>` : '';
    const hex = document.querySelector(`[data-theme-hex="${key}"]`);
    const picker = document.querySelector(`[data-theme-color="${key}"]`);
    if (hex && hex.value !== colors[key]) hex.value = colors[key];
    if (picker && picker.value !== colors[key]) picker.value = colors[key];
    document.querySelectorAll('[data-preset]').forEach(x => x.classList.remove('active'));
  };
  document.querySelectorAll('[data-theme-color]').forEach(inp => inp.addEventListener('input', () => onColor(inp.dataset.themeColor, inp.value)));
  document.querySelectorAll('[data-theme-hex]').forEach(inp => inp.addEventListener('change', () => onColor(inp.dataset.themeHex, inp.value.trim())));
  $('#themeReset').onclick = () => { applyTheme(null); saveSettings(); rerender(); };
  $('#themeExport').onclick = () => {
    const blob = new Blob([JSON.stringify({ app: 'YZ Files Manager', version: APP_VERSION, theme: settings.theme, customThemes: settings.customThemes }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'yz-files-manager-theme.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $('#themeImport').onclick = () => $('#themeFile').click();
  $('#themeFile').addEventListener('change', async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (Array.isArray(parsed.customThemes))
        settings.customThemes = L.normalizeCustomThemes([...(settings.customThemes || []), ...parsed.customThemes]);
      applyTheme(parsed.theme || parsed);
      saveSettings(); rerender();
      toast('🎨 ' + t('theme'));
    } catch (err) { toast('⚠ ' + err.message); }
  });
}
function themeModal() {
  const draw = () => {
    showModal(`<h2>🎨 ${esc(t('theme'))}</h2>${themeEditorHtml()}
      <div class="modal-actions"><button class="btn primary" id="mOk">${esc(t('close'))}</button></div>`);
    wireThemeEditor(draw);
    $('#mOk').onclick = hideModal;
  };
  draw();
}
function optionsModal() {
  const draw = () => {
    showModal(`<h2>⚙ ${esc(t('options'))}</h2>
      <h3>${esc(t('general'))}</h3>
      <label>${esc(t('language'))}</label>
      <select id="optLang" style="width:100%"><option value="en" ${settings.lang === 'en' ? 'selected' : ''}>English</option>
      <option value="ar" ${settings.lang === 'ar' ? 'selected' : ''}>العربية</option></select>
      <label>${esc(t('defaultView'))}</label>
      <select id="optView" style="width:100%">${VIEW_MENU.map(([m, label]) =>
        `<option value="${m}" ${settings.defaultView === m ? 'selected' : ''}>${esc(t(label))}</option>`).join('')}</select>
      <label class="checkline"><input type="checkbox" id="optHidden" ${settings.showHidden ? 'checked' : ''}> ${esc(t('hiddenItems'))}</label>
      <label class="checkline"><input type="checkbox" id="optExt" ${settings.showExtensions !== false ? 'checked' : ''}> ${esc(t('extensions'))}</label>
      <label class="checkline"><input type="checkbox" id="optCheck" ${settings.checkBoxes ? 'checked' : ''}> ${esc(t('checkBoxes'))}</label>
      <label class="checkline"><input type="checkbox" id="optCompact" ${settings.compact ? 'checked' : ''}> ${esc(t('compact'))}</label>
      <label class="checkline"><input type="checkbox" id="optDetails" ${settings.detailsPane ? 'checked' : ''}> ${esc(t('detailsPane'))}</label>
      <label class="checkline"><input type="checkbox" id="optPreview" ${settings.previewPane ? 'checked' : ''}> ${esc(t('previewPane'))}</label>
      <label class="checkline"><input type="checkbox" id="optVerify" ${settings.verifyCopy ? 'checked' : ''}> ${esc(t('verify'))}</label>
      <label class="checkline"><input type="checkbox" id="optConfirm" ${settings.confirmDelete !== false ? 'checked' : ''}> ${esc(t('confirmDeletes'))}</label>
      <label class="checkline"><input type="checkbox" id="optQuoted" ${settings.copyAsPathQuoted ? 'checked' : ''}> ${esc(t('copyAsPathQuoted'))}</label>
      <label>${esc(t('startAt'))}</label>
      <select id="optStartAt" style="width:100%">
        <option value="thispc" ${settings.startAt === 'thispc' ? 'selected' : ''}>${esc(t('startThisPc'))}</option>
        <option value="home" ${settings.startAt === 'home' ? 'selected' : ''}>${esc(t('startHome'))}</option>
        <option value="last" ${settings.startAt === 'last' ? 'selected' : ''}>${esc(t('startLast'))}</option>
      </select>
      <button class="btn" id="optFolderOptions" style="margin-top:12px">⚙ ${esc(t('folderOptions'))}</button>
      <button class="btn" id="optShortcuts" style="margin-top:12px">⌨ ${esc(t('shortcutsTab'))}</button>
      ${defaultManagerHtml()}
      ${themeEditorHtml()}
      <div class="modal-actions" style="justify-content:space-between">
        <button class="btn danger" id="optReset">${esc(t('resetSettings'))}</button>
        <button class="btn primary" id="mOk">${esc(t('close'))}</button>
      </div>`);
    wireThemeEditor(draw);
    const bind = (id, fn) => { const el = $(id); if (el) el.addEventListener('change', () => fn(el)); };
    bind('#optLang', el => { settings.lang = el.value; saveSettings(); applyLang(); buildPanes(); renderSidebar(); draw(); });
    bind('#optView', el => { settings.defaultView = el.value; settings.paneViews = [el.value, el.value]; saveSettings(); panes.forEach((p, j) => { if (p.el) { renderColHead(j); renderList(j, true); } }); });
    bind('#optHidden', el => { settings.showHidden = el.checked; saveSettings(); panes.forEach((p, j) => { if (p.el) applyDisplay(j); }); });
    bind('#optExt', el => { settings.showExtensions = el.checked; saveSettings(); panes.forEach((p, j) => { if (p.el) renderRows(j); }); });
    bind('#optCheck', el => { settings.checkBoxes = el.checked; saveSettings(); panes.forEach((p, j) => { if (p.el) renderRows(j); }); });
    bind('#optCompact', el => { settings.compact = el.checked; saveSettings(); panes.forEach((p, j) => { if (p.el) renderList(j, false); }); });
    bind('#optDetails', el => { settings.detailsPane = el.checked; saveSettings(); updateSidePanes(); });
    bind('#optPreview', el => { settings.previewPane = el.checked; saveSettings(); updateSidePanes(); });
    bind('#optVerify', el => { settings.verifyCopy = el.checked; saveSettings(); applyLang(); });
    bind('#optConfirm', el => { settings.confirmDelete = el.checked; saveSettings(); });
    bind('#optQuoted', el => { settings.copyAsPathQuoted = el.checked; saveSettings(); });
    bind('#optStartAt', el => { settings.startAt = el.value; saveSettings(); });
    const ofo = $('#optFolderOptions'); if (ofo) ofo.onclick = folderOptionsModal;
    const osc = $('#optShortcuts'); if (osc) osc.onclick = shortcutsModal;
    wireDefaultManager();
    $('#optReset').onclick = async () => {
      if (!(await confirmModal(t('resetSettings') + '?', true))) return;
      const lang = settings.lang;
      settings = { ...DEFAULT_SETTINGS, lang, theme: L.normalizeTheme(null), quickAccess: [], networkLocations: settings.networkLocations || [] };
      applyTheme(settings.theme); saveSettings(); applyLang(); buildPanes(); renderSidebar(); updateSidePanes();
      panes.forEach((p, j) => { if (p.el) loadTab(j, curTab(j)); });
      toast('✓ ' + t('resetSettings'));
    };
    $('#mOk').onclick = hideModal;
  };
  draw();
}


/* v0.4.3 point 24: public multi-AV false-positive reporting. */
function falsePositiveModal() {
  const report = L.falsePositiveReportText(APP_VERSION);
  showModal(`<h2>🛡 ${esc(t('reportFalsePositive'))}</h2>
    <p style="line-height:1.6;color:var(--muted)">${esc(t('fpIntro'))}</p>
    <div class="av-grid">${L.AV_REPORT_LINKS.map(l =>
      `<button class="btn" data-av="${esc(l.url)}">${esc(l.name)}</button>`).join('')}</div>
    <label>${esc(t('fpReportText'))}</label>
    <textarea id="fpText" rows="9" style="width:100%">${esc(report)}</textarea>
    <div class="modal-actions">
      <button class="btn" id="fpCopy">${esc(t('copyReport'))}</button>
      <button class="btn primary" id="mOk">${esc(t('close'))}</button></div>`);
  document.querySelectorAll('[data-av]').forEach(b => b.onclick = () =>
    window.yz.openExternal(b.dataset.av).catch(e => toast('⚠ ' + e.message)));
  $('#fpCopy').onclick = async () => {
    await navigator.clipboard.writeText($('#fpText').value);
    toast('📋 ' + t('reportCopied'));
  };
  $('#mOk').onclick = hideModal;
}
function safetyModal() {
  showModal(`<h2>🛡 ${esc(t('safetyTitle'))}</h2>
    <p style="line-height:1.6;color:var(--muted)">${esc(t('safetyNote').replace('{version}', APP_VERSION))}</p>
    <div class="modal-actions"><button class="btn" id="mFalsePositive">${esc(t('reportFalsePositive'))}</button>
    <button class="btn primary" id="mOk">${esc(t('ok'))}</button></div>`);
  $('#mOk').onclick = hideModal;
  $('#mFalsePositive').onclick = falsePositiveModal;
}

/* ---------- about / shortcuts ---------- */
function aboutModal() {
  showModal(`<div style="text-align:center"><img src="assets/yz-files-manager-logo.png" alt="YZ Files Manager" style="width:112px;height:112px"></div>
    <h2 style="text-align:center">YZ Files Manager v${APP_VERSION}</h2>
    <p style="line-height:1.6;color:var(--muted)">A fast, private file manager for Windows by YZ.<br>
    No telemetry. No accounts. No ads. Your files and settings stay on your computer.
    FTP passwords are kept in memory for the session only and are never stored or logged.</p>
    <div class="warn">⚠ ${esc(t('ftpWarn'))}</div>
    <p style="color:var(--muted);font-size:12px">MIT License · Portable build · Unsigned prototype — Windows SmartScreen may warn on first run.</p>
    <p style="color:var(--muted);font-size:12px">${esc(t('startupTime'))}: ${bootTimings.firstPaintMs != null ? bootTimings.firstPaintMs + ' ms' : '—'}
    · ${esc(t('drivesReady'))}: ${bootTimings.drivesMs != null ? bootTimings.drivesMs + ' ms' : '—'}</p>
    <p style="color:var(--muted);font-size:12px;line-height:1.6">${esc(t('safetyNote').replace('{version}', APP_VERSION))}</p>
    <div class="modal-actions" style="flex-wrap:wrap"><button class="btn" id="mShortcuts">${esc(t('shortcutsTab'))}</button>
    <button class="btn" id="mFalsePositive">${esc(t('reportFalsePositive'))}</button>
    <button class="btn primary" id="mOk">${esc(t('close'))}</button></div>`);
  $('#mOk').onclick = hideModal;
  $('#mShortcuts').onclick = shortcutsModal;
  const fp = $('#mFalsePositive');
  if (fp) fp.onclick = falsePositiveModal;
}
function shortcutActionLabel(action) {
  const keys = { copy:'copy', cut:'cut', paste:'paste', rename:'rename', delete:'trash',
    deletePerm:'deletePerm', refresh:'refresh', search:'searchTab', newFolder:'newFolder',
    newTab:'openNewTab', closeTab:'closeTab', dualPane:'dualPane', preview:'previewPane',
    details:'detailsPane', selectAll:'selectAll', undo:'undo', addressBar:'addressBar',
    selectNone:'selectNone', invertSelection:'invertSelection', copyQueue:'queue',
    findDuplicates:'duplicates', diskUsage:'diskUsage', bulkRename:'bulkRename' };
  return t(keys[action] || action);
}
function shortcutsEditorHtml() {
  const map = shortcuts();
  const conflicts = L.shortcutConflicts(settings.shortcuts);
  const conflictActions = new Set(conflicts.flatMap(c => c.actions));
  return `<p style="color:var(--muted);font-size:12px">${esc(t('shortcutHint'))}</p>
    ${conflicts.length ? `<div class="warn">⚠ ${esc(t('shortcutConflict'))}: ${conflicts.map(c => esc(c.combo)).join(', ')}</div>` : ''}
    <div class="result-list">${L.SHORTCUT_ACTIONS.map(a => `
      <div class="rrow shortcut-row${conflictActions.has(a) ? ' conflict' : ''}">
        <span>${esc(shortcutActionLabel(a))}</span>
        <button class="btn shortcut-capture" data-shortcut="${a}">${esc(map[a] || t('shortcutNone'))}</button>
        <button class="btn" data-shortcut-clear="${a}" title="${esc(t('clear'))}">✕</button>
      </div>`).join('')}</div>
    <div class="modal-actions" style="justify-content:flex-start">
      <button class="btn danger" id="shortcutsReset">${esc(t('resetShortcuts'))}</button>
    </div>`;
}
function wireShortcutsEditor(rerender) {
  document.querySelectorAll('[data-shortcut]').forEach(b => {
    b.onclick = () => {
      b.textContent = t('pressKeys'); b.classList.add('capturing');
      const capture = e => {
        e.preventDefault(); e.stopPropagation();
        if (e.key === 'Escape') { cleanup(); rerender(); return; }
        const combo = L.shortcutFromEvent(e);
        if (!combo) return; // wait for non-modifier key
        cleanup();
        const assigned = L.assignShortcut(settings.shortcuts, b.dataset.shortcut, combo);
        settings.shortcuts = assigned.map;
        saveSettings(); renderCommandBar(); rerender();
        toast('⌨ ' + shortcutActionLabel(b.dataset.shortcut) + ' = ' + combo +
          (assigned.cleared.length ? ' · ' + t('shortcutCleared') + ': ' +
            assigned.cleared.map(shortcutActionLabel).join(', ') : ''));
      };
      const cleanup = () => document.removeEventListener('keydown', capture, true);
      document.addEventListener('keydown', capture, true);
    };
  });
  document.querySelectorAll('[data-shortcut-clear]').forEach(b => b.onclick = () => {
    settings.shortcuts = { ...shortcuts(), [b.dataset.shortcutClear]: '' };
    saveSettings(); renderCommandBar(); rerender();
  });
  const reset = $('#shortcutsReset');
  if (reset) reset.onclick = () => {
    settings.shortcuts = { ...L.DEFAULT_SHORTCUTS };
    saveSettings(); renderCommandBar(); rerender();
  };
}
function shortcutsModal() {
  const draw = () => {
    showModal(`<h2>⌨ ${esc(t('shortcutsTab'))}</h2>${shortcutsEditorHtml()}
      <div class="modal-actions"><button class="btn primary" id="mOk">${esc(t('close'))}</button></div>`);
    wireShortcutsEditor(draw);
    $('#mOk').onclick = hideModal;
  };
  draw();
}

/* ---------- top bar wiring ---------- */
function applyLang() {
  document.documentElement.lang = settings.lang;
  document.documentElement.dir = settings.lang === 'ar' ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
  $('#btnLang').textContent = settings.lang === 'ar' ? 'English' : 'العربية';
  $('#verifyToggle').textContent = (settings.verifyCopy ? '☑ ' : '☐ ') + t('verify');
}
function toggleDual() {
  settings.dual = !settings.dual;
  $('#btnDual').classList.toggle('active', settings.dual);
  if (!settings.dual) activePane = 0;
  window.yz.settingsSet(settings);
  buildPanes();
}
$('#btnDual').onclick = toggleDual;
$('#btnTheme').onclick = themeModal;
$('#btnOptions').onclick = optionsModal;
$('#btnLang').onclick = () => {
  settings.lang = settings.lang === 'ar' ? 'en' : 'ar';
  window.yz.settingsSet(settings);
  applyLang(); buildPanes(); renderSidebar();
};
$('#btnTools').onclick = e => { e.stopPropagation(); $('#toolsMenu').classList.toggle('hidden'); };
document.querySelectorAll('#toolsMenu [data-tool]').forEach(b => b.onclick = () => {
  hideMenus();
  const i = activePane;
  ({ speed: toolSpeed, duplicates: toolDuplicates, diskusage: toolDiskUsage,
     checksum: toolChecksum, bulkrename: bulkRenameModal, zipcreate: toolZipCreate,
     verifyToggle: () => { settings.verifyCopy = !settings.verifyCopy; window.yz.settingsSet(settings); applyLang(); toast((settings.verifyCopy ? '☑ ' : '☐ ') + t('verify')); },
  })[b.dataset.tool](i);
});
document.querySelector('.brand').addEventListener('click', aboutModal);
document.querySelector('.brand').style.cursor = 'pointer';
document.querySelector('.brand').title = 'About YZ Files Manager';

/* ---------- init ---------- */
window.yz.onDrivesChanged(({ drives: fast }) => onDrivesChanged(fast || []));
window.yz.onFsChanged(({ path: changed }) => {
  panes.forEach((pn, j) => {
    const tb = curTab(j);
    if (pn.el && tb && tb.type === 'local' && tb.path === changed) refreshPane(j);
  });
});
window.yz.onOpenPath(target => { if (target) gotoLocal(target); });
(async function init() {
  const t0 = performance.now();
  const saved = await window.yz.settingsGet();
  settings = { ...DEFAULT_SETTINGS, ...saved };
  if (saved.view === 'grid' && !saved.paneViews) settings.paneViews = ['largeIcons', 'largeIcons'];
  if (saved.view === 'list' && !saved.paneViews) settings.paneViews = ['details', 'details'];
  settings.theme = L.normalizeTheme(saved.theme && saved.theme.colors ? saved.theme : null);
  settings.quickAccess = Array.isArray(saved.quickAccess) ? saved.quickAccess : [];
  settings.columns = Array.isArray(saved.columns) && saved.columns.length ? saved.columns : DEFAULT_SETTINGS.columns;
  settings.customThemes = L.normalizeCustomThemes(saved.customThemes);
  settings.iconMappings = L.normalizeIconMappings(saved.iconMappings);
  settings.layout = L.normalizeLayout(saved.layout);
  settings.folderOptions = { ...DEFAULT_SETTINGS.folderOptions, ...(saved.folderOptions || {}) };
  settings.shortcuts = L.normalizeShortcuts(saved.shortcuts);
  // First run -> This PC; existing users keep last folder until they choose.
  if (!settings.startAt) settings.startAt = (saved.lastPaths && saved.lastPaths.length) ? 'last' : 'thispc';
  driveDetails = L.normalizeDriveCache(saved.driveCache);
  applyTheme(settings.theme);
  applyLang();
  const sys = await window.yz.places(); // fast: places + statfs drives only
  places = sys.places; drives = sys.drives; homePath = sys.home;
  bootTimings = { ...(sys.timings || {}), drivesMs: Math.round(performance.now() - t0) };
  driveDetails = L.mergeDriveDetails(sys.driveDetails || [], driveDetails);
  settings.columnWidths = L.normalizeColumnWidths(settings.columnWidths);
  $('#btnDual').classList.toggle('active', !!settings.dual);
  const argPath = new URLSearchParams(location.search).get('path');
  if (argPath) panes[0].tabs = [makeTab({ path: argPath })];
  else if (settings.startAt === 'thispc') panes[0].tabs = [makeTab({ type: 'thispc', path: '' })];
  else if (settings.startAt === 'home') panes[0].tabs = [makeTab({ path: homePath })];
  else panes[0].tabs = [makeTab({ path: (settings.lastPaths && settings.lastPaths[0]) || homePath })];
  if (settings.dual) panes[1].tabs = [makeTab({ path: (settings.lastPaths && settings.lastPaths[1]) || homePath })];
  buildPanes();
  renderSidebar();
  markSidebarActive();
  updateSidePanes();
  loadTab(0, curTab(0));
  if (settings.dual) loadTab(1, curTab(1));
  requestAnimationFrame(() => {
    bootTimings.firstPaintMs = Math.round(performance.now() - t0);
    console.log('[yz] first paint', bootTimings.firstPaintMs, 'ms · drives', bootTimings.drivesMs, 'ms');
  });
  if (!settings.safetySeen043) {
    settings.safetySeen043 = true; settings.safetySeen = true; saveSettings();
    setTimeout(safetyModal, 600);
  }
  // v0.4.2 zero-background-spawn: NOTHING is deferred to idle. Drive
  // labels, installed apps and WSL load only on explicit user action
  // (Refresh/F5, Details pane, context menu, Linux click).
})();
