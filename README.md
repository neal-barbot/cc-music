# Codex Music Plugin

Studio Mode gives agentic coding a tasteful ambient layer. It plays a local track while Claude Code or Codex-style events are active, then lets the music breathe with agent progress through a small state-and-energy model.

## Safety Model

- No default read/write under `~/.codex`.
- Hook is fail-open: parse/socket errors are ignored and return fast.
- If daemon/player fails, Codex behavior is unaffected (only music is unavailable).

## Defaults (No Codex Files)

- Socket: `/tmp/code-music.sock`
- Debug log: `/tmp/code-music-debug.log`
- Hook timeout: `20ms`
- Track file: provide a local MP3 at `克罗地亚狂想曲-马克西姆#1QjDJ.mp3` or set `CODEX_MUSIC_TRACK_PATH`

## Requirements

- macOS (Swift `AVAudioPlayer` backend)
- Node.js >= 20

## Studio Mode

Studio Mode is the default preset. It treats the terminal like a focused work studio:

- `idle`: silent
- `engaged`: task accepted, music fades in gently
- `working`: progress events raise musical energy
- `cooldown`: short pauses decay naturally instead of cutting out
- `resolving`: task completion fades the track out

The default Studio preset favors long-session comfort over dramatic speed changes:

- max rate: `1.35x`
- fade in: `900ms`
- fade out: `1800ms`
- cooldown decay: `4000ms`

## Run

```bash
npm run daemon
```

## Hook into Codex

In your Codex config, set notify command manually (this project will not read or modify Codex files):

```toml
[notify]
command = "node /Users/neal/Downloads/Projects/AI-agent-project/code_music/src/notify-hook.js"
```

## Claude Code Integration

After hooks are installed and the daemon is running, music plays automatically whenever Claude Code is working. Both Codex and Claude Code can share the same running daemon.

### 1. Start the daemon

```bash
npm run daemon
```

### 2. Install hooks (choose one)

**Global** — all Claude Code sessions:
```bash
./scripts/setup-hooks.sh global
```

**Project-level** — only for a specific project:
```bash
./scripts/setup-hooks.sh project /path/to/your-project
```

The script writes only the `hooks` key into `~/.claude/settings.json` for global installs (or `.claude/settings.local.json` for project installs). It shows the merged settings and asks for confirmation before writing.

### 3. Simulate Claude Code events

```bash
SIM_MODE=claude-code npm run sim:codegen
```

### Event mapping

| Claude Code event | Music action |
|---|---|
| `UserPromptSubmit` | Start music |
| `PreToolUse` / `PostToolUse` | Drive playback speed |
| `Stop` | Stop music |
| `Notification` (idle_prompt) | Stop music |
| `Notification` (other) | Ignored |

## Debug Mode

```bash
CODEX_MUSIC_DEBUG=1 npm run daemon
```

## Real Claude Code Test

Start the daemon:

```bash
npm run daemon
```

In another terminal, trigger a real Claude Code hook flow:

```bash
printf '%s\n' 'Call Bash to run: node -e "console.log(\"music-test-\" + \"x\".repeat(1500))"; then reply done.' | claude -p --verbose --output-format stream-json --include-hook-events --allowedTools 'Bash(node -e*)'
```

Expected daemon output includes `studio=working`, rising `energy`, and a final `activity-stop`.

## Config (env vars)

- `CODEX_MUSIC_TRACK_PATH` (default: `克罗地亚狂想曲-马克西姆#1QjDJ.mp3` in the working directory)
- `CODEX_MUSIC_PRESET` (default: `studio`)
- `CODEX_MUSIC_TRANSITION_MS` (default: `250`)
- `CODEX_MUSIC_CODEX_CMD` (default: `codex`)
- `CODEX_MUSIC_SOCKET_PATH` (default: `/tmp/code-music.sock`)
- `CODEX_MUSIC_HOOK_TIMEOUT_MS` (default: `20`)
- `CODEX_MUSIC_DEBUG` (default: `false`)
- `CODEX_MUSIC_DEBUG_LOG_PATH` (default: `/tmp/code-music-debug.log`)
- `CODEX_MUSIC_STUDIO_BASE_RATE` (default: `1.0`)
- `CODEX_MUSIC_STUDIO_MAX_RATE` (default: `1.35`)
- `CODEX_MUSIC_STUDIO_MIN_VOLUME` (default: `0.35`)
- `CODEX_MUSIC_STUDIO_MAX_VOLUME` (default: `1.0`)
- `CODEX_MUSIC_STUDIO_ENGAGED_ENERGY` (default: `0.18`)
- `CODEX_MUSIC_STUDIO_MIN_WORKING_ENERGY` (default: `0.32`)
- `CODEX_MUSIC_STUDIO_MAX_ENERGY` (default: `1.0`)
- `CODEX_MUSIC_STUDIO_ENERGY_RISE_ALPHA` (default: `0.45`)
- `CODEX_MUSIC_STUDIO_ENERGY_FALL_ALPHA` (default: `0.18`)
- `CODEX_MUSIC_STUDIO_DECAY_MS` (default: `4000`)
- `CODEX_MUSIC_STUDIO_COOLDOWN_MS` (default: `2500`)
- `CODEX_MUSIC_STUDIO_IDLE_STOP_MS` (default: `8000`)
- `CODEX_MUSIC_STUDIO_FADE_IN_MS` (default: `900`)
- `CODEX_MUSIC_STUDIO_FADE_OUT_MS` (default: `1800`)
- `CODEX_MUSIC_STUDIO_TRANSITION_MS` (default: `600`)
- `CODEX_MUSIC_STUDIO_MIN_UNITS_PER_SEC` (default: `2`)
- `CODEX_MUSIC_STUDIO_MAX_UNITS_PER_SEC` (default: `60`)
- `CODEX_MUSIC_STUDIO_MIN_ENERGY_DELTA` (default: `0.015`)
- `CODEX_MUSIC_OUTPUT_BASE_RATE` (default: `1.0`)
- `CODEX_MUSIC_OUTPUT_MAX_RATE` (default: `1.8`)
- `CODEX_MUSIC_OUTPUT_MIN_UNITS_PER_SEC` (default: `2`)
- `CODEX_MUSIC_OUTPUT_MAX_UNITS_PER_SEC` (default: `60`)
- `CODEX_MUSIC_OUTPUT_WINDOW_MS` (default: `3000`)
- `CODEX_MUSIC_OUTPUT_SMOOTHING_ALPHA` (default: `0.35`)
- `CODEX_MUSIC_OUTPUT_MIN_RATE_DELTA` (default: `0.03`)
- `CODEX_MUSIC_OUTPUT_IDLE_STOP_MS` (default: `5000`)
- `CODEX_MUSIC_OUTPUT_FADE_IN_MS` (default: `450`)
- `CODEX_MUSIC_OUTPUT_FADE_OUT_MS` (default: `900`)

## Local simulation

```bash
npm run sim:codegen
```

## Test

```bash
npm test
```
