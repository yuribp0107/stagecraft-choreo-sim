import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { retargetMotionClip } from '../../engine/motionRetargeter.ts';
import {
  extractPoseClipFromVideo,
  formatZeroDimensionsVideoError,
  type ExtractVideoPoseProgress,
} from '../../mocap/mediapipeExtractor.ts';
import { useChoreoStore } from '../../store/useChoreoStore.ts';
import { audioEngine } from '../../timeline/audioEngine.ts';
import type { AudioConfig } from '../../types/choreography.ts';
import type {
  MocapDelegateMode,
  MocapKeyframeDensity,
  MocapModelVariant,
  MocapYawReference,
  MotionCaptureClip,
  RetargetResult,
} from '../../types/mocap.ts';
import { parseMotionCaptureClipJson } from '../../validator/mocapValidator.ts';

export type MocapSourceTab = 'video' | 'json';

export interface VideoMetaInfo {
  fileName: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
}

export const LARGE_VIDEO_WARN_BYTES = 200 * 1024 * 1024;
export const LONG_TRIM_WARN_SEC = 30;

function readVideoMetadata(url: string, file: File): Promise<VideoMetaInfo> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';
    video.setAttribute('aria-hidden', 'true');
    video.tabIndex = -1;
    video.style.position = 'fixed';
    video.style.left = '-9999px';
    video.style.top = '-9999px';
    video.style.width = '2px';
    video.style.height = '2px';
    video.style.opacity = '0';
    video.style.pointerEvents = 'none';

    if (typeof document !== 'undefined' && document.body) {
      document.body.appendChild(video);
    }

    let settled = false;
    let graceTimer: ReturnType<typeof setTimeout> | null = null;
    const hardTimer = setTimeout(() => {
      if (video.videoWidth <= 0 || video.videoHeight <= 0) {
        fail(new Error(formatZeroDimensionsVideoError(file.name)));
      } else if (!Number.isFinite(video.duration) || video.duration <= 0) {
        fail(
          new Error(
            'No se pudo leer la duración del video. Exporta el archivo como MP4 (H.264) o WebM.',
          ),
        );
      } else {
        fail(
          new Error(
            'Tiempo de espera agotado al leer los metadatos del video. Usa MP4 (H.264), WebM o MOV compatible.',
          ),
        );
      }
    }, 10000);

    const cleanup = () => {
      clearTimeout(hardTimer);
      if (graceTimer !== null) {
        clearTimeout(graceTimer);
        graceTimer = null;
      }
      video.removeEventListener('loadedmetadata', onMetadata);
      video.removeEventListener('loadeddata', onDataAvailable);
      video.removeEventListener('canplay', onDataAvailable);
      video.removeEventListener('resize', checkReady);
      video.removeEventListener('durationchange', checkReady);
      video.removeEventListener('error', onError);
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // Ignore cleanup errors on partially initialized video elements.
      }
      try {
        video.remove();
      } catch {
        // Ignore detach errors if element was not mounted.
      }
    };

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const checkReady = () => {
      if (settled) return;
      if (
        video.videoWidth > 0 &&
        video.videoHeight > 0 &&
        Number.isFinite(video.duration) &&
        video.duration > 0
      ) {
        const meta: VideoMetaInfo = {
          fileName: file.name,
          sizeBytes: file.size,
          durationSec: video.duration,
          width: video.videoWidth,
          height: video.videoHeight,
        };
        settled = true;
        cleanup();
        resolve(meta);
      }
    };

    const evaluateAfterGrace = () => {
      if (settled) return;
      if (
        video.videoWidth > 0 &&
        video.videoHeight > 0 &&
        Number.isFinite(video.duration) &&
        video.duration > 0
      ) {
        checkReady();
        return;
      }
      if (video.videoWidth <= 0 || video.videoHeight <= 0) {
        fail(new Error(formatZeroDimensionsVideoError(file.name)));
      } else {
        fail(
          new Error(
            'No se pudo leer la duración del video. Exporta el archivo como MP4 (H.264) o WebM.',
          ),
        );
      }
    };

    const armGraceTimer = (delayMs: number, shorten: boolean) => {
      if (settled) return;
      if (graceTimer !== null) {
        if (!shorten) return;
        clearTimeout(graceTimer);
      }
      graceTimer = setTimeout(evaluateAfterGrace, delayMs);
    };

    const onMetadata = () => {
      checkReady();
      if (!settled) {
        armGraceTimer(1500, false);
      }
    };

    const onDataAvailable = () => {
      checkReady();
      if (!settled) {
        armGraceTimer(400, true);
      }
    };

    const onError = () => {
      fail(
        new Error(
          'No se pudieron leer los metadatos del video. Usa MP4 (H.264), WebM o MOV compatible.',
        ),
      );
    };

    video.addEventListener('loadedmetadata', onMetadata);
    video.addEventListener('loadeddata', onDataAvailable);
    video.addEventListener('canplay', onDataAvailable);
    video.addEventListener('resize', checkReady);
    video.addEventListener('durationchange', checkReady);
    video.addEventListener('error', onError, { once: true });
    video.src = url;
    video.load();
  });
}

