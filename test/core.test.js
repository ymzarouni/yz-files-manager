'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');
const core = require('../src/lib/core');
const { CopyQueue, hashFile } = require('../src/lib/queue');

test('sortEntries folders first, natural name order', () => {
  const out = core.sortEntries([
    { name: 'file10.txt', isDir: false, size: 5 },
    { name: 'Zebra', isDir: true, size: 0 },
    { name: 'file2.txt', isDir: false, size: 9 },
  ]);
  assert.deepEqual(out.map(e => e.name), ['Zebra', 'file2.txt', 'file10.txt']);
});

test('filterEntries hides dotfiles and filters', () => {
  const list = [{ name: '.secret' }, { name: 'Report.pdf' }, { name: 'photo.jpg' }];
  assert.deepEqual(core.filterEntries(list, '', false).map(e => e.name), ['Report.pdf', 'photo.jpg']);
  assert.deepEqual(core.filterEntries(list, 'rep', true).map(e => e.name), ['Report.pdf']);
});

test('bulkRenamePlan find/replace, prefix, numbering', () => {
  const plan = core.bulkRenamePlan(['IMG_1.jpg', 'IMG_2.jpg'],
    { find: 'IMG_', replace: 'Trip-', numbering: true, start: 1, pad: 3 });
  assert.deepEqual(plan.map(p => p.to), ['Trip-1 001.jpg', 'Trip-2 002.jpg']);
  assert.deepEqual(core.renameCollisions([{ from: 'a', to: 'X.txt' }, { from: 'b', to: 'x.txt' }]), ['x.txt']);
});

test('duplicate grouping by size then hash', () => {
  const cand = core.duplicateCandidates([
    { path: 'a', size: 10 }, { path: 'b', size: 10 }, { path: 'c', size: 3 },
  ]);
  assert.equal(cand.length, 1);
  const groups = core.duplicateGroups([
    { path: 'a', size: 10, hash: 'h1' }, { path: 'b', size: 10, hash: 'h1' },
    { path: 'c', size: 10, hash: 'h2' },
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].length, 2);
});

test('keepBothName and parseAddress', () => {
  assert.equal(core.keepBothName('a.txt', n => n === 'a.txt' || n === 'a (2).txt'), 'a (3).txt');
  const ftp = core.parseAddress('ftp://user@ftp.example.com:2121/Public');
  assert.equal(ftp.type, 'ftp'); assert.equal(ftp.host, 'ftp.example.com');
  assert.equal(ftp.port, 2121); assert.equal(ftp.path, '/Public');
  assert.equal(core.parseAddress('C:\\Users').type, 'local');
  assert.equal(core.isPathInside('/tmp/x/y.txt', '/tmp/x'), true);
  assert.equal(core.isPathInside('/tmp/evil.txt', '/tmp/x'), false);
});

async function tmpdir() { return fsp.mkdtemp(path.join(os.tmpdir(), 'yz-test-')); }

test('copy queue copies tree, verifies hash, keepBoth conflict', async () => {
  const root = await tmpdir();
  const src = path.join(root, 'src'); const dest = path.join(root, 'dest');
  await fsp.mkdir(path.join(src, 'sub'), { recursive: true });
  await fsp.mkdir(dest, { recursive: true });
  await fsp.writeFile(path.join(src, 'a.txt'), 'hello yz');
  await fsp.writeFile(path.join(src, 'sub', 'b.bin'), Buffer.alloc(300000, 7));
  await fsp.writeFile(path.join(dest, 'a.txt'), 'existing');
  const events = [];
  const q = new CopyQueue(u => events.push(u));
  q.enqueue({ id: 'j1', sources: [path.join(src, 'a.txt'), path.join(src, 'sub')],
    destDir: dest, move: false, conflict: 'keepBoth', verify: true });
  await new Promise(r => { const iv = setInterval(() => {
    const last = events[events.length - 1];
    if (last && ['done', 'done-with-errors', 'error'].includes(last.state)) { clearInterval(iv); r(); }
  }, 50); });
  const last = events[events.length - 1];
  assert.equal(last.state, 'done');
  assert.equal(await fsp.readFile(path.join(dest, 'a.txt'), 'utf8'), 'existing');
  assert.equal(await fsp.readFile(path.join(dest, 'a (2).txt'), 'utf8'), 'hello yz');
  assert.equal(await hashFile(path.join(src, 'sub', 'b.bin')),
               await hashFile(path.join(dest, 'sub', 'b.bin')));
  await fsp.rm(root, { recursive: true, force: true });
});

test('copy queue move deletes source only after copy', async () => {
  const root = await tmpdir();
  const src = path.join(root, 'm.txt'); const dest = path.join(root, 'out');
  await fsp.writeFile(src, 'move-me'); await fsp.mkdir(dest);
  const events = [];
  const q = new CopyQueue(u => events.push(u));
  q.enqueue({ id: 'j2', sources: [src], destDir: dest, move: true, conflict: 'overwrite', verify: false });
  await new Promise(r => { const iv = setInterval(() => {
    const last = events[events.length - 1];
    if (last && last.state.startsWith('done')) { clearInterval(iv); r(); }
  }, 50); });
  assert.equal(fs.existsSync(src), false);
  assert.equal(await fsp.readFile(path.join(dest, 'm.txt'), 'utf8'), 'move-me');
  await fsp.rm(root, { recursive: true, force: true });
});

test('zip create, list, extract round-trip', async () => {
  const root = await tmpdir();
  const f = path.join(root, 'note.txt');
  await fsp.writeFile(f, 'zip-content');
  const zip = new AdmZip(); zip.addLocalFile(f);
  const zipPath = path.join(root, 'a.zip'); zip.writeZip(zipPath);
  const listed = new AdmZip(zipPath).getEntries().map(e => e.entryName);
  assert.deepEqual(listed, ['note.txt']);
  const out = path.join(root, 'out');
  new AdmZip(zipPath).extractAllTo(out, false);
  assert.equal(await fsp.readFile(path.join(out, 'note.txt'), 'utf8'), 'zip-content');
  await fsp.rm(root, { recursive: true, force: true });
});

const logic = require('../src/lib/logic');

test('natural sort, date created, compressed size, folders-first toggle', () => {
  const list = [
    { name: 'file10.txt', isDir: false, size: 1, compressedSize: 50, birthtime: 300 },
    { name: 'file2.txt', isDir: false, size: 1, compressedSize: 5, birthtime: 100 },
    { name: 'AAA', isDir: true, size: 0, birthtime: 200 },
  ];
  assert.deepEqual(logic.sortEntries(list, 'name', 1, true).map(e => e.name), ['AAA', 'file2.txt', 'file10.txt']);
  assert.deepEqual(logic.sortEntries(list, 'name', 1, false).map(e => e.name), ['AAA', 'file2.txt', 'file10.txt']);
  assert.deepEqual(logic.sortEntries(list, 'birthtime', -1, false).map(e => e.name), ['file10.txt', 'AAA', 'file2.txt']);
  assert.deepEqual(logic.sortEntries(list, 'compressedSize', 1, false).map(e => e.name), ['AAA', 'file2.txt', 'file10.txt']);
  assert.equal(logic.sortEntries([{name:'b',isDir:false},{name:'A',isDir:true}], 'name', 1, false)[0].name, 'A');
});

