import {
  analyzeAudioBeats,
  synthesizeRehearsalTrackPcm,
} from '../engine/index.ts';
import type {
  AudioBeatAnalysis,
  RehearsalTrackPreset,
} from '../types/choreography.ts';

const WAVEFORM_BUCKET_COUNT = 220;

export interface AudioTrackRecord {
  id: string;
  fileName: string;
  source: 'upload' | 'preset';
  presetId?: string;
  durationSec: number;
  peaks: number[];
  analysis: AudioBeatAnalysis;
}

export interface DecodedAudioMetadata extends AudioTrackRecord {}

export interface ExportAudioStreamHandle {
  stream: MediaStream | null;
  start: () => void;
  cleanup: () => void;
  audioIncluded: boolean;
}

function createAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & {
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = window.AudioContext ?? win.webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

function computePeaksFromSamples(samples: Float32Array, bucketCount: number): number[] {
  const safeBuckets = Math.max(1, Math.floor(bucketCount));
  const totalSamples = samples.length;
  if (totalSamples === 0) {
    return new Array<number>(safeBuckets).fill(0);
  }

  const samplesPerBucket = totalSamples / safeBuckets;
  const rawPeaks = new Array<number>(safeBuckets).fill(0);
  let maxPeak = 0;

  for (let i = 0; i < safeBuckets; i++) {
    const start = Math.floor(i * samplesPerBucket);
    const end = Math.min(totalSamples, Math.max(start + 1, Math.floor((i + 1) * samplesPerBucket)));
    const stride = Math.max(1, Math.floor((end - start) / 256));
    let bucketPeak = 0;

    for (let s = start; s < end; s += stride) {
      const amp = Math.abs(samples[s]);
      if (amp > bucketPeak) bucketPeak = amp;
    }

    rawPeaks[i] = bucketPeak;
    if (bucketPeak > maxPeak) maxPeak = bucketPeak;
  }

  if (maxPeak <= 1e-6) {
    return rawPeaks.map(() => 0);
  }

  return rawPeaks.map((value) => Math.max(0, Math.min(1, value / maxPeak)));
}

function mixDownToMono(buffer: AudioBuffer): Float32Array {
  const length = buffer.length;
  const channels = buffer.numberOfChannels;
  const mono = new Float32Array(length);
  if (channels === 0 || length === 0) return mono;

  const scale = 1 / channels;
  for (let ch = 0; ch < channels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      mono[i] += data[i] * scale;
    }
  }
  return mono;
}

function generateTrackId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

interface StoredTrack {
  record: AudioTrackRecord;
  buffer: AudioBuffer | null;
}

