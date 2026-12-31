import { describe, expect, it } from 'vitest';
import { dancerLocalToWorld } from '../../canvas/poseViewport.ts';
import {
  DEFAULT_RETARGET_OPTIONS,
  retargetMotionClip,
} from '../motionRetargeter.ts';
import {
  createNeutralBodyPose,
  mirrorBodyPose,
  solveSkeletonJoints,
} from '../skeletonKinematics.ts';
import type { BodyPose, SkeletonJointId, Vec3Meters } from '../../types/choreography.ts';
import type { MocapJointSample, MotionCaptureClip, MotionCaptureFrame } from '../../types/mocap.ts';

const ALL_JOINTS: ReadonlyArray<SkeletonJointId> = [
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

function dist3(a: Vec3Meters, b: Vec3Meters): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function poseToFrame(
  pose: BodyPose,
  timeSec: number,
  opts?: { isWorldGrounded?: boolean; yawOverrideDeg?: number; confidence?: number },
): MotionCaptureFrame {
  const localJoints = solveSkeletonJoints(pose);
  const yawDeg = opts?.yawOverrideDeg ?? pose.rootYawDeg;
  const isGrounded = opts?.isWorldGrounded ?? true;
  const conf = opts?.confidence ?? 0.98;
  const joints = {} as Record<SkeletonJointId, MocapJointSample>;

  for (const id of ALL_JOINTS) {
    const pt = localJoints[id];
    const p = isGrounded
      ? dancerLocalToWorld(pt, 0, 0, 0, yawDeg)
      : dancerLocalToWorld(
          {
            x: pt.x - localJoints.pelvis.x,
            y: pt.y - localJoints.pelvis.y,
            z: pt.z - localJoints.pelvis.z,
          },
          0,
          0,
          0,
          yawDeg,
        );
    joints[id] = { x: p.x, y: p.y, z: p.z, confidence: conf };
  }

  return { timeSec, joints };
}

function makeClip(
  frames: MotionCaptureFrame[],
  isWorldGrounded = true,
  fps = 15,
): MotionCaptureClip {
  return {
    schemaVersion: 1,
    coordinateSystem: 'y-up-rh-meters',
    isWorldGrounded,
    fps,
    durationSec: frames[frames.length - 1]?.timeSec ?? 0,
    source: 'external-json',
    frames,
  };
}

describe('motionRetargeter', () => {
  it('round-trips world-grounded StageCraft poses within < 1.5 cm joint error and < 0.5° torso error', () => {
    const fixtures: BodyPose[] = [
      createNeutralBodyPose(),
      {
        pelvisOffset: { x: 0.06, y: -0.14, z: 0.04 },
        torsoTiltDeg: 18,
        torsoLeanDeg: 24,
        torsoTwistDeg: -32,
        headTiltDeg: -10,
        headTurnDeg: 0,
        rootYawDeg: 45,
        handL: { x: 0.42, y: 0.22, z: 0.16 },
        handR: { x: -0.25, y: -0.2, z: 0.34 },
        footL: { x: 0.26, y: 0, z: 0.14 },
        footR: { x: -0.18, y: 0.06, z: -0.12 },
        elbowPoleL: 0.4,
        kneePoleR: -0.2,
      },
      {
        pelvisOffset: { x: -0.05, y: 0.22, z: 0 },
        torsoTiltDeg: -12,
        torsoLeanDeg: -14,
        torsoTwistDeg: 28,
        headTiltDeg: 14,
        headTurnDeg: 0,
        rootYawDeg: -70,
        handL: { x: 0.2, y: 0.44, z: 0.12 },
        handR: { x: -0.22, y: 0.42, z: -0.08 },
        footL: { x: 0.22, y: 0.22, z: 0.05 },
        footR: { x: -0.22, y: 0.16, z: -0.06 },
      },
    ];

    for (const fixture of fixtures) {
      const clip = makeClip([poseToFrame(fixture, 0, { isWorldGrounded: true })], true);
      const res = retargetMotionClip(clip, {
        smoothing: 0,
        yawReference: 'camera',
      });
      const recovered = res.keyframes[0].pose;

      expect(Math.abs(recovered.torsoTiltDeg - fixture.torsoTiltDeg)).toBeLessThan(0.5);
      expect(Math.abs(recovered.torsoLeanDeg - fixture.torsoLeanDeg)).toBeLessThan(0.5);
      expect(Math.abs(recovered.torsoTwistDeg - fixture.torsoTwistDeg)).toBeLessThan(0.5);
      expect(Math.abs(recovered.headTiltDeg - fixture.headTiltDeg)).toBeLessThan(0.8);
      expect(Math.abs(recovered.rootYawDeg - fixture.rootYawDeg)).toBeLessThan(0.5);

      const expectedJoints = solveSkeletonJoints(fixture);
      const actualJoints = solveSkeletonJoints(recovered);
      for (const id of ALL_JOINTS) {
        expect(dist3(expectedJoints[id], actualJoints[id])).toBeLessThan(0.015);
      }
    }
  });

  it('grounds hip-centered MediaPipe frames cleanly at y = 0.000 without the 4 cm hipOffsetY bias', () => {
    const crouch: BodyPose = {
      ...createNeutralBodyPose(),
      pelvisOffset: { x: 0, y: -0.22, z: 0 },
      footL: { x: 0.2, y: 0, z: 0.04 },
      footR: { x: -0.2, y: 0, z: 0.04 },
    };

    const clip = makeClip([poseToFrame(crouch, 0, { isWorldGrounded: false })], false);
    const res = retargetMotionClip(clip, { smoothing: 0, yawReference: 'camera' });
    const recovered = res.keyframes[0].pose;
    const solved = solveSkeletonJoints(recovered);

    const lowestFootY = Math.min(solved.footL.y, solved.footR.y);
    expect(lowestFootY).toBeCloseTo(0, 3);
    expect(recovered.pelvisOffset.y).toBeCloseTo(-0.22, 2);
  });

  it('unwraps multi-turn spins past ±360° and respects first-frame vs camera yawReference', () => {
    const base = createNeutralBodyPose();
    const startYaw = 35;
    const frames: MotionCaptureFrame[] = [];
    for (let i = 0; i <= 16; i++) {
      const yaw = startYaw + (i / 16) * 720;
      frames.push(poseToFrame(base, i * 0.1, { isWorldGrounded: true, yawOverrideDeg: yaw }));
    }
    const clip = makeClip(frames, true, 10);

    const firstFrameRes = retargetMotionClip(clip, {
      smoothing: 0,
      keyframeDensity: 'high',
      yawReference: 'first-frame',
    });
    expect(firstFrameRes.keyframes[0].pose.rootYawDeg).toBeCloseTo(0, 2);
    expect(firstFrameRes.keyframes[firstFrameRes.keyframes.length - 1].pose.rootYawDeg).toBeCloseTo(
      720,
      1,
    );
    expect(firstFrameRes.stats.peakYawDeg).toBeGreaterThan(710);

    const cameraRes = retargetMotionClip(clip, {
      smoothing: 0,
      keyframeDensity: 'high',
      yawReference: 'camera',
    });
    expect(cameraRes.keyframes[0].pose.rootYawDeg).toBeCloseTo(35, 1);
    expect(cameraRes.keyframes[cameraRes.keyframes.length - 1].pose.rootYawDeg).toBeCloseTo(
      755,
      1,
    );
  });

  it('applies exact mirrorBodyPose equivalence when mirror option is enabled', () => {
    const asym: BodyPose = {
      ...createNeutralBodyPose(),
      torsoTiltDeg: 14,
      torsoTwistDeg: -22,
      rootYawDeg: 30,
      handL: { x: 0.42, y: 0.2, z: 0.14 },
      handR: { x: -0.18, y: -0.32, z: 0.2 },
      footL: { x: 0.28, y: 0.05, z: 0.12 },
      footR: { x: -0.16, y: 0, z: -0.1 },
    };
    const clip = makeClip([poseToFrame(asym, 0, { isWorldGrounded: true })], true);

    const normal = retargetMotionClip(clip, {
      smoothing: 0,
      mirror: false,
      yawReference: 'camera',
    }).keyframes[0].pose;
    const mirrored = retargetMotionClip(clip, {
      smoothing: 0,
      mirror: true,
      yawReference: 'camera',
    }).keyframes[0].pose;

    expect(mirrored).toEqual(mirrorBodyPose(normal));
  });

  it('reduces jitter with One-Euro smoothing', () => {
    const frames: MotionCaptureFrame[] = [];
    for (let i = 0; i < 40; i++) {
      const t = i / 20;
      const noise = (i % 2 === 0 ? 1 : -1) * 0.04;
      const pose: BodyPose = {
        ...createNeutralBodyPose(),
        handL: { x: 0.28 + noise, y: Math.sin(t * 2) * 0.25 + noise * 0.8, z: 0.1 },
      };
      frames.push(poseToFrame(pose, t, { isWorldGrounded: true }));
    }
    const clip = makeClip(frames, true, 20);

    const raw = retargetMotionClip(clip, { smoothing: 0, keyframeDensity: 'high' }).sampledPoses;
    const smooth = retargetMotionClip(clip, { smoothing: 0.8, keyframeDensity: 'high' }).sampledPoses;

    const jitter = (series: typeof raw) => {
      let sum = 0;
      for (let i = 1; i < series.length; i++) {
        sum += Math.abs(series[i].pose.handL.y - series[i - 1].pose.handL.y);
      }
      return sum;
    };

    expect(jitter(smooth)).toBeLessThan(jitter(raw) * 0.55);
  });

  it('orders RDP densities compact <= balanced <= high and quantizes timestamps onto project BPM grid', () => {
    const frames: MotionCaptureFrame[] = [];
    for (let i = 0; i < 60; i++) {
      const t = i / 15;
      const pose: BodyPose = {
        ...createNeutralBodyPose(),
        torsoTiltDeg: Math.sin(t * 2.5) * 18,
        handL: { x: 0.25 + Math.cos(t * 3) * 0.15, y: Math.sin(t * 3.5) * 0.35, z: 0.1 },
        handR: { x: -0.25 - Math.sin(t * 2.2) * 0.15, y: Math.cos(t * 2.8) * 0.3, z: 0.1 },
      };
      frames.push(poseToFrame(pose, t, { isWorldGrounded: true }));
    }
    const clip = makeClip(frames, true, 15);

    const compact = retargetMotionClip(clip, { ...DEFAULT_RETARGET_OPTIONS, keyframeDensity: 'compact' });
    const balanced = retargetMotionClip(clip, { ...DEFAULT_RETARGET_OPTIONS, keyframeDensity: 'balanced' });
    const high = retargetMotionClip(clip, { ...DEFAULT_RETARGET_OPTIONS, keyframeDensity: 'high' });

    expect(compact.keyframes.length).toBeLessThanOrEqual(balanced.keyframes.length);
    expect(balanced.keyframes.length).toBeLessThanOrEqual(high.keyframes.length);

    // BPM quantization anchored at timelineStartSec = 1.1 with 120 BPM (0.5s beat, division 2 => 0.25s grid)
    const quantized = retargetMotionClip(clip, {
      smoothing: 0.3,
      keyframeDensity: 'balanced',
      quantizeToBpm: {
        enabled: true,
        bpm: 120,
        offsetSec: 0,
        timelineStartSec: 1.1,
        division: 2,
      },
    });
    for (let i = 1; i < quantized.keyframes.length; i++) {
      expect(quantized.keyframes[i].timeSec).toBeGreaterThan(quantized.keyframes[i - 1].timeSec);
      const absTime = 1.1 + quantized.keyframes[i].timeSec;
      const distToGrid = Math.abs(absTime * 4 - Math.round(absTime * 4));
      expect(distToGrid).toBeLessThan(0.02);
    }
  });

  it('handles waist-up / low-confidence feet gracefully without NaN or pelvis spikes', () => {
    const frames: MotionCaptureFrame[] = [0, 0.2, 0.4, 0.6].map((t) => {
      const f = poseToFrame(
        {
          ...createNeutralBodyPose(),
          handL: { x: 0.3, y: 0.2 + t * 0.2, z: 0.1 },
        },
        t,
        { isWorldGrounded: false },
      );
      f.joints.kneeL.confidence = 0.05;
      f.joints.footL.confidence = 0.05;
      f.joints.kneeR.confidence = 0.05;
      f.joints.footR.confidence = 0.05;
      return f;
    });

    const clip = makeClip(frames, false, 5);
    const res = retargetMotionClip(clip, { smoothing: 0.2, minConfidence: 0.45 });
    for (const kf of res.keyframes) {
      expect(Number.isFinite(kf.pose.pelvisOffset.y)).toBe(true);
      expect(Math.abs(kf.pose.pelvisOffset.y)).toBeLessThan(0.05);
      expect(kf.pose.footL.y).toBeGreaterThanOrEqual(0);
      expect(kf.pose.footR.y).toBeGreaterThanOrEqual(0);
    }
  });
});
