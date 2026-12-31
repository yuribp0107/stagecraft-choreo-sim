import {
  buildVideoExportPlan,
  computeAllSegmentTrajectories,
  evaluateChoreographyAtTime,
  evaluatePerformerBodyPoseAtTime,
  formatSeconds,
  getAdjacentPoseOnionTimes,
  selectVideoMimeType,
  slugifyExportFilename,
} from '../engine/index.ts';
import { analyzeChoreography } from '../validator/index.ts';
import { audioEngine } from '../timeline/audioEngine.ts';
import { computeStageViewport } from './viewport.ts';
import { renderPoseStage } from './renderPoseStage.ts';
import { renderStage } from './renderStage.ts';
import type {
  ChoreographyProject,
  VideoExportOptions,
  VideoExportProgress,
  VideoExportResult,
} from '../types/choreography.ts';

export function isVideoExportSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function'
  );
}

export function getSupportedVideoFormats(): { webm: boolean; mp4: boolean } {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { webm: false, mp4: false };
  }
  const probe = (mime: string) => MediaRecorder.isTypeSupported(mime);
  return {
    webm: selectVideoMimeType('webm', probe)?.extension === 'webm',
    mp4: selectVideoMimeType('mp4', probe)?.extension === 'mp4',
  };
}

function drawBroadcastHud(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  project: ChoreographyProject,
  options: VideoExportOptions,
  timeSec: number,
  endSec: number,
  startSec: number,
  eightCountLabel: string,
  activeKeyframeName: string,
  collisionCount: number,
  speedWarningCount: number,
): void {
  const fontSans =
    'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const fontMono =
    'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

  // Top broadcast strip
  ctx.save();
  ctx.fillStyle = '#0F151E';
  ctx.fillRect(0, 0, width, 44);
  ctx.strokeStyle = '#243042';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 44);
  ctx.lineTo(width, 44);
  ctx.stroke();

  ctx.fillStyle = '#22D3EE';
  ctx.font = `700 13px ${fontSans}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText('STAGECRAFT', 20, 22);

  ctx.fillStyle = '#64748B';
  ctx.fillText('·', 112, 22);

  ctx.fillStyle = '#F1F5F9';
  ctx.font = `600 13px ${fontSans}`;
  ctx.fillText(project.name.slice(0, 46), 126, 22);

  const isPoseStudio = options.exportSource === 'pose-studio';
  const viewText = isPoseStudio
    ? `POSE STUDIO · ${options.poseStudioScope === 'solo' ? 'SOLO' : 'GROUP'} · ${Math.round(options.poseStudioCameraYawDeg ?? 0)}°`
    : options.viewMode === 'mirror'
      ? 'MIRROR VIEW'
      : 'AUDIENCE VIEW';
  const metaText = `${viewText}  ·  ${project.audio.bpm} BPM  ·  ${activeKeyframeName}`;
  ctx.fillStyle = '#94A3B8';
  ctx.font = `600 11px ${fontMono}`;
  ctx.textAlign = 'right';
  ctx.fillText(metaText, width - 190, 22);

  // Status badge on top right
  const statusText =
    collisionCount > 0
      ? `${collisionCount} COLLISION${collisionCount === 1 ? '' : 'S'}`
      : speedWarningCount > 0
        ? `${speedWarningCount} SPEED ALERT${speedWarningCount === 1 ? '' : 'S'}`
        : 'STAGE CLEAR';
  const badgeColor =
    collisionCount > 0 ? '#EF4444' : speedWarningCount > 0 ? '#F59E0B' : '#10B981';

  ctx.fillStyle = badgeColor;
  ctx.font = `700 11px ${fontMono}`;
  ctx.fillText(statusText, width - 20, 22);

  // Bottom broadcast strip
  const barY = height - 44;
  ctx.fillStyle = '#0F151E';
  ctx.fillRect(0, barY, width, 44);
  ctx.strokeStyle = '#243042';
  ctx.beginPath();
  ctx.moveTo(0, barY);
  ctx.lineTo(width, barY);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#F1F5F9';
  ctx.font = `700 13px ${fontMono}`;
  ctx.fillText(`${formatSeconds(timeSec)} / ${formatSeconds(endSec)}`, 20, barY + 22);

  ctx.fillStyle = '#22D3EE';
  ctx.font = `700 13px ${fontMono}`;
  ctx.fillText(eightCountLabel, 190, barY + 22);

  // Progress bar track
  const trackX = 310;
  const trackW = Math.max(120, width - trackX - 160);
  const trackY = barY + 19;
  const span = Math.max(0.01, endSec - startSec);
  const ratio = Math.max(0, Math.min(1, (timeSec - startSec) / span));

  ctx.fillStyle = '#1E293B';
  ctx.fillRect(trackX, trackY, trackW, 6);
  ctx.fillStyle = '#22D3EE';
  ctx.fillRect(trackX, trackY, trackW * ratio, 6);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#94A3B8';
  ctx.font = `500 11px ${fontMono}`;
  ctx.fillText(`${options.resolution} · ${options.fps}fps`, width - 20, barY + 22);
  ctx.restore();
}

export interface ExportChoreographyVideoParams {
  project: ChoreographyProject;
  options: VideoExportOptions;
  onProgress?: (progress: VideoExportProgress) => void;
  signal?: AbortSignal;
}

export async function exportChoreographyVideo({
  project,
  options,
  onProgress,
  signal,
}: ExportChoreographyVideoParams): Promise<VideoExportResult> {
  if (!isVideoExportSupported()) {
    throw new Error('Video export is not supported in this browser.');
  }

  const chosenCodec = selectVideoMimeType(options.format, (mime) =>
    MediaRecorder.isTypeSupported(mime),
  );
  if (!chosenCodec) {
    throw new Error('No supported video recording codec was found in this browser.');
  }

  const plan = buildVideoExportPlan(project, options);
  onProgress?.({
    phase: 'preparing',
    progress: 0,
    currentTimeSec: plan.startSec,
    totalDurationSec: plan.durationSec,
    frameCount: 0,
  });

  const trajectories = computeAllSegmentTrajectories(project, 48);
  const diagnostics = analyzeChoreography(project);

  const canvas = document.createElement('canvas');
  canvas.width = plan.width;
  canvas.height = plan.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context for export.');
  }

  const hudTop = options.showHudOverlay ? 44 : 0;
  const hudHeight = options.showHudOverlay ? 88 : 0;
  const stageAreaHeight = Math.max(200, plan.height - hudHeight);
  const baseViewport = computeStageViewport(
    plan.width,
    stageAreaHeight,
    project.stage,
    options.viewMode,
    options.resolution === '1080p' ? 68 : 54,
  );
  const shiftedViewport = {
    ...baseViewport,
    stageTop: baseViewport.stageTop + hudTop,
    canvasHeight: plan.height,
  };

  const isPoseStudio = options.exportSource === 'pose-studio';

  const drawFrameAtTime = (t: number) => {
    const snapshot = evaluateChoreographyAtTime(project, t);
    const activeKf =
      project.keyframes[Math.max(0, snapshot.segmentIndex)] ?? project.keyframes[0];

    ctx.fillStyle = '#0A0D12';
    ctx.fillRect(0, 0, plan.width, plan.height);

    ctx.save();
    if (options.showHudOverlay) {
      ctx.beginPath();
      ctx.rect(0, hudTop, plan.width, stageAreaHeight);
      ctx.clip();
    }

    if (isPoseStudio) {
      const scope = options.poseStudioScope ?? 'group';
      const yaw = options.poseStudioCameraYawDeg ?? 0;
      const selectedPid =
        options.poseStudioPerformerId ?? project.performers[0]?.id ?? null;
      let onionPrevPose = null;
      let onionNextPose = null;
      if (options.showOnionSkin && selectedPid) {
        const adj = getAdjacentPoseOnionTimes(project, selectedPid, t);
        if (adj.prevTimeSec !== null) {
          onionPrevPose = evaluatePerformerBodyPoseAtTime(
            project,
            selectedPid,
            adj.prevTimeSec,
          ).bodyPose;
        }
        if (adj.nextTimeSec !== null) {
          onionNextPose = evaluatePerformerBodyPoseAtTime(
            project,
            selectedPid,
            adj.nextTimeSec,
          ).bodyPose;
        }
      }

      ctx.translate(0, hudTop);
      renderPoseStage(ctx, plan.width, stageAreaHeight, {
        project,
        snapshot,
        scope,
        cameraYawDeg: yaw,
        selectedPerformerId: selectedPid,
        hoveredJointId: null,
        activeJointId: null,
        hoveredPerformerId: null,
        showJoints: false,
        showOnionSkin: options.showOnionSkin,
        showFloorGrid: options.showGrid,
        onionPrevPose,
        onionNextPose,
      });
    } else {
      renderStage(ctx, shiftedViewport, {
        project,
        snapshot,
        trajectories,
        diagnostics,
        selectedPerformerId: null,
        selectedKeyframeId: activeKf?.id ?? '',
        hoveredPerformerId: null,
        showGrid: options.showGrid,
        showOnionSkin: options.showOnionSkin,
        showSafetyRings: options.showSafetyRings,
        showBezierHandles: options.showBezierHandles,
        cursorMeters: null,
      });
    }
    ctx.restore();

    if (options.showHudOverlay) {
      drawBroadcastHud(
        ctx,
        plan.width,
        plan.height,
        project,
        options,
        t,
        plan.endSec,
        plan.startSec,
        snapshot.eightCountLabel,
        activeKf?.name ?? 'Stage',
        diagnostics.collisions.length,
        diagnostics.speedWarnings.length,
      );
    }
  };

  // Paint initial frame before opening stream
  drawFrameAtTime(plan.startSec);

  const audioHandle = await audioEngine.createExportAudioStream(
    plan.startSec,
    plan.durationSec,
    options.playbackRate,
    {
      includeAudio: options.includeAudio,
      includeMetronome: options.includeMetronome,
      bpm: project.audio.bpm,
      offsetSec: project.audio.offsetSec,
      countsPerPhrase: project.audio.countsPerPhrase,
    },
  );

  const videoStream = canvas.captureStream(plan.fps);
  const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
  if (audioHandle.stream) {
    combinedTracks.push(...audioHandle.stream.getAudioTracks());
  }
  const combinedStream = new MediaStream(combinedTracks);

  const recorder = new MediaRecorder(combinedStream, {
    mimeType: chosenCodec.mimeType,
    videoBitsPerSecond: options.resolution === '1080p' ? 8_000_000 : 4_500_000,
  });

  const chunks: BlobPart[] = [];
  let aborted = false;

  const stopTracks = () => {
    for (const track of videoStream.getTracks()) {
      track.stop();
    }
    audioHandle.cleanup();
  };

  const blobPromise = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };
    recorder.onerror = () => {
      reject(new Error('MediaRecorder encountered an error while encoding video.'));
    };
    recorder.onstop = () => {
      if (aborted) {
        reject(new Error('Export cancelled.'));
        return;
      }
      resolve(new Blob(chunks, { type: chosenCodec.mimeType }));
    };
  });

  let frameCount = 0;
  let rafId: number | null = null;
  let startWallMs = 0;

  const onAbort = () => {
    aborted = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    stopTracks();
  };

  if (signal?.aborted) {
    stopTracks();
    throw new Error('Export cancelled.');
  }
  signal?.addEventListener('abort', onAbort, { once: true });

  recorder.start(200);
  audioHandle.start();
  startWallMs = performance.now();

  await new Promise<void>((resolve) => {
    const tick = (nowMs: number) => {
      if (aborted) {
        resolve();
        return;
      }

      const elapsedWallSec = Math.max(0, (nowMs - startWallMs) / 1000);
      const t = Math.min(plan.endSec, plan.startSec + elapsedWallSec * options.playbackRate);
      drawFrameAtTime(t);
      frameCount++;

      const progress = Math.max(0, Math.min(1, (t - plan.startSec) / plan.durationSec));
      onProgress?.({
        phase: 'recording',
        progress,
        currentTimeSec: t,
        totalDurationSec: plan.durationSec,
        frameCount,
      });

      if (t >= plan.endSec - 1e-4) {
        // Hold final frame slightly so MediaRecorder captures trailing keyframe
        setTimeout(() => {
          resolve();
        }, 80);
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
  });

  signal?.removeEventListener('abort', onAbort);

  if (aborted) {
    stopTracks();
    await blobPromise.catch(() => {});
    throw new Error('Export cancelled.');
  }

  onProgress?.({
    phase: 'finalizing',
    progress: 1,
    currentTimeSec: plan.endSec,
    totalDurationSec: plan.durationSec,
    frameCount,
  });

  if (recorder.state !== 'inactive') {
    recorder.stop();
  }

  let blob: Blob;
  try {
    blob = await blobPromise;
  } finally {
    stopTracks();
  }

  return {
    blob,
    mimeType: chosenCodec.mimeType,
    fileExtension: chosenCodec.extension,
    fileName: slugifyExportFilename(
      isPoseStudio ? `${project.name} poses` : project.name,
      chosenCodec.extension,
    ),
    width: plan.width,
    height: plan.height,
    fps: plan.fps,
    durationSec: plan.durationSec,
    frameCount,
    audioIncluded: audioHandle.audioIncluded,
  };
}
