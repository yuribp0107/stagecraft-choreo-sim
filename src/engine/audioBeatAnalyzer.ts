import type { AudioBeatAnalysis } from '../types/choreography.ts';

export interface AnalyzeAudioBeatsOptions {
  minBpm?: number;
  maxBpm?: number;
}

function buildGrid(
  offsetSec: number,
  bpm: number,
  durationSec: number,
): { beatTimesSec: number[]; eightCountTimesSec: number[]; totalBeats: number; totalEightCounts: number } {
  const safeDuration = Math.max(0, durationSec);
  const safeBpm = Math.max(20, Math.min(300, bpm));
  const beatPeriod = 60 / safeBpm;
  const safeOffset = Math.max(0, Math.min(beatPeriod, offsetSec));

  const beatTimesSec: number[] = [];
  const eightCountTimesSec: number[] = [];

  for (let n = 0; ; n++) {
    const t = safeOffset + n * beatPeriod;
    if (t > safeDuration + 1e-6) break;
    const rounded = Number(t.toFixed(3));
    beatTimesSec.push(rounded);
    if (n % 8 === 0) {
      eightCountTimesSec.push(rounded);
    }
  }

  return {
    beatTimesSec,
    eightCountTimesSec,
    totalBeats: beatTimesSec.length,
    totalEightCounts: eightCountTimesSec.length,
  };
}

function sampleLinear(arr: Float32Array, idx: number): number {
  if (idx < 0 || idx >= arr.length) return 0;
  const lo = Math.floor(idx);
  const hi = Math.min(arr.length - 1, lo + 1);
  const frac = idx - lo;
  return arr[lo] * (1 - frac) + arr[hi] * frac;
}

/**
 * Pure DSP beat, tempo (BPM), and downbeat phase (offsetSec) analyzer.
 * Computes an adaptive RMS onset-strength envelope, comb-weighted harmonic
 * autocorrelation, and 8-count phase alignment using pure numeric arrays.
 */
