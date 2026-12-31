import type {
  AudioConfig,
  BezierControlPoint,
  BodyPose,
  BodyPoseKeyframe,
  ChoreographyProject,
  DanceStepClip,
  DanceStepPresetId,
  EasingType,
  Keyframe,
  Performer,
  PerformerPose,
  SchemaValidationResult,
  StageConfig,
  Vec3Meters,
} from '../types/choreography.ts';

const VALID_EASINGS = new Set<EasingType>(['linear', 'easeInOutQuad', 'easeInOutCubic']);
const VALID_STEP_PRESETS = new Set<DanceStepPresetId>([
  'basic-groove',
  'side-step',
  'box-step',
  'spin-turn',
  'jump-pop',
  'arm-wave',
  'walk-stride',
  'vogue-hit',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function validateVec3(raw: unknown, path: string, errors: string[]): Vec3Meters | null {
  if (!isRecord(raw) || !isFiniteNumber(raw.x) || !isFiniteNumber(raw.y) || !isFiniteNumber(raw.z)) {
    errors.push(`${path} must be an object with finite numeric x, y, z.`);
    return null;
  }
  return { x: raw.x, y: raw.y, z: raw.z };
}

function validateBodyPose(raw: unknown, path: string, errors: string[]): BodyPose | undefined {
  if (!isRecord(raw)) {
    errors.push(`${path} must be an object.`);
    return undefined;
  }

  const pelvisOffset = validateVec3(raw.pelvisOffset, `${path}.pelvisOffset`, errors);
  const handL = validateVec3(raw.handL, `${path}.handL`, errors);
  const handR = validateVec3(raw.handR, `${path}.handR`, errors);
  const footL = validateVec3(raw.footL, `${path}.footL`, errors);
  const footR = validateVec3(raw.footR, `${path}.footR`, errors);

  if (footL && footL.y < -0.05) {
    errors.push(`${path}.footL.y must be >= -0.05.`);
  }
  if (footR && footR.y < -0.05) {
    errors.push(`${path}.footR.y must be >= -0.05.`);
  }

  const requiredAngles: ReadonlyArray<
    'torsoTiltDeg' | 'torsoLeanDeg' | 'torsoTwistDeg' | 'headTiltDeg' | 'headTurnDeg' | 'rootYawDeg'
  > = [
    'torsoTiltDeg',
    'torsoLeanDeg',
    'torsoTwistDeg',
    'headTiltDeg',
    'headTurnDeg',
    'rootYawDeg',
  ];
  for (const key of requiredAngles) {
    if (!isFiniteNumber(raw[key])) {
      errors.push(`${path}.${key} must be a finite number.`);
    }
  }

  const optionalPoles: ReadonlyArray<'elbowPoleL' | 'elbowPoleR' | 'kneePoleL' | 'kneePoleR'> = [
    'elbowPoleL',
    'elbowPoleR',
    'kneePoleL',
    'kneePoleR',
  ];
  for (const key of optionalPoles) {
    if (raw[key] !== undefined && !isFiniteNumber(raw[key])) {
      errors.push(`${path}.${key} must be a finite number when provided.`);
    }
  }

  if (raw.presetName !== undefined && !isNonEmptyString(raw.presetName)) {
    errors.push(`${path}.presetName must be a non-empty string when provided.`);
  }

  if (
    !pelvisOffset ||
    !handL ||
    !handR ||
    !footL ||
    !footR ||
    !isFiniteNumber(raw.torsoTiltDeg) ||
    !isFiniteNumber(raw.torsoLeanDeg) ||
    !isFiniteNumber(raw.torsoTwistDeg) ||
    !isFiniteNumber(raw.headTiltDeg) ||
    !isFiniteNumber(raw.headTurnDeg) ||
    !isFiniteNumber(raw.rootYawDeg)
  ) {
    return undefined;
  }

  const validated: BodyPose = {
    pelvisOffset,
    torsoTiltDeg: raw.torsoTiltDeg,
    torsoLeanDeg: raw.torsoLeanDeg,
    torsoTwistDeg: raw.torsoTwistDeg,
    headTiltDeg: raw.headTiltDeg,
    headTurnDeg: raw.headTurnDeg,
    rootYawDeg: raw.rootYawDeg,
    handL,
    handR,
    footL,
    footR,
    ...(isFiniteNumber(raw.elbowPoleL) ? { elbowPoleL: raw.elbowPoleL } : {}),
    ...(isFiniteNumber(raw.elbowPoleR) ? { elbowPoleR: raw.elbowPoleR } : {}),
    ...(isFiniteNumber(raw.kneePoleL) ? { kneePoleL: raw.kneePoleL } : {}),
    ...(isFiniteNumber(raw.kneePoleR) ? { kneePoleR: raw.kneePoleR } : {}),
    ...(isNonEmptyString(raw.presetName) ? { presetName: raw.presetName } : {}),
  };

  return validated;
}

export function validateChoreographyProject(input: unknown): SchemaValidationResult {
  const errors: string[] = [];

  if (!isRecord(input)) {
    return { ok: false, errors: ['Project root must be a JSON object.'] };
  }

  if (input.schemaVersion !== 1) {
    errors.push(`Unsupported schemaVersion: expected 1, received ${String(input.schemaVersion)}.`);
  }

  if (!isNonEmptyString(input.id)) {
    errors.push('Project "id" must be a non-empty string.');
  }

  if (!isNonEmptyString(input.name)) {
    errors.push('Project "name" must be a non-empty string.');
  }

  // Stage validation
  let stage: StageConfig | null = null;
  if (!isRecord(input.stage)) {
    errors.push('Project "stage" must be an object.');
  } else {
    const s = input.stage;
    if (!isFiniteNumber(s.widthMeters) || s.widthMeters <= 0 || s.widthMeters > 100) {
      errors.push('stage.widthMeters must be a finite number in (0, 100].');
    }
    if (!isFiniteNumber(s.depthMeters) || s.depthMeters <= 0 || s.depthMeters > 100) {
      errors.push('stage.depthMeters must be a finite number in (0, 100].');
    }
    if (!isFiniteNumber(s.gridStepMeters) || s.gridStepMeters <= 0) {
      errors.push('stage.gridStepMeters must be a positive finite number.');
    }
    if (!isFiniteNumber(s.maxSafeSpeedMs) || s.maxSafeSpeedMs <= 0 || s.maxSafeSpeedMs > 25) {
      errors.push('stage.maxSafeSpeedMs must be a finite number in (0, 25].');
    }
    if (
      !isFiniteNumber(s.defaultPerformerRadiusM) ||
      s.defaultPerformerRadiusM <= 0 ||
      s.defaultPerformerRadiusM > 5
    ) {
      errors.push('stage.defaultPerformerRadiusM must be a finite number in (0, 5].');
    }
    if (
      isFiniteNumber(s.widthMeters) &&
      isFiniteNumber(s.depthMeters) &&
      isFiniteNumber(s.gridStepMeters) &&
      isFiniteNumber(s.maxSafeSpeedMs) &&
      isFiniteNumber(s.defaultPerformerRadiusM)
    ) {
      stage = {
        widthMeters: s.widthMeters,
        depthMeters: s.depthMeters,
        gridStepMeters: s.gridStepMeters,
        maxSafeSpeedMs: s.maxSafeSpeedMs,
        defaultPerformerRadiusM: s.defaultPerformerRadiusM,
      };
    }
  }

  // Audio validation
  let audio: AudioConfig | null = null;
  if (!isRecord(input.audio)) {
    errors.push('Project "audio" must be an object.');
  } else {
    const a = input.audio;
    if (!isFiniteNumber(a.bpm) || a.bpm < 20 || a.bpm > 300) {
      errors.push('audio.bpm must be a finite number in [20, 300].');
    }
    if (!isFiniteNumber(a.offsetSec)) {
      errors.push('audio.offsetSec must be a finite number.');
    }
    if (!isFiniteNumber(a.countsPerPhrase) || a.countsPerPhrase <= 0) {
      errors.push('audio.countsPerPhrase must be a positive finite number.');
    }
    if (typeof a.loopEnabled !== 'boolean') {
      errors.push('audio.loopEnabled must be a boolean.');
    }
    if (!isFiniteNumber(a.loopStartSec) || a.loopStartSec < 0) {
      errors.push('audio.loopStartSec must be a non-negative finite number.');
    }
    if (!isFiniteNumber(a.loopEndSec) || a.loopEndSec < 0) {
      errors.push('audio.loopEndSec must be a non-negative finite number.');
    }
    if (
      isFiniteNumber(a.bpm) &&
      isFiniteNumber(a.offsetSec) &&
      isFiniteNumber(a.countsPerPhrase) &&
      typeof a.loopEnabled === 'boolean' &&
      isFiniteNumber(a.loopStartSec) &&
      isFiniteNumber(a.loopEndSec)
    ) {
      audio = {
        bpm: a.bpm,
        offsetSec: a.offsetSec,
        countsPerPhrase: a.countsPerPhrase,
        loopEnabled: a.loopEnabled,
        loopStartSec: a.loopStartSec,
        loopEndSec: Math.max(a.loopStartSec, a.loopEndSec),
        ...(isNonEmptyString(a.fileName) ? { fileName: a.fileName } : {}),
        ...(isFiniteNumber(a.durationSec) && a.durationSec >= 0
          ? { durationSec: a.durationSec }
          : {}),
      };
    }
  }

  // Performers validation
  const performers: Performer[] = [];
  const performerIds = new Set<string>();
  if (!Array.isArray(input.performers) || input.performers.length === 0) {
    errors.push('Project "performers" must be a non-empty array.');
  } else {
    input.performers.forEach((entry, idx) => {
      if (!isRecord(entry)) {
        errors.push(`performers[${idx}] must be an object.`);
        return;
      }
      if (!isNonEmptyString(entry.id)) {
        errors.push(`performers[${idx}].id must be a non-empty string.`);
      } else if (performerIds.has(entry.id)) {
        errors.push(`Duplicate performer id "${entry.id}".`);
      } else {
        performerIds.add(entry.id);
      }
      if (!isNonEmptyString(entry.name)) {
        errors.push(`performers[${idx}].name must be a non-empty string.`);
      }
      if (!isNonEmptyString(entry.label)) {
        errors.push(`performers[${idx}].label must be a non-empty string.`);
      }
      if (!isNonEmptyString(entry.color) || !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(entry.color)) {
        errors.push(`performers[${idx}].color must be a valid hex color (e.g. #22D3EE).`);
      }
      if (!isFiniteNumber(entry.radiusMeters) || entry.radiusMeters <= 0 || entry.radiusMeters > 5) {
        errors.push(`performers[${idx}].radiusMeters must be a finite number in (0, 5].`);
      }

      if (
        isNonEmptyString(entry.id) &&
        isNonEmptyString(entry.name) &&
        isNonEmptyString(entry.label) &&
        isNonEmptyString(entry.color) &&
        isFiniteNumber(entry.radiusMeters)
      ) {
        performers.push({
          id: entry.id,
          name: entry.name,
          label: entry.label,
          color: entry.color,
          radiusMeters: entry.radiusMeters,
        });
      }
    });
  }

  // Keyframes validation
  const keyframes: Keyframe[] = [];
  const keyframeIds = new Set<string>();
  if (!Array.isArray(input.keyframes) || input.keyframes.length === 0) {
    errors.push('Project "keyframes" must be a non-empty array.');
  } else {
    let prevTime = -Infinity;
    input.keyframes.forEach((entry, idx) => {
      if (!isRecord(entry)) {
        errors.push(`keyframes[${idx}] must be an object.`);
        return;
      }
      if (!isNonEmptyString(entry.id)) {
        errors.push(`keyframes[${idx}].id must be a non-empty string.`);
      } else if (keyframeIds.has(entry.id)) {
        errors.push(`Duplicate keyframe id "${entry.id}".`);
      } else {
        keyframeIds.add(entry.id);
      }
      if (!isNonEmptyString(entry.name)) {
        errors.push(`keyframes[${idx}].name must be a non-empty string.`);
      }
      if (!isFiniteNumber(entry.timeSec) || entry.timeSec < 0) {
        errors.push(`keyframes[${idx}].timeSec must be a non-negative finite number.`);
      } else {
        if (entry.timeSec < prevTime) {
          errors.push(`keyframes[${idx}].timeSec (${entry.timeSec}) must be sorted ascending.`);
        }
        prevTime = entry.timeSec;
      }
      if (typeof entry.easing !== 'string' || !VALID_EASINGS.has(entry.easing as EasingType)) {
        errors.push(
          `keyframes[${idx}].easing must be one of: linear, easeInOutQuad, easeInOutCubic.`,
        );
      }

      const poses: Record<string, PerformerPose> = {};
      if (!isRecord(entry.poses)) {
        errors.push(`keyframes[${idx}].poses must be an object.`);
      } else {
        for (const [pid, rawPose] of Object.entries(entry.poses)) {
          if (!isRecord(rawPose)) {
            errors.push(`keyframes[${idx}].poses["${pid}"] must be an object.`);
            continue;
          }
          if (!isFiniteNumber(rawPose.x) || !isFiniteNumber(rawPose.y)) {
            errors.push(`keyframes[${idx}].poses["${pid}"] x and y must be finite numbers.`);
            continue;
          }
          if (!isFiniteNumber(rawPose.facingDeg)) {
            errors.push(`keyframes[${idx}].poses["${pid}"].facingDeg must be a finite number.`);
            continue;
          }
          let cp: BezierControlPoint | undefined;
          if (rawPose.controlPoint !== undefined) {
            if (
              !isRecord(rawPose.controlPoint) ||
              !isFiniteNumber(rawPose.controlPoint.x) ||
              !isFiniteNumber(rawPose.controlPoint.y)
            ) {
              errors.push(
                `keyframes[${idx}].poses["${pid}"].controlPoint must have finite x and y.`,
              );
              continue;
            }
            cp = { x: rawPose.controlPoint.x, y: rawPose.controlPoint.y };
          }
          let bodyPose: BodyPose | undefined;
          if (rawPose.bodyPose !== undefined) {
            bodyPose = validateBodyPose(
              rawPose.bodyPose,
              `keyframes[${idx}].poses["${pid}"].bodyPose`,
              errors,
            );
          }
          poses[pid] = {
            x: rawPose.x,
            y: rawPose.y,
            facingDeg: rawPose.facingDeg,
            ...(cp ? { controlPoint: cp } : {}),
            ...(bodyPose ? { bodyPose } : {}),
          };
        }
      }

      if (
        isNonEmptyString(entry.id) &&
        isNonEmptyString(entry.name) &&
        isFiniteNumber(entry.timeSec) &&
        typeof entry.easing === 'string' &&
        VALID_EASINGS.has(entry.easing as EasingType)
      ) {
        keyframes.push({
          id: entry.id,
          name: entry.name,
          timeSec: entry.timeSec,
          easing: entry.easing as EasingType,
          poses,
        });
      }
    });
  }

  // Optional poseTracks validation (sorts each performer's track ascending)
  let poseTracks: Record<string, BodyPoseKeyframe[]> | undefined;
  if (input.poseTracks !== undefined) {
    if (!isRecord(input.poseTracks)) {
      errors.push('Project "poseTracks" must be an object mapping performer id to pose arrays.');
    } else {
      poseTracks = {};
      for (const [pid, rawList] of Object.entries(input.poseTracks)) {
        if (!Array.isArray(rawList)) {
          errors.push(`poseTracks["${pid}"] must be an array.`);
          continue;
        }
        const items: BodyPoseKeyframe[] = [];
        const poseIds = new Set<string>();
        rawList.forEach((rawItem, idx) => {
          const itemPath = `poseTracks["${pid}"][${idx}]`;
          if (!isRecord(rawItem)) {
            errors.push(`${itemPath} must be an object.`);
            return;
          }
          if (!isNonEmptyString(rawItem.id)) {
            errors.push(`${itemPath}.id must be a non-empty string.`);
          } else if (poseIds.has(rawItem.id)) {
            errors.push(`Duplicate pose keyframe id "${rawItem.id}" in poseTracks["${pid}"].`);
          } else {
            poseIds.add(rawItem.id);
          }
          if (!isFiniteNumber(rawItem.timeSec) || rawItem.timeSec < 0) {
            errors.push(`${itemPath}.timeSec must be a non-negative finite number.`);
          }
          if (
            typeof rawItem.easing !== 'string' ||
            !VALID_EASINGS.has(rawItem.easing as EasingType)
          ) {
            errors.push(
              `${itemPath}.easing must be one of: linear, easeInOutQuad, easeInOutCubic.`,
            );
          }
          if (rawItem.name !== undefined && !isNonEmptyString(rawItem.name)) {
            errors.push(`${itemPath}.name must be a non-empty string when provided.`);
          }
          if (
            rawItem.source !== undefined &&
            rawItem.source !== 'manual' &&
            rawItem.source !== 'mocap'
          ) {
            errors.push(`${itemPath}.source must be "manual" or "mocap" when provided.`);
          }
          const validatedPose = validateBodyPose(rawItem.pose, `${itemPath}.pose`, errors);
          if (
            isNonEmptyString(rawItem.id) &&
            isFiniteNumber(rawItem.timeSec) &&
            rawItem.timeSec >= 0 &&
            typeof rawItem.easing === 'string' &&
            VALID_EASINGS.has(rawItem.easing as EasingType) &&
            (rawItem.source === undefined ||
              rawItem.source === 'manual' ||
              rawItem.source === 'mocap') &&
            validatedPose
          ) {
            items.push({
              id: rawItem.id,
              timeSec: rawItem.timeSec,
              easing: rawItem.easing as EasingType,
              ...(isNonEmptyString(rawItem.name) ? { name: rawItem.name } : {}),
              ...(rawItem.source === 'manual' || rawItem.source === 'mocap'
                ? { source: rawItem.source }
                : {}),
              pose: validatedPose,
            });
          }
        });
        items.sort((a, b) => a.timeSec - b.timeSec);
        poseTracks[pid] = items;
      }
    }
  }

  // Optional stepClips validation (sorts each performer's clips ascending)
  let stepClips: Record<string, DanceStepClip[]> | undefined;
  if (input.stepClips !== undefined) {
    if (!isRecord(input.stepClips)) {
      errors.push('Project "stepClips" must be an object mapping performer id to clip arrays.');
    } else {
      stepClips = {};
      for (const [pid, rawList] of Object.entries(input.stepClips)) {
        if (!Array.isArray(rawList)) {
          errors.push(`stepClips["${pid}"] must be an array.`);
          continue;
        }
        const clips: DanceStepClip[] = [];
        const clipIds = new Set<string>();
        rawList.forEach((rawClip, idx) => {
          const clipPath = `stepClips["${pid}"][${idx}]`;
          if (!isRecord(rawClip)) {
            errors.push(`${clipPath} must be an object.`);
            return;
          }
          if (!isNonEmptyString(rawClip.id)) {
            errors.push(`${clipPath}.id must be a non-empty string.`);
          } else if (clipIds.has(rawClip.id)) {
            errors.push(`Duplicate step clip id "${rawClip.id}" in stepClips["${pid}"].`);
          } else {
            clipIds.add(rawClip.id);
          }
          if (
            typeof rawClip.presetId !== 'string' ||
            !VALID_STEP_PRESETS.has(rawClip.presetId as DanceStepPresetId)
          ) {
            errors.push(`${clipPath}.presetId is not a supported dance step preset.`);
          }
          if (!isFiniteNumber(rawClip.startTimeSec) || rawClip.startTimeSec < 0) {
            errors.push(`${clipPath}.startTimeSec must be a non-negative finite number.`);
          }
          if (
            !isFiniteNumber(rawClip.endTimeSec) ||
            (isFiniteNumber(rawClip.startTimeSec) && rawClip.endTimeSec <= rawClip.startTimeSec)
          ) {
            errors.push(`${clipPath}.endTimeSec must be greater than startTimeSec.`);
          }
          if (
            !isFiniteNumber(rawClip.beatsPerCycle) ||
            rawClip.beatsPerCycle <= 0 ||
            rawClip.beatsPerCycle > 32
          ) {
            errors.push(`${clipPath}.beatsPerCycle must be a finite number in (0, 32].`);
          }
          if (
            !isFiniteNumber(rawClip.intensity) ||
            rawClip.intensity < 0.1 ||
            rawClip.intensity > 2.0
          ) {
            errors.push(`${clipPath}.intensity must be a finite number in [0.1, 2.0].`);
          }
          if (rawClip.mirrored !== undefined && typeof rawClip.mirrored !== 'boolean') {
            errors.push(`${clipPath}.mirrored must be a boolean when provided.`);
          }
          if (
            isNonEmptyString(rawClip.id) &&
            typeof rawClip.presetId === 'string' &&
            VALID_STEP_PRESETS.has(rawClip.presetId as DanceStepPresetId) &&
            isFiniteNumber(rawClip.startTimeSec) &&
            rawClip.startTimeSec >= 0 &&
            isFiniteNumber(rawClip.endTimeSec) &&
            rawClip.endTimeSec > rawClip.startTimeSec &&
            isFiniteNumber(rawClip.beatsPerCycle) &&
            rawClip.beatsPerCycle > 0 &&
            rawClip.beatsPerCycle <= 32 &&
            isFiniteNumber(rawClip.intensity) &&
            rawClip.intensity >= 0.1 &&
            rawClip.intensity <= 2.0
          ) {
            clips.push({
              id: rawClip.id,
              presetId: rawClip.presetId as DanceStepPresetId,
              startTimeSec: rawClip.startTimeSec,
              endTimeSec: rawClip.endTimeSec,
              beatsPerCycle: rawClip.beatsPerCycle,
              intensity: rawClip.intensity,
              ...(typeof rawClip.mirrored === 'boolean' ? { mirrored: rawClip.mirrored } : {}),
            });
          }
        });
        clips.sort((a, b) => a.startTimeSec - b.startTimeSec);
        stepClips[pid] = clips;
      }
    }
  }

  if (errors.length > 0 || !stage || !audio) {
    return { ok: false, errors };
  }

  const project: ChoreographyProject = {
    schemaVersion: 1,
    id: input.id as string,
    name: input.name as string,
    stage,
    audio,
    performers,
    keyframes,
    ...(poseTracks !== undefined ? { poseTracks } : {}),
    ...(stepClips !== undefined ? { stepClips } : {}),
  };

  return { ok: true, project };
}
