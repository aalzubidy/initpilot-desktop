# InitPilot Desktop — Electron App over the bash engine

## Context

The InitPilot skill (`skill/`) is a finished, battle-tested VPS deployment engine
(deploy backend/frontend/static apps via Caddy + systemd + GitHub Actions). It was
deliberately refactored into a **pure orchestrator**: a public `bin/` API with a clean
JSON/RESULT contract, designed (per `DEVELOPER.md` §1) so "the same engine [is] reusable
by a future web UI: it would call the identical `bin/` scripts."

The problem with driving it via an AI agent is **non-determinism**. The goal is a
**deterministic orchestrator**: a desktop app that calls the exact same `bin/` scripts
with fixed args, parses their output, and presents a UI — no LLM in the loop. We are
**wrapping the engine, not rewriting it.** The engine's value is the dozens of fixed
SELinux/Caddy/systemd/nvm bugs; reimplementing it would re-open all of them.

### Decisions locked (with the user)
- **Electron desktop app** (not a web app). Local-first — SSH keys/passwords/PATs never
  leave the user's machine. (A hosted web app would make us custodian of every user's VPS
  root access — wrong trust model.) React + JS frontend.
- **Wrap, don't rewrite.** Electron **main** spawns the existing bash `bin/` scripts and
  parses stdout JSON / `*_RESULT` lines. The remote `scripts/` stay bash forever (they run
  on the Linux VPS). Local `bin/`+`lib/` stay bash for v1. **The engine is immutable** —
  the app never edits it (SKILL.md RULE #0 still holds; the app just replaces the agent).
- **Two bash layers, opposite treatment:** remote `scripts/` (run on VPS) and local
  `bin/`+`lib/` (run on user machine). Only the local layer is platform-sensitive.
- **Windows in v1 via WSL2.** WSL2 is real Linux → the engine runs **unchanged** inside it.
  An **execution-backend abstraction** in main has two implementations: `local-bash`
  (macOS/Linux) and `wsl` (Windows via `wsl.exe`). A future `node` backend could replace
  the local layer behind the same seam — out of scope.
- **Secrets = encrypted vault file**, zero dependencies: Node built-in `crypto`
  (scrypt-derived key from a user **master password** + AES-256-GCM). Master password is
  **never stored** — only salt+iv+ciphertext+authTag on disk; a wrong password fails the
  GCM tag. Optional "remember on this device" wraps the derived key with Electron
  `safeStorage`. **No SQLite needed.** SSH private keys are **referenced by path, never
  imported**; only passwords + PATs live in the vault.

---

## Engine contract (the immutable surface — code against this)

Invoke every op with **CWD = a sandbox dir** containing `servers.json` + `deployments.json`
(the engine reads config from `$PWD`).

| Op | Args | Mutating? | Output |
|---|---|---|---|
| `setup` | `<server> [--plan]` (default **apply**) | apply | `PROVISION_RESULT success\|failed` |
| `deploy` | `<app> <server> [--plan\|--apply]` (default **plan**) | `--apply` | JSON (plan) / `DEPLOY_RESULT …` (apply) |
| `health` | `<app> <server>` | no | JSON |
| `discover` | `<server>` | no | JSON |
| `state` | `<server> [<app>]` | no | JSON |
| `dns` | `<app> <server>` | no (offline) | JSON |
| `manage` | `<app> <server> <subcmd> [opts]` | some | JSON / RESULT |
| `github` | `<app> <server> [--plan\|--apply]` (default **plan**) | `--apply` | JSON |

`manage` subcmds: `status`, `logs [--lines N] [--errors-only]` (read-only, JSON);
`restart`/`stop`/`start`/`disable`/`enable` (mutating); `delete --confirm <app>`;
`rollback [<commit>] [--apply] [--confirm <app>]`.

Invariants: query/`--plan` → JSON on **stdout**, progress on **stderr**; apply → RESULT
line + exit 0/1. App/server keys match `^[A-Za-z0-9._-]+$` (mirror this guard in IPC). A
global `flock` mutex (`${XDG_RUNTIME_DIR:-/tmp}/initpilot-ssh/initpilot.lock`) serializes
mutating ops — the app's own queue must keep it from ever being hit in normal use.

Reference files driving the wrapper: [bin/deploy](skill/bin/deploy) (arg shape, defaults,
RESULT line, CWD-relative reads), [bin/manage](skill/bin/manage) (subcmd matrix + confirm),
[lib/lock.sh](skill/lib/lock.sh) (mutex the queue mirrors), [lib/ssh.sh](skill/lib/ssh.sh)
(key_path/password + ControlMaster socket dir — both must live inside the exec env),
[deployments.example.json](skill/deployments.example.json) (authoritative ~25-field schema).

---

## Architecture & structure

Scaffold with **electron-vite** (main/preload/renderer split, JS + JSDoc). State: **Zustand**.
UI: **MUI v7**. Forms: **react-hook-form**. No native modules (built-in `crypto` + `safeStorage`).

**Location:** build into the existing `desktop/` folder in this repo (sibling to `skill/`),
`package.json` name = `initpilot-desktop`. The empty placeholder `backend/`/`frontend/`
folders are vestigial (the abandoned web-app path) and can be removed. The engine is
vendored from `../skill/{bin,lib,scripts}` into `desktop/resources/engine/`.
**Mirror this plan to `desktop/PLAN.md` as the first execution step** (session-loss safety;
plan mode currently blocks writing outside the canonical plan file).

```
desktop/                                     # existing repo folder; package name initpilot-desktop
├─ PLAN.md                                    # this plan, mirrored here on first step
├─ electron-builder.yml
├─ resources/engine/{bin,lib,scripts}      # vendored verbatim copy of ../skill/, never edited
│  └─ ENGINE_VERSION                         # pinned hash; build step syncs from ../skill/
├─ src/main/
│  ├─ engine/{enginePaths,opSpec,runner,outputParser}.js
│  ├─ backends/{ExecutionBackend,LocalBashBackend,WslBackend}.js
│  ├─ vault/{vault,crypto,rememberDevice}.js
│  ├─ workspace/materialize.js              # build + shred temp 0600 configs around a spawn
│  ├─ queue/mutationQueue.js                # in-process FIFO mutex (mirrors flock)
│  ├─ store/configStore.js                  # NON-secret config index (userData/config.json)
│  └─ ipc/handlers.js
├─ src/preload/index.js                     # contextBridge → window.initpilot
└─ src/renderer/src/{App.jsx, api.js, store/, screens/, components/}
```

**Engine location:** vendored into `resources/engine/`, shipped via electron-builder
`extraResources` (NOT in asar — bash must `exec` real files; `bin/` execs `lib/*.sh` as
subprocesses). Scripts compute `SKILL_DIR` from `$0`, so `lib/`+`scripts/` resolve as long
as the tree is intact on disk. Dev override: `INITPILOT_ENGINE_DIR` to run against `skill/`.

### Execution-backend interface (`backends/`)
Single async interface, two impls, runner is backend-agnostic:
`preflight()`, `toExecPath(hostPath)`, `provideFile({content|hostPath, name, mode})`,
`spawn({engineBinPath, args, cwd, env}) → SpawnHandle`.

| Concern | `local-bash` (mac/linux) | `wsl` (windows) |
|---|---|---|
| spawn | `bash <binPath> ...args` | `wsl.exe -d <distro> --cd <wslCwd> -- bash <wslBin> ...args` |
| paths | identity | `wslpath` (cached); everything under WSL-native FS |
| sandbox | `app.getPath('temp')/initpilot/run-<id>` (0700) | dir **inside distro** `~/.initpilot/run/<id>` (0700) — `/mnt/c` can't hold 0600 |
| ssh key | path used as-is | key copied into distro `~/.initpilot/keys/<id>` (0600); that path written into servers.json |
| engine | run in place | **staged once** into `~/.initpilot/engine` (chmod +x, CRLF→LF), version-gated |

**Selector: `process.platform === 'win32' → WslBackend`, else `LocalBashBackend`.** OS is
detected at runtime; **macOS/Linux take the simple `local-bash` path — no WSL, no path
translation, no staging.** Every WSL-specific risk below applies *only* to Windows. The sole
mac/Linux prerequisite is bash 4+ (macOS ships 3.2; engine uses `mapfile` → require Homebrew
bash) — a preflight check, not a risk. `flock` is absent on macOS but the engine degrades
gracefully (warn + proceed).

### opSpec + runner + parser (`engine/`)
- `opSpec.js`: declarative table per op → `argv(params)`, `mutating(params)`, `parse`
  (`json` / `result` / `json-or-result`), `resultLine`. **Single chokepoint** for engine drift.
- `runner.js`: resolve backend+spec → (if mutating) `mutationQueue.acquire()` → `materialize`
  sandbox → `backend.spawn` → stream **stderr** lines as `engine:progress` IPC events; buffer
  **stdout** → on exit parse per spec → emit `engine:done {status, parsed, exitCode}` →
  **always** `cleanup()` sandbox + release queue in `finally`. Cancel = `kill('SIGTERM')`
  (kernel frees flock automatically).
- `outputParser.js`: `json` → `JSON.parse` (on failure return `{parseError, raw}`, never
  throw); `result` → scan for `DEPLOY_RESULT|PROVISION_RESULT (success|failed)` + exit code.

### Vault (`vault/`) + materialization (security core)
`userData/`: `vault.enc` (`{kdf:{salt,N,r,p}, iv, ciphertext, authTag}`), `vault.meta.json`
(`{rememberDevice, wrappedKey?}`), `config.json` (NON-secret index).
- KDF `crypto.scryptSync(pw, salt, 32, {N:2**15,r:8,p:1})`; AES-256-GCM, random 12-byte IV.
- API (main-only): `init/unlock/unlockFromDevice/lock/isUnlocked/get/set/changeMasterPassword/
  setRememberDevice`. Plaintext key held in module memory only; auto-lock on idle/blur.
- **Renderer never receives secret values** — only `hasPassword`/`hasToken` flags; it sends
  intent, reads metadata.
- `materialize.js` per op: fresh 0700 sandbox → build `servers.json`+`deployments.json` from
  `config.json` + `vault.get(...)` (WSL: rewrite `key_path` to staged WSL path) → write 0600
  → return `{cwd, cleanup}`. `cleanup()` overwrites-then-unlinks the JSON + staged key and
  removes the dir (always, in `finally`). Bounds plaintext-on-disk to one op's duration.

### IPC / preload
`contextIsolation:true, nodeIntegration:false, sandbox:true`. `contextBridge` exposes
`window.initpilot` = `{ vault, servers, deployments, ops:{run,cancel}, system:{preflight,
backendInfo}, events:{onProgress,onDone,onQueueState,onVaultLocked} }`. `invoke/handle` for
calls; `on` bridged through `events.*` with unsubscribe fns. Validate every payload
(allowlist op names; app/server key regex) before spawning.

### Renderer screens
1. **Vault gate** — master-password unlock; "remember on this device".
2. **Servers CRUD** — `name/host/port/user/auth`; auth=key→`key_path` (file picker),
   auth=password→masked (→vault).
3. **Deployments CRUD** — schema-driven form (`deploymentSchema.js`: per-field
   `appliesTo:[backend|frontend|static]`), type-conditional sections, repeatable-row editors
   for `env_vars`(KEY=value), `ignore_patterns`, `ci_extra_paths`, `extra_files`
   ({source,destination}); live masked JSON preview.
4. **Deploy flow** — Run Plan → streamed log + `PlanPreview(JSON)` → **Confirm & Apply**
   (delete/rollback require typing the app name, mirroring `--confirm`) → streamed apply →
   success/failed banner → DNS hint + optional CI follow-on.
5. **Dashboard** — per-server `discover`/`state`/`health` cards (read-only, concurrent).
6. **Manage** — status/logs (with `--lines`/`--errors-only`), restart/stop/start/enable/
   disable, delete (type-to-confirm), rollback (plan→pick commit→apply).
7. **DNS** — copyable A/AAAA record. 8. **GitHub CI** — `--plan` preview → apply → PR URL.

Shared components: `OpLogConsole` (subscribes to `onProgress`), `PlanPreview`, `ConfirmDialog`.
The `--plan`→Confirm→`--apply` split maps 1:1 to UI; `queue:state.busy` disables apply buttons.

---

## Packaging / distribution
**electron-builder** (NSIS / dmg / AppImage+deb). Engine via `extraResources` (out of asar,
exec bits preserved). **First-run WSL wizard** (Windows): `wsl.exe -l -v` to confirm a WSL2
distro (else guide `wsl --install`); check in-distro deps (`bash≥4, jq, ssh/scp, curl,
openssl, dig`, `sshpass` if any password server); stage engine into the distro. macOS:
Developer-ID sign + notarize, hardened runtime (warn that system bash is 3.2 — engine uses
`mapfile`, needs bash 4+ via Homebrew). Windows: Authenticode sign the installer.

---

## Build order (riskiest integrations first)
- **M0** electron-vite skeleton + `LocalBashBackend` + `runner` + `outputParser`; prove
  `deploy --plan` (stream stderr, parse JSON) and `--apply` (parse RESULT) against a fixture
  sandbox. *Validates the whole wrap premise.*
- **M1** vault (scrypt+AES-GCM) + `materialize` (0600 build→shred) + `mutationQueue`; secrets
  flow vault→engine, never persist.
- **M2** `WslBackend` — path translation, distro detect, engine+key staging, native-FS
  sandbox; re-run M0 spike through WSL on Windows. *Deepest unknown — do early.*
- **M3** preload/IPC + renderer shell + vault gate + one screen end-to-end (Deploy).
- **M4** Servers/Deployments CRUD + Dashboard (discover/state/health) + DNS.
- **M5** Manage subcommands + GitHub CI.
- **M6** packaging (extraResources, first-run WSL wizard, signing/notarization, ENGINE_VERSION sync).
- **M7** hardening: auto-lock, parser snapshot/fuzz tests, secret-leak audit, preflight remediation.

## Top risks → mitigations
1. **WSL path/perms** (deepest) — never run engine/sandbox/keys/sockets from `/mnt/c`; stage
   into Linux FS with 0600/0700; cache `wslpath`; CRLF→LF; explicit preflight. Tackle in M2.
2. **Native-module packaging** — designed out (built-in `crypto`+`safeStorage`, no SQLite/keytar).
3. **Secret leaks** — secrets only in main memory + transient 0600 files in 0700 dirs;
   renderer gets only `hasX` flags; shred-then-unlink in `finally`; auto-lock; never log
   materialized files (engine puts secrets in files/env, not argv — keep it so).
4. **Output parsing** — driven by `opSpec.parse`; parse failure → `{parseError, raw}` viewer,
   never crash; snapshot-test parser against captured real outputs.
5. **Engine drift** — pin `ENGINE_VERSION`; centralize contract in `opSpec.js` + `materialize.js`;
   startup compares vendored vs `resources/engine/ENGINE_VERSION`; CI contract tests run each
   read-only/`--plan` op against a fixture and assert shape.
6. **Double-mutation** — app `mutationQueue` makes flock unreachable normally; surface
   `queue:state`; treat engine's "another operation is already running" as a friendly error.
7. **Missing local deps** (bash<4, no jq/sshpass/dig) — `backend.preflight()` blocks with a
   remediation list; resolve a usable bash path explicitly (not PATH).

---

## Verification
- **M0 gate:** with a hand-written fixture `servers.json`/`deployments.json` in a sandbox,
  the app spawns `bin/deploy <app> <server> --plan`, streams stderr to a console, and renders
  the parsed JSON; an `--apply` against a throwaway VM yields a parsed `DEPLOY_RESULT success`.
  Compare app-driven output byte-for-byte against running `bin/deploy` manually in that sandbox
  (determinism check — same inputs, same result).
- **Vault:** init→lock→unlock round-trips; wrong master password fails cleanly (GCM tag);
  after an op, grep the temp dir + disk to confirm no plaintext `servers.json`/key remains;
  confirm renderer never receives secret values (inspect IPC payloads).
- **WSL (M2):** on a Windows box with WSL2, run `discover`/`deploy --plan` through `WslBackend`;
  verify key staged at 0600 inside the distro and `ssh` accepts it; verify `/mnt/c` is never
  used for sandbox/keys.
- **Per-op contract tests:** run every read-only op (`health`, `discover`, `state`, `dns`,
  `manage status/logs`) and each `--plan` against a fixture server; assert JSON shape; snapshot
  the parser. Reuse the live test box from project memory for an end-to-end deploy.
- **Packaging:** built artifact launches on clean mac/linux VMs; engine exec bits intact;
  first-run WSL wizard detects a missing distro and guides install.
