import type { SkeletonJointId, Vec3Meters } from '../types/choreography.ts';
import type {
  MocapDelegateMode,
  MocapJoint2DSample,
  MocapJointSample,
  MocapModelVariant,
  MotionCaptureClip,
  MotionCaptureFrame,
} from '../types/mocap.ts';

export const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';

export const MEDIAPIPE_MODEL_URLS: Record<MocapModelVariant, string> = {
  lite: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  full: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
  heavy:
    'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task',
};

export interface ExtractVideoPoseOptions {
  videoUrl: string;
  fileName?: string;
  trimStartSec: number;
  trimEndSec: number;
  fps: number;
  model: MocapModelVariant;
  delegate: MocapDelegateMode;
  signal?: AbortSignal;
  onProgress?: (progress: ExtractVideoPoseProgress) => void;
}

export interface ExtractVideoPoseProgress {
  phase: 'loading-model' | 'analyzing';
  progress: number;
  currentFrame: number;
  totalFrames: number;
  effectiveDelegate?: 'GPU' | 'CPU';
  message: string;
}

export interface ExtractVideoPoseResult {
  clip: MotionCaptureClip;
  droppedFrames: number;
  effectiveDelegate: 'GPU' | 'CPU';
  elapsedMs: number;
}

type VisionModule = typeof import('@mediapipe/tasks-vision');
type VisionWasmFileset = Awaited<ReturnType<VisionModule['FilesetResolver']['forVisionTasks']>>;
type PoseLandmarkerInstance = import('@mediapipe/tasks-vision').PoseLandmarker;
type RawLandmark = { x: number; y: number; z: number; visibility?: number };

let cachedVisionModule: Promise<VisionModule> | null = null;
let cachedWasmFileset: Promise<VisionWasmFileset> | null = null;

function loadVisionModule(): Promise<VisionModule> {
  if (!cachedVisionModule) {
    cachedVisionModule = import('@mediapipe/tasks-vision');
  }
  return cachedVisionModule;
}

async function getWasmFileset(): Promise<VisionWasmFileset> {
  if (!cachedWasmFileset) {
    cachedWasmFileset = loadVisionModule().then((vision) =>
      vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL),
    );
    cachedWasmFileset.catch(() => {
      cachedWasmFileset = null;
    });
  }
  return cachedWasmFileset;
}

function safeConf(raw: number | undefined): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(1, raw));
}

function toClipVec(lm: RawLandmark): MocapJointSample {
  return {
    x: lm.x,
    y: -lm.y,
    z: -lm.z,
    confidence: safeConf(lm.visibility),
  };
}

function midSample(a: MocapJointSample, b: MocapJointSample): MocapJointSample {
  return {
    x: (a.x + b.x) * 0.5,
    y: (a.y + b.y) * 0.5,
    z: (a.z + b.z) * 0.5,
    confidence: Math.min(a.confidence, b.confidence),
  };
}

function to2DSample(lm: RawLandmark): MocapJoint2DSample {
  return {
    x: lm.x,
    y: lm.y,
    confidence: safeConf(lm.visibility),
  };
}

function mid2D(a: MocapJoint2DSample, b: MocapJoint2DSample): MocapJoint2DSample {
  return {
    x: (a.x + b.x) * 0.5,
    y: (a.y + b.y) * 0.5,
    confidence: Math.min(a.confidence, b.confidence),
  };
}

