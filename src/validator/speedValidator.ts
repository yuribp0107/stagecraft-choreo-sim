import { defaultControlPoint, sampleSegmentTrajectory } from '../engine/bezier.ts';
import type { ChoreographyProject, SpeedWarning } from '../types/choreography.ts';

const SPEED_EPSILON = 1e-4;

export function validateSpeeds(
  project: ChoreographyProject,
  thresholdMs?: number,
): SpeedWarning[] {
  const limitMs =
    thresholdMs !== undefined && Number.isFinite(thresholdMs) && thresholdMs > 0
      ? thresholdMs
      : project.stage.maxSafeSpeedMs;

  const warnings: SpeedWarning[] = [];
  const keyframes = project.keyframes;

  for (let segIdx = 0; segIdx < keyframes.length - 1; segIdx++) {
    const kfA = keyframes[segIdx];
    const kfB = keyframes[segIdx + 1];

    for (const p of project.performers) {
      const poseA = kfA.poses[p.id];
      const poseB = kfB.poses[p.id] ?? poseA;
      if (!poseA || !poseB) continue;

      const cp = poseA.controlPoint ?? defaultControlPoint(poseA, poseB);
      const sampled = sampleSegmentTrajectory(
        poseA,
        cp,
        poseB,
        kfA.easing,
        kfA.timeSec,
        kfB.timeSec,
        64,
      );

      if (sampled.peakSpeedMs > limitMs + SPEED_EPSILON) {
        warnings.push({
          id: `spd-${kfA.id}-${kfB.id}-${p.id}`,
          segmentIndex: segIdx,
          fromKeyframeId: kfA.id,
          toKeyframeId: kfB.id,
          performerId: p.id,
          peakSpeedMs: sampled.peakSpeedMs,
          averageSpeedMs: sampled.averageSpeedMs,
          thresholdMs: limitMs,
          arcLengthMeters: sampled.arcLengthMeters,
          peakTimeSec: sampled.peakTimeSec,
          peakPosition: sampled.peakPosition,
        });
      }
    }
  }

  return warnings;
}
