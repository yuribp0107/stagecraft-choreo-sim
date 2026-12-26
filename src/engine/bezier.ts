import { clamp01, evaluateEasing, evaluateEasingDerivative } from './easing.ts';
import type {
  BezierControlPoint,
  EasingType,
  TrajectorySample,
  Vec2Meters,
} from '../types/choreography.ts';

export function defaultControlPoint(p0: Vec2Meters, p2: Vec2Meters): BezierControlPoint {
  return {
    x: (p0.x + p2.x) * 0.5,
    y: (p0.y + p2.y) * 0.5,
  };
}

export function hasDistinctControlPoint(
  p0: Vec2Meters,
  p2: Vec2Meters,
  cp: BezierControlPoint | undefined,
  tolerance = 1e-3,
): boolean {
  if (!cp) return false;
  const mid = defaultControlPoint(p0, p2);
  return Math.hypot(cp.x - mid.x, cp.y - mid.y) > tolerance;
}

export function evaluateQuadraticBezier(
  p0: Vec2Meters,
  p1: BezierControlPoint,
  p2: Vec2Meters,
  s: number,
): Vec2Meters {
  const t = clamp01(s);
  const inv = 1 - t;
  return {
    x: inv * inv * p0.x + 2 * inv * t * p1.x + t * t * p2.x,
    y: inv * inv * p0.y + 2 * inv * t * p1.y + t * t * p2.y,
  };
}

export function evaluateQuadraticBezierDerivative(
  p0: Vec2Meters,
  p1: BezierControlPoint,
  p2: Vec2Meters,
  s: number,
): Vec2Meters {
  const t = clamp01(s);
  const inv = 1 - t;
  return {
    x: 2 * inv * (p1.x - p0.x) + 2 * t * (p2.x - p1.x),
    y: 2 * inv * (p1.y - p0.y) + 2 * t * (p2.y - p1.y),
  };
}

export function computeQuadraticBezierArcLength(
  p0: Vec2Meters,
  p1: BezierControlPoint,
  p2: Vec2Meters,
  samples = 64,
): number {
  const n = Math.max(8, Math.floor(samples));
  let length = 0;
  let prev = p0;
  for (let i = 1; i <= n; i++) {
    const pt = evaluateQuadraticBezier(p0, p1, p2, i / n);
    length += Math.hypot(pt.x - prev.x, pt.y - prev.y);
    prev = pt;
  }
  return length;
}

export function evaluateInstantaneousSpeedMs(
  p0: Vec2Meters,
  p1: BezierControlPoint,
  p2: Vec2Meters,
  easing: EasingType,
  u: number,
  durationSec: number,
): number {
  if (!Number.isFinite(durationSec) || durationSec <= 1e-9) return 0;
  const clampedU = clamp01(u);
  const s = evaluateEasing(easing, clampedU);
  const dsDu = evaluateEasingDerivative(easing, clampedU);
  const dBds = evaluateQuadraticBezierDerivative(p0, p1, p2, s);
  const dBdsMag = Math.hypot(dBds.x, dBds.y);
  return (dBdsMag * dsDu) / durationSec;
}

export interface SampledSegmentResult {
  samples: TrajectorySample[];
  arcLengthMeters: number;
  peakSpeedMs: number;
  averageSpeedMs: number;
  peakTimeSec: number;
  peakPosition: Vec2Meters;
}

export function sampleSegmentTrajectory(
  p0: Vec2Meters,
  p1: BezierControlPoint,
  p2: Vec2Meters,
  easing: EasingType,
  startTimeSec: number,
  endTimeSec: number,
  sampleCount = 64,
): SampledSegmentResult {
  const n = Math.max(8, Math.floor(sampleCount));
  const durationSec = Math.max(0, endTimeSec - startTimeSec);
  const samples: TrajectorySample[] = [];
  let arcLengthMeters = 0;
  let peakSpeedMs = -1;
  let peakTimeSec = startTimeSec;
  let peakPosition: Vec2Meters = { x: p0.x, y: p0.y };
  let prevPos = p0;

  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const s = evaluateEasing(easing, u);
    const pos = evaluateQuadraticBezier(p0, p1, p2, s);
    const timeSec = startTimeSec + u * durationSec;
    const speedMs = evaluateInstantaneousSpeedMs(p0, p1, p2, easing, u, durationSec);

    if (i > 0) {
      arcLengthMeters += Math.hypot(pos.x - prevPos.x, pos.y - prevPos.y);
    }
    prevPos = pos;

    if (speedMs > peakSpeedMs) {
      peakSpeedMs = speedMs;
      peakTimeSec = timeSec;
      peakPosition = { x: pos.x, y: pos.y };
    }

    samples.push({
      u,
      s,
      timeSec,
      x: pos.x,
      y: pos.y,
      speedMs,
    });
  }

  const safePeak = Math.max(0, peakSpeedMs);
  const averageSpeedMs = durationSec > 1e-9 ? arcLengthMeters / durationSec : 0;

  return {
    samples,
    arcLengthMeters,
    peakSpeedMs: safePeak,
    averageSpeedMs,
    peakTimeSec,
    peakPosition,
  };
}

export function normalizeAngleDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const wrapped = ((deg % 360) + 360) % 360;
  return wrapped === 360 ? 0 : wrapped;
}

export function interpolateAngleDeg(fromDeg: number, toDeg: number, s: number): number {
  const start = normalizeAngleDeg(fromDeg);
  const end = normalizeAngleDeg(toDeg);
  let delta = end - start;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return normalizeAngleDeg(start + delta * clamp01(s));
}
