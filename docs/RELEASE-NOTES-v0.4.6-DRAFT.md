# YZ Files Manager v0.4.6 — first public beta (unsigned)

Fast, private Windows file manager. Portable, no installer, no telemetry,
Arabic/English with RTL, custom themes.

> ⚠️ **Unsigned beta — please read.** This build is not code-signed yet
> (SignPath Foundation application in progress; see Code signing policy).
> Windows SmartScreen will warn, and some antivirus products — notably
> Bitdefender Advanced Threat Defense — may quarantine the executable as a
> false positive. Verify the SHA-256 below, scan the package, extract to a
> normal folder (never run from inside WinRAR's temp folder), and if your
> antivirus blocks it, do **not** disable it or add a broad exception —
> submit a false-positive report to the vendor and tell us in an issue
> (see SECURITY.md).

## Highlights

- Dual pane + tabs, virtualized listing, Explorer-style command bar and
  right-click menus with detected apps
- Power Tools: Smart Copy Queue (pause/verify/ETA), Duplicate Finder,
  Disk Usage, Bulk Rename
- This PC, Quick access, generic user-added network/FTP locations,
  generic Linux/WSL sidebar
- ZIP browse/extract/create, preview pane (incl. PSD info), Properties
- Custom themes, customizable keyboard shortcuts, Arabic/English RTL
- Zero background helper processes; terminal/system tools only on click

## Download

- `YZ-Files-Manager-v0.4.6-win-x64.zip` — portable, extract and run
  `YZ-Files-Manager.exe`
- `YZ-Files-Manager-v0.4.6-win-x64.tar.xz` — same build, smaller download
- `SHA256SUMS.txt` — verify before running

SHA-256 (zip): `620fbc3362f232e7ca2151973460bde943163fac820a5755b02923e8b701e666`
SHA-256 (tar.xz): `a6d02ecc91c80f8bc476038c70a4e93ecdd48424f22aa362107d8a0fee9d449b`
SHA-256 (source zip): `f1dd35e4261efa3d4d041672d0065faff3ee91d3474956054c5b30e32dd9b5e4`

Note: hashes above are for the locally built v0.4.6 packages. CI-built
release assets carry their own `SHA256SUMS.txt` — always verify against
the sums file attached to the release you downloaded.

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io),
certificate by [SignPath Foundation](https://signpath.org).
See [CODE_SIGNING_POLICY.md](../CODE_SIGNING_POLICY.md).
