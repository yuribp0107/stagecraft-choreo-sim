import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { CAMERA_PRESETS } from '../../canvas/poseViewport.ts';
import { renderPoseStage } from '../../canvas/renderPoseStage.ts';
import { evaluateRetargetedPoseAtTime } from '../../engine/motionRetargeter.ts';
import { computeBodyPoseArmHint } from '../../engine/skeletonKinematics.ts';
import { formatSeconds } from '../../engine/timing.ts';
import {
  renderRawClip3DSkeleton,
  renderVideoSkeletonOverlay,
} from '../../mocap/renderSkeletonOverlay.ts';
import type {
  ChoreographyProject,
  FrameSnapshot,
  Performer,
  PoseStudioCameraPreset,
} from '../../types/choreography.ts';
import type { MotionCaptureClip, MotionCaptureFrame, RetargetResult } from '../../types/mocap.ts';

interface MocapPreviewPanelProps {
  videoUrl: string | null;
  videoWidth?: number;
  videoHeight?: number;
  trimStartSec: number;
  clip: MotionCaptureClip | null;
  retargetResult: RetargetResult | null;
  targetPerformer: Performer | null;
  mirror: boolean;
  previewTimeSec: number;
  previewDurationSec: number;
  previewPlaying: boolean;
  cameraYawDeg: number;
  onChangeTimeSec: (t: number) => void;
  onTogglePlaying: () => void;
  onChangeCameraYawDeg: (yaw: number) => void;
}

const CAMERA_BUTTONS: ReadonlyArray<{ id: PoseStudioCameraPreset; label: string }> = [
  { id: 'front', label: 'Frente' },
  { id: 'three-quarter', label: '3/4' },
  { id: 'side', label: 'Perfil' },
  { id: 'back', label: 'Espalda' },
];

function findNearestFrame(
  clip: MotionCaptureClip | null,
  relTimeSec: number,
): MotionCaptureFrame | null {
  if (!clip || clip.frames.length === 0) return null;
  let best = clip.frames[0];
  let bestDist = Math.abs(best.timeSec - relTimeSec);
  for (let i = 1; i < clip.frames.length; i++) {
    const f = clip.frames[i];
    const d = Math.abs(f.timeSec - relTimeSec);
    if (d < bestDist) {
      best = f;
      bestDist = d;
    } else if (f.timeSec > relTimeSec) {
      break;
    }
  }
  return best;
}

