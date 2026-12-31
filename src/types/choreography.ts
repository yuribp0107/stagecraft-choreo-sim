export type EasingType = 'linear' | 'easeInOutQuad' | 'easeInOutCubic';

export type FormationPresetType =
  | 'v-formation'
  | 'diamond'
  | 'staggered-lines'
  | 'circle';

export type StageViewMode = 'audience' | 'mirror';

export type PlaybackRate = 0.5 | 0.75 | 1 | 1.25;

export interface Vec2Meters {
  x: number;
  y: number;
}

export interface BezierControlPoint {
  x: number;
  y: number;
}

export interface StageConfig {
  widthMeters: number;
  depthMeters: number;
  gridStepMeters: number;
  maxSafeSpeedMs: number;
  defaultPerformerRadiusM: number;
}

export interface AudioConfig {
  bpm: number;
  offsetSec: number;
  countsPerPhrase: number;
  fileName?: string;
  durationSec?: number;
  detectedBpm?: number;
  detectedOffsetSec?: number;
  loopEnabled: boolean;
  loopStartSec: number;
  loopEndSec: number;
}

export interface Performer {
  id: string;
  name: string;
  label: string;
  color: string;
  radiusMeters: number;
}

export interface Vec3Meters {
  x: number;
  y: number;
  z: number;
}

export type SkeletonJointId =
  | 'pelvis'
  | 'spine'
  | 'chest'
  | 'head'
  | 'shoulderL'
  | 'elbowL'
  | 'handL'
  | 'shoulderR'
  | 'elbowR'
  | 'handR'
  | 'hipL'
  | 'kneeL'
  | 'footL'
  | 'hipR'
  | 'kneeR'
  | 'footR';

export type DraggableJointId =
  | 'pelvis'
  | 'chest'
  | 'head'
  | 'elbowL'
  | 'handL'
  | 'elbowR'
  | 'handR'
  | 'kneeL'
  | 'footL'
  | 'kneeR'
  | 'footR';

export interface BodyPose {
  /** Pelvis offset from base standing height (x: +left/-right, y: height delta, z: +forward/-back). */
  pelvisOffset: Vec3Meters;
  /** Torso lateral tilt deg (-45..45, + toward dancer left), forward lean deg (-45..60), twist deg (-65..65). */
  torsoTiltDeg: number;
  torsoLeanDeg: number;
  torsoTwistDeg: number;
  /** Head lateral tilt deg (-35..35) and turn deg (-60..60). */
  headTiltDeg: number;
  headTurnDeg: number;
  /** Extra local spin/yaw offset in deg (-1800..1800) independent of Stage 2D facingDeg. */
  rootYawDeg: number;
  /** Shoulder-anchored torso-local hand targets (meters). */
  handL: Vec3Meters;
  handR: Vec3Meters;
  /** Ground-anchored dancer-local foot targets (meters, y >= 0). */
  footL: Vec3Meters;
  footR: Vec3Meters;
  /** Optional pole twist angles (radians, -PI..PI) for manual elbow/knee orientation. */
  elbowPoleL?: number;
  elbowPoleR?: number;
  kneePoleL?: number;
  kneePoleR?: number;
  /** Optional descriptive label (e.g., "Brazos Arriba"). */
  presetName?: string;
}

export type SkeletonWorldJoints = Record<SkeletonJointId, Vec3Meters>;

export interface BodyPoseKeyframe {
  id: string;
  timeSec: number;
  easing: EasingType;
  name?: string;
  /** Optional origin tag; omitted or 'manual' for hand-authored poses, 'mocap' for captured pose tracks. */
  source?: 'manual' | 'mocap';
  pose: BodyPose;
}

export type StaticPosePresetId =
  | 'neutral'
  | 'arms-up'
  | 't-pose'
  | 'lunge-right'
  | 'lunge-left'
  | 'jump-star'
  | 'crouch-low'
  | 'arabesque'
  | 'hip-pop'
  | 'finale-hit';

export type DanceStepPresetId =
  | 'basic-groove'
  | 'side-step'
  | 'box-step'
  | 'spin-turn'
  | 'jump-pop'
  | 'arm-wave'
  | 'walk-stride'
  | 'vogue-hit';

export interface DanceStepClip {
  id: string;
  presetId: DanceStepPresetId;
  startTimeSec: number;
  endTimeSec: number;
  beatsPerCycle: number;
  intensity: number;
  mirrored?: boolean;
}

export type PoseStudioViewScope = 'solo' | 'group';
export type PoseStudioCameraPreset = 'front' | 'three-quarter' | 'side' | 'back';

export interface BodyPoseArmHint {
  /** Local 2D arm reach offsets (meters) relative to dancer center for subtle top-down cues. */
  leftX: number;
  leftZ: number;
  rightX: number;
  rightZ: number;
  elevationNorm: number;
}

export interface PerformerPose {
  x: number;
  y: number;
  facingDeg: number;
  /**
   * Optional quadratic Bezier control point (meters) governing the outgoing
   * transition from this keyframe to the next keyframe.
   * When omitted, the transition is linear (control point defaults to chord midpoint).
   */
  controlPoint?: BezierControlPoint;
  /** Optional articulated body pose anchored to this stage keyframe. */
  bodyPose?: BodyPose;
}

export interface Keyframe {
  id: string;
  name: string;
  timeSec: number;
  /** Easing applied to the outgoing segment starting at this keyframe. */
  easing: EasingType;
  poses: Record<string, PerformerPose>;
}

