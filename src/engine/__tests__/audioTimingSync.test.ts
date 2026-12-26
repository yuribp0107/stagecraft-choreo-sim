import { describe, expect, it } from 'vitest';
import { createDemoChoreography } from '../../data/demoChoreography.ts';
import {
  calculateKeyframeTimesFromAudio,
  computeTapTempo,
  previewKeyframeTimingSync,
} from '../audioTimingSync.ts';

describe('audioTimingSync', () => {
  it('preserves musical beat positions when scaling from 120 BPM to 96 BPM with 0.25s offset', () => {
    const demo = createDemoChoreography();
    const updated = calculateKeyframeTimesFromAudio(demo.keyframes, demo.audio, {
      bpm: 96,
      offsetSec: 0.25,
      mode: 'preserve-beats',
    });

    // At 120 BPM, [0, 4, 8, 12]s are beats [0, 8, 16, 24]
    // At 96 BPM (0.625s/beat) + 0.25s offset -> [0.25, 5.25, 10.25, 15.25]s
    expect(updated.map((k) => k.timeSec)).toEqual([0.25, 5.25, 10.25, 15.25]);
  });

  it('fits keyframes evenly across audio 8-counts', () => {
    const demo = createDemoChoreography();
    const updated = calculateKeyframeTimesFromAudio(demo.keyframes, demo.audio, {
      bpm: 120,
      offsetSec: 0.5,
      durationSec: 16.5,
      mode: 'fit-to-audio-8counts',
    });

    // 16s span at 120 BPM = 4 eight-counts -> 3 intervals -> 1 eight-count (4s) per interval
    expect(updated.map((k) => k.timeSec)).toEqual([0.5, 4.5, 8.5, 12.5]);
  });

  it('snaps timestamps to nearest beat and enforces monotonic spacing', () => {
    const demo = createDemoChoreography();
    demo.keyframes[0].timeSec = 0.08;
    demo.keyframes[1].timeSec = 0.12;
    demo.keyframes[2].timeSec = 3.82;
    demo.keyframes[3].timeSec = 8.21;

    const snapped = calculateKeyframeTimesFromAudio(demo.keyframes, demo.audio, {
      bpm: 120,
      offsetSec: 0,
      mode: 'snap-to-beats',
    });

    for (let i = 1; i < snapped.length; i++) {
      expect(snapped[i].timeSec - snapped[i - 1].timeSec).toBeGreaterThanOrEqual(0.25);
    }
    expect(snapped[2].timeSec).toBeCloseTo(4.0, 2);
    expect(snapped[3].timeSec).toBeCloseTo(8.0, 2);
  });

  it('builds readable before/after preview rows', () => {
    const demo = createDemoChoreography();
    const rows = previewKeyframeTimingSync(demo.keyframes, demo.audio, {
      bpm: 96,
      offsetSec: 0.25,
      mode: 'preserve-beats',
    });
    expect(rows).toHaveLength(4);
    expect(rows[0].previousTimeSec).toBe(0);
    expect(rows[0].nextTimeSec).toBe(0.25);
    expect(rows[1].nextCountLabel).toBe('C2 · 1.0');
  });

  it('computes tap tempo accurately and ignores outlier gaps', () => {
    expect(computeTapTempo([1000])).toBeNull();
    // 500ms apart -> 120 BPM
    const res120 = computeTapTempo([0, 500, 1000, 1500, 2000]);
    expect(res120?.bpm).toBe(120);
    expect(res120?.sampleCount).toBe(5);
    // Ignores 5000ms gap
    const filtered = computeTapTempo([0, 625, 1250, 6250, 6875]);
    expect(filtered?.bpm).toBe(96);
  });
});
