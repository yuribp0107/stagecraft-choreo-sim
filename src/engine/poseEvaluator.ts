import { clamp01, evaluateEasing } from './easing.ts';
import {
  blendBodyPoses,
  cloneBodyPose,
  computeBodyPoseArmHint,
  createNeutralBodyPose,
} from './skeletonKinematics.ts';
import {
  blendStepOverBasePose,
  evaluateDanceStepPreset,
  evaluateDirectionalAutoWalk,
  getDanceStepPresetMeta,
} from './stepPresets.ts';
import { bpmToBeatDurationSec, secondsToBeat } from './timing.ts';
import type {
  BodyPose,
  BodyPoseArmHint,
  ChoreographyProject,
  EasingType,
} from '../types/choreography.ts';

export interface PerformerMotionContext {
  speedMs: number;
  travelDx: number;
  travelDy: number;
  facingDeg: number;
}

export interface PoseTimelineNode {
  id: string;
  timeSec: number;
  easing: EasingType;
  source: 'stage-keyframe' | 'pose-track';
  origin?: 'manual' | 'mocap';
  name: string;
  pose: BodyPose;
}

/**
 * Collects all body-pose nodes for a performer ordered ascending by timeSec.
 * Merges Stage 2D keyframe poses with intermediate `poseTracks` entries.
 * If an intermediate node coincides within 1e-4s of a Stage 2D keyframe pose,
 * the intermediate entry takes precedence cleanly.
 */
export function collectPerformerPoseNodes(
  project: ChoreographyProject,
  performerId: string,
): PoseTimelineNode[] {
  const stageNodes: PoseTimelineNode[] = [];
  for (const kf of project.keyframes) {
    const pose = kf.poses[performerId]?.bodyPose;
    if (!pose) continue;
    stageNodes.push({
      id: kf.id,
      timeSec: kf.timeSec,
      easing: kf.easing,
      source: 'stage-keyframe',
      name: kf.name,
      pose,
    });
  }

  const trackEntries = project.poseTracks?.[performerId] ?? [];
  const trackNodes: PoseTimelineNode[] = trackEntries.map((entry) => ({
    id: entry.id,
    timeSec: entry.timeSec,
    easing: entry.easing,
    source: 'pose-track',
    ...(entry.source ? { origin: entry.source } : {}),
    name: entry.name ?? entry.pose.presetName ?? 'Pose intermedia',
    pose: entry.pose,
  }));

  const merged: PoseTimelineNode[] = [...trackNodes];
  for (const stageNode of stageNodes) {
    const shadowed = trackNodes.some(
      (trackNode) => Math.abs(trackNode.timeSec - stageNode.timeSec) < 1e-4,
    );
    if (!shadowed) {
      merged.push(stageNode);
    }
  }

  merged.sort((a, b) => a.timeSec - b.timeSec);
  return merged;
}

function smoothEdge(t: number): number {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
}

/**
 * Pure, stateless, deterministic evaluator for a performer's articulated body pose at timeSec.
 * Evaluates Stage 2D keyframe poses + intermediate poseTracks, then overlays active BPM-synced
 * stepClips (or subtle directional auto-walk when moving freely outside mocap spans and clips).
 */