export interface ChoreographyProject {
  schemaVersion: 1;
  id: string;
  name: string;
  stage: StageConfig;
  audio: AudioConfig;
  performers: Performer[];
  keyframes: Keyframe[];
  /** Optional intermediate body-pose tracks per performer id. */
  poseTracks?: Record<string, BodyPoseKeyframe[]>;
  /** Optional cyclic dance step clips per performer id. */
  stepClips?: Record<string, DanceStepClip[]>;
}

export interface EightCountPosition {
  beat: number;
  eightCount: number;
  beatInCount: number;
  label: string;
}

export interface EvaluatedPerformerState {
  performerId: string;
  x: number;
  y: number;
  facingDeg: number;
  speedMs: number;
  isMoving: boolean;
  bodyPose: BodyPose;
  activeStepName?: string;
  armHint: BodyPoseArmHint;
}

export interface FrameSnapshot {
  timeSec: number;
  beat: number;
  eightCount: number;
  beatInCount: number;
  eightCountLabel: string;
  segmentIndex: number;
  segmentProgress: number;
  performers: Record<string, EvaluatedPerformerState>;
}

export interface TrajectorySample {
  u: number;
  s: number;
  timeSec: number;
  x: number;
  y: number;
  speedMs: number;
}

export interface PerformerSegmentTrajectory {
  segmentIndex: number;
  fromKeyframeId: string;
  toKeyframeId: string;
  performerId: string;
  easing: EasingType;
  start: Vec2Meters;
  controlPoint: BezierControlPoint;
  end: Vec2Meters;
  hasCustomControlPoint: boolean;
  startTimeSec: number;
  endTimeSec: number;
  arcLengthMeters: number;
  averageSpeedMs: number;
  peakSpeedMs: number;
  peakTimeSec: number;
  peakPosition: Vec2Meters;
  samples: TrajectorySample[];
}

export interface CollisionEvent {
  id: string;
  segmentIndex: number;
  fromKeyframeId: string;
  toKeyframeId: string;
  performerA: string;
  performerB: string;
  timeSec: number;
  beat: number;
  eightCountLabel: string;
  minDistanceMeters: number;
  requiredClearanceMeters: number;
  clearanceDeficitMeters: number;
  midpoint: Vec2Meters;
  positionA: Vec2Meters;
  positionB: Vec2Meters;
}

export interface SpeedWarning {
  id: string;
  segmentIndex: number;
  fromKeyframeId: string;
  toKeyframeId: string;
  performerId: string;
  peakSpeedMs: number;
  averageSpeedMs: number;
  thresholdMs: number;
  arcLengthMeters: number;
  peakTimeSec: number;
  peakPosition: Vec2Meters;
}

export interface AutoAvoidancePatch {
  keyframeId: string;
  performerId: string;
  controlPoint: BezierControlPoint;
}

export interface AutoAvoidanceResult {
  patches: AutoAvoidancePatch[];
  resolvedCollisionsCount: number;
  remainingCollisionsCount: number;
  updatedProject: ChoreographyProject;
}

export interface SpatialDiagnostics {
  collisions: CollisionEvent[];
  speedWarnings: SpeedWarning[];
  maxPeakSpeedMs: number;
}

export type SchemaValidationResult =
  | { ok: true; project: ChoreographyProject }
  | { ok: false; errors: string[] };

export type TimingSyncMode =
  | 'preserve-beats'
  | 'fit-to-audio-8counts'
  | 'snap-to-beats';

export interface AudioBeatAnalysis {
  bpm: number;
  offsetSec: number;
  confidence: number;
  durationSec: number;
  totalBeats: number;
  totalEightCounts: number;
  beatTimesSec: number[];
  eightCountTimesSec: number[];
}

export interface KeyframeTimingPreviewRow {
  keyframeId: string;
  name: string;
  previousTimeSec: number;
  nextTimeSec: number;
  previousCountLabel: string;
  nextCountLabel: string;
}

export interface RehearsalTrackPreset {
  id: string;
  name: string;
  genre: string;
  bpm: number;
  offsetSec: number;
  eightCounts: number;
  description: string;
}

export type VideoExportResolution = '720p' | '1080p';
export type VideoExportFps = 30 | 60;
export type VideoExportFormat = 'auto' | 'webm' | 'mp4';
export type VideoExportRange = 'full' | 'loop';

export interface VideoExportOptions {
  resolution: VideoExportResolution;
  fps: VideoExportFps;
  format: VideoExportFormat;
  range: VideoExportRange;
  viewMode: StageViewMode;
  showGrid: boolean;
  showOnionSkin: boolean;
  showSafetyRings: boolean;
  showBezierHandles: boolean;
  showHudOverlay: boolean;
  includeAudio: boolean;
  includeMetronome: boolean;
  playbackRate: PlaybackRate;
  exportSource?: 'stage-2d' | 'pose-studio';
  poseStudioScope?: PoseStudioViewScope;
  poseStudioCameraYawDeg?: number;
  poseStudioPerformerId?: string | null;
}

export interface VideoExportProgress {
  phase: 'preparing' | 'recording' | 'finalizing';
  progress: number;
  currentTimeSec: number;
  totalDurationSec: number;
  frameCount: number;
}

export interface VideoExportResult {
  blob: Blob;
  mimeType: string;
  fileExtension: 'webm' | 'mp4';
  fileName: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  frameCount: number;
  audioIncluded: boolean;
}