test('grouping buckets: name, type, date, size', () => {
  const now = new Date('2026-12-26T12:00:00').getTime();
  const list = [
    { name: 'apple.txt', isDir: false, size: 0, mtime: now },
    { name: 'Zebra.jpg', isDir: false, size: 5 * 1024 * 1024, mtime: now - 86400000 },
    { name: 'mid', isDir: true, size: 0, mtime: now - 40 * 86400000 },
    { name: '9lives.bin', isDir: false, size: 2 * 1024 * 1024 * 1024, mtime: now - 3 * 86400000 },
  ];
  assert.deepEqual(logic.groupEntries(list, 'name', now).map(g => g.key), ['A-H', 'I-P', 'Q-Z', '0-9 / other']);
  assert.deepEqual(logic.groupEntries(list, 'date', now).map(g => g.key), ['today', 'yesterday', 'thisWeek', 'earlier']);
  assert.deepEqual(logic.groupEntries(list, 'size', now).map(g => g.key), ['folders', 'empty', 'medium', 'huge']);
  assert.deepEqual(logic.groupEntries(list, 'type', now).map(g => g.key), ['bin', 'folders', 'jpg', 'txt']);
  assert.equal(logic.groupEntries(list, 'none', now)[0].items.length, 4);
});

test('theme validation, presets, contrast warnings', () => {
  const bad = logic.normalizeTheme({ colors: { accent: 'red', bg: '#000000', text: 'nope' } });
  assert.equal(bad.colors.accent, logic.THEME_PRESETS.yz.colors.accent);
  assert.equal(bad.colors.bg, '#000000');
  for (const p of Object.values(logic.THEME_PRESETS))
    for (const k of logic.THEME_KEYS) assert.ok(logic.isHexColor(p.colors[k]), k);
  assert.ok(logic.contrastRatio('#ffffff', '#000000') > 20);
  assert.ok(logic.themeWarnings({ ...logic.THEME_PRESETS.yz.colors, text: '#07182b' }).includes('text-bg'));
  assert.deepEqual(logic.themeWarnings(logic.THEME_PRESETS.yz.colors), []);
  assert.equal(logic.onAccentColor('#ffff00'), '#06121f');
});

test('drag dropEffect Explorer rules and descendant guard', () => {
  assert.equal(logic.dropEffectFor({ sources: ['C:\\a\\f.txt'], destDir: 'C:\\b' }), 'move');
  assert.equal(logic.dropEffectFor({ sources: ['C:\\a\\f.txt'], destDir: 'D:\\b' }), 'copy');
  assert.equal(logic.dropEffectFor({ sources: ['C:\\a\\f.txt'], destDir: 'C:\\b', ctrl: true }), 'copy');
  assert.equal(logic.dropEffectFor({ sources: ['C:\\a\\f.txt'], destDir: 'D:\\b', shift: true }), 'move');
  assert.equal(logic.canDropOn(['C:\\a'], 'C:\\a\\sub'), false);
  assert.equal(logic.canDropOn(['C:\\a'], 'C:\\a'), false);
  assert.equal(logic.canDropOn(['C:\\a\\f.txt'], 'C:\\b'), true);
});

test('undo stack LIFO, limit, async undo', async () => {
  const calls = [];
  const stack = new logic.UndoStack(2);
  stack.push({ label: 'one', undo: async () => calls.push('one') });
  stack.push({ label: 'two', undo: async () => calls.push('two') });
  stack.push({ label: 'three', undo: async () => calls.push('three') });
  assert.equal(stack.size, 2);
  assert.equal((await stack.undo()).label, 'three');
  assert.equal((await stack.undo()).label, 'two');
  assert.equal(await stack.undo(), null);
  assert.deepEqual(calls, ['three', 'two']);
});

test('view layout math and displayName', () => {
  assert.equal(logic.viewLayout('xlIcons', 1000).cols, 5);
  assert.equal(logic.viewLayout('details', 1000).cols, 1);
  assert.equal(logic.viewLayout('details', 1000, true).rowH, 24);
  assert.equal(logic.viewLayout('tiles', 1000).cols, 3);
  assert.deepEqual(logic.visibleRange(300, 600, 30, 10000, 0), { start: 10, end: 30 });
  assert.equal(logic.displayName('photo.jpg', false, false), 'photo');
  assert.equal(logic.displayName('my.folder', true, false), 'my.folder');
  assert.equal(logic.displayName('photo.jpg', false, true), 'photo.jpg');
});

test('copy queue emits topMap for undo (keepBoth actual dest)', async () => {
  const root = await tmpdir();
  const src = path.join(root, 'a.txt'); const dest = path.join(root, 'out');
  await fsp.mkdir(dest);
  await fsp.writeFile(src, 'new'); await fsp.writeFile(path.join(dest, 'a.txt'), 'old');
  const events = [];
  const q = new CopyQueue(u => events.push(u));
  q.enqueue({ id: 'j3', sources: [src], destDir: dest, move: false, conflict: 'keepBoth', verify: false });
  await new Promise(r => { const iv = setInterval(() => {
    const last = events[events.length - 1];
    if (last && last.state.startsWith('done')) { clearInterval(iv); r(); }
  }, 50); });
  const last = events[events.length - 1];
  assert.equal(last.topMap.length, 1);
  assert.equal(last.topMap[0].completed, true);
  assert.equal(last.topMap[0].existedBefore, true);
  assert.equal(path.basename(last.topMap[0].dest), 'a (2).txt');
  await fsp.rm(root, { recursive: true, force: true });
});

test('v0.3 duration formatting and pause-excluded elapsed', () => {
  assert.equal(logic.formatDuration(0), '0:00');
  assert.equal(logic.formatDuration(11), '0:11');
  assert.equal(logic.formatDuration(65), '1:05');
  assert.equal(logic.formatDuration(3725), '1:02:05');
  assert.equal(logic.formatDuration(null), '—');
  const job = { startedAt: 100000, finishedAt: 160000, pausedMs: 20000, pauseStartedAt: null };
  assert.equal(logic.activeElapsedSec(job), 40);
  const paused = { startedAt: 0, finishedAt: null, pausedMs: 5000, pauseStartedAt: 30000 };
  assert.equal(logic.activeElapsedSec(paused, 50000), 25); // 50s wall - 5s old pause - 20s current pause
  assert.equal(logic.avgSpeed(1000, 4), 250);
  assert.equal(logic.avgSpeed(1000, 0), 0);
});

