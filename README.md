# YZ Files Manager

<img src="assets/yz-files-manager-logo.png" alt="YZ Files Manager logo" width="180">

**Fast. Private. Yours.** A modern file manager for Windows, in navy/teal, with full
Arabic + English (RTL) interface.

Version **0.4.6** — low-spawn release (all v0.4.5 beta fixes, with PowerShell
removed from every non-admin launch path; see Changelog),
preserving the v0.4.2 zero-background-spawn rule, plus everything from
v0.4.3/v0.4.1/v0.4.0/v0.3.1: Explorer-style right-click menus with detected
installed apps, This PC drives view, copy duration/time info, resizable
columns, views/sorting/grouping, custom themes, drag and drop, undo,
Quick access. Settings from earlier versions (theme, Quick access, network
locations) are migrated automatically on first run.

## Features

![YZ Files Manager — dual pane, Power Tools command bar, sidebar and Preview pane](docs/images/yz-files-manager-screenshot.png)

- **Power Tools, always visible** in the command bar (no menu hunting):
  **Copy queue** (active-job badge + mini progress bar; click to show/hide
  the queue drawer), **Duplicates**, **Disk usage** and **Bulk rename**
  (enabled with 2+ selected). Duplicates/Disk usage act on the selected
  folder/drive or the current folder. On narrow windows they move into the
  **…** overflow menu; the Tools menu entries remain too. Shortcuts:
  Ctrl+Shift+Q / F / U / R (customizable in Folder Options → Keyboard
  shortcuts).

- **Explorer-style right-click menu** for files, folders, multi-selection and
  background: Open, Open in new tab/window, Pin to Quick access, **Open with**
  (apps actually detected on your PC), Copy as path (Shift+right-click toggles
  quotes), **Send to** (Desktop shortcut, Documents, Downloads, compressed
  folder, mail recipient), Create shortcut (real `.lnk`), Cut/Copy/Paste,
  Rename, Delete, Properties, plus YZ tools (bulk rename, SHA-256, duplicates,
  disk usage, open terminal here, compress/extract). Submenus, icons and
  keyboard navigation included.
- **Detected installed apps:** VLC (Play / Add to playlist), WinRAR and 7-Zip
  (Add to archive, Extract), Git Bash / Git GUI here, VS Code, Notepad++,
  **Scan with Microsoft Defender** (MpCmdRun) and Bitdefender scan when its
  CLI is present. Detection uses App Paths registry, standard install
  folders and PATH; only apps found on the PC are shown. Commands run with
  argument arrays — paths are never interpolated into shell strings.
- **Native Windows dialogs where possible:** Properties, Give access to,
  Restore previous versions and Pin to Start invoke the corresponding
  Explorer shell verb; if Windows does not provide that verb, YZ Files Manager says
  so and opens Properties instead of faking it. **Show more options
  (Windows menu)** opens Explorer with the item selected for full shell
  extensions (WinRAR/Bitdefender/PowerRename context entries etc.).
- **This PC view:** Devices and drives tiles with capacity bars (red over
  90% full) and "free of total"; drive right-click menu with Open in new
  tab/window, Pin, Manage (Computer Management), Map/Disconnect network
  drive (native dialogs), Add a network location, Properties. Format is
  deliberately not offered — use Windows Disk Management.
- **Explorer sidebar:** Home, Gallery (your Pictures as a thumbnail grid,
  grouped by date), Desktop/Downloads/Documents/Pictures/Music/Videos with
  pin buttons, Quick access, expandable This PC, Network locations, Linux
  (WSL distributions when detected), Recycle Bin (opens the Windows one).
- **Copy queue time info:** live elapsed timer, ETA, start time, and on
  completion total duration, finish time and average speed
  (e.g. "2.9 GB · 259 items · took 0:11 · finished 22:24:10 · 268 MB/s avg").
  Paused time is excluded from the elapsed/duration. Job history stays in
  the queue panel with a Clear history button.
- **Resizable Details columns:** drag header borders (RTL-aware), double-click
  a border to auto-fit, widths persist, reset in the column chooser or by
  right-clicking the header, horizontal scrolling when columns overflow.
