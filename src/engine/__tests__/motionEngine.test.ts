import { describe, expect, it } from 'vitest';
import { createDemoChoreography } from '../../data/demoChoreography.ts';
import {
  evaluateChoreographyAtBeat,
  evaluateChoreographyAtTime,
  getProjectDurationSec,
} from '../motionEngine.ts';

describe('deterministic motion engine', () => {
  it('produces bit-for-bit identical poses across forward, backward, and random scrubbing', () => {
    const project = createDemoChoreography();
    const timestamps = [0, 0.5, 1.37, 2.0, 2.83, 4.0, 6.2, 8.0, 10.5, 12.0];

    const forward = timestamps.map((t) => evaluateChoreographyAtTime(project, t));
    const backward = [...timestamps].reverse().map((t) => evaluateChoreographyAtTime(project, t));
    backward.reverse();

    const randomOrder = [6.2, 0.5, 12.0, 2.0, 0, 10.5, 4.0, 1.37, 8.0, 2.83];
    const randomMap = new Map(
      randomOrder.map((t) => [t, evaluateChoreographyAtTime(project, t)]),
    );

    timestamps.forEach((t, idx) => {
      expect(backward[idx]).toEqual(forward[idx]);
      expect(randomMap.get(t)).toEqual(forward[idx]);
    });
  });

  it('matches beat evaluation with time evaluation at 120 BPM', () => {
    const project = createDemoChoreography();
    // 120 BPM -> beat 4 is t = 2.0s
    const atTime = evaluateChoreographyAtTime(project, 2.0);
    const atBeat = evaluateChoreographyAtBeat(project, 4);
    expect(atBeat).toEqual(atTime);
    expect(atBeat.eightCountLabel).toBe('C1 · 5.0');
  });

  it('clamps cleanly outside project timeline boundaries with zero velocity', () => {
    const project = createDemoChoreography();
    const duration = getProjectDurationSec(project);
    expect(duration).toBe(12);

    const before = evaluateChoreographyAtTime(project, 0);
    expect(before.performers.p1.speedMs).toBe(0);
    expect(before.performers.p1.x).toBe(-3.0);

    const after = evaluateChoreographyAtTime(project, 99);
    expect(after.performers.p1.speedMs).toBe(0);
    expect(after.performers.p1.x).toBe(2.7);
  });

  it('places Maya and Liam at exact crossover midpoint at t = 2.0s in demo', () => {
    const project = createDemoChoreography();
    const mid = evaluateChoreographyAtTime(project, 2.0);
    expect(mid.performers.p1.x).toBeCloseTo(0, 6);
    expect(mid.performers.p1.y).toBeCloseTo(3.2, 6);
    expect(mid.performers.p2.x).toBeCloseTo(0, 6);
    expect(mid.performers.p2.y).toBeCloseTo(3.2, 6);
  });

  it('handles shortest-arc angle wraparound inside evaluated snapshots', () => {
    const project = createDemoChoreography();
    project.keyframes[0].poses.p1.facingDeg = 350;
    project.keyframes[1].poses.p1.facingDeg = 10;
    const mid = evaluateChoreographyAtTime(project, 2.0);
    expect(mid.performers.p1.facingDeg).toBeCloseTo(0, 5);
  });
});
