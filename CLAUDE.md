# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

TwitchWatcher is a local, human-in-the-loop AI moderation dashboard for live chat on **Twitch, YouTube and TikTok**. A Node/Express server connects to each enabled platform, merges the chats, runs messages through an LLM (Ollama locally or Google Gemini), and queues flagged messages for a human to approve (timeout/ban via the platform API) or dismiss. A React/Vite SPA is the dashboard. Everything runs on the streamer's machine; the release artifact is a single Windows `.exe`.

## Repository layout

Two independent npm projects with **no workspaces** — the root `package.json` is a stub. Run `npm install` separately in `client/` and `server/`. Node **≥ 20** (tiktok-live-connector requires it).

- `server/` — Express API + platform adapters + AI pipeline. TypeScript compiled as CommonJS (`module: node16`), run with `ts-node` in dev, bundled with esbuild for release.
- `client/` — React 19 + Vite 7 + Tailwind v4 SPA. ESM.
- `*.bat` at root — Windows setup/run/build scripts.
- `project_overview.md`, `code_structure.md`, `design_guidelines.md` — design docs. `design_guidelines.md` has the color palette / typography rules for UI work. `implementation_plan.md` is historical and stale; `task.md` is the project checklist / roadmap. `CHANGELOG.md` is Keep-a-Changelog; new work goes under `[Unreleased]`.
- `scripts/release.mjs` (bump + changelog + tag), `scripts/changelog-section.mjs` (release body), `scripts/update-manifest.mjs` (sign / verify the update), `scripts/build-test-update.mjs` (end-to-end update test), `.github/workflows/{ci,release}.yml`.
- `.claude/launch.json` — `server` and `client` dev-server configs for the Claude browser preview.

## Commands

### Client (`cd client`)
```bash
npm run dev          # Vite dev server on http://localhost:5173 (--host for LAN access); proxies /api and /auth to :3000
npm run build        # tsc -b && vite build → client/dist
npm run lint         # eslint . (clean)
npm test             # vitest in watch mode
npx vitest run       # single run of all tests
npx vitest run src/test/LiveChat.test.tsx   # single test file
```

### Server (`cd server`)
```bash
npm run dev                    # ts-node src/server.ts → http://localhost:3000 (auto-opens a browser)
npm run dev -- --no-browser    # same without opening a browser (also: NO_BROWSER=1); start_app.bat uses this
npm run typecheck              # tsc --noEmit
npm test                       # vitest run — tests in src/test/ (pure modules + the pipeline through dependency injection)
npx vitest run src/test/ruleEngine.test.ts   # single test file
npm run bench:ai -- --lang fr  # AI prompt bench against bench/dataset.json (see "AI bench")
npm run build                  # typecheck + esbuild bundle → dist/server.cjs (single CJS file)
npm run package                # pkg dist/server.cjs → dist/TwitchWatcher.exe (needs server/public, see build_exe.bat)
npm run icon                   # replace the exe icon with client/public/logo.png (after package)
npm start                      # node dist/server.cjs
```
`DEBUG_AI=1` prints every prompt and raw model response. `NO_UPDATE_CHECK=1` skips the GitHub release check. Server tests must not import the singleton *instances*: the classes (`AnalysisQueue`, `AutoExecutor`, `SanctionLog`, `ActionQueue`, `FloodBreaker`) take their dependencies in the constructor and the `*Instance.ts` / singleton modules wire them up (`settingsStore` is the one exception, and only because `settings.ts` also exports the pure `migrate`/`withDefaults`). `src/scripts/test_encryption.ts` is a manual script.

### Root batch scripts (Windows)
- `setup.bat` — pulls `gemma3:4b` via Ollama (non-fatal), `npm install` in server and client. All credentials are entered in the in-app wizard.
- `start_app.bat` — server dev (`--no-browser`) + client dev in two terminals, opens `:5173`.
- `build_exe.bat` — `client build` → copy `client/dist` → `server/public` → `server build` → `server icon` → `server package` → `server/dist/TwitchWatcher.exe`, then `installer/TwitchWatcher.iss` → `server/dist/TwitchWatcher-vX.Y.Z-setup.exe` when Inno Setup 6 is installed (skipped otherwise; `winget install JRSoftware.InnoSetup`).