- **Richer Details pane:** large icon/thumbnail, type, location, size
  (folder size on demand), image dimensions, created/modified dates, drive
  details (used %, free, total, file system, BitLocker status when Windows
  reports it), Properties button. Status bar shows "N items | M selected".

- **Custom theme colors:** 9 presets (YZ Navy/Teal default, YZ Royal Blue matching the
  new logo, Midnight, Light,
  Desert Sand, Royal Purple, Forest, Rose, High Contrast) plus your own color
  pickers for accent, gradient, background, panels, sidebar, text, muted text,
  border and selection — live preview, contrast warning, export/import theme
  as JSON, reset to YZ default. Open it with the **Theme** button or in Options.
- **Explorer view modes:** Extra large / Large / Medium / Small icons, List,
  Details, Tiles and Content (per pane, remembered), Ctrl+mouse-wheel icon
  zoom, lazy image thumbnails, separate **Details pane** and **Preview pane**,
  and Show options (hidden items, file name extensions, item check boxes,
  compact view). All modes are virtualized for 10,000+ entry folders.
- **Explorer sorting & grouping:** sort by name (natural order: file2 before
  file10), date modified, date created, type, size, or compressed size (exact
  inside ZIP files; size-on-disk for local files when Windows reports it),
  ascending/descending, folders-first toggle, column chooser for Details, and
  **Group by** name / type / date / size with collapsible group headers.
- **Drag and drop everywhere:** between panes, onto tabs, sidebar places,
  drives, Quick access and folders, with Explorer copy/move rules (same drive
  = move, different drive = copy, Ctrl = copy, Shift = move) and an on-screen
  Copy/Move badge. Drag in from Windows Explorer, and **Alt+drag** out to
  Explorer or other apps. Dropping a folder into itself is blocked.
- **Undo (Ctrl+Z)** for rename, bulk rename, move, copy (copies go to the
  Recycle Bin after confirmation) and new folder/file. Recycle Bin deletes
  cannot be undone inside YZ Files Manager — restore them from the Recycle Bin.
- **Quick access:** pin folders from the ⋯ menu or right-click, unpin by
  right-clicking the pin, drag pins to reorder.
- **Options dialog:** language, default view, hidden/extensions/check boxes/
  compact, details/preview panes, verify-after-copy, confirm deletes, theme,
  and reset settings.
- **Dual pane + tabs** (Ctrl+Shift+D, Ctrl+T / Ctrl+W), sidebar places & drives,
  address bar (local paths, UNC `\\server\share`, `ftp://…`), breadcrumbs,
  back/forward/up/refresh.
- **Never freezes on big folders:** directory listing is streamed in chunks and
  the list is virtualized — only visible rows are rendered, so 100,000-entry
  folders stay smooth. List + grid views, sort by name/size/date/type
  (folders first), hidden-files toggle, instant filter, recursive search with
  cancel and a result cap.
- **Verified copy queue:** progress, speed, ETA, pause/resume/cancel,
  conflict handling (skip / overwrite / keep both), recursive folders,
  per-file errors collected instead of aborting, and optional **SHA-256
  verification** of every copied file. Drag between panes supported.
- **Preview:** Space for images, text/code, and PDF; preview pane; properties
  with folder-size calculation.
- **Archives:** browse ZIP contents read-only, extract ZIP (zip-slip guarded),
  create ZIP from selection.
- **Tools:** SHA-256 checksum, duplicate finder (size-group → hash),
  disk-usage analyzer, bulk rename (find/replace, prefix/suffix, numbering,
  with preview and collision checks), built-in folder-listing speed test.
- **Network locations:** save your own SMB UNC paths or FTP servers.
  FTP client with browse/download/upload/mkdir/rename/delete.
- **Safe by default:** delete goes to the Recycle Bin (permanent delete only
  via Shift+Delete with confirmation), destructive actions confirm first.

## Privacy

