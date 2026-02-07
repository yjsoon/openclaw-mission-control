# 🐙 OpenClaw Mission Control

Lightweight dashboard for monitoring OpenClaw activity, scheduled tasks, and memories.

## Features

- **📋 Activity Feed** — Real-time view of tool calls and responses from session logs
- **📅 Calendar** — All scheduled cron jobs with status, last/next run times
- **🔍 Global Search** — Search across memories, workspace files, and sessions
- **🧠 Memories** — Browse and view all memory files

## Quick Start

```bash
cd ~/.openclaw/workspace/mission-control
node server.js
# Open http://localhost:3847
```

## Running as a Service (macOS)

Copy the launchd plist:
```bash
cp launchd/com.openclaw.mission-control.plist ~/Library/LaunchAgents/
launchctl load ~/Library/LaunchAgents/com.openclaw.mission-control.plist
```

### Service Commands
```bash
# Start/stop
launchctl start com.openclaw.mission-control
launchctl stop com.openclaw.mission-control

# Reload after changes
launchctl unload ~/Library/LaunchAgents/com.openclaw.mission-control.plist
launchctl load ~/Library/LaunchAgents/com.openclaw.mission-control.plist

# View logs
tail -f ~/.openclaw/logs/mission-control.log
```

## Configuration

Environment variables:
- `PORT` — Server port (default: 3847)
- `HOST` — Bind address (default: 0.0.0.0)

## Access via Tailscale

The server binds to `0.0.0.0` so it's accessible from other devices on your Tailscale network:
```
http://<your-tailscale-ip>:3847
```

## Theme

Supports auto/light/dark mode. Click the theme toggle in the header to cycle through:
- 🔄 Auto (follows system preference)
- ☀️ Light
- 🌙 Dark

## API Endpoints

- `GET /api/activity` — Recent activity from session logs
- `GET /api/cron` — Scheduled cron jobs
- `GET /api/memories` — List memory files
- `GET /api/search?q=query` — Search memories and files
- `GET /api/file?path=...` — Get file contents
- `GET /api/status` — OpenClaw status

## Requirements

- Node.js 18+
- OpenClaw installed at `~/.npm-global/bin/openclaw`