test('v0.3 copy queue reports duration and avg speed', async () => {
  const root = await tmpdir();
  const src = path.join(root, 'big.bin'); const dest = path.join(root, 'out');
  await fsp.mkdir(dest);
  await fsp.writeFile(src, Buffer.alloc(2000000, 3));
  const events = [];
  const q = new CopyQueue(u => events.push(u));
  q.enqueue({ id: 'jtime', sources: [src], destDir: dest, move: false, conflict: 'overwrite', verify: false });
  await new Promise(r => { const iv = setInterval(() => {
    const last = events[events.length - 1];
    if (last && last.state.startsWith('done')) { clearInterval(iv); r(); }
  }, 30); });
  const last = events[events.length - 1];
  assert.ok(last.startedAt && last.finishedAt >= last.startedAt);
  assert.ok(last.durationSec >= 0);
  assert.ok(last.avgSpeed > 0);
  assert.equal(last.doneBytes, 2000000);
  await fsp.rm(root, { recursive: true, force: true });
});

test('v0.3 column widths clamp, normalize, autofit, total', () => {
  assert.equal(logic.clampColumnWidth(10), 56);
  assert.equal(logic.clampColumnWidth(5000), 900);
  assert.equal(logic.clampColumnWidth(200.6), 201);
  const w = logic.normalizeColumnWidths({ name: 500, size: 5, bogus: 999 });
  assert.equal(w.name, 500);
  assert.equal(w.size, 56);
  assert.equal(w.mtime, logic.DEFAULT_COLUMN_WIDTHS.mtime);
  assert.equal(w.bogus, undefined);
  assert.ok(logic.autofitWidth(['a very long file name indeed.txt'], 'Name') >
            logic.autofitWidth(['x'], 'Name'));
  assert.equal(logic.totalColumnsWidth(null, ['size', 'mtime']),
    logic.DEFAULT_COLUMN_WIDTHS.name + 100 + 170 + 60);
});

test('v0.3 drive capacity math and levels', () => {
  const d = logic.driveCapacity(439e9, 68.6e9);
  assert.equal(d.usedPct, 84);
  assert.equal(d.level, 'warn');
  assert.equal(logic.driveCapacity(100, 5).level, 'critical');
  assert.equal(logic.driveCapacity(100, 80).level, 'ok');
  assert.deepEqual(logic.driveCapacity(0, 0), { total: 0, free: 0, used: 0, usedPct: 0, level: 'ok' });
});

test('v0.3 context menu model per selection type', () => {
  const folder = logic.contextMenuModel({ tabType: 'local', selCount: 1, singleIsDir: true,
    hasClipboard: true, apps: ['vlc', 'winrar', 'gitbash', 'defender', 'vscode'] });
  const ids = folder.map(x => typeof x === 'object' ? x.id : x);
  for (const id of ['open', 'openNewTab', 'openNewWindow', 'pinQuick', 'openWith', 'winrar',
    'gitbash:here', 'defender:scan', 'shareNative', 'copyAsPath', 'sendTo', 'createShortcut',
    'cut', 'copy', 'paste', 'rename', 'delete', 'terminalHere', 'showWindowsMenu', 'properties'])
    assert.ok(ids.includes(id), id);
  const multi = logic.contextMenuModel({ tabType: 'local', selCount: 3, apps: [] });
  assert.ok(multi.includes('bulkRename'));
  assert.ok(!multi.includes('open'));
  assert.ok(!multi.some(x => typeof x === 'object' && x.id === 'openWith')); // no apps detected
  const bg = logic.contextMenuModel({ tabType: 'local', selCount: 0, hasClipboard: false, apps: [] });
  assert.ok(bg.includes('newFolder') && !bg.includes('delete'));
  const drive = logic.contextMenuModel({ isDrive: true, selCount: 1, isNetworkDrive: true });
  assert.ok(drive.includes('disconnectDrive') && drive.includes('mapDrive') && drive.includes('manageDrives'));
  const localDrive = logic.contextMenuModel({ isDrive: true, selCount: 1, isNetworkDrive: false });
  assert.ok(!localDrive.includes('disconnectDrive'));
  const ftp = logic.contextMenuModel({ tabType: 'ftp', selCount: 1 });
  assert.ok(ftp.includes('download') && !ftp.includes('terminalHere'));
});

test('v0.3 app command building keeps spaced paths as single args', () => {
  const p = 'C:\\My Files\\a b.mkv';
  assert.deepEqual(logic.appCommand('vlc', 'play', 'C:\\VLC\\vlc.exe', [p]),
    { file: 'C:\\VLC\\vlc.exe', args: [p], wait: false });
  assert.deepEqual(logic.appCommand('vlc', 'playlist', 'vlc.exe', [p]).args,
    ['--playlist-enqueue', p]);
  assert.deepEqual(logic.appCommand('winrar', 'add', 'WinRAR.exe', [p], 'C:\\out\\x.rar').args,
    ['a', '-r', 'C:\\out\\x.rar', p]);
  assert.deepEqual(logic.appCommand('sevenzip', 'extract', '7z.exe', ['C:\\a b.zip'], 'C:\\dest dir').args,
    ['x', 'C:\\a b.zip', '-oC:\\dest dir', '-y']);
  assert.deepEqual(logic.appCommand('gitbash', 'here', 'git-bash.exe', ['C:\\My Repo']).args,
    ['--cd=C:\\My Repo']);
  assert.deepEqual(logic.appCommand('defender', 'scan', 'MpCmdRun.exe', [p]).args,
    ['-Scan', '-ScanType', '3', '-File', p, '-DisableRemediation']);
  assert.equal(logic.appCommand('vlc', 'bogus', 'vlc.exe', [p]), null);
  assert.equal(logic.appCommand('vlc', 'play', '', [p]), null);
});

test('v0.3 send-to targets and copy-as-path quoting', () => {
  const targets = logic.sendToTargets([
    { id: 'desktop', path: 'C:\\Users\\x\\Desktop' },
    { id: 'documents', path: 'C:\\Users\\x\\Documents' },
  ]);
  assert.deepEqual(targets.map(t => t.id), ['desktopShortcut', 'documents', 'zip', 'mail']);
  assert.equal(logic.copyAsPathText(['C:\\a b.txt', 'D:\\c.txt'], true), '"C:\\a b.txt"\n"D:\\c.txt"');
  assert.equal(logic.copyAsPathText(['C:\\a.txt'], false), 'C:\\a.txt');
});

