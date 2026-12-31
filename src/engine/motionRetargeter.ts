import {
  ELBOW_POLE_L_LOCAL,
  ELBOW_POLE_R_LOCAL,
  KNEE_POLE_L_LOCAL,
  KNEE_POLE_R_LOCAL,
  NEUTRAL_A_POSE,
  SKELETON_BONE_LENGTHS,
  blendBodyPoses,
  clampBodyPose,
  cloneBodyPose,
  computePoleTwistAngle,
  createNeutralBodyPose,
  mirrorBodyPose,
  rotateTorsoVec,
  unrotateTorsoVec,
} from './skeletonKinematics.ts';
import { snapTimeToBeatDivision } from './timing.ts';
import type { BodyPose, SkeletonJointId, Vec3Meters } from '../types/choreography.ts';
import type {
  MocapJointSample,
  MocapKeyframeDensity,
  MotionCaptureClip,
  MotionCaptureFrame,
  RetargetOptions,
  RetargetResult,
  RetargetedPoseKeyframe,
} from '../types/mocap.ts';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const SC_ARM_TOTAL = SKELETON_BONE_LENGTHS.upperArmLen + SKELETON_BONE_LENGTHS.forearmLen;
const SC_LEG_TOTAL = SKELETON_BONE_LENGTHS.thighLen + SKELETON_BONE_LENGTHS.shinLen;
const POLE_MIN_PERP_DIST = 0.035;
const MAX_INTERP_GAP_SEC = 1.0;

const DENSITY_EPSILON: Record<MocapKeyframeDensity, number> = {
  compact: 1.6,
  balanced: 0.85,
  high: 0.35,
};

const ALL_JOINT_IDS: ReadonlyArray<SkeletonJointId> = [
  'pelvis',
  'spine',
  'chest',
  'head',
  'shoulderL',
  'elbowL',
  'handL',
  'shoulderR',
  'elbowR',
  'handR',
  'hipL',
  'kneeL',
  'footL',
  'hipR',
  'kneeR',
  'footR',
];

