import { getProjectDurationSec } from './motionEngine.ts';
import type {
  ChoreographyProject,
  VideoExportFormat,
  VideoExportOptions,
  VideoExportResolution,
} from '../types/choreography.ts';

export const RESOLUTION_DIMENSIONS: Record<
  VideoExportResolution,
  { width: number; height: number }
> = {
  '720p': { width: 1280, height: 720 },
  '1080p': { width: 1920, height: 1080 },
};

export interface VideoExportPlan {
  startSec: number;
  endSec: number;
  durationSec: number;
  wallDurationSec: number;
  width: number;
  height: number;
  fps: number;
  estimatedFrames: number;
}

export function buildVideoExportPlan(
  project: ChoreographyProject,
  options: VideoExportOptions,
): VideoExportPlan {
  const fullEnd = Math.max(
    1.0,
    getProjectDurationSec(project),
    project.audio.durationSec ?? 0,
  );
  const useLoop =
    options.range === 'loop' && project.audio.loopEndSec > project.audio.loopStartSec;

  const startSec = useLoop
    ? Math.max(0, Math.min(project.audio.loopStartSec, fullEnd - 0.1))
    : 0;
  const endSec = useLoop
    ? Math.max(startSec + 0.1, Math.min(project.audio.loopEndSec, fullEnd))
    : fullEnd;
  const durationSec = Math.max(0.1, Number((endSec - startSec).toFixed(3)));
  const safeRate =
    Number.isFinite(options.playbackRate) && options.playbackRate > 0
      ? options.playbackRate
      : 1;
  const wallDurationSec = durationSec / safeRate;
  const dims = RESOLUTION_DIMENSIONS[options.resolution];
  const estimatedFrames = Math.max(1, Math.ceil(wallDurationSec * options.fps));

  return {
    startSec,
    endSec,
    durationSec,
    wallDurationSec,
    width: dims.width,
    height: dims.height,
    fps: options.fps,
    estimatedFrames,
  };
}

const WEBM_CANDIDATES: ReadonlyArray<string> = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

const MP4_CANDIDATES: ReadonlyArray<string> = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4',
];

export function selectVideoMimeType(
  preferredFormat: VideoExportFormat,
  isTypeSupported: (mime: string) => boolean,
): { mimeType: string; extension: 'webm' | 'mp4' } | null {
  const ordered: Array<{ mime: string; ext: 'webm' | 'mp4' }> =
    preferredFormat === 'mp4'
      ? [
          ...MP4_CANDIDATES.map((mime) => ({ mime, ext: 'mp4' as const })),
          ...WEBM_CANDIDATES.map((mime) => ({ mime, ext: 'webm' as const })),
        ]
      : preferredFormat === 'webm'
        ? [
            ...WEBM_CANDIDATES.map((mime) => ({ mime, ext: 'webm' as const })),
            ...MP4_CANDIDATES.map((mime) => ({ mime, ext: 'mp4' as const })),
          ]
        : [
            ...WEBM_CANDIDATES.map((mime) => ({ mime, ext: 'webm' as const })),
            ...MP4_CANDIDATES.map((mime) => ({ mime, ext: 'mp4' as const })),
          ];

  for (const cand of ordered) {
    if (preferredFormat !== 'auto' && cand.ext !== preferredFormat) {
      continue;
    }
    try {
      if (isTypeSupported(cand.mime)) {
        return { mimeType: cand.mime, extension: cand.ext };
      }
    } catch {
      // Ignore browser quirks when probing unsupported codecs.
    }
  }

  // Fallback across formats when explicitly requested format isn't supported
  if (preferredFormat !== 'auto') {
    for (const cand of ordered) {
      try {
        if (isTypeSupported(cand.mime)) {
          return { mimeType: cand.mime, extension: cand.ext };
        }
      } catch {
        // Ignore codec probe failures.
      }
    }
  }

  return null;
}

export function slugifyExportFilename(
  projectName: string,
  extension: 'webm' | 'mp4',
): string {
  const slug = projectName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${slug || 'stagecraft-choreography'}.${extension}`;
}
