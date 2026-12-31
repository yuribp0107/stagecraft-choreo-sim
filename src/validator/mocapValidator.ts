import type { SkeletonJointId, Vec3Meters } from '../types/choreography.ts';
import type {
  MocapJoint2DSample,
  MocapJointSample,
  MocapRootImageOffset,
  MocapSourceKind,
  MocapSourceMedia,
  MocapStageRoot2D,
  MocapValidationResult,
  MotionCaptureClip,
  MotionCaptureFrame,
} from '../types/mocap.ts';

const VALID_SOURCES = new Set<MocapSourceKind>([
  'mediapipe-web',
  'gvhmr',
  'flowhmr',
  'smpl-json',
  'external-json',
]);

const REQUIRED_JOINTS: ReadonlyArray<SkeletonJointId> = [
  'pelvis',
  'spine',
  'chest',
  'head',
  'shoulderL',
  'elbowL',
  'handL',
  'shoulderR',
  'elbowR',
  'handR',
  'hipL',
  'kneeL',
  'footL',
  'hipR',
  'kneeR',
  'footR',
];

const JOINT_SET = new Set<string>(REQUIRED_JOINTS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function validateVec3(raw: unknown, path: string, errors: string[]): Vec3Meters | undefined {
  if (
    !isRecord(raw) ||
    !isFiniteNumber(raw.x) ||
    !isFiniteNumber(raw.y) ||
    !isFiniteNumber(raw.z)
  ) {
    errors.push(`${path} must be an object with finite numeric x, y, z.`);
    return undefined;
  }
  return { x: raw.x, y: raw.y, z: raw.z };
}

function validateJointSample(
  raw: unknown,
  path: string,
  errors: string[],
): MocapJointSample | undefined {
  if (!isRecord(raw)) {
    errors.push(`${path} must be an object.`);
    return undefined;
  }
  if (!isFiniteNumber(raw.x) || !isFiniteNumber(raw.y) || !isFiniteNumber(raw.z)) {
    errors.push(`${path} must have finite numeric x, y, z.`);
    return undefined;
  }
  if (!isFiniteNumber(raw.confidence) || raw.confidence < 0 || raw.confidence > 1) {
    errors.push(`${path}.confidence must be a finite number in [0, 1].`);
    return undefined;
  }
  return {
    x: raw.x,
    y: raw.y,
    z: raw.z,
    confidence: raw.confidence,
  };
}

function validateSourceMedia(
  raw: unknown,
  errors: string[],
): MocapSourceMedia | undefined {
  if (!isRecord(raw)) {
    errors.push('sourceMedia must be an object when provided.');
    return undefined;
  }
  const out: MocapSourceMedia = {};
  if (raw.fileName !== undefined) {
    if (!isNonEmptyString(raw.fileName)) {
      errors.push('sourceMedia.fileName must be a non-empty string when provided.');
    } else {
      out.fileName = raw.fileName;
    }
  }
  for (const key of ['trimStartSec', 'trimEndSec', 'videoWidth', 'videoHeight'] as const) {
    if (raw[key] !== undefined) {
      if (!isFiniteNumber(raw[key]) || raw[key] < 0) {
        errors.push(`sourceMedia.${key} must be a non-negative finite number when provided.`);
      } else {
        out[key] = raw[key];
      }
    }
  }
  return out;
}

/**
 * Pure validator for MotionCaptureClip v1 payloads from MediaPipe Web or external GPU pipelines.
 */
export function validateMotionCaptureClip(input: unknown): MocapValidationResult {
  const errors: string[] = [];

  if (!isRecord(input)) {
    return { ok: false, errors: ['Motion capture clip root must be a JSON object.'] };
  }

  if (input.schemaVersion !== 1) {
    errors.push(`Unsupported schemaVersion: expected 1, received ${String(input.schemaVersion)}.`);
  }

  if (input.coordinateSystem !== 'y-up-rh-meters') {
    errors.push(
      `Unsupported coordinateSystem: expected "y-up-rh-meters", received ${String(input.coordinateSystem)}.`,
    );
  }

  if (typeof input.isWorldGrounded !== 'boolean') {
    errors.push('Clip "isWorldGrounded" must be a boolean.');
  }

  if (!isFiniteNumber(input.fps) || input.fps <= 0 || input.fps > 240) {
    errors.push('Clip "fps" must be a finite number in (0, 240].');
  }

  if (!isFiniteNumber(input.durationSec) || input.durationSec < 0) {
    errors.push('Clip "durationSec" must be a non-negative finite number.');
  }

  if (typeof input.source !== 'string' || !VALID_SOURCES.has(input.source as MocapSourceKind)) {
    errors.push(
      'Clip "source" must be one of: mediapipe-web, gvhmr, flowhmr, smpl-json, external-json.',
    );
  }

  let sourceMedia: MocapSourceMedia | undefined;
  if (input.sourceMedia !== undefined) {
    sourceMedia = validateSourceMedia(input.sourceMedia, errors);
  }

  if (input.subjectId !== undefined && !isNonEmptyString(input.subjectId)) {
    errors.push('Clip "subjectId" must be a non-empty string when provided.');
  }

  const frames: MotionCaptureFrame[] = [];
  if (!Array.isArray(input.frames) || input.frames.length === 0) {
    errors.push('Clip "frames" must be a non-empty array.');
  } else {
    input.frames.forEach((rawFrame, idx) => {
      const fPath = `frames[${idx}]`;
      if (!isRecord(rawFrame)) {
        errors.push(`${fPath} must be an object.`);
        return;
      }

      if (!isFiniteNumber(rawFrame.timeSec) || rawFrame.timeSec < 0) {
        errors.push(`${fPath}.timeSec must be a non-negative finite number.`);
      }

      const joints = {} as Record<SkeletonJointId, MocapJointSample>;
      let jointsValid = true;
      if (!isRecord(rawFrame.joints)) {
        errors.push(`${fPath}.joints must be an object with all 16 SkeletonJointId keys.`);
        jointsValid = false;
      } else {
        for (const jointId of REQUIRED_JOINTS) {
          if (!(jointId in rawFrame.joints)) {
            errors.push(`${fPath}.joints.${jointId} is required.`);
            jointsValid = false;
            continue;
          }
          const sample = validateJointSample(
            rawFrame.joints[jointId],
            `${fPath}.joints.${jointId}`,
            errors,
          );
          if (!sample) jointsValid = false;
          else joints[jointId] = sample;
        }
      }

      let headForward: Vec3Meters | undefined;
      if (rawFrame.headForward !== undefined) {
        headForward = validateVec3(rawFrame.headForward, `${fPath}.headForward`, errors);
      }

      let rootImageOffset: MocapRootImageOffset | undefined;
      if (rawFrame.rootImageOffset !== undefined) {
        if (
          !isRecord(rawFrame.rootImageOffset) ||
          !isFiniteNumber(rawFrame.rootImageOffset.x) ||
          !isFiniteNumber(rawFrame.rootImageOffset.y) ||
          (rawFrame.rootImageOffset.scale !== undefined &&
            !isFiniteNumber(rawFrame.rootImageOffset.scale))
        ) {
          errors.push(`${fPath}.rootImageOffset must have finite x, y (and optional scale).`);
        } else {
          rootImageOffset = {
            x: rawFrame.rootImageOffset.x,
            y: rawFrame.rootImageOffset.y,
            ...(isFiniteNumber(rawFrame.rootImageOffset.scale)
              ? { scale: rawFrame.rootImageOffset.scale }
              : {}),
          };
        }
      }

      let overlay2D: Partial<Record<SkeletonJointId, MocapJoint2DSample>> | undefined;
      if (rawFrame.overlay2D !== undefined) {
        if (!isRecord(rawFrame.overlay2D)) {
          errors.push(`${fPath}.overlay2D must be an object when provided.`);
        } else {
          overlay2D = {};
          for (const [key, val] of Object.entries(rawFrame.overlay2D)) {
            if (!JOINT_SET.has(key)) continue;
            if (
              !isRecord(val) ||
              !isFiniteNumber(val.x) ||
              !isFiniteNumber(val.y) ||
              !isFiniteNumber(val.confidence) ||
              val.confidence < 0 ||
              val.confidence > 1
            ) {
              errors.push(
                `${fPath}.overlay2D.${key} must have finite x, y and confidence in [0, 1].`,
              );
              continue;
            }
            overlay2D[key as SkeletonJointId] = {
              x: val.x,
              y: val.y,
              confidence: val.confidence,
            };
          }
        }
      }

      let stageRoot2D: MocapStageRoot2D | undefined;
      if (rawFrame.stageRoot2D !== undefined) {
        if (
          !isRecord(rawFrame.stageRoot2D) ||
          !isFiniteNumber(rawFrame.stageRoot2D.x) ||
          !isFiniteNumber(rawFrame.stageRoot2D.y) ||
          (rawFrame.stageRoot2D.facingDeg !== undefined &&
            !isFiniteNumber(rawFrame.stageRoot2D.facingDeg))
        ) {
          errors.push(`${fPath}.stageRoot2D must have finite x, y (and optional facingDeg).`);
        } else {
          stageRoot2D = {
            x: rawFrame.stageRoot2D.x,
            y: rawFrame.stageRoot2D.y,
            ...(isFiniteNumber(rawFrame.stageRoot2D.facingDeg)
              ? { facingDeg: rawFrame.stageRoot2D.facingDeg }
              : {}),
          };
        }
      }

      if (isFiniteNumber(rawFrame.timeSec) && rawFrame.timeSec >= 0 && jointsValid) {
        frames.push({
          timeSec: rawFrame.timeSec,
          joints,
          ...(headForward ? { headForward } : {}),
          ...(rootImageOffset ? { rootImageOffset } : {}),
          ...(overlay2D ? { overlay2D } : {}),
          ...(stageRoot2D ? { stageRoot2D } : {}),
        });
      }
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  frames.sort((a, b) => a.timeSec - b.timeSec);

  const clip: MotionCaptureClip = {
    schemaVersion: 1,
    coordinateSystem: 'y-up-rh-meters',
    isWorldGrounded: input.isWorldGrounded as boolean,
    fps: input.fps as number,
    durationSec: input.durationSec as number,
    source: input.source as MocapSourceKind,
    ...(sourceMedia ? { sourceMedia } : {}),
    ...(isNonEmptyString(input.subjectId) ? { subjectId: input.subjectId } : {}),
    frames,
  };

  return { ok: true, clip };
}

/**
 * Parses a raw JSON string and validates it as a MotionCaptureClip v1 payload.
 */
export function parseMotionCaptureClipJson(raw: string): MocapValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return {
      ok: false,
      errors: [
        `Invalid JSON syntax: ${err instanceof Error ? err.message : 'Unable to parse input.'}`,
      ],
    };
  }
  return validateMotionCaptureClip(parsed);
}
