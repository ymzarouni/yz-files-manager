'use strict';
// Pure, testable helpers shared by main process and tests.
const path = require('path');
const logic = require('./logic');

function formatBytes(n) {
  if (n == null || isNaN(n)) return '—';
  if (n < 1024) return n + ' B';
  const u = ['KB', 'MB', 'GB', 'TB', 'PB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2) + ' ' + u[i];
}

function extOf(name) {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

const TYPE_GROUPS = {
  image: ['jpg','jpeg','png','gif','webp','bmp','svg','ico','avif','heic'],
  video: ['mp4','mkv','avi','mov','webm','wmv','m4v','ts'],
  audio: ['mp3','wav','flac','aac','ogg','m4a','opus'],
  archive: ['zip','7z','rar','tar','gz','xz','bz2','iso'],
  doc: ['pdf','doc','docx','xls','xlsx','ppt','pptx','odt','rtf','epub'],
  text: ['txt','md','log','json','xml','csv','ini','toml','yaml','yml'],
  code: ['js','ts','jsx','tsx','py','rs','c','cpp','h','java','cs','go','html','css','sh','ps1','bat'],
  exe: ['exe','msi','apk','dll','com','scr'],
};
const EXT2GROUP = {};
for (const [g, exts] of Object.entries(TYPE_GROUPS)) for (const e of exts) EXT2GROUP[e] = g;
function typeGroup(name, isDir) {
  if (isDir) return 'folder';
  return EXT2GROUP[extOf(name)] || 'file';
}

// entries: {name,isDir,size,mtime,birthtime,compressedSize}
function sortEntries(entries, key='name', dir=1, foldersFirst=true) {
  return logic.sortEntries(entries, key, dir, foldersFirst);
}

function filterEntries(entries, query, showHidden) {
  const q = (query || '').trim().toLowerCase();
  return entries.filter(e => {
    if (!showHidden && e.name.startsWith('.')) return false;
    if (q && !e.name.toLowerCase().includes(q)) return false;
    return true;
  });
}

// Bulk rename plan. opts: {find, replace, useRegex, prefix, suffix, numbering, start, pad}
// Returns [{from, to}] names only (no dirs). Invalid regex -> throws.
function bulkRenamePlan(names, opts = {}) {
  const { find = '', replace = '', useRegex = false, prefix = '', suffix = '',
          numbering = false, start = 1, pad = 3 } = opts;
  let re = null;
  if (find) re = useRegex ? new RegExp(find, 'g') : null;
  return names.map((name, idx) => {
    const dot = name.lastIndexOf('.');
    let base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    if (find) base = re ? base.replace(re, replace) : base.split(find).join(replace);
    let out = prefix + base + suffix;
    if (numbering) out += ' ' + String(start + idx).padStart(pad, '0');
    return { from: name, to: out + ext };
  });
}

// Detect collisions in a rename plan (duplicate targets, case-insensitive for Windows).
function renameCollisions(plan) {
  const seen = new Map(); const bad = [];
  for (const p of plan) {
    const k = p.to.toLowerCase();
    if (seen.has(k)) bad.push(p.to); else seen.set(k, p.from);
  }
  return bad;
}

// Group files by size, return only size groups with >1 file (candidates for hashing).
function duplicateCandidates(files) {
  const bySize = new Map();
  for (const f of files) {
    if (!f.size) continue;
    if (!bySize.has(f.size)) bySize.set(f.size, []);
    bySize.get(f.size).push(f);
  }
  return [...bySize.entries()].filter(([, g]) => g.length > 1)
    .map(([size, group]) => ({ size, group }));
}

// Group hashed files [{path,size,hash}] into true duplicate sets.
function duplicateGroups(hashed) {
  const byHash = new Map();
  for (const f of hashed) {
    const k = f.size + ':' + f.hash;
    if (!byHash.has(k)) byHash.set(k, []);
    byHash.get(k).push(f);
  }
  return [...byHash.values()].filter(g => g.length > 1)
    .sort((a, b) => b[0].size * (b.length - 1) - a[0].size * (a.length - 1));
}

function keepBothName(name, exists) {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let candidate = name, i = 1;
  while (exists(candidate)) { i++; candidate = `${base} (${i})${ext}`; }
  return candidate;
}

function isPathInside(child, parent) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

// Parse address-bar input into a location descriptor.
function parseAddress(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  if (/^ftp:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      return { type: 'ftp', host: u.hostname, port: u.port ? +u.port : 21,
               user: decodeURIComponent(u.username || 'anonymous'),
               path: decodeURIComponent(u.pathname || '/') };
    } catch { return null; }
  }
  if (/^zip:\/\//i.test(s)) return { type: 'zip', path: s.slice(6) };
  return { type: 'local', path: s };
}

module.exports = { formatBytes, extOf, typeGroup, sortEntries, filterEntries,
  bulkRenamePlan, renameCollisions, duplicateCandidates, duplicateGroups,
  keepBothName, isPathInside, parseAddress };
