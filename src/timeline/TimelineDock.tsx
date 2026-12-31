import { type ChangeEvent, type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  ChevronLeft,
  ChevronRight,
  Copy,
  Music2,
  Pause,
  Play,
  Plus,
  Repeat,
  SkipBack,
  Trash2,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import { computeTapTempo, getDanceStepPresetMeta } from '../engine/index.ts';
import { getProjectDurationSec } from '../engine/motionEngine.ts';
import {
  beatToSeconds,
  bpmToBeatDurationSec,
  formatSeconds,
  secondsToEightCount,
} from '../engine/timing.ts';
import { useChoreoStore } from '../store/useChoreoStore.ts';
import type {
  EasingType,
  FrameSnapshot,
  PlaybackRate,
  SpatialDiagnostics,
} from '../types/choreography.ts';
import { audioEngine, type AudioTrackRecord } from './audioEngine.ts';

interface TimelineDockProps {
  diagnostics: SpatialDiagnostics;
  snapshot: FrameSnapshot;
  onOpenAudioDialog: () => void;
}

const PLAYBACK_RATES: ReadonlyArray<PlaybackRate> = [0.5, 0.75, 1, 1.25];

const EASING_OPTIONS: ReadonlyArray<{ value: EasingType; label: string }> = [
  { value: 'linear', label: 'Linear' },
  { value: 'easeInOutQuad', label: 'Ease Quad' },
  { value: 'easeInOutCubic', label: 'Ease Cubic' },
];

function formatRateLabel(rate: PlaybackRate): string {
  return rate === 1 ? '1.0x' : `${rate}x`;
}

interface KeyframeNameInputProps {
  id: string;
  name: string;
  onCommit: (id: string, name: string) => void;
}

function KeyframeNameInput({ id, name, onCommit }: KeyframeNameInputProps) {
  const [draft, setDraft] = useState(name);

  useEffect(() => {
    setDraft(name);
  }, [name]);

  const commit = () => {
    const trimmed = draft.trim();
    if (!trimmed) {
      setDraft(name);
      return;
    }
    if (trimmed !== name) {
      onCommit(id, trimmed);
    }
  };

  return (
    <input
      type="text"
      aria-label="Keyframe name"
      value={draft}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(name);
          e.currentTarget.blur();
        }
      }}
      className="w-32 rounded border border-[#243042] bg-[#0A0D12] px-1.5 py-0.5 text-xs font-semibold text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
    />
  );
}

