import { clamp01 } from './easing.ts';
import {
  NEUTRAL_A_POSE,
  blendBodyPoses,
  clampBodyPose,
  cloneBodyPose,
  mirrorBodyPose,
} from './skeletonKinematics.ts';
import type {
  BodyPose,
  DanceStepPresetId,
  StaticPosePresetId,
  Vec3Meters,
} from '../types/choreography.ts';

export interface StaticPosePresetMeta {
  id: StaticPosePresetId;
  name: string;
  category: 'base' | 'dinamica' | 'remate';
  description: string;
  pose: BodyPose;
}

export interface DanceStepPresetMeta {
  id: DanceStepPresetId;
  name: string;
  defaultBeatsPerCycle: number;
  accentColor: string;
  description: string;
}

const LUNGE_RIGHT_POSE: BodyPose = {
  pelvisOffset: { x: -0.08, y: -0.14, z: 0.04 },
  torsoTiltDeg: -10,
  torsoLeanDeg: 10,
  torsoTwistDeg: 16,
  headTiltDeg: 5,
  headTurnDeg: -12,
  rootYawDeg: 0,
  handL: { x: 0.34, y: -0.1, z: 0.28 },
  handR: { x: -0.46, y: 0.18, z: 0.18 },
  footL: { x: 0.2, y: 0, z: -0.2 },
  footR: { x: -0.34, y: 0, z: 0.24 },
  presetName: 'Zancada Derecha',
};