## Two run modes

1. **Packaged / from `server/public`**: the server serves the built client and the SPA calls relative `/api/...` on the same origin. `server/public` is created by `build_exe.bat` (or copy `client/dist` there by hand).
2. **Dev**: Vite on `:5173` proxies `/api` and `/auth` to `:3000` (`client/vite.config.ts`). Hitting `:3000` directly without a `server/public` returns a plain-text hint instead of a crash.

## Server architecture

### Module-level singletons with import side effects
Every store and service exports a ready-made instance (`settingsStore`, `historyStore`, `banRegistry`, `sanctionLog`, `actionQueue`, `chatHub`, `analysisQueue`, `autoExecutor`, `aiService`, `authService`, `googleAuth`, `platformRegistry`). Importing has side effects: `settingsStore` reads and decrypts `settings.json`, `historyStore` reads `users.json` and registers `SIGINT`/`beforeExit` flush hooks, `analysisQueue` starts a 500 ms `setInterval`, `autoExecutor` subscribes to `actionQueue`. The logic lives in classes with injected dependencies (`services/analysisEngine.ts`, `services/autoExecutor.ts`, `store/sanctionLog.ts`, …); `services/analysisQueue.ts` / `autoExecutorInstance.ts` only build the singletons. Tests import the classes, never the instances.

### Data files
`settings.json`, `users.json`, `bans.json` and `sanctions.json` live in `DATA_DIR` (`src/paths.ts`): under `pkg` that is `%APPDATA%\TwitchWatcher` (or the exe folder when a `portable.txt` sits next to the exe), otherwise the server package root (found by walking up to `package.json`, so it works for ts-node, `tsc` output and the esbuild bundle). All are gitignored. `users.json`/`bans.json`/`sanctions.json` writes are debounced (1 s) and flushed on shutdown. `users.json` is pruned at startup and daily (`retentionDays`, default 90, 0 = never; banned users are kept — `staleUserKeys()` in `store/history.ts`).

**Updates must never lose user data.** `paths.ts` moves any data file found next to the exe into `DATA_DIR` on first launch (`migrateLegacyDataFiles`, never overwriting). `settingsStore.load()` never clobbers a file it cannot read: it is renamed `settings.json.unreadable-<stamp>` and defaults are used; a schema migration (`schemaVersion`, `migrate()`) writes `settings.json.bak` first. When you change the settings shape, bump `SETTINGS_SCHEMA_VERSION`, add a step to `migrate()` and a case to `src/test/settingsMigrate.test.ts`.

### Settings are the single source of truth
`src/store/settings.ts` owns all config: `platforms.{twitch,youtube,tiktok}` (each with `enabled` + credentials/tokens), `moderation` (sensitivity, category toggles, skipTrustedRoles, `links` policy + `linkAllowlist` + `linksAuto`, `rules: Rule[]`, `autoEnabled`, `autoGraceSeconds`), `ai`, `aiLanguage`, `defaultTimeoutDuration`, `retentionDays`, `checkForUpdates`, `isSetupComplete`, `schemaVersion`. `services/backup.ts` exports/imports the whole object (tokens included) as a password-encrypted `.twbackup` (pbkdf2 + AES-256-GCM) that, unlike `settings.json`, is not bound to the machine; import goes through `migrate()` + `withDefaults()` then `settingsStore.replace()`. Persisted AES-256-GCM with a key derived from `hostname + OS username`; decrypt failure resets to defaults. `load()` migrates the pre-2.0 Twitch-only layout (`{ twitch: {...} }` → `platforms.twitch`) and fills missing keys from defaults. Setup can complete with **zero** platforms enabled; platforms are added later in Settings, and `PUT /api/settings` reconnects any platform whose config changed.

