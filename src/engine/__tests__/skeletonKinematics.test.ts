import { describe, expect, it } from 'vitest';
import {
  SKELETON_BONE_LENGTHS,
  applyJointDragToBodyPose,
  blendBodyPoses,
  createNeutralBodyPose,
  mirrorBodyPose,
  rotateTorsoVec,
  solveSkeletonJoints,
  solveTwoBoneIk,
  unrotateTorsoVec,
} from '../skeletonKinematics.ts';
import type { BodyPose, Vec3Meters } from '../../types/choreography.ts';

function dist3(a: Vec3Meters, b: Vec3Meters): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function assertFixedBoneLengths(pose: BodyPose) {
  const L = SKELETON_BONE_LENGTHS;
  const j = solveSkeletonJoints(pose);
  expect(dist3(j.shoulderL, j.elbowL)).toBeCloseTo(L.upperArmLen, 5);
  expect(dist3(j.elbowL, j.handL)).toBeCloseTo(L.forearmLen, 5);
  expect(dist3(j.shoulderR, j.elbowR)).toBeCloseTo(L.upperArmLen, 5);
  expect(dist3(j.elbowR, j.handR)).toBeCloseTo(L.forearmLen, 5);
  expect(dist3(j.hipL, j.kneeL)).toBeCloseTo(L.thighLen, 5);
  expect(dist3(j.kneeL, j.footL)).toBeCloseTo(L.shinLen, 5);
  expect(dist3(j.hipR, j.kneeR)).toBeCloseTo(L.thighLen, 5);
  expect(dist3(j.kneeR, j.footR)).toBeCloseTo(L.shinLen, 5);
}