export function MocapPreviewPanel({
  videoUrl,
  videoWidth,
  videoHeight,
  trimStartSec,
  clip,
  retargetResult,
  targetPerformer,
  mirror,
  previewTimeSec,
  previewDurationSec,
  previewPlaying,
  cameraYawDeg,
  onChangeTimeSec,
  onTogglePlaying,
  onChangeCameraYawDeg,
}: MocapPreviewPanelProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const leftCanvasRef = useRef<HTMLCanvasElement>(null);
  const rightCanvasRef = useRef<HTMLCanvasElement>(null);
  const leftWrapRef = useRef<HTMLDivElement>(null);
  const rightWrapRef = useRef<HTMLDivElement>(null);
  const [leftSize, setLeftSize] = useState({ w: 400, h: 240 });
  const [rightSize, setRightSize] = useState({ w: 400, h: 240 });

  useEffect(() => {
    const observe = (
      el: HTMLElement | null,
      setter: (size: { w: number; h: number }) => void,
    ) => {
      if (!el || typeof ResizeObserver === 'undefined') return undefined;
      const ro = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (!rect || rect.width < 1 || rect.height < 1) return;
        setter({ w: Math.round(rect.width), h: Math.round(rect.height) });
      });
      ro.observe(el);
      return () => ro.disconnect();
    };
    const d1 = observe(leftWrapRef.current, setLeftSize);
    const d2 = observe(rightWrapRef.current, setRightSize);
    return () => {
      d1?.();
      d2?.();
    };
  }, []);

  // Sync <video> frame time with preview scrubber
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !videoUrl) return;
    const target = Math.max(0, trimStartSec + previewTimeSec);
    if (Math.abs(video.currentTime - target) > 0.04) {
      try {
        video.currentTime = target;
      } catch {
        // Ignore seek errors before video metadata is ready.
      }
    }
  }, [videoUrl, trimStartSec, previewTimeSec]);

  const currentClipFrame = useMemo(
    () => findNearestFrame(clip, previewTimeSec),
    [clip, previewTimeSec],
  );

  // Draw left pane (either video skeleton overlay OR raw 3D JSON skeleton)
  useEffect(() => {
    const canvas = leftCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(leftSize.w * dpr));
    canvas.height = Math.max(1, Math.round(leftSize.h * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (videoUrl) {
      renderVideoSkeletonOverlay(ctx, leftSize.w, leftSize.h, currentClipFrame, {
        videoWidth,
        videoHeight,
        mirrored: false,
      });
    } else if (clip) {
      renderRawClip3DSkeleton(ctx, leftSize.w, leftSize.h, currentClipFrame, mirror);
    } else {
      ctx.clearRect(0, 0, leftSize.w, leftSize.h);
    }
  }, [leftSize, videoUrl, videoWidth, videoHeight, clip, currentClipFrame, mirror]);

  // Draw right pane (StageCraft 3D avatar via renderPoseStage)
  const syntheticPerformer: Performer = useMemo(
    () =>
      targetPerformer ?? {
        id: 'preview-dancer',
        name: 'Bailarín',
        label: '1',
        color: '#22D3EE',
        radiusMeters: 0.45,
      },
    [targetPerformer],
  );

  const syntheticProject: ChoreographyProject = useMemo(
    () => ({
      schemaVersion: 1,
      id: 'mocap-preview',
      name: 'Preview',
      stage: {
        widthMeters: 10,
        depthMeters: 8,
        gridStepMeters: 1,
        maxSafeSpeedMs: 3.5,
        defaultPerformerRadiusM: 0.45,
      },
      audio: {
        bpm: 120,
        offsetSec: 0,
        countsPerPhrase: 8,
        loopEnabled: false,
        loopStartSec: 0,
        loopEndSec: previewDurationSec,
      },
      performers: [syntheticPerformer],
      keyframes: [
        {
          id: 'kf-preview',
          name: 'Preview',
          timeSec: 0,
          easing: 'linear',
          poses: { [syntheticPerformer.id]: { x: 0, y: 4, facingDeg: 0 } },
        },
      ],
    }),
    [syntheticPerformer, previewDurationSec],
  );

  useEffect(() => {
    const canvas = rightCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(rightSize.w * dpr));
    canvas.height = Math.max(1, Math.round(rightSize.h * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pose = retargetResult
      ? evaluateRetargetedPoseAtTime(retargetResult.keyframes, previewTimeSec)
      : evaluateRetargetedPoseAtTime([], 0);

    const snapshot: FrameSnapshot = {
      timeSec: previewTimeSec,
      beat: 0,
      eightCount: 1,
      beatInCount: 1,
      eightCountLabel: 'C1 · 1.0',
      segmentIndex: 0,
      segmentProgress: 0,
      performers: {
        [syntheticPerformer.id]: {
          performerId: syntheticPerformer.id,
          x: 0,
          y: 4,
          facingDeg: 0,
          speedMs: 0,
          isMoving: false,
          bodyPose: pose,
          armHint: computeBodyPoseArmHint(pose),
        },
      },
    };

    renderPoseStage(ctx, rightSize.w, rightSize.h, {
      project: syntheticProject,
      snapshot,
      scope: 'solo',
      cameraYawDeg,
      selectedPerformerId: syntheticPerformer.id,
      hoveredJointId: null,
      activeJointId: null,
      hoveredPerformerId: null,
      showJoints: false,
      showOnionSkin: false,
      showFloorGrid: true,
    });
  }, [rightSize, retargetResult, previewTimeSec, cameraYawDeg, syntheticProject, syntheticPerformer]);

  const sliderStyle = {
    '--attr-min': 0,
    '--attr-max': Math.max(0.1, previewDurationSec),
    '--control-value': Math.min(previewTimeSec, previewDurationSec),
  } as CSSProperties;

  return (
    <section className="space-y-2 rounded-lg border border-[#243042] bg-[#0D131C] p-3">
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {/* Left pane: Video + 2D overlay OR Raw 3D JSON skeleton */}
        <div
          ref={leftWrapRef}
          className="relative h-56 overflow-hidden rounded-md border border-[#243042] bg-[#0A0D12]"
        >
          {videoUrl ? (
            <video
              ref={videoRef}
              src={videoUrl}
              muted
              playsInline
              className="h-full w-full object-contain"
            />
          ) : !clip ? (
            <div className="flex h-full items-center justify-center px-4 text-center text-xs text-[#64748B]">
              Selecciona un video o importa un Clip JSON para previsualizar.
            </div>
          ) : null}
          <canvas
            ref={leftCanvasRef}
            data-testid="mocap-preview-left-canvas"
            className="pointer-events-none absolute inset-0 h-full w-full"
          />
          <span className="absolute left-2 top-2 rounded border border-[#243042] bg-[#0A0D12]/85 px-1.5 py-0.5 font-mono text-[10px] text-[#CBD5E1]">
            {videoUrl ? 'Video + Esqueleto 2D' : clip ? 'Clip 3D crudo (JSON)' : 'Origen'}
          </span>
        </div>

        {/* Right pane: StageCraft 3D avatar */}
        <div
          ref={rightWrapRef}
          className="relative h-56 overflow-hidden rounded-md border border-[#243042] bg-[#0A0D12]"
        >
          <canvas
            ref={rightCanvasRef}
            data-testid="mocap-preview-right-canvas"
            className="h-full w-full"
          />
          <span className="absolute left-2 top-2 rounded border border-[#22D3EE]/40 bg-[#0A0D12]/85 px-1.5 py-0.5 font-mono text-[10px] text-[#67E8F9]">
            Avatar StageCraft ({syntheticPerformer.name})
          </span>
          <div className="absolute right-2 top-2 flex gap-1">
            {CAMERA_BUTTONS.map((btn) => {
              const yaw = CAMERA_PRESETS[btn.id];
              const active = Math.abs(cameraYawDeg - yaw) < 1;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => onChangeCameraYawDeg(yaw)}
                  className={`cursor-pointer rounded border px-1.5 py-0.5 text-[9.5px] font-medium transition-colors ${
                    active
                      ? 'border-[#22D3EE]/60 bg-[#22D3EE]/20 text-[#67E8F9]'
                      : 'border-[#243042] bg-[#0A0D12]/80 text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Shared transport + stats */}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button
          type="button"
          data-testid="mocap-preview-play-btn"
          disabled={!clip && !videoUrl}
          onClick={onTogglePlaying}
          aria-label={previewPlaying ? 'Pausar vista previa' : 'Reproducir vista previa'}
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-[#243042] bg-[#18202C] text-[#F1F5F9] hover:border-[#22D3EE]/60 disabled:opacity-40"
        >
          {previewPlaying ? (
            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>

        <div className="min-w-[8rem] flex-1">
          <input
            type="range"
            aria-label="Línea de tiempo de vista previa"
            min={0}
            max={Math.max(0.1, previewDurationSec)}
            step={0.02}
            disabled={!clip && !videoUrl}
            value={Math.min(previewTimeSec, previewDurationSec)}
            style={sliderStyle}
            onChange={(e) => onChangeTimeSec(Number(e.target.value))}
            className="studio-slider !h-5"
          />
        </div>

        <span className="font-mono-tabular text-[11px] text-[#CBD5E1]">
          {formatSeconds(previewTimeSec)} / {formatSeconds(previewDurationSec)}
        </span>

        {retargetResult && (
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
            <span
              data-testid="mocap-stats-keyframes"
              className="rounded border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-1.5 py-0.5 text-[#7DD3FC]"
            >
              {retargetResult.stats.outputKeyframeCount} keyframes
            </span>
            <span className="rounded border border-[#10B981]/40 bg-[#10B981]/10 px-1.5 py-0.5 text-[#6EE7B7]">
              conf. {Math.round(retargetResult.stats.averageConfidence * 100)}%
            </span>
            <span className="rounded border border-[#A855F7]/40 bg-[#A855F7]/10 px-1.5 py-0.5 text-[#D8B4FE]">
              giro máx {retargetResult.stats.peakYawDeg.toFixed(0)}°
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
