import { describe, expect, it } from 'vitest';
import {
  computePoseViewport,
  dancerLocalToWorld,
  projectWorldToScreen,
  screenToDancerLocalOnDepth,
  worldToDancerLocal,
} from '../poseViewport.ts';
import type { StageConfig, Vec3Meters } from '../../types/choreography.ts';

const STAGE: StageConfig = {
  widthMeters: 12,
  depthMeters: 8,
  gridStepMeters: 1,
  maxSafeSpeedMs: 3.5,
  defaultPerformerRadiusM: 0.45,
};

describe('poseViewport projection and unprojection', () => {
  it('round-trips dancerLocalToWorld and worldToDancerLocal across facing angles', () => {
    const local: Vec3Meters = { x: 0.34, y: 1.27, z: -0.19 };
    const facings = [0, 35, 90, 180, 270];

    for (const totalYawDeg of facings) {
      const world = dancerLocalToWorld(local, -2.5, 3.2, STAGE.depthMeters, totalYawDeg);
      const back = worldToDancerLocal(world, -2.5, 3.2, STAGE.depthMeters, totalYawDeg);
      expect(back.x).toBeCloseTo(local.x, 8);
      expect(back.y).toBeCloseTo(local.y, 8);
      expect(back.z).toBeCloseTo(local.z, 8);
    }
  });

  it('round-trips projectWorldToScreen and screenToDancerLocalOnDepth across camera yaws in solo and group scopes', () => {
    const local: Vec3Meters = { x: 0.28, y: 1.42, z: 0.16 };
    const yaws = [0, 35, 90, 180, -45];
    const scopes = ['solo', 'group'] as const;

    for (const scope of scopes) {
      const placement =
        scope === 'solo'
          ? { stageX: 0, stageY: 0, totalYawDeg: 25 }
          : { stageX: -3.0, stageY: 2.2, totalYawDeg: 40 };
      const depthRef = scope === 'solo' ? 0 : STAGE.depthMeters;

      for (const yaw of yaws) {
        const vp = computePoseViewport(960, 640, STAGE, scope, yaw);
        const world = dancerLocalToWorld(
          local,
          placement.stageX,
          placement.stageY,
          depthRef,
          placement.totalYawDeg,
        );
        const screen = projectWorldToScreen(vp, world);
        const backLocal = screenToDancerLocalOnDepth(
          vp,
          screen.x,
          screen.y,
          screen.depth,
          placement,
        );
        expect(backLocal.x).toBeCloseTo(local.x, 5);
        expect(backLocal.y).toBeCloseTo(local.y, 5);
        expect(backLocal.z).toBeCloseTo(local.z, 5);
      }
    }
  });
});
