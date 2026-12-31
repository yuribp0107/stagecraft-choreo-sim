import { describe, expect, it } from 'vitest';
import { createDemoChoreography } from '../../data/demoChoreography.ts';
import {
  collectPerformerPoseNodes,
  evaluatePerformerBodyPoseAtTime,
  getAdjacentPoseOnionTimes,
  remapTimePiecewise,
} from '../poseEvaluator.ts';

describe('poseEvaluator', () => {
  it('evaluates deterministically across forward, backward, and random seeks', () => {
    const project = createDemoChoreography();
    const times = [0, 0.7, 2.0, 3.15, 4.0, 6.0, 8.0, 10.3, 12.0];

    const forward = times.map((t) => evaluatePerformerBodyPoseAtTime(project, 'p1', t));
    const backward = [...times]
      .reverse()
      .map((t) => evaluatePerformerBodyPoseAtTime(project, 'p1', t))
      .reverse();
    const random = [10.3, 2.0, 0, 12.0, 6.0, 3.15, 8.0, 0.7, 4.0];
    const randomMap = new Map(
      random.map((t) => [t, evaluatePerformerBodyPoseAtTime(project, 'p1', t)]),
    );

    times.forEach((t, idx) => {
      expect(backward[idx]).toEqual(forward[idx]);
      expect(randomMap.get(t)).toEqual(forward[idx]);
    });
  });

  it('merges Stage 2D keyframe poses with intermediate poseTracks sorted ascending', () => {
    const project = createDemoChoreography();
    const nodes = collectPerformerPoseNodes(project, 'p1');
    expect(nodes.map((n) => n.timeSec)).toEqual([0, 2, 4, 6, 8, 12]);
    expect(nodes[1].source).toBe('pose-track');
    expect(nodes[0].source).toBe('stage-keyframe');

    const atMid = evaluatePerformerBodyPoseAtTime(project, 'p1', 2.0);
    expect(atMid.bodyPose.presetName).toBe('Impulso Cruce');
    expect(atMid.bodyPose.pelvisOffset.y).toBeCloseTo(0.14, 3);
  });

  it('finds adjacent Onion-Skin pose timestamps around any playhead position', () => {
    const project = createDemoChoreography();
    expect(getAdjacentPoseOnionTimes(project, 'p1', 0)).toEqual({
      prevTimeSec: null,
      nextTimeSec: 2,
    });
    expect(getAdjacentPoseOnionTimes(project, 'p1', 2)).toEqual({
      prevTimeSec: 0,
      nextTimeSec: 4,
    });
    expect(getAdjacentPoseOnionTimes(project, 'p1', 12)).toEqual({
      prevTimeSec: 8,
      nextTimeSec: null,
    });
  });

  it('remaps intermediate timestamps piecewise-linearly when keyframe timings change', () => {
    const oldTimes = [0, 4, 8, 12];
    const newTimes = [0.5, 6.5, 10.5, 16.5];

    expect(remapTimePiecewise(0, oldTimes, newTimes)).toBe(0.5);
    expect(remapTimePiecewise(2, oldTimes, newTimes)).toBe(3.5);
    expect(remapTimePiecewise(6, oldTimes, newTimes)).toBe(8.5);
    expect(remapTimePiecewise(10, oldTimes, newTimes)).toBe(13.5);
  });
});
