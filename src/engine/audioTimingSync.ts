import {
  beatToSeconds,
  secondsToBeat,
  secondsToEightCount,
  snapTimeToBeatDivision,
} from './timing.ts';
import type {
  AudioConfig,
  Keyframe,
  KeyframeTimingPreviewRow,
  TimingSyncMode,
} from '../types/choreography.ts';

const MIN_KEYFRAME_GAP_SEC = 0.25;

export interface TimingSyncTarget {
  bpm: number;
  offsetSec: number;
  durationSec?: number;
  mode: TimingSyncMode;
}

function round2(n: number): number {
  return Number(Math.max(0, n).toFixed(2));
}

function enforceMonotonicSpacing(keyframes: Keyframe[]): Keyframe[] {
  if (keyframes.length === 0) return [];
  const next: Keyframe[] = [];
  for (let i = 0; i < keyframes.length; i++) {
    const kf = keyframes[i];
    let timeSec = round2(kf.timeSec);
    if (i > 0) {
      const prev = next[i - 1];
      if (timeSec < prev.timeSec + MIN_KEYFRAME_GAP_SEC) {
        timeSec = round2(prev.timeSec + MIN_KEYFRAME_GAP_SEC);
      }
    }
    next.push({
      ...kf,
      timeSec,
    });
  }
  return next;
}

/**
 * Pure musical timing recalculation utility mapping existing keyframes onto a new
 * audio BPM, pickup offset, and track duration.
 */
export function calculateKeyframeTimesFromAudio(
  keyframes: Keyframe[],
  currentAudio: AudioConfig,
  target: TimingSyncTarget,
): Keyframe[] {
  if (keyframes.length === 0) return [];
  const safeBpm = Number.isFinite(target.bpm) && target.bpm > 0 ? target.bpm : currentAudio.bpm;
  const safeOffset = Number.isFinite(target.offsetSec) ? target.offsetSec : 0;
  const beatDur = 60 / safeBpm;
  const countsPerPhrase = currentAudio.countsPerPhrase > 0 ? currentAudio.countsPerPhrase : 8;

  const cloned = keyframes.map((kf) => ({
    ...kf,
    poses: { ...kf.poses },
  }));

  if (target.mode === 'preserve-beats') {
    const mapped = cloned.map((kf) => {
      const beat = secondsToBeat(kf.timeSec, currentAudio.bpm, currentAudio.offsetSec);
      const nextTime = beatToSeconds(beat, safeBpm, safeOffset);
      return {
        ...kf,
        timeSec: round2(nextTime),
      };
    });
    return enforceMonotonicSpacing(mapped);
  }

  if (target.mode === 'snap-to-beats') {
    const snapped = cloned.map((kf) => {
      const nextTime = snapTimeToBeatDivision(kf.timeSec, safeBpm, safeOffset, 1);
      return {
        ...kf,
        timeSec: round2(nextTime),
      };
    });
    return enforceMonotonicSpacing(snapped);
  }

  // 'fit-to-audio-8counts'
  const currentSpan =
    cloned.length > 1 ? cloned[cloned.length - 1].timeSec - cloned[0].timeSec : beatDur * countsPerPhrase;
  const totalDur =
    target.durationSec !== undefined && target.durationSec > safeOffset + beatDur
      ? target.durationSec
      : Math.max(beatDur * countsPerPhrase, safeOffset + currentSpan);

  const availableSec = Math.max(beatDur, totalDur - safeOffset);
  const availableBeats = Math.max(1, Math.floor(availableSec / beatDur));

  if (cloned.length === 1) {
    return [{ ...cloned[0], timeSec: round2(safeOffset) }];
  }

  const intervals = cloned.length - 1;
  // Prefer integer 8-count steps when track is long enough, else even whole-beat steps
  const availablePhrases = Math.floor(availableBeats / countsPerPhrase);
  const beatsPerStep =
    availablePhrases >= intervals
      ? Math.max(countsPerPhrase, Math.floor(availablePhrases / intervals) * countsPerPhrase)
      : Math.max(1, Math.floor(availableBeats / intervals));

  const distributed = cloned.map((kf, idx) => ({
    ...kf,
    timeSec: round2(beatToSeconds(idx * beatsPerStep, safeBpm, safeOffset)),
  }));
  return enforceMonotonicSpacing(distributed);
}

export function previewKeyframeTimingSync(
  keyframes: Keyframe[],
  currentAudio: AudioConfig,
  target: TimingSyncTarget,
): KeyframeTimingPreviewRow[] {
  const recalculated = calculateKeyframeTimesFromAudio(keyframes, currentAudio, target);
  const phrase = currentAudio.countsPerPhrase > 0 ? currentAudio.countsPerPhrase : 8;

  return keyframes.map((kf, idx) => {
    const nextKf = recalculated[idx] ?? kf;
    const prevCount = secondsToEightCount(
      kf.timeSec,
      currentAudio.bpm,
      currentAudio.offsetSec,
      phrase,
    );
    const nextCount = secondsToEightCount(
      nextKf.timeSec,
      target.bpm,
      target.offsetSec,
      phrase,
    );
    return {
      keyframeId: kf.id,
      name: kf.name,
      previousTimeSec: kf.timeSec,
      nextTimeSec: nextKf.timeSec,
      previousCountLabel: prevCount.label,
      nextCountLabel: nextCount.label,
    };
  });
}

/**
 * Calculates BPM from a sequence of tap timestamps (milliseconds).
 */
export function computeTapTempo(
  tapTimestampsMs: number[],
): { bpm: number; sampleCount: number } | null {
  if (tapTimestampsMs.length < 2) return null;
  const recent = tapTimestampsMs.slice(-9);
  const intervals: number[] = [];

  for (let i = 1; i < recent.length; i++) {
    const dt = recent[i] - recent[i - 1];
    if (dt >= 200 && dt <= 2500) {
      intervals.push(dt);
    }
  }

  if (intervals.length === 0) return null;
  const avgMs = intervals.reduce((sum, v) => sum + v, 0) / intervals.length;
  const rawBpm = 60000 / avgMs;
  const bpm = Math.max(20, Math.min(300, Math.round(rawBpm)));
  return { bpm, sampleCount: intervals.length + 1 };
}
