#!/bin/bash
set -euo pipefail

HOOK_SCRIPT="node $(cd "$(dirname "$0")/.." && pwd)/src/notify-hook.js"
STATUSLINE_SCRIPT="node $(cd "$(dirname "$0")/.." && pwd)/scripts/statusline-cc.js"
MODE="${1:-global}"
PROJECT_DIR="${2:-}"

usage() {
  echo "Usage:"
  echo "  $0 global                    # Write to ~/.claude/settings.local.json"
  echo "  $0 project /path/to/project  # Write to <project>/.claude/settings.local.json"
  exit 1
}

if [[ "$MODE" == "global" ]]; then
  TARGET="$HOME/.claude/settings.json"
elif [[ "$MODE" == "project" ]]; then
  if [[ -z "$PROJECT_DIR" ]]; then
    echo "Error: project mode requires a project path"
    usage
  fi
  TARGET="$PROJECT_DIR/.claude/settings.local.json"
  mkdir -p "$(dirname "$TARGET")"
else
  usage
fi

HOOKS_JSON=$(cat <<'HOOKSJSON'
{
  "UserPromptSubmit": [{"hooks": [{"type": "command", "command": "__CMD__"}]}],
  "PreToolUse":       [{"hooks": [{"type": "command", "command": "__CMD__"}]}],
  "PostToolUse":      [{"hooks": [{"type": "command", "command": "__CMD__"}]}],
  "Stop":             [{"hooks": [{"type": "command", "command": "__CMD__"}]}],
  "Notification":     [{"hooks": [{"type": "command", "command": "__CMD__"}]}]
}
HOOKSJSON
)

# Merge hooks into the target settings file, preserving all other keys
node -e "
const fs = require('fs');
const path = require('path');

const target = process.argv[1];
const hookCmd = process.argv[2];
const statuslineCmd = process.argv[3];

let existing = {};
if (fs.existsSync(target)) {
  try {
    existing = JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch (e) {
    console.error('Warning: could not parse existing file, will overwrite hooks section only');
  }
}

const hooks = {
  UserPromptSubmit: [{ hooks: [{ type: 'command', command: hookCmd }] }],
  PreToolUse:       [{ hooks: [{ type: 'command', command: hookCmd }] }],
  PostToolUse:      [{ hooks: [{ type: 'command', command: hookCmd }] }],
  Stop:             [{ hooks: [{ type: 'command', command: hookCmd }] }],
  Notification:     [{ hooks: [{ type: 'command', command: hookCmd }] }],
};

const merged = { ...existing, hooks: { ...(existing.hooks || {}), ...hooks }, statusLine: { command: statuslineCmd } };
const output = JSON.stringify(merged, null, 2);

console.log('');
console.log('Will write to: ' + target);
console.log('');
console.log(output);
console.log('');
" "$TARGET" "$HOOK_SCRIPT" "$STATUSLINE_SCRIPT"

echo -n "Proceed? [y/N] "
read -r CONFIRM
if [[ "$CONFIRM" != "y" && "$CONFIRM" != "Y" ]]; then
  echo "Aborted."
  exit 0
fi

node -e "
const fs = require('fs');

const target = process.argv[1];
const hookCmd = process.argv[2];
const statuslineCmd = process.argv[3];

let existing = {};
if (fs.existsSync(target)) {
  try {
    existing = JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch {}
}

const hooks = {
  UserPromptSubmit: [{ hooks: [{ type: 'command', command: hookCmd }] }],
  PreToolUse:       [{ hooks: [{ type: 'command', command: hookCmd }] }],
  PostToolUse:      [{ hooks: [{ type: 'command', command: hookCmd }] }],
  Stop:             [{ hooks: [{ type: 'command', command: hookCmd }] }],
  Notification:     [{ hooks: [{ type: 'command', command: hookCmd }] }],
};

const merged = { ...existing, hooks: { ...(existing.hooks || {}), ...hooks }, statusLine: { command: statuslineCmd } };
fs.writeFileSync(target, JSON.stringify(merged, null, 2) + '\n');
console.log('Done. Hooks + statusLine written to: ' + target);
" "$TARGET" "$HOOK_SCRIPT" "$STATUSLINE_SCRIPT"
