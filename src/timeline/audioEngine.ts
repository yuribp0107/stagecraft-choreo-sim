const WAVEFORM_BUCKET_COUNT = 220;

export interface DecodedAudioMetadata {
  fileName: string;
  durationSec: number;
  peaks: number[];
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

function computeNormalizedPeaks(buffer: AudioBuffer, bucketCount: number): number[] {
  const safeBuckets = Math.max(1, Math.floor(bucketCount));
  const totalSamples = buffer.length;
  if (totalSamples === 0 || buffer.numberOfChannels === 0) {
    return new Array<number>(safeBuckets).fill(0);
  }

  const channelData: Float32Array[] = [];
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    channelData.push(buffer.getChannelData(ch));
  }

  const samplesPerBucket = totalSamples / safeBuckets;
  const rawPeaks = new Array<number>(safeBuckets).fill(0);
  let maxPeak = 0;

  for (let i = 0; i < safeBuckets; i++) {
    const start = Math.floor(i * samplesPerBucket);
    const end = Math.min(totalSamples, Math.max(start + 1, Math.floor((i + 1) * samplesPerBucket)));
    // Sample stride keeps long tracks responsive without dropping peaks on short clips.
    const stride = Math.max(1, Math.floor((end - start) / 256));
    let bucketPeak = 0;

    for (let ch = 0; ch < channelData.length; ch++) {
      const data = channelData[ch];
      for (let s = start; s < end; s += stride) {
        const amp = Math.abs(data[s]);
        if (amp > bucketPeak) {
          bucketPeak = amp;
        }
      }
    }

    rawPeaks[i] = bucketPeak;
    if (bucketPeak > maxPeak) {
      maxPeak = bucketPeak;
    }
  }

  if (maxPeak <= 1e-6) {
    return rawPeaks.map(() => 0);
  }

  return rawPeaks.map((value) => Math.max(0, Math.min(1, value / maxPeak)));
}

export class ChoreoAudioEngine {
  private context: AudioContext | null = null;
  private audioBuffer: AudioBuffer | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private fileName: string | null = null;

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

  async loadAudioFile(file: File): Promise<DecodedAudioMetadata> {
    const ctx = this.ensureContext();
    if (!ctx) {
      throw new Error('Audio playback is unavailable in this browser.');
    }

    const arrayBuffer = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));

    this.stop();
    this.audioBuffer = decoded;
    this.fileName = file.name;

    return {
      fileName: file.name,
      durationSec: decoded.duration,
      peaks: computeNormalizedPeaks(decoded, WAVEFORM_BUCKET_COUNT),
    };
  }

  clearAudio(): void {
    this.stop();
    this.audioBuffer = null;
    this.fileName = null;
  }

  hasAudio(): boolean {
    return this.audioBuffer !== null;
  }

  getFileName(): string | null {
    return this.fileName;
  }

  getDurationSec(): number {
    return this.audioBuffer?.duration ?? 0;
  }

  start(offsetSec: number, playbackRate: number): void {
    this.stop();
    if (!this.audioBuffer) return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      this.resumeContextSafely(ctx);
      const safeRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
      const safeOffset = Number.isFinite(offsetSec) ? Math.max(0, offsetSec) : 0;

      if (safeOffset >= this.audioBuffer.duration - 0.005) {
        return;
      }

      const source = ctx.createBufferSource();
      source.buffer = this.audioBuffer;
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
}

export const audioEngine = new ChoreoAudioEngine();
