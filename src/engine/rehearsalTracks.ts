import type { RehearsalTrackPreset } from '../types/choreography.ts';

export const REHEARSAL_TRACK_PRESETS: ReadonlyArray<RehearsalTrackPreset> = [
  {
    id: 'pop-120',
    name: 'Pop Groove (120 BPM)',
    genre: 'Pop',
    bpm: 120,
    offsetSec: 0,
    eightCounts: 4,
    description: 'Four 8-counts on a crisp 4/4 kick/snare groove with accented beat 1.',
  },
  {
    id: 'urban-96',
    name: 'Urban Hip-Hop (96 BPM)',
    genre: 'Hip-Hop',
    bpm: 96,
    offsetSec: 0.25,
    eightCounts: 4,
    description: 'Mid-tempo pocket groove with a 0.25s pickup before count 1.',
  },
  {
    id: 'house-132',
    name: 'Fast House (132 BPM)',
    genre: 'House',
    bpm: 132,
    offsetSec: 0,
    eightCounts: 4,
    description: 'High-energy four-on-the-floor pulse for rapid transitions.',
  },
];

export interface SynthesizedTrackPcm {
  samples: Float32Array;
  sampleRate: number;
  durationSec: number;
}

function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

/**
 * Deterministically synthesizes a musical rehearsal track in pure PCM
 * (kick, snare/clap, hi-hat, low bass pulse) with accented 8-count downbeats.
 */
export function synthesizeRehearsalTrackPcm(
  preset: RehearsalTrackPreset,
  sampleRate = 22050,
): SynthesizedTrackPcm {
  const safeRate = Math.max(8000, Math.round(sampleRate));
  const beatPeriod = 60 / preset.bpm;
  const totalBeats = preset.eightCounts * 8;
  const durationSec = preset.offsetSec + totalBeats * beatPeriod;
  const sampleCount = Math.max(1, Math.ceil(durationSec * safeRate));
  const samples = new Float32Array(sampleCount);
  const rand = makeRng(
    preset.id.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 17),
  );

  const addKick = (startSec: number, accent: number) => {
    const startIdx = Math.floor(startSec * safeRate);
    const len = Math.floor(0.16 * safeRate);
    let phase = 0;
    for (let i = 0; i < len; i++) {
      const idx = startIdx + i;
      if (idx < 0 || idx >= sampleCount) continue;
      const t = i / safeRate;
      const freq = 52 + 125 * Math.exp(-t * 36);
      phase += (2 * Math.PI * freq) / safeRate;
      const env = Math.exp(-t * 19);
      samples[idx] += Math.sin(phase) * env * accent;
    }
  };

  const addSnare = (startSec: number, gain: number) => {
    const startIdx = Math.floor(startSec * safeRate);
    const len = Math.floor(0.11 * safeRate);
    for (let i = 0; i < len; i++) {
      const idx = startIdx + i;
      if (idx < 0 || idx >= sampleCount) continue;
      const t = i / safeRate;
      const noise = rand() * 2 - 1;
      const tone = Math.sin(2 * Math.PI * 195 * t) * Math.exp(-t * 35);
      const env = Math.exp(-t * 28);
      samples[idx] += (noise * 0.65 + tone * 0.35) * env * gain;
    }
  };

  const addHat = (startSec: number, gain: number) => {
    const startIdx = Math.floor(startSec * safeRate);
    const len = Math.floor(0.04 * safeRate);
    let prevNoise = 0;
    for (let i = 0; i < len; i++) {
      const idx = startIdx + i;
      if (idx < 0 || idx >= sampleCount) continue;
      const t = i / safeRate;
      const raw = rand() * 2 - 1;
      const hp = raw - prevNoise * 0.85;
      prevNoise = raw;
      const env = Math.exp(-t * 75);
      samples[idx] += hp * env * gain;
    }
  };

  const addBass = (startSec: number, freq: number, durSec: number, gain: number) => {
    const startIdx = Math.floor(startSec * safeRate);
    const len = Math.floor(durSec * safeRate);
    for (let i = 0; i < len; i++) {
      const idx = startIdx + i;
      if (idx < 0 || idx >= sampleCount) continue;
      const t = i / safeRate;
      const attack = Math.min(1, t / 0.01);
      const decay = Math.exp(-t * 6.5);
      const wave =
        Math.sin(2 * Math.PI * freq * t) * 0.78 +
        Math.sin(2 * Math.PI * freq * 2 * t) * 0.22;
      samples[idx] += wave * attack * decay * gain;
    }
  };

  const bassNotes =
    preset.id === 'urban-96'
      ? [55, 55, 65.41, 49]
      : preset.id === 'house-132'
        ? [65.41, 73.42, 82.41, 58.27]
        : [65.41, 65.41, 58.27, 49];

  for (let b = 0; b < totalBeats; b++) {
    const t = preset.offsetSec + b * beatPeriod;
    const beatIn8 = b % 8;
    const isPhraseDownbeat = beatIn8 === 0;
    const isBackbeat = beatIn8 === 2 || beatIn8 === 6;

    // Kick on every beat (extra punch on phrase downbeat 1 of each 8-count)
    addKick(t, isPhraseDownbeat ? 1.15 : isBackbeat ? 0.7 : 0.82);

    // Crisp snare/clap on backbeats
    if (isBackbeat) {
      addSnare(t, 0.42);
    }

    // Eighth-note hi-hat groove
    addHat(t, 0.11);
    addHat(t + beatPeriod * 0.5, 0.15);

    // Bass pulse every 2 beats
    if (b % 2 === 0) {
      const noteFreq = bassNotes[Math.floor((b / 2) % bassNotes.length)];
      addBass(t, noteFreq, beatPeriod * 1.4, 0.22);
    }
  }

  // Peak-normalize to 0.88 to keep clean headroom
  let peak = 0;
  for (let i = 0; i < sampleCount; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  if (peak > 1e-6) {
    const scale = 0.88 / peak;
    for (let i = 0; i < sampleCount; i++) {
      samples[i] *= scale;
    }
  }

  return {
    samples,
    sampleRate: safeRate,
    durationSec,
  };
}
