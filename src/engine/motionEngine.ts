import {
  defaultControlPoint,
  evaluateInstantaneousSpeedMs,
  evaluateQuadraticBezier,
  evaluateQuadraticBezierDerivative,
  hasDistinctControlPoint,
  interpolateAngleDeg,
  normalizeAngleDeg,
  sampleSegmentTrajectory,
} from './bezier.ts';
import { clamp01, evaluateEasing } from './easing.ts';
import { evaluatePerformerBodyPoseAtTime } from './poseEvaluator.ts';
import { beatToSeconds, secondsToEightCount } from './timing.ts';
import type {
  ChoreographyProject,
  EvaluatedPerformerState,
  FrameSnapshot,
  PerformerSegmentTrajectory,
} from '../types/choreography.ts';

export function getProjectDurationSec(project: ChoreographyProject): number {
  if (project.keyframes.length === 0) return 0;
  return Math.max(0, project.keyframes[project.keyframes.length - 1].timeSec);
}

/**
 * Pure, stateless, deterministic evaluator.
 * Given any timestamp t, returns identical performer coordinates, facing, instantaneous speed,
 * and articulated body pose regardless of scrubbing direction or frame rate.
 */
export function evaluateChoreographyAtTime(
  project: ChoreographyProject,
  timeSec: number,
): FrameSnapshot {
  const safeTime = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  const countInfo = secondsToEightCount(
    safeTime,
    project.audio.bpm,
    project.audio.offsetSec,
    project.audio.countsPerPhrase,
  );

  const performers: Record<string, EvaluatedPerformerState> = {};
  const keyframes = project.keyframes;

  if (keyframes.length === 0) {
    for (const p of project.performers) {
      const poseEval = evaluatePerformerBodyPoseAtTime(project, p.id, safeTime);
      performers[p.id] = {
        performerId: p.id,
        x: 0,
        y: project.stage.depthMeters * 0.5,
        facingDeg: 0,
        speedMs: 0,
        isMoving: false,
        bodyPose: poseEval.bodyPose,
        armHint: poseEval.armHint,
        ...(poseEval.activeStepName ? { activeStepName: poseEval.activeStepName } : {}),
      };
    }
    return {
      timeSec: safeTime,
      beat: countInfo.beat,
      eightCount: countInfo.eightCount,
      beatInCount: countInfo.beatInCount,
      eightCountLabel: countInfo.label,
      segmentIndex: -1,
      segmentProgress: 0,
      performers,
    };
  }

  const first = keyframes[0];
  const last = keyframes[keyframes.length - 1];

  if (keyframes.length === 1 || safeTime <= first.timeSec) {
    for (const p of project.performers) {
      const pose = first.poses[p.id] ?? {
        x: 0,
        y: project.stage.depthMeters * 0.5,
        facingDeg: 0,
      };
      const poseEval = evaluatePerformerBodyPoseAtTime(project, p.id, safeTime);
      performers[p.id] = {
        performerId: p.id,
        x: pose.x,
        y: pose.y,
        facingDeg: normalizeAngleDeg(pose.facingDeg),
        speedMs: 0,
        isMoving: false,
        bodyPose: poseEval.bodyPose,
        armHint: poseEval.armHint,
        ...(poseEval.activeStepName ? { activeStepName: poseEval.activeStepName } : {}),
      };
    }
    return {
      timeSec: safeTime,
      beat: countInfo.beat,
      eightCount: countInfo.eightCount,
      beatInCount: countInfo.beatInCount,
      eightCountLabel: countInfo.label,
      segmentIndex: 0,
      segmentProgress: 0,
      performers,
    };
  }

  if (safeTime >= last.timeSec) {
    for (const p of project.performers) {
      const pose = last.poses[p.id] ?? {
        x: 0,
        y: project.stage.depthMeters * 0.5,
        facingDeg: 0,
      };
      const poseEval = evaluatePerformerBodyPoseAtTime(project, p.id, safeTime);
      performers[p.id] = {
        performerId: p.id,
        x: pose.x,
        y: pose.y,
        facingDeg: normalizeAngleDeg(pose.facingDeg),
        speedMs: 0,
        isMoving: false,
        bodyPose: poseEval.bodyPose,
        armHint: poseEval.armHint,
        ...(poseEval.activeStepName ? { activeStepName: poseEval.activeStepName } : {}),
      };
    }
    return {
      timeSec: safeTime,
      beat: countInfo.beat,
      eightCount: countInfo.eightCount,
      beatInCount: countInfo.beatInCount,
      eightCountLabel: countInfo.label,
      segmentIndex: Math.max(0, keyframes.length - 2),
      segmentProgress: 1,
      performers,
    };
  }

  // Locate active segment [kfA, kfB] where kfA.timeSec <= safeTime <= kfB.timeSec
  let segmentIndex = 0;
  for (let i = 0; i < keyframes.length - 1; i++) {
    if (safeTime >= keyframes[i].timeSec && safeTime <= keyframes[i + 1].timeSec) {
      segmentIndex = i;
      break;
    }
  }

  const kfA = keyframes[segmentIndex];
  const kfB = keyframes[segmentIndex + 1];
  const durationSec = kfB.timeSec - kfA.timeSec;
  const u = durationSec > 1e-9 ? clamp01((safeTime - kfA.timeSec) / durationSec) : 1;
  const s = evaluateEasing(kfA.easing, u);

  for (const p of project.performers) {
    const poseA = kfA.poses[p.id] ?? {
      x: 0,
      y: project.stage.depthMeters * 0.5,
      facingDeg: 0,
    };
    const poseB = kfB.poses[p.id] ?? poseA;
    const cp = poseA.controlPoint ?? defaultControlPoint(poseA, poseB);
    const pos = evaluateQuadraticBezier(poseA, cp, poseB, s);
    const facingDeg = interpolateAngleDeg(poseA.facingDeg, poseB.facingDeg, s);
    const speedMs = evaluateInstantaneousSpeedMs(poseA, cp, poseB, kfA.easing, u, durationSec);
    const dBds = evaluateQuadraticBezierDerivative(poseA, cp, poseB, s);
    const poseEval = evaluatePerformerBodyPoseAtTime(project, p.id, safeTime, {
      speedMs,
      travelDx: dBds.x,
      travelDy: dBds.y,
      facingDeg,
    });

    performers[p.id] = {
      performerId: p.id,
      x: pos.x,
      y: pos.y,
      facingDeg,
      speedMs,
      isMoving: speedMs > 1e-3,
      bodyPose: poseEval.bodyPose,
      armHint: poseEval.armHint,
      ...(poseEval.activeStepName ? { activeStepName: poseEval.activeStepName } : {}),
    };
  }

  return {
    timeSec: safeTime,
    beat: countInfo.beat,
    eightCount: countInfo.eightCount,
    beatInCount: countInfo.beatInCount,
    eightCountLabel: countInfo.label,
    segmentIndex,
    segmentProgress: u,
    performers,
  };
}

