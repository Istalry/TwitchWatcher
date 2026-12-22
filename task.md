# TwitchWatcher — Project Checklist

Done items are kept as a record of what exists; unchecked items are the roadmap.

## v1 — Twitch auto-moderator (done)
- [x] Node/TypeScript server (Express) + React/Vite dashboard
- [x] Twitch chat via `tmi.js`, ban/timeout via Helix, Twitch OAuth
- [x] Ollama moderation engine (`gemma3:4b`) with Google Gemini as alternative provider
- [x] Persistent user history (`users.json`), pending-action queue, human-in-the-loop resolve API
- [x] Dashboard: Action cards, Chat Users tab with detail view, Settings, Debug tools
- [x] Setup wizard, encrypted `settings.json` (AES-256-GCM, machine-bound), runtime provider switching
- [x] Network access + QR code pairing
- [x] Single-file Windows executable (`pkg`)

## v2 — Multi-platform + moderation tuning (done)
- [x] Platform adapter layer (`server/src/platforms`): Twitch, YouTube (InnerTube read + Data API bans, Google OAuth), TikTok (read-only)
- [x] `chatHub` + SSE stream (`/api/chat/stream`) replacing action polling
- [x] Settings `platforms.{twitch,youtube,tiktok}` with enable flags; migration of v1 `settings.json` / `users.json`
- [x] Wizard: Welcome → Platforms (skippable) → AI; platforms configurable later in Settings with hot reconnect
- [x] Moderation tab: merged live chat | action queue split view, Chat/Queue toggle and bottom nav on phones
- [x] Structured verdicts (category + severity), sensitivity levels, category toggles, hard floor for hate/threat
- [x] Below-threshold notes, repeat escalation, one coalesced card per user, trusted roles skipped, flood breaker
- [x] AI failures surfaced in the Topbar; debounced `users.json` writes; cached Twitch token validation
- [x] Removed false-positive learning loop, `.env` config path and dead scripts
- [x] esbuild bundle → `dist/server.cjs`, `pkg node22-win-x64`, data files next to the exe
- [x] Client tests (vitest + Testing Library): ActionCard, Sidebar, UserList, LiveChat, ModerationView, NetworkQRCode
- [x] Docs: `CLAUDE.md`, README, `project_overview.md`, `code_structure.md`

## Release pipeline (tags + CI) (done)
- [x] **Versioning**: `server/package.json` is the single source (`src/version.ts`, inlined by esbuild); root `package.json` mirrors it; the Sidebar shows the version from `/api/system/info`
- [x] **Tag scheme**: semver tags `vX.Y.Z` (pre-releases `vX.Y.Z-beta.N`); README points to `releases/latest`
- [x] **Release script**: `npm run release -- <patch|minor|major|x.y.z>` bumps, rolls `CHANGELOG.md`, commits and tags (never pushes)
- [x] **CHANGELOG.md** in Keep a Changelog format
- [x] **CI workflow** (`.github/workflows/ci.yml`): client lint + tests + build, server tests + bundle
- [x] **Release workflow** (`.github/workflows/release.yml`, on `v*` tags, `windows-latest`): build → pkg → icon → smoke test of the exe → zip + SHA-256 → GitHub Release with the changelog section (`-beta` = pre-release)
- [x] **Cache**: npm + `~/.pkg-cache`
- [x] **Docs**: README "Updating" section, `CLAUDE.md` "Releasing"
- [ ] Manual, once `v2.0.0` is published: delete the old floating `Release` tag/release on GitHub

## Windows installer (done)
- [x] Inno Setup script `installer/TwitchWatcher.iss`: per-user, no admin, Start menu + optional desktop shortcut, EN/FR, fixed `AppId` for in-place updates
- [x] Running app shut down cleanly through `/api/shutdown` before install / uninstall; uninstall asks before deleting `%APPDATA%\TwitchWatcher` (default keep)
- [x] `build_exe.bat` step 6 (skipped without Inno Setup); release workflow builds + smoke-tests the setup, publishes it with the zip and in `SHA256SUMS.txt`
- [x] Icon injected before `pkg` (cold builds had no icon)
- [ ] Code signing (removes the SmartScreen warning) — needs a certificate

## Update-safe data (done)
- [x] Data files in `%APPDATA%\TwitchWatcher` (packaged); files next to the exe are moved there on first launch; `portable.txt` keeps the old behaviour
- [x] Unreadable `settings.json` is set aside (`.unreadable-<stamp>`) instead of overwritten; `schemaVersion` + `settings.json.bak` on migration
- [x] Update check against GitHub Releases (daily, opt-out in Settings → General) with a Topbar banner; data folder shown in Settings

## Link blocking (done)
- [x] Setting `moderation.links: allow | suppress | ban` + `linkAllowlist` (parent domains cover subdomains); trusted roles exempt
- [x] Deterministic pass (`services/linkDetector.ts`, explicit TLD list, IPv4) before the AI → card `Link: <domain>` (spam, sev 3), no AI call; approval deletes the message and times out (`suppress`) or bans (`ban`) the user — the streamer always confirms
- [x] Obfuscated links (`bit(dot)ly`, `discord . gg`) → prompt clause under spam, with a version-number counter-example
- [x] Settings UI (mode + allowlist), server + client tests

## v2.1 — Rules, auto mode, log, backup (done)
- [x] **Sanction log** (`sanctions.json`, Log tab): every timeout / ban / unban / deletion with source (AI, link, rule, manual) and author (streamer, auto); **Undo** via `platform.unban`
- [x] **Deterministic rules** before the AI: words / regex / caps / repeat, per-rule category, sanction and delete flag; validated server + client; editor in Settings → Moderation
- [x] **Auto mode** (opt-in, rules + links only, never AI): master switch, grace period with countdown, Hold / Dismiss, `AutoExecutor`
- [x] **Shared sanction path** (`services/sanctions.ts`) for approve / manual / auto
- [x] **Retention**: `retentionDays` (90, 0 = never), banned users kept, sweep at startup + daily, Purge now
- [x] **Backup**: `.twbackup` export / import, pbkdf2 + AES-256-GCM, tokens included, restorable elsewhere
- [x] **AI bench**: `npm run bench:ai`, `bench/dataset.json` (EN + FR, `[slur]` placeholders), provider / prompt overrides
- [x] **Server tests** of the pipeline through dependency injection (`AnalysisQueue`, `AutoExecutor`, routing, flood breaker, rules, sanction log, retention, backup)

## v2.3 — One-click updates (done)
- [x] Release workflow signs `update.json` (version, setup, size, SHA-256) with Ed25519 and verifies it against the public key in the source
- [x] **Update and restart**: signature → download → hash → normal shutdown → silent setup → relaunch, failures reported in the dashboard
- [x] Zip, `portable.txt` and development copies offer **View release** only
- [x] Dashboard reconnects and reloads after the restart; no second browser tab
- [x] End-to-end test under a separate identity (`scripts/build-test-update.mjs`)

## Known limitations / ideas
- [ ] The action queue is lost on restart, updates included (the dashboard asks first)
- [ ] `gemma3:4b` reads French idioms literally ("ce son il tue", "la maj 1 . 3" → threat); try a few-shot block per language or a larger default model — measure with `npm run bench:ai --lang fr`
- [ ] Bench: add a `--runs N` option to average out the model's non-determinism
- [ ] Sanction log: filter by source / platform, export as CSV
- [ ] Rules: import / export a rule set separately from the full backup; test a rule against a sample message in the editor
- [ ] Update README screenshots (`resources/*.png`) to the v2 Moderation tab
