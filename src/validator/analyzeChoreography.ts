import { computeAllSegmentTrajectories } from '../engine/motionEngine.ts';
import { detectCollisions } from './collisionDetector.ts';
import { validateSpeeds } from './speedValidator.ts';
import type { ChoreographyProject, SpatialDiagnostics } from '../types/choreography.ts';

export function analyzeChoreography(project: ChoreographyProject): SpatialDiagnostics {
  const collisions = detectCollisions(project);
  const speedWarnings = validateSpeeds(project);
  const trajectories = computeAllSegmentTrajectories(project, 32);

  let maxPeakSpeedMs = 0;
  for (const t of trajectories) {
    if (t.peakSpeedMs > maxPeakSpeedMs) {
      maxPeakSpeedMs = t.peakSpeedMs;
    }
  }

  return {
    collisions,
    speedWarnings,
    maxPeakSpeedMs,
  };
}