function normalizeVec3(v: Vec3Meters): Vec3Meters | undefined {
  const len = Math.hypot(v.x, v.y, v.z);
  if (!Number.isFinite(len) || len < 1e-6) return undefined;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function mapMediaPipeWorldLandmarks(
  world: RawLandmark[],
  norm2D?: RawLandmark[],
): {
  joints: Record<SkeletonJointId, MocapJointSample>;
  headForward?: Vec3Meters;
  overlay2D?: Partial<Record<SkeletonJointId, MocapJoint2DSample>>;
  rootImageOffset?: { x: number; y: number; scale?: number };
} {
  const hipL = toClipVec(world[23]);
  const hipR = toClipVec(world[24]);
  const pelvis = midSample(hipL, hipR);

  const shoulderL = toClipVec(world[11]);
  const shoulderR = toClipVec(world[12]);
  const chest = midSample(shoulderL, shoulderR);
  const spine = midSample(pelvis, chest);

  const earL = toClipVec(world[7]);
  const earR = toClipVec(world[8]);
  const nose = toClipVec(world[0]);
  const earsVisible = earL.confidence >= 0.25 && earR.confidence >= 0.25;
  const earMid = midSample(earL, earR);
  const head = earsVisible ? earMid : nose;

  let headForward: Vec3Meters | undefined;
  if (earsVisible && nose.confidence >= 0.35) {
    headForward = normalizeVec3({
      x: nose.x - earMid.x,
      y: nose.y - earMid.y,
      z: nose.z - earMid.z,
    });
  }

  const joints: Record<SkeletonJointId, MocapJointSample> = {
    pelvis,
    spine,
    chest,
    head,
    shoulderL,
    elbowL: toClipVec(world[13]),
    handL: toClipVec(world[15]),
    shoulderR,
    elbowR: toClipVec(world[14]),
    handR: toClipVec(world[16]),
    hipL,
    kneeL: toClipVec(world[25]),
    footL: toClipVec(world[27]),
    hipR,
    kneeR: toClipVec(world[26]),
    footR: toClipVec(world[28]),
  };

  let overlay2D: Partial<Record<SkeletonJointId, MocapJoint2DSample>> | undefined;
  let rootImageOffset: { x: number; y: number; scale?: number } | undefined;

  if (norm2D && norm2D.length >= 29) {
    const hL2 = to2DSample(norm2D[23]);
    const hR2 = to2DSample(norm2D[24]);
    const pelvis2 = mid2D(hL2, hR2);
    const sL2 = to2DSample(norm2D[11]);
    const sR2 = to2DSample(norm2D[12]);
    const chest2 = mid2D(sL2, sR2);
    const spine2 = mid2D(pelvis2, chest2);
    const eL2 = to2DSample(norm2D[7]);
    const eR2 = to2DSample(norm2D[8]);
    const nose2 = to2DSample(norm2D[0]);
    const head2 = eL2.confidence >= 0.25 && eR2.confidence >= 0.25 ? mid2D(eL2, eR2) : nose2;
    const footL2 = to2DSample(norm2D[27]);
    const footR2 = to2DSample(norm2D[28]);

    overlay2D = {
      pelvis: pelvis2,
      spine: spine2,
      chest: chest2,
      head: head2,
      shoulderL: sL2,
      elbowL: to2DSample(norm2D[13]),
      handL: to2DSample(norm2D[15]),
      shoulderR: sR2,
      elbowR: to2DSample(norm2D[14]),
      handR: to2DSample(norm2D[16]),
      hipL: hL2,
      kneeL: to2DSample(norm2D[25]),
      footL: footL2,
      hipR: hR2,
      kneeR: to2DSample(norm2D[26]),
      footR: footR2,
    };

    const lowestFootY = Math.max(footL2.y, footR2.y);
    const scale = Math.max(0, lowestFootY - pelvis2.y);
    rootImageOffset = {
      x: pelvis2.x,
      y: pelvis2.y,
      ...(scale > 0.02 ? { scale } : {}),
    };
  }

  return { joints, headForward, overlay2D, rootImageOffset };
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Análisis cancelado.', 'AbortError');
  }
}

async function yieldToEventLoop(): Promise<void> {
  if (typeof document !== 'undefined' && document.hidden) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    return;
  }
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(finish);
      setTimeout(finish, 50);
    } else {
      setTimeout(finish, 0);
    }
  });
}

export const MAX_INFERENCE_DIMENSION = 960;

export function computeStagingCanvasSize(
  videoWidth: number,
  videoHeight: number,
  maxDimension: number = MAX_INFERENCE_DIMENSION,
): { width: number; height: number } {
  if (
    !Number.isFinite(videoWidth) ||
    !Number.isFinite(videoHeight) ||
    videoWidth <= 0 ||
    videoHeight <= 0 ||
    !Number.isFinite(maxDimension) ||
    maxDimension < 2
  ) {
    throw new Error('Dimensiones de video inválidas para inferencia.');
  }

  const maxEven = Math.max(2, Math.floor(maxDimension / 2) * 2);
  const longest = Math.max(videoWidth, videoHeight);
  const scale = longest > maxDimension ? maxDimension / longest : 1;
  const toEven = (value: number) => Math.min(maxEven, Math.max(2, Math.round(value / 2) * 2));

  return {
    width: toEven(videoWidth * scale),
    height: toEven(videoHeight * scale),
  };
}

