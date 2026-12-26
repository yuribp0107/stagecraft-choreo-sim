import { describe, expect, it } from 'vitest';
import { createDemoChoreography } from '../../data/demoChoreography.ts';
import { generateFormationPreset } from '../formations.ts';
import type { FormationPresetType } from '../../types/choreography.ts';

describe('formation preset generator', () => {
  const presets: FormationPresetType[] = [
    'v-formation',
    'diamond',
    'staggered-lines',
    'circle',
  ];

  it.each(presets)('generates %s inside stage bounds with safe performer spacing', (preset) => {
    const demo = createDemoChoreography();
    const poses = generateFormationPreset(preset, demo.performers, demo.stage);
    const halfW = demo.stage.widthMeters / 2;

    expect(Object.keys(poses).length).toBe(demo.performers.length);

    for (const p of demo.performers) {
      const pose = poses[p.id];
      expect(pose).toBeDefined();
      expect(pose.x).toBeGreaterThanOrEqual(-halfW + p.radiusMeters - 0.01);
      expect(pose.x).toBeLessThanOrEqual(halfW - p.radiusMeters + 0.01);
      expect(pose.y).toBeGreaterThanOrEqual(p.radiusMeters - 0.01);
      expect(pose.y).toBeLessThanOrEqual(demo.stage.depthMeters - p.radiusMeters + 0.01);
    }

    // Ensure no pairwise overlaps in generated formation
    for (let i = 0; i < demo.performers.length; i++) {
      for (let j = i + 1; j < demo.performers.length; j++) {
        const a = demo.performers[i];
        const b = demo.performers[j];
        const pa = poses[a.id];
        const pb = poses[b.id];
        const dist = Math.hypot(pa.x - pb.x, pa.y - pb.y);
        expect(dist).toBeGreaterThanOrEqual(a.radiusMeters + b.radiusMeters);
      }
    }
  });
});