export class ChoreoAudioEngine {
  private context: AudioContext | null = null;
  private tracks = new Map<string, StoredTrack>();
  private activeTrackId: string | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private listeners = new Set<() => void>();

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Ignore subscriber errors so audio stays reliable.
      }
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private ensureContext(): AudioContext | null {
    if (this.context) return this.context;
    this.context = createAudioContext();
    return this.context;
  }

  private resumeContextSafely(ctx: AudioContext): void {
    try {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {
          // Autoplay policies may keep context suspended until a user gesture.
        });
      }
    } catch {
      // Ignore audio resume restrictions cleanly.
    }
  }

  private getActiveStored(): StoredTrack | null {
    if (!this.activeTrackId) return null;
    return this.tracks.get(this.activeTrackId) ?? null;
  }

  getTracks(): AudioTrackRecord[] {
    return Array.from(this.tracks.values()).map((entry) => entry.record);
  }

  getActiveTrack(): AudioTrackRecord | null {
    return this.getActiveStored()?.record ?? null;
  }

  async loadAudioFile(file: File): Promise<AudioTrackRecord> {
    const ctx = this.ensureContext();
    if (!ctx) {
      throw new Error('Audio decoding is unavailable in this browser.');
    }

    const arrayBuffer = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const mono = mixDownToMono(decoded);
    const peaks = computePeaksFromSamples(mono, WAVEFORM_BUCKET_COUNT);
    const analysis = analyzeAudioBeats(mono, decoded.sampleRate);

    const record: AudioTrackRecord = {
      id: generateTrackId('trk'),
      fileName: file.name,
      source: 'upload',
      durationSec: decoded.duration,
      peaks,
      analysis,
    };

    this.stop();
    this.tracks.set(record.id, { record, buffer: decoded });
    this.activeTrackId = record.id;
    this.notify();
    return record;
  }

  async loadAudioFiles(files: FileList | File[]): Promise<AudioTrackRecord[]> {
    const list = Array.from(files);
    const loaded: AudioTrackRecord[] = [];
    for (const file of list) {
      const rec = await this.loadAudioFile(file);
      loaded.push(rec);
    }
    return loaded;
  }

  async loadAudioFromVideoFile(
    file: File,
    opts?: { trimStartSec?: number; trimEndSec?: number; insertAtSec?: number },
  ): Promise<AudioTrackRecord> {
    const MAX_BYTES = 250 * 1024 * 1024;
    if (file.size > MAX_BYTES) {
      throw new Error(
        'El video supera los 250 MB y extraer el audio podría agotar la memoria del navegador. Recórtalo o usa un archivo más liviano.',
      );
    }

    const ctx = this.ensureContext();
    if (!ctx) {
      throw new Error('La decodificación de audio no está disponible en este navegador.');
    }

    let decoded: AudioBuffer;
    try {
      const arrayBuffer = await file.arrayBuffer();
      decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    } catch {
      throw new Error(
        'No se pudo decodificar la pista de audio del video (formato no soportado por este navegador o video sin audio).',
      );
    }

    const trimStart = Math.max(0, Math.min(opts?.trimStartSec ?? 0, decoded.duration));
    const trimEnd = Math.max(trimStart, Math.min(opts?.trimEndSec ?? decoded.duration, decoded.duration));
    const insertAt = Math.max(0, opts?.insertAtSec ?? 0);

    let finalBuffer = decoded;
    if (trimStart > 0.02 || trimEnd < decoded.duration - 0.05 || insertAt > 0.02) {
      const sr = decoded.sampleRate;
      const startFrame = Math.min(decoded.length, Math.floor(trimStart * sr));
      const endFrame = Math.max(startFrame + 1, Math.min(decoded.length, Math.ceil(trimEnd * sr)));
      const sliceLen = Math.max(1, endFrame - startFrame);
      const padFrames = Math.floor(insertAt * sr);
      const totalLen = padFrames + sliceLen;

      const aligned = ctx.createBuffer(decoded.numberOfChannels, totalLen, sr);
      for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
        const src = decoded.getChannelData(ch);
        const dst = aligned.getChannelData(ch);
        dst.set(src.subarray(startFrame, startFrame + sliceLen), padFrames);
      }
      finalBuffer = aligned;
    }

    const mono = mixDownToMono(finalBuffer);
    const peaks = computePeaksFromSamples(mono, WAVEFORM_BUCKET_COUNT);
    const analysis = analyzeAudioBeats(mono, finalBuffer.sampleRate);

    const record: AudioTrackRecord = {
      id: generateTrackId('vid-audio'),
      fileName: file.name,
      source: 'upload',
      durationSec: finalBuffer.duration,
      peaks,
      analysis,
    };

    this.stop();
    this.tracks.set(record.id, { record, buffer: finalBuffer });
    this.activeTrackId = record.id;
    this.notify();
    return record;
  }

  loadRehearsalTrack(preset: RehearsalTrackPreset): AudioTrackRecord {
    // Reuse existing preset instance if already added
    for (const entry of this.tracks.values()) {
      if (entry.record.source === 'preset' && entry.record.presetId === preset.id) {
        this.stop();
        this.activeTrackId = entry.record.id;
        this.notify();
        return entry.record;
      }
    }

    const sampleRate = 22050;
    const pcm = synthesizeRehearsalTrackPcm(preset, sampleRate);
    const peaks = computePeaksFromSamples(pcm.samples, WAVEFORM_BUCKET_COUNT);
    const analysis = analyzeAudioBeats(pcm.samples, pcm.sampleRate);

    let buffer: AudioBuffer | null = null;
    const ctx = this.ensureContext();
    if (ctx) {
      try {
        buffer = ctx.createBuffer(1, pcm.samples.length, pcm.sampleRate);
        buffer.getChannelData(0).set(pcm.samples);
      } catch {
        buffer = null;
      }
    }

    const record: AudioTrackRecord = {
      id: `preset-${preset.id}`,
      fileName: `${preset.name}.wav`,
      source: 'preset',
      presetId: preset.id,
      durationSec: pcm.durationSec,
      peaks,
      analysis,
    };

    this.stop();
    this.tracks.set(record.id, { record, buffer });
    this.activeTrackId = record.id;
    this.notify();
    return record;
  }

  selectTrack(id: string): AudioTrackRecord | null {
    const entry = this.tracks.get(id);
    if (!entry) return null;
    this.stop();
    this.activeTrackId = id;
    this.notify();
    return entry.record;
  }

  removeTrack(id: string): AudioTrackRecord | null {
    if (!this.tracks.has(id)) return this.getActiveTrack();
    if (this.activeTrackId === id) {
      this.stop();
    }
    this.tracks.delete(id);
    if (this.activeTrackId === id) {
      const firstRemaining = Array.from(this.tracks.keys())[0] ?? null;
      this.activeTrackId = firstRemaining;
    }
    this.notify();
    return this.getActiveTrack();
  }

  clearAudio(): void {
    this.stop();
    this.activeTrackId = null;
    this.notify();
  }

  hasAudio(): boolean {
    return this.getActiveStored()?.buffer !== null && this.getActiveStored() !== null;
  }

  getFileName(): string | null {
    return this.getActiveStored()?.record.fileName ?? null;
  }

  getDurationSec(): number {
    return this.getActiveStored()?.record.durationSec ?? 0;
  }

  start(offsetSec: number, playbackRate: number): void {
    this.stop();
    const active = this.getActiveStored();
    if (!active?.buffer) return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      this.resumeContextSafely(ctx);
      const safeRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
      const safeOffset = Number.isFinite(offsetSec) ? Math.max(0, offsetSec) : 0;

      if (safeOffset >= active.buffer.duration - 0.005) {
        return;
      }

      const source = ctx.createBufferSource();
      source.buffer = active.buffer;
      source.playbackRate.value = safeRate;
      source.connect(ctx.destination);
      source.onended = () => {
        if (this.sourceNode === source) {
          this.sourceNode = null;
        }
        try {
          source.disconnect();
        } catch {
          // Node may already be disconnected.
        }
      };

      this.sourceNode = source;
      source.start(0, safeOffset);
    } catch {
      this.sourceNode = null;
    }
  }

  stop(): void {
    const active = this.sourceNode;
    this.sourceNode = null;
    if (!active) return;

    try {
      active.onended = null;
      active.stop();
    } catch {
      // Stopping an already stopped node throws InvalidStateError.
    }

    try {
      active.disconnect();
    } catch {
      // Ignore disconnect errors on already torn-down nodes.
    }
  }

  updatePlaybackRate(rate: number): void {
    if (!this.sourceNode) return;
    const safeRate = Number.isFinite(rate) && rate > 0 ? rate : 1;
    try {
      this.sourceNode.playbackRate.value = safeRate;
    } catch {
      // Ignore if audio context is unavailable or closed.
    }
  }

  playMetronomeClick(isDownbeat: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      this.resumeContextSafely(ctx);
      const now = ctx.currentTime;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();

      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(isDownbeat ? 1174.66 : 783.99, now);

      const peakGain = isDownbeat ? 0.22 : 0.13;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peakGain, now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);

      oscillator.connect(gain);
      gain.connect(ctx.destination);

      oscillator.onended = () => {
        try {
          oscillator.disconnect();
          gain.disconnect();
        } catch {
          // Ignore disconnect errors after playback finishes.
        }
      };

      oscillator.start(now);
      oscillator.stop(now + 0.045);
    } catch {
      // Never fail playback when audio output is blocked.
    }
  }

  /**
   * Builds a MediaStream destination carrying the active audio buffer and/or
   * beat metronome clicks for MediaRecorder muxing during video export.
   * Gracefully falls back to video-only if AudioContext is suspended/unavailable.
   */
  async createExportAudioStream(
    startSec: number,
    durationSec: number,
    playbackRate: number,
    opts: {
      includeAudio: boolean;
      includeMetronome: boolean;
      bpm: number;
      offsetSec: number;
      countsPerPhrase: number;
    },
  ): Promise<ExportAudioStreamHandle> {
    const noop: ExportAudioStreamHandle = {
      stream: null,
      start: () => {},
      cleanup: () => {},
      audioIncluded: false,
    };

    const activeBuffer = opts.includeAudio ? (this.getActiveStored()?.buffer ?? null) : null;
    if (!activeBuffer && !opts.includeMetronome) {
      return noop;
    }

    const ctx = this.ensureContext();
    if (!ctx || typeof ctx.createMediaStreamDestination !== 'function') {
      return noop;
    }

    try {
      if (ctx.state === 'suspended') {
        await Promise.race([
          ctx.resume().catch(() => {}),
          new Promise<void>((resolve) => setTimeout(resolve, 250)),
        ]);
      }
    } catch {
      return noop;
    }

    if (ctx.state !== 'running') {
      return noop;
    }

    try {
      const dest = ctx.createMediaStreamDestination();
      const nodes: AudioNode[] = [];
      const sources: AudioScheduledSourceNode[] = [];
      const safeRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
      const wallDuration = Math.max(0.1, durationSec / safeRate);

      const start = () => {
        const now = ctx.currentTime + 0.03;

        if (activeBuffer && startSec < activeBuffer.duration - 0.01) {
          const src = ctx.createBufferSource();
          src.buffer = activeBuffer;
          src.playbackRate.value = safeRate;
          src.connect(dest);
          const playableDur = Math.min(durationSec, activeBuffer.duration - startSec);
          src.start(now, Math.max(0, startSec), Math.max(0.05, playableDur));
          sources.push(src);
          nodes.push(src);
        }

        if (opts.includeMetronome && opts.bpm > 0) {
          const beatDur = 60 / opts.bpm;
          const phrase = opts.countsPerPhrase > 0 ? opts.countsPerPhrase : 8;
          const firstBeat = Math.max(0, Math.ceil((startSec - opts.offsetSec) / beatDur - 1e-6));
          const endSec = startSec + durationSec;

          for (let b = firstBeat; ; b++) {
            const beatTimeSec = opts.offsetSec + b * beatDur;
            if (beatTimeSec > endSec + 1e-4) break;
            if (beatTimeSec < startSec - 1e-4) continue;

            const scheduleAt = now + (beatTimeSec - startSec) / safeRate;
            if (scheduleAt > now + wallDuration + 0.05) break;

            const isDownbeat = ((b % phrase) + phrase) % phrase === 0;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(isDownbeat ? 1174.66 : 783.99, scheduleAt);

            gain.gain.setValueAtTime(0.0001, scheduleAt);
            gain.gain.linearRampToValueAtTime(isDownbeat ? 0.2 : 0.12, scheduleAt + 0.004);
            gain.gain.exponentialRampToValueAtTime(0.0001, scheduleAt + 0.04);

            osc.connect(gain);
            gain.connect(dest);
            osc.start(scheduleAt);
            osc.stop(scheduleAt + 0.045);

            sources.push(osc);
            nodes.push(osc, gain);
          }
        }
      };

      const cleanup = () => {
        for (const s of sources) {
          try {
            s.stop();
          } catch {
            // Already ended.
          }
        }
        for (const n of nodes) {
          try {
            n.disconnect();
          } catch {
            // Already disconnected.
          }
        }
        try {
          dest.disconnect();
        } catch {
          // Ignore.
        }
      };

      return {
        stream: dest.stream,
        start,
        cleanup,
        audioIncluded: true,
      };
    } catch {
      return noop;
    }
  }
}

export const audioEngine = new ChoreoAudioEngine();
