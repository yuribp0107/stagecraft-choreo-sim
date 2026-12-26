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

