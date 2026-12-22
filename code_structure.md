# Code Structure & Development Guidelines

## Architecture Overview
The project is a monorepo consisting of two distinct parts:
1.  **Server (`/server`)**: A Node.js API that handles the platform connections (Twitch, YouTube, TikTok), AI processing, and data persistence.
2.  **Client (`/client`)**: A React Single Page Application (SPA) that acts as the user interface.

## Directory Structure

### Server (`/server`)
```
src/
├── platforms/      # One adapter per chat platform, all implementing ChatPlatform
│   ├── types.ts         # ChatPlatform interface, IncomingMessage, capabilities
│   ├── registry.ts      # The three adapter singletons + connectAll()
│   ├── twitch.ts        # tmi.js chat + Helix bans
│   ├── youtube.ts       # InnerTube chat (youtubei.js) + Data API bans
│   └── tiktok.ts        # tiktok-live-connector, read-only
├── services/
│   ├── chatHub.ts            # Single entry point for messages → history, analysis, SSE fan-out
│   ├── analysisEngine.ts     # AnalysisQueue class: link policy → rules → AI batching, rate limit, routing (injected deps)
│   ├── analysisQueue.ts      # The AnalysisQueue singleton wired to the real stores
│   ├── moderationPipeline.ts # Pure routing: routeVerdict(), FloodBreaker, buildAction()
│   ├── linkDetector.ts       # Pure URL detection + allowlist (no AI)
│   ├── ruleEngine.ts         # Deterministic rules (words / regex / caps / repeat) + validation
│   ├── sanctions.ts          # executeSanction() / revertSanction(): platform call + deletion + status + journal
│   ├── autoExecutor.ts       # Timers for cards with autoExecuteAt (auto mode); autoExecutorInstance.ts wires it
│   ├── backup.ts             # Password-encrypted settings export / import (.twbackup)
│   ├── updateCheck.ts        # GitHub Releases check (daily)
│   ├── updateInstaller.ts    # One-click update state machine (injected deps); updateInstallerInstance.ts wires it
│   ├── updateManifest.ts     # Public key + signature check of update.json
│   ├── updateSource.ts       # Download, hash check, "installed by the setup?" detection, test feed
│   ├── updateHelper.ts       # PowerShell helper: wait for exit → setup → relaunch
│   ├── requestGuard.ts       # Keeps other websites out: host + origin checks, OAuth state
│   ├── lanAddress.ts         # The address behind the QR code
│   ├── shutdown.ts           # The app's only shutdown path (flush, disconnect, exit)
│   ├── authService.ts        # Twitch OAuth
│   ├── googleAuth.ts         # Google OAuth (YouTube Data API)
│   └── ai/                   # AIService (fail-open + lastError), providers (with overrides), promptBuilder
├── store/          # In-memory state, some persisted to JSON
│   ├── actionQueue.ts   # Pending moderation actions (EventEmitter), hold()
│   ├── history.ts       # Chat users, messages and AI notes (users.json) + retention prune
│   ├── banRegistry.ts   # Platform ban ids so bans can be lifted after a restart (bans.json)
│   ├── sanctionLog.ts   # Journal of timeouts / bans / unbans / deletions (sanctions.json, last 1000)
│   ├── settings.ts      # Encrypted app configuration + schema migrations (settings.json)
│   └── types.ts         # Shared domain types
├── scripts/
│   ├── bench_ai.ts      # npm run bench:ai — prompt bench over ../bench/dataset.json
│   └── add_icon.ts      # npm run icon — exe icon
├── test/           # vitest: pure modules + AnalysisQueue / AutoExecutor with fakes
├── paths.ts        # DATA_DIR (%APPDATA%\TwitchWatcher, exe dir with portable.txt, or server root) + legacy file migration
├── version.ts      # APP_VERSION from package.json, compareVersions()
└── server.ts       # Express application & API routes (incl. SSE stream)
```

### Client (`/client`)
```
src/
├── components/
│   ├── ModerationView.tsx  # Split view: LiveChat | action queue
│   ├── LiveChat.tsx        # Merged multi-platform feed with inline flags & quick actions
│   ├── ActionCard.tsx      # The moderation card (countdown + Hold in auto mode)
│   ├── SanctionLog.tsx     # Log tab: journal with Undo
│   ├── RulesEditor.tsx     # Settings → Moderation → Rules
│   ├── BackupPanel.tsx     # Settings → General → Backup (export / import)
│   ├── UpdateBanner.tsx    # Update states: available, downloading, installing, failed, updated
│   ├── PlatformBadge.tsx   # TW / YT / TT badge
│   ├── platforms/          # Twitch/YouTube/TikTok config cards (wizard + settings)
│   ├── Sidebar.tsx         # Desktop nav + MobileNav bottom bar
│   └── ...
├── hooks/useChatStream.ts  # SSE subscription (/api/chat/stream)
├── platformMeta.ts         # Per-platform labels/colors
├── styles/neo.css          # Neo-brutalism variable definitions
├── types.ts                # TypeScript interfaces (hand-synced with the server)
├── App.tsx                 # Main layout & tab logic
└── main.tsx                # Entry point
```

## Guidelines

### TypeScript
- **Strict Typing**: Avoid `any`. Define interfaces in `types.ts` (Client) or `store/types.ts` (Server) for shared data structures, and keep the two in sync.
- **Async/Await**: Use async/await over promises for cleaner readable code.

### State Management
- **Server**: Uses in-memory Singletons (exported instances) for state. The action queue is lost on restart by design; users/notes, settings and ban ids are persisted in `DATA_DIR`. Data must survive updates: never overwrite a file you cannot read, and add a `migrate()` step when the settings shape changes.
- **Client**: Uses React `useState` and `useEffect`.
    - **Push**: chat messages and action-queue changes arrive over Server-Sent Events (`/api/chat/stream`).
    - **Polling**: users and system status are polled every 2 seconds.

### API Standards
- **REST**: Use standard HTTP methods.
    - `GET` for retrieving data.
    - `POST` for modifying state (resolving actions, sending debug messages).
    - `PUT` for settings.
    - `DELETE` for removing resources.
- **Responses**: Always return JSON.
    - Success: `{ success: true, data: ... }`
    - Error: `{ error: "Description" }` (Status 4xx/5xx).
- Users are addressed by their key `platform:userId` (URL-encoded).

### Adding a Platform
1.  Implement `ChatPlatform` in `server/src/platforms/<name>.ts`; publish messages through `chatHub.publish()` and declare honest `capabilities`.
2.  Register it in `platforms/registry.ts`, add its settings shape to `store/settings.ts` and `store/types.ts` (`Platform` union).
3.  Client: add it to `types.ts`, `platformMeta.ts`, and a config card in `components/platforms/PlatformCards.tsx`; wire the card into `SetupPage` and `Settings`.

### Adding Features
1.  **Backend First**: Implement the logic in `server/src/store`, `services` or `platforms`. Pure logic goes in its own module with a test in `server/src/test/`.
2.  **Expose API**: Add a route in `server/src/server.ts`.
3.  **Frontend**: Create a component in `client/src/components` and hook it up in `App.tsx`.
4.  **Changelog**: add a line under `[Unreleased]` in `CHANGELOG.md`.

### Releasing
`npm run release -- <patch|minor|major>` at the root, then `git push origin main --follow-tags`; GitHub Actions builds, smoke-tests and publishes the exe. See `CLAUDE.md` → Releasing.
