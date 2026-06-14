# CC Music

[![CI](https://github.com/neal-barbot/cc-music/actions/workflows/ci.yml/badge.svg)](https://github.com/neal-barbot/cc-music/actions/workflows/ci.yml)
[![License: ISC](https://img.shields.io/badge/License-ISC-blue.svg)](LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-339933.svg)](package.json)
[![macOS](https://img.shields.io/badge/platform-macOS-lightgrey.svg)](README.md#requirements)

Studio Mode for agentic coding. CC Music adds a tasteful ambient layer to Claude Code and Codex-style terminal work: music fades in when an agent starts, breathes with progress, softens during pauses, and fades out when the task ends.

## Why

Long coding sessions with terminal agents can feel visually flat and strangely quiet. CC Music treats the terminal like a small work studio: enough presence to make the session feel alive, but restrained enough to stay comfortable for hours.

## Features

- Hook-driven playback for Claude Code and Codex-style events.
- Studio Mode state model: `idle`, `engaged`, `working`, `cooldown`, `resolving`.
- Energy-driven playback rate and volume.
- Smooth fade-in, cooldown decay, and fade-out.
- Fail-open hooks: agent work continues even if music is unavailable.
- Local-only daemon over a Unix socket.

## Requirements

- macOS, because playback uses Swift `AVAudioPlayer`.
- Node.js >= 20.
- A local MP3 file. By default CC Music looks for `克罗地亚狂想曲-马克西姆#1QjDJ.mp3` in the working directory. You can also set `CODEX_MUSIC_TRACK_PATH`.

## Quick Start

```bash
git clone https://github.com/neal-barbot/cc-music.git
cd cc-music
npm test
CODEX_MUSIC_TRACK_PATH=/path/to/track.mp3 npm run daemon
```

In another terminal, run a local simulation:

```bash
SIM_MODE=claude-code npm run sim:codegen
```

With debug logging enabled, daemon output looks like:

```text
[EVENT] activity-start active=true studio=engaged energy=0.18 rate=1.06 volume=0.47 throughput=0.00
[EVENT] activity-progress active=true studio=working energy=0.68 rate=1.24 volume=0.79 throughput=844.47
[EVENT] activity-stop active=false studio=idle energy=0.00 rate=1.00 volume=0.00 throughput=0.00
```

## Studio Mode

Studio Mode is the default preset:

| State | Behavior |
| --- | --- |
| `idle` | Silent |
| `engaged` | Task accepted, music fades in gently |
| `working` | Progress events raise musical energy |
| `cooldown` | Short pauses decay naturally instead of cutting out |
| `resolving` | Task completion fades the track out |

Default tuning favors long-session comfort over dramatic speed changes:

- max rate: `1.35x`
- fade in: `900ms`
- fade out: `1800ms`
- cooldown decay: `4000ms`

## Claude Code Integration

Start the daemon and keep it running:

```bash
CODEX_MUSIC_TRACK_PATH=/path/to/track.mp3 npm run daemon
```

Install hooks:

```bash
# Global hooks for all Claude Code sessions
./scripts/setup-hooks.sh global

# Or project-level hooks for one project
./scripts/setup-hooks.sh project /path/to/your-project
```

The installer writes only the `hooks` key into `~/.claude/settings.json` for global installs, or `.claude/settings.local.json` for project installs. It prints the merged settings and asks before writing.

### Event Mapping

| Claude Code event | Music action |
| --- | --- |
| `UserPromptSubmit` | Start music |
| `PreToolUse` / `PostToolUse` | Raise or decay Studio energy |
| `Stop` | Fade out |
| `Notification` with `idle_prompt` | Fade out |
| Other `Notification` events | Ignored |

## Codex Notify Hook

In Codex config, set the notify command manually. CC Music does not read or modify Codex files.

```toml
[notify]
command = "node /absolute/path/to/cc-music/src/notify-hook.js"
```

## Real Claude Code Test

Start the daemon:

```bash
CODEX_MUSIC_DEBUG=1 CODEX_MUSIC_TRACK_PATH=/path/to/track.mp3 npm run daemon
```

In another terminal:

```bash
printf '%s\n' 'Call Bash to run: node -e "console.log(\"music-test-\" + \"x\".repeat(1500))"; then reply done.' | claude -p --verbose --output-format stream-json --include-hook-events --allowedTools 'Bash(node -e*)'
```

Expected daemon output includes `studio=working`, rising `energy`, and a final `activity-stop`.

## Architecture

```text
Claude/Codex hook
  -> src/notify-hook.js
  -> /tmp/code-music.sock
  -> src/daemon.js
  -> OutputSessionController
  -> MusicController
  -> scripts/audio_player.swift
```

The Swift player exposes a small JSON-RPC surface: `load`, `playLoop`, `pause`, `stop`, `setRate`, `setVolume`, and `state`.

## Safety Model

- No default reads or writes under `~/.codex`.
- Hooks are fail-open and return quickly on parse, socket, or daemon errors.
- If the daemon or player fails, Claude Code and Codex behavior is unaffected.
- Local `.claude/` settings, MP3 files, and environment files are ignored by git.

## Configuration

| Variable | Default |
| --- | --- |
| `CODEX_MUSIC_TRACK_PATH` | `克罗地亚狂想曲-马克西姆#1QjDJ.mp3` in the working directory |
| `CODEX_MUSIC_PRESET` | `studio` |
| `CODEX_MUSIC_SOCKET_PATH` | `/tmp/code-music.sock` |
| `CODEX_MUSIC_HOOK_TIMEOUT_MS` | `20` |
| `CODEX_MUSIC_DEBUG` | `false` |
| `CODEX_MUSIC_DEBUG_LOG_PATH` | `/tmp/code-music-debug.log` |
| `CODEX_MUSIC_CODEX_CMD` | `codex` |
| `CODEX_MUSIC_STUDIO_BASE_RATE` | `1.0` |
| `CODEX_MUSIC_STUDIO_MAX_RATE` | `1.35` |
| `CODEX_MUSIC_STUDIO_MIN_VOLUME` | `0.35` |
| `CODEX_MUSIC_STUDIO_MAX_VOLUME` | `1.0` |
| `CODEX_MUSIC_STUDIO_ENGAGED_ENERGY` | `0.18` |
| `CODEX_MUSIC_STUDIO_MIN_WORKING_ENERGY` | `0.32` |
| `CODEX_MUSIC_STUDIO_MAX_ENERGY` | `1.0` |
| `CODEX_MUSIC_STUDIO_ENERGY_RISE_ALPHA` | `0.45` |
| `CODEX_MUSIC_STUDIO_ENERGY_FALL_ALPHA` | `0.18` |
| `CODEX_MUSIC_STUDIO_DECAY_MS` | `4000` |
| `CODEX_MUSIC_STUDIO_COOLDOWN_MS` | `2500` |
| `CODEX_MUSIC_STUDIO_IDLE_STOP_MS` | `8000` |
| `CODEX_MUSIC_STUDIO_FADE_IN_MS` | `900` |
| `CODEX_MUSIC_STUDIO_FADE_OUT_MS` | `1800` |
| `CODEX_MUSIC_STUDIO_TRANSITION_MS` | `600` |
| `CODEX_MUSIC_STUDIO_MIN_UNITS_PER_SEC` | `2` |
| `CODEX_MUSIC_STUDIO_MAX_UNITS_PER_SEC` | `60` |
| `CODEX_MUSIC_STUDIO_MIN_ENERGY_DELTA` | `0.015` |

Legacy output-rate variables are still available for non-Studio presets:

- `CODEX_MUSIC_OUTPUT_BASE_RATE`
- `CODEX_MUSIC_OUTPUT_MAX_RATE`
- `CODEX_MUSIC_OUTPUT_MIN_UNITS_PER_SEC`
- `CODEX_MUSIC_OUTPUT_MAX_UNITS_PER_SEC`
- `CODEX_MUSIC_OUTPUT_WINDOW_MS`
- `CODEX_MUSIC_OUTPUT_SMOOTHING_ALPHA`
- `CODEX_MUSIC_OUTPUT_MIN_RATE_DELTA`
- `CODEX_MUSIC_OUTPUT_IDLE_STOP_MS`
- `CODEX_MUSIC_OUTPUT_FADE_IN_MS`
- `CODEX_MUSIC_OUTPUT_FADE_OUT_MS`

## Development

```bash
npm test
CODEX_MUSIC_DEBUG=1 npm run daemon
SIM_MODE=claude-code npm run sim:codegen
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[ISC](LICENSE)
