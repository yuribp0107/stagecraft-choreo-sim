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
