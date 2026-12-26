import { describe, expect, it } from 'vitest';
import { createDemoChoreography } from '../../data/demoChoreography.ts';
import { validateSpeeds } from '../speedValidator.ts';

describe('speed threshold validator', () => {
  it('flags demo sprint exceeding 3.5 m/s peak speed', () => {
    const demo = createDemoChoreography();
    const warnings = validateSpeeds(demo, 3.5);
    expect(warnings.some((w) => w.performerId === 'p5' && w.fromKeyframeId === 'kf-2')).toBe(true);
    const p5Warning = warnings.find((w) => w.performerId === 'p5' && w.fromKeyframeId === 'kf-2')!;
    expect(p5Warning.peakSpeedMs).toBeGreaterThan(3.5);
    expect(p5Warning.thresholdMs).toBe(3.5);
  });

  it('produces zero warnings when threshold exceeds peak velocity', () => {
    const demo = createDemoChoreography();
    expect(validateSpeeds(demo, 10)).toHaveLength(0);
  });

  it('detects speed violation introduced by long curved Bezier detour', () => {
    const demo = createDemoChoreography();
    demo.performers = demo.performers.slice(0, 1);
    demo.keyframes = [
      {
        id: 'k1',
        name: 'Start',
        timeSec: 0,
        easing: 'linear',
        poses: {
          p1: { x: -2, y: 2, facingDeg: 0 },
        },
      },
      {
        id: 'k2',
        name: 'End',
        timeSec: 2,
        easing: 'linear',
        poses: {
          p1: { x: 2, y: 2, facingDeg: 0 },
        },
      },
    ];

    // Linear 4m / 2s = 2.0 m/s -> safe
    expect(validateSpeeds(demo, 3.5)).toHaveLength(0);

    // Tall curved detour pushing peak speed above 3.5 m/s
    demo.keyframes[0].poses.p1.controlPoint = { x: 0, y: 12 };
    const warnings = validateSpeeds(demo, 3.5);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].peakSpeedMs).toBeGreaterThan(3.5);
    expect(warnings[0].arcLengthMeters).toBeGreaterThan(4.0);
  });
});
