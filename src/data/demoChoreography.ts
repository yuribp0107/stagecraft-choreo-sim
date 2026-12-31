import { mirrorBodyPose } from '../engine/skeletonKinematics.ts';
import type { BodyPose, ChoreographyProject } from '../types/choreography.ts';

const POSE_OPEN_LEFT: BodyPose = {
  pelvisOffset: { x: 0.04, y: -0.02, z: 0 },
  torsoTiltDeg: 6,
  torsoLeanDeg: 5,
  torsoTwistDeg: -8,
  headTiltDeg: -4,
  headTurnDeg: 6,
  rootYawDeg: 0,
  handL: { x: 0.44, y: 0.14, z: 0.18 },
  handR: { x: -0.22, y: -0.26, z: 0.24 },
  footL: { x: 0.22, y: 0, z: 0.08 },
  footR: { x: -0.16, y: 0, z: -0.04 },
  presetName: 'Apertura V Izq.',
};

const POSE_CENTER_CROUCH: BodyPose = {
  pelvisOffset: { x: 0, y: -0.18, z: 0.04 },
  torsoTiltDeg: 0,
  torsoLeanDeg: 14,
  torsoTwistDeg: 0,
  headTiltDeg: 0,
  headTurnDeg: 0,
  rootYawDeg: 0,
  handL: { x: 0.26, y: -0.12, z: 0.34 },
  handR: { x: -0.26, y: -0.12, z: 0.34 },
  footL: { x: 0.26, y: 0, z: 0.06 },
  footR: { x: -0.26, y: 0, z: 0.06 },
  presetName: 'Plié Centro',
};

const POSE_WING_HIGH_L: BodyPose = {
  pelvisOffset: { x: -0.03, y: 0.0, z: 0 },
  torsoTiltDeg: -9,
  torsoLeanDeg: -4,
  torsoTwistDeg: 12,
  headTiltDeg: 5,
  headTurnDeg: -8,
  rootYawDeg: 0,
  handL: { x: 0.24, y: 0.46, z: 0.12 },
  handR: { x: -0.44, y: -0.08, z: 0.12 },
  footL: { x: 0.18, y: 0, z: 0.04 },
  footR: { x: -0.22, y: 0, z: -0.06 },
  presetName: 'Diagonal Alta Izq.',
};

const POSE_CROSS_LUNGE_L: BodyPose = {
  pelvisOffset: { x: 0.09, y: -0.12, z: 0.06 },
  torsoTiltDeg: 11,
  torsoLeanDeg: 12,
  torsoTwistDeg: -22,
  headTiltDeg: -6,
  headTurnDeg: 18,
  rootYawDeg: 0,
  handL: { x: 0.46, y: 0.18, z: 0.16 },
  handR: { x: -0.34, y: -0.1, z: 0.28 },
  footL: { x: 0.34, y: 0, z: 0.2 },
  footR: { x: -0.22, y: 0, z: -0.18 },
  presetName: 'Zancada Cruce Izq.',
};

const POSE_MID_CROSS_REACH: BodyPose = {
  pelvisOffset: { x: 0.04, y: 0.14, z: 0.05 },
  torsoTiltDeg: 8,
  torsoLeanDeg: 6,
  torsoTwistDeg: -16,
  headTiltDeg: -5,
  headTurnDeg: 12,
  rootYawDeg: 15,
  handL: { x: 0.36, y: 0.36, z: 0.14 },
  handR: { x: -0.44, y: 0.08, z: 0.18 },
  footL: { x: 0.24, y: 0.16, z: 0.12 },
  footR: { x: -0.2, y: 0.08, z: -0.12 },
  presetName: 'Impulso Cruce',
};

const POSE_DIAMOND_HIT_L: BodyPose = {
  pelvisOffset: { x: 0.06, y: -0.05, z: 0 },
  torsoTiltDeg: 7,
  torsoLeanDeg: -5,
  torsoTwistDeg: 14,
  headTiltDeg: -5,
  headTurnDeg: -10,
  rootYawDeg: 0,
  handL: { x: 0.48, y: 0.06, z: 0.08 },
  handR: { x: -0.18, y: 0.34, z: 0.18 },
  footL: { x: 0.24, y: 0, z: 0.02 },
  footR: { x: -0.18, y: 0, z: 0.08 },
  presetName: 'Diamante Hit Izq.',
};