function sanitizeClipFilename(name: string): string {
  const stem = name.replace(/\.[^.]+$/, '');
  const clean = stem
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `mocap-clip-${clean || 'stagecraft'}.json`;
}

export function useMocapSession(open: boolean, onClose: () => void) {
  const project = useChoreoStore((s) => s.project);
  const currentTimeSec = useChoreoStore((s) => s.currentTimeSec);
  const selectedPerformerId = useChoreoStore((s) => s.selectedPerformerId);
  const applyCapturedPoseTrack = useChoreoStore((s) => s.applyCapturedPoseTrack);

  const abortRef = useRef<AbortController | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const loadSeqRef = useRef(0);

  const [sourceTab, setSourceTab] = useState<MocapSourceTab>('video');

  // Video source & extraction options
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoMeta, setVideoMeta] = useState<VideoMetaInfo | null>(null);
  const [trimStartSec, setTrimStartSec] = useState(0);
  const [trimEndSec, setTrimEndSec] = useState(0);
  const [fps, setFps] = useState<10 | 15 | 20 | 30>(15);
  const [model, setModel] = useState<MocapModelVariant>('full');
  const [delegate, setDelegate] = useState<MocapDelegateMode>('auto');

  // Extraction state
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractProgress, setExtractProgress] = useState<ExtractVideoPoseProgress | null>(null);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [effectiveDelegate, setEffectiveDelegate] = useState<'GPU' | 'CPU' | null>(null);
  const [droppedFrames, setDroppedFrames] = useState(0);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);

  // JSON clip import state
  const [jsonText, setJsonText] = useState('');
  const [jsonErrors, setJsonErrors] = useState<string[]>([]);

  // Loaded agnostic clip
  const [clip, setClip] = useState<MotionCaptureClip | null>(null);

  // Retarget controls
  const [smoothing, setSmoothing] = useState(0.5);
  const [density, setDensity] = useState<MocapKeyframeDensity>('balanced');
  const [mirror, setMirror] = useState(false);
  const [yawReference, setYawReference] = useState<MocapYawReference>('first-frame');
  const [enableJumpLift, setEnableJumpLift] = useState(false);
  const [quantizeEnabled, setQuantizeEnabled] = useState(false);
  const [quantizeDivision, setQuantizeDivision] = useState<1 | 2 | 4>(2);

  // Apply controls
  const [targetPerformerId, setTargetPerformerId] = useState<string>(
    selectedPerformerId ?? project.performers[0]?.id ?? '',
  );
  const [applyToAll, setApplyToAll] = useState(false);
  const [startTimeSec, setStartTimeSec] = useState(currentTimeSec);
  const [extendDuration, setExtendDuration] = useState(true);
  const [useVideoAudio, setUseVideoAudio] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);

  // Preview playback
  const [previewTimeSec, setPreviewTimeSec] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewCameraYawDeg, setPreviewCameraYawDeg] = useState(0);

  // Revoke object URL on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, []);

  // Initialize start time & target performer each time dialog opens
  useEffect(() => {
    if (open) {
      setStartTimeSec(Number(Math.max(0, currentTimeSec).toFixed(2)));
      setTargetPerformerId(selectedPerformerId ?? project.performers[0]?.id ?? '');
      setApplyError(null);
      setExtractError(null);
      setJsonErrors([]);
    } else {
      abortRef.current?.abort();
      setPreviewPlaying(false);
    }
    // Intentionally sync only when dialog open state transitions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const replaceObjectUrl = useCallback((nextUrl: string | null) => {
    if (objectUrlRef.current && objectUrlRef.current !== nextUrl) {
      URL.revokeObjectURL(objectUrlRef.current);
    }
    objectUrlRef.current = nextUrl;
    setVideoUrl(nextUrl);
  }, []);

  const retargetResult: RetargetResult | null = useMemo(() => {
    if (!clip) return null;
    return retargetMotionClip(clip, {
      smoothing,
      keyframeDensity: density,
      mirror,
      yawReference,
      minConfidence: 0.45,
      enableJumpLift,
      quantizeToBpm: quantizeEnabled
        ? {
            enabled: true,
            bpm: project.audio.bpm,
            offsetSec: project.audio.offsetSec,
            timelineStartSec: startTimeSec,
            division: quantizeDivision,
          }
        : undefined,
    });
  }, [
    clip,
    smoothing,
    density,
    mirror,
    yawReference,
    enableJumpLift,
    quantizeEnabled,
    quantizeDivision,
    project.audio.bpm,
    project.audio.offsetSec,
    startTimeSec,
  ]);

  const previewDurationSec = useMemo(() => {
    if (retargetResult) return Math.max(0.1, retargetResult.durationSec);
    if (videoMeta) return Math.max(0.1, Math.max(0, trimEndSec - trimStartSec));
    return 1;
  }, [retargetResult, videoMeta, trimStartSec, trimEndSec]);

  // Preview playback RAF loop
  useEffect(() => {
    if (!previewPlaying || !open) return;
    let rafId = 0;
    let lastMs = performance.now();

    const tick = (nowMs: number) => {
      const dt = Math.min(0.1, Math.max(0, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      setPreviewTimeSec((prev) => {
        const next = prev + dt;
        return next > previewDurationSec ? 0 : next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [previewPlaying, open, previewDurationSec]);

  const selectVideoFile = useCallback(
    async (file: File) => {
      const seq = ++loadSeqRef.current;
      abortRef.current?.abort();
      replaceObjectUrl(null);
      setVideoFile(null);
      setVideoMeta(null);
      setExtractError(null);
      setApplyError(null);
      setPreviewPlaying(false);
      setPreviewTimeSec(0);
      setClip(null);
      setEffectiveDelegate(null);
      setDroppedFrames(0);
      setElapsedMs(null);
      setUseVideoAudio(false);

      const url = URL.createObjectURL(file);

      try {
        const meta = await readVideoMetadata(url, file);
        if (loadSeqRef.current !== seq) {
          URL.revokeObjectURL(url);
          return;
        }
        replaceObjectUrl(url);
        setVideoFile(file);
        setVideoMeta(meta);
        setTrimStartSec(0);
        setTrimEndSec(Number(meta.durationSec.toFixed(2)));
      } catch (err) {
        URL.revokeObjectURL(url);
        if (loadSeqRef.current !== seq) return;
        setVideoFile(null);
        setVideoMeta(null);
        setExtractError(
          err instanceof Error ? err.message : 'No se pudo cargar el archivo de video.',
        );
      }
    },
    [replaceObjectUrl],
  );

  const resetTrimFull = useCallback(() => {
    if (!videoMeta) return;
    setTrimStartSec(0);
    setTrimEndSec(Number(videoMeta.durationSec.toFixed(2)));
  }, [videoMeta]);

  const cancelExtraction = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const startExtraction = useCallback(async () => {
    if (!videoUrl || !videoMeta) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setExtractError(null);
    setApplyError(null);
    setPreviewPlaying(false);
    setIsExtracting(true);
    setExtractProgress({
      phase: 'loading-model',
      progress: 0,
      currentFrame: 0,
      totalFrames: 1,
      message: 'Iniciando análisis...',
    });

    const safeStart = Math.max(0, Math.min(trimStartSec, videoMeta.durationSec));
    const safeEnd = Math.max(safeStart + 0.1, Math.min(trimEndSec, videoMeta.durationSec));

    try {
      const result = await extractPoseClipFromVideo({
        videoUrl,
        fileName: videoMeta.fileName,
        trimStartSec: safeStart,
        trimEndSec: safeEnd,
        fps,
        model,
        delegate,
        signal: controller.signal,
        onProgress: (p) => setExtractProgress(p),
      });

      setClip(result.clip);
      setDroppedFrames(result.droppedFrames);
      setEffectiveDelegate(result.effectiveDelegate);
      setElapsedMs(result.elapsedMs);
      setPreviewTimeSec(0);
      setExtractProgress(null);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setExtractProgress(null);
        setExtractError('Análisis cancelado por el usuario.');
      } else {
        setExtractProgress(null);
        setExtractError(
          err instanceof Error ? err.message : 'Ocurrió un error al analizar el video.',
        );
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setIsExtracting(false);
    }
  }, [videoUrl, videoMeta, trimStartSec, trimEndSec, fps, model, delegate]);

  const loadClipFromJson = useCallback(
    (rawOverride?: string) => {
      const raw = rawOverride ?? jsonText;
      const parsed = parseMotionCaptureClipJson(raw);
      if (!parsed.ok) {
        setJsonErrors(parsed.errors);
        return false;
      }
      setJsonErrors([]);
      setExtractError(null);
      setApplyError(null);
      setPreviewPlaying(false);
      setPreviewTimeSec(0);
      // Clear video association so preview shows raw 3D JSON skeleton cleanly and avoids stale audio.
      replaceObjectUrl(null);
      setVideoFile(null);
      setVideoMeta(null);
      setUseVideoAudio(false);
      setEffectiveDelegate(null);
      setDroppedFrames(0);
      setElapsedMs(null);
      setClip(parsed.clip);
      return true;
    },
    [jsonText, replaceObjectUrl],
  );

  const exportClipJson = useCallback(() => {
    if (!clip) return;
    const json = JSON.stringify(clip, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = sanitizeClipFilename(clip.sourceMedia?.fileName ?? clip.source);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [clip]);

  const applyToProject = useCallback(async () => {
    if (!retargetResult || retargetResult.keyframes.length === 0) return;

    const performerIds = applyToAll
      ? project.performers.map((p) => p.id)
      : targetPerformerId
        ? [targetPerformerId]
        : [];
    if (performerIds.length === 0) {
      setApplyError('Selecciona al menos un bailarín destino.');
      return;
    }

    setIsApplying(true);
    setApplyError(null);

    let audioPatch: Partial<AudioConfig> | undefined;
    if (useVideoAudio && videoFile) {
      try {
        const track = await audioEngine.loadAudioFromVideoFile(videoFile, {
          trimStartSec: videoMeta ? trimStartSec : undefined,
          trimEndSec: videoMeta ? trimEndSec : undefined,
          insertAtSec: startTimeSec,
        });
        audioPatch = {
          fileName: track.fileName,
          durationSec: track.durationSec,
          detectedBpm: track.analysis.bpm,
          detectedOffsetSec: track.analysis.offsetSec,
        };
      } catch (err) {
        setIsApplying(false);
        setApplyError(
          err instanceof Error
            ? err.message
            : 'No se pudo extraer el audio del video. Desmarca la opción de audio para aplicar solo las poses.',
        );
        return;
      }
    }

    // `retargetResult` already applied `mirror`, so pass mirror: false to avoid double-mirroring.
    applyCapturedPoseTrack({
      performerIds,
      keyframes: retargetResult.keyframes,
      startTimeSec,
      endTimeSec: startTimeSec + retargetResult.durationSec,
      mirror: false,
      extendProjectDuration: extendDuration,
      ...(audioPatch ? { audioPatch } : {}),
    });

    setIsApplying(false);
    setPreviewPlaying(false);
    onClose();
  }, [
    retargetResult,
    applyToAll,
    project.performers,
    targetPerformerId,
    useVideoAudio,
    videoFile,
    videoMeta,
    trimStartSec,
    trimEndSec,
    startTimeSec,
    applyCapturedPoseTrack,
    extendDuration,
    onClose,
  ]);

  const targetPerformer =
    project.performers.find((p) => p.id === targetPerformerId) ?? project.performers[0] ?? null;

  return {
    project,
    sourceTab,
    setSourceTab,
    videoFile,
    videoUrl,
    videoMeta,
    trimStartSec,
    setTrimStartSec,
    trimEndSec,
    setTrimEndSec,
    resetTrimFull,
    fps,
    setFps,
    model,
    setModel,
    delegate,
    setDelegate,
    isExtracting,
    extractProgress,
    extractError,
    effectiveDelegate,
    droppedFrames,
    elapsedMs,
    selectVideoFile,
    startExtraction,
    cancelExtraction,
    jsonText,
    setJsonText,
    jsonErrors,
    setJsonErrors,
    loadClipFromJson,
    exportClipJson,
    clip,
    retargetResult,
    smoothing,
    setSmoothing,
    density,
    setDensity,
    mirror,
    setMirror,
    yawReference,
    setYawReference,
    enableJumpLift,
    setEnableJumpLift,
    quantizeEnabled,
    setQuantizeEnabled,
    quantizeDivision,
    setQuantizeDivision,
    targetPerformerId,
    setTargetPerformerId,
    targetPerformer,
    applyToAll,
    setApplyToAll,
    startTimeSec,
    setStartTimeSec,
    extendDuration,
    setExtendDuration,
    useVideoAudio,
    setUseVideoAudio,
    isApplying,
    applyError,
    applyToProject,
    previewTimeSec,
    setPreviewTimeSec,
    previewPlaying,
    setPreviewPlaying,
    previewDurationSec,
    previewCameraYawDeg,
    setPreviewCameraYawDeg,
  };
}