export function formatZeroDimensionsVideoError(fileName?: string): string {
  const label = fileName ? ` "${fileName}"` : '';
  return `No se pudo decodificar la pista de video${label} en este navegador (resolución detectada 0×0). Esto suele ocurrir con videos HEVC/H.265 (por ejemplo, .MOV o algunos .MP4 grabados en iPhone) o códecs no soportados. Exporta o convierte el archivo a MP4 (H.264) o WebM (o prueba en Safari si es un .MOV de iPhone).`;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

export function formatMediaPipeError(err: unknown, fileName?: string): Error {
  if (isAbortError(err)) {
    return err as Error;
  }
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (/roi->width\s*>\s*0|roi width and height must be > 0|zero dimensions/i.test(raw)) {
    return new Error(formatZeroDimensionsVideoError(fileName));
  }
  if (/webgl|gl_context|shader|texture/i.test(raw)) {
    return new Error(
      'Error de WebGL/GPU al procesar el video en este navegador. Prueba cambiando el Procesador a "CPU (WASM)".',
    );
  }
  if (/failed to fetch|network|cors|load.*wasm|404/i.test(raw)) {
    return new Error(
      'No se pudo descargar el modelo de MediaPipe desde la red. Verifica tu conexión a internet e inténtalo nuevamente.',
    );
  }
  return err instanceof Error ? err : new Error(raw || 'Ocurrió un error al analizar el video.');
}

function disposeVideo(video: HTMLVideoElement): void {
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
    // Ignore detach errors if the element was not mounted.
  }
}

function isVideoFrameReady(video: HTMLVideoElement): boolean {
  return video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0;
}

function createHiddenVideo(
  url: string,
  fileName?: string,
  signal?: AbortSignal,
): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    try {
      throwIfAborted(signal);
    } catch (err) {
      reject(err);
      return;
    }

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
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
    let zeroDimTimer: ReturnType<typeof setTimeout> | null = null;
    const hardTimer = setTimeout(() => {
      if (video.videoWidth <= 0 || video.videoHeight <= 0) {
        fail(new Error(formatZeroDimensionsVideoError(fileName)));
      } else {
        fail(
          new Error(
            'Tiempo de espera agotado al preparar el video para análisis. Prueba con MP4 (H.264) o WebM.',
          ),
        );
      }
    }, 15000);

    const cleanup = () => {
      clearTimeout(hardTimer);
      if (zeroDimTimer !== null) {
        clearTimeout(zeroDimTimer);
        zeroDimTimer = null;
      }
      video.removeEventListener('loadedmetadata', checkReady);
      video.removeEventListener('loadeddata', onDataAvailable);
      video.removeEventListener('canplay', onDataAvailable);
      video.removeEventListener('resize', checkReady);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };

    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      disposeVideo(video);
      reject(err);
    };

    const checkReady = () => {
      if (settled) return;
      if (isVideoFrameReady(video)) {
        settled = true;
        cleanup();
        video.width = video.videoWidth;
        video.height = video.videoHeight;
        resolve(video);
      }
    };

    const onDataAvailable = () => {
      if (settled) return;
      if (isVideoFrameReady(video)) {
        checkReady();
        return;
      }
      if (zeroDimTimer === null && (video.videoWidth <= 0 || video.videoHeight <= 0)) {
        zeroDimTimer = setTimeout(() => {
          if (settled) return;
          if (video.videoWidth <= 0 || video.videoHeight <= 0) {
            fail(new Error(formatZeroDimensionsVideoError(fileName)));
          } else {
            checkReady();
          }
        }, 800);
      }
    };

    const onError = () => {
      fail(new Error('No se pudo cargar el video para análisis. Prueba con MP4 (H.264) o WebM.'));
    };

    const onAbort = () => {
      fail(new DOMException('Análisis cancelado.', 'AbortError'));
    };

    video.addEventListener('loadedmetadata', checkReady);
    video.addEventListener('loadeddata', onDataAvailable);
    video.addEventListener('canplay', onDataAvailable);
    video.addEventListener('resize', checkReady);
    video.addEventListener('error', onError, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });
    video.src = url;
    video.load();
  });
}

