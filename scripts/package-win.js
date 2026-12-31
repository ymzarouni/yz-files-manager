'use strict';
// Package YZ Files Manager as a portable win32-x64 app (no installer, no signing).
const packager = require('@electron/packager');
const path = require('path');
const pkg = require('../package.json');

(async () => {
  const appPaths = await packager({
    dir: path.join(__dirname, '..'),
    name: 'YZ-Files-Manager',
    platform: 'win32',
    arch: 'x64',
    out: path.join(__dirname, '..', 'dist'),
    overwrite: true,
    prune: true,
    asar: false,
    ignore: [/^\/dist($|\/)/, /^\/test($|\/)/, /^\/\.git($|\/)/],
    appVersion: pkg.version, // synced with package.json for signing metadata
    icon: path.join(__dirname, '..', 'assets', 'icon.ico'),
    win32metadata: {
      CompanyName: 'YZ',
      ProductName: 'YZ Files Manager',
      FileDescription: 'YZ Files Manager — fast, private file manager',
      OriginalFilename: 'YZ-Files-Manager.exe',
    },
  });
  console.log('Packaged:', appPaths.join('\n'));
})().catch(e => { console.error(e); process.exit(1); });
