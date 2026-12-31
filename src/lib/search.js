'use strict';
/* v0.4.3 fast recursive search: parallel traversal, name-only fast path
   (readdir withFileTypes — no stat per entry; stats only for matches),
   incremental batches, cancellation, cap. Pure fs, no child processes. */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

async function searchTree(root, query, opts = {}, onBatch = null) {
  const q = String(query || '').toLowerCase();
  const exact = !!opts.exact;
  const subfolders = opts.subfolders !== false;
  const showHidden = !!opts.showHidden;
  const cap = opts.cap || 5000;
  const concurrency = Math.max(1, Math.min(64, opts.concurrency || 24));
  const token = opts.token || { cancelled: false };
  const t0 = Date.now();
  let found = 0, scannedDirs = 0, scannedEntries = 0;
  const queue = [root]; let qHead = 0;
  const matchesName = name => {
    const n = name.toLowerCase();
    return exact ? n === q : n.includes(q);
  };
  async function worker() {
    while (qHead < queue.length && !token.cancelled && found < cap) {
      const dir = queue[qHead++];
      let dirents;
      try { dirents = await fsp.readdir(dir, { withFileTypes: true }); }
      catch { continue; }
      scannedDirs++;
      const batch = [];
      for (const de of dirents) {
        if (token.cancelled || found >= cap) break;
        scannedEntries++;
        const name = de.name;
        const isDir = de.isDirectory();
        if (!showHidden && name.startsWith('.')) continue;
        if (isDir && subfolders) queue.push(path.join(dir, name));
        if (matchesName(name)) {
          // Stat only matches (for size/date columns), never every entry.
          let size = 0, mtime = 0, birthtime = 0;
          try {
            const st = await fsp.lstat(path.join(dir, name));
            size = isDir ? 0 : st.size; mtime = st.mtimeMs; birthtime = st.birthtimeMs;
          } catch {}
          batch.push({ name, path: path.join(dir, name), isDir, size, mtime, birthtime });
          found++;
        }
      }
      if (batch.length && onBatch) onBatch(batch);
      // Yield periodically so IPC/UI stays responsive on huge trees.
      if (scannedDirs % 64 === 0) await new Promise(r => setImmediate(r));
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return { found, capped: found >= cap, cancelled: !!token.cancelled,
    scannedDirs, scannedEntries, ms: Date.now() - t0 };
}
module.exports = { searchTree };