test('v0.3.1 settings migration from legacy YZ Files userData', async () => {
  const { migrateSettings, legacySettingsCandidates } = require('../src/lib/migrate');
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'yzfm-migrate-'));
  const legacy = path.join(root, 'YZ-Files');
  const current = path.join(root, 'YZ Files Manager');
  await fsp.mkdir(legacy, { recursive: true });
  const saved = JSON.stringify({ lang: 'ar', theme: { preset: 'royal' }, quickAccess: ['C:\\\\Work'] });
  await fsp.writeFile(path.join(legacy, 'settings.json'), saved);
  assert.ok(legacySettingsCandidates(current).includes(path.join(legacy, 'settings.json')));
  const first = migrateSettings(current);
  assert.equal(first.migrated, true);
  assert.equal(await fsp.readFile(path.join(current, 'settings.json'), 'utf8'), saved);
  // Never overwrites existing new settings.
  await fsp.writeFile(path.join(current, 'settings.json'), '{"lang":"en"}');
  assert.deepEqual(migrateSettings(current), { migrated: false, reason: 'exists' });
  assert.equal(await fsp.readFile(path.join(current, 'settings.json'), 'utf8'), '{"lang":"en"}');
  // Invalid legacy JSON is skipped, not copied.
  const root2 = await fsp.mkdtemp(path.join(os.tmpdir(), 'yzfm-migrate2-'));
  await fsp.mkdir(path.join(root2, 'YZ-Files'), { recursive: true });
  await fsp.writeFile(path.join(root2, 'YZ-Files', 'settings.json'), 'not json');
  assert.equal(migrateSettings(path.join(root2, 'YZ Files Manager')).migrated, false);
});

test('v0.3.1 logo icon assets and Royal Blue preset exist', () => {
  const root = path.join(__dirname, '..');
  const ico = fs.readFileSync(path.join(root, 'assets', 'icon.ico'));
  assert.equal(ico.readUInt16LE(0), 0); // reserved
  assert.equal(ico.readUInt16LE(2), 1); // type: icon
  assert.equal(ico.readUInt16LE(4), 7); // 16/24/32/48/64/128/256
  for (const s of [16, 24, 32, 48, 64, 128, 256]) {
    assert.ok(fs.existsSync(path.join(root, 'assets', `icon-${s}.png`)), `icon-${s}.png`);
  }
  assert.ok(fs.existsSync(path.join(root, 'assets', 'yz-files-manager-logo.png')));
  assert.ok(fs.existsSync(path.join(root, 'src', 'renderer', 'assets', 'yz-files-manager-logo.png')));
  const logic = require('../src/lib/logic');
  assert.equal(logic.THEME_PRESETS.royalblue.name, 'YZ Royal Blue');
  assert.deepEqual(logic.themeWarnings(logic.THEME_PRESETS.royalblue.colors), []);
  const pkg = require('../package.json');
  assert.equal(pkg.version, '0.4.6');
  assert.equal(pkg.productName, 'YZ Files Manager');
});

test('v0.4 drive labels, cache, merge and diff (USB in/out)', () => {
  const logic = require('../src/lib/logic');
  assert.equal(logic.driveLabel({ root: 'C:\\', label: '', driveType: 'Fixed' }), 'Local Disk (C:)');
  assert.equal(logic.driveLabel({ root: 'E:\\', label: 'DATA', driveType: 'Fixed' }), 'DATA (E:)');
  assert.equal(logic.driveLabel({ root: 'F:\\', label: '', driveType: 'Removable' }), 'USB Drive (F:)');
  const fast = [{ root: 'C:\\', total: 100, free: 40 }, { root: 'F:\\', total: 50, free: 50 }];
  const details = [{ root: 'C:\\', label: 'System', driveType: 'Fixed', total: 100, free: 39 }];
  const merged = logic.mergeDriveDetails(fast, details);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].label, 'System');
  assert.equal(merged[1].root, 'F:\\');
  const diff = logic.diffDrives(fast, [{ root: 'C:\\', total: 100 }]);
  assert.deepEqual(diff.removed, ['F:']);
  assert.deepEqual(logic.diffDrives(fast, [...fast, { root: 'G:\\', total: 1 }]).added, ['G:']);
  assert.equal(logic.normalizeDriveCache([{ root: 'C:\\', total: '5' }, { bad: 1 }]).length, 1);
});

test('v0.4 command bar enablement, splitter clamp, refresh targets', () => {
  const logic = require('../src/lib/logic');
  assert.deepEqual(logic.commandBarState({ selCount: 0, hasClipboard: false, tabType: 'local' }),
    { new: true, cut: false, copy: false, paste: false, rename: false, share: false,
      delete: false, sort: true, view: true, overflow: true,
      queue: true, duplicates: true, diskUsage: true, bulkRename: false });
  const st = logic.commandBarState({ selCount: 1, hasClipboard: true, tabType: 'thispc' });
  assert.ok(st.copy && st.paste && !st.delete && !st.new);
  assert.equal(logic.clampSplitter('sidebarW', 10), 150);
  assert.equal(logic.clampSplitter('sidebarW', 9999), 460);
  assert.equal(logic.clampSplitter('dualRatio', 2), 0.8);
  assert.equal(logic.normalizeLayout(null).sidebarW, 230);
  assert.deepEqual(logic.panesToRefresh(['C:\\a', 'D:\\b', null],
    { destDir: 'D:\\b', move: true, sources: ['C:\\a\\file.txt'] }), [0, 1]);
  assert.deepEqual(logic.panesToRefresh(['C:\\a'], { destDir: 'E:\\x', move: false, sources: ['C:\\a\\f'] }), []);
});

test('v0.4 custom theme CRUD', () => {
  const logic = require('../src/lib/logic');
  let list = logic.upsertCustomTheme([], { id: 'mine', name: 'Mine', colors: { accent: '#ff0000' } });
  assert.equal(list.length, 1);
  assert.equal(list[0].colors.accent, '#ff0000');
  list = logic.upsertCustomTheme(list, { id: 'mine', name: 'Mine 2', colors: { accent: '#00ff00' } });
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'Mine 2');
  const dup = logic.duplicateThemeAsCustom('royalblue', list);
  assert.ok(dup && dup.id !== 'mine' && dup.colors.accent === logic.THEME_PRESETS.royalblue.colors.accent);
  assert.equal(logic.deleteCustomTheme(list, 'mine').length, 0);
  assert.equal(logic.normalizeCustomThemes([{ name: '  ' }, null, { id: 'x', name: 'X' }]).length, 1);
});

test('v0.4.1 default manager .reg generation (no registry writes)', () => {
  const logic = require('../src/lib/logic');
  const exe = 'C:\\Apps\\YZ Files Manager\\YZ-Files-Manager.exe';
  const reg = logic.buildDefaultManagerRegFile(exe);
  assert.ok(reg.startsWith('Windows Registry Editor Version 5.00'));
  assert.ok(reg.includes('[HKEY_CURRENT_USER\\Software\\Classes\\Directory\\shell\\open\\command]'));
  assert.ok(reg.includes('@="\\"C:\\\\Apps\\\\YZ Files Manager\\\\YZ-Files-Manager.exe\\" \\"%1\\""'));
  assert.ok(reg.includes('\\"%V\\"')); // Background key
  assert.equal(logic.buildDefaultManagerRegFile('relative.exe'), null);
  assert.equal(logic.buildDefaultManagerRegFile('C:\\bad"quote.exe'), null);
  const restore = logic.buildRestoreRegFile({
    [logic.DEFAULT_MANAGER_KEYS[0]]: '"C:\\Windows\\explorer.exe" "%1"' });
  assert.ok(restore.includes('@="\\"C:\\\\Windows\\\\explorer.exe\\" \\"%1\\""'));
  assert.ok(restore.includes('@=-')); // no previous override -> delete default
  assert.equal(logic.escapeRegString('a\\b"c'), 'a\\\\b\\"c');
  assert.equal(logic.parseRegDefaultValue('    (Default)    REG_SZ    "C:\\x.exe" "%1"'), '"C:\\x.exe" "%1"');
  assert.ok(logic.isDefaultManagerValue('"' + exe + '" "%1"', exe));
  assert.ok(!logic.isDefaultManagerValue('"C:\\Windows\\explorer.exe"', exe));
});

