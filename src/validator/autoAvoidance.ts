import { defaultControlPoint } from '../engine/bezier.ts';
import { detectCollisions, detectSegmentCollisions } from './collisionDetector.ts';
import type {
  AutoAvoidancePatch,
  AutoAvoidanceResult,
  BezierControlPoint,
  ChoreographyProject,
  StageConfig,
  Vec2Meters,
} from '../types/choreography.ts';

const OFFSET_MAGNITUDES = [0.4, 0.7, 1.0, 1.35, 1.75, 2.2, 2.7, 3.3, 4.0, 4.8];
const MAX_PASSES_PER_SEGMENT = 12;

function cloneProject(project: ChoreographyProject): ChoreographyProject {
  return JSON.parse(JSON.stringify(project)) as ChoreographyProject;
}

function unitPerpendicular(start: Vec2Meters, end: Vec2Meters, fallbackAngleRad: number): Vec2Meters {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) {
    return { x: -Math.sin(fallbackAngleRad), y: Math.cos(fallbackAngleRad) };
  }
  return { x: -dy / len, y: dx / len };
}

function clampControlPoint(
  cp: BezierControlPoint,
  stage: StageConfig,
  radiusMeters: number,
): BezierControlPoint {
  const halfW = stage.widthMeters * 0.5;
  const marginX = Math.min(Math.max(0.25, radiusMeters), stage.widthMeters * 0.45);
  const marginY = Math.min(Math.max(0.25, radiusMeters), stage.depthMeters * 0.45);
  return {
    x: Number(Math.min(Math.max(cp.x, -halfW + marginX), halfW - marginX).toFixed(2)),
    y: Number(Math.min(Math.max(cp.y, marginY), stage.depthMeters - marginY).toFixed(2)),
  };
}

function minDistanceForPair(
  project: ChoreographyProject,
  segmentIndex: number,
  performerA: string,
  performerB: string,
): number {
  const cols = detectSegmentCollisions(project, segmentIndex);
  const match = cols.find(
    (c) =>
      (c.performerA === performerA && c.performerB === performerB) ||
      (c.performerA === performerB && c.performerB === performerA),
  );
  if (!match) return Number.POSITIVE_INFINITY;
  return match.minDistanceMeters;
}