### Platform adapters (`src/platforms/`)
`types.ts` defines `ChatPlatform` (`connect/disconnect/status/ban/timeout/unban/deleteMessage` + `capabilities`) and `IncomingMessage`. Twitch deletes via Helix `DELETE /moderation/chat` (scope `moderator:manage:chat_messages`), YouTube via `liveChatMessages.delete` with the InnerTube message id — both best effort, since a timeout/ban already purges the user's recent chat on those platforms. `registry.ts` holds the three singletons and `connectAll()`; each adapter no-ops (and disconnects) when its `enabled` flag is off, and retries every 60 s when the channel isn't live.
- `twitch.ts` — tmi.js for chat, Helix `/moderation/bans` for actions (needs both `moderatorId` = token owner and `broadcasterId`). `authService.getToken()` caches `/oauth2/validate` for 5 min; a Helix 401 invalidates and retries once.
- `youtube.ts` — reads chat via **InnerTube** (`youtubei.js`, no key/quota) after resolving the channel's `/live` URL (or `videoIdOverride`); moderates via the **Data API** `liveChatBans` with a Google OAuth token (`services/googleAuth.ts`, scope `youtube.force-ssl`). The Data API can only delete a ban by the id it returned, so ids are persisted in `store/banRegistry.ts` (`bans.json`); `unban` still fails for bans made outside the app. Custom emoji runs render as `:shortcut:`.
- `tiktok.ts` — `tiktok-live-connector` by username; **read-only** (`capabilities` all false). Chat payload fields: `user.id`, `user.displayId`, `user.nickname`, `content`, `common.msgId`.

Both `youtubei.js` and `tiktok-live-connector` are **ESM-only**; the adapters load them with a real dynamic `import()` (preserved by `module: node16`) and use `import('x', { with: { 'resolution-mode': 'import' } })` for types. Don't convert those to static imports.

### Moderation pipeline
```
platform adapter → chatHub.publish(IncomingMessage)
  → historyStore.addMessage (per-user, keyed `${platform}:${userId}`, last 50)
  → analysisQueue.add        (AnalysisQueue in services/analysisEngine.ts; skips broadcaster/moderator roles when skipTrustedRoles)
      1. link policy `suppress`/`ban`: services/linkDetector.ts (regex, explicit TLD list, allowlist) → card
         "Link: <domain>" (spam, sev 3, source 'link', suggestedAction timeout/ban, deleteMessages) — NO AI call; return
      2. rules: services/ruleEngine.ts evaluateRules() — first enabled match (words / regex / caps / repeat)
         → card "Rule: <name>" (rule.category, sev 3, source 'rule', rule.action, rule.deleteMessage) — NO AI call; return
      3. otherwise batch for the AI
  → 500 ms tick, ≥2 s between AI calls, one user per tick, messages joined with " . "
  → aiService.analyzeMessage → OllamaProvider | GoogleProvider → promptBuilder → JSON verdict
      {flagged, category, severity 1-5, reason, suggestedAction}; normalizeVerdict() in aiService
  → routeVerdict() (services/moderationPipeline.ts, pure):
      hard floor (sev 5, or hate/threat at sev ≥4)            → queue, always
      category disabled                                        → note
      sev ≥ effectiveMinSeverity (lenient 4 / balanced 3 / strict 2, +1 while FloodBreaker is on) → queue
      near-miss + ≥2 near-miss notes in 10 min (or ≥3 total)   → queue, reason prefixed "Repeated:"
      otherwise                                                → historyStore.addNote (amber dot in UI)
  → actionQueue.addOrAppend (one pending card per user; keeps last 8 messages / 3 reasons; never restarts a countdown)
      link/rule cards get autoExecuteAt = now + autoGraceSeconds when moderation.autoEnabled && (linksAuto | rule.auto)
  → SSE `/api/chat/stream` pushes `message` and `action` events to the dashboard
  → services/autoExecutor.ts: timer per card with autoExecuteAt → executeSanction(by: 'auto') → resolve;
      POST /api/actions/:id/hold clears autoExecuteAt (card stays); a failed auto sanction also holds the card
  → POST /api/actions/:id/resolve → services/sanctions.ts executeSanction() | discarded
      executeSanction: platform.ban/timeout (resolved only after the call succeeds) + platform.deleteMessage(id)
      for each messageId when deleteMessages (best effort) + historyStore.updateUserStatus + sanctionLog entry
      (sanctions.json: action, source ai|link|rule|manual, by streamer|auto, message snippets)
  → POST /api/sanctions/:id/revert → revertSanction(): platform.unban, entry marked reverted, 'unban' entry logged
```
Things that are easy to get wrong:
- **Providers throw; `AIService` fails open** (`flagged:false`) and records `lastError`, surfaced in `/api/status.ai` and the Topbar (amber pill). Don't swallow errors inside a provider.
- **Flood breaker**: rolling window of 50 verdicts; >50 % flagged raises the threshold by 1 until <30 %. Stats are in `/api/status.ai` (`flagRate`, `floodActive`).
- The prompt (`promptBuilder.ts`) is tuned for small models: it lists explicit "ARE / are NOT violations" examples. `gemma3:4b` still over-weights repetition and the literal word "hate"; adjust examples rather than adding more CRITICAL-style instructions, which made it paranoid. When the link policy is not `allow`, the prompt also tells the model that deliberately obfuscated links (`bit(dot)ly`, `discord . gg`) are spam — the regex only catches real URLs.
- Dismiss writes nothing anywhere (the old false-positive store is gone). Approving, auto-executing and the manual `/moderate` route all go through `executeSanction()` — don't call `platform.ban/timeout` from a route directly, or the Log tab and user status drift.
- **Auto mode never touches AI verdicts.** Only `source: 'link'` / `'rule'` cards get an `autoExecuteAt`; keep it that way, the streamer relies on it.
- Rules are validated on both sides (`validateRule()` in `ruleEngine.ts`; `PUT /api/settings` answers 400 for a bad regex). `words` and `repeat` compare after `normalizeText()` (lower-case, accents stripped); `repeat` needs the user's recent messages, which `AnalysisQueue` fetches from `historyStore` minus the current one.

