import { describe, expect, it } from 'vitest';
import {
  beatToSeconds,
  bpmToBeatDurationSec,
  eightCountsToSeconds,
  formatSeconds,
  secondsToBeat,
  secondsToEightCount,
  snapTimeToBeatDivision,
} from '../timing.ts';

describe('timing engine', () => {
  it('converts BPM to beat duration accurately', () => {
    expect(bpmToBeatDurationSec(120)).toBeCloseTo(0.5, 6);
    expect(bpmToBeatDurationSec(60)).toBeCloseTo(1.0, 6);
    expect(bpmToBeatDurationSec(150)).toBeCloseTo(0.4, 6);
  });

  it('round-trips beats, seconds, and 8-counts with offset', () => {
    const bpm = 120;
    const offset = 1.5;
    expect(beatToSeconds(0, bpm, offset)).toBeCloseTo(1.5, 6);
    expect(beatToSeconds(8, bpm, offset)).toBeCloseTo(5.5, 6);
    expect(secondsToBeat(5.5, bpm, offset)).toBeCloseTo(8, 6);
    expect(eightCountsToSeconds(2, bpm, offset)).toBeCloseTo(9.5, 6);
  });

  it('formats 8-count labels cleanly across phrase boundaries and negative pre-roll', () => {
    const start = secondsToEightCount(0, 120, 0);
    expect(start.eightCount).toBe(1);
    expect(start.beatInCount).toBe(1);
    expect(start.label).toBe('C1 · 1.0');

    const mid = secondsToEightCount(2.0, 120, 0);
    expect(mid.beat).toBeCloseTo(4, 6);
    expect(mid.label).toBe('C1 · 5.0');

    const phrase2 = secondsToEightCount(4.0, 120, 0);
    expect(phrase2.eightCount).toBe(2);
    expect(phrase2.beatInCount).toBe(1);
    expect(phrase2.label).toBe('C2 · 1.0');

    const preRoll = secondsToEightCount(0.5, 120, 1.0);
    expect(preRoll.beat).toBeCloseTo(-1, 6);
    expect(preRoll.label).toBe('Pre · -1.0');
  });

  it('snaps timestamps to musical beat divisions', () => {
    expect(snapTimeToBeatDivision(0.24, 120, 0, 2)).toBeCloseTo(0.25, 4);
    expect(snapTimeToBeatDivision(0.41, 120, 0, 1)).toBeCloseTo(0.5, 4);
  });

  it('formats elapsed seconds as MM:SS.cc', () => {
    expect(formatSeconds(0)).toBe('00:00.00');
    expect(formatSeconds(4.25)).toBe('00:04.25');
    expect(formatSeconds(65.999)).toBe('01:06.00');
  });
});