test('v0.4.1 hardening: no registry writes / rundll32 / execution-policy bypass in src', () => {
  const fs = require('fs'), path = require('path');
  const files = ['src/main.js', 'src/preload.js', 'src/lib/winapps.js',
    'src/lib/logic.js', 'src/lib/core.js', 'src/lib/queue.js', 'src/renderer/app.js'];
  for (const f of files) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/rundll32/i.test(src), f + ' must not use rundll32');
    assert.ok(!/ExecutionPolicy/i.test(src), f + ' must not bypass execution policy');
    assert.ok(!/reg\.exe', \['(add|delete)'/.test(src),
      f + ' must not construct reg.exe write commands');
    assert.ok(!/where\.exe/.test(src), f + ' must not spawn where.exe');
  }
  const winapps = fs.readFileSync(path.join(__dirname, '..', 'src/lib/winapps.js'), 'utf8');
  // reg.exe is read-only query only
  for (const m of winapps.matchAll(/execFileP\('reg\.exe', \['(\w+)'/g))
    assert.equal(m[1], 'query');
  assert.ok(winapps.includes('windowsHide: !visible'));
});

test('v0.4.1 overflow menu model matches Explorer photo 11', () => {
  const logic = require('../src/lib/logic');
  assert.deepEqual(logic.overflowMenuModel(), ['undo', 'connectMediaServer',
    'addNetworkLocation', 'mapDrive', 'disconnectDrive', 'selectAll',
    'selectNone', 'invertSelection', 'pinQuick', 'properties', 'systemAbout',
    'folderOptions', 'options']);
});

test('v0.4 custom icon resolution priority and format/eject guards', () => {
  const logic = require('../src/lib/logic');
  const m = { path: { 'C:\\a.txt': 'p.png' }, ext: { txt: 'e.png' },
    drive: { 'E:': 'd.png' }, type: { file: 't.png', folder: 'f.png', drive: 'dr.png' } };
  assert.equal(logic.resolveIcon(m, { path: 'C:\\a.txt', name: 'a.txt', ext: 'txt', group: 'text' }).value, 'p.png');
  assert.equal(logic.resolveIcon(m, { path: 'C:\\b.txt', name: 'b.txt', ext: 'txt', group: 'text' }).value, 'e.png');
  assert.equal(logic.resolveIcon(m, { path: 'E:\\', name: 'E:', isDir: true, drive: { root: 'E:\\' } }).value, 'd.png');
  assert.equal(logic.resolveIcon(m, { path: 'C:\\dir', name: 'dir', isDir: true }).value, 'f.png');
  assert.equal(logic.formatGuard({ root: 'C:\\' }, 'C:').allowed, false);
  assert.equal(logic.formatGuard({ root: 'E:\\' }, 'C:').allowed, true);
  assert.equal(logic.formatGuard({ root: 'Z:\\', isNetwork: true }, 'C:').reason, 'network-drive');
  assert.ok(logic.ejectEligible({ root: 'F:\\', driveType: 'Removable' }));
  assert.ok(!logic.ejectEligible({ root: 'C:\\', driveType: 'Fixed' }));
  const driveMenu = logic.contextMenuModel({ isDrive: true, selCount: 1, isRemovable: true });
  for (const id of ['copy', 'paste', 'changeIcon', 'ejectDrive', 'formatDrive', 'properties', 'manageDrives'])
    assert.ok(driveMenu.includes(id), id);
  assert.ok(driveMenu.some(n => typeof n === 'object' && n.id === 'terminalHere'));
  const fileMenu = logic.contextMenuModel({ tabType: 'local', selCount: 1, apps: [] });
  assert.ok(fileMenu.includes('changeIcon'));
});

