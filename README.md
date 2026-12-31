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
- **Video Export (WebM / MP4):** Render either **Stage 2D** or **Estudio de Poses** directly in the browser at `720p` or `1080p` (`30` / `60 fps`), full choreography or loop range, Audience/Mirror or Solo/Group camera angles, optional broadcast HUD and overlays, plus muxed audio track and/or metronome click with instant preview and download.
- **Audience & Mirror (Rehearsal) View:** 180° dancer-perspective flip with 1m grid, `0m` center-line, onion-skin trails, subtle top-down arm/step cues synced from body poses, and interactive drag-and-drop handles.
- **Pose & Step Choreographic Studio (`Estudio de Poses`):** Interactive articulated 2-bone IK rigging with fixed bone lengths, Solo & Group 3D perspective views with quick camera angles (`Frontal`, `3/4`, `Lateral`, `Espalda`, free orbit), intermediate `poseTracks` synced to the shared timeline, Onion-Skin silhouettes, choreographer utilities (mirror, copy/paste, apply to all), **10 static pose presets** with SVG thumbnails, and **8 BPM-synced cyclic dance steps** plus directional auto-walk. Standalone offline scripts under `vfx-breakdown/` remain available in the repository.
- **Data-First JSON Schema:** Validated `ChoreographyProject` v1 JSON export/import round-trip.

## Local Development

```bash
npm install
npm run dev
npm run typecheck
npm test
npm run build
```
