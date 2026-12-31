'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : (e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));
}
const files = [...walk('src'), ...walk('test'), ...walk('scripts')];
for (const f of files) { execFileSync(process.execPath, ['--check', f]); console.log('OK', f); }
console.log(files.length + ' files syntax-checked');