const POSE_SPRINT_ARRIVE: BodyPose = {
  pelvisOffset: { x: -0.05, y: -0.1, z: 0.08 },
  torsoTiltDeg: -6,
  torsoLeanDeg: 18,
  torsoTwistDeg: 16,
  headTiltDeg: 4,
  headTurnDeg: -8,
  rootYawDeg: 0,
  handL: { x: 0.24, y: 0.24, z: 0.32 },
  handR: { x: -0.34, y: -0.18, z: -0.22 },
  footL: { x: 0.16, y: 0, z: 0.28 },
  footR: { x: -0.18, y: 0.05, z: -0.26 },
  presetName: 'Llegada Sprint',
};

const POSE_FINALE_HIGH_V: BodyPose = {
  pelvisOffset: { x: 0, y: 0.0, z: 0 },
  torsoTiltDeg: 0,
  torsoLeanDeg: -6,
  torsoTwistDeg: 0,
  headTiltDeg: 0,
  headTurnDeg: 0,
  rootYawDeg: 0,
  handL: { x: 0.32, y: 0.42, z: 0.1 },
  handR: { x: -0.32, y: 0.42, z: 0.1 },
  footL: { x: 0.24, y: 0, z: 0.02 },
  footR: { x: -0.24, y: 0, z: 0.02 },
  presetName: 'Remate Final V',
};

const POSE_FINALE_LOW_V: BodyPose = {
  pelvisOffset: { x: 0, y: -0.14, z: 0.02 },
  torsoTiltDeg: 0,
  torsoLeanDeg: 6,
  torsoTwistDeg: 0,
  headTiltDeg: 0,
  headTurnDeg: 0,
  rootYawDeg: 0,
  handL: { x: 0.46, y: 0.12, z: 0.16 },
  handR: { x: -0.46, y: 0.12, z: 0.16 },
  footL: { x: 0.28, y: 0, z: 0.06 },
  footR: { x: -0.28, y: 0, z: 0.06 },
  presetName: 'Remate Bajo',
};

const POSE_BACK_OPEN: BodyPose = {
  pelvisOffset: { x: 0, y: -0.04, z: 0 },
  torsoTiltDeg: 0,
  torsoLeanDeg: -4,
  torsoTwistDeg: 18,
  headTiltDeg: 0,
  headTurnDeg: -22,
  rootYawDeg: 0,
  handL: { x: 0.42, y: 0.22, z: 0.06 },
  handR: { x: -0.42, y: 0.22, z: 0.06 },
  footL: { x: 0.22, y: 0, z: 0.02 },
  footR: { x: -0.22, y: 0, z: 0.02 },
  presetName: 'Espalda Abierta',
};

/**
 * Returns a fresh deep copy of the preloaded 120 BPM demo choreography.
 *
 * Includes:
 * - Intentional direct crossover collision between Maya (p1) and Liam (p2)
 *   during Keyframe 1 -> Keyframe 2 at (0.0m, 3.2m), t = 2.0s.
 * - Intentional brisk wing sprint for Zara (p5) during Keyframe 2 -> Keyframe 3
 *   using easeInOutCubic so peak speed exceeds 3.5 m/s without colliding.
 * - Articulated body poses on every keyframe plus intermediate `poseTracks`
 *   so the Pose Studio opens with live choreography right away.
 */