export const STATIC_POSE_PRESETS: ReadonlyArray<StaticPosePresetMeta> = [
  {
    id: 'neutral',
    name: 'Neutra (A-Pose)',
    category: 'base',
    description: 'Postura base equilibrada para transiciones limpias.',
    pose: cloneBodyPose(NEUTRAL_A_POSE),
  },
  {
    id: 'arms-up',
    name: 'Brazos Arriba',
    category: 'remate',
    description: 'Apertura alta en V con proyección al público.',
    pose: {
      pelvisOffset: { x: 0, y: 0, z: 0 },
      torsoTiltDeg: 0,
      torsoLeanDeg: -6,
      torsoTwistDeg: 0,
      headTiltDeg: 0,
      headTurnDeg: 0,
      rootYawDeg: 0,
      handL: { x: 0.32, y: 0.44, z: 0.1 },
      handR: { x: -0.32, y: 0.44, z: 0.1 },
      footL: { x: 0.22, y: 0, z: 0.02 },
      footR: { x: -0.22, y: 0, z: 0.02 },
      presetName: 'Brazos Arriba',
    },
  },
  {
    id: 't-pose',
    name: 'Extensión en T',
    category: 'base',
    description: 'Brazos horizontales simétricos para líneas limpias.',
    pose: {
      pelvisOffset: { x: 0, y: 0, z: 0 },
      torsoTiltDeg: 0,
      torsoLeanDeg: 0,
      torsoTwistDeg: 0,
      headTiltDeg: 0,
      headTurnDeg: 0,
      rootYawDeg: 0,
      handL: { x: 0.52, y: 0, z: 0.02 },
      handR: { x: -0.52, y: 0, z: 0.02 },
      footL: { x: 0.14, y: 0, z: 0.02 },
      footR: { x: -0.14, y: 0, z: 0.02 },
      presetName: 'Extensión en T',
    },
  },
  {
    id: 'lunge-right',
    name: 'Zancada Derecha',
    category: 'dinamica',
    description: 'Carga de peso a la derecha con diagonal de brazos.',
    pose: cloneBodyPose(LUNGE_RIGHT_POSE),
  },
  {
    id: 'lunge-left',
    name: 'Zancada Izquierda',
    category: 'dinamica',
    description: 'Carga de peso a la izquierda con diagonal de brazos.',
    pose: {
      ...mirrorBodyPose(LUNGE_RIGHT_POSE),
      presetName: 'Zancada Izquierda',
    },
  },
  {
    id: 'jump-star',
    name: 'Salto Estrella',
    category: 'remate',
    description: 'Elevación aérea con apertura simétrica en X.',
    pose: {
      pelvisOffset: { x: 0, y: 0.34, z: 0 },
      torsoTiltDeg: 0,
      torsoLeanDeg: -4,
      torsoTwistDeg: 0,
      headTiltDeg: 0,
      headTurnDeg: 0,
      rootYawDeg: 0,
      handL: { x: 0.42, y: 0.34, z: 0.04 },
      handR: { x: -0.42, y: 0.34, z: 0.04 },
      footL: { x: 0.36, y: 0.26, z: 0 },
      footR: { x: -0.36, y: 0.26, z: 0 },
      presetName: 'Salto Estrella',
    },
  },
  {
    id: 'crouch-low',
    name: 'Plié / Nivel Bajo',
    category: 'dinamica',
    description: 'Centro de gravedad bajo para contraste de alturas.',
    pose: {
      pelvisOffset: { x: 0, y: -0.28, z: 0.05 },
      torsoTiltDeg: 0,
      torsoLeanDeg: 18,
      torsoTwistDeg: 0,
      headTiltDeg: 0,
      headTurnDeg: 0,
      rootYawDeg: 0,
      handL: { x: 0.26, y: -0.14, z: 0.34 },
      handR: { x: -0.26, y: -0.14, z: 0.34 },
      footL: { x: 0.28, y: 0, z: 0.06 },
      footR: { x: -0.28, y: 0, z: 0.06 },
      presetName: 'Plié / Nivel Bajo',
    },
  },
  {
    id: 'arabesque',
    name: 'Balance / Arabesque',
    category: 'dinamica',
    description: 'Equilibrio en una pierna con pierna posterior elevada.',
    pose: {
      pelvisOffset: { x: -0.04, y: 0.02, z: 0.04 },
      torsoTiltDeg: -6,
      torsoLeanDeg: 22,
      torsoTwistDeg: 0,
      headTiltDeg: 4,
      headTurnDeg: 0,
      rootYawDeg: 0,
      handL: { x: 0.34, y: 0.12, z: -0.38 },
      handR: { x: -0.08, y: 0.18, z: 0.48 },
      footL: { x: 0.1, y: 0.52, z: -0.56 },
      footR: { x: -0.06, y: 0, z: 0.02 },
      presetName: 'Balance / Arabesque',
    },
  },
  {
    id: 'hip-pop',
    name: 'Actitud Cadera',
    category: 'base',
    description: 'Contraposto con cadera marcada y brazo elevado.',
    pose: {
      pelvisOffset: { x: 0.11, y: -0.04, z: 0.02 },
      torsoTiltDeg: -9,
      torsoLeanDeg: 0,
      torsoTwistDeg: 16,
      headTiltDeg: 8,
      headTurnDeg: -14,
      rootYawDeg: 0,
      handL: { x: 0.12, y: -0.36, z: 0.16 },
      handR: { x: -0.44, y: 0.12, z: 0.18 },
      footL: { x: 0.22, y: 0, z: 0.04 },
      footR: { x: -0.16, y: 0, z: -0.06 },
      presetName: 'Actitud Cadera',
    },
  },
  {
    id: 'finale-hit',
    name: 'Remate Final',
    category: 'remate',
    description: 'Pose asimétrica de cierre con torsión y mirada firme.',
    pose: {
      pelvisOffset: { x: 0.05, y: -0.1, z: 0.03 },
      torsoTiltDeg: 9,
      torsoLeanDeg: -5,
      torsoTwistDeg: -20,
      headTiltDeg: -4,
      headTurnDeg: 18,
      rootYawDeg: 0,
      handL: { x: 0.34, y: 0.44, z: 0.14 },
      handR: { x: -0.46, y: -0.16, z: 0.18 },
      footL: { x: 0.3, y: 0, z: 0.08 },
      footR: { x: -0.26, y: 0, z: -0.08 },
      presetName: 'Remate Final',
    },
  },
];