function computeClearanceAtPair(
  project: ChoreographyProject,
  segmentIndex: number,
  performerA: string,
  performerB: string,
): number {
  const kfA = project.keyframes[segmentIndex];
  const kfB = project.keyframes[segmentIndex + 1];
  const poseA0 = kfA.poses[performerA];
  const poseA1 = kfB.poses[performerA] ?? poseA0;
  const poseB0 = kfA.poses[performerB];
  const poseB1 = kfB.poses[performerB] ?? poseB0;
  const cpA = poseA0.controlPoint ?? defaultControlPoint(poseA0, poseA1);
  const cpB = poseB0.controlPoint ?? defaultControlPoint(poseB0, poseB1);

  let minDist = Number.POSITIVE_INFINITY;
  const steps = 40;
  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    const inv = 1 - s;
    const ax = inv * inv * poseA0.x + 2 * inv * s * cpA.x + s * s * poseA1.x;
    const ay = inv * inv * poseA0.y + 2 * inv * s * cpA.y + s * s * poseA1.y;
    const bx = inv * inv * poseB0.x + 2 * inv * s * cpB.x + s * s * poseB1.x;
    const by = inv * inv * poseB0.y + 2 * inv * s * cpB.y + s * s * poseB1.y;
    const d = Math.hypot(ax - bx, ay - by);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

export function autoResolveCollisions(
  project: ChoreographyProject,
  extraClearanceMarginM = 0.2,
): AutoAvoidanceResult {
  const updated = cloneProject(project);
  const initialCollisions = detectCollisions(updated);
  const patchMap = new Map<string, AutoAvoidancePatch>();

  const performerMap = new Map(updated.performers.map((p) => [p.id, p]));

  for (let segIdx = 0; segIdx < updated.keyframes.length - 1; segIdx++) {
    const kfA = updated.keyframes[segIdx];
    const kfB = updated.keyframes[segIdx + 1];

    for (let pass = 0; pass < MAX_PASSES_PER_SEGMENT; pass++) {
      const segCollisions = detectSegmentCollisions(updated, segIdx);
      if (segCollisions.length === 0) break;

      // Target the most severe collision first
      const target = [...segCollisions].sort(
        (a, b) => b.clearanceDeficitMeters - a.clearanceDeficitMeters,
      )[0];

      const pA = performerMap.get(target.performerA);
      const pB = performerMap.get(target.performerB);
      const poseA0 = kfA.poses[target.performerA];
      const poseA1 = kfB.poses[target.performerA] ?? poseA0;
      const poseB0 = kfA.poses[target.performerB];
      const poseB1 = kfB.poses[target.performerB] ?? poseB0;
      if (!pA || !pB || !poseA0 || !poseB0) break;

      const baseCpA = poseA0.controlPoint ?? defaultControlPoint(poseA0, poseA1);
      const baseCpB = poseB0.controlPoint ?? defaultControlPoint(poseB0, poseB1);

      const moveLenA = Math.hypot(poseA1.x - poseA0.x, poseA1.y - poseA0.y);
      const moveLenB = Math.hypot(poseB1.x - poseB0.x, poseB1.y - poseB0.y);

      const refNormal =
        moveLenA >= moveLenB
          ? unitPerpendicular(poseA0, poseA1, 0)
          : unitPerpendicular(poseB0, poseB1, 0);
      const normalA = moveLenA < 1e-4 ? refNormal : unitPerpendicular(poseA0, poseA1, 0);
      // For head-on collinear swaps, opposing chord normals already point opposite;
      // using refNormal with explicit opposite signs (+, -) guarantees opposing curves!
      const isCollinear =
        moveLenA >= 1e-4 &&
        moveLenB >= 1e-4 &&
        Math.abs(
          ((poseA1.x - poseA0.x) * (poseB1.y - poseB0.y) -
            (poseA1.y - poseA0.y) * (poseB1.x - poseB0.x)) /
            (moveLenA * moveLenB),
        ) < 0.15;

      const dirA = normalA;
      const dirB = isCollinear ? refNormal : unitPerpendicular(poseB0, poseB1, Math.PI * 0.5);

      const signPairs: Array<[number, number]> = [
        [1, -1],
        [-1, 1],
        [1, 1],
        [-1, -1],
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];

      const origCpA = poseA0.controlPoint ? { ...poseA0.controlPoint } : undefined;
      const origCpB = poseB0.controlPoint ? { ...poseB0.controlPoint } : undefined;

      const desiredClearance = target.requiredClearanceMeters + extraClearanceMarginM;

      let chosen: {
        cpA: BezierControlPoint;
        cpB: BezierControlPoint;
        colCount: number;
        pairClearance: number;
      } | null = null;

      let bestFallback: {
        cpA: BezierControlPoint;
        cpB: BezierControlPoint;
        colCount: number;
        pairClearance: number;
        mag: number;
      } | null = null;

      for (const mag of OFFSET_MAGNITUDES) {
        for (const [signA, signB] of signPairs) {
          const candA =
            signA === 0
              ? { ...baseCpA }
              : clampControlPoint(
                  { x: baseCpA.x + dirA.x * mag * signA, y: baseCpA.y + dirA.y * mag * signA },
                  updated.stage,
                  pA.radiusMeters,
                );
          const candB =
            signB === 0
              ? { ...baseCpB }
              : clampControlPoint(
                  { x: baseCpB.x + dirB.x * mag * signB, y: baseCpB.y + dirB.y * mag * signB },
                  updated.stage,
                  pB.radiusMeters,
                );

          poseA0.controlPoint = candA;
          poseB0.controlPoint = candB;

          const newCols = detectSegmentCollisions(updated, segIdx);
          const pairResolved = minDistanceForPair(updated, segIdx, pA.id, pB.id) === Number.POSITIVE_INFINITY;
          const approxClearance = computeClearanceAtPair(updated, segIdx, pA.id, pB.id);

          if (
            pairResolved &&
            approxClearance >= desiredClearance - 1e-2 &&
            newCols.length < segCollisions.length
          ) {
            chosen = {
              cpA: candA,
              cpB: candB,
              colCount: newCols.length,
              pairClearance: approxClearance,
            };
            break;
          }

          const isBetterFallback =
            !bestFallback ||
            newCols.length < bestFallback.colCount ||
            (newCols.length === bestFallback.colCount &&
              approxClearance > bestFallback.pairClearance + 0.05);

          if (
            isBetterFallback &&
            (newCols.length < segCollisions.length ||
              approxClearance > target.minDistanceMeters + 0.05)
          ) {
            bestFallback = {
              cpA: candA,
              cpB: candB,
              colCount: newCols.length,
              pairClearance: approxClearance,
              mag,
            };
          }
        }
        if (chosen) break;
      }

      if (chosen) {
        poseA0.controlPoint = chosen.cpA;
        poseB0.controlPoint = chosen.cpB;
        patchMap.set(`${kfA.id}:${pA.id}`, {
          keyframeId: kfA.id,
          performerId: pA.id,
          controlPoint: chosen.cpA,
        });
        patchMap.set(`${kfA.id}:${pB.id}`, {
          keyframeId: kfA.id,
          performerId: pB.id,
          controlPoint: chosen.cpB,
        });
      } else if (bestFallback) {
        poseA0.controlPoint = bestFallback.cpA;
        poseB0.controlPoint = bestFallback.cpB;
        patchMap.set(`${kfA.id}:${pA.id}`, {
          keyframeId: kfA.id,
          performerId: pA.id,
          controlPoint: bestFallback.cpA,
        });
        patchMap.set(`${kfA.id}:${pB.id}`, {
          keyframeId: kfA.id,
          performerId: pB.id,
          controlPoint: bestFallback.cpB,
        });
      } else {
        // Restore originals if nothing improved clearance
        if (origCpA) poseA0.controlPoint = origCpA;
        else delete poseA0.controlPoint;
        if (origCpB) poseB0.controlPoint = origCpB;
        else delete poseB0.controlPoint;
        break;
      }
    }
  }

  const remainingCollisions = detectCollisions(updated);
  const resolvedCount = Math.max(0, initialCollisions.length - remainingCollisions.length);

  return {
    patches: Array.from(patchMap.values()),
    resolvedCollisionsCount: resolvedCount,
    remainingCollisionsCount: remainingCollisions.length,
    updatedProject: updated,
  };
}
