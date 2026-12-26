import { describe, expect, it } from 'vitest';
import { createDemoChoreography } from '../../data/demoChoreography.ts';
import { detectCollisions } from '../collisionDetector.ts';
import type { ChoreographyProject } from '../../types/choreography.ts';

function makeTwoPerformerProject(
  p1Start: [number, number],
  p1End: [number, number],
  p2Start: [number, number],
  p2End: [number, number],
): ChoreographyProject {
  return {
    schemaVersion: 1,
    id: 'test-col',
    name: 'Collision Test',
    stage: {
      widthMeters: 12,
      depthMeters: 8,
      gridStepMeters: 1,
      maxSafeSpeedMs: 3.5,
      defaultPerformerRadiusM: 0.45,
    },
    audio: {
      bpm: 120,
      offsetSec: 0,
      countsPerPhrase: 8,
      loopEnabled: false,
      loopStartSec: 0,
      loopEndSec: 4,
    },
    performers: [
      { id: 'a', name: 'A', label: 'A', color: '#22D3EE', radiusMeters: 0.45 },
      { id: 'b', name: 'B', label: 'B', color: '#F59E0B', radiusMeters: 0.45 },
    ],
    keyframes: [
      {
        id: 'k1',
        name: 'Start',
        timeSec: 0,
        easing: 'linear',
        poses: {
          a: { x: p1Start[0], y: p1Start[1], facingDeg: 0 },
          b: { x: p2Start[0], y: p2Start[1], facingDeg: 0 },
        },
      },
      {
        id: 'k2',
        name: 'End',
        timeSec: 4,
        easing: 'linear',
        poses: {
          a: { x: p1End[0], y: p1End[1], facingDeg: 0 },
          b: { x: p2End[0], y: p2End[1], facingDeg: 0 },
        },
      },
    ],
  };
}

describe('continuous collision detector', () => {
  it('detects straight-line X-crossover collision at exact midpoint', () => {
    const project = makeTwoPerformerProject([-3, 2], [3, 6], [3, 2], [-3, 6]);
    const collisions = detectCollisions(project);
    expect(collisions).toHaveLength(1);
    expect(collisions[0].timeSec).toBeCloseTo(2.0, 2);
    expect(collisions[0].minDistanceMeters).toBeCloseTo(0, 3);
    expect(collisions[0].requiredClearanceMeters).toBeCloseTo(0.9, 5);
    expect(collisions[0].midpoint.x).toBeCloseTo(0, 3);
    expect(collisions[0].midpoint.y).toBeCloseTo(4, 3);
  });

  it('detects head-on collinear swap collision', () => {
    const project = makeTwoPerformerProject([-2, 4], [2, 4], [2, 4], [-2, 4]);
    const collisions = detectCollisions(project);
    expect(collisions).toHaveLength(1);
    expect(collisions[0].minDistanceMeters).toBeCloseTo(0, 3);
  });

  it('returns zero collisions for parallel paths with clearance >= r1 + r2', () => {
    const project = makeTwoPerformerProject([-3, 2], [3, 2], [-3, 3.2], [3, 3.2]);
    expect(detectCollisions(project)).toHaveLength(0);
  });

  it('detects exactly one intentional crossover collision (p1/p2 on kf-1 -> kf-2) in demo choreography', () => {
    const demo = createDemoChoreography();
    const collisions = detectCollisions(demo);
    expect(collisions).toHaveLength(1);
    expect(collisions[0].fromKeyframeId).toBe('kf-1');
    expect(collisions[0].toKeyframeId).toBe('kf-2');
    expect(collisions[0].performerA).toBe('p1');
    expect(collisions[0].performerB).toBe('p2');
    expect(collisions[0].minDistanceMeters).toBeCloseTo(0, 3);
  });
});
