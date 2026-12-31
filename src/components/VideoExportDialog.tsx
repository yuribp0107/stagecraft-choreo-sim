import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Download, Film, Square, Video, X } from 'lucide-react';
import { buildVideoExportPlan, formatSeconds } from '../engine/index.ts';
import {
  exportChoreographyVideo,
  getSupportedVideoFormats,
  isVideoExportSupported,
} from '../canvas/videoExporter.ts';
import { useChoreoStore } from '../store/useChoreoStore.ts';
import { audioEngine } from '../timeline/audioEngine.ts';
import type {
  PoseStudioViewScope,
  VideoExportFormat,
  VideoExportFps,
  VideoExportOptions,
  VideoExportProgress,
  VideoExportRange,
  VideoExportResolution,
  VideoExportResult,
} from '../types/choreography.ts';
import type { WorkspaceArm } from './TopToolbar.tsx';

interface VideoExportDialogProps {
  open: boolean;
  activeArm?: WorkspaceArm;
  onClose: () => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function VideoExportDialog({
  open,
  activeArm = 'stage',
  onClose,
}: VideoExportDialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const project = useChoreoStore((s) => s.project);
  const viewMode = useChoreoStore((s) => s.viewMode);
  const showGrid = useChoreoStore((s) => s.showGrid);
  const showOnionSkin = useChoreoStore((s) => s.showOnionSkin);
  const showSafetyRings = useChoreoStore((s) => s.showSafetyRings);
  const showBezierHandles = useChoreoStore((s) => s.showBezierHandles);
  const playbackRate = useChoreoStore((s) => s.playbackRate);
  const metronomeEnabled = useChoreoStore((s) => s.metronomeEnabled);
  const poseStudioScope = useChoreoStore((s) => s.poseStudioScope);
  const poseStudioCameraYawDeg = useChoreoStore((s) => s.poseStudioCameraYawDeg);
  const poseStudioShowOnionSkin = useChoreoStore((s) => s.poseStudioShowOnionSkin);
  const selectedPerformerId = useChoreoStore((s) => s.selectedPerformerId);

  const supported = useMemo(() => isVideoExportSupported(), []);
  const formats = useMemo(() => getSupportedVideoFormats(), []);

  const [exportSource, setExportSource] = useState<'stage-2d' | 'pose-studio'>('stage-2d');
  const [exportPoseScope, setExportPoseScope] = useState<PoseStudioViewScope>(poseStudioScope);
  const [exportPoseYawDeg, setExportPoseYawDeg] = useState<number>(poseStudioCameraYawDeg);
  const [exportPosePerformerId, setExportPosePerformerId] = useState<string | null>(
    selectedPerformerId ?? project.performers[0]?.id ?? null,
  );
  const [resolution, setResolution] = useState<VideoExportResolution>('720p');
  const [fps, setFps] = useState<VideoExportFps>(30);
  const [format, setFormat] = useState<VideoExportFormat>('auto');
  const [range, setRange] = useState<VideoExportRange>('full');
  const [exportViewMode, setExportViewMode] = useState(viewMode);
  const [optGrid, setOptGrid] = useState(showGrid);
  const [optOnion, setOptOnion] = useState(showOnionSkin);
  const [optRings, setOptRings] = useState(showSafetyRings);
  const [optCurves, setOptCurves] = useState(showBezierHandles);
  const [optHud, setOptHud] = useState(true);
  const [optAudio, setOptAudio] = useState(true);
  const [optMetronome, setOptMetronome] = useState(metronomeEnabled);

  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<VideoExportProgress | null>(null);
  const [result, setResult] = useState<VideoExportResult | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeTrackName = audioEngine.getFileName();
  const hasLoopRange = project.audio.loopEndSec > project.audio.loopStartSec;

  const options: VideoExportOptions = useMemo(
    () => ({
      resolution,
      fps,
      format,
      range: range === 'loop' && hasLoopRange ? 'loop' : 'full',
      viewMode: exportViewMode,
      showGrid: optGrid,
      showOnionSkin: optOnion,
      showSafetyRings: optRings,
      showBezierHandles: optCurves,
      showHudOverlay: optHud,
      includeAudio: optAudio,
      includeMetronome: optMetronome,
      playbackRate,
      exportSource,
      poseStudioScope: exportPoseScope,
      poseStudioCameraYawDeg: exportPoseYawDeg,
      poseStudioPerformerId: exportPosePerformerId,
    }),
    [
      resolution,
      fps,
      format,
      range,
      hasLoopRange,
      exportViewMode,
      optGrid,
      optOnion,
      optRings,
      optCurves,
      optHud,
      optAudio,
      optMetronome,
      playbackRate,
      exportSource,
      exportPoseScope,
      exportPoseYawDeg,
      exportPosePerformerId,
    ],
  );

  const plan = useMemo(() => buildVideoExportPlan(project, options), [project, options]);

  // Revoke object URL whenever replaced or unmounted
  useEffect(() => {
    return () => {
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
      }
    };
  }, [blobUrl]);