- **No telemetry. No accounts. No ads. No analytics.**
- Settings and saved network locations stay in your local user profile.
- **FTP passwords are kept in memory for the session only** — never stored,
  never logged, never put in URLs or shortcuts.
- YZ Files Manager does **not** replace the Windows shell, does not register itself
  as the default file manager, and does not add startup entries.

> ⚠️ **FTP is unencrypted.** Passwords and files travel in plain text.
> Use FTP only on a trusted home/office LAN. Never forward port 21 on your
> router. For access over the internet, use a VPN (e.g. Tailscale/WireGuard)
> or wait for SFTP/FTPS support on the roadmap.

## Install / run (portable)

1. Download `YZ-Files-Manager-v0.4.6-win-x64.tar.xz` (smaller) or the `.zip`.
   Extract the tar.xz in PowerShell with:
   ```powershell
   tar -xf .\YZ-Files-Manager-v0.4.6-win-x64.tar.xz
   ```
2. **Verify the SHA-256** against `SHA256SUMS-v0.4.6.txt` before running:
   ```powershell
   Get-FileHash .\YZ-Files-Manager-v0.4.6-win-x64.tar.xz -Algorithm SHA256
   ```
3. Unzip anywhere and run **`YZ-Files-Manager-win32-x64\YZ-Files-Manager.exe`**. No installer, no admin rights.

> ⚠️ **Unsigned prototype:** v0.4.6 is not code-signed yet, so Windows
> SmartScreen (and possibly antivirus heuristics) may warn on first run.
> That is expected for new unsigned software — verify the SHA-256 above,
> scan the file with your antivirus, and only then choose
> *More info → Run anyway*. Code signing is the top public-release priority
> (see Roadmap). Do not add broad antivirus exceptions for any app.

## Keyboard shortcuts

Ctrl+T new tab · Ctrl+W close tab · Ctrl+Shift+D dual pane · Ctrl+A select all ·
Ctrl+C/X/V copy/cut/paste · Ctrl+Z undo · Ctrl+mouse-wheel icon size ·
Alt+drag drag out to Explorer · Space preview · Enter open · Backspace parent ·
Ctrl+Shift+Q copy queue · Ctrl+Shift+F duplicates · Ctrl+Shift+U disk usage ·
Ctrl+Shift+R bulk rename · F2 rename · Delete Recycle Bin · Shift+Delete permanent · arrows navigate ·
Shift+click range select · Ctrl+click multi-select.

## Build from source

Requires Node.js 20+.

```bash
npm install
npm test            # unit/smoke tests for core logic + copy queue + ZIP
npm run check       # syntax-check all JS
npm start           # run in development (Electron)
npm run package:win # portable win32-x64 build into dist/
```

Architecture: Electron with `contextIsolation`, no Node in the renderer,
sandboxed renderer, and a narrow preload IPC whitelist. All filesystem and
network work happens in the main process with path validation.

App icons are generated from `assets/yz-files-manager-logo.png` (transparent
outside the circle) with `python3 scripts/make-icons.py`, producing
`assets/icon.ico` (16–256 px) and PNG sizes. The `.ico` is embedded into
`YZ-Files-Manager.exe` at packaging time and the window/taskbar icon is set
at runtime, so Explorer, taskbar and the app header all show the new logo.

## Roadmap to public release

- **Code signing** (SignPath Foundation for open source, OV certificate, or
  Microsoft Store) so SmartScreen/antivirus trust the installer.
- GitHub Releases with published SHA-256 + VirusTotal links per release;
  signed auto-update.
- Installer (MSIX/NSIS) alongside the portable build.
- **SFTP / FTPS** (encrypted) alongside plain FTP.
- Built-in 7z/RAR archive support (v0.3.1 uses detected WinRAR/7-Zip).
- Optional default-file-manager mode (opt-in only, after signing).
- Folder-compare, batch convert, and cloud locations.

## License

MIT — see [LICENSE](LICENSE). Copyright © 2026 YZ.

## Changelog

### v0.3.1
- Renamed **YZ Files → YZ Files Manager** everywhere user-visible; executable
  is now `YZ-Files-Manager.exe` in folder `YZ-Files-Manager-win32-x64`.