export const DANCE_STEP_PRESETS: ReadonlyArray<DanceStepPresetMeta> = [
  {
    id: 'basic-groove',
    name: 'Groove Básico',
    defaultBeatsPerCycle: 2,
    accentColor: '#10B981',
    description: 'Rebote de rodillas en pulso doble con balanceo rítmico.',
  },
  {
    id: 'side-step',
    name: 'Paso Lateral',
    defaultBeatsPerCycle: 4,
    accentColor: '#22D3EE',
    description: 'Step-touch lateral con transferencia de peso y brazos.',
  },
  {
    id: 'box-step',
    name: 'Paso en Caja',
    defaultBeatsPerCycle: 4,
    accentColor: '#38BDF8',
    description: 'Ciclo en 4 beats: adelante, cruza, atrás y abre.',
  },
  {
    id: 'spin-turn',
    name: 'Giro Coreográfico',
    defaultBeatsPerCycle: 4,
    accentColor: '#F59E0B',
    description: 'Preparación, giro 360° independiente de facing y remate.',
  },
  {
    id: 'jump-pop',
    name: 'Salto y Rebote',
    defaultBeatsPerCycle: 2,
    accentColor: '#FB7185',
    description: 'Plié de impulso, salto en el pulso y aterrizaje suave.',
  },
  {
    id: 'arm-wave',
    name: 'Wave de Brazos',
    defaultBeatsPerCycle: 4,
    accentColor: '#A855F7',
    description: 'Onda fluida de mano izquierda a derecha pasando por torso.',
  },
  {
    id: 'walk-stride',
    name: 'Caminata Escénica',
    defaultBeatsPerCycle: 2,
    accentColor: '#34D399',
    description: 'Zancada alternada con braceo cruzado y torsión sutil.',
  },
  {
    id: 'vogue-hit',
    name: 'Marcaje / Hit',
    defaultBeatsPerCycle: 4,
    accentColor: '#F472B6',
    description: '4 marcajes angulares precisos encadenados por beat.',
  },
];

export function getStaticPosePreset(id: StaticPosePresetId): BodyPose {
  const found = STATIC_POSE_PRESETS.find((item) => item.id === id) ?? STATIC_POSE_PRESETS[0];
  return cloneBodyPose(found.pose);
}

