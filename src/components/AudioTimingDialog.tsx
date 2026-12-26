import {
  type ChangeEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AudioLines,
  Check,
  Music2,
  Play,
  Square,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  computeTapTempo,
  formatSeconds,
  previewKeyframeTimingSync,
  REHEARSAL_TRACK_PRESETS,
} from '../engine/index.ts';
import { useChoreoStore } from '../store/useChoreoStore.ts';
import { audioEngine, type AudioTrackRecord } from '../timeline/audioEngine.ts';
import type { TimingSyncMode } from '../types/choreography.ts';

interface AudioTimingDialogProps {
  open: boolean;
  onClose: () => void;
}

const SYNC_MODES: ReadonlyArray<{
  id: TimingSyncMode;
  label: string;
  description: string;
}> = [
  {
    id: 'preserve-beats',
    label: 'Preserve 8-Counts',
    description: 'Scales every keyframe to keep its exact musical beat count at the target BPM.',
  },
  {
    id: 'fit-to-audio-8counts',
    label: 'Fit Across Audio Track',
    description: 'Spreads keyframes evenly across whole 8-counts or beats inside the loaded track.',
  },
  {
    id: 'snap-to-beats',
    label: 'Snap to Nearest Beat',
    description: 'Keeps rough second positions and quantizes each keyframe onto the beat grid.',
  },
];