- New logo (joined YZ monogram + crown + "Files Manager", silver/blue,
  transparent outside the circle): header, About, window/taskbar icon,
  multi-size `assets/icon.ico` + PNGs generated by `scripts/make-icons.py`.
- Settings migration: theme, Quick access, network locations and views
  from the old "YZ Files" userData folder are copied on first run.
- New "YZ Royal Blue" theme preset matching the logo (existing saved
  themes untouched).

### v0.3.0
- Explorer-style right-click menus (files/folders/multi/background/drives)
  with submenus, icons, keyboard navigation.
- Detected installed apps: VLC, WinRAR, 7-Zip, Git Bash/GUI, VS Code,
  Notepad++, Microsoft Defender scan, Bitdefender scan (when CLI present).
- Native Windows dialogs via shell verbs (Properties, Give access to,
  Restore previous versions, Pin to Start) with honest fallback;
  "Show more options (Windows menu)" opens Explorer for shell extensions.
- This PC drives view with capacity bars + drive menu (Manage, Map/
  Disconnect network drive, Add a network location). No Format offered.
- Explorer sidebar: Home, Gallery, Music/Videos, expandable This PC,
  Linux (WSL), Recycle Bin.
- Copy queue: elapsed/ETA/start, duration + finish time + average speed,
  paused time excluded, history with Clear.
- Resizable Details columns (drag, double-click auto-fit, persisted, reset).
- Richer Details pane (drive details incl. BitLocker when reported, image
  dimensions), status bar "N items | M selected".
- All new strings in English + Arabic (RTL).

### v0.2.0
- Custom theme color changer: 8 presets + per-color pickers with live preview,
  contrast warning, export/import JSON, reset to YZ Navy/Teal.
- Explorer view modes (Extra large → Small icons, List, Details, Tiles,
  Content), per-pane memory, Ctrl+wheel zoom, image thumbnails.
- Details pane and Preview pane as separate toggles; Show submenu (hidden
  items, extensions, check boxes, compact view).
- Sort menu (name/date modified/date created/type/size/compressed size,
  More… column chooser, ascending/descending, folders first) and Group by
  (name/type/date/size) with collapsible headers.
- ⋯ overflow menu: Undo (Ctrl+Z), Pin to Quick access, Select all/none/
  invert, Properties, Options dialog.
- Full drag and drop: panes, tabs, sidebar, Quick access, folders, drag-in
  from Explorer, Alt+drag out to Explorer, Explorer copy/move rules.
- All new strings in English + Arabic (RTL).

### v0.1.0
- First public prototype: dual pane + tabs, virtualized listing, verified
  copy queue, ZIP browse/extract/create, FTP client, duplicate finder,
  disk-usage analyzer, bulk rename, Arabic/English.

## What's new in v0.4.0

- **Much faster startup & This PC**: drive tiles render instantly from the last
  cached drive snapshot; capacity comes from a fast `fs.statfs` probe, labels
  and types refresh in one batched background query, and BitLocker details load
  lazily only in the Details pane. Installed-app detection and WSL load after
  first paint. About shows first-paint and drives-ready timings.
- **Explorer-style command bar**: New, Cut, Copy, Paste, Rename, Share, Delete,
  Sort, View, Refresh and `…`, enabled by selection/clipboard, labels toggle in
  Folder Options. Share uses the system share sheet when available, otherwise
  the Windows share verb.
- **Thin theme-colored scrollbars** and **resizable panels** (sidebar,
  Details/Preview, dual-pane split, copy queue) with double-click reset and
  persisted sizes.
- **Live refresh**: F5 / Ctrl+R, automatic refresh after drag-drop, copy, move,
  delete and rename (folder watcher + explicit refresh), and a 2-second drive
  watcher so USB drives appear/disappear everywhere, including Quick access.
- **Quick access lists all drives** as "Local Disk (C:)" etc. First run starts
  at This PC (highlighted in the sidebar, logo in the Preview pane); change it
  in Options → Start at.