### AI bench
`npm run bench:ai` (`src/scripts/bench_ai.ts`) runs `bench/dataset.json` — 82 labelled messages, English + French, `[slur]` placeholders instead of real slurs — through a provider and prints precision / recall / F1 for "would produce a card" (it applies `routeVerdict()` like the live pipeline), the per-language breakdown, the false positives / negatives with the model's reason, category accuracy and latency; results go to `bench/results/` (gitignored). `--provider`, `--model`, `--api-key`, `--sensitivity`, `--lang`, `--limit` override the saved settings through `ProviderOverrides` / `PromptOptions` without writing anything. Run it before and after touching `promptBuilder.ts`. Baseline `gemma3:4b`, balanced: EN 100 % F1, FR ≈ 93 % (it reads "ce son il tue" and "la maj 1 . 3" as threats).

### Version, update check and one-click update
`src/version.ts` reads `server/package.json` (`require`, inlined by esbuild) — the only place the version lives; root `package.json` mirrors it for `npm run release`. `services/updateCheck.ts` asks the GitHub Releases API 10 s after start and daily, compares with `compareVersions()`. `/api/system/info` exposes `{ version, dataDir, bootId, update, canInstallUpdate, updateState }`; the SSE stream pushes the same object as an `update` event on every connection and change.

```
POST /api/system/update (no parameters; services/requestGuard.ts)
  → UpdateInstaller (services/updateInstaller.ts): the version the last check found, never one from the request
  → update.json + update.json.sig of that release → verifyManifest() (services/updateManifest.ts)
  → download to DATA_DIR/updates, SHA-256 of the file on disk = signed hash (services/updateSource.ts)
  → launchHelper() (services/updateHelper.ts): a .ps1 on disk; the app stays up until the helper reports itself
  → shutdown() (services/shutdown.ts, shared with /api/shutdown), which writes the "go" file last
  → helper: wait for the PID, run the setup silently, write result.json, start the app again even after a failure
  → next start: result.json becomes updateState `updated` or `failed`
```
- **`canInstallUpdate`** is true only when our installer's uninstall entry (HKCU, by AppId) names the exe's own folder, the folder is writable and there is no `portable.txt`. Everything else gets "View release".
- **`UPDATE_PUBLIC_KEY`** (`updateManifest.ts`) is what installed copies trust. Change it only in a release signed with the old key. The private key is the `UPDATE_SIGNING_KEY` Actions secret, with a backup outside the repo; losing it means no installed copy can update itself again.
- **`PKG_EXECPATH`**: pkg adds it to every child process, and an exe that inherits its own path there runs its first switch as a script and dies. The helper clears it before the relaunch.
- **`isDashboardRequest()`** is stricter than the guard every route has (see "Access control"): the request must carry an `Origin` equal to the host.
- **`--updated`** is added on relaunch: the server waits 15 s for the open page before opening a browser tab.
- Client: `hooks/useAppUpdate.ts` reloads the page when `bootId` changes after an install, or when the version changes; `updateNotice.ts` picks the one message `UpdateBanner.tsx` shows. `index.html` is served `no-store` so the reload gets the new build.

