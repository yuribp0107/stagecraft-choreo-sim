import { defaultControlPoint, evaluateQuadraticBezier } from '../engine/bezier.ts';
import { clamp01, evaluateEasing } from '../engine/easing.ts';
import { secondsToEightCount } from '../engine/timing.ts';
import type {
  ChoreographyProject,
  CollisionEvent,
  Vec2Meters,
} from '../types/choreography.ts';

const GOLDEN_RATIO = (Math.sqrt(5) - 1) / 2;
const CLEARANCE_EPSILON = 1e-4;

function evalPairAtU(
  project: ChoreographyProject,
  segmentIndex: number,
  performerAId: string,
  performerBId: string,
  u: number,
): { dist: number; posA: Vec2Meters; posB: Vec2Meters } {
  const kfA = project.keyframes[segmentIndex];
  const kfB = project.keyframes[segmentIndex + 1];
  const clampedU = clamp01(u);
  const s = evaluateEasing(kfA.easing, clampedU);

  const poseA0 = kfA.poses[performerAId];
  const poseA1 = kfB.poses[performerAId] ?? poseA0;
  const cpA = poseA0.controlPoint ?? defaultControlPoint(poseA0, poseA1);
  const posA = evaluateQuadraticBezier(poseA0, cpA, poseA1, s);

  const poseB0 = kfA.poses[performerBId];
  const poseB1 = kfB.poses[performerBId] ?? poseB0;
  const cpB = poseB0.controlPoint ?? defaultControlPoint(poseB0, poseB1);
  const posB = evaluateQuadraticBezier(poseB0, cpB, poseB1, s);

  return {
    dist: Math.hypot(posA.x - posB.x, posA.y - posB.y),
    posA,
    posB,
  };
}

export function detectSegmentCollisions(
  project: ChoreographyProject,
  segmentIndex: number,
): CollisionEvent[] {
  const keyframes = project.keyframes;
  if (segmentIndex < 0 || segmentIndex >= keyframes.length - 1) return [];

  const kfA = keyframes[segmentIndex];
  const kfB = keyframes[segmentIndex + 1];
  const durationSec = Math.max(0, kfB.timeSec - kfA.timeSec);
  const steps = Math.max(48, Math.ceil(durationSec * 60));
  const performers = project.performers;
  const events: CollisionEvent[] = [];

  for (let i = 0; i < performers.length; i++) {
    const pA = performers[i];
    if (!kfA.poses[pA.id]) continue;

    for (let j = i + 1; j < performers.length; j++) {
      const pB = performers[j];
      if (!kfA.poses[pB.id]) continue;

      const requiredClearance = pA.radiusMeters + pB.radiusMeters;
      let bestU = 0;
      let bestEval = evalPairAtU(project, segmentIndex, pA.id, pB.id, 0);

      for (let step = 1; step <= steps; step++) {
        const u = step / steps;
        const ev = evalPairAtU(project, segmentIndex, pA.id, pB.id, u);
        if (ev.dist < bestEval.dist) {
          bestEval = ev;
          bestU = u;
        }
      }

      // Golden-section search refinement around closest sampled approach
      let lo = Math.max(0, bestU - 1 / steps);
      let hi = Math.min(1, bestU + 1 / steps);
      let c = hi - GOLDEN_RATIO * (hi - lo);
      let d = lo + GOLDEN_RATIO * (hi - lo);
      let evalC = evalPairAtU(project, segmentIndex, pA.id, pB.id, c);
      let evalD = evalPairAtU(project, segmentIndex, pA.id, pB.id, d);

      for (let iter = 0; iter < 12; iter++) {
        if (evalC.dist < evalD.dist) {
          hi = d;
          d = c;
          evalD = evalC;
          c = hi - GOLDEN_RATIO * (hi - lo);
          evalC = evalPairAtU(project, segmentIndex, pA.id, pB.id, c);
        } else {
          lo = c;
          c = d;
          evalC = evalD;
          d = lo + GOLDEN_RATIO * (hi - lo);
          evalD = evalPairAtU(project, segmentIndex, pA.id, pB.id, d);
        }
      }

      const refinedU = (lo + hi) * 0.5;
      const refined = evalPairAtU(project, segmentIndex, pA.id, pB.id, refinedU);
      const finalU = refined.dist < bestEval.dist ? refinedU : bestU;
      const finalEval = refined.dist < bestEval.dist ? refined : bestEval;

      if (finalEval.dist < requiredClearance - CLEARANCE_EPSILON) {
        const timeSec = kfA.timeSec + finalU * durationSec;
        const countInfo = secondsToEightCount(
          timeSec,
          project.audio.bpm,
          project.audio.offsetSec,
          project.audio.countsPerPhrase,
        );
        const deficit = requiredClearance - finalEval.dist;

        events.push({
          id: `col-${kfA.id}-${kfB.id}-${pA.id}-${pB.id}`,
          segmentIndex,
          fromKeyframeId: kfA.id,
          toKeyframeId: kfB.id,
          performerA: pA.id,
          performerB: pB.id,
          timeSec,
          beat: countInfo.beat,
          eightCountLabel: countInfo.label,
          minDistanceMeters: finalEval.dist,
          requiredClearanceMeters: requiredClearance,
          clearanceDeficitMeters: deficit,
          midpoint: {
            x: (finalEval.posA.x + finalEval.posB.x) * 0.5,
            y: (finalEval.posA.y + finalEval.posB.y) * 0.5,
          },
          positionA: finalEval.posA,
          positionB: finalEval.posB,
        });
      }
    }
  }

  return events;
}

export function detectCollisions(project: ChoreographyProject): CollisionEvent[] {
  const all: CollisionEvent[] = [];
  for (let segIdx = 0; segIdx < project.keyframes.length - 1; segIdx++) {
    all.push(...detectSegmentCollisions(project, segIdx));
  }
  return all;
}