- **Drive menu fixed + completed**: Manage, Properties, Copy/Paste,
  Open terminal here, **Eject** for removable/USB, and **Format…** which only
  opens the native Windows format dialog after a warning (system and network
  drives are blocked; the app never formats by itself).
- **Custom themes CRUD**: add, edit, save, save-as, duplicate and delete your
  own themes; they sit next to the presets and export/import with them.
- **Optional default file manager** (opt-in, never automatic): Options →
  "Create .reg files in Downloads" generates `Make-YZ-Default.reg` and
  `Restore-Explorer-Default.reg` (previous values captured read-only). The app
  itself never writes the registry — you review and double-click the file and
  Registry Editor asks you to confirm. This user-applied route is deliberate:
  antivirus behaviour detection flags unsigned apps that write shell registry
  keys.
- **`…` menu**: Properties (System) opens Windows Settings → System → About;
  Options opens a themed Folder Options (General/View/Search) that applies to
  this app, with a button for the real Windows Folder Options dialog.
- **Change icon…** for drives, folders and files (per item, per drive, per
  extension, or per type) from a built-in gallery or your own
  .ico/.png/.jpg; icon files are copied into the app's data folder. For
  folders you can optionally also apply it to Windows Explorer via
  `desktop.ini` (reversible).

## Security / antivirus note

This is an **unsigned portable build**; code signing is in progress
(public repository + SignPath Foundation application). Verify the SHA-256
against `SHA256SUMS-v0.4.6.txt`, scan the extracted folder with your
antivirus before running, and **never disable your antivirus** for this or
any app. Do not add broad exceptions, and do not restore quarantined files.
Why an antivirus may flag it: a new unsigned executable with no reputation
that browses drives and launches programs/shell dialogs at the user's
request matches behaviour patterns engines watch. v0.4.6 reduces that
surface legitimately — no background helper processes, no encoded
commands, no execution-policy flags, and PowerShell only for the few
explicit-click queries listed in the audit below (admin terminal elevation,
shell verbs, drive/BitLocker details). If yours blocks it, screenshot the
detection and report it as a false positive to that antivirus (in-app
dialog lists the official pages).

File managers are a classic behaviour-detection false-positive class: they
open folders, launch other programs, invoke shell verbs (Properties, Eject,
Format dialog) and — only if you ask — prepare default-file-manager settings.
v0.4.0 and v0.4.1 were blocked by Bitdefender Advanced Threat Defense
(`Atc4.Detection`); v0.4.1 was blocked ~36 minutes after launch, consistent
with background helper-process spawns accumulating a behaviour score.
v0.4.2 therefore starts **zero helper processes in the background** (audit
below): every spawn requires an explicit user action and is logged with a
reason tag. If your antivirus still blocks it, screenshot the detection and
submit a false-positive report to **whichever antivirus you use** instead of
restoring quarantined files or disabling protection. This is a public app, so
the in-app dialog (About / safety note → *Report a false positive (any
antivirus)*) lists the official submission pages for Bitdefender, Microsoft
Defender, Kaspersky, Avast, AVG, Norton, ESET, McAfee, Trend Micro and
VirusTotal vendor contacts, with ready-to-paste report text. Attach the exe
or a zip of it, the exact detection name, and a screenshot. Code signing
remains the top public-release priority.

### Process-spawn audit (zero background spawns, since v0.4.2)

Every child process goes through one guarded wrapper in `src/lib/winapps.js`
that requires a reason tag naming the explicit user action and logs
`[yz-spawn] <reason> <file>` to the console. Startup, navigation, idle,
timers and watchers spawn **nothing** (the drive watcher is a pure
`fs.statfs` letter poll; folder watching is `fs.watch`). A unit test
statically asserts no timer/idle/watcher path can reach a spawn.

