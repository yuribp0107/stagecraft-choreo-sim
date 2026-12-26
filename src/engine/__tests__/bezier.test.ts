import { describe, expect, it } from 'vitest';
import {
  computeQuadraticBezierArcLength,
  defaultControlPoint,
  evaluateInstantaneousSpeedMs,
  evaluateQuadraticBezier,
  interpolateAngleDeg,
  sampleSegmentTrajectory,
} from '../bezier.ts';
import { evaluateEasing, evaluateEasingDerivative } from '../easing.ts';

describe('easing curves', () => {
  it('hits exact 0 and 1 endpoints for all easings', () => {
    for (const easing of ['linear', 'easeInOutQuad', 'easeInOutCubic'] as const) {
      expect(evaluateEasing(easing, 0)).toBe(0);
      expect(evaluateEasing(easing, 0.5)).toBeCloseTo(0.5, 6);
      expect(evaluateEasing(easing, 1)).toBe(1);
    }
  });

  it('matches analytical peak derivatives at midpoint', () => {
    expect(evaluateEasingDerivative('linear', 0.5)).toBeCloseTo(1, 6);
    expect(evaluateEasingDerivative('easeInOutQuad', 0.5)).toBeCloseTo(2, 6);
    expect(evaluateEasingDerivative('easeInOutCubic', 0.5)).toBeCloseTo(3, 6);
  });
});

describe('quadratic Bezier geometry & velocity', () => {
  it('degenerates cleanly to linear chord when using midpoint control point', () => {
    const p0 = { x: -3, y: 2 };
    const p2 = { x: 3, y: 2 };
    const cp = defaultControlPoint(p0, p2);
    expect(cp).toEqual({ x: 0, y: 2 });

    const mid = evaluateQuadraticBezier(p0, cp, p2, 0.5);
    expect(mid.x).toBeCloseTo(0, 6);
    expect(mid.y).toBeCloseTo(2, 6);

    const len = computeQuadraticBezierArcLength(p0, cp, p2, 64);
    expect(len).toBeCloseTo(6.0, 5);
  });

  it('produces longer arc length than chord length on curved paths', () => {
    const p0 = { x: -3, y: 2 };
    const cp = { x: 0, y: 6 };
    const p2 = { x: 3, y: 2 };
    const len = computeQuadraticBezierArcLength(p0, cp, p2, 64);
    const exactArcLength = 5 + 2.25 * Math.log(3); // ~7.4719m
    expect(len).toBeGreaterThan(6.0);
    expect(len).toBeCloseTo(exactArcLength, 3);
  });

  it('computes exact instantaneous velocity for linear and eased transitions', () => {
    const p0 = { x: 0, y: 0 };
    const p2 = { x: 4, y: 0 };
    const cp = defaultControlPoint(p0, p2);

    // Linear: 4m / 2s = 2.0 m/s everywhere
    expect(evaluateInstantaneousSpeedMs(p0, cp, p2, 'linear', 0.0, 2)).toBeCloseTo(2, 5);
    expect(evaluateInstantaneousSpeedMs(p0, cp, p2, 'linear', 0.5, 2)).toBeCloseTo(2, 5);
    expect(evaluateInstantaneousSpeedMs(p0, cp, p2, 'linear', 1.0, 2)).toBeCloseTo(2, 5);

    // easeInOutCubic: peak at u=0.5 is 3 * (4 / 2) = 6.0 m/s, zero at ends
    const sampled = sampleSegmentTrajectory(p0, cp, p2, 'easeInOutCubic', 0, 2, 64);
    expect(sampled.averageSpeedMs).toBeCloseTo(2, 3);
    expect(sampled.peakSpeedMs).toBeCloseTo(6, 3);
    expect(sampled.samples[0].speedMs).toBeCloseTo(0, 6);
    expect(sampled.samples[sampled.samples.length - 1].speedMs).toBeCloseTo(0, 6);
  });

  it('interpolates facing angle along shortest angular arc across 0/360 wrap', () => {
    expect(interpolateAngleDeg(350, 10, 0.5)).toBeCloseTo(0, 5);
    expect(interpolateAngleDeg(10, 350, 0.5)).toBeCloseTo(0, 5);
    expect(interpolateAngleDeg(0, 90, 0.5)).toBeCloseTo(45, 5);
    expect(interpolateAngleDeg(270, 90, 0.0)).toBeCloseTo(270, 5);
  });
});
