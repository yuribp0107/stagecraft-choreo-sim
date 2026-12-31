# StageCraft — Choreography, Positioning & Movement Simulator

Interactive choreography planning, stage positioning, and deterministic movement simulator built with React, TypeScript, Vite, Tailwind CSS, Zustand, and Vitest.

## Live Demo

- **GitHub Pages:** https://yuribp0107.github.io/stagecraft-choreo-sim/

## Highlights

- **Strict Engine / UI Separation:** Pure framework-agnostic math, spatial validation, and audio DSP inside `src/engine/` and `src/validator/`, enforced by `src/__tests__/architecture.test.ts`.
- **Real-World Physical Units:** Coordinates in meters (`12m × 8m` default), durations synchronized to BPM and 8-counts, velocities in `m/s`.
- **Deterministic Scrubbing:** Stateless evaluation at any timestamp `t` or fractional beat `b` regardless of playback direction or frame rate.
- **Collision Detection & Auto-Resolve:** Continuous trajectory clearance check (`r1 + r2`) with golden-section refinement, speed threshold alerts (`> 3.5 m/s`), and opposing quadratic Bézier auto-avoidance.
- **Audio Library, Beat Detection & Timing Calculation:** Load multiple MP3/WAV/OGG files or built-in rehearsal tracks (`Pop Groove 120 BPM`, `Urban Hip-Hop 96 BPM`, `Fast House 132 BPM`), automatically detect BPM and downbeat offset, calibrate with Tap Tempo, preview before/after keyframe tables, and recalculate timings (`Preserve 8-Counts`, `Fit Across Audio Track`, `Snap to Nearest Beat`).
- **Video Export (WebM / MP4):** Render stage animations directly in the browser at `720p` or `1080p` (`30` / `60 fps`), full choreography or loop range, Audience or Mirror view, optional broadcast HUD and overlays, plus muxed audio track and/or metronome click with instant preview and download.
- **Audience & Mirror (Rehearsal) View:** 180° dancer-perspective flip with 1m grid, `0m` center-line, onion-skin trails, and interactive drag-and-drop handles.
- **VFX Breakdown 9:16 Orchestrator Arm (v2.0):** Dedicated interactive studio workspace (`VFX Breakdown 9:16` tab) and standalone `vfx-breakdown/` pipeline (`SYSTEM_PROMPT_V2.md`, `extract_beats.py`, `02_render_pipeline.py`, `02_comfy_workflow.json`, `03_transition_compositor.py`, `03_transitions.glsl`, `04_hud_renderer.py`, `05_qa_audit.py`) with strict HITL Gate 1 (Draft Proxy `540×960` @ 15fps) & HITL Gate 2 (Clean-Room Pixel-Lock `IoU >= 0.995` + Reels/TikTok Safe-Zone `qa_contact_sheet.png` before Master `1080×1920`).
- **Data-First JSON Schema:** Validated `ChoreographyProject` v1 JSON export/import round-trip.

## Local Development

```bash
npm install
npm run dev
npm run typecheck
npm test
npm run build
```
