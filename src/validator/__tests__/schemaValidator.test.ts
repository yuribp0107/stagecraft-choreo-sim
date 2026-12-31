import { describe, expect, it } from 'vitest';
import { createDemoChoreography } from '../../data/demoChoreography.ts';
import { validateChoreographyProject } from '../schemaValidator.ts';

describe('schema validator', () => {
  it('accepts valid ChoreographyProject round-trip via JSON serialization', () => {
    const demo = createDemoChoreography();
    const raw = JSON.stringify(demo);
    const parsed = JSON.parse(raw) as unknown;
    const res = validateChoreographyProject(parsed);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.project).toEqual(demo);
    }
  });

  it('rejects unsupported schemaVersion and missing required fields', () => {
    const res = validateChoreographyProject({ schemaVersion: 99 });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes('schemaVersion'))).toBe(true);
      expect(res.errors.some((e) => e.includes('stage'))).toBe(true);
    }
  });

  it('rejects duplicate performer IDs, invalid easing, and unsorted keyframes', () => {
    const demo = createDemoChoreography();
    demo.performers.push({ ...demo.performers[0] });
    demo.keyframes[0].timeSec = 10;
    (demo.keyframes[1] as { easing: string }).easing = 'bounce';

    const res = validateChoreographyProject(demo);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes('Duplicate performer id'))).toBe(true);
      expect(res.errors.some((e) => e.includes('sorted ascending'))).toBe(true);
      expect(res.errors.some((e) => e.includes('easing'))).toBe(true);
    }
  });

  it('remains backward compatible with legacy v1 projects lacking bodyPose, poseTracks, and stepClips', () => {
    const demo = createDemoChoreography();
    delete demo.poseTracks;
    delete demo.stepClips;
    for (const kf of demo.keyframes) {
      for (const pose of Object.values(kf.poses)) {
        delete pose.bodyPose;
      }
    }

    const res = validateChoreographyProject(JSON.parse(JSON.stringify(demo)));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.project.poseTracks).toBeUndefined();
      expect(res.project.stepClips).toBeUndefined();
      expect(res.project).toEqual(demo);
    }
  });

  it('sorts unsorted poseTracks ascending and rejects invalid bodyPose or stepClips entries', () => {
    const demo = createDemoChoreography();
    const validPose = demo.poseTracks!.p1[0];
    demo.poseTracks!.p1 = [
      { ...validPose, id: 'late', timeSec: 9.0 },
      { ...validPose, id: 'early', timeSec: 1.5 },
    ];
    const sortedRes = validateChoreographyProject(demo);
    expect(sortedRes.ok).toBe(true);
    if (sortedRes.ok) {
      expect(sortedRes.project.poseTracks?.p1.map((n) => n.id)).toEqual(['early', 'late']);
    }

    const bad = JSON.parse(JSON.stringify(createDemoChoreography())) as ReturnType<
      typeof createDemoChoreography
    >;
    bad.keyframes[0].poses.p1.bodyPose!.footL.y = -2;
    (bad as { stepClips: unknown }).stepClips = {
      p1: [
        {
          id: 'bad-clip',
          presetId: 'unknown-step',
          startTimeSec: 4,
          endTimeSec: 2,
          beatsPerCycle: 0,
          intensity: 5,
        },
      ],
    };
    const badRes = validateChoreographyProject(bad);
    expect(badRes.ok).toBe(false);
    if (!badRes.ok) {
      expect(badRes.errors.some((e) => e.includes('footL.y'))).toBe(true);
      expect(badRes.errors.some((e) => e.includes('presetId'))).toBe(true);
      expect(badRes.errors.some((e) => e.includes('endTimeSec'))).toBe(true);
    }
  });

  it('validates optional source tag on poseTracks keyframes', () => {
    const demo = createDemoChoreography();
    demo.poseTracks!.p1[0] = { ...demo.poseTracks!.p1[0], source: 'mocap' };
    const okRes = validateChoreographyProject(JSON.parse(JSON.stringify(demo)));
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.project.poseTracks?.p1[0].source).toBe('mocap');
    }

    const bad = createDemoChoreography();
    (bad.poseTracks!.p1[0] as { source?: string }).source = 'unknown';
    const errRes = validateChoreographyProject(bad);
    expect(errRes.ok).toBe(false);
    if (!errRes.ok) {
      expect(errRes.errors.some((e) => e.includes('.source'))).toBe(true);
    }
  });
});
