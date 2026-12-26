# StageCraft — Choreography, Positioning & Movement Simulator

Interactive choreography planning, stage positioning, and deterministic movement simulator built with React, TypeScript, Vite, Tailwind CSS, Zustand, and Vitest.

## Live Demo

- **GitHub Pages:** https://yuribp0107.github.io/stagecraft-choreo-sim/

## Highlights

- **Strict Engine / UI Separation:** Pure framework-agnostic math and spatial validation inside `src/engine/` and `src/validator/`, enforced by `src/__tests__/architecture.test.ts`.
- **Real-World Physical Units:** Coordinates in meters (`12m × 8m` default), durations synchronized to BPM and 8-counts, velocities in `m/s`.
- **Deterministic Scrubbing:** Stateless evaluation at any timestamp `t` or fractional beat `b` regardless of playback direction or frame rate.
- **Collision Detection & Auto-Resolve:** Continuous trajectory clearance check (`r1 + r2`) with golden-section refinement, speed threshold alerts (`> 3.5 m/s`), and opposing quadratic Bézier auto-avoidance.
- **Audience & Mirror (Rehearsal) View:** 180° dancer-perspective flip with 1m grid, `0m` center-line, onion-skin trails, and interactive drag-and-drop handles.
- **Data-First JSON Schema:** Validated `ChoreographyProject` v1 JSON export/import round-trip.

## Local Development

```bash
npm install
npm run dev
npm run typecheck
npm test
npm run build
```
