'use strict';
/* Settings migration for the v0.3.1 rebrand: "YZ Files" -> "YZ Files Manager".
   The app name change moves Electron's userData folder, so on first run copy
   the old settings.json (theme, Quick access, network locations, views...)
   into the new folder. Never overwrites existing new settings. */
const fs = require('fs');
const path = require('path');

// userData folder names used by earlier builds, newest first.
const LEGACY_USERDATA_DIRS = ['YZ-Files', 'yz-files', 'YZ Files'];

function legacySettingsCandidates(userDataDir) {
  const parent = path.dirname(userDataDir);
  return LEGACY_USERDATA_DIRS
    .map(name => path.join(parent, name, 'settings.json'))
    .filter(p => path.resolve(p) !== path.resolve(path.join(userDataDir, 'settings.json')));
}

function migrateSettings(userDataDir, fsImpl = fs) {
  const target = path.join(userDataDir, 'settings.json');
  try {
    if (fsImpl.existsSync(target)) return { migrated: false, reason: 'exists' };
    for (const candidate of legacySettingsCandidates(userDataDir)) {
      try {
        if (!fsImpl.existsSync(candidate)) continue;
        const raw = fsImpl.readFileSync(candidate, 'utf8');
        JSON.parse(raw); // only migrate valid settings
        fsImpl.mkdirSync(userDataDir, { recursive: true });
        fsImpl.writeFileSync(target, raw);
        return { migrated: true, from: candidate };
      } catch { /* try the next legacy location */ }
    }
  } catch { /* migration must never block startup */ }
  return { migrated: false, reason: 'none-found' };
}

module.exports = { LEGACY_USERDATA_DIRS, legacySettingsCandidates, migrateSettings };
