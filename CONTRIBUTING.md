# Contributing

Thanks for helping make CC Music better. This project is intentionally small: keep changes focused on the daemon, hooks, Studio Mode audio behavior, or documentation.

## Development Setup

```bash
git clone https://github.com/neal-barbot/cc-music.git
cd cc-music
npm test
```

Runtime playback requires macOS because the audio backend uses Swift `AVAudioPlayer`.

## Pull Request Checklist

- Keep the daemon manual-start; do not add background startup or LaunchAgent behavior by default.
- Keep hooks fail-open. Agent work must continue even if music fails.
- Do not commit local hook settings, credentials, MP3 files, or machine-specific paths.
- Add or update tests for lifecycle, hook parsing, and Studio Mode energy behavior.
- Run `npm test` before opening a PR.

## Useful Commands

```bash
npm test
CODEX_MUSIC_DEBUG=1 npm run daemon
SIM_MODE=claude-code npm run sim:codegen
```
