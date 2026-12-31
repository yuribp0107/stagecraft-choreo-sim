export {
  DEFAULT_COUNTS_PER_PHRASE,
  bpmToBeatDurationSec,
  beatToSeconds,
  secondsToBeat,
  eightCountsToSeconds,
  secondsToEightCount,
  snapTimeToBeatDivision,
  formatSeconds,
} from './timing.ts';

export { clamp01, evaluateEasing, evaluateEasingDerivative } from './easing.ts';

export {
  defaultControlPoint,
  hasDistinctControlPoint,
  evaluateQuadraticBezier,
  evaluateQuadraticBezierDerivative,
  computeQuadraticBezierArcLength,
  evaluateInstantaneousSpeedMs,
  sampleSegmentTrajectory,
  normalizeAngleDeg,
  interpolateAngleDeg,
} from './bezier.ts';

export { clampToStage, generateFormationPreset } from './formations.ts';

export {
  getProjectDurationSec,
  evaluateChoreographyAtTime,
  evaluateChoreographyAtBeat,
  computeAllSegmentTrajectories,
} from './motionEngine.ts';

export { analyzeAudioBeats, type AnalyzeAudioBeatsOptions } from './audioBeatAnalyzer.ts';

export {
  REHEARSAL_TRACK_PRESETS,
  synthesizeRehearsalTrackPcm,
  type SynthesizedTrackPcm,
} from './rehearsalTracks.ts';

export {
  calculateKeyframeTimesFromAudio,
  previewKeyframeTimingSync,
  computeTapTempo,
  type TimingSyncTarget,
} from './audioTimingSync.ts';

export {
  RESOLUTION_DIMENSIONS,
  buildVideoExportPlan,
  selectVideoMimeType,
  slugifyExportFilename,
  type VideoExportPlan,
} from './videoExportPlan.ts';

export {
  SKELETON_BONE_LENGTHS,
  NEUTRAL_A_POSE,
  ELBOW_POLE_L_LOCAL,
  ELBOW_POLE_R_LOCAL,
  KNEE_POLE_L_LOCAL,
  KNEE_POLE_R_LOCAL,
  cloneBodyPose,
  createNeutralBodyPose,
  clampBodyPose,
  rotateTorsoVec,
  unrotateTorsoVec,
  solveTwoBoneIk,
  solveSkeletonJoints,
  computePoleTwistAngle,
  applyJointDragToBodyPose,
  mirrorBodyPose,
  blendBodyPoses,
  computeBodyPoseArmHint,
} from './skeletonKinematics.ts';

export {
  collectPerformerPoseNodes,
  evaluatePerformerBodyPoseAtTime,
  getAdjacentPoseOnionTimes,
  remapTimePiecewise,
  type PerformerMotionContext,
  type PoseTimelineNode,
} from './poseEvaluator.ts';

export {
  STATIC_POSE_PRESETS,
  DANCE_STEP_PRESETS,
  getStaticPosePreset,
  getDanceStepPresetMeta,
  evaluateDanceStepPreset,
  blendStepOverBasePose,
  evaluateDirectionalAutoWalk,
  type StaticPosePresetMeta,
  type DanceStepPresetMeta,
} from './stepPresets.ts';

export {
  DEFAULT_RETARGET_OPTIONS,
  retargetMotionClip,
  evaluateRetargetedPoseAtTime,
} from './motionRetargeter.ts';
