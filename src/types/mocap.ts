import type { BodyPose, SkeletonJointId, Vec3Meters } from './choreography.ts';

export type MocapCoordinateSystem = 'y-up-rh-meters';

export type MocapSourceKind =
  | 'mediapipe-web'
  | 'gvhmr'
  | 'flowhmr'
  | 'smpl-json'
  | 'external-json';

export type MocapModelVariant = 'lite' | 'full' | 'heavy';

export type MocapDelegateMode = 'auto' | 'gpu' | 'cpu';

export type MocapKeyframeDensity = 'compact' | 'balanced' | 'high';

export type MocapYawReference = 'first-frame' | 'camera';

export interface MocapJointSample {
  x: number;
  y: number;
  z: number;
  confidence: number;
}

export interface MocapJoint2DSample {
  x: number;
  y: number;
  confidence: number;
}

export interface MocapSourceMedia {
  fileName?: string;
  trimStartSec?: number;
  trimEndSec?: number;
  videoWidth?: number;
  videoHeight?: number;
}

export interface MocapRootImageOffset {
  x: number;
  y: number;
  scale?: number;
}

export interface MocapStageRoot2D {
  x: number;
  y: number;
  facingDeg?: number;
}

export interface MotionCaptureFrame {
  timeSec: number;
  joints: Record<SkeletonJointId, MocapJointSample>;
  headForward?: Vec3Meters;
  rootImageOffset?: MocapRootImageOffset;
  overlay2D?: Partial<Record<SkeletonJointId, MocapJoint2DSample>>;
  stageRoot2D?: MocapStageRoot2D;
}

export interface MotionCaptureClip {
  schemaVersion: 1;
  coordinateSystem: MocapCoordinateSystem;
  isWorldGrounded: boolean;
  fps: number;
  durationSec: number;
  source: MocapSourceKind;
  sourceMedia?: MocapSourceMedia;
  subjectId?: string;
  frames: MotionCaptureFrame[];
}

export type MocapValidationResult =
  | { ok: true; clip: MotionCaptureClip }
  | { ok: false; errors: string[] };

export interface MocapQuantizeOptions {
  enabled: boolean;
  bpm: number;
  offsetSec: number;
  timelineStartSec: number;
  division: 1 | 2 | 4;
}

export interface RetargetOptions {
  smoothing: number;
  keyframeDensity: MocapKeyframeDensity;
  mirror: boolean;
  yawReference: MocapYawReference;
  minConfidence: number;
  enableJumpLift: boolean;
  quantizeToBpm?: MocapQuantizeOptions;
}

export interface RetargetedPoseKeyframe {
  timeSec: number;
  pose: BodyPose;
  name?: string;
}

export interface RetargetStats {
  inputFrameCount: number;
  outputKeyframeCount: number;
  reductionRatio: number;
  averageConfidence: number;
  lowConfidenceJointCount: number;
  peakYawDeg: number;
}

export interface RetargetResult {
  keyframes: RetargetedPoseKeyframe[];
  sampledPoses: Array<{ timeSec: number; pose: BodyPose }>;
  durationSec: number;
  stats: RetargetStats;
}