#### Testing an update
Uses a test identity (own AppId, folders and port 3999), so a real install is safe. Needs Inno Setup 6 and a fresh `client/dist`.
1. Set `UPDATE_SIGNING_KEY` to the private key's PEM text, then `node scripts/build-test-update.mjs 9.0.0 9.0.1 <empty folder outside the repo>`.
2. Serve `<folder>/feed` on `127.0.0.1` with any static server, and install `<folder>/9.0.0/…-setup.exe` silently.
3. Start the installed exe with `PORT=3999` and `--update-feed=http://127.0.0.1:<port>` (only loopback `http://` is accepted, and the signature is still checked).
4. Click **Update and restart**. Then replace `update.json.sig` with a throwaway key's signature: the update must be refused with nothing downloaded.
5. Uninstall the test app and delete `%APPDATA%\TwitchWatcher Update Test`.

### Access control (`services/requestGuard.ts`)
There is no login and the server listens on every interface, because phones use the dashboard through the QR code. Two middlewares at the top of `server.ts` keep other websites out; there is no CORS policy, so never add the `cors` package back:
- **Host** (every route): an IP address, `localhost`, or this PC's name, alone or with a local ending such as `.local`, `.lan` or `*.ts.net`. This blocks DNS rebinding.
- **Origin** (`/api`): when present, it must equal the host. Without it, only `Sec-Fetch-Site: cross-site | same-site` is refused. **Never require either header on reads**: phones on plain-http addresses send neither, nor do the installer and `smoke-test.ps1`.
- `/auth/*/callback` must return `OAUTH_STATE`, a per-run secret sent to Twitch and Google.
- The Vite proxy needs `changeOrigin: false` written out: the string shorthand turns it on, and every write from the dev page gets a 403.
- `services/lanAddress.ts` picks the QR code's address: it skips unconnected adapters (169.254.x.x) and VPN tunnels (/32 netmask).

