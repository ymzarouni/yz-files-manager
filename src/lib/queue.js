'use strict';
// Robust copy/move queue: streamed chunks, pause/resume/cancel,
// conflict policies, optional SHA-256 verify, per-file errors collected.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { keepBothName } = require('./core');
const { activeElapsedSec, avgSpeed } = require('./logic');

function hashFile(p, onChunk) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(p, { highWaterMark: 1024 * 1024 });
    s.on('data', d => { h.update(d); if (onChunk) onChunk(d.length); });
    s.on('end', () => resolve(h.digest('hex')));
    s.on('error', reject);
  });
}

async function walkSources(sources) {
  // Expand sources into flat file list with destination-relative paths + total bytes.
  const files = []; let total = 0;
  async function add(src, relBase, topIndex) {
    const st = await fsp.stat(src);
    if (st.isDirectory()) {
      files.push({ src, rel: relBase, isDir: true, size: 0, topIndex });
      for (const name of await fsp.readdir(src)) await add(path.join(src, name), path.join(relBase, name), topIndex);
    } else {
      files.push({ src, rel: relBase, isDir: false, size: st.size, mtime: st.mtime, topIndex });
      total += st.size;
    }
  }
  for (let i = 0; i < sources.length; i++) await add(sources[i], path.basename(sources[i]), i);
  return { files, total };
}

class CopyQueue {
  constructor(onEvent) {
    this.onEvent = onEvent || (() => {});
    this.jobs = [];
    this.running = false;
    this.current = null;
  }

  enqueue(job) {
    // job: {id, sources[], destDir, move, conflict: 'skip'|'overwrite'|'keepBoth', verify}
    job.state = 'queued'; job.doneBytes = 0; job.totalBytes = 0;
    job.errors = []; job.paused = false; job.cancelled = false;
    job.startedAt = null; job.currentFile = ''; job.enqueuedAt = Date.now();
    job.finishedAt = null; job.pausedMs = 0; job.pauseStartedAt = null;
    this.jobs.push(job);
    this.emit(job);
    this.pump();
    return job.id;
  }

  emit(job) {
    const elapsed = activeElapsedSec(job);
    const speed = elapsed > 0.3 ? avgSpeed(job.doneBytes, elapsed) : 0;
    const eta = speed > 0 && job.totalBytes > job.doneBytes
      ? Math.round((job.totalBytes - job.doneBytes) / speed) : null;
    this.onEvent({
      id: job.id, state: job.state, move: job.move, destDir: job.destDir,
      doneBytes: job.doneBytes, totalBytes: job.totalBytes,
      percent: job.totalBytes ? Math.min(100, Math.round(job.doneBytes / job.totalBytes * 100)) : (job.state === 'done' ? 100 : 0),
      speed, eta, currentFile: job.currentFile, errors: job.errors.slice(-20),
      fileCount: job.fileCount || 0, filesDone: job.filesDone || 0,
      sources: job.sources, topMap: job.topMap || [], conflict: job.conflict,
      enqueuedAt: job.enqueuedAt, startedAt: job.startedAt, finishedAt: job.finishedAt,
      elapsedSec: Math.round(elapsed * 10) / 10,
      durationSec: job.finishedAt ? Math.round(elapsed * 10) / 10 : null,
      pausedMs: job.pausedMs || 0, pauseStartedAt: job.pauseStartedAt, paused: !!job.paused,
      avgSpeed: job.finishedAt ? avgSpeed(job.doneBytes, elapsed) : speed,
    });
  }

  control(id, action) {
    const job = this.jobs.find(j => j.id === id);
    if (!job) return false;
    if (action === 'pause' && !job.paused) { job.paused = true; job.pauseStartedAt = Date.now(); }
    if (action === 'resume' && job.paused) {
      job.paused = false;
      if (job.pauseStartedAt) job.pausedMs = (job.pausedMs || 0) + (Date.now() - job.pauseStartedAt);
      job.pauseStartedAt = null;
    }
    if (action === 'cancel') {
      job.cancelled = true;
      if (job.paused && job.pauseStartedAt) job.pausedMs = (job.pausedMs || 0) + (Date.now() - job.pauseStartedAt);
      job.paused = false; job.pauseStartedAt = null;
    }
    this.emit(job);
    return true;
  }

  async waitWhilePaused(job) {
    while (job.paused && !job.cancelled) await new Promise(r => setTimeout(r, 150));
  }

