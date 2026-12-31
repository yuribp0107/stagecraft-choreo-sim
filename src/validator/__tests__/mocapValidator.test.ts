import { describe, expect, it } from 'vitest';
import { createNeutralBodyPose, solveSkeletonJoints } from '../../engine/skeletonKinematics.ts';
import { parseMotionCaptureClipJson, validateMotionCaptureClip } from '../mocapValidator.ts';
import type { SkeletonJointId } from '../../types/choreography.ts';
import type { MotionCaptureClip } from '../../types/mocap.ts';

function createValidClip(): MotionCaptureClip {
  const poseJoints = solveSkeletonJoints(createNeutralBodyPose());
  const joints = {} as MotionCaptureClip['frames'][number]['joints'];
  for (const key of Object.keys(poseJoints) as SkeletonJointId[]) {
    const p = poseJoints[key];
    joints[key] = { x: p.x, y: p.y, z: p.z, confidence: 0.95 };
  }
  return {
    schemaVersion: 1,
    coordinateSystem: 'y-up-rh-meters',
    isWorldGrounded: true,
    fps: 15,
    durationSec: 1.0,
    source: 'mediapipe-web',
    sourceMedia: {
      fileName: 'demo.mp4',
      trimStartSec: 0,
      trimEndSec: 1.0,
      videoWidth: 1080,
      videoHeight: 1920,
    },
    frames: [
      {
        timeSec: 0.5,
        joints,
        headForward: { x: 0, y: 0, z: 1 },
      },
      {
        timeSec: 0,
        joints,
        stageRoot2D: { x: 0, y: 3, facingDeg: 0 },
      },
    ],
  };
}

describe('mocapValidator', () => {
  it('validates MotionCaptureClip v1 JSON round-trip and sorts frames ascending', () => {
    const clip = createValidClip();
    const res = parseMotionCaptureClipJson(JSON.stringify(clip));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.clip.frames.map((f) => f.timeSec)).toEqual([0, 0.5]);
      expect(res.clip.sourceMedia?.fileName).toBe('demo.mp4');
      expect(res.clip.frames[0].stageRoot2D).toEqual({ x: 0, y: 3, facingDeg: 0 });
    }
  });

  it('rejects malformed JSON syntax and invalid clip fields', () => {
    const badJson = parseMotionCaptureClipJson('{broken');
    expect(badJson.ok).toBe(false);

    const wrongVersion = validateMotionCaptureClip({
      ...createValidClip(),
      schemaVersion: 2,
      coordinateSystem: 'z-up',
      frames: [],
    });
    expect(wrongVersion.ok).toBe(false);
    if (!wrongVersion.ok) {
      expect(wrongVersion.errors.some((e) => e.includes('schemaVersion'))).toBe(true);
      expect(wrongVersion.errors.some((e) => e.includes('coordinateSystem'))).toBe(true);
      expect(wrongVersion.errors.some((e) => e.includes('frames'))).toBe(true);
    }

    const missingJoint = createValidClip();
    delete (missingJoint.frames[0].joints as Partial<typeof missingJoint.frames[0]['joints']>).handL;
    missingJoint.frames[0].joints.head.confidence = 1.5;
    (missingJoint.frames[0].joints.pelvis as { x: number }).x = Number.NaN;
    const jointErr = validateMotionCaptureClip(missingJoint);
    expect(jointErr.ok).toBe(false);
    if (!jointErr.ok) {
      expect(jointErr.errors.some((e) => e.includes('handL'))).toBe(true);
      expect(jointErr.errors.some((e) => e.includes('confidence'))).toBe(true);
      expect(jointErr.errors.some((e) => e.includes('pelvis'))).toBe(true);
    }
  });
});