| Process | Explicit trigger (reason tag) | Frequency |
|---|---|---|
| `powershell.exe -NoProfile -NonInteractive -Command` (plain text, no encoded commands) | Shell-verb click Properties/Share/Eject/Format dialog (`shell-verb-click`) | 1 per click |
| `powershell.exe` drive labels/types | Refresh button/F5 in This PC (`explicit-refresh`), drive Details pane (`details-pane`), drive right-click (`drive-menu`), Format/Eject click (`format-eject`) | Session-cached, **no timer expiry**; USB insert shows a generic label until you refresh |
| `powershell.exe` BitLocker | Drive selected with Details pane open (`bitlocker-details-pane`) | Once per drive per session |
| `reg.exe query` (read-only) | Opening Options/Folder Options (`default-status-options-open`), Verify button, generating .reg files (`default-reg-capture-click`) | Status session-cached; capture 4 queries per explicit click. **No registry writes ever** |
| `wsl.exe -l -q` | Clicking the Linux sidebar entry (`wsl-linux-click`) | Once per session |
| Windows shell (`shell.openPath`, ShellExecute) | Manage/Disk Management (.msc association, Windows raises UAC), Recycle Bin, Network, Folder Options clicks (`system-tool-click`); visible `explorer.exe shell:…` only as fallback if the shell reports an error | 1 per click, **no PowerShell** |
| Detected apps (VLC, WinRAR, Git, VS Code, Defender/Bitdefender scan, terminal) | Context-menu click (`run-detected-app`); detection itself is pure filesystem, deferred to first right-click | 1 per click |
| `attrib.exe` | "Also apply icon in Explorer" click (`folder-icon-explorer-click`) | 2 per click |
| Terminal / PowerShell / CMD direct visible spawn; **as Admin only**: one plain-text PowerShell `Start-Process -Verb RunAs` (Node/Electron cannot request elevation) | Terminal submenu click (`terminal-click` / `terminal-admin-click`) | 1 per click; non-admin paths spawn **no PowerShell** |
| `shell.openExternal` / `shell.openPath` / `shell.writeShortcutLink` | ms-settings / official AV-report page / WSL docs click (exact-URL allowlist), opening a file, Create shortcut click (no WScript/PowerShell spawn since v0.4.6) | 1 per click |

Settings are written debounced and atomically (temp file + rename), flushed
on quit. Chromium's own `LOG` file in the app-data folder is written by the
Electron runtime and cannot be disabled by the app; both it and
`settings.json` were quarantined by Bitdefender as associated files in the
v0.4.1 incident, which is documented in the false-positive kit.

## Changelog — v0.4.6 (low-spawn)

Legitimate behaviour reduction after Bitdefender Advanced Threat Defense
quarantined the unsigned v0.4.5 exe; all v0.4.5 fixes kept. No detection
evasion/obfuscation — fewer, more standard Windows launch mechanisms:

- **Manage / Disk Management / Recycle Bin / Network / Folder Options**:
  Windows shell route (`shell.openPath` / ShellExecute; .msc association
  raises UAC itself) instead of PowerShell `Start-Process`. Visible
  Explorer fallback only if the shell reports an error; failures toast.
- **Terminal / PowerShell / CMD (non-admin)**: direct visible console
  spawn (`windowsHide: false` allocates the console), wt → PowerShell
  fallback, correct cwd. **Admin variants** keep one minimal plain-text
  PowerShell `Start-Process -Verb RunAs` — elevation cannot be requested
  from Node/Electron, and a helper binary would look worse.
- **Create shortcut**: Electron `shell.writeShortcutLink`, no
  PowerShell/WScript spawn.
- **All remaining PowerShell** (shell verbs, drive labels, BitLocker,
  admin terminal — explicit click only) now uses plain-text `-Command`;
  encoded commands and execution-policy flags are gone from the codebase.
- `scripts/package-win.js` derives `appVersion` from `package.json` so
  signing metadata cannot drift.
- Still unsigned: an antivirus may still quarantine it. Verify SHA-256,
  scan first, report false positives; signing is in progress.

## Changelog — v0.4.5 (beta fixes 18–23, 25, 29, 30)

