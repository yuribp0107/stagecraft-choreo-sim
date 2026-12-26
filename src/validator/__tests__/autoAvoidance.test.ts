import { describe, expect, it } from 'vitest';
import { createDemoChoreography } from '../../data/demoChoreography.ts';
import { autoResolveCollisions } from '../autoAvoidance.ts';
import { detectCollisions } from '../collisionDetector.ts';

describe('Bezier auto-avoidance collision solver', () => {
  it('resolves preloaded demo crossover collision down to 0 remaining collisions', () => {
    const demo = createDemoChoreography();
    expect(detectCollisions(demo)).toHaveLength(1);

    const result = autoResolveCollisions(demo);
    expect(result.remainingCollisionsCount).toBe(0);
    expect(result.resolvedCollisionsCount).toBe(1);
    expect(result.patches.length).toBeGreaterThan(0);
    expect(detectCollisions(result.updatedProject)).toHaveLength(0);

    // Ensure proposed control points remain inside stage bounds
    const halfW = demo.stage.widthMeters / 2;
    for (const patch of result.patches) {
      expect(patch.controlPoint.x).toBeGreaterThanOrEqual(-halfW);
      expect(patch.controlPoint.x).toBeLessThanOrEqual(halfW);
      expect(patch.controlPoint.y).toBeGreaterThanOrEqual(0);
      expect(patch.controlPoint.y).toBeLessThanOrEqual(demo.stage.depthMeters);
    }
  });

  it('resolves collinear head-on swap using opposing Bezier control points', () => {
    const demo = createDemoChoreography();
    demo.performers = demo.performers.slice(0, 2);
    demo.keyframes = [
      {
        id: 'k1',
        name: 'Start',
        timeSec: 0,
        easing: 'linear',
        poses: {
          p1: { x: -3, y: 4, facingDeg: 90 },
          p2: { x: 3, y: 4, facingDeg: 270 },
        },
      },
      {
        id: 'k2',
        name: 'Swap',
        timeSec: 4,
        easing: 'linear',
        poses: {
          p1: { x: 3, y: 4, facingDeg: 90 },
          p2: { x: -3, y: 4, facingDeg: 270 },
        },
      },
    ];

    expect(detectCollisions(demo)).toHaveLength(1);
    const result = autoResolveCollisions(demo);
    expect(result.remainingCollisionsCount).toBe(0);
    const cp1 = result.updatedProject.keyframes[0].poses.p1.controlPoint;
    const cp2 = result.updatedProject.keyframes[0].poses.p2.controlPoint;
    expect(cp1).toBeDefined();
    expect(cp2).toBeDefined();
    // Opposing curves bow on opposite sides of y=4
    expect((cp1!.y - 4) * (cp2!.y - 4)).toBeLessThan(0);
  });

  it('resolves moving performer passing through a stationary performer', () => {
    const demo = createDemoChoreography();
    demo.performers = demo.performers.slice(0, 2);
    demo.keyframes = [
      {
        id: 'k1',
        name: 'Start',
        timeSec: 0,
        easing: 'linear',
        poses: {
          p1: { x: -3, y: 4, facingDeg: 90 },
          p2: { x: 0, y: 4, facingDeg: 0 },
        },
      },
      {
        id: 'k2',
        name: 'End',
        timeSec: 4,
        easing: 'linear',
        poses: {
          p1: { x: 3, y: 4, facingDeg: 90 },
          p2: { x: 0, y: 4, facingDeg: 0 },
        },
      },
    ];

    expect(detectCollisions(demo)).toHaveLength(1);
    const result = autoResolveCollisions(demo);
    expect(result.remainingCollisionsCount).toBe(0);
  });
});
