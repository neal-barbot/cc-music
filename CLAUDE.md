# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Start the daemon (primary mode for hook-based integration)
npm run daemon

# Start the plugin (app-server connection mode)
npm start

# Run all tests
npm test

# Run a single test file
node --test tests/output-session-controller.test.js

# Simulate codegen activity against the daemon
npm run sim:codegen

# Debug mode
CODEX_MUSIC_DEBUG=1 npm run daemon
```

## Architecture

There are **two independent operating modes** — only one runs at a time:

### Mode 1: Daemon + Notify Hook (hook-based)

`src/daemon.js` → Unix socket at `/tmp/code-music.sock`

The daemon listens on a Unix socket. `src/notify-hook.js` is invoked by the AI agent's notify/hook system for each event, parses the payload via `src/notify-payload.js`, and fires a single fire-and-forget write to the socket (20ms timeout, fail-open). The daemon feeds events into `OutputSessionController`, which drives Studio Mode state and energy in real time.

**Hook registration for Claude Code**:
```bash
./scripts/setup-hooks.sh global
# or
./scripts/setup-hooks.sh project /path/to/project
```

### Mode 2: Plugin (app-server connection)

`src/index.js` → `src/plugin.js` → `src/app-server-client.js`

Connects to a Codex app-server via stdio IPC, subscribes to `turnStarted`/`turnCompleted` events, and adjusts playback rate based on turn duration buckets via `src/turn-timer.js`.

### Audio Backend

`src/music-controller.js` spawns `scripts/audio_player.swift` as a child process and communicates via newline-delimited JSON-RPC over stdio. The Swift process uses `AVAudioPlayer` (macOS only). Commands: `load`, `playLoop`, `pause`, `stop`, `setRate`, `setVolume`, `state`.

### Studio Control Flow (Daemon mode)

```
notify-hook.js -> socket -> daemon.js -> OutputSessionController -> MusicController -> audio_player.swift
```

`OutputSessionController` maps normalized activity events into Studio states: `idle`, `engaged`, `working`, `cooldown`, and `resolving`. Studio Mode uses output throughput to update energy, then maps energy to both playback rate and volume. The default preset favors comfort: max rate `1.35x`, fade in `900ms`, fade out `1800ms`, and cooldown decay over `4000ms`.

Legacy output-only rate mapping remains available when Studio Mode is disabled by config.

### Payload Analysis

`src/notify-payload.js` (`analyzeMusicPayload`) converts arbitrary JSON hook payloads into one of three normalized events: `activity-start`, `activity-progress`, `activity-stop`. It uses keyword matching across many possible field names to be robust to different hook payload shapes.

## Configuration

All config is via environment variables — see README for full list. The default track is `克罗地亚狂想曲-马克西姆#1QjDJ.mp3` in the project root. Set `CODEX_MUSIC_TRACK_PATH` to use a different file.

## Requirements

macOS only (Swift + AVAudioPlayer). Node.js >= 20.