### API conventions
All routes in `src/server.ts` under `/api/*` plus `/auth/{twitch,youtube}[/callback]`. JSON responses `{ success: true, ... }` or `{ error }`. Users are addressed by URL-encoded key `platform:userId`. `POST /api/setup` and `PUT /api/settings` return `nextAuthUrl` when an enabled platform still needs OAuth; the callbacks chain Twitch → YouTube → `/`. `/api/debug/message` and `/api/debug/flag` take a `platform` and go through the real pipeline (debug flags use role `broadcaster` so the AI doesn't double-flag them). Other routes worth knowing: `GET /api/system/info` (version, data dir, update state), `POST /api/system/update` (dashboard only), `GET /api/sanctions?limit=` + `POST /api/sanctions/:id/revert`, `POST /api/actions/:id/hold`, `POST /api/users/prune`, `POST /api/settings/export` (returns the `.twbackup` as an attachment) + `POST /api/settings/import { password, data }` (replaces settings, reconnects platforms, returns `nextAuthUrl`). `/api/status` carries `sanctions.today` and `auto { enabled, scheduled }`.

## Client architecture

- No router. `App.tsx` holds `activeTab` (`moderation | users | log | debug | settings`) and fetched state; it polls `/api/users` + `/api/status` + `/api/actions` every 2 s and subscribes to the SSE stream through `hooks/useChatStream.ts` (chat messages + instant action-queue updates + update state). `SetupPage` renders until `/api/setup/status` says complete.
- `components/ModerationView.tsx` is the split view (`LiveChat` | queue of `ActionCard`s); below `lg` it becomes a Chat/Queue toggle. `Sidebar` is hidden below `md`; `MobileNav` (same file) is the bottom tab bar.
- `components/platforms/PlatformCards.tsx` — the Twitch/YouTube/TikTok cards used by both the wizard (`mode="setup"`) and Settings (`mode="settings"`, adds status + Connect/Re-authenticate links).
- `platformMeta.ts` holds per-platform label/colors (kept out of `PlatformBadge.tsx` for react-refresh lint). Moderation buttons everywhere are gated on `status.platforms[p].capabilities`.
- `components/SanctionLog.tsx` (Log tab, polls `/api/sanctions` every 5 s while visible), `RulesEditor.tsx` (list + inline form, mirrors the server validation), `BackupPanel.tsx` (export/import with `prompt()`/`confirm()`), `ActionCard.tsx` (`useCountdown` for `autoExecuteAt`, Hold button, link/rule note).
- **Types are duplicated by hand** between `server/src/store/types.ts` + `settings.ts` (+ `Rule` in `services/ruleEngine.ts`) and `client/src/types.ts`. Change both.
- Tailwind v4 via `@tailwindcss/postcss`; `tailwind.config.js` adds `primary`, `danger`, `dim`, `dark` colors and `font-inter`. Follow `design_guidelines.md` for new UI.

### Tests
Vitest + jsdom + Testing Library, `globals: true`; `src/test/setup.ts` imports jest-dom and stubs `EventSource`. Tests live in `client/src/test/` with shared builders in `fixtures.ts` (`makeMessage`, `makeAction`, `makeUser`, `platformsAllEnabled`). Components that fetch on mount need `vi.stubGlobal('fetch', ...)` — see `Sidebar.test.tsx`.

## Release build notes
`server/bundle.mjs` (esbuild) flattens the server and the ESM deps into `dist/server.cjs` (defines `import.meta.url` for youtubei.js, externals `bufferutil`/`utf-8-validate`). `npm run package` uses `@yao-pkg/pkg` with target `node22-win-x64` — Node 20 has no prebuilt pkg binary and would try to compile Node from source. `pkg` warnings about `xdg-open` and a dynamic `require` are benign. `npm run icon` patches pkg's **cached base binary** (patching the finished exe corrupts its payload), so it must run **before** `npm run package`; it also writes `dist/TwitchWatcher.ico` for the installer.

### Installer
`installer/TwitchWatcher.iss` (Inno Setup 6, `iscc /DAppVersion=x.y.z installer/TwitchWatcher.iss`, paths relative to the repo root): per-user (`PrivilegesRequired=lowest`, `%LOCALAPPDATA%\Programs\TwitchWatcher`), English + French. **Never change `AppId`** — it is what makes a newer setup update the existing install. `[Code]` calls `GET /api/system/info` then `POST /api/shutdown` on `127.0.0.1:3000` before installing/uninstalling so a running app flushes its stores and releases the exe. The uninstaller asks before deleting `%APPDATA%\TwitchWatcher` (default No, silent = keep). Installing never writes user data. `scripts/smoke-test.ps1 -Exe … -ExpectedVersion …` is the shared start/version/shutdown check. From Git Bash, run ISCC with `MSYS_NO_PATHCONV=1` or its `/D…` switches are mangled into paths.

### Releasing
1. Put the notes under `[Unreleased]` in `CHANGELOG.md`.
2. `npm run release -- patch|minor|major|x.y.z[-beta.N]` (root): refuses a dirty tree or a branch other than `main`, bumps both `package.json`, rolls the changelog, commits `chore(release): vX.Y.Z` and creates the annotated tag. It never pushes.
3. `git push origin main --follow-tags`. `ci.yml` runs on every push/PR; `release.yml` runs on `v*` tags on `windows-latest`: checks the tag matches the package version, builds client + server, injects the icon then packages the exe, **smoke-tests the exe** with `scripts/smoke-test.ps1` (`NO_BROWSER=1`, polls `/api/setup/status`, checks `/api/system/info.version`, `POST /api/shutdown`), builds the installer and smoke-tests it (silent install with `/CURRENTUSER`, run, silent uninstall, user data must survive), zips `TwitchWatcher.exe` + README + LICENSE + CHANGELOG, writes `SHA256SUMS.txt` for the zip and the setup, signs `update.json` with the `UPDATE_SIGNING_KEY` secret and verifies it (`scripts/update-manifest.mjs`; the workflow fails early without the right key), and publishes the GitHub Release with the changelog section as body (`-beta` tags → pre-release). A release without `update.json` and `update.json.sig` cannot be installed from the dashboard. Both lockfiles must stay committed (`npm ci`).
