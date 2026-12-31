import { selectVideoMimeType, slugifyExportFilename } from '../engine/videoExportPlan.ts';
import { renderVfxBreakdownFrame } from './renderVfxBreakdownFrame.ts';
import type {
  BeatMapContract,
  RenderProfile,
  VfxOrchestratorInputs,
} from '../types/vfxBreakdown.ts';

export interface VfxBrowserExportResult {
  blob: Blob;
  fileName: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  profile: RenderProfile;
}

export async function exportVfxBreakdownVideo(
  beatMap: BeatMapContract,
  inputs: VfxOrchestratorInputs,
  profile: RenderProfile,
  showHud: boolean,
  showSocialSafeZone: boolean,
  onProgress?: (pct: number) => void,
): Promise<VfxBrowserExportResult> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('MediaRecorder API is not available in this browser.');
  }

  const chosen = selectVideoMimeType('auto', (mime) => MediaRecorder.isTypeSupported(mime));
  if (!chosen) {
    throw new Error('No supported video codec available in this browser.');
  }

  const isProxy = profile === 'draft_proxy';
  const width = isProxy ? 540 : 1080;
  const height = isProxy ? 960 : 1920;
  const fps = isProxy ? 15 : beatMap.fps;
  const durationSec = beatMap.duration_sec;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context.');
  }

  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, {
    mimeType: chosen.mimeType,
    videoBitsPerSecond: isProxy ? 3_500_000 : 12_000_000,
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data);
  };

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onerror = () => reject(new Error('MediaRecorder failed during 9:16 export.'));
    recorder.onstop = () => resolve(new Blob(chunks, { type: chosen.mimeType }));
  });

  recorder.start(200);

  const totalFrames = Math.max(1, Math.round(durationSec * fps));
  const frameIntervalMs = 1000 / fps;

  for (let i = 0; i < totalFrames; i += 1) {
    const timeSec = Math.min(durationSec, i / fps);
    renderVfxBreakdownFrame(ctx, width, height, {
      beatMap,
      inputs,
      timeSec,
      previewLayer: 'COMPOSITE',
      showHud,
      showSocialSafeZone,
    });
    onProgress?.(Math.min(0.99, (i + 1) / totalFrames));
    await new Promise((r) => setTimeout(r, Math.max(8, frameIntervalMs * 0.5)));
  }

  recorder.stop();
  const blob = await stopPromise;
  stream.getTracks().forEach((t) => t.stop());
  onProgress?.(1);

  const suffix = isProxy ? 'proxy-540x960' : 'master-1080x1920';
  const fileName = slugifyExportFilename(`${inputs.projectTitle}-${suffix}`, chosen.extension);

  return {
    blob,
    fileName,
    width,
    height,
    fps,
    durationSec,
    profile,
  };
}
