# YZ Files Manager — public repo + SignPath signing checklist

Prepared 2026-12-30. Nothing is published yet; this bundle is the overlay
to add to the repo root. Eligibility verified against the official
SignPath Foundation terms: https://signpath.org/terms.html
(checked 2026-12-30). Trusted-build docs:
https://docs.signpath.io/trusted-build-systems/github

## Eligibility vs official terms (signpath.org/terms.html)

Already met:
- ✅ OSI-approved license, no commercial dual-licensing — MIT (`LICENSE`)
- ✅ No malware / no hacking tools / no proprietary components
  (Electron + npm deps are open source; system libraries excepted)
- ✅ Actively maintained, documented (README describes functionality)
- ✅ Privacy: no telemetry; privacy statement in CODE_SIGNING_POLICY.md
- ✅ Own project, own binaries, built verifiably from public source in CI
  (`.github/workflows/build-windows.yml`)
- ✅ Code signing policy page with exact attribution sentence and roles

Not yet met / gaps:
- ❌ **Public repository** — does not exist yet (step 1 below)
- ❌ **Already released in the form to be signed** — terms require the
  project to already be released as the portable zip before signing
  (step 3)
- ❓ **MFA for every team member** on GitHub and SignPath — user must
  confirm/enable (step 2)
- ⚠️ **Verifiable reputation** — terms: "we cannot sign binaries based on
  source code that nobody knows… we require a certain verifiable
  reputation" for executable programs, and acceptance is discretionary
  with no right to a certificate. A brand-new repo is the main risk:
  publish early, get real downloads/stars/issues history, then apply.
  Fallbacks if declined/deferred: paid OV certificate, Microsoft Store.
- ⚠️ **Metadata enforcement** — signed binaries must have product name
  "YZ Files Manager" and one product version per build.
  `scripts/package-win.js` hardcodes `appVersion` (0.4.5 at prep time);
  keep it in step with `package.json` every release or read it from
  package.json. (v0.4.6 build agent: confirm both say 0.4.6.)

## Step-by-step

### 1. Create the public repo (user confirms name first)
- [x] Confirm repo name `yz-files-manager` under `ymzarouni`
- [ ] Create **public** repo, no auto README/license (source has them)
- [ ] Apply description/topics from `docs/REPO-SETTINGS.md`

### 2. User account security
- [ ] Enable **GitHub MFA** (Settings → Password and authentication)
- [ ] Later: enable MFA on the SignPath account too

### 3. Push source + first release (parent agent can do after name confirm)
- [ ] Copy overlay files into repo root: `.github/workflows/`,
      `CODE_SIGNING_POLICY.md`, `SECURITY.md`, `.gitignore`
      (merge with existing `.gitignore`: node_modules/, dist/, *.zip)
- [ ] Add "Code signing policy" section/link in README home page
- [ ] Push source only — see exclusions below; verify `git status`
      contains no node_modules/dist/archives/secrets before first push
- [ ] Confirm CI green on windows-latest (tests + package + hashes)
- [ ] Tag `v0.4.6`, publish GitHub Release with portable **zip** (+
      tar.xz + SHA256SUMS.txt), notes from
      `docs/RELEASE-NOTES-v0.4.6-DRAFT.md` (fill SHA placeholders)

### 4. Apply to SignPath Foundation
- [ ] Install the SignPath GitHub App on the repo when prompted
- [ ] Apply via https://signpath.org (Open Source / Foundation) with:
      repo URL, release URL, MIT license, project description,
      CODE_SIGNING_POLICY.md link, roles (@ymzarouni all roles)
- [ ] Expect reputation review; if deferred, keep releasing publicly
      and re-apply with download history

### 5. Configure SignPath after approval
- [ ] Create SignPath project + signing policy; link GitHub.com trusted
      build system to this repo/workflow
- [ ] Artifact configuration: `<zip-file>` root signing
      `YZ-Files-Manager-win32-x64/YZ-Files-Manager.exe`, product name
      "YZ Files Manager", product version enforced = release version
- [ ] Set repo secret `SIGNPATH_API_TOKEN` and variables
      `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG`,
      `SIGNPATH_SIGNING_POLICY_SLUG` (workflow signing steps then
      activate automatically; they are skipped until then)

### 6. First signed build + verification
- [ ] Run workflow on a release tag; manually approve signing request
      in SignPath (required for every release)
- [ ] Verify on Windows:
      `Get-AuthenticodeSignature .\YZ-Files-Manager.exe`
      (Status Valid, signer SignPath Foundation)
- [ ] Publish signed zip as the release asset; update release notes
      (remove unsigned warning once signed builds are the norm)

### 7. Vendor false-positive follow-through
- [ ] Submit signed build + hashes to Bitdefender (reply to the
      2026-12-27 Incorrect Detection report) and check VirusTotal;
      file FP reports with any other vendor that flags it
- [ ] Keep SECURITY.md guidance: verify hashes, never disable AV,
      never add broad exceptions

## Must NOT be pushed (audit 2026-12-30, source tree read-only)

Exclude via `.gitignore` (draft in this bundle):
`node_modules/` (297 MB), `dist/` (272 MB), `*.zip`, `*.tar.xz`,
`SHA256SUMS*.txt`, `.env*`, `*.pem`, `*.key`, `*.keystore`, `*.pfx`,
`credentials*`, `*secret*`, `settings.json`, `*.log`.

Audit result: grep of `~/workspace/yz-files` (excluding node_modules/dist)
found **zero personal IPs** (no 192.168/10/172.16-31/100.64-127 hits) and
**no credentials** (only UI labels "Password"/"كلمة المرور" and a generic
"My NAS" placeholder). No .env/keystore/pem files present. Source is
clean to publish as-is once v0.4.6 lands; re-run the grep on the final
v0.4.6 tree before pushing.
