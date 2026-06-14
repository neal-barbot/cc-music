# Security Policy

## Supported Versions

The `main` branch is the supported development line.

## Reporting a Vulnerability

Please report security issues privately to the repository owner instead of opening a public issue.

Useful details include:

- macOS version
- Node.js version
- how hooks were installed
- sanitized debug logs from `/tmp/code-music-debug.log`

Do not include API keys, Claude/Codex transcripts with private content, or local machine secrets.

## Security Design

- Hook failures are fail-open and should not block Claude Code, Codex, or shell commands.
- The daemon listens on a local Unix socket by default: `/tmp/code-music.sock`.
- Local project settings under `.claude/` are ignored by git.
- Audio files and environment files are ignored by git.