export const DEFAULT_RETARGET_OPTIONS: RetargetOptions = {
  smoothing: 0.5,
  keyframeDensity: 'balanced',
  mirror: false,
  yawReference: 'first-frame',
  minConfidence: 0.45,
  enableJumpLift: false,
};

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function addVec(a: Vec3Meters, b: Vec3Meters): Vec3Meters {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function subVec(a: Vec3Meters, b: Vec3Meters): Vec3Meters {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function scaleVec(a: Vec3Meters, s: number): Vec3Meters {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function dotVec(a: Vec3Meters, b: Vec3Meters): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function lenVec(a: Vec3Meters): number {
  return Math.hypot(a.x, a.y, a.z);
}

function distVec(a: Vec3Meters, b: Vec3Meters): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function normalizeVec(a: Vec3Meters, fallback: Vec3Meters = { x: 0, y: 1, z: 0 }): Vec3Meters {
  const len = lenVec(a);
  if (len < 1e-8) return { ...fallback };
  return { x: a.x / len, y: a.y / len, z: a.z / len };
}

function wrap180(deg: number): number {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  if (d === -180 && deg > 0) d = 180;
  return d;
}

function wrapPi(rad: number): number {
  let r = ((rad + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  if (r === -Math.PI && rad > 0) r = Math.PI;
  return r;
}

function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = clamp((sorted.length - 1) * p, 0, sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return lerp(sorted[lo], sorted[hi], idx - lo);
}

function median(values: number[]): number | null {
  return percentile(values, 0.5);
}

function rotateWorldToLocal(v: Vec3Meters, yawRad: number): Vec3Meters {
  const c = Math.cos(yawRad);
  const s = Math.sin(yawRad);
  return {
    x: v.x * c - v.z * s,
    y: v.y,
    z: v.x * s + v.z * c,
  };
}

function torsoDirFromAngles(tiltDeg: number, leanDeg: number): Vec3Meters {
  const L = SKELETON_BONE_LENGTHS;
  const spine = rotateTorsoVec(
    { x: 0, y: L.spineLen, z: 0 },
    tiltDeg * 0.55,
    leanDeg * 0.55,
    0,
  );
  const chest = rotateTorsoVec({ x: 0, y: L.chestLen, z: 0 }, tiltDeg, leanDeg, 0);
  return normalizeVec(addVec(spine, chest));
}

/**
 * Solves StageCraft's dual-segment torso tilt and lean angles via damped 2D Gauss-Newton
 * so that `solveSkeletonJoints` matches the captured pelvis-to-chest direction precisely.
 */
function solveTorsoTiltLean(targetDirRaw: Vec3Meters): { tiltDeg: number; leanDeg: number } {
  const len = lenVec(targetDirRaw);
  if (len < 0.05) return { tiltDeg: 0, leanDeg: 0 };
  const target = normalizeVec(targetDirRaw);

  let tilt = clamp((Math.atan2(target.x, Math.max(0.05, target.y)) * RAD_TO_DEG) / 0.775, -45, 45);
  let lean = clamp((Math.asin(clamp(target.z, -0.99, 0.99)) * RAD_TO_DEG) / 0.775, -45, 60);

  const eps = 1e-3;
  const damping = 1e-4;

  for (let iter = 0; iter < 10; iter++) {
    const f = torsoDirFromAngles(tilt, lean);
    const rx = target.x - f.x;
    const ry = target.y - f.y;
    const rz = target.z - f.z;
    if (rx * rx + ry * ry + rz * rz < 1e-12) break;

    const ft = torsoDirFromAngles(tilt + eps, lean);
    const fl = torsoDirFromAngles(tilt, lean + eps);

    const j0x = (ft.x - f.x) / eps;
    const j0y = (ft.y - f.y) / eps;
    const j0z = (ft.z - f.z) / eps;
    const j1x = (fl.x - f.x) / eps;
    const j1y = (fl.y - f.y) / eps;
    const j1z = (fl.z - f.z) / eps;

    const a00 = j0x * j0x + j0y * j0y + j0z * j0z + damping;
    const a01 = j0x * j1x + j0y * j1y + j0z * j1z;
    const a11 = j1x * j1x + j1y * j1y + j1z * j1z + damping;

    const g0 = j0x * rx + j0y * ry + j0z * rz;
    const g1 = j1x * rx + j1y * ry + j1z * rz;

    const det = a00 * a11 - a01 * a01;
    if (Math.abs(det) < 1e-12) break;

    const dTilt = clamp((a11 * g0 - a01 * g1) / det, -15, 15);
    const dLean = clamp((a00 * g1 - a01 * g0) / det, -15, 15);

    tilt = clamp(tilt + dTilt, -45, 45);
    lean = clamp(lean + dLean, -45, 60);

    if (Math.abs(dTilt) < 1e-4 && Math.abs(dLean) < 1e-4) break;
  }

  return { tiltDeg: tilt, leanDeg: lean };
}

function perpendicularDistanceToChord(
  root: Vec3Meters,
  end: Vec3Meters,
  mid: Vec3Meters,
): number {
  const chord = subVec(end, root);
  const chordLen = lenVec(chord);
  if (chordLen < 1e-6) return 0;
  const dir = scaleVec(chord, 1 / chordLen);
  const rel = subVec(mid, root);
  const proj = dotVec(rel, dir);
  const perp = subVec(rel, scaleVec(dir, proj));
  return lenVec(perp);
}

function buildProvisionalCore(pose: BodyPose) {
  const L = SKELETON_BONE_LENGTHS;
  const pelvis: Vec3Meters = {
    x: pose.pelvisOffset.x,
    y: L.pelvisBaseY + pose.pelvisOffset.y,
    z: pose.pelvisOffset.z,
  };
  const spine = addVec(
    pelvis,
    rotateTorsoVec(
      { x: 0, y: L.spineLen, z: 0 },
      pose.torsoTiltDeg * 0.55,
      pose.torsoLeanDeg * 0.55,
      pose.torsoTwistDeg * 0.45,
    ),
  );
  const chest = addVec(
    spine,
    rotateTorsoVec(
      { x: 0, y: L.chestLen, z: 0 },
      pose.torsoTiltDeg,
      pose.torsoLeanDeg,
      pose.torsoTwistDeg,
    ),
  );
  const shoulderL = addVec(
    chest,
    rotateTorsoVec(
      { x: L.shoulderHalfWidth, y: L.shoulderDropY, z: 0 },
      pose.torsoTiltDeg,
      pose.torsoLeanDeg,
      pose.torsoTwistDeg,
    ),
  );
  const shoulderR = addVec(
    chest,
    rotateTorsoVec(
      { x: -L.shoulderHalfWidth, y: L.shoulderDropY, z: 0 },
      pose.torsoTiltDeg,
      pose.torsoLeanDeg,
      pose.torsoTwistDeg,
    ),
  );
  const hipL = addVec(pelvis, { x: L.hipHalfWidth, y: L.hipOffsetY, z: 0 });
  const hipR = addVec(pelvis, { x: -L.hipHalfWidth, y: L.hipOffsetY, z: 0 });
  const handLTarget = addVec(
    shoulderL,
    rotateTorsoVec(pose.handL, pose.torsoTiltDeg, pose.torsoLeanDeg, pose.torsoTwistDeg),
  );
  const handRTarget = addVec(
    shoulderR,
    rotateTorsoVec(pose.handR, pose.torsoTiltDeg, pose.torsoLeanDeg, pose.torsoTwistDeg),
  );
  const elbowPoleLDir = rotateTorsoVec(
    ELBOW_POLE_L_LOCAL,
    pose.torsoTiltDeg,
    pose.torsoLeanDeg,
    pose.torsoTwistDeg,
  );
  const elbowPoleRDir = rotateTorsoVec(
    ELBOW_POLE_R_LOCAL,
    pose.torsoTiltDeg,
    pose.torsoLeanDeg,
    pose.torsoTwistDeg,
  );

  return {
    pelvis,
    shoulderL,
    shoulderR,
    hipL,
    hipR,
    handLTarget,
    handRTarget,
    elbowPoleLDir,
    elbowPoleRDir,
  };
}

class OneEuroScalarFilter {
  private prevX: number | null = null;
  private prevDx = 0;
  private prevTime: number | null = null;

  constructor(
    private readonly minCutoff: number,
    private readonly beta: number,
    private readonly dCutoff = 1.0,
  ) {}

  private smoothingFactor(dt: number, cutoff: number): number {
    const r = 2 * Math.PI * cutoff * dt;
    return r / (r + 1);
  }

  filter(value: number, timeSec: number): number {
    if (this.prevX === null || this.prevTime === null) {
      this.prevX = value;
      this.prevTime = timeSec;
      this.prevDx = 0;
      return value;
    }

    const dt = Math.max(1e-4, timeSec - this.prevTime);
    const ad = this.smoothingFactor(dt, this.dCutoff);
    const dx = (value - this.prevX) / dt;
    const edx = lerp(this.prevDx, dx, ad);

    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    const a = this.smoothingFactor(dt, cutoff);
    const filtered = lerp(this.prevX, value, a);

    this.prevX = filtered;
    this.prevDx = edx;
    this.prevTime = timeSec;
    return filtered;
  }
}

class OneEuroVecFilter {
  private fx: OneEuroScalarFilter;
  private fy: OneEuroScalarFilter;
  private fz: OneEuroScalarFilter;

  constructor(minCutoff: number, beta: number) {
    this.fx = new OneEuroScalarFilter(minCutoff, beta);
    this.fy = new OneEuroScalarFilter(minCutoff, beta);
    this.fz = new OneEuroScalarFilter(minCutoff, beta);
  }

  filter(v: Vec3Meters, timeSec: number): Vec3Meters {
    return {
      x: this.fx.filter(v.x, timeSec),
      y: this.fy.filter(v.y, timeSec),
      z: this.fz.filter(v.z, timeSec),
    };
  }
}

function repairScalarChannel(
  values: number[],
  valid: boolean[],
  times: number[],
  fallback: number,
): number[] {
  const n = values.length;
  const out = [...values];
  const anyValid = valid.some(Boolean);
  if (!anyValid) {
    return new Array<number>(n).fill(fallback);
  }

  for (let i = 0; i < n; i++) {
    if (valid[i]) continue;
    let prev = i - 1;
    while (prev >= 0 && !valid[prev]) prev--;
    let next = i + 1;
    while (next < n && !valid[next]) next++;

    if (prev >= 0 && next < n && times[next] - times[prev] <= MAX_INTERP_GAP_SEC) {
      const span = Math.max(1e-6, times[next] - times[prev]);
      out[i] = lerp(values[prev], values[next], (times[i] - times[prev]) / span);
    } else if (prev >= 0 && next < n) {
      out[i] = times[i] - times[prev] <= times[next] - times[i] ? values[prev] : values[next];
    } else if (prev >= 0) {
      out[i] = values[prev];
    } else if (next < n) {
      out[i] = values[next];
    } else {
      out[i] = fallback;
    }
  }
  return out;
}

function repairVecChannel(
  values: Vec3Meters[],
  valid: boolean[],
  times: number[],
  fallback: Vec3Meters,
): Vec3Meters[] {
  const xs = repairScalarChannel(
    values.map((v) => v.x),
    valid,
    times,
    fallback.x,
  );
  const ys = repairScalarChannel(
    values.map((v) => v.y),
    valid,
    times,
    fallback.y,
  );
  const zs = repairScalarChannel(
    values.map((v) => v.z),
    valid,
    times,
    fallback.z,
  );
  return xs.map((x, i) => ({ x, y: ys[i], z: zs[i] }));
}

function circularDiff(a: number, b: number): number {
  return Math.abs(wrapPi(a - b));
}

function computePoseError(a: BodyPose, b: BodyPose): number {
  let maxErr = 0;
  maxErr = Math.max(maxErr, distVec(a.handL, b.handL) / 0.05);
  maxErr = Math.max(maxErr, distVec(a.handR, b.handR) / 0.05);
  maxErr = Math.max(maxErr, distVec(a.footL, b.footL) / 0.06);
  maxErr = Math.max(maxErr, distVec(a.footR, b.footR) / 0.06);
  maxErr = Math.max(maxErr, distVec(a.pelvisOffset, b.pelvisOffset) / 0.04);
  maxErr = Math.max(maxErr, Math.abs(a.torsoTiltDeg - b.torsoTiltDeg) / 8);
  maxErr = Math.max(maxErr, Math.abs(a.torsoLeanDeg - b.torsoLeanDeg) / 8);
  maxErr = Math.max(maxErr, Math.abs(a.torsoTwistDeg - b.torsoTwistDeg) / 10);
  maxErr = Math.max(maxErr, Math.abs(a.headTiltDeg - b.headTiltDeg) / 12);
  maxErr = Math.max(maxErr, Math.abs(a.headTurnDeg - b.headTurnDeg) / 15);
  maxErr = Math.max(maxErr, Math.abs(a.rootYawDeg - b.rootYawDeg) / 10);
  if (a.elbowPoleL !== undefined || b.elbowPoleL !== undefined) {
    maxErr = Math.max(maxErr, circularDiff(a.elbowPoleL ?? 0, b.elbowPoleL ?? 0) / 0.45);
  }
  if (a.elbowPoleR !== undefined || b.elbowPoleR !== undefined) {
    maxErr = Math.max(maxErr, circularDiff(a.elbowPoleR ?? 0, b.elbowPoleR ?? 0) / 0.45);
  }
  if (a.kneePoleL !== undefined || b.kneePoleL !== undefined) {
    maxErr = Math.max(maxErr, circularDiff(a.kneePoleL ?? 0, b.kneePoleL ?? 0) / 0.45);
  }
  if (a.kneePoleR !== undefined || b.kneePoleR !== undefined) {
    maxErr = Math.max(maxErr, circularDiff(a.kneePoleR ?? 0, b.kneePoleR ?? 0) / 0.45);
  }
  return maxErr;
}

function reduceKeyframesRdp(
  times: number[],
  poses: BodyPose[],
  epsilon: number,
): number[] {
  const n = poses.length;
  if (n <= 2) return n === 0 ? [] : n === 1 ? [0] : [0, 1];

  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;

  const stack: Array<[number, number]> = [[0, n - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;

    const span = times[end] - times[start];
    let maxIdx = -1;
    let maxErr = epsilon;

    for (let i = start + 1; i < end; i++) {
      const u = span > 1e-9 ? (times[i] - times[start]) / span : 0.5;
      const predicted = blendBodyPoses(poses[start], poses[end], u);
      const err = computePoseError(poses[i], predicted);
      if (err > maxErr) {
        maxErr = err;
        maxIdx = i;
      }
    }

    if (maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const indices: number[] = [];
  for (let i = 0; i < n; i++) {
    if (keep[i] === 1) indices.push(i);
  }
  return indices;
}

function computeJumpMetrics(
  frames: ReadonlyArray<MotionCaptureFrame>,
  minConfidence: number,
): { floorImgY: number | null; metersPerImgUnit: number } {
  const footYs: number[] = [];
  const hipToAnkleSpans: number[] = [];

  for (const frame of frames) {
    const ov = frame.overlay2D;
    if (ov) {
      const fL = ov.footL && ov.footL.confidence >= minConfidence ? ov.footL.y : null;
      const fR = ov.footR && ov.footR.confidence >= minConfidence ? ov.footR.y : null;
      const lowestY =
        fL !== null && fR !== null ? Math.max(fL, fR) : fL !== null ? fL : fR;
      if (lowestY !== null) {
        footYs.push(lowestY);
        const hL = ov.hipL && ov.hipL.confidence >= minConfidence ? ov.hipL.y : null;
        const hR = ov.hipR && ov.hipR.confidence >= minConfidence ? ov.hipR.y : null;
        const hipY = hL !== null && hR !== null ? (hL + hR) * 0.5 : hL ?? hR;
        if (hipY !== null && lowestY - hipY > 0.05) {
          hipToAnkleSpans.push(lowestY - hipY);
        }
      }
    } else if (frame.rootImageOffset) {
      const scale = frame.rootImageOffset.scale ?? 0;
      footYs.push(frame.rootImageOffset.y + scale);
      if (scale > 0.05) {
        hipToAnkleSpans.push(scale);
      }
    }
  }

  const floorImgY = percentile(footYs, 0.8);
  const medianSpan = median(hipToAnkleSpans);
  const metersPerImgUnit = medianSpan && medianSpan > 0.05 ? SC_LEG_TOTAL / medianSpan : 0;
  return { floorImgY, metersPerImgUnit };
}

function getLowestFootImgY(
  frame: MotionCaptureFrame,
  minConfidence: number,
): number | null {
  const ov = frame.overlay2D;
  if (ov) {
    const fL = ov.footL && ov.footL.confidence >= minConfidence ? ov.footL.y : null;
    const fR = ov.footR && ov.footR.confidence >= minConfidence ? ov.footR.y : null;
    if (fL !== null && fR !== null) return Math.max(fL, fR);
    return fL ?? fR;
  }
  if (frame.rootImageOffset) {
    return frame.rootImageOffset.y + (frame.rootImageOffset.scale ?? 0);
  }
  return null;
}

function unwrapPoleSeries(series: Array<number | undefined>): Array<number | undefined> {
  let prev: number | null = null;
  return series.map((val) => {
    if (val === undefined) return prev === null ? undefined : prev;
    if (prev === null) {
      prev = val;
      return val;
    }
    const delta = wrapPi(val - prev);
    prev += delta;
    return prev;
  });
}

function calibrateBoneScales(
  frames: ReadonlyArray<MotionCaptureFrame>,
  minConfidence: number,
): { armScale: number; legScale: number } {
  const armSamples: number[] = [];
  const legSamples: number[] = [];

  const checkLimb = (
    a: MocapJointSample,
    b: MocapJointSample,
    c: MocapJointSample,
    out: number[],
  ) => {
    if (
      a.confidence >= minConfidence &&
      b.confidence >= minConfidence &&
      c.confidence >= minConfidence
    ) {
      const total = distVec(a, b) + distVec(b, c);
      if (total > 0.15 && total < 2.2) {
        out.push(total);
      }
    }
  };

  for (const frame of frames) {
    const j = frame.joints;
    checkLimb(j.shoulderL, j.elbowL, j.handL, armSamples);
    checkLimb(j.shoulderR, j.elbowR, j.handR, armSamples);
    checkLimb(j.hipL, j.kneeL, j.footL, legSamples);
    checkLimb(j.hipR, j.kneeR, j.footR, legSamples);
  }

  const medArm = median(armSamples);
  const medLeg = median(legSamples);
  return {
    armScale: medArm ? clamp(SC_ARM_TOTAL / medArm, 0.5, 2.0) : 1.0,
    legScale: medLeg ? clamp(SC_LEG_TOTAL / medLeg, 0.5, 2.0) : 1.0,
  };
}

function quantizeReducedKeyframes(
  keyframes: RetargetedPoseKeyframe[],
  options: NonNullable<RetargetOptions['quantizeToBpm']>,
): RetargetedPoseKeyframe[] {
  if (!options.enabled || keyframes.length <= 1) return keyframes;

  const { bpm, offsetSec, timelineStartSec, division } = options;
  const snapped = keyframes.map((kf, idx) => {
    if (idx === 0) return { ...kf, timeSec: 0 };
    const absTime = timelineStartSec + kf.timeSec;
    const absSnap = snapTimeToBeatDivision(absTime, bpm, offsetSec, division);
    const relSnap = Math.max(0, Number((absSnap - timelineStartSec).toFixed(3)));
    return {
      ...kf,
      timeSec: relSnap,
      _rawTime: kf.timeSec,
      _absDist: Math.abs(absSnap - absTime),
    };
  });

  const merged: Array<RetargetedPoseKeyframe & { _absDist?: number }> = [];
  for (let i = 0; i < snapped.length; i++) {
    const cur = snapped[i];
    if (merged.length === 0) {
      merged.push({ timeSec: cur.timeSec, pose: cur.pose, name: cur.name });
      continue;
    }
    const prev = merged[merged.length - 1];
    if (Math.abs(cur.timeSec - prev.timeSec) < 0.01) {
      // Keep the first keyframe at t=0; keep the last keyframe at clip end;
      // for interior collisions, keep the later one for crisp beat hits.
      if (merged.length > 1 || i === snapped.length - 1) {
        merged[merged.length - 1] = {
          timeSec: cur.timeSec,
          pose: cur.pose,
          name: cur.name,
        };
      }
    } else {
      merged.push({ timeSec: cur.timeSec, pose: cur.pose, name: cur.name });
    }
  }

  return merged.map(({ timeSec, pose, name }) => ({
    timeSec,
    pose,
    ...(name ? { name } : {}),
  }));
}

/**
 * Pure, deterministic retargeter that translates an agnostic MotionCaptureClip v1
 * into StageCraft BodyPose keyframes ready for `poseTracks` playback.
 */
export function retargetMotionClip(
  clip: MotionCaptureClip,
  partialOptions: Partial<RetargetOptions> = {},
): RetargetResult {
  const options: RetargetOptions = {
    ...DEFAULT_RETARGET_OPTIONS,
    ...partialOptions,
  };

  if (clip.frames.length === 0) {
    const neutral = createNeutralBodyPose();
    return {
      keyframes: [{ timeSec: 0, pose: neutral, name: 'Mocap 1' }],
      sampledPoses: [{ timeSec: 0, pose: neutral }],
      durationSec: 0,
      stats: {
        inputFrameCount: 0,
        outputKeyframeCount: 1,
        reductionRatio: 0,
        averageConfidence: 0,
        lowConfidenceJointCount: 0,
        peakYawDeg: 0,
      },
    };
  }

  const frames = [...clip.frames].sort((a, b) => a.timeSec - b.timeSec);
  const baseTime = frames[0].timeSec;
  const times = frames.map((f) => Math.max(0, Number((f.timeSec - baseTime).toFixed(4))));
  const durationSec = Math.max(
    clip.durationSec > 0 ? clip.durationSec : 0,
    times[times.length - 1] ?? 0,
  );
  const n = frames.length;
  const L = SKELETON_BONE_LENGTHS;
  const minConf = clamp(options.minConfidence, 0, 1);

  // Confidence telemetry
  let confSum = 0;
  let confCount = 0;
  let lowConfCount = 0;
  for (const frame of frames) {
    for (const id of ALL_JOINT_IDS) {
      const c = clamp(frame.joints[id].confidence, 0, 1);
      confSum += c;
      confCount++;
      if (c < minConf) lowConfCount++;
    }
  }
  const averageConfidence = confCount > 0 ? confSum / confCount : 0;

  // Clip-wide median bone scale calibration
  const { armScale, legScale } = calibrateBoneScales(frames, minConf);

  // Optional fixed-camera 2D jump calibration
  const jumpMetrics =
    options.enableJumpLift && !clip.isWorldGrounded
      ? computeJumpMetrics(frames, minConf)
      : { floorImgY: null, metersPerImgUnit: 0 };

  // World grounding horizontal origin decision
  let worldAnchorX = 0;
  let worldAnchorZ = 0;
  if (clip.isWorldGrounded) {
    const firstP = frames[0].joints.pelvis;
    const maxOffset = frames.reduce(
      (acc, f) => Math.max(acc, Math.abs(f.joints.pelvis.x), Math.abs(f.joints.pelvis.z)),
      0,
    );
    if (maxOffset > 0.45) {
      worldAnchorX = firstP.x;
      worldAnchorZ = firstP.z;
    }
  }

  // Pass 1: Extract & unwrap root yaw
  const rawYawDegArr: number[] = new Array<number>(n).fill(0);
  const unwrappedYawDegArr: number[] = new Array<number>(n).fill(0);
  let lastRawYawDeg = 0;
  let lastUnwrappedYawDeg = 0;

  for (let i = 0; i < n; i++) {
    const j = frames[i].joints;
    const hipDx = j.hipL.x - j.hipR.x;
    const hipDz = j.hipL.z - j.hipR.z;
    const hipOk =
      j.hipL.confidence >= minConf * 0.5 &&
      j.hipR.confidence >= minConf * 0.5 &&
      Math.hypot(hipDx, hipDz) >= 0.04;

    const shDx = j.shoulderL.x - j.shoulderR.x;
    const shDz = j.shoulderL.z - j.shoulderR.z;
    const shOk =
      j.shoulderL.confidence >= minConf * 0.5 &&
      j.shoulderR.confidence >= minConf * 0.5 &&
      Math.hypot(shDx, shDz) >= 0.06;

    let rawYawDeg = lastRawYawDeg;
    if (hipOk) {
      rawYawDeg = Math.atan2(-hipDz, hipDx) * RAD_TO_DEG;
    } else if (shOk) {
      rawYawDeg = Math.atan2(-shDz, shDx) * RAD_TO_DEG;
    }

    const delta = i === 0 ? 0 : wrap180(rawYawDeg - lastRawYawDeg);
    const unwrapped = i === 0 ? rawYawDeg : lastUnwrappedYawDeg + delta;

    rawYawDegArr[i] = rawYawDeg;
    unwrappedYawDegArr[i] = unwrapped;
    lastRawYawDeg = rawYawDeg;
    lastUnwrappedYawDeg = unwrapped;
  }

  const yawOffsetDeg = options.yawReference === 'first-frame' ? unwrappedYawDegArr[0] : 0;

  // Pass 2: Convert every frame to dancer-local BodyPose + validity masks
  const rawPelvis: Vec3Meters[] = [];
  const rawPelvisValid: boolean[] = [];
  const rawTilt: number[] = [];
  const rawLean: number[] = [];
  const rawTwist: number[] = [];
  const rawHeadTilt: number[] = [];
  const rawHeadTurn: number[] = [];
  const rawRootYaw: number[] = [];
  const rawHandL: Vec3Meters[] = [];
  const rawHandLValid: boolean[] = [];
  const rawHandR: Vec3Meters[] = [];
  const rawHandRValid: boolean[] = [];
  const rawFootL: Vec3Meters[] = [];
  const rawFootLValid: boolean[] = [];
  const rawFootR: Vec3Meters[] = [];
  const rawFootRValid: boolean[] = [];
  const rawElbowPoleL: Array<number | undefined> = [];
  const rawElbowPoleR: Array<number | undefined> = [];
  const rawKneePoleL: Array<number | undefined> = [];
  const rawKneePoleR: Array<number | undefined> = [];

  for (let i = 0; i < n; i++) {
    const frame = frames[i];
    const j = frame.joints;
    const rawYawRad = rawYawDegArr[i] * DEG_TO_RAD;
    const rootYawDeg = clamp(unwrappedYawDegArr[i] - yawOffsetDeg, -1800, 1800);

    const originX = clip.isWorldGrounded ? worldAnchorX : j.pelvis.x;
    const originZ = clip.isWorldGrounded ? worldAnchorZ : j.pelvis.z;

    const toLocal = (pt: Vec3Meters): Vec3Meters =>
      rotateWorldToLocal({ x: pt.x - originX, y: pt.y, z: pt.z - originZ }, rawYawRad);

    const pelvisL = toLocal(j.pelvis);
    const chestL = toLocal(j.chest);
    const headL = toLocal(j.head);
    const shoulderLL = toLocal(j.shoulderL);
    const shoulderRL = toLocal(j.shoulderR);
    const elbowLL = toLocal(j.elbowL);
    const elbowRL = toLocal(j.elbowR);
    const handLL = toLocal(j.handL);
    const handRL = toLocal(j.handR);
    const hipLL = toLocal(j.hipL);
    const hipRL = toLocal(j.hipR);
    const kneeLL = toLocal(j.kneeL);
    const kneeRL = toLocal(j.kneeR);
    const footLL = toLocal(j.footL);
    const footRL = toLocal(j.footR);

    // Dual-segment StageCraft torso inversion
    const torsoDir = subVec(chestL, pelvisL);
    const { tiltDeg: torsoTiltDeg, leanDeg: torsoLeanDeg } = solveTorsoTiltLean(torsoDir);

    // Torso twist from shoulder line unrotated by tilt/lean
    const shVec = subVec(shoulderLL, shoulderRL);
    let torsoTwistDeg = 0;
    if (lenVec(shVec) > 0.05) {
      const sUnrolled = unrotateTorsoVec(normalizeVec(shVec), torsoTiltDeg, torsoLeanDeg, 0);
      torsoTwistDeg = clamp(Math.atan2(-sUnrolled.z, sUnrolled.x) * RAD_TO_DEG, -65, 65);
    }

    // Head tilt & optional turn from headForward
    const hRel = unrotateTorsoVec(
      subVec(headL, chestL),
      torsoTiltDeg,
      torsoLeanDeg,
      torsoTwistDeg,
    );
    const headTiltDeg =
      lenVec(hRel) > 0.05
        ? clamp(Math.atan2(hRel.x, Math.max(0.05, hRel.y)) * RAD_TO_DEG, -35, 35)
        : 0;

    let headTurnDeg = 0;
    if (frame.headForward && lenVec(frame.headForward) > 0.05) {
      const hfLocal = rotateWorldToLocal(normalizeVec(frame.headForward), rawYawRad);
      const totalHeadYaw = Math.atan2(hfLocal.x, hfLocal.z) * RAD_TO_DEG;
      headTurnDeg = clamp(wrap180(totalHeadYaw - torsoTwistDeg), -60, 60);
    }

    // Foot validity & Pelvis offset
    const footLOk = j.footL.confidence >= minConf && j.hipL.confidence >= minConf * 0.5;
    const footROk = j.footR.confidence >= minConf && j.hipR.confidence >= minConf * 0.5;

    let pelvisOffset: Vec3Meters = { x: 0, y: 0, z: 0 };
    let pelvisValid = true;

    if (clip.isWorldGrounded) {
      const pelvisY = pelvisL.y * legScale;
      pelvisOffset = {
        x: clamp(pelvisL.x * legScale, -0.45, 0.45),
        y: clamp(pelvisY - L.pelvisBaseY, -0.55, 0.95),
        z: clamp(pelvisL.z * legScale, -0.45, 0.45),
      };
      pelvisValid = j.pelvis.confidence >= minConf * 0.5;
    } else if (footLOk || footROk) {
      const candidatesY: number[] = [];
      const relFeetX: number[] = [];
      const relFeetZ: number[] = [];

      if (footLOk) {
        candidatesY.push((footLL.y - hipLL.y) * legScale);
        relFeetX.push((footLL.x - pelvisL.x) * legScale);
        relFeetZ.push((footLL.z - pelvisL.z) * legScale);
      }
      if (footROk) {
        candidatesY.push((footRL.y - hipRL.y) * legScale);
        relFeetX.push((footRL.x - pelvisL.x) * legScale);
        relFeetZ.push((footRL.z - pelvisL.z) * legScale);
      }

      const lowestFromHip = Math.min(...candidatesY);
      // Subtract hipOffsetY (-0.04 m) so hip_sc.y = -lowestFromHip and the lowest foot sits exact at y = 0.
      let pelvisY = -lowestFromHip - L.hipOffsetY;

      if (
        options.enableJumpLift &&
        jumpMetrics.floorImgY !== null &&
        jumpMetrics.metersPerImgUnit > 0
      ) {
        const curFootImgY = getLowestFootImgY(frame, minConf);
        if (curFootImgY !== null) {
          const liftPx = Math.max(0, jumpMetrics.floorImgY - curFootImgY);
          pelvisY += clamp(liftPx * jumpMetrics.metersPerImgUnit, 0, 0.75);
        }
      }

      const avgFootRelX = relFeetX.reduce((a, b) => a + b, 0) / relFeetX.length;
      const avgFootRelZ = relFeetZ.reduce((a, b) => a + b, 0) / relFeetZ.length;
      pelvisOffset = {
        x: clamp(-avgFootRelX * 0.35, -0.3, 0.3),
        y: clamp(pelvisY - L.pelvisBaseY, -0.55, 0.95),
        z: clamp(-avgFootRelZ * 0.25, -0.25, 0.25),
      };
    } else {
      pelvisValid = false;
    }

    const pelvisSc: Vec3Meters = {
      x: pelvisOffset.x,
      y: L.pelvisBaseY + pelvisOffset.y,
      z: pelvisOffset.z,
    };
    const hipLSc = addVec(pelvisSc, { x: L.hipHalfWidth, y: L.hipOffsetY, z: 0 });
    const hipRSc = addVec(pelvisSc, { x: -L.hipHalfWidth, y: L.hipOffsetY, z: 0 });

    const footLTarget = addVec(hipLSc, scaleVec(subVec(footLL, hipLL), legScale));
    const footRTarget = addVec(hipRSc, scaleVec(subVec(footRL, hipRL), legScale));
    footLTarget.y = Math.max(0, footLTarget.y);
    footRTarget.y = Math.max(0, footRTarget.y);

    const handLTarget = unrotateTorsoVec(
      scaleVec(subVec(handLL, shoulderLL), armScale),
      torsoTiltDeg,
      torsoLeanDeg,
      torsoTwistDeg,
    );
    const handRTarget = unrotateTorsoVec(
      scaleVec(subVec(handRL, shoulderRL), armScale),
      torsoTiltDeg,
      torsoLeanDeg,
      torsoTwistDeg,
    );

    const handLOk = j.handL.confidence >= minConf && j.shoulderL.confidence >= minConf * 0.5;
    const handROk = j.handR.confidence >= minConf && j.shoulderR.confidence >= minConf * 0.5;

    // Provisional clamped pose to compute consistent limb poles in StageCraft frame
    const provisional = clampBodyPose({
      pelvisOffset,
      torsoTiltDeg,
      torsoLeanDeg,
      torsoTwistDeg,
      headTiltDeg,
      headTurnDeg,
      rootYawDeg,
      handL: handLTarget,
      handR: handRTarget,
      footL: footLTarget,
      footR: footRTarget,
    });
    const core = buildProvisionalCore(provisional);

    const desiredElbowL = addVec(core.shoulderL, scaleVec(subVec(elbowLL, shoulderLL), armScale));
    const desiredElbowR = addVec(core.shoulderR, scaleVec(subVec(elbowRL, shoulderRL), armScale));
    const desiredKneeL = addVec(core.hipL, scaleVec(subVec(kneeLL, hipLL), legScale));
    const desiredKneeR = addVec(core.hipR, scaleVec(subVec(kneeRL, hipRL), legScale));

    const elbowLOk =
      handLOk &&
      j.elbowL.confidence >= minConf &&
      perpendicularDistanceToChord(core.shoulderL, core.handLTarget, desiredElbowL) >=
        POLE_MIN_PERP_DIST;
    const elbowROk =
      handROk &&
      j.elbowR.confidence >= minConf &&
      perpendicularDistanceToChord(core.shoulderR, core.handRTarget, desiredElbowR) >=
        POLE_MIN_PERP_DIST;
    const kneeLOk =
      footLOk &&
      j.kneeL.confidence >= minConf &&
      perpendicularDistanceToChord(core.hipL, provisional.footL, desiredKneeL) >=
        POLE_MIN_PERP_DIST;
    const kneeROk =
      footROk &&
      j.kneeR.confidence >= minConf &&
      perpendicularDistanceToChord(core.hipR, provisional.footR, desiredKneeR) >=
        POLE_MIN_PERP_DIST;

    rawPelvis.push(pelvisOffset);
    rawPelvisValid.push(pelvisValid);
    rawTilt.push(torsoTiltDeg);
    rawLean.push(torsoLeanDeg);
    rawTwist.push(torsoTwistDeg);
    rawHeadTilt.push(headTiltDeg);
    rawHeadTurn.push(headTurnDeg);
    rawRootYaw.push(rootYawDeg);
    rawHandL.push(handLTarget);
    rawHandLValid.push(handLOk);
    rawHandR.push(handRTarget);
    rawHandRValid.push(handROk);
    rawFootL.push(footLTarget);
    rawFootLValid.push(footLOk);
    rawFootR.push(footRTarget);
    rawFootRValid.push(footROk);

    rawElbowPoleL.push(
      elbowLOk
        ? computePoleTwistAngle(
            core.shoulderL,
            core.handLTarget,
            core.elbowPoleLDir,
            desiredElbowL,
          )
        : undefined,
    );
    rawElbowPoleR.push(
      elbowROk
        ? computePoleTwistAngle(
            core.shoulderR,
            core.handRTarget,
            core.elbowPoleRDir,
            desiredElbowR,
          )
        : undefined,
    );
    rawKneePoleL.push(
      kneeLOk
        ? computePoleTwistAngle(core.hipL, provisional.footL, KNEE_POLE_L_LOCAL, desiredKneeL)
        : undefined,
    );
    rawKneePoleR.push(
      kneeROk
        ? computePoleTwistAngle(core.hipR, provisional.footR, KNEE_POLE_R_LOCAL, desiredKneeR)
        : undefined,
    );
  }

  // Pass 3: Repair occluded / waist-up channels cleanly
  const pelvisSeries = repairVecChannel(rawPelvis, rawPelvisValid, times, NEUTRAL_A_POSE.pelvisOffset);
  const handLSeries = repairVecChannel(rawHandL, rawHandLValid, times, NEUTRAL_A_POSE.handL);
  const handRSeries = repairVecChannel(rawHandR, rawHandRValid, times, NEUTRAL_A_POSE.handR);
  const footLSeries = repairVecChannel(rawFootL, rawFootLValid, times, NEUTRAL_A_POSE.footL);
  const footRSeries = repairVecChannel(rawFootR, rawFootRValid, times, NEUTRAL_A_POSE.footR);

  const elbowPoleLUnwrapped = unwrapPoleSeries(rawElbowPoleL);
  const elbowPoleRUnwrapped = unwrapPoleSeries(rawElbowPoleR);
  const kneePoleLUnwrapped = unwrapPoleSeries(rawKneePoleL);
  const kneePoleRUnwrapped = unwrapPoleSeries(rawKneePoleR);

  // Pass 4: Optional One-Euro smoothing
  const useSmoothing = options.smoothing > 0.01 && n > 1;
  const smoothAmt = clamp(options.smoothing, 0, 1);
  const minCutoff = lerp(4.0, 0.6, smoothAmt);
  const beta = lerp(0.8, 0.02, smoothAmt);

  const fPelvis = new OneEuroVecFilter(minCutoff, beta);
  const fHandL = new OneEuroVecFilter(minCutoff, beta);
  const fHandR = new OneEuroVecFilter(minCutoff, beta);
  const fFootL = new OneEuroVecFilter(minCutoff, beta);
  const fFootR = new OneEuroVecFilter(minCutoff, beta);
  const fTilt = new OneEuroScalarFilter(minCutoff, beta);
  const fLean = new OneEuroScalarFilter(minCutoff, beta);
  const fTwist = new OneEuroScalarFilter(minCutoff, beta);
  const fHeadTilt = new OneEuroScalarFilter(minCutoff, beta);
  const fHeadTurn = new OneEuroScalarFilter(minCutoff, beta);
  const fRootYaw = new OneEuroScalarFilter(minCutoff, beta);
  const fElL = new OneEuroScalarFilter(minCutoff, beta);
  const fElR = new OneEuroScalarFilter(minCutoff, beta);
  const fKnL = new OneEuroScalarFilter(minCutoff, beta);
  const fKnR = new OneEuroScalarFilter(minCutoff, beta);

  const processedPoses: BodyPose[] = [];
  let peakYawDeg = 0;

  for (let i = 0; i < n; i++) {
    const t = times[i];
    const applyPole = (
      val: number | undefined,
      filter: OneEuroScalarFilter,
    ): number | undefined => {
      if (val === undefined) return undefined;
      return wrapPi(useSmoothing ? filter.filter(val, t) : val);
    };

    const elbowPoleL = applyPole(elbowPoleLUnwrapped[i], fElL);
    const elbowPoleR = applyPole(elbowPoleRUnwrapped[i], fElR);
    const kneePoleL = applyPole(kneePoleLUnwrapped[i], fKnL);
    const kneePoleR = applyPole(kneePoleRUnwrapped[i], fKnR);

    let pose = clampBodyPose({
      pelvisOffset: useSmoothing ? fPelvis.filter(pelvisSeries[i], t) : pelvisSeries[i],
      torsoTiltDeg: useSmoothing ? fTilt.filter(rawTilt[i], t) : rawTilt[i],
      torsoLeanDeg: useSmoothing ? fLean.filter(rawLean[i], t) : rawLean[i],
      torsoTwistDeg: useSmoothing ? fTwist.filter(rawTwist[i], t) : rawTwist[i],
      headTiltDeg: useSmoothing ? fHeadTilt.filter(rawHeadTilt[i], t) : rawHeadTilt[i],
      headTurnDeg: useSmoothing ? fHeadTurn.filter(rawHeadTurn[i], t) : rawHeadTurn[i],
      rootYawDeg: useSmoothing ? fRootYaw.filter(rawRootYaw[i], t) : rawRootYaw[i],
      handL: useSmoothing ? fHandL.filter(handLSeries[i], t) : handLSeries[i],
      handR: useSmoothing ? fHandR.filter(handRSeries[i], t) : handRSeries[i],
      footL: useSmoothing ? fFootL.filter(footLSeries[i], t) : footLSeries[i],
      footR: useSmoothing ? fFootR.filter(footRSeries[i], t) : footRSeries[i],
      ...(elbowPoleL !== undefined ? { elbowPoleL } : {}),
      ...(elbowPoleR !== undefined ? { elbowPoleR } : {}),
      ...(kneePoleL !== undefined ? { kneePoleL } : {}),
      ...(kneePoleR !== undefined ? { kneePoleR } : {}),
    });

    if (options.mirror) {
      pose = clampBodyPose(mirrorBodyPose(pose));
    }

    if (Math.abs(pose.rootYawDeg) > peakYawDeg) {
      peakYawDeg = Math.abs(pose.rootYawDeg);
    }

    processedPoses.push(pose);
  }

  // Pass 5: Adaptive RDP keyframe reduction matching StageCraft's linear blendBodyPoses
  const epsilon = DENSITY_EPSILON[options.keyframeDensity];
  const keptIndices = reduceKeyframesRdp(times, processedPoses, epsilon);
  let keyframes: RetargetedPoseKeyframe[] = keptIndices.map((idx, seqIdx) => ({
    timeSec: times[idx],
    pose: processedPoses[idx],
    name: `Mocap ${seqIdx + 1}`,
  }));

  // Pass 6: Optional BPM quantization anchored to the project beat grid
  if (options.quantizeToBpm?.enabled) {
    keyframes = quantizeReducedKeyframes(keyframes, options.quantizeToBpm).map((kf, seqIdx) => ({
      ...kf,
      name: `Mocap ${seqIdx + 1}`,
    }));
  }

  const sampledPoses = times.map((timeSec, i) => ({
    timeSec,
    pose: processedPoses[i],
  }));

  return {
    keyframes,
    sampledPoses,
    durationSec,
    stats: {
      inputFrameCount: n,
      outputKeyframeCount: keyframes.length,
      reductionRatio: n > 0 ? Number((1 - keyframes.length / n).toFixed(3)) : 0,
      averageConfidence: Number(averageConfidence.toFixed(3)),
      lowConfidenceJointCount: lowConfCount,
      peakYawDeg: Number(peakYawDeg.toFixed(1)),
    },
  };
}

/**
 * Deterministically evaluates a reduced array of retargeted keyframes using linear
 * `blendBodyPoses` interpolation (matching StageCraft's playback for mocap tracks).
 */
export function evaluateRetargetedPoseAtTime(
  keyframes: ReadonlyArray<RetargetedPoseKeyframe>,
  timeSec: number,
): BodyPose {
  if (keyframes.length === 0) return createNeutralBodyPose();
  const safeTime = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  if (keyframes.length === 1 || safeTime <= keyframes[0].timeSec) {
    return cloneBodyPose(keyframes[0].pose);
  }
  const last = keyframes[keyframes.length - 1];
  if (safeTime >= last.timeSec) {
    return cloneBodyPose(last.pose);
  }

  for (let i = 0; i < keyframes.length - 1; i++) {
    const a = keyframes[i];
    const b = keyframes[i + 1];
    if (safeTime >= a.timeSec && safeTime <= b.timeSec) {
      const span = b.timeSec - a.timeSec;
      const u = span > 1e-9 ? clamp((safeTime - a.timeSec) / span, 0, 1) : 1;
      return blendBodyPoses(a.pose, b.pose, u);
    }
  }

  return cloneBodyPose(last.pose);
}
