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
  DEFAULT_SAFE_ZONE_HUD_SPEC,
  DEFAULT_VFX_MOTION_PATH,
  VFX_PASS_DEFINITIONS,
  clampMotionPointNorm,
  isPointInsideFramingWindow,
  evaluateVfxMotionPath,
  sampleVfxMotionPath,
  createDefaultVfxInputs,
  generateBeatMap,
  generatePassesManifest,
  evaluateHudOutExpoBezier,
  evaluateVfxFrameState,
  smoothstep,
  evaluateTransitionSdf,
  estimateProxyRenderStats,
  runDeterministicProxyQaAudit,
} from './vfxBreakdownEngine.ts';

export { generateAllVfxArtifacts } from './vfxCodeGenerators.ts';