test('v0.4.2 zero background spawns: explicit-action reasons only', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const app = read('src/renderer/app.js');
  const winapps = read('src/lib/winapps.js');
  const main = read('src/main.js');
  // No idle deferral anywhere in renderer.
  assert.ok(!/requestIdleCallback/.test(app), 'no idle callbacks');
  // Every refreshDriveDetails call names an explicit user action.
  const calls = [...app.matchAll(/refreshDriveDetails\('([a-z-]+)'\)/g)].map(m => m[1]);
  assert.ok(calls.length >= 4);
  for (const r of calls)
    assert.ok(['explicit-refresh', 'details-pane', 'drive-menu', 'format-eject'].includes(r), r);
  assert.ok(!/refreshDriveDetails\(\)/.test(app.replace(/async function refreshDriveDetails\(reason\)/, '')),
    'no reason-less drive-details refresh');
  // WSL only from Linux click; app detection only from context-menu helper.
  assert.ok(app.includes("wslDistros('linux-click')"));
  assert.equal([...app.matchAll(/appsDetect\(\)/g)].length, 1);
  assert.ok(app.indexOf('appsDetect()') > app.indexOf('function ensureDetectedApps'));
  // No timer/watcher body in main or renderer references a spawn IPC.
  for (const src of [app, main]) {
    for (const m of src.matchAll(/setInterval\(([\s\S]{0,600}?)\}, \d+\)/g))
      assert.ok(!/driveDetails|wslDistros|appsDetect|shellVerb|execFile|spawn/.test(m[1]),
        'timer must not spawn: ' + m[1].slice(0, 80));
  }
  // Drive watcher in main is pure fs (fastDrives = statfs).
  const watcher = main.slice(main.indexOf('function startDriveWatcher'), main.indexOf('/* Folder watcher'));
  assert.ok(!/driveDetails|powershell|execFile|spawn/.test(watcher));
  // Session caches have no timer expiry (no 5-min / 30-s refresh).
  assert.ok(!/5 \* 60 \* 1000|30000\) return dmStatusCache/.test(winapps));
  // Spawn guard: child_process only in winapps, raw execFile/spawn only in wrappers.
  for (const f of ['src/main.js', 'src/preload.js', 'src/renderer/app.js', 'src/lib/logic.js', 'src/lib/core.js', 'src/lib/queue.js'])
    assert.ok(!/child_process/.test(read(f)), f);
  const rawExec = [...winapps.matchAll(/^\s+execFile\(/gm)].length;
  const rawSpawn = [...winapps.matchAll(/const child = spawn\(/g)].length;
  assert.equal(rawExec, 1); assert.equal(rawSpawn, 1);
  assert.ok(winapps.includes('guardReason(reason)'));
  assert.ok(winapps.includes("'[yz-spawn]'"));
  // Every guarded call site passes a literal allowlisted reason (or the
  // validated pass-through `reason` in powershell/regQueryDefault).
  for (const m of winapps.matchAll(/(?:execFileP|spawnDetached|powershell)\('([a-z-]+)'/g))
    assert.ok(winapps.includes("'" + m[1] + "'"), m[1]);
  // reg.exe remains read-only query.
  for (const m of winapps.matchAll(/'reg\.exe', \['(\w+)'/g)) assert.equal(m[1], 'query');
  // Settings writes are atomic rename in main.
  assert.ok(main.includes("settingsPath() + '.tmp'") && main.includes('renameSync(tmp, settingsPath())'));
});


test('v0.4.3 points 18-26: thispc menu, shortcuts, copy name, AV links', () => {
  const logic = require('../src/lib/logic');
  const menu = logic.thisPcMenuModel();
  for (const id of ['open','openNewTab','openNewWindow','refresh','manageDrives','mapDrive',
    'disconnectDrive','addNetworkLocation','changeIcon','systemAbout','folderOptions','properties'])
    assert.ok(menu.includes(id), id);
  assert.ok(menu.some(n => typeof n === 'object' && n.id === 'terminalHere' &&
    n.submenu.includes('terminal:powershellAdmin') && n.submenu.includes('terminal:cmdAdmin')));
  const fileMenu = logic.contextMenuModel({ tabType: 'local', selCount: 1, apps: [] });
  assert.ok(fileMenu.includes('copyName') && fileMenu.includes('copyNameNoExt'));
  assert.equal(logic.nameWithoutExtension('report.final.pdf', false), 'report.final');
  assert.equal(logic.nameWithoutExtension('my.folder', true), 'my.folder');
  // shortcuts
  assert.equal(logic.normalizeShortcut('ctrl+shift+n'), 'Ctrl+Shift+N');
  assert.equal(logic.normalizeShortcut('Control+Alt+Delete'), 'Ctrl+Alt+Delete');
  assert.equal(logic.normalizeShortcut(''), '');
  assert.equal(logic.normalizeShortcut('Ctrl'), '');
  assert.equal(logic.shortcutFromEvent({ key: 'c', ctrlKey: true }), 'Ctrl+C');
  assert.equal(logic.shortcutFromEvent({ key: 'F5' }), 'F5');
  const custom = logic.normalizeShortcuts({ copy: 'Ctrl+Shift+C', rename: '' });
  assert.equal(custom.copy, 'Ctrl+Shift+C'); assert.equal(custom.rename, '');
  assert.equal(custom.paste, 'Ctrl+V'); // defaults preserved
  assert.equal(logic.actionForShortcut(custom, 'ctrl+shift+c'), 'copy');
  assert.deepEqual(logic.shortcutConflicts({ copy: 'Ctrl+C', cut: 'Ctrl+C' }),
    [{ combo: 'Ctrl+C', actions: ['copy', 'cut'] }]);
  assert.deepEqual(logic.shortcutConflicts(null), []);
  // AV links official domains only
  assert.ok(logic.AV_REPORT_LINKS.length >= 9);
  for (const l of logic.AV_REPORT_LINKS) assert.ok(/^https:\/\//.test(l.url), l.url);
  const report = logic.falsePositiveReportText('0.4.3', { 'SHA-256': 'abc' });
  assert.ok(report.includes('v0.4.3') && report.includes('No telemetry') && report.includes('abc'));
});

test('v0.4.3 eject: merge never resurrects absent drive; removeDrive', () => {
  const logic = require('../src/lib/logic');
  const fast = [{ root: 'C:\\', total: 100, free: 10 }, { root: 'E:\\', total: 100, free: 10 }];
  const stale = [{ root: 'C:\\', label: 'Win', total: 100, free: 10 },
    { root: 'F:\\', label: 'ESD-USB', total: 30, free: 20, driveType: 'Removable' }];
  const merged = logic.mergeDriveDetails(fast, stale);
  assert.deepEqual(merged.map(d => d.root), ['C:\\', 'E:\\']); // F: ejected, gone
  assert.equal(merged[0].label, 'Win'); // details still enrich present drives
  assert.deepEqual(logic.removeDrive(stale, 'F:\\').map(d => d.root), ['C:\\']);
  assert.deepEqual(logic.diffDrives(stale, fast).removed, ['F:']);
  const app = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/app.js'), 'utf8');
  const eject = app.slice(app.indexOf('async function ejectDriveAction'), app.indexOf('/* v0.4.3 point 18'));
  assert.ok(eject.includes('removeDrive(driveDetails'), 'eject removes locally');
  assert.ok(!eject.includes('refreshDriveDetails'), 'eject must not re-merge stale details');
  const winapps = fs.readFileSync(path.join(__dirname, '..', 'src/lib/winapps.js'), 'utf8');
  assert.ok(winapps.includes('forgetDrive') && winapps.includes('st.blocks'));
});

test('v0.4.3 search: parallel, cap, cancel, exact, hidden, benchmark', async () => {
  const os = require('os');
  const { searchTree } = require('../src/lib/search');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yz-search-'));
  try {
    // 100 dirs x 200 files = 20,000 files; needle in 100 of them
    for (let d = 0; d < 100; d++) {
      const dir = path.join(root, 'dir' + d); fs.mkdirSync(dir);
      for (let f = 0; f < 200; f++)
        fs.writeFileSync(path.join(dir, (f === 0 ? 'needle-' : 'file-') + f + '.txt'), 'x');
    }
    fs.mkdirSync(path.join(root, '.hidden'));
    fs.writeFileSync(path.join(root, '.hidden', 'needle-secret.txt'), 'x');
    const batches = [];
    const r = await searchTree(root, 'needle', {}, b => batches.push(b.length));
    console.log('search benchmark: 20k files, found', r.found, 'in', r.ms, 'ms, scanned', r.scannedEntries);
    assert.equal(r.found, 100); // hidden skipped by default
    assert.ok(batches.length > 1, 'incremental batches');
    assert.ok(r.ms < 10000, 'benchmark sanity: ' + r.ms + 'ms');
    const exact = await searchTree(root, 'needle-0.txt', { exact: true });
    assert.equal(exact.found, 100);
    const capped = await searchTree(root, 'file-', { cap: 50 });
    assert.equal(capped.found, 50); assert.ok(capped.capped);
    const token = { cancelled: true };
    const cancelled = await searchTree(root, 'needle', { token });
    assert.ok(cancelled.cancelled && cancelled.found === 0);
    const hidden = await searchTree(root, 'needle-secret', { showHidden: true });
    assert.equal(hidden.found, 1);
    const shallow = await searchTree(root, 'needle', { subfolders: false });
    assert.equal(shallow.found, 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('v0.4.3 no hardcoded distros/personal data; terminal reasons guarded', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  for (const f of ['src/renderer/app.js', 'src/main.js', 'src/lib/winapps.js', 'src/lib/logic.js']) {
    const src = read(f);
    for (const name of ['docker-desktop', 'archlinux', 'kali-linux'])
      assert.ok(!src.toLowerCase().includes(name), f + ' ' + name);
    assert.ok(!/192\.168\.1\.(105|121)/.test(src), f);
  }
  const winapps = read('src/lib/winapps.js');
  assert.ok(winapps.includes("'terminal-click'") && winapps.includes("'terminal-admin-click'"));
  assert.ok(winapps.includes('-Verb RunAs'));
  const main = read('src/main.js');
  assert.ok(main.includes('AV_REPORT_LINKS.some'));
});


test('v0.4.4 visible Power Tools buttons, badge, shortcuts', () => {
  const logic = require('../src/lib/logic');
  assert.deepEqual(logic.powerToolsModel(), ['queue', 'duplicates', 'diskUsage', 'bulkRename']);
  // enablement: bulk rename needs 2+ local; tools need local or selected drive
  assert.equal(logic.commandBarState({ selCount: 1, tabType: 'local' }).bulkRename, false);
  assert.equal(logic.commandBarState({ selCount: 2, tabType: 'local' }).bulkRename, true);
  assert.equal(logic.commandBarState({ selCount: 2, tabType: 'ftp' }).bulkRename, false);
  assert.equal(logic.commandBarState({ selCount: 0, tabType: 'thispc' }).duplicates, false);
  assert.equal(logic.commandBarState({ selCount: 1, tabType: 'thispc' }).diskUsage, true);
  assert.equal(logic.commandBarState({ selCount: 0, tabType: 'zip' }).queue, true);
  // badge: active count + byte-weighted percent; finished jobs ignored
  assert.deepEqual(logic.queueBadge([]), { active: 0, running: false, paused: false, percent: 0 });
  const badge = logic.queueBadge(new Map([
    ['a', { state: 'running', totalBytes: 100, doneBytes: 50, percent: 50 }],
    ['b', { state: 'queued', totalBytes: 100, doneBytes: 0, percent: 0 }],
    ['c', { state: 'done', totalBytes: 999, doneBytes: 999, percent: 100 }],
  ]));
  assert.equal(badge.active, 2); assert.equal(badge.percent, 25); assert.ok(badge.running);
  assert.ok(logic.queueBadge([{ state: 'running', paused: true, percent: 10 }]).paused);
  // customizable shortcut actions with defaults, no conflicts, saved maps upgrade
  for (const a of ['copyQueue', 'findDuplicates', 'diskUsage', 'bulkRename'])
    assert.ok(logic.SHORTCUT_ACTIONS.includes(a), a);
  assert.deepEqual(logic.shortcutConflicts(null), []);
  const upgraded = logic.normalizeShortcuts({ copy: 'Ctrl+Shift+C' });
  assert.equal(upgraded.copyQueue, 'Ctrl+Shift+Q');
  assert.equal(logic.actionForShortcut(upgraded, 'ctrl+shift+f'), 'findDuplicates');
  assert.equal(logic.actionForShortcut(upgraded, 'Ctrl+Shift+U'), 'diskUsage');
  assert.equal(logic.actionForShortcut(upgraded, 'Ctrl+Shift+R'), 'bulkRename');
  // renderer wiring: visible group, badge, overflow fallback, same tools
  const app = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/app.js'), 'utf8');
  for (const needle of ['cmd-power', 'POWER_ICONS', 'toggleQueueDrawer', 'updateQueueBadge',
    "on('duplicates', () => toolDuplicates(i))", "on('diskUsage', () => toolDiskUsage(i))",
    "on('bulkRename', () => bulkRenameModal(i))", 'powerToolTarget'])
    assert.ok(app.includes(needle), needle);
  const css = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/styles.css'), 'utf8');
  assert.ok(css.includes('@media (max-width:860px){.cmd-power{display:none}}'));
  assert.ok(css.includes('.cmd-badge') && css.includes('.cmd-progress'));
  // i18n parity for new keys
  const i18n = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/i18n.js'), 'utf8');
  for (const k of ['powerTools', 'duplicatesShort', 'diskUsageShort', 'bulkRenameShort', 'queueEmpty'])
    assert.equal(i18n.split(k + ':').length - 1, 2, k);
});

test('v0.4.5 beta fixes: tools, terminal, search scope, PSD, shortcuts, verbs', () => {
  const logic = require('../src/lib/logic');
  // 18/25 (v0.4.6 low-spawn): shell route, no mmc spawn, no PowerShell
  const manage = logic.systemToolCommand('manage', 'C:\\Windows');
  assert.equal(manage.via, 'shell-openPath');
  assert.equal(manage.target, 'C:\\Windows\\System32\\compmgmt.msc');
  assert.ok(manage.visible);
  const bin = logic.systemToolCommand('recycleBin', 'C:\\Windows');
  assert.equal(bin.via, 'shell-openPath');
  assert.equal(bin.target, 'shell:RecycleBinFolder'); assert.ok(bin.visible);
  assert.equal(logic.systemToolCommand('nope', 'C:\\Windows'), null);
  // 20 (v0.4.6): non-admin terminals direct-spawn, admin via runas only
  for (const kind of ['terminal', 'powershell', 'cmd', 'powershellAdmin', 'cmdAdmin']) {
    const plan = logic.terminalLaunch(kind, { systemRoot: 'C:\\Windows', wtPath: 'C:\\wt.exe', cwd: 'D:\\My Folder' });
    assert.equal(plan.via, /Admin$/.test(kind) ? 'powershell-runas' : 'direct-spawn', kind);
    assert.equal(plan.admin, /Admin$/.test(kind), kind);
  }
  assert.deepEqual(logic.terminalLaunch('terminal', { wtPath: 'C:\\wt.exe', cwd: 'D:\\My Folder' }).args,
    ['-d', 'D:\\My Folder']);
  assert.deepEqual(logic.quoteStartProcessArgs(['-d', 'D:\\My Folder', '/K']),
    ['-d', '"D:\\My Folder"', '/K']);
  assert.equal(logic.terminalLaunch('terminal', { wtPath: null, psExists: true }).name, 'PowerShell');
  // 21: This PC search roots, selected drive first, deduped
  assert.deepEqual(logic.searchRootsForTab('thispc', '', ['C:\\', 'D:\\', 'C:\\'], 'D:\\'),
    ['D:\\', 'C:\\']);
  assert.deepEqual(logic.searchRootsForTab('local', 'C:\\Users', ['D:\\']), ['C:\\Users']);
  assert.deepEqual(logic.searchRootsForTab('ftp', '/', ['C:\\']), []);
  // 22: PSD header parse + invalid rejected
  const hdr = Buffer.alloc(26);
  hdr.write('8BPS', 0, 'ascii'); hdr.writeUInt16BE(1, 4); hdr.writeUInt16BE(4, 12);
  hdr.writeUInt32BE(1080, 14); hdr.writeUInt32BE(1920, 18);
  hdr.writeUInt16BE(8, 22); hdr.writeUInt16BE(3, 24);
  assert.deepEqual(logic.parsePsdHeader(hdr),
    { version: 1, channels: 4, width: 1920, height: 1080, depth: 8, colorMode: 3, colorModeName: 'RGB' });
  assert.equal(logic.parsePsdHeader(Buffer.alloc(26)), null);
  assert.equal(logic.parsePsdHeader(Buffer.from('8BPS')), null);
  // 19: assigning clears the combo from other actions
  const assigned = logic.assignShortcut({ copy: 'Ctrl+K' }, 'rename', 'ctrl+k');
  assert.equal(assigned.map.rename, 'Ctrl+K');
  assert.equal(assigned.map.copy, '');
  assert.deepEqual(assigned.cleared, ['copy']);
  assert.deepEqual(logic.shortcutConflicts(assigned.map), []);
  // 22: shell verb availability (silent InvokeVerb no-op guard)
  assert.equal(logic.shellVerbAvailable(['Open', '&Properties'], ['properties']), 'properties');
  assert.equal(logic.shellVerbAvailable(['Open'], ['properties']), null);
  // wiring: no uncaught spawn pattern, menu above modal, version literal gone
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const winapps = read('src/lib/winapps.js');
  assert.ok(winapps.includes("child.on('error'"), 'spawn error handler');
  assert.ok(winapps.includes('-Verb RunAs'), 'admin runas kept');
  assert.ok(winapps.includes('spawnVisible'), 'visible direct console spawn');
  const app = read('src/renderer/app.js');
  assert.ok(!app.includes("'v' + APP_VERSION + '"), 'APP_VERSION interpolated');
  assert.ok(app.includes('searchRootsForTab') && app.includes('assignShortcut'));
  assert.ok(app.includes('shellToolAction') && app.includes('renderEmptyState'));
  const css = read('src/renderer/styles.css');
  assert.ok(css.includes('.menu{position:fixed;z-index:75'), 'menu above modal backdrop');
});

test('v0.4.5 FTP host parsing and UNC normalization (29/30)', () => {
  const logic = require('../src/lib/logic');
  assert.deepEqual(logic.parseFtpInput('ftp.example.com', 21, '/'),
    { host: 'ftp.example.com', port: 21, path: '/', user: '' });
  assert.deepEqual(logic.parseFtpInput('ftp:example.com', 21, '/'),
    { host: 'example.com', port: 21, path: '/', user: '' });
  assert.deepEqual(logic.parseFtpInput('ftp://ftp.example.com:2121/pub/files', 21, '/'),
    { host: 'ftp.example.com', port: 2121, path: '/pub/files', user: '' });
  assert.deepEqual(logic.parseFtpInput('ftp://alice@ftp.example.com/data', 21, '/'),
    { host: 'ftp.example.com', port: 21, path: '/data', user: 'alice' });
  assert.deepEqual(logic.parseFtpInput('alice@ftp.example.com:2121', 21, '/x'),
    { host: 'ftp.example.com', port: 2121, path: '/x', user: 'alice' });
  assert.equal(logic.parseFtpInput('', 21, '/').error, 'empty');
  assert.equal(logic.parseFtpInput('ftp://', 21, '/').error, 'invalid');
  assert.equal(logic.parseFtpInput('bad host', 21, '/').error, 'invalid');
  // password in URL never returned
  assert.ok(!JSON.stringify(logic.parseFtpInput('ftp://alice:secret@ftp.example.com/', 21, '/')).includes('secret'));
  const unc = logic.normalizeUncPath('//server/share/folder');
  assert.deepEqual([unc.isUnc, unc.host, unc.share, unc.hostOnly, unc.path],
    [true, 'server', 'share', false, '\\\\server\\share\\folder']);
  const hostOnly = logic.normalizeUncPath('\\\\server');
  assert.ok(hostOnly.isUnc && hostOnly.hostOnly);
  assert.equal(logic.normalizeUncPath('C:\\Users').isUnc, false);
  const main = fs.readFileSync(path.join(__dirname, '..', 'src/main.js'), 'utf8');
  assert.ok(main.includes('FTP host not found'), 'friendly FTP error');
  assert.ok(main.includes('Cannot list shares'), 'friendly UNC error');
});

test('v0.4.6 low-spawn: no PowerShell in non-admin launch paths', () => {
  const logic = require('../src/lib/logic');
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const winapps = read('src/lib/winapps.js');
  const main = read('src/main.js');
  // No encoded commands / execution-policy / legacy shell32 launcher strings
  for (const bad of ['EncodedCommand', 'ExecutionPolicy', 'rundll32', 'mmc.exe'])
    assert.ok(!winapps.includes(bad), 'winapps free of ' + bad);
  // Start-Process appears only in the admin-terminal script (+ comments):
  // exactly one executable occurrence, inside adminLaunch.
  const sp = winapps.split('\n').filter(l => l.includes('Start-Process -FilePath'));
  assert.equal(sp.length, 1, sp.join('|'));
  assert.ok(sp[0].includes('-Verb RunAs'), 'sole Start-Process is elevated admin terminal');
  // Remaining PowerShell call sites are the documented explicit-click ones
  const psCalls = [...winapps.matchAll(/powershell\('([a-z-]+)'/g)].map(m => m[1]).sort();
  assert.deepEqual(psCalls,
    ['bitlocker-details-pane', 'drive-details-explicit', 'shell-verb-click', 'terminal-admin-click']);
  // System tools + shortcut go through Electron shell APIs injected by main
  assert.ok(winapps.includes('shellApi.openPath') && winapps.includes('writeShortcutLink'));
  assert.ok(main.includes('winapps.openSystemTool(String(tool), shell)'));
  assert.ok(main.includes('null, shell)'), 'shortcut gets shell API');
  // Non-admin terminal plans never reference powershell.exe as a launcher
  // (the PowerShell *terminal itself* is the requested program, direct-spawned)
  for (const kind of ['terminal', 'cmd']) {
    const plan = logic.terminalLaunch(kind, { systemRoot: 'C:\\Windows', wtPath: 'C:\\wt.exe', cwd: 'C:\\' });
    assert.equal(plan.via, 'direct-spawn');
    assert.ok(!/powershell/i.test(plan.file), kind);
  }
  for (const tool of ['manage', 'diskManagement', 'recycleBin', 'folderOptions', 'mapDrive']) {
    const c = logic.systemToolCommand(tool, 'C:\\Windows');
    assert.equal(c.via, 'shell-openPath', tool);
    assert.ok(!/powershell|mmc\.exe/i.test(c.target), tool);
  }
  // Visible spawn allocates the console (windowsHide:false) with error handler
  assert.ok(winapps.includes('windowsHide: false'));
  assert.ok((winapps.match(/child\.on\('error'/g) || []).length >= 2, 'all spawns error-handled');
  // README security note + audit present, no AV-disable/exception advice
  const readme = read('README.md');
  assert.ok(readme.includes('## Security / antivirus note'));
  assert.ok(readme.includes('signing is in progress'));
  assert.ok(!/disable your antivirus(?! for)/i.test(readme.replace(/never disable your antivirus/gi, '')));
});
