import { create } from 'zustand';
import { createDemoChoreography } from '../data/demoChoreography.ts';
import { generateFormationPreset } from '../engine/formations.ts';
import { calculateKeyframeTimesFromAudio } from '../engine/audioTimingSync.ts';
import { getProjectDurationSec } from '../engine/motionEngine.ts';
import {
  evaluatePerformerBodyPoseAtTime,
  remapTimePiecewise,
} from '../engine/poseEvaluator.ts';
import {
  clampBodyPose,
  cloneBodyPose,
  createNeutralBodyPose,
  mirrorBodyPose,
} from '../engine/skeletonKinematics.ts';
import { autoResolveCollisions } from '../validator/autoAvoidance.ts';
import { validateChoreographyProject } from '../validator/schemaValidator.ts';
import type {
  AudioConfig,
  BezierControlPoint,
  BodyPose,
  BodyPoseKeyframe,
  ChoreographyProject,
  DanceStepClip,
  EasingType,
  FormationPresetType,
  Keyframe,
  Performer,
  PerformerPose,
  PlaybackRate,
  PoseStudioViewScope,
  SchemaValidationResult,
  StageConfig,
  StageViewMode,
  TimingSyncMode,
} from '../types/choreography.ts';

const MAX_HISTORY = 50;
const KEYFRAME_POSE_SNAP_SEC = 0.08;

export const PERFORMER_PALETTE = [
  '#22D3EE',
  '#F59E0B',
  '#10B981',
  '#FB7185',
  '#38BDF8',
  '#A3E635',
  '#FB923C',
  '#F472B6',
  '#2DD4BF',
  '#FACC15',
] as const;

export type OverlayKey =
  | 'showGrid'
  | 'showOnionSkin'
  | 'showSafetyRings'
  | 'showBezierHandles'
  | 'metronomeEnabled';

function cloneProject(project: ChoreographyProject): ChoreographyProject {
  return JSON.parse(JSON.stringify(project)) as ChoreographyProject;
}

function pushPast(past: ChoreographyProject[], snapshot: ChoreographyProject): ChoreographyProject[] {
  const next = [...past, cloneProject(snapshot)];
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
}

function sortKeyframes(keyframes: Keyframe[]): Keyframe[] {
  return [...keyframes].sort((a, b) => a.timeSec - b.timeSec);
}

function generateId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface ApplyCapturedPoseTrackInput {
  performerIds: string[];
  keyframes: ReadonlyArray<{ timeSec: number; pose: BodyPose; name?: string }>;
  startTimeSec: number;
  endTimeSec: number;
  mirror?: boolean;
  extendProjectDuration?: boolean;
  audioPatch?: Partial<AudioConfig>;
}

export interface ChoreoStoreState {
  project: ChoreographyProject;
  past: ChoreographyProject[];
  future: ChoreographyProject[];
  currentTimeSec: number;
  isPlaying: boolean;
  playbackRate: PlaybackRate;
  selectedKeyframeId: string;
  selectedPerformerId: string | null;
  viewMode: StageViewMode;
  showGrid: boolean;
  showOnionSkin: boolean;
  showSafetyRings: boolean;
  showBezierHandles: boolean;
  metronomeEnabled: boolean;
  historyTransactionActive: boolean;

  // Pose Studio view & clipboard state
  poseStudioScope: PoseStudioViewScope;
  poseStudioCameraYawDeg: number;
  poseStudioShowJoints: boolean;
  poseStudioShowOnionSkin: boolean;
  poseSnapToHalfBeat: boolean;
  copiedBodyPose: BodyPose | null;

  // History actions
  beginHistoryBatch: () => void;
  endHistoryBatch: () => void;
  undo: () => void;
  redo: () => void;