export function evaluateChoreographyAtBeat(
  project: ChoreographyProject,
  beat: number,
): FrameSnapshot {
  const timeSec = beatToSeconds(beat, project.audio.bpm, project.audio.offsetSec);
  return evaluateChoreographyAtTime(project, timeSec);
}

export function computeAllSegmentTrajectories(
  project: ChoreographyProject,
  samplesPerSegment = 48,
): PerformerSegmentTrajectory[] {
  const results: PerformerSegmentTrajectory[] = [];
  const keyframes = project.keyframes;

  for (let segIdx = 0; segIdx < keyframes.length - 1; segIdx++) {
    const kfA = keyframes[segIdx];
    const kfB = keyframes[segIdx + 1];

    for (const p of project.performers) {
      const poseA = kfA.poses[p.id];
      const poseB = kfB.poses[p.id] ?? poseA;
      if (!poseA || !poseB) continue;

      const cp = poseA.controlPoint ?? defaultControlPoint(poseA, poseB);
      const custom = hasDistinctControlPoint(poseA, poseB, poseA.controlPoint);
      const sampled = sampleSegmentTrajectory(
        poseA,
        cp,
        poseB,
        kfA.easing,
        kfA.timeSec,
        kfB.timeSec,
        samplesPerSegment,
      );

      results.push({
        segmentIndex: segIdx,
        fromKeyframeId: kfA.id,
        toKeyframeId: kfB.id,
        performerId: p.id,
        easing: kfA.easing,
        start: { x: poseA.x, y: poseA.y },
        controlPoint: { x: cp.x, y: cp.y },
        end: { x: poseB.x, y: poseB.y },
        hasCustomControlPoint: custom,
        startTimeSec: kfA.timeSec,
        endTimeSec: kfB.timeSec,
        arcLengthMeters: sampled.arcLengthMeters,
        averageSpeedMs: sampled.averageSpeedMs,
        peakSpeedMs: sampled.peakSpeedMs,
        peakTimeSec: sampled.peakTimeSec,
        peakPosition: sampled.peakPosition,
        samples: sampled.samples,
      });
    }
  }

  return results;
}