export function getDanceStepPresetMeta(id: DanceStepPresetId): DanceStepPresetMeta {
  return DANCE_STEP_PRESETS.find((item) => item.id === id) ?? DANCE_STEP_PRESETS[0];
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

function smoothstep(t: number): number {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
}

function wrapPhase(phase: number): number {
  if (!Number.isFinite(phase)) return 0;
  const wrapped = ((phase % 1) + 1) % 1;
  return wrapped >= 1 ? 0 : wrapped;
}

function blendPeriodicPoses(poses: ReadonlyArray<BodyPose>, p: number, sharpness = 1): BodyPose {
  const n = poses.length;
  const scaled = p * n;
  const idx = Math.floor(scaled) % n;
  const nextIdx = (idx + 1) % n;
  const local = scaled - Math.floor(scaled);
  const eased =
    sharpness > 1 ? smoothstep(clamp01((local - (1 - 1 / sharpness) * 0.5) * sharpness)) : smoothstep(local);
  return blendBodyPoses(poses[idx], poses[nextIdx], eased);
}

const BOX_CORNERS: ReadonlyArray<BodyPose> = [
  // Beat 1: step forward-left
  {
    pelvisOffset: { x: 0.08, y: -0.06, z: 0.1 },
    torsoTiltDeg: 5,
    torsoLeanDeg: 6,
    torsoTwistDeg: -8,
    headTiltDeg: 0,
    headTurnDeg: 6,
    rootYawDeg: 0,
    handL: { x: 0.34, y: -0.14, z: 0.26 },
    handR: { x: -0.34, y: -0.24, z: 0.18 },
    footL: { x: 0.22, y: 0, z: 0.24 },
    footR: { x: -0.14, y: 0, z: -0.08 },
  },
  // Beat 2: cross right over left
  {
    pelvisOffset: { x: -0.02, y: -0.1, z: 0.12 },
    torsoTiltDeg: -6,
    torsoLeanDeg: 8,
    torsoTwistDeg: 14,
    headTiltDeg: 3,
    headTurnDeg: -8,
    rootYawDeg: 0,
    handL: { x: 0.26, y: -0.26, z: 0.22 },
    handR: { x: -0.18, y: -0.06, z: 0.36 },
    footL: { x: 0.18, y: 0, z: 0.16 },
    footR: { x: 0.12, y: 0, z: 0.26 },
  },
  // Beat 3: step back-left
  {
    pelvisOffset: { x: 0.08, y: -0.08, z: -0.08 },
    torsoTiltDeg: 6,
    torsoLeanDeg: -4,
    torsoTwistDeg: -10,
    headTiltDeg: -3,
    headTurnDeg: 6,
    rootYawDeg: 0,
    handL: { x: 0.4, y: -0.06, z: 0.12 },
    handR: { x: -0.26, y: -0.28, z: 0.2 },
    footL: { x: 0.22, y: 0, z: -0.22 },
    footR: { x: -0.12, y: 0, z: 0.1 },
  },
  // Beat 4: open right to neutral ready
  {
    pelvisOffset: { x: -0.06, y: -0.04, z: -0.04 },
    torsoTiltDeg: -5,
    torsoLeanDeg: 2,
    torsoTwistDeg: 6,
    headTiltDeg: 0,
    headTurnDeg: -4,
    rootYawDeg: 0,
    handL: { x: 0.28, y: -0.32, z: 0.12 },
    handR: { x: -0.38, y: -0.12, z: 0.18 },
    footL: { x: 0.16, y: 0, z: -0.06 },
    footR: { x: -0.26, y: 0, z: -0.06 },
  },
];

const VOGUE_POSES: ReadonlyArray<BodyPose> = [
  // 1: frame head
  {
    pelvisOffset: { x: 0.06, y: -0.06, z: 0 },
    torsoTiltDeg: -8,
    torsoLeanDeg: -4,
    torsoTwistDeg: 16,
    headTiltDeg: 8,
    headTurnDeg: -12,
    rootYawDeg: 0,
    handL: { x: 0.06, y: 0.34, z: 0.18 },
    handR: { x: -0.06, y: 0.14, z: 0.2 },
    elbowPoleL: 0.55,
    elbowPoleR: -0.55,
    footL: { x: 0.22, y: 0, z: 0.06 },
    footR: { x: -0.18, y: 0, z: -0.06 },
  },
  // 2: diagonal punch
  {
    pelvisOffset: { x: -0.08, y: -0.12, z: 0.04 },
    torsoTiltDeg: 11,
    torsoLeanDeg: 8,
    torsoTwistDeg: -22,
    headTiltDeg: -6,
    headTurnDeg: 16,
    rootYawDeg: 0,
    handL: { x: 0.42, y: 0.38, z: 0.14 },
    handR: { x: -0.44, y: -0.2, z: 0.16 },
    footL: { x: 0.26, y: 0, z: 0.12 },
    footR: { x: -0.26, y: 0, z: -0.08 },
  },
  // 3: sharp chest cross
  {
    pelvisOffset: { x: 0, y: -0.1, z: 0.02 },
    torsoTiltDeg: 0,
    torsoLeanDeg: 6,
    torsoTwistDeg: 0,
    headTiltDeg: -6,
    headTurnDeg: 0,
    rootYawDeg: 0,
    handL: { x: -0.12, y: -0.04, z: 0.28 },
    handR: { x: 0.12, y: -0.14, z: 0.28 },
    elbowPoleL: 0.4,
    elbowPoleR: -0.4,
    footL: { x: 0.16, y: 0, z: 0.02 },
    footR: { x: -0.16, y: 0, z: 0.02 },
  },
  // 4: wide crown
  {
    pelvisOffset: { x: 0.05, y: -0.04, z: 0 },
    torsoTiltDeg: 7,
    torsoLeanDeg: -6,
    torsoTwistDeg: 12,
    headTiltDeg: 5,
    headTurnDeg: -10,
    rootYawDeg: 0,
    handL: { x: 0.38, y: 0.26, z: 0.08 },
    handR: { x: -0.38, y: 0.26, z: 0.08 },
    elbowPoleL: 0.65,
    elbowPoleR: -0.65,
    footL: { x: 0.24, y: 0, z: -0.04 },
    footR: { x: -0.24, y: 0, z: 0.08 },
  },
];

function scalePoseAroundNeutral(rawPose: BodyPose, factor: number): BodyPose {
  const n = NEUTRAL_A_POSE;
  const sVec = (v: Vec3Meters, base: Vec3Meters): Vec3Meters => ({
    x: base.x + (v.x - base.x) * factor,
    y: base.y + (v.y - base.y) * factor,
    z: base.z + (v.z - base.z) * factor,
  });

  return clampBodyPose({
    pelvisOffset: sVec(rawPose.pelvisOffset, n.pelvisOffset),
    torsoTiltDeg: rawPose.torsoTiltDeg * factor,
    torsoLeanDeg: rawPose.torsoLeanDeg * factor,
    torsoTwistDeg: rawPose.torsoTwistDeg * factor,
    headTiltDeg: rawPose.headTiltDeg * factor,
    headTurnDeg: rawPose.headTurnDeg * factor,
    rootYawDeg: rawPose.rootYawDeg,
    handL: sVec(rawPose.handL, n.handL),
    handR: sVec(rawPose.handR, n.handR),
    footL: {
      x: n.footL.x + (rawPose.footL.x - n.footL.x) * factor,
      y: Math.max(0, rawPose.footL.y * factor),
      z: n.footL.z + (rawPose.footL.z - n.footL.z) * factor,
    },
    footR: {
      x: n.footR.x + (rawPose.footR.x - n.footR.x) * factor,
      y: Math.max(0, rawPose.footR.y * factor),
      z: n.footR.z + (rawPose.footR.z - n.footR.z) * factor,
    },
    ...(rawPose.elbowPoleL !== undefined ? { elbowPoleL: rawPose.elbowPoleL * factor } : {}),
    ...(rawPose.elbowPoleR !== undefined ? { elbowPoleR: rawPose.elbowPoleR * factor } : {}),
    ...(rawPose.kneePoleL !== undefined ? { kneePoleL: rawPose.kneePoleL * factor } : {}),
    ...(rawPose.kneePoleR !== undefined ? { kneePoleR: rawPose.kneePoleR * factor } : {}),
  });
}

function evaluateRawCyclicStep(presetId: DanceStepPresetId, p: number): BodyPose {
  const tau = Math.PI * 2 * p;

  switch (presetId) {
    case 'basic-groove': {
      const bounce = (1 - Math.cos(2 * tau)) * 0.5;
      const sway = Math.sin(tau);
      return {
        pelvisOffset: { x: 0.06 * sway, y: -0.06 - 0.09 * bounce, z: 0.02 * bounce },
        torsoTiltDeg: 7 * sway,
        torsoLeanDeg: 4 + 6 * bounce,
        torsoTwistDeg: 12 * sway,
        headTiltDeg: -4 * sway,
        headTurnDeg: -6 * sway,
        rootYawDeg: 0,
        handL: { x: 0.3 + 0.08 * sway, y: -0.22 + 0.14 * bounce, z: 0.24 + 0.06 * sway },
        handR: { x: -0.3 + 0.08 * sway, y: -0.22 + 0.14 * (1 - bounce), z: 0.24 - 0.06 * sway },
        footL: { x: 0.2, y: 0, z: 0.03 },
        footR: { x: -0.2, y: 0, z: 0.03 },
      };
    }

    case 'side-step': {
      const sway = Math.sin(tau);
      const tapLift = Math.max(0, Math.sin(2 * tau)) * 0.07;
      const leftLift = sway < 0 ? tapLift : 0;
      const rightLift = sway > 0 ? tapLift : 0;
      return {
        pelvisOffset: {
          x: 0.18 * sway,
          y: -0.06 - 0.05 * Math.abs(sway),
          z: 0.02,
        },
        torsoTiltDeg: -8 * sway,
        torsoLeanDeg: 5,
        torsoTwistDeg: 10 * sway,
        headTiltDeg: 5 * sway,
        headTurnDeg: -6 * sway,
        rootYawDeg: 0,
        handL: { x: 0.36 + 0.08 * sway, y: -0.14 + 0.18 * sway, z: 0.18 - 0.1 * sway },
        handR: { x: -0.36 + 0.08 * sway, y: -0.14 - 0.18 * sway, z: 0.18 + 0.1 * sway },
        footL: { x: 0.2 + 0.16 * sway, y: leftLift, z: 0.04 },
        footR: { x: -0.2 + 0.16 * sway, y: rightLift, z: 0.04 },
      };
    }

    case 'box-step':
      return blendPeriodicPoses(BOX_CORNERS, p, 1.35);

    case 'spin-turn': {
      let yaw = 0;
      let pelvisY = 0;
      let armGather = 0;
      let kneeLift = 0;

      if (p < 0.18) {
        const u = smoothstep(p / 0.18);
        pelvisY = -0.12 * u;
        armGather = 0.25 * u;
        yaw = -18 * u;
      } else if (p < 0.82) {
        const u = smoothstep((p - 0.18) / 0.64);
        const rawYaw = -18 + u * 378;
        yaw = rawYaw >= 360 ? rawYaw - 360 : rawYaw;
        const arc = Math.sin(u * Math.PI);
        pelvisY = -0.12 * (1 - arc) + 0.06 * arc;
        armGather = 0.25 + 0.75 * arc;
        kneeLift = 0.26 * arc;
      } else {
        const u = smoothstep((p - 0.82) / 0.18);
        pelvisY = -0.06 * Math.sin(u * Math.PI);
        armGather = 0.25 * (1 - u);
        yaw = 0;
      }

      return {
        pelvisOffset: { x: 0, y: pelvisY, z: 0 },
        torsoTiltDeg: 0,
        torsoLeanDeg: 4 * (1 - armGather),
        torsoTwistDeg: 0,
        headTiltDeg: 0,
        headTurnDeg: 0,
        rootYawDeg: yaw,
        handL: { x: 0.44 - 0.3 * armGather, y: -0.04 + 0.12 * armGather, z: 0.12 + 0.18 * armGather },
        handR: { x: -0.44 + 0.3 * armGather, y: -0.04 + 0.12 * armGather, z: 0.12 + 0.18 * armGather },
        footL: { x: 0.18 - 0.08 * kneeLift, y: kneeLift, z: 0.06 + 0.12 * kneeLift },
        footR: { x: -0.14, y: 0, z: 0.02 },
      };
    }

    case 'jump-pop': {
      let pelvisY = 0;
      let feetY = 0;
      let armLift = -0.25;
      let lean = 0;
      let footSpread = 0.16;

      if (p < 0.25) {
        const u = smoothstep(p / 0.25);
        pelvisY = -0.22 * u;
        lean = 14 * u;
        armLift = -0.25 - 0.12 * u;
        footSpread = 0.16 + 0.08 * u;
      } else if (p < 0.7) {
        const u = (p - 0.25) / 0.45;
        const arc = Math.sin(u * Math.PI);
        pelvisY = -0.22 * (1 - Math.min(1, u * 3)) + 0.32 * arc;
        feetY = 0.22 * arc;
        armLift = -0.25 + 0.68 * arc;
        lean = -6 * arc;
        footSpread = 0.16 + 0.18 * arc;
      } else {
        const u = smoothstep((p - 0.7) / 0.3);
        const cushion = Math.sin(u * Math.PI);
        pelvisY = -0.14 * cushion;
        lean = 10 * cushion;
        armLift = -0.25;
        footSpread = 0.16 + 0.06 * cushion;
      }

      return {
        pelvisOffset: { x: 0, y: pelvisY, z: 0.02 },
        torsoTiltDeg: 0,
        torsoLeanDeg: lean,
        torsoTwistDeg: 0,
        headTiltDeg: 0,
        headTurnDeg: 0,
        rootYawDeg: 0,
        handL: { x: 0.3 + 0.12 * Math.max(0, armLift), y: armLift, z: 0.12 },
        handR: { x: -0.3 - 0.12 * Math.max(0, armLift), y: armLift, z: 0.12 },
        footL: { x: footSpread, y: feetY, z: 0.03 },
        footR: { x: -footSpread, y: feetY, z: 0.03 },
      };
    }

    case 'arm-wave': {
      const w0 = Math.sin(tau);
      const w1 = Math.sin(tau - 0.5);
      const w2 = Math.sin(tau - 1.0);
      const w3 = Math.sin(tau - 1.5);
      const w4 = Math.sin(tau - 2.0);
      return {
        pelvisOffset: { x: 0.04 * w2, y: -0.04 - 0.03 * Math.abs(w2), z: 0 },
        torsoTiltDeg: 9 * w2,
        torsoLeanDeg: 3 * Math.cos(tau - 1.0),
        torsoTwistDeg: 10 * w2,
        headTiltDeg: -5 * w2,
        headTurnDeg: 0,
        rootYawDeg: 0,
        handL: { x: 0.44, y: 0.08 + 0.26 * w0, z: 0.14 },
        handR: { x: -0.44, y: 0.08 + 0.26 * w4, z: 0.14 },
        elbowPoleL: 0.5 * w1,
        elbowPoleR: -0.5 * w3,
        footL: { x: 0.2, y: 0, z: 0.02 },
        footR: { x: -0.2, y: 0, z: 0.02 },
      };
    }

    case 'walk-stride': {
      const s = Math.sin(tau);
      const c = Math.cos(tau);
      return {
        pelvisOffset: { x: 0.03 * s, y: -0.03 + 0.03 * Math.abs(s), z: 0.02 },
        torsoTiltDeg: 3 * s,
        torsoLeanDeg: 7,
        torsoTwistDeg: -10 * s,
        headTiltDeg: 0,
        headTurnDeg: 6 * s,
        rootYawDeg: 0,
        handL: { x: 0.24, y: -0.3 + 0.08 * Math.abs(s), z: 0.08 - 0.24 * s },
        handR: { x: -0.24, y: -0.3 + 0.08 * Math.abs(s), z: 0.08 + 0.24 * s },
        footL: { x: 0.13, y: Math.max(0, c) * 0.11, z: 0.24 * s },
        footR: { x: -0.13, y: Math.max(0, -c) * 0.11, z: -0.24 * s },
      };
    }

    case 'vogue-hit':
      return blendPeriodicPoses(VOGUE_POSES, p, 3.2);
  }
}

/**
 * Evaluates a BPM-synced cyclic dance step preset at normalized phase [0..1).
 * Periodic by construction so phase 0 and phase 1 match without popping.
 */
export function evaluateDanceStepPreset(
  presetId: DanceStepPresetId,
  cyclePhase01: number,
  intensity = 1,
  mirrored = false,
): BodyPose {
  const p = wrapPhase(cyclePhase01);
  const safeIntensity = clamp(intensity, 0.1, 2.0);
  const meta = getDanceStepPresetMeta(presetId);
  const raw = evaluateRawCyclicStep(presetId, p);

  let shaped: BodyPose;
  if (safeIntensity <= 1) {
    shaped = blendBodyPoses(NEUTRAL_A_POSE, raw, safeIntensity);
  } else {
    shaped = scalePoseAroundNeutral(raw, safeIntensity);
  }

  const finalPose = mirrored ? mirrorBodyPose(shaped) : shaped;
  return {
    ...finalPose,
    presetName: meta.name,
  };
}

/**
 * Blends a cyclic step pose over an underlying keyframed base pose.
 */
export function blendStepOverBasePose(
  basePose: BodyPose,
  stepPose: BodyPose,
  weight: number,
): BodyPose {
  const w = clamp01(weight);
  const blended = blendBodyPoses(basePose, stepPose, w);
  if (w >= 0.45 && stepPose.presetName) {
    return { ...blended, presetName: stepPose.presetName };
  }
  return blended;
}

/**
 * Computes subtle directional walk or side-step motion when a dancer translates
 * across Stage 2D without an explicit step clip assigned.
 */
export function evaluateDirectionalAutoWalk(
  beat: number,
  speedMs: number,
  travelDx: number,
  travelDy: number,
  facingDeg: number,
): { pose: BodyPose; weight: number } | null {
  if (!Number.isFinite(speedMs) || speedMs <= 0.15) return null;
  const travelLen = Math.hypot(travelDx, travelDy);
  if (travelLen < 1e-5) return null;

  const tx = travelDx / travelLen;
  const ty = travelDy / travelLen;

  // Stage 2D convention from SPEC.md: 0 deg faces Downstage (0, -1), 90 deg faces Stage Left (+1, 0)
  const fRad = (facingDeg * Math.PI) / 180;
  const fwdX = Math.sin(fRad);
  const fwdY = -Math.cos(fRad);
  const leftX = Math.cos(fRad);
  const leftY = Math.sin(fRad);

  const forwardComp = tx * fwdX + ty * fwdY;
  const lateralComp = tx * leftX + ty * leftY;

  const phase = wrapPhase(beat / 2);
  const intensity = clamp((speedMs - 0.12) / 2.2, 0.2, 0.85);

  const pose =
    Math.abs(lateralComp) > Math.abs(forwardComp) * 1.15
      ? evaluateDanceStepPreset('side-step', phase, intensity, lateralComp < 0)
      : evaluateDanceStepPreset(
          'walk-stride',
          forwardComp < -0.2 ? 1 - phase : phase,
          intensity,
          false,
        );

  return {
    pose,
    weight: Math.min(0.45, (speedMs - 0.15) / 2.8),
  };
}