export function createDemoChoreography(): ChoreographyProject {
  return {
    schemaVersion: 1,
    id: 'demo-stagecraft-showcase',
    name: 'Showcase Crossover (120 BPM)',
    stage: {
      widthMeters: 12,
      depthMeters: 8,
      gridStepMeters: 1,
      maxSafeSpeedMs: 3.5,
      defaultPerformerRadiusM: 0.45,
    },
    audio: {
      bpm: 120,
      offsetSec: 0,
      countsPerPhrase: 8,
      loopEnabled: false,
      loopStartSec: 0,
      loopEndSec: 12,
    },
    performers: [
      { id: 'p1', name: 'Maya', label: 'M', color: '#22D3EE', radiusMeters: 0.45 },
      { id: 'p2', name: 'Liam', label: 'L', color: '#F59E0B', radiusMeters: 0.45 },
      { id: 'p3', name: 'Aria', label: 'A', color: '#10B981', radiusMeters: 0.45 },
      { id: 'p4', name: 'Noah', label: 'N', color: '#FB7185', radiusMeters: 0.45 },
      { id: 'p5', name: 'Zara', label: 'Z', color: '#38BDF8', radiusMeters: 0.45 },
      { id: 'p6', name: 'Kai', label: 'K', color: '#A3E635', radiusMeters: 0.45 },
    ],
    keyframes: [
      {
        id: 'kf-1',
        name: 'Opening V',
        timeSec: 0,
        easing: 'easeInOutQuad',
        poses: {
          p1: { x: -3.0, y: 2.2, facingDeg: 0, bodyPose: POSE_OPEN_LEFT },
          p2: { x: 3.0, y: 2.2, facingDeg: 0, bodyPose: mirrorBodyPose(POSE_OPEN_LEFT) },
          p3: { x: 0.0, y: 1.3, facingDeg: 0, bodyPose: POSE_CENTER_CROUCH },
          p4: { x: -4.4, y: 4.6, facingDeg: 15, bodyPose: POSE_WING_HIGH_L },
          p5: { x: 4.4, y: 4.6, facingDeg: 345, bodyPose: mirrorBodyPose(POSE_WING_HIGH_L) },
          p6: { x: 0.0, y: 6.2, facingDeg: 0, bodyPose: POSE_FINALE_HIGH_V },
        },
      },
      {
        id: 'kf-2',
        name: 'Center Crossover',
        timeSec: 4,
        easing: 'easeInOutCubic',
        poses: {
          p1: { x: 3.0, y: 4.2, facingDeg: 0, bodyPose: POSE_CROSS_LUNGE_L },
          p2: { x: -3.0, y: 4.2, facingDeg: 0, bodyPose: mirrorBodyPose(POSE_CROSS_LUNGE_L) },
          p3: { x: 0.0, y: 1.5, facingDeg: 0, bodyPose: POSE_CENTER_CROUCH },
          p4: { x: -4.5, y: 6.2, facingDeg: 0, bodyPose: POSE_DIAMOND_HIT_L },
          p5: { x: 4.5, y: 6.2, facingDeg: 0, bodyPose: mirrorBodyPose(POSE_DIAMOND_HIT_L) },
          p6: { x: 0.0, y: 6.9, facingDeg: 180, bodyPose: POSE_BACK_OPEN },
        },
      },
      {
        id: 'kf-3',
        name: 'Diamond Spread',
        timeSec: 8,
        easing: 'linear',
        poses: {
          p1: { x: 3.0, y: 5.4, facingDeg: 330, bodyPose: POSE_DIAMOND_HIT_L },
          p2: { x: -3.0, y: 5.4, facingDeg: 30, bodyPose: mirrorBodyPose(POSE_DIAMOND_HIT_L) },
          p3: { x: 0.0, y: 1.6, facingDeg: 0, bodyPose: POSE_FINALE_HIGH_V },
          p4: { x: -4.5, y: 2.2, facingDeg: 0, bodyPose: POSE_WING_HIGH_L },
          p5: { x: 4.6, y: 0.95, facingDeg: 0, bodyPose: POSE_SPRINT_ARRIVE },
          p6: { x: 0.0, y: 6.4, facingDeg: 0, bodyPose: mirrorBodyPose(POSE_CROSS_LUNGE_L) },
        },
      },
      {
        id: 'kf-4',
        name: 'Finale Line',
        timeSec: 12,
        easing: 'linear',
        poses: {
          p1: { x: 2.7, y: 2.4, facingDeg: 0, bodyPose: POSE_FINALE_HIGH_V },
          p2: { x: -2.7, y: 2.4, facingDeg: 0, bodyPose: POSE_FINALE_HIGH_V },
          p3: { x: -0.9, y: 2.0, facingDeg: 0, bodyPose: POSE_FINALE_LOW_V },
          p4: { x: -4.5, y: 2.2, facingDeg: 0, bodyPose: POSE_WING_HIGH_L },
          p5: { x: 4.5, y: 2.2, facingDeg: 0, bodyPose: mirrorBodyPose(POSE_WING_HIGH_L) },
          p6: { x: 0.9, y: 2.6, facingDeg: 0, bodyPose: POSE_FINALE_LOW_V },
        },
      },
    ],
    poseTracks: {
      p1: [
        {
          id: 'demo-pose-p1-1',
          timeSec: 2,
          easing: 'easeInOutQuad',
          name: 'Impulso Cruce',
          pose: POSE_MID_CROSS_REACH,
        },
        {
          id: 'demo-pose-p1-2',
          timeSec: 6,
          easing: 'easeInOutCubic',
          name: 'Remate Alto',
          pose: POSE_FINALE_HIGH_V,
        },
      ],
      p2: [
        {
          id: 'demo-pose-p2-1',
          timeSec: 2,
          easing: 'easeInOutQuad',
          name: 'Impulso Cruce Espejo',
          pose: mirrorBodyPose(POSE_MID_CROSS_REACH),
        },
      ],
      p3: [
        {
          id: 'demo-pose-p3-1',
          timeSec: 2,
          easing: 'easeInOutQuad',
          name: 'Apertura Centro',
          pose: POSE_FINALE_HIGH_V,
        },
        {
          id: 'demo-pose-p3-2',
          timeSec: 10,
          easing: 'easeInOutQuad',
          name: 'Transición Baja',
          pose: POSE_CENTER_CROUCH,
        },
      ],
    },
    stepClips: {
      p1: [
        {
          id: 'demo-step-p1-1',
          presetId: 'arm-wave',
          startTimeSec: 4.25,
          endTimeSec: 5.75,
          beatsPerCycle: 4,
          intensity: 1,
        },
        {
          id: 'demo-step-p1-2',
          presetId: 'basic-groove',
          startTimeSec: 8.5,
          endTimeSec: 11.5,
          beatsPerCycle: 2,
          intensity: 0.9,
        },
      ],
      p2: [
        {
          id: 'demo-step-p2-1',
          presetId: 'arm-wave',
          startTimeSec: 4.25,
          endTimeSec: 5.75,
          beatsPerCycle: 4,
          intensity: 1,
          mirrored: true,
        },
        {
          id: 'demo-step-p2-2',
          presetId: 'basic-groove',
          startTimeSec: 8.5,
          endTimeSec: 11.5,
          beatsPerCycle: 2,
          intensity: 0.9,
          mirrored: true,
        },
      ],
      p3: [
        {
          id: 'demo-step-p3-1',
          presetId: 'basic-groove',
          startTimeSec: 0.25,
          endTimeSec: 1.75,
          beatsPerCycle: 2,
          intensity: 0.85,
        },
        {
          id: 'demo-step-p3-2',
          presetId: 'spin-turn',
          startTimeSec: 4.0,
          endTimeSec: 7.75,
          beatsPerCycle: 4,
          intensity: 1,
        },
      ],
      p4: [
        {
          id: 'demo-step-p4-1',
          presetId: 'side-step',
          startTimeSec: 0.5,
          endTimeSec: 3.75,
          beatsPerCycle: 4,
          intensity: 0.95,
        },
        {
          id: 'demo-step-p4-2',
          presetId: 'vogue-hit',
          startTimeSec: 8.25,
          endTimeSec: 11.75,
          beatsPerCycle: 4,
          intensity: 1,
        },
      ],
      p5: [
        {
          id: 'demo-step-p5-1',
          presetId: 'side-step',
          startTimeSec: 0.5,
          endTimeSec: 3.75,
          beatsPerCycle: 4,
          intensity: 0.95,
          mirrored: true,
        },
        {
          id: 'demo-step-p5-2',
          presetId: 'walk-stride',
          startTimeSec: 4.25,
          endTimeSec: 7.75,
          beatsPerCycle: 2,
          intensity: 1,
        },
      ],
      p6: [
        {
          id: 'demo-step-p6-1',
          presetId: 'jump-pop',
          startTimeSec: 0.5,
          endTimeSec: 3.5,
          beatsPerCycle: 2,
          intensity: 0.95,
        },
        {
          id: 'demo-step-p6-2',
          presetId: 'box-step',
          startTimeSec: 8.25,
          endTimeSec: 11.75,
          beatsPerCycle: 4,
          intensity: 0.95,
        },
      ],
    },
  };
}
