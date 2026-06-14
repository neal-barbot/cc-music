# Code Music Studio Mode Design

## Summary

Studio Mode turns Code Music from a playback utility into a tasteful ambient layer for agentic coding. It should make a silent terminal feel like a focused work studio: music enters when the agent begins, breathes with visible progress, softens when activity slows, and exits gracefully when the task ends.

The design builds on the current daemon, hook, socket, and Swift player architecture. It does not add a UI, background service installer, or detailed agent introspection. The first version should improve the product feel by introducing a small state machine and an energy curve that drives audio behavior.

## Product Principles

1. **The technology disappears.** Users should not need to think about hooks, sockets, payloads, or playback internals once the daemon is running.
2. **Atmosphere, not sound effects.** Studio Mode should avoid per-tool jingles or noisy status sounds. The music itself should carry the state change.
3. **Tasteful by default.** The default preset should be usable for long coding sessions without fatigue.
4. **Perceived truth over internal truth.** The system does not need every hidden thinking or subagent state. It only needs to make the user feel whether the agent has started, is working, is slowing, or has finished.
5. **Small architecture, strong feel.** The current lightweight local architecture is part of the product charm. Do not add a large orchestration layer for this version.

## Current Baseline

Code Music currently runs as:

```text
Claude Code / Codex hook
  -> notify-hook.js
  -> Unix socket daemon
  -> OutputSessionController
  -> MusicController
  -> Swift AVAudioPlayer
```

The current controller maps output throughput directly to playback rate. It already supports:

- Activity start, progress, and stop events.
- Throughput-based playback speed.
- Fade in and fade out.
- Idle stop fallback.
- Claude Code hook payload support.

Studio Mode keeps this architecture and changes the controller model from direct rate mapping to:

```text
event stream -> studio state -> energy -> audio parameters
```

## User Experience

The intended experience:

```text
User submits an agent task
  -> music fades in gently

Agent begins tool calls or visible output
  -> music energy rises

Agent output becomes dense
  -> the track feels more driven, but not frantic

Agent slows or waits
  -> energy decays gradually instead of cutting out

Agent finishes
  -> music resolves and fades out
```

The user should be able to look away from the terminal and still feel that the agent is active. The music should never demand attention.

## State Machine

Studio Mode uses five states:

```text
idle -> engaged -> working -> cooldown -> resolving -> idle
```

### `idle`

No task is active. Playback is stopped and silent.

### `engaged`

An activity-start event arrived. Music fades in at low energy. This is the "the studio light is on" moment.

### `working`

Activity-progress events are arriving. Energy rises based on throughput and then smooths over time.

### `cooldown`

No progress events have arrived recently, but the session has not ended. Energy decays gently. This avoids harsh drops during short model pauses or tool wait time.

### `resolving`

An activity-stop event arrived. Music fades out naturally and then returns to `idle`.

## Energy Model

Studio Mode introduces an `energy` value from `0.0` to `1.0`.

Inputs:

- `activity-start`: set low starting energy.
- `activity-progress`: estimate throughput and raise energy.
- no progress for a short period: decay energy.
- `activity-stop`: fade out and reset energy.

Suggested first-version defaults:

```text
engagedEnergy: 0.18
minWorkingEnergy: 0.32
maxEnergy: 1.0
energySmoothingAlpha: 0.25
energyDecayMs: 4000
cooldownMs: 2500
idleStopMs: 8000
```

Energy should rise faster than it falls. That gives the system a responsive start while keeping pauses calm.

## Audio Mapping

Energy drives audio parameters. First version should only control rate and volume.

Suggested Studio preset:

```text
baseRate: 1.00
maxRate: 1.35
minVolume: 0.35
maxVolume: 1.00
fadeInMs: 900
fadeOutMs: 1800
transitionMs: 600
```

Mapping:

```text
rate = baseRate + energy * (maxRate - baseRate)
volume = minVolume + energy * (maxVolume - minVolume)
```

This replaces the current default feeling of "fast output means very fast music" with "fast output means higher studio energy." The existing high-speed behavior can remain available later as a `Pulse` preset.

## Configuration

Add a preset entry point:

```text
CODEX_MUSIC_PRESET=studio
```

Studio Mode should be the default once implemented.

Suggested new env vars:

```text
CODEX_MUSIC_PRESET
CODEX_MUSIC_STUDIO_MIN_VOLUME
CODEX_MUSIC_STUDIO_MAX_VOLUME
CODEX_MUSIC_STUDIO_MAX_RATE
CODEX_MUSIC_STUDIO_DECAY_MS
CODEX_MUSIC_STUDIO_COOLDOWN_MS
CODEX_MUSIC_STUDIO_ENERGY_SMOOTHING_ALPHA
```

Existing low-level output vars can remain for compatibility.

## Observability

Debug logs should expose product-level state, not just raw event data:

```text
event-received type=activity-progress outputUnits=42
studio-state state=working energy=0.62 rate=1.22 volume=0.75
studio-state state=cooldown energy=0.41 rate=1.14 volume=0.62
studio-state state=resolving energy=0.00 rate=1.00 volume=0.00
```

This makes tuning possible without turning the product into a visible dashboard.

## Non-Goals

Studio Mode v1 will not:

- Track hidden model thinking.
- Parse all subagent internals.
- Assign unique sounds to each tool.
- Add a GUI.
- Install a LaunchAgent or always-on background service.
- Replace the existing daemon architecture.
- Support complex music analysis or beat matching.

## Testing Plan

Unit tests:

- State transitions from `idle` to `engaged`, `working`, `cooldown`, `resolving`, and back to `idle`.
- Energy rises on progress and decays without progress.
- Energy maps to rate and volume within configured bounds.
- Stop triggers fade-out and resets state.
- Existing Claude Code payload tests continue to pass.

Manual tests:

- Start daemon with `npm run daemon`.
- Trigger a real Claude Code task with tool use.
- Confirm music fades in on task start.
- Confirm progress increases energy without becoming frantic.
- Confirm pauses decay instead of cutting abruptly.
- Confirm task completion fades out naturally.

Acceptance criteria:

- In a 30-minute coding session, the music should feel present but not attention-seeking.
- A user should be able to tell whether the agent is active without watching the terminal.
- The default Studio preset should not exceed `1.35x` playback rate.
- No missing hook, socket, or player failure should affect the agent workflow.

## Implementation Notes

The likely implementation path is:

1. Add config parsing for `CODEX_MUSIC_PRESET` and Studio-specific defaults.
2. Extend the Swift player command API to support volume changes if not already present.
3. Replace direct throughput-to-rate behavior in `OutputSessionController` with a small Studio state/energy controller.
4. Keep old throughput mapping available behind the existing output config or a future `Pulse` preset.
5. Update tests and README to explain Studio Mode as the default product experience.

## Spec Self-Review

- No placeholders remain.
- Scope is intentionally limited to the existing daemon/hook/player architecture.
- The design does not depend on hidden thinking or subagent state.
- The acceptance criteria are testable by unit tests and a real Claude Code manual run.
- Non-goals explicitly prevent the first version from expanding into UI, installer, or per-tool sound design.
