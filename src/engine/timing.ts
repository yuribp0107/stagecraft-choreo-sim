import type { EightCountPosition } from '../types/choreography.ts';

export const DEFAULT_COUNTS_PER_PHRASE = 8;

export function bpmToBeatDurationSec(bpm: number): number {
  const safeBpm = Number.isFinite(bpm) && bpm > 0 ? bpm : 120;
  return 60 / safeBpm;
}

export function beatToSeconds(beat: number, bpm: number, offsetSec = 0): number {
  return offsetSec + beat * bpmToBeatDurationSec(bpm);
}

export function secondsToBeat(timeSec: number, bpm: number, offsetSec = 0): number {
  return (timeSec - offsetSec) / bpmToBeatDurationSec(bpm);
}

export function eightCountsToSeconds(
  eightCounts: number,
  bpm: number,
  offsetSec = 0,
  countsPerPhrase = DEFAULT_COUNTS_PER_PHRASE,
): number {
  const safePhrase = countsPerPhrase > 0 ? countsPerPhrase : DEFAULT_COUNTS_PER_PHRASE;
  return beatToSeconds(eightCounts * safePhrase, bpm, offsetSec);
}

export function secondsToEightCount(
  timeSec: number,
  bpm: number,
  offsetSec = 0,
  countsPerPhrase = DEFAULT_COUNTS_PER_PHRASE,
): EightCountPosition {
  const safePhrase = countsPerPhrase > 0 ? countsPerPhrase : DEFAULT_COUNTS_PER_PHRASE;
  const rawBeat = secondsToBeat(timeSec, bpm, offsetSec);
  const beat = Math.abs(rawBeat) < 1e-9 ? 0 : rawBeat;

  if (beat < 0) {
    return {
      beat,
      eightCount: 0,
      beatInCount: beat,
      label: `Pre · ${beat.toFixed(1)}`,
    };
  }

  // Round tiny floating-point noise like 7.999999999999 -> 8.0
  const epsilonBeat = beat + 1e-9;
  const eightCount = Math.floor(epsilonBeat / safePhrase) + 1;
  const beatInCount = (epsilonBeat % safePhrase) + 1;
  const roundedBeatInCount = Number(beatInCount.toFixed(1));
  const displayBeatInCount = roundedBeatInCount >= safePhrase + 1 ? 1 : roundedBeatInCount;
  const displayEightCount =
    roundedBeatInCount >= safePhrase + 1 ? eightCount + 1 : eightCount;

  return {
    beat,
    eightCount: displayEightCount,
    beatInCount: displayBeatInCount,
    label: `C${displayEightCount} · ${displayBeatInCount.toFixed(1)}`,
  };
}

export function snapTimeToBeatDivision(
  timeSec: number,
  bpm: number,
  offsetSec = 0,
  division = 2,
): number {
  const safeDiv = Number.isFinite(division) && division > 0 ? division : 1;
  const beat = secondsToBeat(timeSec, bpm, offsetSec);
  const snappedBeat = Math.round(beat * safeDiv) / safeDiv;
  return Number(beatToSeconds(snappedBeat, bpm, offsetSec).toFixed(4));
}

export function formatSeconds(timeSec: number): string {
  const safe = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  const totalCs = Math.round(safe * 100);
  const minutes = Math.floor(totalCs / 6000);
  const wholeSeconds = Math.floor((totalCs % 6000) / 100);
  const centiseconds = totalCs % 100;

  return `${String(minutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}.${String(centiseconds).padStart(2, '0')}`;
}
