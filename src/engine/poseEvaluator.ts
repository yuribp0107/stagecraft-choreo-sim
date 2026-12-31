import { clamp01, evaluateEasing } from './easing.ts';
import {
  blendBodyPoses,
  cloneBodyPose,
  computeBodyPoseArmHint,
  createNeutralBodyPose,
} from './skeletonKinematics.ts';
import type {
  BodyPose,
  BodyPoseArmHint,
  ChoreographyProject,
  EasingType,
} from '../types/choreography.ts';

export interface PoseTimelineNode {
  id: string;
  timeSec: number;
  easing: EasingType;
  source: 'stage-keyframe' | 'pose-track';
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

/**
 * Pure, stateless, deterministic evaluator for a performer's articulated body pose at timeSec.
 */
export function evaluatePerformerBodyPoseAtTime(
  project: ChoreographyProject,
  performerId: string,
  timeSec: number,
): { bodyPose: BodyPose; activeStepName?: string; armHint: BodyPoseArmHint } {
  const safeTime = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  const nodes = collectPerformerPoseNodes(project, performerId);

  let bodyPose: BodyPose;
  if (nodes.length === 0) {
    bodyPose = createNeutralBodyPose();
  } else if (nodes.length === 1 || safeTime <= nodes[0].timeSec) {
    bodyPose = cloneBodyPose(nodes[0].pose);
  } else if (safeTime >= nodes[nodes.length - 1].timeSec) {
    bodyPose = cloneBodyPose(nodes[nodes.length - 1].pose);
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
    const span = nodeB.timeSec - nodeA.timeSec;
    const u = span > 1e-9 ? clamp01((safeTime - nodeA.timeSec) / span) : 1;
    const s = evaluateEasing(nodeA.easing, u);
    bodyPose = blendBodyPoses(nodeA.pose, nodeB.pose, s);
  }

  return {
    bodyPose,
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
