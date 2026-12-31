import { describe, expect, it } from 'vitest';
import {
  SKELETON_BONE_LENGTHS,
  mirrorBodyPose,
  solveSkeletonJoints,
} from '../skeletonKinematics.ts';
import {
  DANCE_STEP_PRESETS,
  STATIC_POSE_PRESETS,
  evaluateDanceStepPreset,
  evaluateDirectionalAutoWalk,
} from '../stepPresets.ts';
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

describe('stepPresets', () => {
  it('keeps exact fixed bone lengths for all 10 static pose presets', () => {
    expect(STATIC_POSE_PRESETS).toHaveLength(10);
    for (const preset of STATIC_POSE_PRESETS) {
      assertFixedBoneLengths(preset.pose);
    }
  });

  it('keeps exact fixed bone lengths across full cycle for all 8 cyclic step presets', () => {
    expect(DANCE_STEP_PRESETS).toHaveLength(8);
    const phases = [0, 0.25, 0.5, 0.75, 0.99];
    for (const step of DANCE_STEP_PRESETS) {
      for (const p of phases) {
        const pose = evaluateDanceStepPreset(step.id, p, 1, false);
        assertFixedBoneLengths(pose);
      }
    }
  });

  it('maintains periodicity (phase 0 equals phase 1) and mirror symmetry', () => {
    for (const step of DANCE_STEP_PRESETS) {
      const start = evaluateDanceStepPreset(step.id, 0, 1, false);
      const end = evaluateDanceStepPreset(step.id, 1, 1, false);
      expect(end).toEqual(start);

      const sample = evaluateDanceStepPreset(step.id, 0.37, 0.9, false);
      const mirrored = evaluateDanceStepPreset(step.id, 0.37, 0.9, true);
      expect(mirrored).toEqual(mirrorBodyPose(sample));
    }
  });

  it('sweeps spin-turn rootYawDeg across 360 degrees independently of Stage 2D facingDeg', () => {
    const start = evaluateDanceStepPreset('spin-turn', 0, 1, false);
    const mid = evaluateDanceStepPreset('spin-turn', 0.5, 1, false);
    const end = evaluateDanceStepPreset('spin-turn', 0.999, 1, false);
    expect(start.rootYawDeg).toBe(0);
    expect(Math.abs(mid.rootYawDeg)).toBeGreaterThan(100);
    expect(Math.abs(end.rootYawDeg)).toBeLessThan(1);
  });

  it('chooses lateral side-step vs forward walk-stride based on travel vector relative to facingDeg', () => {
    expect(evaluateDirectionalAutoWalk(1, 0.05, 1, 0, 0)).toBeNull();

    // Facing downstage (0 deg -> fwd = (0, -1)), travelling +x (Stage Left, sideways)
    const sideways = evaluateDirectionalAutoWalk(0.5, 1.5, 1, 0, 0);
    expect(sideways?.pose.presetName).toBe('Paso Lateral');

    // Facing downstage (0 deg -> fwd = (0, -1)), travelling -y (straight downstage)
    const forward = evaluateDirectionalAutoWalk(0.5, 1.5, 0, -1, 0);
    expect(forward?.pose.presetName).toBe('Caminata Escénica');
  });
});