describe('skeletonKinematics', () => {
  it('guarantees fixed bone lengths across neutral, crouched, jumped, twisted, and out-of-reach targets', () => {
    const cases: BodyPose[] = [
      createNeutralBodyPose(),
      {
        pelvisOffset: { x: 0.1, y: -0.35, z: 0.05 },
        torsoTiltDeg: 18,
        torsoLeanDeg: 25,
        torsoTwistDeg: -40,
        headTiltDeg: -10,
        headTurnDeg: 20,
        rootYawDeg: 30,
        handL: { x: 0.9, y: 0.9, z: 0.9 }, // out of reach
        handR: { x: -0.02, y: -0.01, z: 0.01 }, // ultra close
        footL: { x: 0.45, y: 0, z: 0.35 },
        footR: { x: -0.45, y: 0.15, z: -0.35 },
        elbowPoleL: 1.2,
        kneePoleR: -0.8,
      },
      {
        pelvisOffset: { x: 0, y: 0.5, z: 0 },
        torsoTiltDeg: -12,
        torsoLeanDeg: -15,
        torsoTwistDeg: 35,
        headTiltDeg: 12,
        headTurnDeg: -30,
        rootYawDeg: -90,
        handL: { x: 0.4, y: 0.42, z: -0.1 },
        handR: { x: -0.4, y: 0.42, z: -0.1 },
        footL: { x: 0.4, y: 0.4, z: 0 },
        footR: { x: -0.4, y: 0.4, z: 0 },
      },
    ];

    for (const pose of cases) {
      assertFixedBoneLengths(pose);
    }

    const res = solveTwoBoneIk(
      { x: 0, y: 1, z: 0 },
      { x: 3, y: 4, z: 5 },
      0.29,
      0.27,
      { x: 0, y: 0, z: -1 },
      0.4,
    );
    expect(dist3({ x: 0, y: 1, z: 0 }, res.mid)).toBeCloseTo(0.29, 6);
    expect(dist3(res.mid, res.end)).toBeCloseTo(0.27, 6);
  });

  it('keeps rotateTorsoVec and unrotateTorsoVec exact inverses', () => {
    const v: Vec3Meters = { x: 0.21, y: -0.33, z: 0.17 };
    const rot = rotateTorsoVec(v, 19, -24, 38);
    const back = unrotateTorsoVec(rot, 19, -24, 38);
    expect(back.x).toBeCloseTo(v.x, 8);
    expect(back.y).toBeCloseTo(v.y, 8);
    expect(back.z).toBeCloseTo(v.z, 8);
  });

  it('mirrorBodyPose is an exact involution swapping and negating left/right', () => {
    const pose: BodyPose = {
      pelvisOffset: { x: 0.08, y: -0.1, z: 0.04 },
      torsoTiltDeg: 14,
      torsoLeanDeg: 10,
      torsoTwistDeg: -22,
      headTiltDeg: -6,
      headTurnDeg: 18,
      rootYawDeg: 45,
      handL: { x: 0.42, y: 0.2, z: 0.12 },
      handR: { x: -0.18, y: -0.3, z: 0.26 },
      footL: { x: 0.3, y: 0.05, z: 0.15 },
      footR: { x: -0.12, y: 0, z: -0.18 },
      elbowPoleL: 0.7,
      elbowPoleR: -0.4,
      kneePoleL: 0.25,
      kneePoleR: -0.15,
      presetName: 'Zancada Izq.',
    };

    const mirrored = mirrorBodyPose(pose);
    expect(mirrored.handL).toEqual({ x: 0.18, y: -0.3, z: 0.26 });
    expect(mirrored.handR).toEqual({ x: -0.42, y: 0.2, z: 0.12 });
    expect(mirrored.footL).toEqual({ x: 0.12, y: 0, z: -0.18 });
    expect(mirrored.footR).toEqual({ x: -0.3, y: 0.05, z: 0.15 });
    expect(mirrored.torsoTiltDeg).toBe(-14);
    expect(mirrored.rootYawDeg).toBe(-45);
    expect(mirrored.elbowPoleL).toBe(0.4);
    expect(mirrored.elbowPoleR).toBe(-0.7);
    expect(mirrored.presetName).toBe('Zancada Der.');

    expect(mirrorBodyPose(mirrored)).toEqual(pose);
  });

  it('applyJointDragToBodyPose moves dragged joints accurately while keeping fixed bone lengths', () => {
    const neutral = createNeutralBodyPose();

    const movedHand = applyJointDragToBodyPose(neutral, 'handL', {
      x: 0.48,
      y: 1.48,
      z: 0.22,
    });
    assertFixedBoneLengths(movedHand);
    const jHand = solveSkeletonJoints(movedHand);
    expect(jHand.handL.y).toBeGreaterThan(1.3);
    expect(jHand.handL.x).toBeGreaterThan(0.35);

    const movedFoot = applyJointDragToBodyPose(neutral, 'footR', {
      x: -0.32,
      y: -0.2, // should clamp to >= 0
      z: 0.22,
    });
    assertFixedBoneLengths(movedFoot);
    expect(movedFoot.footR.y).toBeGreaterThanOrEqual(0);
    expect(movedFoot.footR.x).toBeLessThan(-0.2);

    const movedPelvis = applyJointDragToBodyPose(neutral, 'pelvis', {
      x: 0.08,
      y: 0.68,
      z: 0.02,
    });
    assertFixedBoneLengths(movedPelvis);
    expect(movedPelvis.pelvisOffset.y).toBeCloseTo(-0.22, 3);

    const straightPose: BodyPose = {
      ...neutral,
      handL: { x: 0.55, y: 0, z: 0 },
    };
    const movedElbow = applyJointDragToBodyPose(straightPose, 'elbowL', {
      x: 0.35,
      y: 1.55,
      z: 0.1,
    });
    assertFixedBoneLengths(movedElbow);
    expect(movedElbow.elbowPoleL).toBeDefined();

    const movedKnee = applyJointDragToBodyPose(neutral, 'kneeR', {
      x: -0.32,
      y: 0.48,
      z: 0.35,
    });
    assertFixedBoneLengths(movedKnee);
    expect(movedKnee.kneePoleR).toBeDefined();
  });

  it('swings hands outward during spherical interpolation between opposite vertical targets', () => {
    const base = createNeutralBodyPose();
    const handsUp: BodyPose = {
      ...base,
      handL: { x: 0, y: 0.45, z: 0 },
      handR: { x: 0, y: 0.45, z: 0 },
    };
    const handsDown: BodyPose = {
      ...base,
      handL: { x: 0, y: -0.45, z: 0 },
      handR: { x: 0, y: -0.45, z: 0 },
    };

    const mid = blendBodyPoses(handsUp, handsDown, 0.5);
    expect(mid.handL.x).toBeGreaterThan(0.2);
    expect(mid.handR.x).toBeLessThan(-0.2);
    assertFixedBoneLengths(mid);
  });
});
