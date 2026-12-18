<div align="center">
  <img src="icon.svg" width="72" height="72" alt="dsh-plugin-notify icon" />
  <h1>dsh-plugin-notify</h1>
  <p><strong>Lightweight desktop notifications and sound alerts for DeepSeek Harness (DSH)</strong></p>
  <p>Four-state alerts · Native Windows &amp; macOS notifications · Local alerts for ds-harness-remote · Web Audio chimes · Zero external dependencies</p>
  <p><a href="README.md">简体中文</a> &nbsp;|&nbsp; <strong>English</strong></p>
</div>

---

## Preview

### Native Windows Always-on-Top Toasts (Dark & Light Themes)

Built on a 32-bit per-pixel alpha layered window with ClearType text rendering, always-on-top display (including over fullscreen video/games), color-coded status badges, multi-toast stacking, and a top summary clear bar. Click any notification to bring DeepSeek Harness to the foreground and jump straight to that session.

| Dark Theme | Light Theme |
| :---: | :---: |
| ![Dark theme four-state native toast notifications](docs/screenshots/toast-dark.png) | ![Light theme four-state native toast notifications](docs/screenshots/toast-light.png) |

### Settings Page (Settings > Notifications)

Styled with DeepSeek Harness native theme tokens, offering behavior toggles, a chime volume slider, live four-state preview buttons, and one-click dismissal.

<div align="center">
  <img src="docs/screenshots/settings-notify.png" width="680" alt="DeepSeek Harness Settings > Notifications page" />
</div>

---

## Key Features

### 1. Four-State Alerts & Distinct Chimes

Synthesized via Web Audio API with no bundled audio assets, so you can tell each state apart by ear:

| State | Badge | Trigger | Chime Profile | Auto-Dismiss |
| --- | --- | --- | --- | --- |
| **Completed** | Green · Completed | Agent finishes a response; cleans Markdown, code fences, and long prose into a concise summary | Soft ascending triad (C5 → E5 → G5) | Click, manual close, or returning to the session |
| **Approval** | Amber · Approval needed | High-priority listener for tool approval prompts showing tool name and reason | Double ascending chime (A4 → D5) | Automatically dismissed once approved or rejected |
| **Question** | Blue · Input needed | Supports both `ask_user_question` active countdown and `ASK_TIMED_OUT` suspended state | Crisp rising pair (E5 → B5/C6) | Answering, clicking, or manually closing |
| **Error** | Red · Error | Covers model errors (`error`), length truncation (`max-tokens`), policy blocks (`blocked`), hook aborts, and `agent/error` | Gentle descending tone (C5 → G4) | Click, manual close, or starting a new turn |

### 2. Native Windows & macOS Notifications with Cross-Platform Fallback

- **Native Windows always-on-top overlay**: Lazy single-process host (exits after 60s idle), 32-bit per-pixel alpha layered window + ClearType rendering, 1px hairline border, automatic app icon detection, stacking up to 4 cards with a **Clear all** bar.
- **Native macOS notifications**: Zero external dependencies; automatically uses `terminal-notifier` when installed (supporting per-session group replacement, dismissal, and click callbacks) or falls back to built-in `osascript` without duplicate system sounds.
- **Automatic cross-platform fallback**: Seamlessly falls back to browser Web Notifications on Linux, headless environments, or if native delivery fails.

### 3. Local Alerts for `ds-harness-remote` Sessions

- **Zero remote setup**: With `dsh-plugin-notify` installed only on your local machine, connecting to a remote host (or virtual backend) via `ds-harness-remote` automatically delivers Completed, Approval, Question, and Error notifications locally—**no plugin installation required on the remote host**.
- **Full feature reuse**: Inherits your local native overlay (Windows/macOS), Web Audio chimes, foreground-session muting, subagent filtering, multi-tab deduplication, and click-to-focus on the remote session.

### 4. Smart Foreground Muting & Multi-Tab Deduplication

- **Focus & view awareness**: Tracks window focus, page visibility, active session, sidebar panels, and the Settings modal. Suppresses alerts only while you are actively viewing the target session; alerts still fire if you are in a sidebar panel or Settings.
- **Subagent muting**: Filters out background subagent sessions by default to keep noise low.
- **Multi-window chime deduplication**: When multiple DSH windows or tabs are open, only the primary active client plays the chime once.

---

## Installation

### Option 1: Install from npm (Recommended)

Open **Plugins > Add plugin** in DeepSeek Harness, or ask the agent to install via `plugin_manager`:

```text
@dawn2766/dsh-plugin-notify
```

### Option 2: Install from GitHub

```text
github:dawn2766/dsh-plugin-notify
```

### Option 3: Local Clone (Development)

```bash
git clone https://github.com/dawn2766/dsh-plugin-notify.git
```

Then select the cloned directory in **Plugins > Add plugin**, or ask the agent to install its absolute path via `plugin_manager`.

> Refresh the page or restart DeepSeek Harness after installation, then configure the plugin under **Settings > Notifications**.

---

## Configuration

All settings persist automatically to the active DSH profile:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `enabled` | `boolean` | `true` | Master toggle for notifications |
| `muteForegroundSession` | `boolean` | `true` | Suppress alerts when DSH is focused on the target session (still alerts in sidebar panels or Settings) |
| `muteSubagent` | `boolean` | `true` | Filter out background subagent session alerts and notify for main sessions only |
| `muteUngrouped` | `boolean` | `false` | Suppress alerts for sessions outside any workspace (Ungrouped) and notify for grouped sessions only |
| `persistent` | `boolean` | `true` | Keep notifications visible until clicked, entering the session, or dismissed; when off, auto-dismisses after 6s (pauses on hover) |
| `volume` | `number` | `60` | Chime volume (`0`–`100`; `0` mutes sound) |

---

## Project Structure

```text
dsh-plugin-notify/
├── index.js                      # Host entry: event listeners, config persistence, SSE/HTTP routes
├── client.js                     # Client entry: Settings UI, foreground reporting, Web Audio chimes
├── lib/
│   ├── config.js                 # Config normalization, subagent detection, foreground muting logic
│   ├── summary.js                # Markdown stripping, smart summaries, and error formatting
│   ├── win-overlay.js            # Native Windows host process manager (NDJSON IPC & fallback)
│   ├── win-toast-host.ps1        # Layered-window toast host (ClearType, stacking, window activation)
│   └── macos-overlay.js          # Native macOS adapter (terminal-notifier / osascript & fallback)
├── locale/
│   ├── zh.json                   # Chinese plugin metadata
│   └── en.json                   # English plugin metadata
├── docs/
│   ├── DETAIL.zh.md              # DSH Plugin Manager detail page (Chinese)
│   ├── DETAIL.md                 # DSH Plugin Manager detail page (English)
│   └── screenshots/              # Settings page & native toast screenshots
├── test/
│   └── notify.test.mjs           # Unit tests
├── cordis.patch.yml              # DSH bundle patch
├── icon.svg                      # Plugin icon
├── package.json                  # Package manifest & npm publish config
├── README.md                     # Chinese documentation
└── README.en.md                  # English documentation
```

---

## Development & Testing

```bash
# Syntax check
npm run check

# Run unit tests
npm test
```

## License

MIT © dawn2766
