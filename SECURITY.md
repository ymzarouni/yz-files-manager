# Security policy

## Verify your download

Every release publishes SHA-256 hashes in `SHA256SUMS.txt`. Before running
YZ Files Manager, verify the package you downloaded matches the published
hash, for example in PowerShell:

```powershell
Get-FileHash .\YZ-Files-Manager-v<version>-win-x64.zip -Algorithm SHA256
```

Only download from this repository's Releases page. Do not download from
third-party "free download" sites.

## Antivirus false positives

YZ Files Manager is a new open-source project; until code signing is in
place, some antivirus products (notably behavior-based protection such as
Bitdefender Advanced Threat Defense) may flag the unsigned executable.
This is a known false-positive issue being addressed through code signing
(see `CODE_SIGNING_POLICY.md`) and vendor false-positive reports.

If your antivirus blocks YZ Files Manager:

1. **Do not disable your antivirus and do not add a broad exception.**
2. Check the SHA-256 of your download against `SHA256SUMS.txt`. If it does
   not match, delete the file — it is not our build.
3. If it matches, submit an incorrect-detection / false-positive report to
   your antivirus vendor with the file hash, and open an issue here with
   the vendor name, exact detection name, and a screenshot. Reports for
   any vendor are welcome, not only Bitdefender.
4. Never run the app from inside an archive's temporary extraction folder
   (e.g. double-clicking the exe inside WinRAR); extract to a normal
   folder first.

## What the app does and does not do

- No telemetry, no accounts, no ads. Nothing is sent anywhere unless you
  connect to a server you added (FTP / network locations).
- No installer, no drivers, no shell replacement. Portable: delete the
  folder to uninstall.
- Helper processes (terminal, PowerShell, system tools) start only when
  you explicitly click those menu items — never in the background.
- FTP is unencrypted; the app warns about this. Use it only on trusted
  networks and never expose port 21 to the internet.

## Reporting a vulnerability

Open a GitHub issue (or a private security advisory if the issue is
sensitive) with steps to reproduce. Please do not include passwords,
private server addresses, or other personal data in reports.