- **18 Manage / 25 Recycle Bin**: direct `mmc.exe` spawn threw uncaught
  `EACCES` (Computer Management needs elevation) and `windowsHide` hid
  GUI windows. System tools now launch via PowerShell `Start-Process`
  (`-Verb RunAs` for Manage/Disk Management) on explicit click, failures
  show a friendly in-app toast — never an uncaught main-process dialog.
  All detached spawns now have error handlers.
- **19 Shortcuts**: assigning a combo clears it from any other action
  (with a toast naming what was cleared); Keyboard shortcuts editor is
  now also reachable from Options, applies live and persists.
- **20 Terminal**: Terminal/PowerShell/CMD ran invisibly (detached
  console child of a GUI process gets no console). All variants now
  launch via `Start-Process` (Admin via UAC), wt → PowerShell fallback,
  correct cwd incl. This PC → home.
- **21 Search in This PC**: searches all drives (selected drive first),
  streamed, cancellable, shared 5,000 cap, results in a local tab.
- **22 PSD**: Preview/Details/Properties show name, type, size, dates
  plus PSD dimensions/channels/bit depth/color mode parsed from the
  26-byte header. Properties checks the item's real shell verbs before
  invoking (silent no-op fixed) and falls back to the YZ dialog.
- **23 Rename copy**: the rename right-click Cut/Copy/Paste/Select-all
  menu rendered behind the modal backdrop; menus now sit above modals,
  selection is captured, copy uses execCommand with clipboard fallback.
- **29 FTP host parsing**: `ftp://host:port/path`, `ftp:host`,
  `user@host` and `host:port` are normalized into the fields; friendly
  errors (host not found / refused / timeout / login) instead of raw
  `getaddrinfo`; passwords never echoed or stored.