function seekVideoTo(
  video: HTMLVideoElement,
  targetSec: number,
  signal?: AbortSignal,
): Promise<boolean> {
  const safeMaxSec =
    Number.isFinite(video.duration) && video.duration > 0
      ? video.duration > 0.05
        ? video.duration - 0.05
        : 0
      : targetSec;
  const clamped = Math.max(0, Math.min(safeMaxSec, targetSec));

  if (Math.abs(video.currentTime - clamped) < 1e-3 && isVideoFrameReady(video)) {
    return Promise.resolve(true);
  }

  return new Promise((resolve, reject) => {
    try {
      throwIfAborted(signal);
    } catch (err) {
      reject(err);
      return;
    }

    let settled = false;
    let readyWaitTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      clearTimeout(timer);
      if (readyWaitTimer !== null) {
        clearTimeout(readyWaitTimer);
        readyWaitTimer = null;
      }
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('loadeddata', onFrameReady);
      video.removeEventListener('canplay', onFrameReady);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };

    const finish = (ready: boolean) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(ready);
    };

    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onFrameReady = () => {
      if (isVideoFrameReady(video)) {
        finish(true);
      }
    };

    const onSeeked = () => {
      if (isVideoFrameReady(video)) {
        finish(true);
        return;
      }
      video.addEventListener('loadeddata', onFrameReady);
      video.addEventListener('canplay', onFrameReady);
      if (readyWaitTimer === null) {
        readyWaitTimer = setTimeout(() => {
          finish(isVideoFrameReady(video));
        }, 500);
      }
    };

    const onError = () => fail(new Error('Error decodificando un cuadro del video.'));
    const onAbort = () => fail(new DOMException('Análisis cancelado.', 'AbortError'));
    const timer = setTimeout(() => finish(isVideoFrameReady(video)), 4000);

    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });
    video.currentTime = clamped;
  });
}

async function createPoseLandmarker(
  model: MocapModelVariant,
  delegate: 'GPU' | 'CPU',
): Promise<PoseLandmarkerInstance> {
  const [vision, fileset] = await Promise.all([loadVisionModule(), getWasmFileset()]);
  return vision.PoseLandmarker.createFromOptions(fileset, {
    baseOptions: {
      modelAssetPath: MEDIAPIPE_MODEL_URLS[model],
      delegate,
    },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.45,
    minPosePresenceConfidence: 0.45,
    minTrackingConfidence: 0.45,
  });
}

/**
 * Extracts a MotionCaptureClip v1 from a local video URL using MediaPipe PoseLandmarker
 * loaded dynamically on demand from CDN. Always disposes the landmarker and video handle.
 */