  // Sync dialog open state with native showModal() / close()
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      const nextSource = activeArm === 'pose-studio' ? 'pose-studio' : 'stage-2d';
      setExportSource(nextSource);
      setExportPoseScope(poseStudioScope);
      setExportPoseYawDeg(poseStudioCameraYawDeg);
      setExportPosePerformerId(selectedPerformerId ?? project.performers[0]?.id ?? null);
      setExportViewMode(viewMode);
      setOptGrid(showGrid);
      setOptOnion(nextSource === 'pose-studio' ? poseStudioShowOnionSkin : showOnionSkin);
      setOptRings(showSafetyRings);
      setOptCurves(showBezierHandles);
      setOptMetronome(metronomeEnabled);
      setErrorMsg(null);
      if (project.audio.loopEnabled && hasLoopRange) {
        setRange('loop');
      }

      if (!dialog.open) {
        dialog.showModal();
        closeBtnRef.current?.focus();
      }
    } else if (dialog.open) {
      abortRef.current?.abort();
      dialog.close();
    }
  }, [open]);

  // Close listener + outside-click fallback
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      abortRef.current?.abort();
      dialog.returnValue = '';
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
  }, [onClose]);

  const handleStartExport = async () => {
    setErrorMsg(null);
    if (blobUrl) {
      URL.revokeObjectURL(blobUrl);
      setBlobUrl(null);
    }
    setResult(null);
    setIsExporting(true);
    setProgress({
      phase: 'preparing',
      progress: 0,
      currentTimeSec: plan.startSec,
      totalDurationSec: plan.durationSec,
      frameCount: 0,
    });

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const exported = await exportChoreographyVideo({
        project,
        options,
        signal: controller.signal,
        onProgress: (p) => setProgress(p),
      });
      const url = URL.createObjectURL(exported.blob);
      setResult(exported);
      setBlobUrl(url);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Video export failed.';
      if (msg !== 'Export cancelled.') {
        setErrorMsg(msg);
      }
    } finally {
      abortRef.current = null;
      setIsExporting(false);
    }
  };

  const handleCancelExport = () => {
    abortRef.current?.abort();
  };

  const closedByProp = { closedby: 'any' } as Record<string, string>;
  const pct = progress ? Math.round(progress.progress * 100) : 0;

  return (
    <dialog
      ref={dialogRef}
      {...closedByProp}
      aria-labelledby={titleId}
      className="m-auto w-[min(94vw,46rem)] rounded-xl border border-[#243042] bg-[#11161F] p-0 text-[#F1F5F9] shadow-2xl"
    >
      <div className="flex max-h-[88vh] flex-col">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#243042] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#22D3EE]/40 bg-[#22D3EE]/10 text-[#22D3EE]"
            >
              <Video className="h-4 w-4" />
            </span>
            <div>
              <h1 id={titleId} className="text-sm font-semibold text-[#F1F5F9]">
                Export Choreography Video
              </h1>
              <p className="text-[11px] text-[#94A3B8]">
                Record the stage animation directly to WebM or MP4 with optional audio sync.
              </p>
            </div>
          </div>

          <button
            ref={closeBtnRef}
            autoFocus
            type="button"
            aria-label="Close video export dialog"
            onClick={() => dialogRef.current?.close()}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-[#243042] bg-[#18202C] text-[#94A3B8] transition-colors hover:border-[#334155] hover:text-[#F1F5F9] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="studio-scroll flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {!supported && (
            <div
              role="alert"
              className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]"
            >
              Your browser does not support video capture for stage export.
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]"
            >
              {errorMsg}
            </div>
          )}

          {/* Export view source selector */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#243042] bg-[#0D131C] p-2.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Vista a exportar
            </span>
            <button
              type="button"
              data-testid="export-source-stage"
              disabled={isExporting}
              aria-pressed={exportSource === 'stage-2d'}
              onClick={() => setExportSource('stage-2d')}
              className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                exportSource === 'stage-2d'
                  ? 'border-[#22D3EE] bg-[#22D3EE]/15 text-[#67E8F9]'
                  : 'border-[#243042] bg-[#18202C] text-[#94A3B8] hover:text-[#CBD5E1]'
              }`}
            >
              Stage 2D
            </button>
            <button
              type="button"
              data-testid="export-source-pose"
              disabled={isExporting}
              aria-pressed={exportSource === 'pose-studio'}
              onClick={() => setExportSource('pose-studio')}
              className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                exportSource === 'pose-studio'
                  ? 'border-[#22D3EE] bg-[#22D3EE]/15 text-[#67E8F9]'
                  : 'border-[#243042] bg-[#18202C] text-[#94A3B8] hover:text-[#CBD5E1]'
              }`}
            >
              Estudio de Poses
            </button>
          </div>

          {/* Primary settings grid */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="flex flex-col gap-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                Resolution
              </span>
              <select
                value={resolution}
                disabled={isExporting}
                onChange={(e) => setResolution(e.target.value as VideoExportResolution)}
                className="rounded-md border border-[#243042] bg-[#0D131C] px-2 py-1.5 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none disabled:opacity-50"
              >
                <option value="720p">720p (1280×720)</option>
                <option value="1080p">1080p (1920×1080)</option>
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                Frame Rate
              </span>
              <select
                value={fps}
                disabled={isExporting}
                onChange={(e) => setFps(Number(e.target.value) as VideoExportFps)}
                className="rounded-md border border-[#243042] bg-[#0D131C] px-2 py-1.5 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none disabled:opacity-50"
              >
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                Format
              </span>
              <select
                value={format}
                disabled={isExporting}
                onChange={(e) => setFormat(e.target.value as VideoExportFormat)}
                className="rounded-md border border-[#243042] bg-[#0D131C] px-2 py-1.5 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none disabled:opacity-50"
              >
                <option value="auto">Auto (Best)</option>
                <option value="webm" disabled={!formats.webm}>
                  WebM {!formats.webm ? '(Unavailable)' : ''}
                </option>
                <option value="mp4" disabled={!formats.mp4}>
                  MP4 {!formats.mp4 ? '(Fallback WebM)' : ''}
                </option>
              </select>
            </label>

            {exportSource === 'stage-2d' ? (
              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  Perspective
                </span>
                <select
                  value={exportViewMode}
                  disabled={isExporting}
                  onChange={(e) => setExportViewMode(e.target.value as 'audience' | 'mirror')}
                  className="rounded-md border border-[#243042] bg-[#0D131C] px-2 py-1.5 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none disabled:opacity-50"
                >
                  <option value="audience">Audience View</option>
                  <option value="mirror">Mirror View</option>
                </select>
              </label>
            ) : (
              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  Alcance
                </span>
                <select
                  value={exportPoseScope}
                  disabled={isExporting}
                  onChange={(e) => setExportPoseScope(e.target.value as PoseStudioViewScope)}
                  className="rounded-md border border-[#243042] bg-[#0D131C] px-2 py-1.5 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none disabled:opacity-50"
                >
                  <option value="solo">Individual (Solo)</option>
                  <option value="group">Grupo (Escena)</option>
                </select>
              </label>
            )}
          </div>

          {/* Extra Pose Studio camera & dancer controls */}
          {exportSource === 'pose-studio' && (
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-[#243042] bg-[#0D131C] p-2.5 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  Cámara
                </span>
                <select
                  value={String(Math.round(exportPoseYawDeg))}
                  disabled={isExporting}
                  onChange={(e) => setExportPoseYawDeg(Number(e.target.value))}
                  className="rounded-md border border-[#243042] bg-[#11161F] px-2 py-1.5 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none disabled:opacity-50"
                >
                  <option value="0">Frontal (0°)</option>
                  <option value="35">3/4 (35°)</option>
                  <option value="90">Lateral (90°)</option>
                  <option value="180">Espalda (180°)</option>
                  {![0, 35, 90, 180].includes(Math.round(exportPoseYawDeg)) && (
                    <option value={String(Math.round(exportPoseYawDeg))}>
                      Actual ({Math.round(exportPoseYawDeg)}°)
                    </option>
                  )}
                </select>
              </label>

              {exportPoseScope === 'solo' && (
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                    Bailarín
                  </span>
                  <select
                    value={exportPosePerformerId ?? project.performers[0]?.id ?? ''}
                    disabled={isExporting}
                    onChange={(e) => setExportPosePerformerId(e.target.value)}
                    className="rounded-md border border-[#243042] bg-[#11161F] px-2 py-1.5 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none disabled:opacity-50"
                  >
                    {project.performers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}

          {/* Range selector */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#243042] bg-[#0D131C] p-2.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Clip Range
            </span>
            <button
              type="button"
              disabled={isExporting}
              aria-pressed={range === 'full'}
              onClick={() => setRange('full')}
              className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                range === 'full'
                  ? 'border-[#22D3EE] bg-[#22D3EE]/15 text-[#67E8F9]'
                  : 'border-[#243042] bg-[#18202C] text-[#94A3B8] hover:text-[#CBD5E1]'
              }`}
            >
              Full Choreography
            </button>
            <button
              type="button"
              data-testid="export-range-loop-btn"
              disabled={isExporting || !hasLoopRange}
              aria-pressed={range === 'loop'}
              onClick={() => setRange('loop')}
              className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                range === 'loop'
                  ? 'border-[#10B981] bg-[#10B981]/15 text-[#6EE7B7]'
                  : 'border-[#243042] bg-[#18202C] text-[#94A3B8] hover:text-[#CBD5E1]'
              }`}
            >
              Loop Range ({formatSeconds(project.audio.loopStartSec)} –{' '}
              {formatSeconds(project.audio.loopEndSec)})
            </button>
            <span
              data-testid="export-plan-summary"
              className="font-mono-tabular ml-auto text-[11px] text-[#94A3B8]"
            >
              {formatSeconds(plan.durationSec)} · ~{plan.estimatedFrames} frames
            </span>
          </div>

          {/* Overlay & audio checkboxes */}
          <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#243042] bg-[#18202C]/50 p-3 sm:grid-cols-3">
            {(exportSource === 'pose-studio'
              ? [
                  { label: 'Floor Grid', checked: optGrid, set: setOptGrid },
                  { label: 'Onion Skin', checked: optOnion, set: setOptOnion },
                  { label: 'HUD Clock & Status', checked: optHud, set: setOptHud },
                  { label: 'Metronome Click', checked: optMetronome, set: setOptMetronome },
                ]
              : [
                  { label: 'Stage Grid (1m)', checked: optGrid, set: setOptGrid },
                  { label: 'Onion Skin Trails', checked: optOnion, set: setOptOnion },
                  { label: 'Safety Rings', checked: optRings, set: setOptRings },
                  { label: 'Bézier Handles', checked: optCurves, set: setOptCurves },
                  { label: 'HUD Clock & Status', checked: optHud, set: setOptHud },
                  { label: 'Metronome Click', checked: optMetronome, set: setOptMetronome },
                ]
            ).map((item) => (
              <label
                key={item.label}
                className="flex cursor-pointer items-center gap-2 text-xs text-[#CBD5E1]"
              >
                <input
                  type="checkbox"
                  checked={item.checked}
                  disabled={isExporting}
                  onChange={(e) => item.set(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-[#22D3EE]"
                />
                <span>{item.label}</span>
              </label>
            ))}

            <label className="col-span-2 flex cursor-pointer items-center gap-2 text-xs text-[#CBD5E1] sm:col-span-3">
              <input
                type="checkbox"
                checked={optAudio}
                disabled={isExporting || !activeTrackName}
                onChange={(e) => setOptAudio(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[#22D3EE]"
              />
              <span>
                Include Audio Track{' '}
                <span className="text-[#94A3B8]">
                  ({activeTrackName ?? 'No audio loaded — video only'})
                </span>
              </span>
            </label>
          </div>

          {/* Progress indicator */}
          {isExporting && progress && (
            <div className="space-y-1.5 rounded-lg border border-[#22D3EE]/40 bg-[#22D3EE]/8 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#67E8F9]">
                  {progress.phase === 'preparing'
                    ? 'Preparing stage canvas…'
                    : progress.phase === 'finalizing'
                      ? 'Finalizing video file…'
                      : `Recording ${formatSeconds(progress.currentTimeSec - plan.startSec)} / ${formatSeconds(progress.totalDurationSec)}`}
                </span>
                <span className="font-mono-tabular text-[#F1F5F9]">{pct}%</span>
              </div>
              <div
                role="progressbar"
                data-testid="video-export-progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
                className="h-2 w-full overflow-hidden rounded-full bg-[#0D131C]"
              >
                <div
                  className="h-full bg-[#22D3EE] transition-all duration-150"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )}

          {/* Exported video preview */}
          {result && blobUrl && (
            <div className="space-y-2.5 rounded-lg border border-[#10B981]/40 bg-[#10B981]/8 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#6EE7B7]">
                  <Film className="h-4 w-4" aria-hidden="true" />
                  <span>Export Ready: {result.fileName}</span>
                </div>
                <span className="font-mono-tabular text-[10px] text-[#CBD5E1]">
                  {result.width}×{result.height} · {result.fps}fps ·{' '}
                  {formatFileSize(result.blob.size)} ·{' '}
                  {result.audioIncluded ? 'Audio + Video' : 'Video Only'}
                </span>
              </div>

              <video
                data-testid="exported-video-preview"
                controls
                playsInline
                src={blobUrl}
                className="max-h-60 w-full rounded-md border border-[#243042] bg-[#0A0D12]"
              />
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-[#243042] px-5 py-3">
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="cursor-pointer rounded-md border border-[#243042] bg-[#18202C] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#334155] hover:text-[#F1F5F9]"
          >
            Close
          </button>

          <div className="flex items-center gap-2">
            {isExporting ? (
              <button
                type="button"
                onClick={handleCancelExport}
                className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#EF4444]/60 bg-[#EF4444]/15 px-3 py-1.5 text-xs font-semibold text-[#FCA5A5] hover:bg-[#EF4444]/25"
              >
                <Square className="h-3 w-3" aria-hidden="true" />
                <span>Cancel Export</span>
              </button>
            ) : (
              <>
                {result && blobUrl && (
                  <a
                    data-testid="download-video-btn"
                    href={blobUrl}
                    download={result.fileName}
                    className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#10B981] bg-[#10B981] px-3.5 py-1.5 text-xs font-semibold text-[#0A0D12] transition-opacity hover:opacity-90"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Download Video</span>
                  </a>
                )}

                <button
                  type="button"
                  data-testid="start-video-export-btn"
                  disabled={!supported}
                  onClick={handleStartExport}
                  className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#22D3EE] bg-[#22D3EE] px-3.5 py-1.5 text-xs font-semibold text-[#0A0D12] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Video className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{result ? 'Re-Export Video' : 'Start Video Export'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
