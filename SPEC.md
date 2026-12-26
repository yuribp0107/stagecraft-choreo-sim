# StageCraft — Architecture Specification & Invariants

## 1. Core Architectural Invariants (Non-Negotiable)

1. **Strict Engine / UI Separation**
   - `src/engine/` and `src/validator/` are 100% pure, framework-agnostic TypeScript modules.
   - Forbidden inside `src/engine/` and `src/validator/`: imports from `react`, `react-dom`, `zustand`, or any browser/DOM/Canvas globals (`window`, `document`, `HTMLCanvasElement`).
   - React components (`src/components/`, `src/canvas/*.tsx`, `src/timeline/*.tsx`) MUST contain zero interpolation, arc-length, velocity, or collision math. They consume evaluated snapshots, sampled trajectories, and diagnostics directly from `src/engine/` and `src/validator/`.
   - Automated enforcement: `src/__tests__/architecture.test.ts`.

2. **Real-World Physical Units**
   - Stage dimensions and coordinates are stored strictly in **meters** (`widthMeters`, `depthMeters`; default `12m × 8m`).
   - Musical timing is synchronized to **BPM** (`beatDurationSec = 60 / bpm`), **8-counts** (`countsPerPhrase = 8`), and `offsetSec`.
   - Performer velocities are calculated strictly in **m/s** and validated against `stage.maxSafeSpeedMs` (default `3.5 m/s`).

3. **Deterministic Scrubbing**
   - `evaluateChoreographyAtTime(project, timeSec)` and `evaluateChoreographyAtBeat(project, beat)` are pure, stateless functions.
   - Given any timestamp `t` or fractional beat `b`, every performer's exact `(x, y, facingDeg, speedMs)` is bit-for-bit identical regardless of playback direction (forward, backward, random seek) or frame rate.

4. **Data-First Design**
   - The entire choreography serializes cleanly to/from a single versioned JSON schema (`ChoreographyProject`, `schemaVersion: 1`), validated at runtime via `validateChoreographyProject()` on import.

## 2. Stage Coordinate System & View Modes

- **Horizontal axis (`x`):** `x ∈ [-widthMeters / 2, +widthMeters / 2]`
  - `x = 0m` is the **Center Line**.
  - `x < 0` is **Stage Right** (House Left in Audience View).
  - `x > 0` is **Stage Left** (House Right in Audience View).
- **Depth axis (`y`):** `y ∈ [0, depthMeters]`
  - `y = 0m` is **Downstage** (Audience Edge / Rehearsal Mirror).
  - `y = depthMeters` is **Upstage** (Back Wall).
- **Facing (`facingDeg`):** `[0, 360)`
  - `0°` = facing Downstage (Audience, `-y`).
  - `90°` = facing Stage Left (`+x`).
  - `180°` = facing Upstage (`+y`).
  - `270°` = facing Stage Right (`-x`).
  - Interpolated along the shortest angular arc `Δ ∈ [-180°, +180°]`.
- **Audience View vs. Mirror (Rehearsal) View:**
  - **Audience View:** Downstage (`y = 0`) at bottom, Upstage (`y = depth`) at top, Stage Right (`-x`) on left, Stage Left (`+x`) on right.
  - **Mirror (Rehearsal) View:** True 180° dancer-perspective flip — Downstage/Mirror (`y = 0`) at top, Upstage (`y = depth`) at bottom, Stage Left (`+x`) on left, Stage Right (`-x`) on right.

## 3. Motion & Validation Mathematical Model

For consecutive keyframes `kfA` (at `t0`) and `kfB` (at `t1`), with `Δt = t1 - t0 > 0`:
- Normalized progress: `u = clamp01((t - t0) / Δt)`
- Eased curve parameter: `s = E(u)` for `E ∈ { linear, easeInOutQuad, easeInOutCubic }`
- Quadratic Bézier position with control point `P1` (stored on `kfA.poses[id].controlPoint`, defaulting to midpoint `(P0 + P2) / 2`):
  - `B(s) = (1 - s)^2 * P0 + 2 * (1 - s) * s * P1 + s^2 * P2`
- Tangent derivative with respect to `s`:
  - `B'(s) = 2 * (1 - s) * (P1 - P0) + 2 * s * (P2 - P1)`
- Instantaneous velocity (m/s):
  - `v(u) = ||B'(E(u))|| * E'(u) / Δt`
- Arc length is computed via dense numerical sampling (`64` intervals by default) for segment distance and average velocity.
- Continuous collision detection checks `steps = max(48, ceil(Δt * 60))` samples per segment plus 12 iterations of golden-section local minimum refinement around closest approach. Any pair `(A, B)` with `distance < rA + rB - 1e-4` emits a `CollisionEvent`.
- Auto-avoidance searches opposing perpendicular quadratic Bézier `controlPoint` offsets clamped to `[-W/2 + r, +W/2 - r] × [r, D - r]`, choosing the smallest-offset candidate resolving the collision with `extraClearanceMarginM` (default `0.2m`) without introducing secondary collisions.