export async function extractPoseClipFromVideo(
  options: ExtractVideoPoseOptions,
): Promise<ExtractVideoPoseResult> {
  const startedAt = performance.now();
  const safeFps = Math.max(5, Math.min(60, Math.round(options.fps)));
  const startSec = Math.max(0, options.trimStartSec);
  const endSec = Math.max(startSec, options.trimEndSec);

  const sampleTimes: number[] = [];
  const step = 1 / safeFps;
  for (let t = startSec; t <= endSec + 1e-6; t += step) {
    sampleTimes.push(Math.min(endSec, Number(t.toFixed(4))));
  }
  if (sampleTimes.length === 0) {
    sampleTimes.push(startSec);
  } else if (endSec - sampleTimes[sampleTimes.length - 1] > 0.02) {
    sampleTimes.push(Number(endSec.toFixed(4)));
  }

  options.onProgress?.({
    phase: 'loading-model',
    progress: 0,
    currentFrame: 0,
    totalFrames: sampleTimes.length,
    message: `Cargando modelo MediaPipe (${options.model})...`,
  });

  const video = await createHiddenVideo(options.videoUrl, options.fileName, options.signal);
  let landmarker: PoseLandmarkerInstance | null = null;
  let effectiveDelegate: 'GPU' | 'CPU' = options.delegate === 'cpu' ? 'CPU' : 'GPU';
  let didFallbackToCpu = false;

  try {
    throwIfAborted(options.signal);

    const sourceWidth = video.videoWidth;
    const sourceHeight = video.videoHeight;
    const staging = computeStagingCanvasSize(
      sourceWidth,
      sourceHeight,
      MAX_INFERENCE_DIMENSION,
    );
    const frameCanvas = document.createElement('canvas');
    frameCanvas.width = staging.width;
    frameCanvas.height = staging.height;
    const frameCtx = frameCanvas.getContext('2d');
    if (!frameCtx) {
      throw new Error('No se pudo inicializar el lienzo 2D para extraer cuadros del video.');
    }

    if (options.delegate === 'auto') {
      try {
        landmarker = await createPoseLandmarker(options.model, 'GPU');
        effectiveDelegate = 'GPU';
      } catch (gpuErr) {
        if (isAbortError(gpuErr)) throw gpuErr;
        try {
          landmarker = await createPoseLandmarker(options.model, 'CPU');
          effectiveDelegate = 'CPU';
          didFallbackToCpu = true;
        } catch (cpuErr) {
          throw formatMediaPipeError(cpuErr, options.fileName);
        }
      }
    } else {
      try {
        landmarker = await createPoseLandmarker(options.model, effectiveDelegate);
      } catch (err) {
        throw formatMediaPipeError(err, options.fileName);
      }
    }

    const frames: MotionCaptureFrame[] = [];
    let droppedFrames = 0;
    let prevTsMs = -1;

    for (let i = 0; i < sampleTimes.length; i++) {
      throwIfAborted(options.signal);
      const t = sampleTimes[i];
      const ready = await seekVideoTo(video, t, options.signal);
      throwIfAborted(options.signal);

      if (!ready) {
        droppedFrames++;
        options.onProgress?.({
          phase: 'analyzing',
          progress: (i + 1) / sampleTimes.length,
          currentFrame: i + 1,
          totalFrames: sampleTimes.length,
          effectiveDelegate,
          message: `Analizando cuadro ${i + 1} / ${sampleTimes.length} (${effectiveDelegate})`,
        });
        await yieldToEventLoop();
        continue;
      }

      frameCtx.clearRect(0, 0, frameCanvas.width, frameCanvas.height);
      frameCtx.drawImage(video, 0, 0, frameCanvas.width, frameCanvas.height);

      const relSec = Math.max(0, Number((t - startSec).toFixed(4)));
      const tsMs = Math.max(Math.round(relSec * 1000), prevTsMs + 1);
      prevTsMs = tsMs;

      let result;
      try {
        result = landmarker.detectForVideo(frameCanvas, tsMs);
      } catch (err) {
        if (isAbortError(err)) throw err;
        if (options.delegate === 'auto' && effectiveDelegate === 'GPU' && !didFallbackToCpu) {
          didFallbackToCpu = true;
          try {
            landmarker.close();
          } catch {
            // Ignore close errors before recreating the CPU landmarker.
          }
          landmarker = null;
          options.onProgress?.({
            phase: 'loading-model',
            progress: i / sampleTimes.length,
            currentFrame: i,
            totalFrames: sampleTimes.length,
            effectiveDelegate: 'CPU',
            message: 'WebGL falló en este equipo. Cambiando a CPU (WASM)...',
          });
          try {
            landmarker = await createPoseLandmarker(options.model, 'CPU');
            effectiveDelegate = 'CPU';
            result = landmarker.detectForVideo(frameCanvas, tsMs);
          } catch (retryErr) {
            throw formatMediaPipeError(retryErr, options.fileName);
          }
        } else {
          throw formatMediaPipeError(err, options.fileName);
        }
      }

      const world = result.worldLandmarks?.[0];
      if (world && world.length >= 29) {
        const mapped = mapMediaPipeWorldLandmarks(world, result.landmarks?.[0]);
        frames.push({
          timeSec: relSec,
          joints: mapped.joints,
          ...(mapped.headForward ? { headForward: mapped.headForward } : {}),
          ...(mapped.overlay2D ? { overlay2D: mapped.overlay2D } : {}),
          ...(mapped.rootImageOffset ? { rootImageOffset: mapped.rootImageOffset } : {}),
        });
      } else {
        droppedFrames++;
      }

      options.onProgress?.({
        phase: 'analyzing',
        progress: (i + 1) / sampleTimes.length,
        currentFrame: i + 1,
        totalFrames: sampleTimes.length,
        effectiveDelegate,
        message: `Analizando cuadro ${i + 1} / ${sampleTimes.length} (${effectiveDelegate})`,
      });

      await yieldToEventLoop();
    }

    if (frames.length === 0) {
      throw new Error(
        'No se detectó ningún bailarín en el tramo seleccionado. Verifica iluminación, encuadre de cuerpo completo o prueba con el modelo Heavy.',
      );
    }

    const durationSec = Number(
      Math.max(endSec - startSec, frames[frames.length - 1]?.timeSec ?? 0).toFixed(4),
    );

    const clip: MotionCaptureClip = {
      schemaVersion: 1,
      coordinateSystem: 'y-up-rh-meters',
      isWorldGrounded: false,
      fps: safeFps,
      durationSec,
      source: 'mediapipe-web',
      sourceMedia: {
        ...(options.fileName ? { fileName: options.fileName } : {}),
        trimStartSec: Number(startSec.toFixed(3)),
        trimEndSec: Number(endSec.toFixed(3)),
        ...(sourceWidth > 0 ? { videoWidth: sourceWidth } : {}),
        ...(sourceHeight > 0 ? { videoHeight: sourceHeight } : {}),
      },
      frames,
    };

    return {
      clip,
      droppedFrames,
      effectiveDelegate,
      elapsedMs: Math.round(performance.now() - startedAt),
    };
  } finally {
    try {
      landmarker?.close();
    } catch {
      // Ignore double-close errors during cancellation cleanup.
    }
    disposeVideo(video);
  }
}