export function TimelineDock({
  diagnostics,
  snapshot,
  onOpenAudioDialog,
}: TimelineDockProps) {
  const project = useChoreoStore((s) => s.project);
  const currentTimeSec = useChoreoStore((s) => s.currentTimeSec);
  const isPlaying = useChoreoStore((s) => s.isPlaying);
  const playbackRate = useChoreoStore((s) => s.playbackRate);
  const selectedKeyframeId = useChoreoStore((s) => s.selectedKeyframeId);
  const selectedPerformerId = useChoreoStore((s) => s.selectedPerformerId);
  const metronomeEnabled = useChoreoStore((s) => s.metronomeEnabled);
  const selectedPoseTrack = selectedPerformerId
    ? (project.poseTracks?.[selectedPerformerId] ?? [])
    : [];
  const selectedStepClips = selectedPerformerId
    ? (project.stepClips?.[selectedPerformerId] ?? [])
    : [];

  const setCurrentTimeSec = useChoreoStore((s) => s.setCurrentTimeSec);
  const setIsPlaying = useChoreoStore((s) => s.setIsPlaying);
  const setPlaybackRate = useChoreoStore((s) => s.setPlaybackRate);
  const selectKeyframe = useChoreoStore((s) => s.selectKeyframe);
  const toggleOverlay = useChoreoStore((s) => s.toggleOverlay);
  const updateAudioConfig = useChoreoStore((s) => s.updateAudioConfig);
  const syncKeyframesToAudio = useChoreoStore((s) => s.syncKeyframesToAudio);
  const addKeyframe = useChoreoStore((s) => s.addKeyframe);
  const duplicateKeyframe = useChoreoStore((s) => s.duplicateKeyframe);
  const reorderKeyframe = useChoreoStore((s) => s.reorderKeyframe);
  const renameKeyframe = useChoreoStore((s) => s.renameKeyframe);
  const updateKeyframeEasing = useChoreoStore((s) => s.updateKeyframeEasing);
  const deleteKeyframe = useChoreoStore((s) => s.deleteKeyframe);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameMsRef = useRef<number | null>(null);
  const lastWrittenTimeRef = useRef<number>(currentTimeSec);
  const lastBeatIndexRef = useRef<number>(0);
  const tapTimesRef = useRef<number[]>([]);

  const [activeTrack, setActiveTrack] = useState<AudioTrackRecord | null>(() =>
    audioEngine.getActiveTrack(),
  );
  const [peaks, setPeaks] = useState<number[]>(() => audioEngine.getActiveTrack()?.peaks ?? []);
  const [dismissedBannerTrackId, setDismissedBannerTrackId] = useState<string | null>(null);
  const [tapCount, setTapCount] = useState<number>(0);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);

  const [bpmDraft, setBpmDraft] = useState(String(project.audio.bpm));
  const [offsetDraft, setOffsetDraft] = useState(String(project.audio.offsetSec));
  const [loopStartDraft, setLoopStartDraft] = useState(project.audio.loopStartSec.toFixed(1));
  const [loopEndDraft, setLoopEndDraft] = useState(project.audio.loopEndSec.toFixed(1));

  useEffect(() => {
    setBpmDraft(String(project.audio.bpm));
  }, [project.audio.bpm]);

  useEffect(() => {
    setOffsetDraft(String(project.audio.offsetSec));
  }, [project.audio.offsetSec]);

  useEffect(() => {
    setLoopStartDraft(project.audio.loopStartSec.toFixed(1));
  }, [project.audio.loopStartSec]);

  useEffect(() => {
    setLoopEndDraft(project.audio.loopEndSec.toFixed(1));
  }, [project.audio.loopEndSec]);

  // Keep waveform peaks and detected beat grid synced with audioEngine library
  useEffect(() => {
    const sync = () => {
      const active = audioEngine.getActiveTrack();
      setActiveTrack(active);
      setPeaks(active?.peaks ?? []);
    };
    sync();
    return audioEngine.subscribe(sync);
  }, []);

  // Clear decoded audio buffer and waveform if project reset/import removes audio metadata
  useEffect(() => {
    if (!project.audio.fileName && (peaks.length > 0 || audioEngine.getActiveTrack())) {
      audioEngine.clearAudio();
      setPeaks([]);
      setActiveTrack(null);
      setAudioError(null);
    }
  }, [project.audio.fileName, peaks.length]);

  const rawDuration = Math.max(
    getProjectDurationSec(project),
    project.audio.durationSec ?? 0,
  );
  const rulerDuration = rawDuration > 0 ? rawDuration : 1;
  const sliderMax = Math.max(rawDuration, 0.05);
  const clampedCurrentTime = Math.min(Math.max(0, currentTimeSec), sliderMax);

  // Keep live playback rate synced to active audio playback
  useEffect(() => {
    if (isPlaying) {
      audioEngine.updatePlaybackRate(playbackRate);
    }
  }, [playbackRate, isPlaying]);

  // Master requestAnimationFrame playback loop synced with audioEngine and metronome
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastFrameMsRef.current = null;
      audioEngine.stop();
      return;
    }

    const startState = useChoreoStore.getState();
    const duration = Math.max(
      getProjectDurationSec(startState.project),
      startState.project.audio.durationSec ?? 0,
    );
    const { audio } = startState.project;
    const loopActive = audio.loopEnabled && audio.loopEndSec > audio.loopStartSec;
    const effectiveStart = loopActive
      ? Math.max(0, Math.min(audio.loopStartSec, duration))
      : 0;
    const effectiveEnd = loopActive
      ? Math.max(effectiveStart + 0.05, Math.min(audio.loopEndSec, duration))
      : duration;

    let initialTime = startState.currentTimeSec;
    if (effectiveEnd > effectiveStart && initialTime >= effectiveEnd - 0.01) {
      initialTime = effectiveStart;
      startState.setCurrentTimeSec(effectiveStart);
    } else if (loopActive && initialTime < effectiveStart) {
      initialTime = effectiveStart;
      startState.setCurrentTimeSec(effectiveStart);
    }

    lastWrittenTimeRef.current = initialTime;
    lastBeatIndexRef.current = Math.floor(
      secondsToEightCount(initialTime, audio.bpm, audio.offsetSec, audio.countsPerPhrase).beat,
    );
    lastFrameMsRef.current = null;
    audioEngine.start(initialTime, startState.playbackRate);

    const step = (nowMs: number) => {
      const state = useChoreoStore.getState();
      if (!state.isPlaying) {
        audioEngine.stop();
        rafRef.current = null;
        return;
      }

      const prevMs = lastFrameMsRef.current ?? nowMs;
      const deltaSec = Math.min(0.1, Math.max(0, (nowMs - prevMs) / 1000));
      lastFrameMsRef.current = nowMs;

      const curDuration = Math.max(
        getProjectDurationSec(state.project),
        state.project.audio.durationSec ?? 0,
      );
      const curAudio = state.project.audio;
      const curLoopActive =
        curAudio.loopEnabled && curAudio.loopEndSec > curAudio.loopStartSec && curDuration > 0;
      const curLoopStart = curLoopActive
        ? Math.max(0, Math.min(curAudio.loopStartSec, curDuration))
        : 0;
      const curLoopEnd = curLoopActive
        ? Math.max(curLoopStart + 0.05, Math.min(curAudio.loopEndSec, curDuration))
        : curDuration;

      // Resync audio cleanly if an external action jumped the playhead mid-playback
      if (Math.abs(state.currentTimeSec - lastWrittenTimeRef.current) > 0.15) {
        lastWrittenTimeRef.current = state.currentTimeSec;
        lastBeatIndexRef.current = Math.floor(
          secondsToEightCount(
            state.currentTimeSec,
            curAudio.bpm,
            curAudio.offsetSec,
            curAudio.countsPerPhrase,
          ).beat,
        );
        audioEngine.start(state.currentTimeSec, state.playbackRate);
      }

      const nextTime = state.currentTimeSec + deltaSec * state.playbackRate;

      if (curDuration <= 0 || nextTime >= curLoopEnd) {
        if (curLoopActive && curLoopEnd > curLoopStart) {
          const span = curLoopEnd - curLoopStart;
          const wrapped = curLoopStart + ((nextTime - curLoopStart) % span);
          state.setCurrentTimeSec(wrapped);
          lastWrittenTimeRef.current = wrapped;
          lastBeatIndexRef.current = Math.floor(
            secondsToEightCount(
              wrapped,
              curAudio.bpm,
              curAudio.offsetSec,
              curAudio.countsPerPhrase,
            ).beat,
          );
          audioEngine.start(wrapped, state.playbackRate);
        } else {
          state.setCurrentTimeSec(curDuration);
          lastWrittenTimeRef.current = curDuration;
          state.setIsPlaying(false);
          audioEngine.stop();
          rafRef.current = null;
          return;
        }
      } else {
        state.setCurrentTimeSec(nextTime);
        lastWrittenTimeRef.current = nextTime;

        const nextBeatFloat = secondsToEightCount(
          nextTime,
          curAudio.bpm,
          curAudio.offsetSec,
          curAudio.countsPerPhrase,
        ).beat;
        const nextBeatIndex = Math.floor(nextBeatFloat + 1e-6);

        if (nextBeatIndex > lastBeatIndexRef.current && nextBeatIndex >= 0) {
          if (state.metronomeEnabled) {
            const phrase = curAudio.countsPerPhrase > 0 ? curAudio.countsPerPhrase : 8;
            const isDownbeat = ((nextBeatIndex % phrase) + phrase) % phrase === 0;
            audioEngine.playMetronomeClick(isDownbeat);
          }
          lastBeatIndexRef.current = nextBeatIndex;
        }
      }

      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastFrameMsRef.current = null;
      audioEngine.stop();
    };
  }, [isPlaying]);

  // Stop audio on unmount only
  useEffect(() => {
    return () => {
      audioEngine.stop();
    };
  }, []);

  const performerMap = useMemo(
    () => new Map(project.performers.map((p) => [p.id, p])),
    [project.performers],
  );
  const keyframeMap = useMemo(
    () => new Map(project.keyframes.map((k) => [k.id, k])),
    [project.keyframes],
  );

  // Adaptive dual ruler ticks
  const secondTicks = useMemo(() => {
    const step =
      rulerDuration <= 20 ? 2 : rulerDuration <= 60 ? 5 : rulerDuration <= 150 ? 10 : 30;
    const ticks: Array<{ sec: number; pct: number; label: string }> = [];
    for (let s = 0; s <= rulerDuration + 1e-6; s += step) {
      ticks.push({
        sec: s,
        pct: Math.min(100, (s / rulerDuration) * 100),
        label: `${Math.round(s)}s`,
      });
    }
    return ticks;
  }, [rulerDuration]);

  const musicalTicks = useMemo(() => {
    const { bpm, offsetSec, countsPerPhrase } = project.audio;
    const safePhrase = countsPerPhrase > 0 ? countsPerPhrase : 8;
    const beatDur = bpmToBeatDurationSec(bpm);
    const totalBeats = rulerDuration / beatDur;
    const beatStep =
      totalBeats <= 48
        ? Math.max(1, Math.floor(safePhrase / 2))
        : totalBeats <= 128
          ? safePhrase
          : safePhrase * 2;

    const ticks: Array<{ beat: number; sec: number; pct: number; label: string }> = [];
    for (let b = 0; b <= Math.ceil(totalBeats) + 1; b += beatStep) {
      const sec = beatToSeconds(b, bpm, offsetSec);
      if (sec < -0.001) continue;
      if (sec > rulerDuration + 0.001) break;
      const phraseIndex = Math.floor(b / safePhrase) + 1;
      const beatInPhrase = (b % safePhrase) + 1;
      ticks.push({
        beat: b,
        sec,
        pct: Math.min(100, Math.max(0, (sec / rulerDuration) * 100)),
        label: `C${phraseIndex}·${beatInPhrase}`,
      });
    }
    return ticks;
  }, [project.audio, rulerDuration]);

  const speedHighlightSpans = useMemo(() => {
    return diagnostics.speedWarnings.map((warning) => {
      const fromTime = keyframeMap.get(warning.fromKeyframeId)?.timeSec ?? warning.peakTimeSec;
      const toTime = keyframeMap.get(warning.toKeyframeId)?.timeSec ?? warning.peakTimeSec;
      const leftPct = Math.max(0, Math.min(100, (fromTime / rulerDuration) * 100));
      const rightPct = Math.max(leftPct, Math.min(100, (toTime / rulerDuration) * 100));
      const widthPct = Math.max(0.8, rightPct - leftPct);
      const peakPct = Math.max(0, Math.min(100, (warning.peakTimeSec / rulerDuration) * 100));
      const name = performerMap.get(warning.performerId)?.name ?? warning.performerId;
      return {
        id: warning.id,
        leftPct,
        widthPct,
        peakPct,
        peakTimeSec: warning.peakTimeSec,
        title: `${name}: ${warning.peakSpeedMs.toFixed(2)} m/s (limit ${warning.thresholdMs.toFixed(1)} m/s)`,
      };
    });
  }, [diagnostics.speedWarnings, keyframeMap, performerMap, rulerDuration]);

  const handleJumpToStart = () => {
    setCurrentTimeSec(0);
    lastWrittenTimeRef.current = 0;
    lastBeatIndexRef.current = Math.floor(
      secondsToEightCount(
        0,
        project.audio.bpm,
        project.audio.offsetSec,
        project.audio.countsPerPhrase,
      ).beat,
    );
    if (isPlaying) {
      audioEngine.start(0, playbackRate);
    }
  };

  const handleScrub = (e: ChangeEvent<HTMLInputElement>) => {
    const next = Number.parseFloat(e.target.value);
    if (!Number.isFinite(next)) return;
    setCurrentTimeSec(next);
    lastWrittenTimeRef.current = next;
    lastBeatIndexRef.current = Math.floor(
      secondsToEightCount(
        next,
        project.audio.bpm,
        project.audio.offsetSec,
        project.audio.countsPerPhrase,
      ).beat,
    );
    if (isPlaying) {
      audioEngine.start(next, playbackRate);
    }
  };

  const handleJumpToMarker = (timeSec: number) => {
    setIsPlaying(false);
    setCurrentTimeSec(timeSec);
    lastWrittenTimeRef.current = timeSec;
  };

  const handleAudioFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setAudioError(null);
    setIsLoadingAudio(true);
    try {
      const meta = await audioEngine.loadAudioFile(file);
      setActiveTrack(meta);
      setPeaks(meta.peaks);
      setDismissedBannerTrackId(null);
      updateAudioConfig({
        fileName: meta.fileName,
        durationSec: meta.durationSec,
        detectedBpm: meta.analysis.bpm,
        detectedOffsetSec: meta.analysis.offsetSec,
      });
    } catch {
      setAudioError('Could not decode audio file. Use MP3 or WAV.');
    } finally {
      setIsLoadingAudio(false);
    }
  };

  const handleClearAudio = () => {
    audioEngine.clearAudio();
    setActiveTrack(null);
    setPeaks([]);
    setDismissedBannerTrackId(null);
    setAudioError(null);
    updateAudioConfig({
      fileName: undefined,
      durationSec: undefined,
      detectedBpm: undefined,
      detectedOffsetSec: undefined,
    });
  };

  const handleTapTempo = () => {
    const now = performance.now();
    const prev = tapTimesRef.current;
    const last = prev[prev.length - 1];
    const nextList = last !== undefined && now - last > 2500 ? [now] : [...prev, now];
    tapTimesRef.current = nextList;
    const res = computeTapTempo(nextList);
    if (res) {
      setTapCount(res.sampleCount);
      setBpmDraft(String(res.bpm));
      updateAudioConfig({ bpm: res.bpm });
    } else {
      setTapCount(1);
    }
  };

  const commitBpm = () => {
    const parsed = Number.parseFloat(bpmDraft);
    if (!Number.isFinite(parsed)) {
      setBpmDraft(String(project.audio.bpm));
      return;
    }
    const clamped = Math.max(20, Math.min(300, Math.round(parsed)));
    setBpmDraft(String(clamped));
    if (clamped !== project.audio.bpm) {
      updateAudioConfig({ bpm: clamped });
    }
  };

  const commitOffset = () => {
    const parsed = Number.parseFloat(offsetDraft);
    if (!Number.isFinite(parsed)) {
      setOffsetDraft(String(project.audio.offsetSec));
      return;
    }
    const rounded = Number(Math.max(-30, Math.min(30, parsed)).toFixed(2));
    setOffsetDraft(String(rounded));
    if (rounded !== project.audio.offsetSec) {
      updateAudioConfig({ offsetSec: rounded });
    }
  };

  const commitLoopStart = () => {
    const parsed = Number.parseFloat(loopStartDraft);
    if (!Number.isFinite(parsed)) {
      setLoopStartDraft(project.audio.loopStartSec.toFixed(1));
      return;
    }
    const clamped = Number(Math.max(0, Math.min(rawDuration, parsed)).toFixed(2));
    setLoopStartDraft(clamped.toFixed(1));
    updateAudioConfig({
      loopStartSec: clamped,
      loopEndSec: Math.max(project.audio.loopEndSec, clamped + 0.5),
    });
  };

  const commitLoopEnd = () => {
    const parsed = Number.parseFloat(loopEndDraft);
    if (!Number.isFinite(parsed)) {
      setLoopEndDraft(project.audio.loopEndSec.toFixed(1));
      return;
    }
    const clamped = Number(
      Math.max(project.audio.loopStartSec + 0.5, Math.min(rawDuration || parsed, parsed)).toFixed(2),
    );
    setLoopEndDraft(clamped.toFixed(1));
    updateAudioConfig({ loopEndSec: clamped });
  };

  const playheadPct = Math.max(0, Math.min(100, (clampedCurrentTime / rulerDuration) * 100));
  const loopRegionLeftPct = Math.max(
    0,
    Math.min(100, (project.audio.loopStartSec / rulerDuration) * 100),
  );
  const loopRegionWidthPct = Math.max(
    0,
    Math.min(
      100 - loopRegionLeftPct,
      ((project.audio.loopEndSec - project.audio.loopStartSec) / rulerDuration) * 100,
    ),
  );

  const sliderStyle = {
    '--attr-min': 0,
    '--attr-max': sliderMax,
    '--control-value': clampedCurrentTime,
  } as CSSProperties;

  return (
    <section
      aria-label="Timeline and audio sync"
      className="flex shrink-0 flex-col border-t border-[#243042] bg-[#11161F] text-[#F1F5F9]"
    >
      {/* Transport & Musical Sync Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#243042] px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Jump to start"
              title="Jump to start"
              onClick={handleJumpToStart}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-[#243042] bg-[#18202C] text-[#CBD5E1] transition-colors hover:border-[#334155] hover:text-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
            >
              <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="play-pause-btn"
              aria-label={isPlaying ? 'Pause playback' : 'Play choreography'}
              aria-pressed={isPlaying}
              onClick={() => setIsPlaying(!isPlaying)}
              className={`flex h-8 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE] ${
                isPlaying
                  ? 'border-[#22D3EE] bg-[#22D3EE] text-[#0A0D12]'
                  : 'border-[#22D3EE]/60 bg-[#22D3EE]/15 text-[#67E8F9] hover:bg-[#22D3EE]/25'
              }`}
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Play</span>
                </>
              )}
            </button>
          </div>

          {/* Tabular time readouts */}
          <div className="flex items-center gap-2 rounded-md border border-[#243042] bg-[#0D131C] px-2.5 py-1">
            <span
              data-testid="time-readout-sec"
              className="font-mono-tabular text-xs font-semibold text-[#F1F5F9]"
            >
              {formatSeconds(clampedCurrentTime)}
            </span>
            <span aria-hidden="true" className="h-3 w-px bg-[#243042]" />
            <span
              data-testid="time-readout-count"
              className="font-mono-tabular text-xs font-semibold text-[#22D3EE]"
            >
              {snapshot.eightCountLabel}
            </span>
          </div>

          {/* Playback rate buttons */}
          <div
            role="group"
            aria-label="Playback speed"
            className="flex items-center rounded-md border border-[#243042] bg-[#0D131C] p-0.5"
          >
            {PLAYBACK_RATES.map((rate) => {
              const active = playbackRate === rate;
              return (
                <button
                  key={rate}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPlaybackRate(rate)}
                  className={`font-mono-tabular cursor-pointer rounded px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE] ${
                    active
                      ? 'bg-[#22D3EE]/20 text-[#67E8F9]'
                      : 'text-[#94A3B8] hover:text-[#CBD5E1]'
                  }`}
                >
                  {formatRateLabel(rate)}
                </button>
              );
            })}
          </div>

          {/* Loop toggle & bounds */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-pressed={project.audio.loopEnabled}
              onClick={() => updateAudioConfig({ loopEnabled: !project.audio.loopEnabled })}
              className={`flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE] ${
                project.audio.loopEnabled
                  ? 'border-[#10B981]/60 bg-[#10B981]/15 text-[#6EE7B7]'
                  : 'border-[#243042] bg-[#18202C] text-[#94A3B8] hover:text-[#CBD5E1]'
              }`}
            >
              <Repeat className="h-3 w-3" aria-hidden="true" />
              <span>Loop</span>
            </button>

            {project.audio.loopEnabled && (
              <div className="flex items-center gap-1 text-[10px] text-[#94A3B8]">
                <input
                  type="number"
                  aria-label="Loop start seconds"
                  min={0}
                  max={sliderMax}
                  step={0.5}
                  value={loopStartDraft}
                  onChange={(e) => setLoopStartDraft(e.target.value)}
                  onBlur={commitLoopStart}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }}
                  className="font-mono-tabular w-12 rounded border border-[#243042] bg-[#0D131C] px-1.5 py-0.5 text-center text-[11px] text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
                />
                <span>–</span>
                <input
                  type="number"
                  aria-label="Loop end seconds"
                  min={0}
                  max={sliderMax}
                  step={0.5}
                  value={loopEndDraft}
                  onChange={(e) => setLoopEndDraft(e.target.value)}
                  onBlur={commitLoopEnd}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }}
                  className="font-mono-tabular w-12 rounded border border-[#243042] bg-[#0D131C] px-1.5 py-0.5 text-center text-[11px] text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
                />
                <span>s</span>
              </div>
            )}
          </div>
        </div>

        {/* Right side: Metronome, Audio Loader, BPM, Offset */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={metronomeEnabled}
            onClick={() => toggleOverlay('metronomeEnabled')}
            title="Toggle beat metronome click"
            className={`flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE] ${
              metronomeEnabled
                ? 'border-[#22D3EE]/60 bg-[#22D3EE]/15 text-[#67E8F9]'
                : 'border-[#243042] bg-[#18202C] text-[#94A3B8] hover:text-[#CBD5E1]'
            }`}
          >
            {metronomeEnabled ? (
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Click</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            onChange={handleAudioFileSelected}
            className="sr-only"
            aria-label="Load audio track"
          />

          {project.audio.fileName ? (
            <div className="flex items-center gap-1 rounded-md border border-[#22D3EE]/40 bg-[#0D131C] px-2 py-1 text-[11px] text-[#67E8F9]">
              <Music2 className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="max-w-[9rem] truncate">{project.audio.fileName}</span>
              <button
                type="button"
                aria-label="Clear loaded audio"
                onClick={handleClearAudio}
                className="ml-0.5 cursor-pointer rounded text-[#94A3B8] hover:text-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={isLoadingAudio}
              onClick={() => fileInputRef.current?.click()}
              className="flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-[#243042] bg-[#18202C] px-2.5 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:border-[#334155] hover:text-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE] disabled:opacity-50"
            >
              <Music2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isLoadingAudio ? 'Decoding…' : 'Load Audio'}</span>
            </button>
          )}

          <button
            type="button"
            data-testid="audio-studio-btn"
            onClick={onOpenAudioDialog}
            title="Open Audio Tracks & Timing Calculator"
            className="flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-[#22D3EE]/50 bg-[#22D3EE]/12 px-2.5 text-[11px] font-medium text-[#67E8F9] transition-colors hover:bg-[#22D3EE]/20 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
          >
            <AudioLines className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Audio &amp; Tempo</span>
          </button>

          <button
            type="button"
            data-testid="tap-tempo-btn"
            onClick={handleTapTempo}
            title="Tap repeatedly to calculate BPM"
            className="flex h-7 cursor-pointer items-center gap-1 rounded-md border border-[#F59E0B]/45 bg-[#F59E0B]/10 px-2 text-[11px] font-medium text-[#FDE68A] transition-colors hover:bg-[#F59E0B]/20 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
          >
            <Wand2 className="h-3 w-3" aria-hidden="true" />
            <span>Tap{tapCount > 1 ? ` ${tapCount}` : ''}</span>
          </button>

          <label className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-[#94A3B8]">
            <span>BPM</span>
            <input
              type="number"
              min={20}
              max={300}
              step={1}
              value={bpmDraft}
              onChange={(e) => setBpmDraft(e.target.value)}
              onBlur={commitBpm}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              className="font-mono-tabular w-14 rounded border border-[#243042] bg-[#0D131C] px-1.5 py-1 text-right text-[11px] text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
            />
          </label>

          <label className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-[#94A3B8]">
            <span>Offset</span>
            <input
              type="number"
              min={-30}
              max={30}
              step={0.1}
              value={offsetDraft}
              onChange={(e) => setOffsetDraft(e.target.value)}
              onBlur={commitOffset}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              className="font-mono-tabular w-14 rounded border border-[#243042] bg-[#0D131C] px-1.5 py-1 text-right text-[11px] text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
            />
            <span className="lowercase text-[#64748B]">s</span>
          </label>
        </div>
      </div>

      {activeTrack &&
        dismissedBannerTrackId !== activeTrack.id &&
        (Math.abs(activeTrack.analysis.bpm - project.audio.bpm) >= 1 ||
          Math.abs(activeTrack.analysis.offsetSec - project.audio.offsetSec) >= 0.05) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#22D3EE]/35 bg-[#22D3EE]/10 px-3.5 py-1.5 text-[11px]">
            <span className="font-mono-tabular text-[#CFFAFE]">
              Detected <strong>{activeTrack.analysis.bpm} BPM</strong> · Offset{' '}
              <strong>{activeTrack.analysis.offsetSec.toFixed(2)}s</strong> ({Math.round(activeTrack.analysis.confidence * 100)}% conf) in {activeTrack.fileName}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="quick-sync-timings-btn"
                onClick={() => {
                  syncKeyframesToAudio(
                    'preserve-beats',
                    activeTrack.analysis.bpm,
                    activeTrack.analysis.offsetSec,
                    {
                      fileName: activeTrack.fileName,
                      durationSec: activeTrack.durationSec,
                      detectedBpm: activeTrack.analysis.bpm,
                      detectedOffsetSec: activeTrack.analysis.offsetSec,
                    },
                  );
                  setDismissedBannerTrackId(activeTrack.id);
                }}
                className="cursor-pointer rounded border border-[#22D3EE] bg-[#22D3EE] px-2.5 py-0.5 text-[11px] font-semibold text-[#0A0D12] hover:opacity-90"
              >
                Sync Timings
              </button>
              <button
                type="button"
                aria-label="Dismiss tempo suggestion"
                onClick={() => setDismissedBannerTrackId(activeTrack.id)}
                className="cursor-pointer rounded p-0.5 text-[#94A3B8] hover:text-[#F1F5F9]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

      {audioError && (
        <div
          role="alert"
          className="border-b border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-1 text-[11px] text-[#FCA5A5]"
        >
          {audioError}
        </div>
      )}

      {/* Dual Seconds + 8-Count Ruler & Scrubber */}
      <div className="border-b border-[#243042] bg-[#0D131C] px-3.5 py-2">
        <div className="relative mx-1.5 select-none">
          {/* Seconds tick row */}
          <div className="relative h-3.5">
            {secondTicks.map((tick) => (
              <span
                key={`sec-${tick.sec}`}
                className="font-mono-tabular absolute top-0 -translate-x-1/2 text-[9px] text-[#94A3B8] first:translate-x-0"
                style={{ left: `${tick.pct}%` }}
              >
                {tick.label}
              </span>
            ))}
          </div>

          {/* 8-Count musical phrase tick row */}
          <div className="relative h-3.5 border-b border-[#243042]/70">
            {musicalTicks.map((tick) => (
              <span
                key={`beat-${tick.beat}`}
                className="font-mono-tabular absolute top-0 -translate-x-1/2 text-[9px] text-[#22D3EE]/80 first:translate-x-0"
                style={{ left: `${tick.pct}%` }}
              >
                {tick.label}
              </span>
            ))}
          </div>

          {/* Marker lane: waveform, loop range, speed warnings, collision dots, keyframe diamonds */}
          <div className="relative mt-1 h-7 overflow-visible rounded bg-[#11161F]">
            {/* Loop region tint */}
            {project.audio.loopEnabled && loopRegionWidthPct > 0 && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 border-x border-[#10B981]/50 bg-[#10B981]/10"
                style={{ left: `${loopRegionLeftPct}%`, width: `${loopRegionWidthPct}%` }}
              />
            )}

            {/* Detected beat vertical grid markers */}
            {activeTrack && activeTrack.analysis.beatTimesSec.length > 0 && (
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
                {activeTrack.analysis.beatTimesSec.map((bt, idx) => {
                  const pct = (bt / rulerDuration) * 100;
                  if (pct < 0 || pct > 100) return null;
                  const isDownbeat = idx % 8 === 0;
                  return (
                    <span
                      key={`det-beat-${idx}`}
                      className={`absolute inset-y-0 w-px ${
                        isDownbeat ? 'bg-[#10B981]/45' : 'bg-[#F1F5F9]/12'
                      }`}
                      style={{ left: `${pct}%` }}
                    />
                  );
                })}
              </div>
            )}

            {/* Waveform peak bars */}
            {peaks.length > 0 && (
              <div
                data-testid="waveform-bars"
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center gap-[1px] overflow-hidden px-[1px] opacity-35"
              >
                {peaks.map((amp, idx) => (
                  <span
                    key={idx}
                    className="flex-1 rounded-full bg-[#22D3EE]"
                    style={{ height: `${Math.max(8, Math.round(amp * 92))}%` }}
                  />
                ))}
              </div>
            )}

            {/* Speed warning amber highlight bars */}
            {speedHighlightSpans.map((span) => (
              <button
                key={span.id}
                type="button"
                title={span.title}
                aria-label={`Jump to speed warning: ${span.title}`}
                onClick={() => handleJumpToMarker(span.peakTimeSec)}
                className="absolute bottom-0 h-1.5 cursor-pointer rounded-sm bg-[#F59E0B]/65 transition-colors hover:bg-[#F59E0B] focus-visible:outline-2 focus-visible:outline-[#22D3EE]"
                style={{ left: `${span.leftPct}%`, width: `${span.widthPct}%` }}
              />
            ))}

            {/* Collision crimson dot markers */}
            {diagnostics.collisions.map((collision) => {
              const pA = performerMap.get(collision.performerA)?.name ?? collision.performerA;
              const pB = performerMap.get(collision.performerB)?.name ?? collision.performerB;
              const pct = Math.max(0, Math.min(100, (collision.timeSec / rulerDuration) * 100));
              const label = `Collision: ${pA} & ${pB} at ${formatSeconds(collision.timeSec)}`;
              return (
                <button
                  key={collision.id}
                  type="button"
                  title={label}
                  aria-label={label}
                  onClick={() => handleJumpToMarker(collision.timeSec)}
                  className="absolute top-1 z-20 h-2.5 w-2.5 -translate-x-1/2 cursor-pointer rounded-full border border-[#0A0D12] bg-[#EF4444] shadow-sm transition-transform hover:scale-125 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
                  style={{ left: `${pct}%` }}
                />
              );
            })}

            {/* Cyclic dance step clip bars for selected dancer */}
            {selectedStepClips.map((clip) => {
              const leftPct = Math.max(0, Math.min(100, (clip.startTimeSec / rulerDuration) * 100));
              const endPct = Math.max(leftPct, Math.min(100, (clip.endTimeSec / rulerDuration) * 100));
              const widthPct = Math.max(0.8, endPct - leftPct);
              const meta = getDanceStepPresetMeta(clip.presetId);
              const label = `${meta.name} (${formatSeconds(clip.startTimeSec)} – ${formatSeconds(clip.endTimeSec)}, ${clip.beatsPerCycle} beats)`;
              return (
                <button
                  key={clip.id}
                  type="button"
                  data-testid={`timeline-step-bar-${clip.id}`}
                  title={label}
                  aria-label={label}
                  onClick={() => handleJumpToMarker(clip.startTimeSec)}
                  className="absolute top-0.5 z-10 h-1.5 cursor-pointer rounded-sm bg-[#10B981]/65 transition-colors hover:bg-[#10B981] focus-visible:outline-2 focus-visible:outline-[#10B981]"
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                />
              );
            })}

            {/* Intermediate body-pose markers for selected dancer */}
            {selectedPoseTrack.map((poseKf) => {
              const pct = Math.max(0, Math.min(100, (poseKf.timeSec / rulerDuration) * 100));
              const isMocap = poseKf.source === 'mocap';
              const label = `${isMocap ? 'Pose mocap' : 'Pose intermedia'}: ${poseKf.name ?? poseKf.pose.presetName ?? 'Pose'} (${formatSeconds(poseKf.timeSec)})`;
              return (
                <button
                  key={poseKf.id}
                  type="button"
                  data-testid={`timeline-pose-marker-${poseKf.id}`}
                  title={label}
                  aria-label={label}
                  onClick={() => handleJumpToMarker(poseKf.timeSec)}
                  className={`absolute bottom-1 z-20 -translate-x-1/2 cursor-pointer rounded-full border border-[#0A0D12] shadow-sm transition-transform hover:scale-125 focus-visible:outline-2 focus-visible:outline-offset-1 ${
                    isMocap
                      ? 'h-2 w-2 bg-[#38BDF8] focus-visible:outline-[#38BDF8]'
                      : 'h-2.5 w-2.5 bg-[#A855F7] focus-visible:outline-[#A855F7]'
                  }`}
                  style={{ left: `${pct}%` }}
                />
              );
            })}

            {/* Clickable keyframe diamonds */}
            {project.keyframes.map((kf) => {
              const pct = Math.max(0, Math.min(100, (kf.timeSec / rulerDuration) * 100));
              const isSelected = kf.id === selectedKeyframeId;
              return (
                <button
                  key={kf.id}
                  type="button"
                  title={`${kf.name} (${formatSeconds(kf.timeSec)})`}
                  aria-label={`Select keyframe ${kf.name} at ${formatSeconds(kf.timeSec)}`}
                  onClick={() => {
                    selectKeyframe(kf.id, true);
                    lastWrittenTimeRef.current = kf.timeSec;
                  }}
                  className={`absolute top-1/2 z-10 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 cursor-pointer border transition-transform hover:scale-125 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] ${
                    isSelected
                      ? 'border-[#F1F5F9] bg-[#22D3EE] shadow-[0_0_8px_rgba(34,211,238,0.65)]'
                      : 'border-[#0A0D12] bg-[#CBD5E1] hover:bg-[#67E8F9]'
                  }`}
                  style={{ left: `${pct}%` }}
                />
              );
            })}

            {/* Playhead hairline */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 z-30 w-0.5 -translate-x-1/2 bg-[#22D3EE]"
              style={{ left: `${playheadPct}%` }}
            />
          </div>

          {/* Native accessible range scrubber */}
          <div className="mt-0.5">
            <input
              type="range"
              data-testid="timeline-scrubber"
              aria-label="Timeline scrubber"
              aria-valuetext={`${formatSeconds(clampedCurrentTime)}, ${snapshot.eightCountLabel}`}
              className="studio-slider"
              min={0}
              max={sliderMax}
              step={0.05}
              value={clampedCurrentTime}
              onChange={handleScrub}
              style={sliderStyle}
            />
          </div>
        </div>
      </div>

      {/* Keyframe Manager Strip */}
      <div className="studio-scroll flex items-center gap-2 overflow-x-auto px-3 py-2">
        <button
          type="button"
          onClick={() => addKeyframe(clampedCurrentTime)}
          className="flex shrink-0 cursor-pointer items-center gap-1 self-stretch rounded-md border border-[#22D3EE]/50 bg-[#22D3EE]/12 px-2.5 py-2 text-xs font-medium text-[#67E8F9] transition-colors hover:border-[#22D3EE] hover:bg-[#22D3EE]/20 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Keyframe</span>
        </button>

        {project.keyframes.map((kf, idx) => {
          const isSelected = kf.id === selectedKeyframeId;
          const countPos = secondsToEightCount(
            kf.timeSec,
            project.audio.bpm,
            project.audio.offsetSec,
            project.audio.countsPerPhrase,
          );
          const isFirst = idx === 0;
          const isLast = idx === project.keyframes.length - 1;
          const canDelete = project.keyframes.length > 1;

          return (
            <div
              key={kf.id}
              onClick={() => {
                selectKeyframe(kf.id, true);
                lastWrittenTimeRef.current = kf.timeSec;
              }}
              className={`flex shrink-0 cursor-pointer flex-col gap-1 rounded-md border px-2.5 py-1.5 transition-colors ${
                isSelected
                  ? 'border-[#22D3EE]/70 bg-[#18202C]'
                  : 'border-[#243042] bg-[#0D131C] hover:border-[#334155]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                {isSelected ? (
                  <KeyframeNameInput
                    id={kf.id}
                    name={kf.name}
                    onCommit={renameKeyframe}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      selectKeyframe(kf.id, true);
                      lastWrittenTimeRef.current = kf.timeSec;
                    }}
                    className="max-w-[8rem] cursor-pointer truncate text-left text-xs font-semibold text-[#CBD5E1] hover:text-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-[#22D3EE]"
                  >
                    {kf.name}
                  </button>
                )}

                <span className="font-mono-tabular shrink-0 text-[10px] text-[#22D3EE]">
                  {formatSeconds(kf.timeSec)} · {countPos.label}
                </span>
              </div>

              <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                <select
                  aria-label={`Easing for ${kf.name}`}
                  value={kf.easing}
                  onChange={(e) => updateKeyframeEasing(kf.id, e.target.value as EasingType)}
                  className="rounded border border-[#243042] bg-[#0A0D12] px-1.5 py-0.5 text-[10px] text-[#CBD5E1] focus:border-[#22D3EE] focus:outline-none"
                >
                  {EASING_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  aria-label={`Duplicate ${kf.name}`}
                  title="Duplicate keyframe"
                  onClick={() => duplicateKeyframe(kf.id)}
                  className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[#94A3B8] hover:bg-[#243042] hover:text-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-[#22D3EE]"
                >
                  <Copy className="h-3 w-3" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  aria-label={`Move ${kf.name} earlier`}
                  title="Move earlier"
                  disabled={isFirst}
                  onClick={() => reorderKeyframe(kf.id, 'earlier')}
                  className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[#94A3B8] hover:bg-[#243042] hover:text-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-30"
                >
                  <ChevronLeft className="h-3 w-3" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  aria-label={`Move ${kf.name} later`}
                  title="Move later"
                  disabled={isLast}
                  onClick={() => reorderKeyframe(kf.id, 'later')}
                  className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[#94A3B8] hover:bg-[#243042] hover:text-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-30"
                >
                  <ChevronRight className="h-3 w-3" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  aria-label={`Delete ${kf.name}`}
                  title={canDelete ? 'Delete keyframe' : 'At least one keyframe is required'}
                  disabled={!canDelete}
                  onClick={() => deleteKeyframe(kf.id)}
                  className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[#94A3B8] hover:bg-[#EF4444]/15 hover:text-[#FCA5A5] focus-visible:outline-2 focus-visible:outline-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-30"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
