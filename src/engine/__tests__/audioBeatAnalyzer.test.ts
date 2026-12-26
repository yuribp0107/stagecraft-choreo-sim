import { describe, expect, it } from 'vitest';
import { analyzeAudioBeats } from '../audioBeatAnalyzer.ts';
import { REHEARSAL_TRACK_PRESETS, synthesizeRehearsalTrackPcm } from '../rehearsalTracks.ts';

describe('audioBeatAnalyzer', () => {
  it.each(REHEARSAL_TRACK_PRESETS)(
    'detects BPM and downbeat offset accurately for $id ($bpm BPM, $offsetSec s)',
    (preset) => {
      const pcm = synthesizeRehearsalTrackPcm(preset, 22050);
      expect(pcm.samples.length).toBeGreaterThan(22050);

      const analysis = analyzeAudioBeats(pcm.samples, pcm.sampleRate);
      expect(Math.abs(analysis.bpm - preset.bpm)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(analysis.offsetSec - preset.offsetSec)).toBeLessThanOrEqual(0.06);
      expect(analysis.confidence).toBeGreaterThan(0.3);
      expect(analysis.totalBeats).toBeGreaterThanOrEqual(preset.eightCounts * 8 - 1);
      expect(analysis.eightCountTimesSec.length).toBeGreaterThanOrEqual(preset.eightCounts);
      expect(analysis.beatTimesSec.length).toBe(analysis.totalBeats);
    },
  );

  it('handles silent and empty buffers cleanly without NaN', () => {
    const empty = analyzeAudioBeats(new Float32Array(0), 22050);
    expect(Number.isFinite(empty.bpm)).toBe(true);
    expect(empty.confidence).toBe(0);

    const silent = analyzeAudioBeats(new Float32Array(22050 * 4), 22050);
    expect(Number.isFinite(silent.bpm)).toBe(true);
    expect(silent.confidence).toBe(0);
    expect(silent.offsetSec).toBe(0);
  });
});
