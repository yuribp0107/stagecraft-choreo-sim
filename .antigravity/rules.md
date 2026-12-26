# Workspace Architectural Rules

1. **Pure Engine & Validator Modules**
   - Files under `src/engine/` and `src/validator/` must NEVER import `react`, `react-dom`, `zustand`, or reference DOM/Canvas globals (`window`, `document`, `HTMLCanvasElement`).
   - All spatial, temporal, velocity, collision, formation, and schema validation logic lives exclusively in `src/engine/` and `src/validator/`.

2. **Dumb UI / View Layer**
   - Files under `src/components/`, `src/canvas/*.tsx`, and `src/timeline/*.tsx` must NEVER compute Bézier curves, easing derivatives, arc-length, velocity, or collision checks inline.
   - Always invoke exported functions from `src/engine/` and `src/validator/`.

3. **Real-World Physical Units**
   - Coordinates in store and JSON are always meters (`x`, `y`). Convert to/from CSS pixels strictly inside `src/canvas/viewport.ts`.

4. **Verification Gates**
   - Run `npm run typecheck`, `npm test`, and `npm run build` before finishing any phase.
   - Never weaken tests or silence console warnings/errors to pass checks.
