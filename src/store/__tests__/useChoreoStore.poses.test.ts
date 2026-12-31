import { beforeEach, describe, expect, it } from 'vitest';
import { createNeutralBodyPose } from '../../engine/skeletonKinematics.ts';
import { useChoreoStore } from '../useChoreoStore.ts';

describe('useChoreoStore pose preservation and Pose Studio actions', () => {
  beforeEach(() => {
    useChoreoStore.getState().resetToDemo();
  });

  it('preserves bodyPose across addKeyframe, duplicateKeyframe, clearAllControlPoints, and applyFormationPreset', () => {
    const store = useChoreoStore.getState();
    const initialPose = store.project.keyframes[0].poses.p1.bodyPose;
    expect(initialPose).toBeDefined();

    // 1. addKeyframe preserves cloned bodyPose
    store.addKeyframe(14, 'Extra');
    const addedKf = useChoreoStore.getState().project.keyframes.find((k) => k.name === 'Extra');
    expect(addedKf?.poses.p1.bodyPose).toEqual(initialPose);

    // 2. duplicateKeyframe preserves cloned bodyPose
    store.duplicateKeyframe('kf-1');
    const dupKf = useChoreoStore
      .getState()
      .project.keyframes.find((k) => k.name === 'Opening V Copy');
    expect(dupKf?.poses.p1.bodyPose).toEqual(initialPose);

    // 3. clearAllControlPoints drops controlPoint ONLY, never bodyPose
    store.setControlPoint('kf-1', 'p1', { x: 1, y: 1 });
    store.clearAllControlPoints('kf-1');
    const kfAfterClear = useChoreoStore.getState().project.keyframes.find((k) => k.id === 'kf-1');
    expect(kfAfterClear?.poses.p1.controlPoint).toBeUndefined();
    expect(kfAfterClear?.poses.p1.bodyPose).toEqual(initialPose);

    // 4. applyFormationPreset moves x/y/facingDeg while keeping bodyPose
    store.applyFormationPreset('circle', 'kf-1');
    const kfAfterPreset = useChoreoStore.getState().project.keyframes.find((k) => k.id === 'kf-1');
    expect(kfAfterPreset?.poses.p1.bodyPose).toEqual(initialPose);
  });

  it('edits Stage 2D keyframe when within 0.08s and creates/updates poseTracks otherwise, with 1-step batched undo', () => {
    const store = useChoreoStore.getState();
    const customPose = {
      ...createNeutralBodyPose(),
      pelvisOffset: { x: 0, y: 0.25, z: 0 },
      presetName: 'Salto Prueba',
    };

    // Near kf-1 (t = 0.04 <= 0.08) -> updates Stage 2D keyframe directly
    store.upsertBodyPoseAtTime('p1', 0.04, customPose);
    expect(useChoreoStore.getState().project.keyframes[0].poses.p1.bodyPose?.pelvisOffset.y).toBe(
      0.25,
    );

    // Between keyframes (t = 1.0) -> creates intermediate poseTracks entry
    const beforePastLen = useChoreoStore.getState().past.length;
    store.beginHistoryBatch();
    store.upsertBodyPoseAtTime('p1', 1.0, customPose, false, 'Paso A');
    store.upsertBodyPoseAtTime(
      'p1',
      1.02,
      { ...customPose, rootYawDeg: 40 },
      false,
      'Paso A',
    );
    store.endHistoryBatch();

    const p1Track = useChoreoStore.getState().project.poseTracks?.p1 ?? [];
    const created = p1Track.find((n) => Math.abs(n.timeSec - 1.0) <= 0.08);
    expect(created).toBeDefined();
    expect(created?.pose.rootYawDeg).toBe(40);
    expect(useChoreoStore.getState().past.length).toBe(beforePastLen + 1);

    // One undo reverts the whole batched drag
    store.undo();
    const p1AfterUndo = useChoreoStore.getState().project.poseTracks?.p1 ?? [];
    expect(p1AfterUndo.find((n) => Math.abs(n.timeSec - 1.0) <= 0.08)).toBeUndefined();
  });

  it('supports mirror, copy/paste, apply-to-all, delete intermediate pose, and removePerformer cleanup', () => {
    const store = useChoreoStore.getState();
    const origTilt = store.project.keyframes[0].poses.p1.bodyPose!.torsoTiltDeg;

    store.mirrorPerformerPose('p1', 0);
    expect(useChoreoStore.getState().project.keyframes[0].poses.p1.bodyPose!.torsoTiltDeg).toBe(
      -origTilt,
    );

    const copied = useChoreoStore.getState().project.keyframes[0].poses.p1.bodyPose!;
    store.copyBodyPose(copied);
    store.pasteBodyPose('p2', 0);
    expect(useChoreoStore.getState().project.keyframes[0].poses.p2.bodyPose).toEqual(copied);

    const uniPose = { ...createNeutralBodyPose(), torsoLeanDeg: 22, presetName: 'Grupo' };
    store.applyBodyPoseToAllPerformers(0, uniPose);
    for (const p of useChoreoStore.getState().project.performers) {
      expect(useChoreoStore.getState().project.keyframes[0].poses[p.id].bodyPose?.torsoLeanDeg).toBe(
        22,
      );
    }

    const p1FirstTrackId = useChoreoStore.getState().project.poseTracks?.p1?.[0]?.id;
    expect(p1FirstTrackId).toBeDefined();
    store.deleteBodyPoseKeyframe('p1', p1FirstTrackId!);
    expect(
      useChoreoStore.getState().project.poseTracks?.p1?.some((n) => n.id === p1FirstTrackId),
    ).toBe(false);

    store.removePerformer('p1');
    expect(useChoreoStore.getState().project.poseTracks?.p1).toBeUndefined();
    expect(useChoreoStore.getState().project.stepClips?.p1).toBeUndefined();
  });

  it('adds, trims overlaps, updates, removes, and remaps stepClips with single-step undo', () => {
    const store = useChoreoStore.getState();
    const pastBefore = useChoreoStore.getState().past.length;

    // Apply overlapping arm-wave across 4.0 -> 8.0 for p1 & p2 in a single undoable step
    store.addDanceStepClip(['p1', 'p2'], {
      presetId: 'vogue-hit',
      startTimeSec: 4.0,
      endTimeSec: 8.0,
      beatsPerCycle: 4,
      intensity: 1.1,
      mirrored: true,
    });

    expect(useChoreoStore.getState().past.length).toBe(pastBefore + 1);
    const p1Clips = useChoreoStore.getState().project.stepClips?.p1 ?? [];
    expect(p1Clips.some((c) => c.presetId === 'arm-wave')).toBe(false); // trimmed/replaced cleanly
    const added = p1Clips.find((c) => c.presetId === 'vogue-hit');
    expect(added).toBeDefined();
    expect(added?.mirrored).toBe(true);

    // Update cycle beats and intensity
    store.updateDanceStepClip('p1', added!.id, { beatsPerCycle: 2, intensity: 0.7, mirrored: false });
    const updated = useChoreoStore.getState().project.stepClips?.p1?.find((c) => c.id === added!.id);
    expect(updated?.beatsPerCycle).toBe(2);
    expect(updated?.intensity).toBe(0.7);
    expect(updated?.mirrored).toBeUndefined();

    // Remove clip
    store.removeDanceStepClip('p1', added!.id);
    expect(
      useChoreoStore.getState().project.stepClips?.p1?.some((c) => c.id === added!.id),
    ).toBe(false);

    // Audio BPM sync remaps stepClips cleanly (120 -> 60 BPM doubles durations)
    store.resetToDemo();
    const beforeClip = useChoreoStore.getState().project.stepClips!.p1[0];
    store.syncKeyframesToAudio('preserve-beats', 60, 0);
    const afterClip = useChoreoStore.getState().project.stepClips!.p1[0];
    expect(afterClip.startTimeSec).toBeCloseTo(beforeClip.startTimeSec * 2, 2);
    expect(afterClip.endTimeSec).toBeCloseTo(beforeClip.endTimeSec * 2, 2);
  });
});