- **30 Network/UNC**: UNC paths normalized (`//host/share` →
  `\\host\share\`); a failed or host-only SMB listing now shows an
  in-pane error with reason, Retry and Open-in-Explorer instead of a
  silent empty list. Preview-pane version string interpolation fixed.
- Zero-background-spawn, Power Tools, themes and RTL unchanged.

## Changelog — v0.4.4 (visible Power Tools)

- **Power Tools group in the command bar**: Copy queue (active-job count
  badge + mini progress indicator, click toggles the queue drawer, empty
  state when no jobs), Find duplicates, Disk usage, Bulk rename — the same
  tools/dialogs as the Tools menu and context menu, now discoverable.
  Theme-aware inline SVG icons, AR/EN labels and tooltips, keyboard
  focusable, labels follow the command-bar labels setting.
- **Enablement**: Bulk rename needs 2+ selected items in a local folder;
  Duplicates/Disk usage use the selected folder/drive, else the current
  folder (This PC: select a drive first); Copy queue always available.
- **Responsive**: group label hides under 1180 px, button labels under
  1020 px, and under 860 px the four tools move into the **…** overflow
  menu (where they are also listed at any width).
- **Customizable shortcuts** added: copyQueue Ctrl+Shift+Q,
  findDuplicates Ctrl+Shift+F, diskUsage Ctrl+Shift+U, bulkRename
  Ctrl+Shift+R — editable/clearable like every other action; existing
  saved shortcut maps gain the new defaults automatically.
- Zero-background-spawn rule unchanged: buttons only run on explicit
  click/keypress; the queue badge updates from in-memory job state.

## Changelog — v0.4.3 (points 18–26)

- **This PC right-click menu** (sidebar, tab, background): Open, new
  tab/window, Refresh, Manage, Map/Disconnect network drive, Add network
  location, terminal submenu, Change icon, Properties (System > About),
  Folder Options. Name grouping (A–H/I–P) no longer applies in This PC.
- **Customizable keyboard shortcuts**: Folder Options → Keyboard shortcuts
  (also About): click-to-capture, conflict warning, clear, reset all,
  persisted and applied live; command-bar tooltips show current bindings.
- **Terminal fixed + Admin variants**: Open Terminal / PowerShell / CMD here
  and PowerShell/CMD **as Admin** (UAC) on folder/drive/background/This PC
  menus; wt → PowerShell → cmd fallback, correct cwd (This PC → home).
- **Faster search**: parallel traversal, name-only fast path (stats only for
  matches), incremental results, debounce, cancellation, 5,000 cap with
  "showing first N", per-folder cache, timing shown. Benchmark: 20,000-file
  tree, 100 matches in ~150 ms on the build VM.
- **Preview pane folder/drive parity**: large/custom icon, type, location,
  dates, item count + total size, attributes, capacity bar, Properties.
- **Rename**: right-click Cut/Copy/Paste/Select all inside the rename box,
  basename selected (extension kept), plus Copy name / Copy name without
  extension in the context menu.
- **Public multi-AV false-positive reporting** (see Safety): official pages
  for 9 antiviruses + VirusTotal contacts, copyable report text,
  version-dynamic safety note, dialog scroll fix.
- **Linux generic for every user**: no hardcoded distributions; whatever
  WSL distros the signed-in user has are detected on Linux click only
  (zero-background-spawn preserved), with Microsoft install guidance if none.
- **Eject disappearance fixed**: ejected/unplugged drives are removed
  immediately from Quick access, sidebar, This PC and cache; cached drive
  details can no longer resurrect a drive absent from the live probe, and
  zero-capacity ejected letters are treated as removed.

## Changelog — v0.4.2 (zero background spawns)

- **No child process ever starts in the background**: removed the idle
  drive-details/installed-apps/WSL refresh, This PC navigation refresh,
  USB-change PowerShell refresh, and all cache timer expiries (drive
  details 5 min, default-status 30 s). Drive labels load only on explicit
  Refresh/F5 in This PC, drive Details pane, drive right-click, or
  Format/Eject click, then stay session-cached; a newly inserted USB drive
  shows a generic label until you refresh. WSL runs only when you click the
  Linux sidebar entry. Installed-app detection (pure filesystem) waits for
  your first right-click.
- **Spawn guard**: one wrapper, mandatory explicit-action reason tag,
  `[yz-spawn]` console log; static unit test proves timers/idle/watchers
  cannot reach a spawn.
- Settings writes debounced + atomic (temp + rename), flushed on quit.
- Safety note updated: screenshot any Advanced Threat Defense block and
  report the false positive; do not restore quarantined files or add
  exceptions. A ready-to-submit Bitdefender false-positive kit ships with
  this release.

## Changelog — v0.4.1 (hardening)

- **No registry writes from the app.** Default-file-manager now generates
  `Make-YZ-Default.reg` / `Restore-Explorer-Default.reg` in Downloads for the
  user to apply; status is one cached read-only query with a Verify button.
- **No rundll32 anywhere**; Folder Options/Map/Disconnect go through
  Explorer shell routes; Format is native-dialog shell verb only.
- **Installed-app detection spawns zero processes** (was up to ~30
  `reg.exe`/`where.exe` at idle).
- PowerShell: no `-ExecutionPolicy Bypass`, batched + cached (drive details
  5 min, BitLocker per drive), never on startup/This PC click, never periodic.
- All detached spawns use `windowsHide` except an explicitly requested
  terminal — no conhost storms.
- First-run + About safety note; in-app Bitdefender false-positive report link.
- `…` menu completed to match Explorer: Undo, Connect to a media server
  (opens Windows Network view), Add a network location, Map/Disconnect
  network drive, Select all/none, Properties, Properties (System > About),
  Folder Options, Options.
- No features removed; default-manager remains available via the .reg route.


## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io),
certificate by [SignPath Foundation](https://signpath.org).
See [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md) and
[SECURITY.md](SECURITY.md) for hash verification and antivirus
false-positive reporting.

## Building from a fresh clone

Binary assets (icons/logo) are committed base64-encoded (`*.b64`) because
of connector limitations. Decode them before packaging:

```powershell
Get-ChildItem -Recurse -Filter *.b64 | ForEach-Object {
  $out = $_.FullName -replace '\.b64$',''
  [IO.File]::WriteAllBytes($out, [Convert]::FromBase64String((Get-Content $_.FullName -Raw)))
}
npm ci
npm test
npm run package:win
```