  // Transport & view actions
  setCurrentTimeSec: (timeSec: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setPlaybackRate: (rate: PlaybackRate) => void;
  selectKeyframe: (id: string, syncPlayhead?: boolean) => void;
  selectPerformer: (id: string | null) => void;
  toggleViewMode: () => void;
  setViewMode: (mode: StageViewMode) => void;
  toggleOverlay: (key: OverlayKey) => void;

  // Pose Studio view actions
  setPoseStudioScope: (scope: PoseStudioViewScope) => void;
  setPoseStudioCameraYawDeg: (yawDeg: number) => void;
  togglePoseStudioJoints: () => void;
  togglePoseStudioOnionSkin: () => void;
  togglePoseSnapToHalfBeat: () => void;

  // Project config actions
  updateProjectName: (name: string) => void;
  updateStageConfig: (patch: Partial<StageConfig>) => void;
  updateAudioConfig: (patch: Partial<AudioConfig>) => void;

  // Performer CRUD
  addPerformer: () => void;
  updatePerformer: (id: string, patch: Partial<Omit<Performer, 'id'>>) => void;
  removePerformer: (id: string) => void;

  // Keyframe CRUD
  addKeyframe: (timeSec?: number, name?: string) => void;
  duplicateKeyframe: (id: string) => void;
  reorderKeyframe: (id: string, direction: 'earlier' | 'later') => void;
  renameKeyframe: (id: string, name: string) => void;
  updateKeyframeTime: (id: string, newTimeSec: number) => void;
  updateKeyframeEasing: (id: string, easing: EasingType) => void;
  deleteKeyframe: (id: string) => void;

  // Pose & Bezier actions
  setPerformerPose: (
    keyframeId: string,
    performerId: string,
    patch: Partial<PerformerPose>,
    recordHistory?: boolean,
  ) => void;
  setControlPoint: (
    keyframeId: string,
    performerId: string,
    controlPoint: BezierControlPoint | undefined,
    recordHistory?: boolean,
  ) => void;
  clearAllControlPoints: (keyframeId?: string) => void;

  // Articulated Body Pose actions
  upsertBodyPoseAtTime: (
    performerId: string,
    timeSec: number,
    pose: BodyPose,
    recordHistory?: boolean,
    name?: string,
  ) => void;
  deleteBodyPoseKeyframe: (performerId: string, poseKeyframeId: string) => void;
  applyBodyPoseToAllPerformers: (timeSec: number, pose: BodyPose, name?: string) => void;
  mirrorPerformerPose: (performerId: string, timeSec: number) => void;
  copyBodyPose: (pose: BodyPose) => void;
  pasteBodyPose: (performerId: string, timeSec: number) => void;
  resetPerformerPoseToNeutral: (performerId: string, timeSec: number) => void;
  applyCapturedPoseTrack: (input: ApplyCapturedPoseTrackInput) => void;

  // Cyclic dance step clip actions
  addDanceStepClip: (
    performerIds: string[],
    clipInput: Omit<DanceStepClip, 'id'>,
  ) => void;
  updateDanceStepClip: (
    performerId: string,
    clipId: string,
    patch: Partial<Omit<DanceStepClip, 'id'>>,
  ) => void;
  removeDanceStepClip: (performerId: string, clipId: string) => void;

  // Engine / Validator integrations
  applyFormationPreset: (preset: FormationPresetType, keyframeId?: string) => void;
  applyAutoResolveCollisions: () => {
    resolvedCollisionsCount: number;
    remainingCollisionsCount: number;
  };
  syncKeyframesToAudio: (
    mode: TimingSyncMode,
    bpm: number,
    offsetSec: number,
    audioMeta?: Partial<AudioConfig>,
  ) => void;
  exportProjectJson: () => string;
  importProjectJson: (raw: string) => SchemaValidationResult;
  resetToDemo: () => void;
}

const initialDemo = createDemoChoreography();

function normalizeYawDeg180(yawDeg: number): number {
  if (!Number.isFinite(yawDeg)) return 0;
  let deg = ((yawDeg + 180) % 360 + 360) % 360 - 180;
  if (deg === -180 && yawDeg > 0) deg = 180;
  return Number(deg.toFixed(1));
}

function applyPosePatchToProject(
  project: ChoreographyProject,
  performerId: string,
  timeSec: number,
  pose: BodyPose,
  name?: string,
): ChoreographyProject {
  const safeTime = Number(Math.max(0, timeSec).toFixed(3));
  const clamped = clampBodyPose(pose);

  // Snap onto a Stage 2D keyframe if within +/- KEYFRAME_POSE_SNAP_SEC
  let closestKfIdx = -1;
  let closestKfDist = Infinity;
  for (let i = 0; i < project.keyframes.length; i++) {
    const dist = Math.abs(project.keyframes[i].timeSec - safeTime);
    if (dist <= KEYFRAME_POSE_SNAP_SEC && dist < closestKfDist) {
      closestKfDist = dist;
      closestKfIdx = i;
    }
  }

  if (closestKfIdx >= 0) {
    const nextKeyframes = project.keyframes.map((kf, idx) => {
      if (idx !== closestKfIdx) return kf;
      const existing = kf.poses[performerId] ?? {
        x: 0,
        y: project.stage.depthMeters / 2,
        facingDeg: 0,
      };
      return {
        ...kf,
        poses: {
          ...kf.poses,
          [performerId]: {
            ...existing,
            bodyPose: clamped,
          },
        },
      };
    });
    return { ...project, keyframes: nextKeyframes };
  }

  // Otherwise update/insert an intermediate BodyPoseKeyframe in poseTracks[performerId]
  const currentTracks = project.poseTracks ?? {};
  const list = [...(currentTracks[performerId] ?? [])];
  const existingIdx = list.findIndex(
    (item) => Math.abs(item.timeSec - safeTime) <= KEYFRAME_POSE_SNAP_SEC,
  );

  if (existingIdx >= 0) {
    const prev = list[existingIdx];
    list[existingIdx] = {
      ...prev,
      ...(name ? { name } : {}),
      pose: clamped,
    };
  } else {
    const entry: BodyPoseKeyframe = {
      id: generateId('pose'),
      timeSec: safeTime,
      easing: 'easeInOutQuad',
      ...(name ? { name } : clamped.presetName ? { name: clamped.presetName } : {}),
      pose: clamped,
    };
    list.push(entry);
  }

  list.sort((a, b) => a.timeSec - b.timeSec);
  return {
    ...project,
    poseTracks: {
      ...currentTracks,
      [performerId]: list,
    },
  };
}

export const useChoreoStore = create<ChoreoStoreState>((set, get) => ({
  project: initialDemo,
  past: [],
  future: [],
  currentTimeSec: 0,
  isPlaying: false,
  playbackRate: 1,
  selectedKeyframeId: initialDemo.keyframes[0]?.id ?? 'kf-1',
  selectedPerformerId: initialDemo.performers[0]?.id ?? null,
  viewMode: 'audience',
  showGrid: true,
  showOnionSkin: true,
  showSafetyRings: true,
  showBezierHandles: true,
  metronomeEnabled: false,
  historyTransactionActive: false,
  poseStudioScope: 'solo',
  poseStudioCameraYawDeg: 0,
  poseStudioShowJoints: true,
  poseStudioShowOnionSkin: true,
  poseSnapToHalfBeat: true,
  copiedBodyPose: null,

  beginHistoryBatch: () => {
    const state = get();
    if (state.historyTransactionActive) return;
    set({
      past: pushPast(state.past, state.project),
      future: [],
      historyTransactionActive: true,
    });
  },

  endHistoryBatch: () => {
    if (!get().historyTransactionActive) return;
    set({ historyTransactionActive: false });
  },

  undo: () => {
    const state = get();
    if (state.past.length === 0) return;
    const previous = state.past[state.past.length - 1];
    const nextPast = state.past.slice(0, -1);
    const hasSelectedKf = previous.keyframes.some((k) => k.id === state.selectedKeyframeId);
    const hasSelectedP = previous.performers.some((p) => p.id === state.selectedPerformerId);
    set({
      project: cloneProject(previous),
      past: nextPast,
      future: [cloneProject(state.project), ...state.future].slice(0, MAX_HISTORY),
      selectedKeyframeId: hasSelectedKf
        ? state.selectedKeyframeId
        : (previous.keyframes[0]?.id ?? ''),
      selectedPerformerId: hasSelectedP
        ? state.selectedPerformerId
        : (previous.performers[0]?.id ?? null),
      historyTransactionActive: false,
    });
  },

  redo: () => {
    const state = get();
    if (state.future.length === 0) return;
    const next = state.future[0];
    const remainingFuture = state.future.slice(1);
    const hasSelectedKf = next.keyframes.some((k) => k.id === state.selectedKeyframeId);
    const hasSelectedP = next.performers.some((p) => p.id === state.selectedPerformerId);
    set({
      project: cloneProject(next),
      past: pushPast(state.past, state.project),
      future: remainingFuture,
      selectedKeyframeId: hasSelectedKf ? state.selectedKeyframeId : (next.keyframes[0]?.id ?? ''),
      selectedPerformerId: hasSelectedP
        ? state.selectedPerformerId
        : (next.performers[0]?.id ?? null),
      historyTransactionActive: false,
    });
  },

  setCurrentTimeSec: (timeSec) => {
    const duration = Math.max(getProjectDurationSec(get().project), get().project.audio.durationSec ?? 0);
    const maxTime = Math.max(duration, 0);
    const clamped = Number.isFinite(timeSec) ? Math.min(Math.max(0, timeSec), maxTime) : 0;
    set({ currentTimeSec: clamped });
  },

  setIsPlaying: (playing) => set({ isPlaying: playing }),

  setPlaybackRate: (rate) => set({ playbackRate: rate }),

  selectKeyframe: (id, syncPlayhead = true) => {
    const kf = get().project.keyframes.find((k) => k.id === id);
    if (!kf) return;
    set({
      selectedKeyframeId: id,
      ...(syncPlayhead ? { currentTimeSec: kf.timeSec, isPlaying: false } : {}),
    });
  },

  selectPerformer: (id) => set({ selectedPerformerId: id }),

  toggleViewMode: () =>
    set((state) => ({ viewMode: state.viewMode === 'audience' ? 'mirror' : 'audience' })),

  setViewMode: (mode) => set({ viewMode: mode }),

  toggleOverlay: (key) => set((state) => ({ [key]: !state[key] })),

  setPoseStudioScope: (scope) => set({ poseStudioScope: scope }),

  setPoseStudioCameraYawDeg: (yawDeg) =>
    set({ poseStudioCameraYawDeg: normalizeYawDeg180(yawDeg) }),

  togglePoseStudioJoints: () =>
    set((state) => ({ poseStudioShowJoints: !state.poseStudioShowJoints })),

  togglePoseStudioOnionSkin: () =>
    set((state) => ({ poseStudioShowOnionSkin: !state.poseStudioShowOnionSkin })),

  togglePoseSnapToHalfBeat: () =>
    set((state) => ({ poseSnapToHalfBeat: !state.poseSnapToHalfBeat })),

  updateProjectName: (name) => {
    const state = get();
    set({
      past: pushPast(state.past, state.project),
      future: [],
      project: { ...state.project, name },
    });
  },

  updateStageConfig: (patch) => {
    const state = get();
    set({
      past: pushPast(state.past, state.project),
      future: [],
      project: {
        ...state.project,
        stage: { ...state.project.stage, ...patch },
      },
    });
  },

  updateAudioConfig: (patch) => {
    const state = get();
    set({
      project: {
        ...state.project,
        audio: { ...state.project.audio, ...patch },
      },
    });
  },

  addPerformer: () => {
    const state = get();
    const index = state.project.performers.length;
    const id = generateId('p');
    const name = `Dancer ${index + 1}`;
    const label = `${index + 1}`;
    const color = PERFORMER_PALETTE[index % PERFORMER_PALETTE.length];
    const radiusMeters = state.project.stage.defaultPerformerRadiusM;

    const newPerformer: Performer = { id, name, label, color, radiusMeters };
    const halfW = state.project.stage.widthMeters / 2;
    const spawnX = Math.max(-halfW + radiusMeters, Math.min(halfW - radiusMeters, (index % 5 - 2) * 1.1));
    const spawnY = Math.min(
      state.project.stage.depthMeters - radiusMeters,
      Math.max(radiusMeters, 2.0 + Math.floor(index / 5) * 1.2),
    );

    const nextKeyframes = state.project.keyframes.map((kf) => ({
      ...kf,
      poses: {
        ...kf.poses,
        [id]: { x: Number(spawnX.toFixed(2)), y: Number(spawnY.toFixed(2)), facingDeg: 0 },
      },
    }));

    set({
      past: pushPast(state.past, state.project),
      future: [],
      selectedPerformerId: id,
      project: {
        ...state.project,
        performers: [...state.project.performers, newPerformer],
        keyframes: nextKeyframes,
      },
    });
  },

  updatePerformer: (id, patch) => {
    const state = get();
    set({
      past: pushPast(state.past, state.project),
      future: [],
      project: {
        ...state.project,
        performers: state.project.performers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      },
    });
  },

  removePerformer: (id) => {
    const state = get();
    if (state.project.performers.length <= 1) return;
    const nextPerformers = state.project.performers.filter((p) => p.id !== id);
    const nextKeyframes = state.project.keyframes.map((kf) => {
      const nextPoses = { ...kf.poses };
      delete nextPoses[id];
      return { ...kf, poses: nextPoses };
    });

    let nextPoseTracks: Record<string, BodyPoseKeyframe[]> | undefined;
    if (state.project.poseTracks) {
      const copy = { ...state.project.poseTracks };
      delete copy[id];
      nextPoseTracks = Object.keys(copy).length > 0 ? copy : undefined;
    }

    let nextStepClips: Record<string, DanceStepClip[]> | undefined;
    if (state.project.stepClips) {
      const copy = { ...state.project.stepClips };
      delete copy[id];
      nextStepClips = Object.keys(copy).length > 0 ? copy : undefined;
    }

    const nextProject: ChoreographyProject = {
      ...state.project,
      performers: nextPerformers,
      keyframes: nextKeyframes,
    };
    if (nextPoseTracks) nextProject.poseTracks = nextPoseTracks;
    else delete nextProject.poseTracks;
    if (nextStepClips) nextProject.stepClips = nextStepClips;
    else delete nextProject.stepClips;

    set({
      past: pushPast(state.past, state.project),
      future: [],
      selectedPerformerId:
        state.selectedPerformerId === id ? (nextPerformers[0]?.id ?? null) : state.selectedPerformerId,
      project: nextProject,
    });
  },

  addKeyframe: (timeSec, name) => {
    const state = get();
    const lastKf = state.project.keyframes[state.project.keyframes.length - 1];
    const targetTime =
      timeSec !== undefined
        ? Math.max(0, Number(timeSec.toFixed(2)))
        : Number(((lastKf?.timeSec ?? 0) + 4).toFixed(2));
    const sourceKf =
      state.project.keyframes.find((k) => k.id === state.selectedKeyframeId) ?? lastKf;
    const clonedPoses: Record<string, PerformerPose> = {};
    for (const p of state.project.performers) {
      const existing = sourceKf?.poses[p.id];
      clonedPoses[p.id] = existing
        ? {
            x: existing.x,
            y: existing.y,
            facingDeg: existing.facingDeg,
            ...(existing.bodyPose ? { bodyPose: cloneBodyPose(existing.bodyPose) } : {}),
          }
        : { x: 0, y: state.project.stage.depthMeters / 2, facingDeg: 0 };
    }
    const id = generateId('kf');
    const newKf: Keyframe = {
      id,
      name: name ?? `Formation ${state.project.keyframes.length + 1}`,
      timeSec: targetTime,
      easing: 'easeInOutQuad',
      poses: clonedPoses,
    };
    const nextKeyframes = sortKeyframes([...state.project.keyframes, newKf]);
    set({
      past: pushPast(state.past, state.project),
      future: [],
      selectedKeyframeId: id,
      currentTimeSec: targetTime,
      isPlaying: false,
      project: {
        ...state.project,
        keyframes: nextKeyframes,
        audio: {
          ...state.project.audio,
          loopEndSec: Math.max(
            state.project.audio.loopEndSec,
            nextKeyframes[nextKeyframes.length - 1]?.timeSec ?? targetTime,
          ),
        },
      },
    });
  },

  duplicateKeyframe: (id) => {
    const state = get();
    const idx = state.project.keyframes.findIndex((k) => k.id === id);
    if (idx === -1) return;
    const source = state.project.keyframes[idx];
    const next = state.project.keyframes[idx + 1];
    const newTime = next
      ? Number(((source.timeSec + next.timeSec) / 2).toFixed(2))
      : Number((source.timeSec + 4).toFixed(2));
    const newId = generateId('kf');
    const clonedPoses: Record<string, PerformerPose> = {};
    for (const [pid, pose] of Object.entries(source.poses)) {
      clonedPoses[pid] = {
        x: pose.x,
        y: pose.y,
        facingDeg: pose.facingDeg,
        ...(pose.bodyPose ? { bodyPose: cloneBodyPose(pose.bodyPose) } : {}),
      };
    }
    const copy: Keyframe = {
      id: newId,
      name: `${source.name} Copy`,
      timeSec: newTime,
      easing: source.easing,
      poses: clonedPoses,
    };
    const nextKeyframes = sortKeyframes([...state.project.keyframes, copy]);
    set({
      past: pushPast(state.past, state.project),
      future: [],
      selectedKeyframeId: newId,
      currentTimeSec: newTime,
      isPlaying: false,
      project: { ...state.project, keyframes: nextKeyframes },
    });
  },

  reorderKeyframe: (id, direction) => {
    const state = get();
    const kfs = [...state.project.keyframes];
    const idx = kfs.findIndex((k) => k.id === id);
    if (idx === -1) return;
    const swapIdx = direction === 'earlier' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= kfs.length) return;

    const a = kfs[idx];
    const b = kfs[swapIdx];
    // Preserve monotonic ascending timestamps by swapping pose/name/easing payloads
    const updatedA: Keyframe = {
      ...a,
      timeSec: b.timeSec,
    };
    const updatedB: Keyframe = {
      ...b,
      timeSec: a.timeSec,
    };
    kfs[idx] = updatedB;
    kfs[swapIdx] = updatedA;
    const nextKeyframes = sortKeyframes(kfs);
    set({
      past: pushPast(state.past, state.project),
      future: [],
      currentTimeSec: updatedA.timeSec,
      project: { ...state.project, keyframes: nextKeyframes },
    });
  },

  renameKeyframe: (id, name) => {
    const state = get();
    set({
      past: pushPast(state.past, state.project),
      future: [],
      project: {
        ...state.project,
        keyframes: state.project.keyframes.map((k) => (k.id === id ? { ...k, name } : k)),
      },
    });
  },

  updateKeyframeTime: (id, newTimeSec) => {
    if (!Number.isFinite(newTimeSec)) return;
    const state = get();
    const clamped = Math.max(0, Number(newTimeSec.toFixed(2)));
    const nextKeyframes = sortKeyframes(
      state.project.keyframes.map((k) => (k.id === id ? { ...k, timeSec: clamped } : k)),
    );
    set({
      past: pushPast(state.past, state.project),
      future: [],
      currentTimeSec: state.selectedKeyframeId === id ? clamped : state.currentTimeSec,
      project: { ...state.project, keyframes: nextKeyframes },
    });
  },

  updateKeyframeEasing: (id, easing) => {
    const state = get();
    set({
      past: pushPast(state.past, state.project),
      future: [],
      project: {
        ...state.project,
        keyframes: state.project.keyframes.map((k) => (k.id === id ? { ...k, easing } : k)),
      },
    });
  },

  deleteKeyframe: (id) => {
    const state = get();
    if (state.project.keyframes.length <= 1) return;
    const idx = state.project.keyframes.findIndex((k) => k.id === id);
    if (idx === -1) return;
    const nextKeyframes = state.project.keyframes.filter((k) => k.id !== id);
    const fallback = nextKeyframes[Math.min(idx, nextKeyframes.length - 1)];
    set({
      past: pushPast(state.past, state.project),
      future: [],
      selectedKeyframeId:
        state.selectedKeyframeId === id ? fallback.id : state.selectedKeyframeId,
      currentTimeSec:
        state.selectedKeyframeId === id ? fallback.timeSec : Math.min(state.currentTimeSec, nextKeyframes[nextKeyframes.length - 1].timeSec),
      project: { ...state.project, keyframes: nextKeyframes },
    });
  },

  setPerformerPose: (keyframeId, performerId, patch, recordHistory = true) => {
    const state = get();
    const shouldPush = recordHistory && !state.historyTransactionActive;
    const nextKeyframes = state.project.keyframes.map((kf) => {
      if (kf.id !== keyframeId) return kf;
      const existing = kf.poses[performerId] ?? {
        x: 0,
        y: state.project.stage.depthMeters / 2,
        facingDeg: 0,
      };
      return {
        ...kf,
        poses: {
          ...kf.poses,
          [performerId]: { ...existing, ...patch },
        },
      };
    });
    set({
      ...(shouldPush ? { past: pushPast(state.past, state.project), future: [] } : {}),
      project: { ...state.project, keyframes: nextKeyframes },
    });
  },

  setControlPoint: (keyframeId, performerId, controlPoint, recordHistory = true) => {
    const state = get();
    const shouldPush = recordHistory && !state.historyTransactionActive;
    const nextKeyframes = state.project.keyframes.map((kf) => {
      if (kf.id !== keyframeId) return kf;
      const existing = kf.poses[performerId];
      if (!existing) return kf;
      const nextPose: PerformerPose = { ...existing };
      if (controlPoint === undefined) {
        delete nextPose.controlPoint;
      } else {
        nextPose.controlPoint = { x: controlPoint.x, y: controlPoint.y };
      }
      return {
        ...kf,
        poses: { ...kf.poses, [performerId]: nextPose },
      };
    });
    set({
      ...(shouldPush ? { past: pushPast(state.past, state.project), future: [] } : {}),
      project: { ...state.project, keyframes: nextKeyframes },
    });
  },

  clearAllControlPoints: (keyframeId) => {
    const state = get();
    const nextKeyframes = state.project.keyframes.map((kf) => {
      if (keyframeId && kf.id !== keyframeId) return kf;
      const nextPoses: Record<string, PerformerPose> = {};
      for (const [pid, pose] of Object.entries(kf.poses)) {
        nextPoses[pid] = {
          x: pose.x,
          y: pose.y,
          facingDeg: pose.facingDeg,
          ...(pose.bodyPose ? { bodyPose: cloneBodyPose(pose.bodyPose) } : {}),
        };
      }
      return { ...kf, poses: nextPoses };
    });
    set({
      past: pushPast(state.past, state.project),
      future: [],
      project: { ...state.project, keyframes: nextKeyframes },
    });
  },

  upsertBodyPoseAtTime: (performerId, timeSec, pose, recordHistory = true, name) => {
    const state = get();
    const shouldPush = recordHistory && !state.historyTransactionActive;
    const nextProject = applyPosePatchToProject(state.project, performerId, timeSec, pose, name);
    set({
      ...(shouldPush ? { past: pushPast(state.past, state.project), future: [] } : {}),
      project: nextProject,
    });
  },

  deleteBodyPoseKeyframe: (performerId, poseKeyframeId) => {
    const state = get();
    const currentTracks = state.project.poseTracks;
    if (!currentTracks || !currentTracks[performerId]) return;
    const filtered = currentTracks[performerId].filter((entry) => entry.id !== poseKeyframeId);
    if (filtered.length === currentTracks[performerId].length) return;

    const nextTracks = { ...currentTracks };
    if (filtered.length > 0) {
      nextTracks[performerId] = filtered;
    } else {
      delete nextTracks[performerId];
    }

    const nextProject: ChoreographyProject = { ...state.project };
    if (Object.keys(nextTracks).length > 0) {
      nextProject.poseTracks = nextTracks;
    } else {
      delete nextProject.poseTracks;
    }

    set({
      past: pushPast(state.past, state.project),
      future: [],
      project: nextProject,
    });
  },

  applyBodyPoseToAllPerformers: (timeSec, pose, name) => {
    const state = get();
    let nextProject = state.project;
    for (const p of state.project.performers) {
      nextProject = applyPosePatchToProject(nextProject, p.id, timeSec, pose, name);
    }
    set({
      past: pushPast(state.past, state.project),
      future: [],
      project: nextProject,
    });
  },

  mirrorPerformerPose: (performerId, timeSec) => {
    const state = get();
    const current = evaluatePerformerBodyPoseAtTime(state.project, performerId, timeSec).bodyPose;
    const mirrored = mirrorBodyPose(current);
    const nextProject = applyPosePatchToProject(
      state.project,
      performerId,
      timeSec,
      mirrored,
      mirrored.presetName,
    );
    set({
      past: pushPast(state.past, state.project),
      future: [],
      project: nextProject,
    });
  },

  copyBodyPose: (pose) => {
    set({ copiedBodyPose: cloneBodyPose(pose) });
  },

  pasteBodyPose: (performerId, timeSec) => {
    const state = get();
    if (!state.copiedBodyPose) return;
    const nextProject = applyPosePatchToProject(
      state.project,
      performerId,
      timeSec,
      state.copiedBodyPose,
      state.copiedBodyPose.presetName,
    );
    set({
      past: pushPast(state.past, state.project),
      future: [],
      project: nextProject,
    });
  },

  resetPerformerPoseToNeutral: (performerId, timeSec) => {
    const state = get();
    const neutral = createNeutralBodyPose();
    const nextProject = applyPosePatchToProject(
      state.project,
      performerId,
      timeSec,
      neutral,
      neutral.presetName,
    );
    set({
      past: pushPast(state.past, state.project),
      future: [],
      project: nextProject,
    });
  },

  applyCapturedPoseTrack: (input) => {
    const state = get();
    if (input.keyframes.length === 0) return;

    const existingPerformerIds = new Set(state.project.performers.map((p) => p.id));
    const targetIds = Array.from(new Set(input.performerIds)).filter((id) =>
      existingPerformerIds.has(id),
    );
    if (targetIds.length === 0) return;

    const safeStart = Number(Math.max(0, input.startTimeSec).toFixed(3));
    const maxRelTime = input.keyframes.reduce((acc, item) => Math.max(acc, item.timeSec), 0);
    const safeEnd = Number(Math.max(safeStart, input.endTimeSec, safeStart + maxRelTime).toFixed(3));
    const targetSet = new Set(targetIds);

    // 1. Clear bodyPose on Stage 2D keyframes inside [safeStart, safeEnd] for target performers
    let nextKeyframes = state.project.keyframes.map((kf) => {
      if (kf.timeSec < safeStart - 1e-3 || kf.timeSec > safeEnd + 1e-3) return kf;
      let changed = false;
      const nextPoses: Record<string, PerformerPose> = { ...kf.poses };
      for (const pid of targetIds) {
        const cur = nextPoses[pid];
        if (!cur || !cur.bodyPose) continue;
        changed = true;
        const { bodyPose: _removed, ...rest } = cur;
        nextPoses[pid] = rest;
      }
      return changed ? { ...kf, poses: nextPoses } : kf;
    });

    // Optional project duration extension with a hold keyframe at safeEnd
    const lastKf = nextKeyframes[nextKeyframes.length - 1];
    if (input.extendProjectDuration !== false && lastKf && safeEnd > lastKf.timeSec + 0.05) {
      const holdPoses: Record<string, PerformerPose> = {};
      for (const p of state.project.performers) {
        const src = lastKf.poses[p.id] ?? {
          x: 0,
          y: state.project.stage.depthMeters / 2,
          facingDeg: 0,
        };
        holdPoses[p.id] = {
          x: src.x,
          y: src.y,
          facingDeg: src.facingDeg,
          ...(!targetSet.has(p.id) && src.bodyPose
            ? { bodyPose: cloneBodyPose(src.bodyPose) }
            : {}),
        };
      }
      nextKeyframes = sortKeyframes([
        ...nextKeyframes,
        {
          id: generateId('kf'),
          name: 'Fin Mocap',
          timeSec: Number(safeEnd.toFixed(2)),
          easing: 'linear',
          poses: holdPoses,
        },
      ]);
    }

    // 2. Replace poseTracks inside [safeStart, safeEnd] with linear mocap entries
    const nextPoseTracks: Record<string, BodyPoseKeyframe[]> = {
      ...(state.project.poseTracks ?? {}),
    };
    for (const pid of targetIds) {
      const kept = (nextPoseTracks[pid] ?? []).filter(
        (entry) => entry.timeSec < safeStart - 1e-3 || entry.timeSec > safeEnd + 1e-3,
      );
      const inserted: BodyPoseKeyframe[] = input.keyframes.map((item, idx) => {
        const clamped = clampBodyPose(item.pose);
        const finalPose = input.mirror ? clampBodyPose(mirrorBodyPose(clamped)) : clamped;
        return {
          id: generateId('mocap'),
          timeSec: Number((safeStart + Math.max(0, item.timeSec)).toFixed(3)),
          easing: 'linear',
          source: 'mocap',
          name: item.name ?? `Mocap ${idx + 1}`,
          pose: finalPose,
        };
      });
      nextPoseTracks[pid] = [...kept, ...inserted].sort((a, b) => a.timeSec - b.timeSec);
    }

    // 3. Trim/split overlapping stepClips using existing addDanceStepClip rules
    let nextStepClips: Record<string, DanceStepClip[]> | undefined;
    if (state.project.stepClips) {
      const copy: Record<string, DanceStepClip[]> = { ...state.project.stepClips };
      for (const pid of targetIds) {
        const existing = copy[pid];
        if (!existing || existing.length === 0) continue;
        const trimmed: DanceStepClip[] = [];
        for (const clip of existing) {
          if (clip.endTimeSec <= safeStart + 0.001 || clip.startTimeSec >= safeEnd - 0.001) {
            trimmed.push(clip);
            continue;
          }
          if (clip.startTimeSec < safeStart - 0.24) {
            trimmed.push({
              ...clip,
              endTimeSec: safeStart,
            });
          }
          if (clip.endTimeSec > safeEnd + 0.24) {
            trimmed.push({
              ...clip,
              id: clip.startTimeSec < safeStart - 0.24 ? generateId('step') : clip.id,
              startTimeSec: safeEnd,
            });
          }
        }
        if (trimmed.length > 0) {
          trimmed.sort((a, b) => a.startTimeSec - b.startTimeSec);
          copy[pid] = trimmed;
        } else {
          delete copy[pid];
        }
      }
      nextStepClips = Object.keys(copy).length > 0 ? copy : undefined;
    }

    // 4. Audio metadata & loop bounds (never auto-changes BPM/offset unless explicitly provided)
    const nextLastKfTime = nextKeyframes[nextKeyframes.length - 1]?.timeSec ?? safeEnd;
    const nextAudio: AudioConfig = {
      ...state.project.audio,
      ...(input.audioPatch ?? {}),
      loopEndSec: Math.max(
        state.project.audio.loopEndSec,
        nextLastKfTime,
        input.audioPatch?.durationSec ?? 0,
      ),
    };

    const nextProject: ChoreographyProject = {
      ...state.project,
      keyframes: nextKeyframes,
      audio: nextAudio,
      poseTracks: nextPoseTracks,
    };
    if (nextStepClips) nextProject.stepClips = nextStepClips;
    else delete nextProject.stepClips;

    set({
      past: pushPast(state.past, state.project),
      future: [],
      currentTimeSec: safeStart,
      isPlaying: false,
      project: nextProject,
    });
  },

  addDanceStepClip: (performerIds, clipInput) => {
    const uniqueIds = Array.from(new Set(performerIds));
    if (uniqueIds.length === 0) return;

    const state = get();
    const startTimeSec = Number(Math.max(0, clipInput.startTimeSec).toFixed(3));
    const endTimeSec = Number(Math.max(startTimeSec + 0.25, clipInput.endTimeSec).toFixed(3));
    const beatsPerCycle = Number(Math.max(0.5, Math.min(16, clipInput.beatsPerCycle)).toFixed(2));
    const intensity = Number(Math.max(0.25, Math.min(1.5, clipInput.intensity)).toFixed(2));

    const nextStepClips: Record<string, DanceStepClip[]> = { ...(state.project.stepClips ?? {}) };

    for (const pid of uniqueIds) {
      const existing = nextStepClips[pid] ?? [];
      const trimmed: DanceStepClip[] = [];

      for (const clip of existing) {
        // Completely outside the new clip interval
        if (clip.endTimeSec <= startTimeSec + 0.001 || clip.startTimeSec >= endTimeSec - 0.001) {
          trimmed.push(clip);
          continue;
        }
        // Left remainder if existing starts before new clip
        if (clip.startTimeSec < startTimeSec - 0.24) {
          trimmed.push({
            ...clip,
            endTimeSec: startTimeSec,
          });
        }
        // Right remainder if existing ends after new clip
        if (clip.endTimeSec > endTimeSec + 0.24) {
          trimmed.push({
            ...clip,
            id: clip.startTimeSec < startTimeSec - 0.24 ? generateId('step') : clip.id,
            startTimeSec: endTimeSec,
          });
        }
      }

      const newClip: DanceStepClip = {
        id: generateId('step'),
        presetId: clipInput.presetId,
        startTimeSec,
        endTimeSec,
        beatsPerCycle,
        intensity,
        ...(clipInput.mirrored ? { mirrored: true } : {}),
      };
      trimmed.push(newClip);
      trimmed.sort((a, b) => a.startTimeSec - b.startTimeSec);
      nextStepClips[pid] = trimmed;
    }

    set({
      past: pushPast(state.past, state.project),
      future: [],
      project: {
        ...state.project,
        stepClips: nextStepClips,
      },
    });
  },

  updateDanceStepClip: (performerId, clipId, patch) => {
    const state = get();
    const list = state.project.stepClips?.[performerId];
    if (!list || !list.some((c) => c.id === clipId)) return;

    const nextList = list
      .map((clip) => {
        if (clip.id !== clipId) return clip;
        const startTimeSec =
          patch.startTimeSec !== undefined
            ? Number(Math.max(0, patch.startTimeSec).toFixed(3))
            : clip.startTimeSec;
        const endTimeSec =
          patch.endTimeSec !== undefined
            ? Number(Math.max(startTimeSec + 0.25, patch.endTimeSec).toFixed(3))
            : Math.max(startTimeSec + 0.25, clip.endTimeSec);
        const beatsPerCycle =
          patch.beatsPerCycle !== undefined
            ? Number(Math.max(0.5, Math.min(16, patch.beatsPerCycle)).toFixed(2))
            : clip.beatsPerCycle;
        const intensity =
          patch.intensity !== undefined
            ? Number(Math.max(0.25, Math.min(1.5, patch.intensity)).toFixed(2))
            : clip.intensity;
        const mirrored = patch.mirrored !== undefined ? patch.mirrored : clip.mirrored;
        return {
          id: clip.id,
          presetId: patch.presetId ?? clip.presetId,
          startTimeSec,
          endTimeSec,
          beatsPerCycle,
          intensity,
          ...(mirrored ? { mirrored: true } : {}),
        };
      })
      .sort((a, b) => a.startTimeSec - b.startTimeSec);

    set({
      past: pushPast(state.past, state.project),
      future: [],
      project: {
        ...state.project,
        stepClips: {
          ...state.project.stepClips,
          [performerId]: nextList,
        },
      },
    });
  },

  removeDanceStepClip: (performerId, clipId) => {
    const state = get();
    const currentClips = state.project.stepClips;
    if (!currentClips || !currentClips[performerId]) return;
    const filtered = currentClips[performerId].filter((c) => c.id !== clipId);
    if (filtered.length === currentClips[performerId].length) return;

    const nextClips = { ...currentClips };
    if (filtered.length > 0) {
      nextClips[performerId] = filtered;
    } else {
      delete nextClips[performerId];
    }

    const nextProject: ChoreographyProject = { ...state.project };
    if (Object.keys(nextClips).length > 0) {
      nextProject.stepClips = nextClips;
    } else {
      delete nextProject.stepClips;
    }

    set({
      past: pushPast(state.past, state.project),
      future: [],
      project: nextProject,
    });
  },

  applyFormationPreset: (preset, keyframeId) => {
    const state = get();
    const targetId = keyframeId ?? state.selectedKeyframeId;
    const generated = generateFormationPreset(
      preset,
      state.project.performers,
      state.project.stage,
    );
    const nextKeyframes = state.project.keyframes.map((kf) => {
      if (kf.id !== targetId) return kf;
      const nextPoses: Record<string, PerformerPose> = {};
      for (const p of state.project.performers) {
        const pose = generated[p.id];
        const existingBodyPose = kf.poses[p.id]?.bodyPose;
        nextPoses[p.id] = {
          x: pose.x,
          y: pose.y,
          facingDeg: pose.facingDeg,
          ...(existingBodyPose ? { bodyPose: cloneBodyPose(existingBodyPose) } : {}),
        };
      }
      return { ...kf, poses: nextPoses };
    });
    const targetKf = nextKeyframes.find((k) => k.id === targetId);
    set({
      past: pushPast(state.past, state.project),
      future: [],
      selectedKeyframeId: targetId,
      currentTimeSec: targetKf ? targetKf.timeSec : state.currentTimeSec,
      isPlaying: false,
      project: { ...state.project, keyframes: nextKeyframes },
    });
  },

  applyAutoResolveCollisions: () => {
    const state = get();
    const result = autoResolveCollisions(state.project);
    if (result.patches.length > 0) {
      set({
        past: pushPast(state.past, state.project),
        future: [],
        showBezierHandles: true,
        project: result.updatedProject,
      });
    }
    return {
      resolvedCollisionsCount: result.resolvedCollisionsCount,
      remainingCollisionsCount: result.remainingCollisionsCount,
    };
  },

  syncKeyframesToAudio: (mode, bpm, offsetSec, audioMeta) => {
    const state = get();
    const safeBpm = Math.max(20, Math.min(300, Math.round(bpm)));
    const safeOffset = Number(Math.max(-30, Math.min(30, offsetSec)).toFixed(2));
    const durationSec = audioMeta?.durationSec ?? state.project.audio.durationSec;

    const oldTimes = state.project.keyframes.map((k) => k.timeSec);
    const nextKeyframes = calculateKeyframeTimesFromAudio(
      state.project.keyframes,
      state.project.audio,
      {
        bpm: safeBpm,
        offsetSec: safeOffset,
        durationSec,
        mode,
      },
    );
    const newTimes = nextKeyframes.map((k) => k.timeSec);

    let nextPoseTracks: Record<string, BodyPoseKeyframe[]> | undefined;
    if (state.project.poseTracks) {
      nextPoseTracks = {};
      for (const [pid, list] of Object.entries(state.project.poseTracks)) {
        const remapped = list
          .map((item) => ({
            ...item,
            timeSec: remapTimePiecewise(item.timeSec, oldTimes, newTimes),
          }))
          .sort((a, b) => a.timeSec - b.timeSec);
        nextPoseTracks[pid] = remapped;
      }
    }

    let nextStepClips: Record<string, DanceStepClip[]> | undefined;
    if (state.project.stepClips) {
      nextStepClips = {};
      for (const [pid, clips] of Object.entries(state.project.stepClips)) {
        const remapped = clips
          .map((clip) => {
            const start = remapTimePiecewise(clip.startTimeSec, oldTimes, newTimes);
            const rawEnd = remapTimePiecewise(clip.endTimeSec, oldTimes, newTimes);
            return {
              ...clip,
              startTimeSec: start,
              endTimeSec: Number(Math.max(start + 0.25, rawEnd).toFixed(3)),
            };
          })
          .sort((a, b) => a.startTimeSec - b.startTimeSec);
        nextStepClips[pid] = remapped;
      }
    }

    const lastKfTime = nextKeyframes[nextKeyframes.length - 1]?.timeSec ?? 0;
    const selectedNext = nextKeyframes.find((k) => k.id === state.selectedKeyframeId);
    const nextMaxDuration = Math.max(lastKfTime, durationSec ?? 0);

    set({
      past: pushPast(state.past, state.project),
      future: [],
      isPlaying: false,
      currentTimeSec: selectedNext ? selectedNext.timeSec : (nextKeyframes[0]?.timeSec ?? 0),
      project: {
        ...state.project,
        keyframes: nextKeyframes,
        ...(nextPoseTracks ? { poseTracks: nextPoseTracks } : {}),
        ...(nextStepClips ? { stepClips: nextStepClips } : {}),
        audio: {
          ...state.project.audio,
          ...audioMeta,
          bpm: safeBpm,
          offsetSec: safeOffset,
          loopStartSec: Math.min(state.project.audio.loopStartSec, Math.max(0, nextMaxDuration - 0.5)),
          loopEndSec: Math.max(state.project.audio.loopEndSec, nextMaxDuration),
        },
      },
    });
  },

  exportProjectJson: () => JSON.stringify(get().project, null, 2),

  importProjectJson: (raw) => {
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
    const validation = validateChoreographyProject(parsed);
    if (!validation.ok) return validation;

    const state = get();
    set({
      past: pushPast(state.past, state.project),
      future: [],
      project: validation.project,
      selectedKeyframeId: validation.project.keyframes[0].id,
      selectedPerformerId: validation.project.performers[0]?.id ?? null,
      currentTimeSec: validation.project.keyframes[0].timeSec,
      isPlaying: false,
      historyTransactionActive: false,
    });
    return validation;
  },

  resetToDemo: () => {
    const state = get();
    const demo = createDemoChoreography();
    set({
      past: pushPast(state.past, state.project),
      future: [],
      project: demo,
      selectedKeyframeId: demo.keyframes[0].id,
      selectedPerformerId: demo.performers[0].id,
      currentTimeSec: 0,
      isPlaying: false,
      historyTransactionActive: false,
    });
  },
}));