export function AudioTimingDialog({ open, onClose }: AudioTimingDialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const tapTimesRef = useRef<number[]>([]);

  const project = useChoreoStore((s) => s.project);
  const currentTimeSec = useChoreoStore((s) => s.currentTimeSec);
  const syncKeyframesToAudio = useChoreoStore((s) => s.syncKeyframesToAudio);
  const updateAudioConfig = useChoreoStore((s) => s.updateAudioConfig);
  const setIsPlaying = useChoreoStore((s) => s.setIsPlaying);

  const [tracks, setTracks] = useState<AudioTrackRecord[]>(() => audioEngine.getTracks());
  const [activeTrack, setActiveTrack] = useState<AudioTrackRecord | null>(() =>
    audioEngine.getActiveTrack(),
  );
  const [previewPlayingId, setPreviewPlayingId] = useState<string | null>(null);
  const [targetBpm, setTargetBpm] = useState<number>(project.audio.bpm);
  const [targetOffset, setTargetOffset] = useState<number>(project.audio.offsetSec);
  const [syncMode, setSyncMode] = useState<TimingSyncMode>('preserve-beats');
  const [tapCount, setTapCount] = useState<number>(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Subscribe to audio library updates
  useEffect(() => {
    const syncState = () => {
      setTracks(audioEngine.getTracks());
      setActiveTrack(audioEngine.getActiveTrack());
    };
    syncState();
    return audioEngine.subscribe(syncState);
  }, []);

  // Sync dialog open/close with native showModal() / close()
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      setErrorMsg(null);
      const currentActive = audioEngine.getActiveTrack();
      setTracks(audioEngine.getTracks());
      setActiveTrack(currentActive);
      setTargetBpm(currentActive ? currentActive.analysis.bpm : project.audio.bpm);
      setTargetOffset(
        currentActive ? currentActive.analysis.offsetSec : project.audio.offsetSec,
      );
      tapTimesRef.current = [];
      setTapCount(0);

      if (!dialog.open) {
        dialog.showModal();
        closeBtnRef.current?.focus();
      }
    } else if (dialog.open) {
      if (previewPlayingId) {
        audioEngine.stop();
        setPreviewPlayingId(null);
      }
      dialog.close();
    }
  }, [open]);

  // Reset returnValue on close and add pointer light-dismiss fallback when closedBy is unsupported
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      if (previewPlayingId) {
        audioEngine.stop();
        setPreviewPlayingId(null);
      }
      onClose();
    };

    dialog.addEventListener('close', handleClose);

    let cleanupFallback: (() => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onDown = (e: PointerEvent) => {
        pressedOutside = outside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && outside(e) && dialog.open) {
          dialog.close();
        }
      };
      dialog.addEventListener('pointerdown', onDown);
      dialog.addEventListener('pointerup', onUp);
      cleanupFallback = () => {
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      cleanupFallback?.();
    };
  }, [onClose, previewPlayingId]);

  const previewRows = useMemo(
    () =>
      previewKeyframeTimingSync(project.keyframes, project.audio, {
        bpm: targetBpm,
        offsetSec: targetOffset,
        durationSec: activeTrack?.durationSec ?? project.audio.durationSec,
        mode: syncMode,
      }),
    [
      project.keyframes,
      project.audio,
      targetBpm,
      targetOffset,
      activeTrack?.durationSec,
      syncMode,
    ],
  );

  const applyTrackAnalysisToInputs = (track: AudioTrackRecord) => {
    setTargetBpm(track.analysis.bpm);
    setTargetOffset(track.analysis.offsetSec);
    updateAudioConfig({
      fileName: track.fileName,
      durationSec: track.durationSec,
      detectedBpm: track.analysis.bpm,
      detectedOffsetSec: track.analysis.offsetSec,
    });
  };

  const handleUploadFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    e.target.value = '';
    if (!files || files.length === 0) return;

    setLoading(true);
    setErrorMsg(null);
    try {
      const loaded = await audioEngine.loadAudioFiles(files);
      const last = loaded[loaded.length - 1];
      if (last) {
        applyTrackAnalysisToInputs(last);
      }
    } catch {
      setErrorMsg('Could not decode one or more audio files. Use MP3, WAV, or OGG.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadPreset = (presetId: string) => {
    const preset = REHEARSAL_TRACK_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setErrorMsg(null);
    setPreviewPlayingId(null);
    setIsPlaying(false);
    const track = audioEngine.loadRehearsalTrack(preset);
    applyTrackAnalysisToInputs(track);
  };

  const handleSelectTrack = (id: string) => {
    setPreviewPlayingId(null);
    setIsPlaying(false);
    const track = audioEngine.selectTrack(id);
    if (track) {
      applyTrackAnalysisToInputs(track);
    }
  };

  const handleTogglePreview = (track: AudioTrackRecord) => {
    setIsPlaying(false);
    if (previewPlayingId === track.id) {
      audioEngine.stop();
      setPreviewPlayingId(null);
      return;
    }
    audioEngine.selectTrack(track.id);
    audioEngine.start(0, 1);
    setPreviewPlayingId(track.id);
  };

  const handleRemoveTrack = (id: string) => {
    if (previewPlayingId === id) {
      setPreviewPlayingId(null);
    }
    const nextActive = audioEngine.removeTrack(id);
    if (nextActive) {
      applyTrackAnalysisToInputs(nextActive);
    } else {
      updateAudioConfig({
        fileName: undefined,
        durationSec: undefined,
        detectedBpm: undefined,
        detectedOffsetSec: undefined,
      });
    }
  };

  const handleTapTempo = () => {
    const now = performance.now();
    const prev = tapTimesRef.current;
    const last = prev[prev.length - 1];
    const nextList = last !== undefined && now - last > 2500 ? [now] : [...prev, now];
    tapTimesRef.current = nextList;
    const result = computeTapTempo(nextList);
    if (result) {
      setTargetBpm(result.bpm);
      setTapCount(result.sampleCount);
    } else {
      setTapCount(1);
    }
  };

  const handleApplyTimingSync = () => {
    syncKeyframesToAudio(
      syncMode,
      targetBpm,
      targetOffset,
      activeTrack
        ? {
            fileName: activeTrack.fileName,
            durationSec: activeTrack.durationSec,
            detectedBpm: activeTrack.analysis.bpm,
            detectedOffsetSec: activeTrack.analysis.offsetSec,
          }
        : undefined,
    );
    dialogRef.current?.close();
  };

  const closedByProp = { closedby: 'any' } as Record<string, string>;

  return (
    <dialog
      ref={dialogRef}
      {...closedByProp}
      aria-labelledby={titleId}
      className="m-auto w-[min(94vw,52rem)] rounded-xl border border-[#243042] bg-[#11161F] p-0 text-[#F1F5F9] shadow-2xl"
    >
      <div className="flex max-h-[88vh] flex-col">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#243042] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#22D3EE]/40 bg-[#22D3EE]/10 text-[#22D3EE]"
            >
              <AudioLines className="h-4 w-4" />
            </span>
            <div>
              <h1 id={titleId} className="text-sm font-semibold text-[#F1F5F9]">
                Audio Tracks &amp; Timing Calculator
              </h1>
              <p className="text-[11px] text-[#94A3B8]">
                Load tracks, detect BPM &amp; downbeat offset, and recalculate keyframe timings.
              </p>
            </div>
          </div>

          <button
            ref={closeBtnRef}
            autoFocus
            type="button"
            aria-label="Close audio timing dialog"
            onClick={() => dialogRef.current?.close()}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-[#243042] bg-[#18202C] text-[#94A3B8] transition-colors hover:border-[#334155] hover:text-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="studio-scroll flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]"
            >
              {errorMsg}
            </div>
          )}

          {/* Section 1: Audio Track Library */}
          <section className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                1. Audio Track Library
              </h2>

              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*"
                  multiple
                  data-testid="audio-upload-multiple"
                  onChange={handleUploadFiles}
                  className="sr-only"
                  aria-label="Upload one or more audio tracks"
                />
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#22D3EE]/50 bg-[#22D3EE]/12 px-2.5 py-1.5 text-xs font-medium text-[#67E8F9] transition-colors hover:bg-[#22D3EE]/20 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE] disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{loading ? 'Analyzing…' : 'Upload MP3 / WAV'}</span>
                </button>
              </div>
            </div>

            {/* Built-in Rehearsal Tracks */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {REHEARSAL_TRACK_PRESETS.map((preset) => {
                const isSelected = activeTrack?.presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`load-preset-track-${preset.id}`}
                    onClick={() => handleLoadPreset(preset.id)}
                    className={`flex cursor-pointer flex-col items-start gap-1 rounded-lg border p-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE] ${
                      isSelected
                        ? 'border-[#22D3EE] bg-[#22D3EE]/12'
                        : 'border-[#243042] bg-[#0D131C] hover:border-[#334155]'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#22D3EE]">
                        {preset.genre}
                      </span>
                      <span className="font-mono-tabular text-[10px] text-[#94A3B8]">
                        {preset.bpm} BPM
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-[#F1F5F9]">{preset.name}</div>
                    <div className="text-[10px] leading-snug text-[#94A3B8]">
                      {preset.description}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Session Track List */}
            {tracks.length > 0 && (
              <div className="space-y-1.5 rounded-lg border border-[#243042] bg-[#0D131C] p-2">
                {tracks.map((track) => {
                  const isActive = activeTrack?.id === track.id;
                  const isPreviewing = previewPlayingId === track.id;
                  return (
                    <div
                      key={track.id}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-2 ${
                        isActive
                          ? 'border-[#22D3EE]/60 bg-[#18202C]'
                          : 'border-transparent bg-[#11161F]/70 hover:border-[#243042]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectTrack(track.id)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                      >
                        <Music2
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isActive ? 'text-[#22D3EE]' : 'text-[#64748B]'
                          }`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-[#F1F5F9]">
                            {track.fileName}
                          </div>
                          <div className="font-mono-tabular text-[10px] text-[#94A3B8]">
                            {formatSeconds(track.durationSec)} · Detected{' '}
                            <span className="text-[#67E8F9]">{track.analysis.bpm} BPM</span> ·
                            Offset {track.analysis.offsetSec.toFixed(2)}s ·{' '}
                            {Math.round(track.analysis.confidence * 100)}% conf
                          </div>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          aria-label={isPreviewing ? 'Stop preview' : `Preview ${track.fileName}`}
                          onClick={() => handleTogglePreview(track)}
                          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded border border-[#243042] bg-[#0D131C] text-[#CBD5E1] hover:border-[#22D3EE]/60 hover:text-[#67E8F9]"
                        >
                          {isPreviewing ? (
                            <Square className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <Play className="h-3 w-3" aria-hidden="true" />
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${track.fileName}`}
                          onClick={() => handleRemoveTrack(track.id)}
                          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded border border-[#243042] bg-[#0D131C] text-[#94A3B8] hover:border-[#EF4444]/50 hover:text-[#FCA5A5]"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Section 2: Tempo & Downbeat Calibration */}
          <section className="space-y-2.5 rounded-lg border border-[#243042] bg-[#18202C]/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                2. Tempo &amp; Downbeat Calibration
              </h2>
              {activeTrack && (
                <span
                  data-testid="detected-bpm-badge"
                  className="font-mono-tabular rounded-full border border-[#10B981]/40 bg-[#10B981]/10 px-2 py-0.5 text-[10px] font-semibold text-[#6EE7B7]"
                >
                  Detected: {activeTrack.analysis.bpm} BPM · Offset{' '}
                  {activeTrack.analysis.offsetSec.toFixed(2)}s ·{' '}
                  {activeTrack.analysis.totalEightCounts} × 8-counts
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-medium uppercase tracking-wider text-[#94A3B8]">
                  Target BPM
                </span>
                <input
                  type="number"
                  data-testid="dialog-target-bpm"
                  min={20}
                  max={300}
                  step={1}
                  value={targetBpm}
                  onChange={(e) => {
                    const v = Number.parseFloat(e.target.value);
                    if (Number.isFinite(v)) setTargetBpm(Math.max(20, Math.min(300, v)));
                  }}
                  className="font-mono-tabular w-24 rounded-md border border-[#243042] bg-[#0D131C] px-2.5 py-1.5 text-sm font-semibold text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-medium uppercase tracking-wider text-[#94A3B8]">
                  Offset (s)
                </span>
                <input
                  type="number"
                  data-testid="dialog-target-offset"
                  min={-30}
                  max={30}
                  step={0.05}
                  value={targetOffset}
                  onChange={(e) => {
                    const v = Number.parseFloat(e.target.value);
                    if (Number.isFinite(v)) setTargetOffset(Math.max(-30, Math.min(30, v)));
                  }}
                  className="font-mono-tabular w-24 rounded-md border border-[#243042] bg-[#0D131C] px-2.5 py-1.5 text-sm font-semibold text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
                />
              </label>

              <button
                type="button"
                data-testid="dialog-tap-tempo-btn"
                onClick={handleTapTempo}
                className="flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-[#F59E0B]/50 bg-[#F59E0B]/12 px-3 text-xs font-semibold text-[#FDE68A] transition-colors hover:bg-[#F59E0B]/20 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
              >
                <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tap Tempo{tapCount > 1 ? ` (${tapCount})` : ''}</span>
              </button>

              <button
                type="button"
                onClick={() => setTargetOffset(Number(currentTimeSec.toFixed(2)))}
                className="flex h-9 cursor-pointer items-center rounded-md border border-[#243042] bg-[#0D131C] px-2.5 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#334155] hover:text-[#F1F5F9]"
              >
                Use Playhead ({currentTimeSec.toFixed(2)}s)
              </button>
            </div>
          </section>

          {/* Section 3: Recalculate Keyframe Timings */}
          <section className="space-y-3">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              3. Recalculate Keyframe Timings
            </h2>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {SYNC_MODES.map((m) => {
                const active = syncMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    data-testid={`sync-mode-${m.id}`}
                    aria-pressed={active}
                    onClick={() => setSyncMode(m.id)}
                    className={`flex cursor-pointer flex-col gap-1 rounded-lg border p-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE] ${
                      active
                        ? 'border-[#22D3EE] bg-[#22D3EE]/12 text-[#F1F5F9]'
                        : 'border-[#243042] bg-[#0D131C] text-[#CBD5E1] hover:border-[#334155]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-xs font-semibold">
                      <span>{m.label}</span>
                      {active && <Check className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />}
                    </div>
                    <p className="text-[10px] leading-snug text-[#94A3B8]">{m.description}</p>
                  </button>
                );
              })}
            </div>

            {/* Preview Table */}
            <div className="overflow-hidden rounded-lg border border-[#243042] bg-[#0D131C]">
              <table data-testid="timing-preview-table" className="w-full text-left text-xs">
                <thead className="border-b border-[#243042] bg-[#18202C]/70 text-[10px] uppercase tracking-wider text-[#94A3B8]">
                  <tr>
                    <th className="px-3 py-2 font-medium">Keyframe</th>
                    <th className="px-3 py-2 font-medium">Current</th>
                    <th className="px-3 py-2 font-medium">Recalculated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#243042]/60">
                  {previewRows.map((row) => {
                    const changed = Math.abs(row.nextTimeSec - row.previousTimeSec) > 0.009;
                    return (
                      <tr key={row.keyframeId}>
                        <td className="px-3 py-1.5 font-medium text-[#F1F5F9]">{row.name}</td>
                        <td className="font-mono-tabular px-3 py-1.5 text-[#94A3B8]">
                          {formatSeconds(row.previousTimeSec)} · {row.previousCountLabel}
                        </td>
                        <td
                          className={`font-mono-tabular px-3 py-1.5 font-semibold ${
                            changed ? 'text-[#22D3EE]' : 'text-[#CBD5E1]'
                          }`}
                        >
                          {formatSeconds(row.nextTimeSec)} · {row.nextCountLabel}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-[#243042] px-5 py-3">
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="cursor-pointer rounded-md border border-[#243042] bg-[#18202C] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#334155] hover:text-[#F1F5F9]"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="apply-audio-timing-btn"
            onClick={handleApplyTimingSync}
            className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#22D3EE] bg-[#22D3EE] px-3.5 py-1.5 text-xs font-semibold text-[#0A0D12] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE]"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Apply Audio &amp; Recalculate Timings</span>
          </button>
        </div>
      </div>
    </dialog>
  );
}
