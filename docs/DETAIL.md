## Preview

### Native Windows Always-on-Top Toasts (Dark & Light Themes)

Built on a 32-bit per-pixel alpha layered window with ClearType text rendering, always-on-top display (including over fullscreen video/games), color-coded status badges, multi-toast stacking, and a top summary clear bar. Click any notification to bring DeepSeek Harness to the foreground and jump straight to that session.

| Dark Theme | Light Theme |
| :---: | :---: |
| ![Dark theme four-state native toast notifications](screenshots/toast-dark.png) | ![Light theme four-state native toast notifications](screenshots/toast-light.png) |

### Settings Page (Settings > Notifications)

Styled with DeepSeek Harness native theme tokens, offering behavior toggles, a chime volume slider, live four-state preview buttons, and one-click dismissal.

![DeepSeek Harness Settings > Notifications page](screenshots/settings-notify.png)

## Key Features

- **Four-state alerts & distinct chimes**: Covers Completed (C5 → E5 → G5), Approval (A4 → D5), Question (E5 → B5/C6), and Error (C5 → G4), with automatic Markdown summary extraction and auto-dismissal once handled.
- **Native Windows & macOS notifications with fallback**: Windows uses a lazy single-process always-on-top layered overlay (60s idle exit, stacks up to 4 cards); macOS uses `terminal-notifier` when available (with group replace/dismiss) or built-in `osascript`; seamlessly falls back to browser Web Notifications elsewhere.
- **Local alerts for `ds-harness-remote` sessions**: Install only on your local machine to receive local desktop notifications for remote sessions without installing the plugin on the remote host, preserving chimes, foreground muting, deduplication, and click-to-focus.
- **Smart foreground muting & deduplication**: Suppresses alerts only while viewing the target session (still alerts in sidebar panels or Settings), filters background subagents by default, and plays chimes only once across multiple windows.

## Configuration

All settings persist automatically to the active DSH profile under **Settings > Notifications**:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `enabled` | `boolean` | `true` | Master toggle for notifications |
| `muteForegroundSession` | `boolean` | `true` | Suppress alerts when DSH is focused on the target session (still alerts in sidebar panels or Settings) |
| `muteSubagent` | `boolean` | `true` | Filter out background subagent session alerts and notify for main sessions only |
| `muteUngrouped` | `boolean` | `false` | Suppress alerts for sessions outside any workspace (Ungrouped) and notify for grouped sessions only |
| `persistent` | `boolean` | `true` | Keep notifications visible until clicked, entering the session, or dismissed; when off, auto-dismisses after 6s (pauses on hover) |
| `volume` | `number` | `60` | Chime volume (`0`–`100`; `0` mutes sound) |
