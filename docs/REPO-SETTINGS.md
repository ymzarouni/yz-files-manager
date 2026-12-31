# Suggested GitHub repo settings (apply when creating the repo)

- **Name:** `yz-files-manager` (confirmed 2026-12-31; repo and app both YZ Files Manager)
- **Visibility:** Public (required for SignPath Foundation)
- **Description:** Fast, private Windows file manager — dual pane, copy
  queue, duplicates, disk usage, bulk rename, FTP/network/WSL,
  Arabic/English RTL, no telemetry. Portable Electron app.
- **Website:** (none yet — leave blank until a project page exists)
- **Topics:** `file-manager`, `windows`, `electron`, `dual-pane`,
  `portable`, `arabic`, `rtl`, `ftp`, `no-telemetry`, `open-source`
- **Features:** Issues on; Discussions optional; Wiki off (docs live in
  repo); Projects off.
- **README must link** `CODE_SIGNING_POLICY.md` under a "Code signing
  policy" heading and `SECURITY.md` — SignPath checks the project home
  page for the policy and the exact attribution sentence.
- **Branch protection (recommended):** require PR review for `main` once
  there is a second contributor; until then, at minimum do not force-push
  release tags.
- **Secrets/variables (only after SignPath approval):**
  secret `SIGNPATH_API_TOKEN`; variables `SIGNPATH_ORGANIZATION_ID`,
  `SIGNPATH_PROJECT_SLUG`, `SIGNPATH_SIGNING_POLICY_SLUG`.
