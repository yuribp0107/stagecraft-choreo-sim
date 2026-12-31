import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SAFE_ZONE_HUD_SPEC,
  createDefaultVfxInputs,
  generateBeatMap,
  generatePassesManifest,
} from '../../engine/index.ts';
import { validateVfxPipeline } from '../index.ts';

describe('VFX Breakdown 9:16 engineering invariants validator', () => {
  it('approves a valid default pipeline configuration', () => {
    const inputs = createDefaultVfxInputs();
    const beatMap = generateBeatMap(inputs);
    const manifest = generatePassesManifest(inputs, beatMap);

    const res = validateVfxPipeline(inputs, beatMap, manifest, DEFAULT_SAFE_ZONE_HUD_SPEC);
    expect(res.ok).toBe(true);
    expect(res.issues.filter((i) => i.severity === 'error')).toHaveLength(0);
  });

  it('rejects raw isolated DiffCol on 08_DIFFUSE and missing EXR auxiliary passes', () => {
    const inputs = createDefaultVfxInputs();
    const beatMap = generateBeatMap(inputs);
    const manifest = generatePassesManifest(inputs, beatMap);

    const badManifest = {
      ...manifest,
      auxiliary_passes: manifest.auxiliary_passes.filter((p) => p.pass_id !== 'AUX_POSITION_EXR'),
      visible_passes: manifest.visible_passes.map((p) =>
        p.pass_id === '08_DIFFUSE' ? { ...p, uses_raw_diffcol: true } : p,
      ),
    };

    const res = validateVfxPipeline(inputs, beatMap, badManifest, DEFAULT_SAFE_ZONE_HUD_SPEC);
    expect(res.ok).toBe(false);
    const codes = res.issues.map((i) => i.code);
    expect(codes).toContain('RAW_DIFFCOL_FORBIDDEN');
    expect(codes).toContain('MISSING_AUX_EXR');
  });

  it('rejects 9:16 Safe-Zone violations and repeated consecutive transitions', () => {
    const inputs = createDefaultVfxInputs();
    const beatMap = generateBeatMap(inputs);
    const manifest = generatePassesManifest(inputs, beatMap);

    const badBeatMap = {
      ...beatMap,
      phases: beatMap.phases.map((p, idx) =>
        idx === 4 ? { ...p, transition_type: beatMap.phases[3].transition_type } : p,
      ),
    };
    const badHud = { ...DEFAULT_SAFE_ZONE_HUD_SPEC, bottomAnchorPct: 16 };

    const res = validateVfxPipeline(inputs, badBeatMap, manifest, badHud);
    expect(res.ok).toBe(false);
    const codes = res.issues.map((i) => i.code);
    expect(codes).toContain('REPEATED_TRANSITION');
    expect(codes).toContain('SAFE_ZONE_VIOLATION');
  });
});