  copyOneFile(job, src, dest, size) {
    return new Promise((resolve, reject) => {
      const rs = fs.createReadStream(src, { highWaterMark: 1024 * 1024 });
      const ws = fs.createWriteStream(dest);
      let lastEmit = 0;
      rs.on('data', async chunk => {
        if (job.cancelled) { rs.destroy(); ws.destroy(); return; }
        if (job.paused) {
          rs.pause();
          await this.waitWhilePaused(job);
          if (!job.cancelled) rs.resume();
          else { rs.destroy(); ws.destroy(); }
        }
        job.doneBytes += chunk.length;
        const now = Date.now();
        if (now - lastEmit > 120) { lastEmit = now; this.emit(job); }
      });
      rs.on('error', reject);
      ws.on('error', reject);
      ws.on('finish', resolve);
      ws.on('close', () => { if (job.cancelled) resolve(); });
      rs.pipe(ws);
    });
  }

  async runJob(job) {
    job.state = 'running'; job.startedAt = Date.now(); this.emit(job);
    let plan;
    try {
      plan = await walkSources(job.sources);
    } catch (e) {
      job.errors.push(String(e.message || e)); job.state = 'error'; job.finishedAt = Date.now(); this.emit(job); return;
    }
    job.totalBytes = plan.total;
    job.fileCount = plan.files.filter(f => !f.isDir).length;
    job.filesDone = 0;
    const copiedSources = [];
    job.topMap = job.sources.map(src => ({ source: src, dest: path.join(job.destDir, path.basename(src)),
      existedBefore: fs.existsSync(path.join(job.destDir, path.basename(src))), completed: false }));
    for (const item of plan.files) {
      if (job.cancelled) break;
      await this.waitWhilePaused(job);
      if (job.cancelled) break;
      let dest = path.join(job.destDir, item.rel);
      try {
        if (item.isDir) { await fsp.mkdir(dest, { recursive: true });
          if (item.rel === path.basename(job.sources[item.topIndex])) job.topMap[item.topIndex].completed = true;
          continue; }
        await fsp.mkdir(path.dirname(dest), { recursive: true });
        const exists = fs.existsSync(dest);
        if (exists && path.resolve(dest) !== path.resolve(item.src)) {
          if (job.conflict === 'skip') { job.doneBytes += item.size; job.filesDone++; continue; }
          if (job.conflict === 'keepBoth') {
            const dir = path.dirname(dest);
            dest = path.join(dir, keepBothName(path.basename(dest), n => fs.existsSync(path.join(dir, n))));
          }
        }
        if (item.rel === path.basename(job.sources[item.topIndex])) job.topMap[item.topIndex].dest = dest;
        if (path.resolve(dest) === path.resolve(item.src)) { job.doneBytes += item.size; job.filesDone++; continue; }
        job.currentFile = item.rel; this.emit(job);
        const before = job.doneBytes;
        await this.copyOneFile(job, item.src, dest, item.size);
        if (job.cancelled) { try { await fsp.unlink(dest); } catch {} break; }
        // Reconcile byte count exactly (pause/chunk accounting).
        job.doneBytes = before + item.size;
        if (item.mtime) { try { await fsp.utimes(dest, item.mtime, item.mtime); } catch {} }
        if (job.verify) {
          job.currentFile = 'SHA-256: ' + item.rel; this.emit(job);
          const [a, b] = await Promise.all([hashFile(item.src), hashFile(dest)]);
          if (a !== b) throw new Error('SHA-256 mismatch: ' + item.rel);
        }
        copiedSources.push(item.src);
        if (item.rel === path.basename(job.sources[item.topIndex])) job.topMap[item.topIndex].completed = true;
        job.filesDone++; this.emit(job);
      } catch (e) {
        job.errors.push(item.rel + ': ' + (e.message || e));
        this.emit(job);
      }
    }
    if (job.move && !job.cancelled) {
      // Delete sources only for files copied without error; dirs deepest-first.
      for (const src of copiedSources) { try { await fsp.unlink(src); } catch (e) { job.errors.push('move-cleanup ' + src + ': ' + e.message); } }
      const dirs = plan.files.filter(f => f.isDir).map(f => f.src).sort((a, b) => b.length - a.length);
      for (const d of dirs) { try { await fsp.rmdir(d); } catch {} }
    }
    job.state = job.cancelled ? 'cancelled' : (job.errors.length ? 'done-with-errors' : 'done');
    job.finishedAt = Date.now();
    job.currentFile = '';
    this.emit(job);
  }

  async pump() {
    if (this.running) return;
    this.running = true;
    while (true) {
      const job = this.jobs.find(j => j.state === 'queued');
      if (!job) break;
      this.current = job;
      await this.runJob(job);
    }
    this.current = null;
    this.running = false;
  }
}

module.exports = { CopyQueue, hashFile, walkSources };
