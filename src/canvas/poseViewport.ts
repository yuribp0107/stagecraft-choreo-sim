import type {
  DraggableJointId,
  PoseStudioCameraPreset,
  PoseStudioViewScope,
  SkeletonJointId,
  SkeletonWorldJoints,
  StageConfig,
  Vec3Meters,
} from '../types/choreography.ts';

const DEG_TO_RAD = Math.PI / 180;

export const CAMERA_PRESETS: Record<PoseStudioCameraPreset, number> = {
  front: 0,
  'three-quarter': 35,
  side: 90,
  back: 180,
};

export interface PoseViewportConfig {
  canvasWidth: number;
  canvasHeight: number;
  centerX: number;
  centerY: number;
  camDist: number;
  focusY: number;
  yawRad: number;
  pitchRad: number;
  focalPx: number;
  scope: PoseStudioViewScope;
  stage: StageConfig;
}

export interface DancerPlacement {
  stageX: number;
  stageY: number;
  totalYawDeg: number;
}

export interface ProjectedPoint2D {
  x: number;
  y: number;
  depth: number;
  scale: number;
}

export type ProjectedSkeleton2D = Record<SkeletonJointId, ProjectedPoint2D>;

const ALL_SKELETON_JOINTS: ReadonlyArray<SkeletonJointId> = [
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

export const DRAGGABLE_JOINTS: ReadonlyArray<DraggableJointId> = [
  'handL',
  'handR',
  'footL',
  'footR',
  'elbowL',
  'elbowR',
  'kneeL',
  'kneeR',
  'pelvis',
  'chest',
  'head',
];

const END_EFFECTOR_SET = new Set<DraggableJointId>(['handL', 'handR', 'footL', 'footR']);

/**
 * Computes a perspective viewport for Solo or Group Pose Studio views.
 * All pixels <-> meters projections and hit-testing live in this module.
 */
export function computePoseViewport(
  canvasWidth: number,
  canvasHeight: number,
  stage: StageConfig,
  scope: PoseStudioViewScope,
  cameraYawDeg: number,
): PoseViewportConfig {
  const safeW = Math.max(1, canvasWidth);
  const safeH = Math.max(1, canvasHeight);
  const isSolo = scope === 'solo';

  const camDist = isSolo ? 3.55 : Math.max(stage.widthMeters, stage.depthMeters) * 1.05 + 3.2;
  const focusY = isSolo ? 0.96 : 0.85;
  const pitchDeg = isSolo ? 9 : 20;
  const focalPx = isSolo
    ? Math.min(safeW, safeH) * 1.15
    : Math.min(safeW * 0.82, safeH * 1.25);

  return {
    canvasWidth: safeW,
    canvasHeight: safeH,
    centerX: safeW * 0.5,
    centerY: isSolo ? safeH * 0.54 : safeH * 0.53,
    camDist,
    focusY,
    yawRad: cameraYawDeg * DEG_TO_RAD,
    pitchRad: pitchDeg * DEG_TO_RAD,
    focalPx,
    scope,
    stage,
  };
}

/**
 * Maps dancer-local coordinates (+x anatomical left, +y up, +z forward along facing)
 * into 3D stage world coordinates (+wx Stage Left, +wy up, +wz toward Audience).
 */
export function dancerLocalToWorld(
  local: Vec3Meters,
  stageX: number,
  stageY: number,
  stageDepth: number,
  totalYawDeg: number,
): Vec3Meters {
  const rad = totalYawDeg * DEG_TO_RAD;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const originZ = stageDepth * 0.5 - stageY;

  return {
    x: stageX + local.x * c + local.z * s,
    y: local.y,
    z: originZ - local.x * s + local.z * c,
  };
}

/** Exact inverse of `dancerLocalToWorld`. */
export function worldToDancerLocal(
  world: Vec3Meters,
  stageX: number,
  stageY: number,
  stageDepth: number,
  totalYawDeg: number,
): Vec3Meters {
  const rad = totalYawDeg * DEG_TO_RAD;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const dx = world.x - stageX;
  const dz = world.z - (stageDepth * 0.5 - stageY);

  return {
    x: dx * c - dz * s,
    y: world.y,
    z: dx * s + dz * c,
  };
}

export function stagePointToWorld(
  stageX: number,
  stageY: number,
  stageDepth: number,
  heightY = 0,
): Vec3Meters {
  return {
    x: stageX,
    y: heightY,
    z: stageDepth * 0.5 - stageY,
  };
}

export function projectWorldToScreen(
  vp: PoseViewportConfig,
  world: Vec3Meters,
): ProjectedPoint2D {
  const cy = Math.cos(vp.yawRad);
  const sy = Math.sin(vp.yawRad);
  const cx = world.x * cy - world.z * sy;
  const cz = world.x * sy + world.z * cy;

  const dy = world.y - vp.focusY;
  const cp = Math.cos(vp.pitchRad);
  const sp = Math.sin(vp.pitchRad);

  const depth = Math.max(0.25, vp.camDist - (cz * cp + dy * sp));
  const yView = dy * cp - cz * sp;
  const scale = vp.focalPx / depth;

  return {
    x: vp.centerX + cx * scale,
    y: vp.centerY - yView * scale,
    depth,
    scale,
  };
}

/**
 * Projects a complete 16-joint skeleton into canvas CSS pixels.
 */
export function projectDancerSkeleton(
  vp: PoseViewportConfig,
  joints: SkeletonWorldJoints,
  placement: DancerPlacement,
): ProjectedSkeleton2D {
  const result = {} as ProjectedSkeleton2D;
  const originDepth = vp.scope === 'solo' ? 0 : vp.stage.depthMeters;
  const stageX = vp.scope === 'solo' ? 0 : placement.stageX;
  const stageY = vp.scope === 'solo' ? 0 : placement.stageY;

  for (const id of ALL_SKELETON_JOINTS) {
    const world = dancerLocalToWorld(
      joints[id],
      stageX,
      stageY,
      originDepth,
      placement.totalYawDeg,
    );
    result[id] = projectWorldToScreen(vp, world);
  }
  return result;
}

/**
 * Exact closed-form inverse of `projectWorldToScreen` + `worldToDancerLocal`
 * for a fixed camera depth plane passing through the dragged joint.
 */
export function screenToDancerLocalOnDepth(
  vp: PoseViewportConfig,
  sx: number,
  sy: number,
  targetDepth: number,
  placement: DancerPlacement,
): Vec3Meters {
  const safeDepth = Math.max(0.25, targetDepth);
  const scale = vp.focalPx / safeDepth;
  const cx = (sx - vp.centerX) / scale;
  const yView = (vp.centerY - sy) / scale;
  const czCam = vp.camDist - safeDepth;

  const cp = Math.cos(vp.pitchRad);
  const sp = Math.sin(vp.pitchRad);
  const dy = yView * cp + czCam * sp;
  const cz = -yView * sp + czCam * cp;

  const cy = Math.cos(vp.yawRad);
  const syYaw = Math.sin(vp.yawRad);
  const world: Vec3Meters = {
    x: cx * cy + cz * syYaw,
    y: dy + vp.focusY,
    z: -cx * syYaw + cz * cy,
  };

  const originDepth = vp.scope === 'solo' ? 0 : vp.stage.depthMeters;
  const stageX = vp.scope === 'solo' ? 0 : placement.stageX;
  const stageY = vp.scope === 'solo' ? 0 : placement.stageY;
  return worldToDancerLocal(world, stageX, stageY, originDepth, placement.totalYawDeg);
}

/**
 * Hit-tests draggable joints of a projected skeleton.
 * Slightly favors end effectors (hands/feet) when overlapping near secondary joints.
 */
export function hitTestPoseJoint(
  projected: ProjectedSkeleton2D,
  sx: number,
  sy: number,
  hitRadiusPx = 16,
): DraggableJointId | null {
  let bestId: DraggableJointId | null = null;
  let bestScore = Infinity;

  for (const id of DRAGGABLE_JOINTS) {
    const pt = projected[id];
    const dist = Math.hypot(sx - pt.x, sy - pt.y);
    if (dist > hitRadiusPx) continue;
    const score = END_EFFECTOR_SET.has(id) ? dist - 3 : dist;
    if (score < bestScore) {
      bestScore = score;
      bestId = id;
    }
  }

  return bestId;
}

/**
 * Hit-tests which dancer in Group view lies beneath the pointer, prioritizing closest depth.
 */
export function hitTestGroupPerformer(
  items: ReadonlyArray<{ performerId: string; projected: ProjectedSkeleton2D }>,
  sx: number,
  sy: number,
  padPx = 14,
): string | null {
  const sorted = [...items].sort((a, b) => a.projected.pelvis.depth - b.projected.pelvis.depth);

  for (const item of sorted) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const id of ALL_SKELETON_JOINTS) {
      const pt = item.projected[id];
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    if (
      sx >= minX - padPx &&
      sx <= maxX + padPx &&
      sy >= minY - padPx &&
      sy <= maxY + padPx
    ) {
      return item.performerId;
    }
  }

  return null;
}
