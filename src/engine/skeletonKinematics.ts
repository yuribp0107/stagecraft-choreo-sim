import type {
  BodyPose,
  BodyPoseArmHint,
  DraggableJointId,
  SkeletonWorldJoints,
  Vec3Meters,
} from '../types/choreography.ts';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export const SKELETON_BONE_LENGTHS = {
  pelvisBaseY: 0.9,
  hipOffsetY: -0.04,
  spineLen: 0.24,
  chestLen: 0.24,
  neckHeadLen: 0.24,
  shoulderHalfWidth: 0.19,
  shoulderDropY: -0.02,
  hipHalfWidth: 0.105,
  upperArmLen: 0.29,
  forearmLen: 0.27,
  thighLen: 0.44,
  shinLen: 0.44,
} as const;

const ARM_MAX_REACH =
  SKELETON_BONE_LENGTHS.upperArmLen + SKELETON_BONE_LENGTHS.forearmLen - 0.002;
const ARM_MIN_REACH = 0.06;
const LEG_MAX_TOTAL =
  SKELETON_BONE_LENGTHS.thighLen + SKELETON_BONE_LENGTHS.shinLen;

export const ELBOW_POLE_L_LOCAL: Vec3Meters = { x: 0.35, y: -0.25, z: -0.9 };
export const ELBOW_POLE_R_LOCAL: Vec3Meters = { x: -0.35, y: -0.25, z: -0.9 };
export const KNEE_POLE_L_LOCAL: Vec3Meters = { x: 0.12, y: 0.05, z: 1.0 };
export const KNEE_POLE_R_LOCAL: Vec3Meters = { x: -0.12, y: 0.05, z: 1.0 };

export const NEUTRAL_A_POSE: BodyPose = {
  pelvisOffset: { x: 0, y: 0, z: 0 },
  torsoTiltDeg: 0,
  torsoLeanDeg: 0,
  torsoTwistDeg: 0,
  headTiltDeg: 0,
  headTurnDeg: 0,
  rootYawDeg: 0,
  handL: { x: 0.24, y: -0.42, z: 0.06 },
  handR: { x: -0.24, y: -0.42, z: 0.06 },
  footL: { x: 0.13, y: 0, z: 0.02 },
  footR: { x: -0.13, y: 0, z: 0.02 },
  presetName: 'Neutra (A-Pose)',
};