export function evaluatePerformerBodyPoseAtTime(
  project: ChoreographyProject,
  performerId: string,
  timeSec: number,
  motionContext?: PerformerMotionContext,
): { bodyPose: BodyPose; activeStepName?: string; armHint: BodyPoseArmHint } {
  const safeTime = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  const nodes = collectPerformerPoseNodes(project, performerId);

  let basePose: BodyPose;
  let inMocapSpan = false;
  if (nodes.length === 0) {
    basePose = createNeutralBodyPose();
  } else if (nodes.length === 1 || safeTime <= nodes[0].timeSec) {
    basePose = cloneBodyPose(nodes[0].pose);
    if (nodes[0].origin === 'mocap' && Math.abs(safeTime - nodes[0].timeSec) <= 0.15) {
      inMocapSpan = true;
    }
  } else if (safeTime >= nodes[nodes.length - 1].timeSec) {
    const lastNode = nodes[nodes.length - 1];
    basePose = cloneBodyPose(lastNode.pose);
    if (lastNode.origin === 'mocap' && Math.abs(safeTime - lastNode.timeSec) <= 0.15) {
      inMocapSpan = true;
    }
  } else {
    let idx = 0;
    for (let i = 0; i < nodes.length - 1; i++) {
      if (safeTime >= nodes[i].timeSec && safeTime <= nodes[i + 1].timeSec) {
        idx = i;
        break;
      }
    }
    const nodeA = nodes[idx];
    const nodeB = nodes[idx + 1];
    if (nodeA.origin === 'mocap' && nodeB.origin === 'mocap') {
      inMocapSpan = true;
    }
    const span = nodeB.timeSec - nodeA.timeSec;
    const u = span > 1e-9 ? clamp01((safeTime - nodeA.timeSec) / span) : 1;
    const s = evaluateEasing(nodeA.easing, u);
    basePose = blendBodyPoses(nodeA.pose, nodeB.pose, s);
  }

  let bodyPose = basePose;
  let activeStepName: string | undefined;

  const clips = project.stepClips?.[performerId] ?? [];
  const activeClip = clips.find(
    (clip) => safeTime >= clip.startTimeSec && safeTime <= clip.endTimeSec,
  );

  if (activeClip) {
    const beatDur = bpmToBeatDurationSec(project.audio.bpm);
    const beatNow = secondsToBeat(safeTime, project.audio.bpm, project.audio.offsetSec);
    const beatStart = secondsToBeat(
      activeClip.startTimeSec,
      project.audio.bpm,
      project.audio.offsetSec,
    );
    const beatsPerCycle = Math.max(0.25, activeClip.beatsPerCycle);
    const cyclePhase = ((((beatNow - beatStart) / beatsPerCycle) % 1) + 1) % 1;

    const clipDur = Math.max(1e-4, activeClip.endTimeSec - activeClip.startTimeSec);
    const fadeSec = Math.min(beatDur * 0.25, clipDur * 0.2);
    const fadeIn = fadeSec > 1e-5 ? clamp01((safeTime - activeClip.startTimeSec) / fadeSec) : 1;
    const fadeOut = fadeSec > 1e-5 ? clamp01((activeClip.endTimeSec - safeTime) / fadeSec) : 1;
    const smoothWeight = smoothEdge(Math.min(fadeIn, fadeOut));

    const stepPose = evaluateDanceStepPreset(
      activeClip.presetId,
      cyclePhase,
      activeClip.intensity,
      Boolean(activeClip.mirrored),
    );
    bodyPose = blendStepOverBasePose(basePose, stepPose, smoothWeight);
    activeStepName = getDanceStepPresetMeta(activeClip.presetId).name;
  } else if (!inMocapSpan && motionContext && motionContext.speedMs > 0.15) {
    let nearestNodeDist = Infinity;
    for (const node of nodes) {
      const dist = Math.abs(node.timeSec - safeTime);
      if (dist < nearestNodeDist) nearestNodeDist = dist;
    }
    const nodeClearance =
      nodes.length === 0 ? 1 : clamp01((nearestNodeDist - 0.15) / 0.35);

    if (nodeClearance > 0.01) {
      const beatNow = secondsToBeat(safeTime, project.audio.bpm, project.audio.offsetSec);
      const walk = evaluateDirectionalAutoWalk(
        beatNow,
        motionContext.speedMs,
        motionContext.travelDx,
        motionContext.travelDy,
        motionContext.facingDeg,
      );
      if (walk) {
        const blended = blendBodyPoses(basePose, walk.pose, walk.weight * nodeClearance);
        bodyPose = {
          ...blended,
          ...(basePose.presetName ? { presetName: basePose.presetName } : {}),
        };
      }
    }
  }

  return {
    bodyPose,
    ...(activeStepName ? { activeStepName } : {}),
    armHint: computeBodyPoseArmHint(bodyPose),
  };
}

/**
 * Finds the closest strictly earlier and later pose timestamps for Onion-Skin silhouettes.
 */
export function getAdjacentPoseOnionTimes(
  project: ChoreographyProject,
  performerId: string,
  timeSec: number,
): { prevTimeSec: number | null; nextTimeSec: number | null } {
  const safeTime = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  const nodes = collectPerformerPoseNodes(project, performerId);
  const candidateTimes =
    nodes.length > 0
      ? nodes.map((n) => n.timeSec)
      : project.keyframes.map((kf) => kf.timeSec);

  let prevTimeSec: number | null = null;
  let nextTimeSec: number | null = null;

  for (const t of candidateTimes) {
    if (t < safeTime - 0.04) {
      if (prevTimeSec === null || t > prevTimeSec) {
        prevTimeSec = t;
      }
    } else if (t > safeTime + 0.04) {
      if (nextTimeSec === null || t < nextTimeSec) {
        nextTimeSec = t;
      }
    }
  }

  return { prevTimeSec, nextTimeSec };
}

/**
 * Pure piecewise-linear timestamp remapper used when audio/BPM sync shifts keyframe timings.
 * Preserves relative placement of intermediate pose nodes between surrounding keyframes.
 */
export function remapTimePiecewise(
  timeSec: number,
  oldTimes: number[],
  newTimes: number[],
): number {
  const count = Math.min(oldTimes.length, newTimes.length);
  if (count === 0) return Math.max(0, timeSec);
  if (count === 1) {
    const delta = newTimes[0] - oldTimes[0];
    return Math.max(0, Number((timeSec + delta).toFixed(3)));
  }

  if (timeSec <= oldTimes[0]) {
    const oldSpan = oldTimes[1] - oldTimes[0];
    const newSpan = newTimes[1] - newTimes[0];
    const ratio = oldSpan > 1e-6 ? newSpan / oldSpan : 1;
    return Math.max(0, Number((newTimes[0] + (timeSec - oldTimes[0]) * ratio).toFixed(3)));
  }

  const last = count - 1;
  if (timeSec >= oldTimes[last]) {
    const oldSpan = oldTimes[last] - oldTimes[last - 1];
    const newSpan = newTimes[last] - newTimes[last - 1];
    const ratio = oldSpan > 1e-6 ? newSpan / oldSpan : 1;
    return Math.max(0, Number((newTimes[last] + (timeSec - oldTimes[last]) * ratio).toFixed(3)));
  }

  for (let i = 0; i < last; i++) {
    const a0 = oldTimes[i];
    const a1 = oldTimes[i + 1];
    if (timeSec >= a0 && timeSec <= a1) {
      const b0 = newTimes[i];
      const b1 = newTimes[i + 1];
      const span = a1 - a0;
      const u = span > 1e-6 ? (timeSec - a0) / span : 0;
      return Math.max(0, Number((b0 + (b1 - b0) * u).toFixed(3)));
    }
  }

  return Math.max(0, Number(timeSec.toFixed(3)));
}