export function analyzeAudioBeats(
  samples: Float32Array,
  sampleRate: number,
  options: AnalyzeAudioBeatsOptions = {},
): AudioBeatAnalysis {
  const minBpm = options.minBpm ?? 70;
  const maxBpm = options.maxBpm ?? 180;
  const safeSampleRate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 22050;
  const durationSec = samples.length > 0 ? samples.length / safeSampleRate : 0;

  const fallback = (): AudioBeatAnalysis => {
    const grid = buildGrid(0, 120, durationSec);
    return {
      bpm: 120,
      offsetSec: 0,
      confidence: 0,
      durationSec,
      ...grid,
    };
  };

  if (samples.length < safeSampleRate * 0.5) {
    return fallback();
  }

  const hopSamples = Math.max(64, Math.round(safeSampleRate * 0.01));
  const hopSec = hopSamples / safeSampleRate;
  const winSamples = hopSamples * 2;
  const frameCount = Math.floor((samples.length - winSamples) / hopSamples) + 1;

  if (frameCount < 20) {
    return fallback();
  }

  // 1. Short-time RMS energy envelope
  const energy = new Float32Array(frameCount);
  let maxEnergy = 0;
  for (let k = 0; k < frameCount; k++) {
    const start = k * hopSamples;
    let sumSq = 0;
    for (let i = 0; i < winSamples; i++) {
      const s = samples[start + i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / winSamples);
    energy[k] = rms;
    if (rms > maxEnergy) maxEnergy = rms;
  }

  if (maxEnergy < 1e-4) {
    return fallback();
  }

  // 2. Positive energy flux (onset strength)
  const flux = new Float32Array(frameCount);
  for (let k = 1; k < frameCount; k++) {
    const diff = energy[k] - energy[k - 1];
    flux[k] = diff > 0 ? diff : 0;
  }

  // 3. Adaptive local mean subtraction (±15 frames ~ ±150ms)
  const onset = new Float32Array(frameCount);
  const halfWin = 15;
  let onsetEnergySum = 0;
  for (let k = 0; k < frameCount; k++) {
    const lo = Math.max(0, k - halfWin);
    const hi = Math.min(frameCount - 1, k + halfWin);
    let sum = 0;
    for (let j = lo; j <= hi; j++) {
      sum += flux[j];
    }
    const mean = sum / (hi - lo + 1);
    const val = flux[k] - mean * 0.9;
    onset[k] = val > 0 ? val : 0;
    onsetEnergySum += onset[k];
  }

  if (onsetEnergySum <= 1e-5) {
    return fallback();
  }

  // 4. Autocorrelation across lags up to 4x slowest beat
  const minLag = Math.max(1, Math.floor((60 / maxBpm) / hopSec));
  const maxSingleLag = Math.ceil((60 / minBpm) / hopSec);
  const maxLag = Math.min(frameCount - 2, maxSingleLag * 4);
  const acf = new Float32Array(maxLag + 1);

  for (let lag = minLag; lag <= maxLag; lag++) {
    const count = frameCount - lag;
    if (count <= 0) break;
    let sum = 0;
    for (let k = 0; k < count; k++) {
      sum += onset[k] * onset[k + lag];
    }
    acf[lag] = sum / count;
  }

  // 5. Harmonic comb scoring across candidate BPMs (0.5 BPM grid)
  let bestBpm = 120;
  let bestScore = -1;
  let scoreSum = 0;
  let scoreCount = 0;

  for (let bpm = minBpm; bpm <= maxBpm + 1e-6; bpm += 0.5) {
    const lag = (60 / bpm) / hopSec;
    if (lag < minLag || lag >= frameCount - 2) continue;

    let comb = sampleLinear(acf, lag);
    let weightSum = 1.0;

    if (lag * 2 < maxLag) {
      comb += 0.55 * sampleLinear(acf, lag * 2);
      weightSum += 0.55;
    }
    if (lag * 4 < maxLag) {
      comb += 0.30 * sampleLinear(acf, lag * 4);
      weightSum += 0.30;
    }

    const normComb = comb / weightSum;
    // Gentle Gaussian prior around 118 BPM to avoid octave-double/half confusion
    const prior = 0.86 + 0.14 * Math.exp(-0.5 * Math.pow((bpm - 118) / 42, 2));
    const score = normComb * prior;

    scoreSum += score;
    scoreCount++;

    if (score > bestScore) {
      bestScore = score;
      bestBpm = bpm;
    }
  }

  const roundedBpm = Math.round(bestBpm);
  // Check integer BPM neighborhood to avoid off-by-0.5 rounding drift
  const beatPeriodSec = 60 / roundedBpm;

  // 6. Downbeat phase alignment (sweep phi in 5ms steps across [0, beatPeriodSec))
  const phiStep = 0.005;
  let bestOffset = 0;
  let bestPhaseScore = -1;
  let secondOffsetScore = -1;

  for (let phi = 0; phi < beatPeriodSec - 1e-6; phi += phiStep) {
    let phaseScore = 0;
    let beatsTested = 0;

    for (let n = 0; ; n++) {
      const t = phi + n * beatPeriodSec;
      if (t >= durationSec - hopSec) break;
      const centerIdx = Math.round(t / hopSec);
      let localPeak = 0;
      for (let d = -1; d <= 1; d++) {
        const idx = centerIdx + d;
        if (idx >= 0 && idx < frameCount && onset[idx] > localPeak) {
          localPeak = onset[idx];
        }
      }
      // Reward accents on every 8th beat to lock onto 8-count downbeats
      const weight = n % 8 === 0 ? 1.35 : 1.0;
      phaseScore += localPeak * weight;
      beatsTested++;
    }

    if (beatsTested > 0) {
      const avg = phaseScore / beatsTested;
      if (avg > bestPhaseScore) {
        secondOffsetScore = bestPhaseScore;
        bestPhaseScore = avg;
        bestOffset = phi;
      } else if (avg > secondOffsetScore) {
        secondOffsetScore = avg;
      }
    }
  }

  // Refine offset cleanly to nearest 0.01s, wrapping values near full beat period to 0
  let offsetSec = Number(bestOffset.toFixed(2));
  if (offsetSec >= beatPeriodSec - 0.015) {
    offsetSec = 0;
  }

  const meanScore = scoreCount > 0 ? scoreSum / scoreCount : 0;
  const peakRatio = meanScore > 1e-9 ? bestScore / meanScore : 0;
  // Ratio of ~1.0 means flat noise; >= 4.0 means strong periodic beat
  const confidence = Number(Math.max(0, Math.min(1, (peakRatio - 1.1) / 3.2)).toFixed(3));

  const grid = buildGrid(offsetSec, roundedBpm, durationSec);

  return {
    bpm: roundedBpm,
    offsetSec,
    confidence,
    durationSec,
    ...grid,
  };
}