function cleanZero(v: number): number {
  return Math.abs(v) < 1e-12 ? 0 : v;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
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

function crossVec(a: Vec3Meters, b: Vec3Meters): Vec3Meters {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function lenVec(a: Vec3Meters): number {
  return Math.hypot(a.x, a.y, a.z);
}

function normalizeVec(a: Vec3Meters, fallback: Vec3Meters = { x: 0, y: 1, z: 0 }): Vec3Meters {
  const len = lenVec(a);
  if (len < 1e-8) return { ...fallback };
  return { x: a.x / len, y: a.y / len, z: a.z / len };
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpVec(a: Vec3Meters, b: Vec3Meters, t: number): Vec3Meters {
  return {
    x: lerpNum(a.x, b.x, t),
    y: lerpNum(a.y, b.y, t),
    z: lerpNum(a.z, b.z, t),
  };
}

function round4(v: number): number {
  return cleanZero(Math.round(v * 10000) / 10000);
}

function roundVec(v: Vec3Meters): Vec3Meters {
  return { x: round4(v.x), y: round4(v.y), z: round4(v.z) };
}

function cloneVec(v: Vec3Meters): Vec3Meters {
  return { x: cleanZero(v.x), y: cleanZero(v.y), z: cleanZero(v.z) };
}

export function cloneBodyPose(pose: BodyPose): BodyPose {
  return {
    pelvisOffset: cloneVec(pose.pelvisOffset),
    torsoTiltDeg: cleanZero(pose.torsoTiltDeg),
    torsoLeanDeg: cleanZero(pose.torsoLeanDeg),
    torsoTwistDeg: cleanZero(pose.torsoTwistDeg),
    headTiltDeg: cleanZero(pose.headTiltDeg),
    headTurnDeg: cleanZero(pose.headTurnDeg),
    rootYawDeg: cleanZero(pose.rootYawDeg),
    handL: cloneVec(pose.handL),
    handR: cloneVec(pose.handR),
    footL: cloneVec(pose.footL),
    footR: cloneVec(pose.footR),
    ...(pose.elbowPoleL !== undefined ? { elbowPoleL: cleanZero(pose.elbowPoleL) } : {}),
    ...(pose.elbowPoleR !== undefined ? { elbowPoleR: cleanZero(pose.elbowPoleR) } : {}),
    ...(pose.kneePoleL !== undefined ? { kneePoleL: cleanZero(pose.kneePoleL) } : {}),
    ...(pose.kneePoleR !== undefined ? { kneePoleR: cleanZero(pose.kneePoleR) } : {}),
    ...(pose.presetName !== undefined ? { presetName: pose.presetName } : {}),
  };
}

export function createNeutralBodyPose(): BodyPose {
  return cloneBodyPose(NEUTRAL_A_POSE);
}

function clampHandVector(v: Vec3Meters): Vec3Meters {
  const len = lenVec(v);
  if (len < 1e-6) {
    return { x: 0, y: -ARM_MIN_REACH, z: 0.04 };
  }
  const clampedLen = clamp(len, ARM_MIN_REACH, ARM_MAX_REACH);
  const scale = clampedLen / len;
  return roundVec({ x: v.x * scale, y: v.y * scale, z: v.z * scale });
}

export function clampBodyPose(pose: BodyPose): BodyPose {
  return {
    pelvisOffset: roundVec({
      x: clamp(pose.pelvisOffset.x, -0.45, 0.45),
      y: clamp(pose.pelvisOffset.y, -0.55, 0.95),
      z: clamp(pose.pelvisOffset.z, -0.45, 0.45),
    }),
    torsoTiltDeg: round4(clamp(pose.torsoTiltDeg, -45, 45)),
    torsoLeanDeg: round4(clamp(pose.torsoLeanDeg, -45, 60)),
    torsoTwistDeg: round4(clamp(pose.torsoTwistDeg, -65, 65)),
    headTiltDeg: round4(clamp(pose.headTiltDeg, -35, 35)),
    headTurnDeg: round4(clamp(pose.headTurnDeg, -60, 60)),
    rootYawDeg: round4(clamp(pose.rootYawDeg, -1800, 1800)),
    handL: clampHandVector(pose.handL),
    handR: clampHandVector(pose.handR),
    footL: roundVec({
      x: clamp(pose.footL.x, -0.95, 0.95),
      y: clamp(pose.footL.y, 0, 1.35),
      z: clamp(pose.footL.z, -0.95, 0.95),
    }),
    footR: roundVec({
      x: clamp(pose.footR.x, -0.95, 0.95),
      y: clamp(pose.footR.y, 0, 1.35),
      z: clamp(pose.footR.z, -0.95, 0.95),
    }),
    ...(pose.elbowPoleL !== undefined
      ? { elbowPoleL: round4(clamp(pose.elbowPoleL, -Math.PI, Math.PI)) }
      : {}),
    ...(pose.elbowPoleR !== undefined
      ? { elbowPoleR: round4(clamp(pose.elbowPoleR, -Math.PI, Math.PI)) }
      : {}),
    ...(pose.kneePoleL !== undefined
      ? { kneePoleL: round4(clamp(pose.kneePoleL, -Math.PI, Math.PI)) }
      : {}),
    ...(pose.kneePoleR !== undefined
      ? { kneePoleR: round4(clamp(pose.kneePoleR, -Math.PI, Math.PI)) }
      : {}),
    ...(pose.presetName !== undefined && pose.presetName.trim().length > 0
      ? { presetName: pose.presetName }
      : {}),
  };
}

/**
 * Forward torso rotation: yaw (twist around +Y) -> pitch (lean toward +Z) -> roll (tilt toward +X).
 */
export function rotateTorsoVec(
  v: Vec3Meters,
  tiltDeg: number,
  leanDeg: number,
  twistDeg: number,
): Vec3Meters {
  const ty = twistDeg * DEG_TO_RAD;
  const cy = Math.cos(ty);
  const sy = Math.sin(ty);
  const x1 = v.x * cy + v.z * sy;
  const y1 = v.y;
  const z1 = -v.x * sy + v.z * cy;

  const px = leanDeg * DEG_TO_RAD;
  const cp = Math.cos(px);
  const sp = Math.sin(px);
  const x2 = x1;
  const y2 = y1 * cp - z1 * sp;
  const z2 = y1 * sp + z1 * cp;

  const rz = tiltDeg * DEG_TO_RAD;
  const cr = Math.cos(rz);
  const sr = Math.sin(rz);
  return {
    x: x2 * cr + y2 * sr,
    y: -x2 * sr + y2 * cr,
    z: z2,
  };
}

/** Exact inverse (transpose) of `rotateTorsoVec`. */
export function unrotateTorsoVec(
  v: Vec3Meters,
  tiltDeg: number,
  leanDeg: number,
  twistDeg: number,
): Vec3Meters {
  const rz = tiltDeg * DEG_TO_RAD;
  const cr = Math.cos(rz);
  const sr = Math.sin(rz);
  const x1 = v.x * cr - v.y * sr;
  const y1 = v.x * sr + v.y * cr;
  const z1 = v.z;

  const px = leanDeg * DEG_TO_RAD;
  const cp = Math.cos(px);
  const sp = Math.sin(px);
  const x2 = x1;
  const y2 = y1 * cp + z1 * sp;
  const z2 = -y1 * sp + z1 * cp;

  const ty = twistDeg * DEG_TO_RAD;
  const cy = Math.cos(ty);
  const sy = Math.sin(ty);
  return {
    x: x2 * cy - z2 * sy,
    y: y2,
    z: x2 * sy + z2 * cy,
  };
}

function orthogonalizeAgainst(vec: Vec3Meters, unitDir: Vec3Meters): Vec3Meters {
  const proj = dotVec(vec, unitDir);
  const ortho = subVec(vec, scaleVec(unitDir, proj));
  if (lenVec(ortho) > 1e-6) {
    return normalizeVec(ortho);
  }
  const fallback =
    Math.abs(unitDir.z) < 0.85 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
  const fProj = dotVec(fallback, unitDir);
  return normalizeVec(subVec(fallback, scaleVec(unitDir, fProj)));
}

function rotateAroundUnitAxis(
  vec: Vec3Meters,
  unitAxis: Vec3Meters,
  angleRad: number,
): Vec3Meters {
  if (Math.abs(angleRad) < 1e-9) return vec;
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const kCrossV = crossVec(unitAxis, vec);
  const kDotV = dotVec(unitAxis, vec);
  return {
    x: vec.x * c + kCrossV.x * s + unitAxis.x * kDotV * (1 - c),
    y: vec.y * c + kCrossV.y * s + unitAxis.y * kDotV * (1 - c),
    z: vec.z * c + kCrossV.z * s + unitAxis.z * kDotV * (1 - c),
  };
}

/**
 * Analytical 3D two-bone inverse kinematics solver using the law of cosines.
 * Guarantees |mid - root| === len1 and |end - mid| === len2.
 */
export function solveTwoBoneIk(
  root: Vec3Meters,
  target: Vec3Meters,
  len1: number,
  len2: number,
  poleDir: Vec3Meters,
  poleTwistRad = 0,
): { mid: Vec3Meters; end: Vec3Meters } {
  const delta = subVec(target, root);
  const rawDist = lenVec(delta);
  const dir = rawDist > 1e-6 ? scaleVec(delta, 1 / rawDist) : { x: 0, y: -1, z: 0 };

  const minDist = Math.abs(len1 - len2) + 0.02;
  const maxDist = len1 + len2 - 0.002;
  const d = clamp(rawDist, minDist, maxDist);

  const end = addVec(root, scaleVec(dir, d));
  const baseBend = orthogonalizeAgainst(poleDir, dir);
  const bendAxis = normalizeVec(rotateAroundUnitAxis(baseBend, dir, poleTwistRad));

  const along = (len1 * len1 + d * d - len2 * len2) / (2 * d);
  const perp = Math.sqrt(Math.max(0, len1 * len1 - along * along));
  const mid = addVec(addVec(root, scaleVec(dir, along)), scaleVec(bendAxis, perp));

  return { mid, end };
}

interface LimbGeometry {
  shoulderL: Vec3Meters;
  shoulderR: Vec3Meters;
  hipL: Vec3Meters;
  hipR: Vec3Meters;
  pelvis: Vec3Meters;
  spine: Vec3Meters;
  chest: Vec3Meters;
  head: Vec3Meters;
  handLTarget: Vec3Meters;
  handRTarget: Vec3Meters;
  elbowPoleLDir: Vec3Meters;
  elbowPoleRDir: Vec3Meters;
}

function buildCoreGeometry(pose: BodyPose): LimbGeometry {
  const L = SKELETON_BONE_LENGTHS;
  const { torsoTiltDeg, torsoLeanDeg, torsoTwistDeg, headTiltDeg } = pose;

  const pelvis: Vec3Meters = {
    x: pose.pelvisOffset.x,
    y: L.pelvisBaseY + pose.pelvisOffset.y,
    z: pose.pelvisOffset.z,
  };

  const spineOffset = rotateTorsoVec(
    { x: 0, y: L.spineLen, z: 0 },
    torsoTiltDeg * 0.55,
    torsoLeanDeg * 0.55,
    torsoTwistDeg * 0.45,
  );
  const spine = addVec(pelvis, spineOffset);

  const chestOffset = rotateTorsoVec(
    { x: 0, y: L.chestLen, z: 0 },
    torsoTiltDeg,
    torsoLeanDeg,
    torsoTwistDeg,
  );
  const chest = addVec(spine, chestOffset);

  const headLocal = rotateTorsoVec(
    { x: 0, y: L.neckHeadLen, z: 0 },
    headTiltDeg,
    torsoLeanDeg * 0.12,
    0,
  );
  const head = addVec(
    chest,
    rotateTorsoVec(headLocal, torsoTiltDeg, torsoLeanDeg, torsoTwistDeg),
  );

  const shoulderL = addVec(
    chest,
    rotateTorsoVec(
      { x: L.shoulderHalfWidth, y: L.shoulderDropY, z: 0 },
      torsoTiltDeg,
      torsoLeanDeg,
      torsoTwistDeg,
    ),
  );
  const shoulderR = addVec(
    chest,
    rotateTorsoVec(
      { x: -L.shoulderHalfWidth, y: L.shoulderDropY, z: 0 },
      torsoTiltDeg,
      torsoLeanDeg,
      torsoTwistDeg,
    ),
  );

  const hipL = addVec(pelvis, { x: L.hipHalfWidth, y: L.hipOffsetY, z: 0 });
  const hipR = addVec(pelvis, { x: -L.hipHalfWidth, y: L.hipOffsetY, z: 0 });

  const handLTarget = addVec(
    shoulderL,
    rotateTorsoVec(pose.handL, torsoTiltDeg, torsoLeanDeg, torsoTwistDeg),
  );
  const handRTarget = addVec(
    shoulderR,
    rotateTorsoVec(pose.handR, torsoTiltDeg, torsoLeanDeg, torsoTwistDeg),
  );

  const elbowPoleLDir = rotateTorsoVec(
    ELBOW_POLE_L_LOCAL,
    torsoTiltDeg,
    torsoLeanDeg,
    torsoTwistDeg,
  );
  const elbowPoleRDir = rotateTorsoVec(
    ELBOW_POLE_R_LOCAL,
    torsoTiltDeg,
    torsoLeanDeg,
    torsoTwistDeg,
  );

  return {
    pelvis,
    spine,
    chest,
    head,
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

/**
 * Evaluates all 16 anatomical joints in dancer-local space (meters) with fixed bone lengths.
 */
export function solveSkeletonJoints(pose: BodyPose): SkeletonWorldJoints {
  const L = SKELETON_BONE_LENGTHS;
  const g = buildCoreGeometry(pose);

  const armL = solveTwoBoneIk(
    g.shoulderL,
    g.handLTarget,
    L.upperArmLen,
    L.forearmLen,
    g.elbowPoleLDir,
    pose.elbowPoleL ?? 0,
  );
  const armR = solveTwoBoneIk(
    g.shoulderR,
    g.handRTarget,
    L.upperArmLen,
    L.forearmLen,
    g.elbowPoleRDir,
    pose.elbowPoleR ?? 0,
  );
  const legL = solveTwoBoneIk(
    g.hipL,
    pose.footL,
    L.thighLen,
    L.shinLen,
    KNEE_POLE_L_LOCAL,
    pose.kneePoleL ?? 0,
  );
  const legR = solveTwoBoneIk(
    g.hipR,
    pose.footR,
    L.thighLen,
    L.shinLen,
    KNEE_POLE_R_LOCAL,
    pose.kneePoleR ?? 0,
  );

  return {
    pelvis: g.pelvis,
    spine: g.spine,
    chest: g.chest,
    head: g.head,
    shoulderL: g.shoulderL,
    elbowL: armL.mid,
    handL: armL.end,
    shoulderR: g.shoulderR,
    elbowR: armR.mid,
    handR: armR.end,
    hipL: g.hipL,
    kneeL: legL.mid,
    footL: legL.end,
    hipR: g.hipR,
    kneeR: legR.mid,
    footR: legR.end,
  };
}

export function computePoleTwistAngle(
  root: Vec3Meters,
  end: Vec3Meters,
  basePole: Vec3Meters,
  desiredMid: Vec3Meters,
): number {
  const chord = subVec(end, root);
  if (lenVec(chord) < 1e-6) return 0;
  const dir = normalizeVec(chord);
  const baseBend = orthogonalizeAgainst(basePole, dir);
  const targetBend = orthogonalizeAgainst(subVec(desiredMid, root), dir);
  const cosAngle = clamp(dotVec(baseBend, targetBend), -1, 1);
  const sinAngle = dotVec(dir, crossVec(baseBend, targetBend));
  return clamp(Math.atan2(sinAngle, cosAngle), -Math.PI, Math.PI);
}

/**
 * Translates dragging any supported joint to a new anatomically clamped BodyPose.
 * Preserves fixed bone lengths through `solveSkeletonJoints`.
 */
export function applyJointDragToBodyPose(
  pose: BodyPose,
  jointId: DraggableJointId,
  targetLocal: Vec3Meters,
): BodyPose {
  const L = SKELETON_BONE_LENGTHS;
  const next = cloneBodyPose(pose);
  delete next.presetName;

  const g = buildCoreGeometry(next);
  const { torsoTiltDeg, torsoLeanDeg, torsoTwistDeg } = next;

  if (jointId === 'handL') {
    const rel = unrotateTorsoVec(
      subVec(targetLocal, g.shoulderL),
      torsoTiltDeg,
      torsoLeanDeg,
      torsoTwistDeg,
    );
    next.handL = clampHandVector(rel);
    return clampBodyPose(next);
  }

  if (jointId === 'handR') {
    const rel = unrotateTorsoVec(
      subVec(targetLocal, g.shoulderR),
      torsoTiltDeg,
      torsoLeanDeg,
      torsoTwistDeg,
    );
    next.handR = clampHandVector(rel);
    return clampBodyPose(next);
  }

  if (jointId === 'footL' || jointId === 'footR') {
    const hip = jointId === 'footL' ? g.hipL : g.hipR;
    const grounded: Vec3Meters = {
      x: targetLocal.x,
      y: Math.max(0, targetLocal.y),
      z: targetLocal.z,
    };
    const delta = subVec(grounded, hip);
    const maxReach = LEG_MAX_TOTAL + 0.15;
    const dist = lenVec(delta);
    const clampedTarget =
      dist > maxReach ? addVec(hip, scaleVec(delta, maxReach / dist)) : grounded;
    if (jointId === 'footL') {
      next.footL = { ...clampedTarget, y: Math.max(0, clampedTarget.y) };
    } else {
      next.footR = { ...clampedTarget, y: Math.max(0, clampedTarget.y) };
    }
    return clampBodyPose(next);
  }

  if (jointId === 'elbowL' || jointId === 'elbowR') {
    const isLeft = jointId === 'elbowL';
    const shoulder = isLeft ? g.shoulderL : g.shoulderR;
    const handTarget = isLeft ? g.handLTarget : g.handRTarget;
    const poleDir = isLeft ? g.elbowPoleLDir : g.elbowPoleRDir;
    const armTotal = L.upperArmLen + L.forearmLen;
    const chord = subVec(handTarget, shoulder);
    const chordLen = lenVec(chord);
    let effectiveEnd = handTarget;
    if (chordLen > armTotal * 0.96) {
      const dir = normalizeVec(chord);
      effectiveEnd = addVec(shoulder, scaleVec(dir, armTotal * 0.88));
      const rel = unrotateTorsoVec(
        subVec(effectiveEnd, shoulder),
        torsoTiltDeg,
        torsoLeanDeg,
        torsoTwistDeg,
      );
      if (isLeft) next.handL = clampHandVector(rel);
      else next.handR = clampHandVector(rel);
    }
    const twist = computePoleTwistAngle(shoulder, effectiveEnd, poleDir, targetLocal);
    if (isLeft) next.elbowPoleL = twist;
    else next.elbowPoleR = twist;
    return clampBodyPose(next);
  }

  if (jointId === 'kneeL' || jointId === 'kneeR') {
    const isLeft = jointId === 'kneeL';
    const hip = isLeft ? g.hipL : g.hipR;
    const foot = isLeft ? next.footL : next.footR;
    const poleDir = isLeft ? KNEE_POLE_L_LOCAL : KNEE_POLE_R_LOCAL;
    const chord = subVec(foot, hip);
    const chordLen = lenVec(chord);
    let effectiveEnd = foot;
    if (chordLen > LEG_MAX_TOTAL * 0.96) {
      const dir = normalizeVec(chord);
      effectiveEnd = addVec(hip, scaleVec(dir, LEG_MAX_TOTAL * 0.88));
      effectiveEnd.y = Math.max(0, effectiveEnd.y);
      if (isLeft) next.footL = effectiveEnd;
      else next.footR = effectiveEnd;
    }
    const twist = computePoleTwistAngle(hip, effectiveEnd, poleDir, targetLocal);
    if (isLeft) next.kneePoleL = twist;
    else next.kneePoleR = twist;
    return clampBodyPose(next);
  }

  if (jointId === 'pelvis') {
    next.pelvisOffset = {
      x: targetLocal.x,
      y: targetLocal.y - L.pelvisBaseY,
      z: targetLocal.z,
    };
    return clampBodyPose(next);
  }

  if (jointId === 'chest') {
    const delta = subVec(targetLocal, g.pelvis);
    const safeY = Math.max(0.15, delta.y);
    next.torsoTiltDeg = Math.atan2(delta.x, safeY) * RAD_TO_DEG;
    next.torsoLeanDeg = Math.atan2(delta.z, Math.hypot(delta.x, safeY)) * RAD_TO_DEG;
    return clampBodyPose(next);
  }

  // head
  const relHead = unrotateTorsoVec(
    subVec(targetLocal, g.chest),
    torsoTiltDeg,
    torsoLeanDeg,
    torsoTwistDeg,
  );
  next.headTiltDeg = Math.atan2(relHead.x, Math.max(0.1, relHead.y)) * RAD_TO_DEG;
  return clampBodyPose(next);
}

function mirrorPresetLabel(label: string | undefined): string | undefined {
  if (!label) return undefined;
  if (label.includes('Izq.')) return label.replace('Izq.', 'Der.');
  if (label.includes('Der.')) return label.replace('Der.', 'Izq.');
  if (label.includes('Izquierda')) return label.replace('Izquierda', 'Derecha');
  if (label.includes('Derecha')) return label.replace('Derecha', 'Izquierda');
  return label;
}

/**
 * Mirrors a pose across the anatomical sagittal plane (x = 0).
 * Mathematically an involution: mirrorBodyPose(mirrorBodyPose(p)) equals p.
 */
export function mirrorBodyPose(pose: BodyPose): BodyPose {
  const mirroredPreset = mirrorPresetLabel(pose.presetName);
  return {
    pelvisOffset: {
      x: cleanZero(-pose.pelvisOffset.x),
      y: cleanZero(pose.pelvisOffset.y),
      z: cleanZero(pose.pelvisOffset.z),
    },
    torsoTiltDeg: cleanZero(-pose.torsoTiltDeg),
    torsoLeanDeg: cleanZero(pose.torsoLeanDeg),
    torsoTwistDeg: cleanZero(-pose.torsoTwistDeg),
    headTiltDeg: cleanZero(-pose.headTiltDeg),
    headTurnDeg: cleanZero(-pose.headTurnDeg),
    rootYawDeg: cleanZero(-pose.rootYawDeg),
    handL: {
      x: cleanZero(-pose.handR.x),
      y: cleanZero(pose.handR.y),
      z: cleanZero(pose.handR.z),
    },
    handR: {
      x: cleanZero(-pose.handL.x),
      y: cleanZero(pose.handL.y),
      z: cleanZero(pose.handL.z),
    },
    footL: {
      x: cleanZero(-pose.footR.x),
      y: cleanZero(pose.footR.y),
      z: cleanZero(pose.footR.z),
    },
    footR: {
      x: cleanZero(-pose.footL.x),
      y: cleanZero(pose.footL.y),
      z: cleanZero(pose.footL.z),
    },
    ...(pose.elbowPoleR !== undefined ? { elbowPoleL: cleanZero(-pose.elbowPoleR) } : {}),
    ...(pose.elbowPoleL !== undefined ? { elbowPoleR: cleanZero(-pose.elbowPoleL) } : {}),
    ...(pose.kneePoleR !== undefined ? { kneePoleL: cleanZero(-pose.kneePoleR) } : {}),
    ...(pose.kneePoleL !== undefined ? { kneePoleR: cleanZero(-pose.kneePoleL) } : {}),
    ...(mirroredPreset !== undefined ? { presetName: mirroredPreset } : {}),
  };
}

/**
 * Spherical interpolation around the shoulder so arms arc outward around the body
 * instead of slicing through the chest or head during opposite transitions.
 */
function slerpHandVec(
  a: Vec3Meters,
  b: Vec3Meters,
  t: number,
  outwardSign: 1 | -1,
): Vec3Meters {
  const lenA = lenVec(a);
  const lenB = lenVec(b);
  const outLen = lerpNum(lenA, lenB, t);
  if (lenA < 1e-6 || lenB < 1e-6) {
    return scaleVec(normalizeVec(lerpVec(a, b, t), { x: outwardSign, y: -1, z: 0 }), outLen);
  }
  const uA = scaleVec(a, 1 / lenA);
  const uB = scaleVec(b, 1 / lenB);
  const dot = clamp(dotVec(uA, uB), -1, 1);

  if (dot > 0.9995) {
    return scaleVec(normalizeVec(lerpVec(uA, uB, t), uA), outLen);
  }

  let dir: Vec3Meters;
  if (dot < -0.995) {
    const outwardBias: Vec3Meters = { x: outwardSign, y: 0, z: 0.25 };
    const ortho = orthogonalizeAgainst(outwardBias, uA);
    const theta = Math.PI * t;
    dir = addVec(scaleVec(uA, Math.cos(theta)), scaleVec(ortho, Math.sin(theta)));
  } else {
    const theta = Math.acos(dot);
    const sinTheta = Math.sin(theta);
    const wA = Math.sin((1 - t) * theta) / sinTheta;
    const wB = Math.sin(t * theta) / sinTheta;
    dir = addVec(scaleVec(uA, wA), scaleVec(uB, wB));
  }

  return scaleVec(normalizeVec(dir, uA), outLen);
}

/**
 * Deterministic smooth blend between two poses using spherical arm interpolation.
 */
export function blendBodyPoses(poseA: BodyPose, poseB: BodyPose, tRaw: number): BodyPose {
  const t = clamp(tRaw, 0, 1);
  if (t <= 0) return cloneBodyPose(poseA);
  if (t >= 1) return cloneBodyPose(poseB);

  const blendOpt = (a?: number, b?: number): number | undefined => {
    if (a === undefined && b === undefined) return undefined;
    return lerpNum(a ?? 0, b ?? 0, t);
  };

  const elbowPoleL = blendOpt(poseA.elbowPoleL, poseB.elbowPoleL);
  const elbowPoleR = blendOpt(poseA.elbowPoleR, poseB.elbowPoleR);
  const kneePoleL = blendOpt(poseA.kneePoleL, poseB.kneePoleL);
  const kneePoleR = blendOpt(poseA.kneePoleR, poseB.kneePoleR);

  const blended: BodyPose = {
    pelvisOffset: lerpVec(poseA.pelvisOffset, poseB.pelvisOffset, t),
    torsoTiltDeg: lerpNum(poseA.torsoTiltDeg, poseB.torsoTiltDeg, t),
    torsoLeanDeg: lerpNum(poseA.torsoLeanDeg, poseB.torsoLeanDeg, t),
    torsoTwistDeg: lerpNum(poseA.torsoTwistDeg, poseB.torsoTwistDeg, t),
    headTiltDeg: lerpNum(poseA.headTiltDeg, poseB.headTiltDeg, t),
    headTurnDeg: lerpNum(poseA.headTurnDeg, poseB.headTurnDeg, t),
    rootYawDeg: lerpNum(poseA.rootYawDeg, poseB.rootYawDeg, t),
    handL: slerpHandVec(poseA.handL, poseB.handL, t, 1),
    handR: slerpHandVec(poseA.handR, poseB.handR, t, -1),
    footL: lerpVec(poseA.footL, poseB.footL, t),
    footR: lerpVec(poseA.footR, poseB.footR, t),
    ...(elbowPoleL !== undefined ? { elbowPoleL } : {}),
    ...(elbowPoleR !== undefined ? { elbowPoleR } : {}),
    ...(kneePoleL !== undefined ? { kneePoleL } : {}),
    ...(kneePoleR !== undefined ? { kneePoleR } : {}),
    ...(t < 0.5 && poseA.presetName
      ? { presetName: poseA.presetName }
      : t >= 0.5 && poseB.presetName
        ? { presetName: poseB.presetName }
        : {}),
  };

  return clampBodyPose(blended);
}

/**
 * Computes compact top-down arm reach offsets relative to dancer pelvis for Stage 2D cues.
 */
export function computeBodyPoseArmHint(pose: BodyPose): BodyPoseArmHint {
  const joints = solveSkeletonJoints(pose);
  const leftX = joints.handL.x - joints.pelvis.x;
  const leftZ = joints.handL.z - joints.pelvis.z;
  const rightX = joints.handR.x - joints.pelvis.x;
  const rightZ = joints.handR.z - joints.pelvis.z;
  const avgRelY = (pose.handL.y + pose.handR.y) * 0.5;
  const elevationNorm = clamp((avgRelY + 0.55) / 1.1, 0, 1);

  return {
    leftX: round4(leftX),
    leftZ: round4(leftZ),
    rightX: round4(rightX),
    rightZ: round4(rightZ),
    elevationNorm: round4(elevationNorm),
  };
}
