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

function createHiddenVideo(url: string, signal?: AbortSignal): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    throwIfAborted(signal);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.src = url;

    const cleanup = () => {
      video.removeEventListener('loadeddata', onLoaded);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };

    const onLoaded = () => {
      cleanup();
      resolve(video);
    };
    const onError = () => {
      cleanup();
      reject(new Error('No se pudo cargar el video para análisis. Prueba con MP4 (H.264) o WebM.'));
    };
    const onAbort = () => {
      cleanup();
      reject(new DOMException('Análisis cancelado.', 'AbortError'));
    };

    video.addEventListener('loadeddata', onLoaded, { once: true });
    video.addEventListener('error', onError, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });
    video.load();
  });
}

function seekVideoTo(
  video: HTMLVideoElement,
  targetSec: number,
  signal?: AbortSignal,
): Promise<void> {
  const duration = Number.isFinite(video.duration) ? video.duration : targetSec;
  const clamped = Math.max(0, Math.min(Math.max(0, duration - 0.001), targetSec));

  if (Math.abs(video.currentTime - clamped) < 1e-3 && video.readyState >= 2) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    throwIfAborted(signal);
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
      resolve();
    };

    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
      reject(err);
    };

    const onSeeked = () => finish();
    const onError = () => fail(new Error('Error decodificando un cuadro del video.'));
    const onAbort = () => fail(new DOMException('Análisis cancelado.', 'AbortError'));
    const timer = setTimeout(finish, 5000);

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

  const video = await createHiddenVideo(options.videoUrl, options.signal);
  let landmarker: PoseLandmarkerInstance | null = null;
  let effectiveDelegate: 'GPU' | 'CPU' = options.delegate === 'cpu' ? 'CPU' : 'GPU';

  try {
    throwIfAborted(options.signal);

    if (options.delegate === 'auto') {
      try {
        landmarker = await createPoseLandmarker(options.model, 'GPU');
        effectiveDelegate = 'GPU';
      } catch {
        landmarker = await createPoseLandmarker(options.model, 'CPU');
        effectiveDelegate = 'CPU';
      }
    } else {
      landmarker = await createPoseLandmarker(options.model, effectiveDelegate);
    }

    const frames: MotionCaptureFrame[] = [];
    let droppedFrames = 0;
    let prevTsMs = -1;

    for (let i = 0; i < sampleTimes.length; i++) {
      throwIfAborted(options.signal);
      const t = sampleTimes[i];
      await seekVideoTo(video, t, options.signal);
      throwIfAborted(options.signal);

      const relSec = Math.max(0, Number((t - startSec).toFixed(4)));
      const tsMs = Math.max(Math.round(relSec * 1000), prevTsMs + 1);
      prevTsMs = tsMs;

      let result;
      try {
        result = landmarker.detectForVideo(video, tsMs);
      } catch (err) {
        if (options.delegate === 'auto' && effectiveDelegate === 'GPU' && i === 0) {
          landmarker.close();
          options.onProgress?.({
            phase: 'loading-model',
            progress: 0,
            currentFrame: 0,
            totalFrames: sampleTimes.length,
            effectiveDelegate: 'CPU',
            message: 'WebGL falló en este equipo. Cambiando a CPU (WASM)...',
          });
          landmarker = await createPoseLandmarker(options.model, 'CPU');
          effectiveDelegate = 'CPU';
          result = landmarker.detectForVideo(video, tsMs);
        } else {
          throw err;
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
        ...(video.videoWidth > 0 ? { videoWidth: video.videoWidth } : {}),
        ...(video.videoHeight > 0 ? { videoHeight: video.videoHeight } : {}),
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
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
}
