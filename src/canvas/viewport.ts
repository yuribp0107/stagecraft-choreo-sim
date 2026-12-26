import type { StageConfig, StageViewMode, Vec2Meters } from '../types/choreography.ts';

export interface StageViewport {
  canvasWidth: number;
  canvasHeight: number;
  stageLeft: number;
  stageTop: number;
  stageWidthPx: number;
  stageHeightPx: number;
  pxPerMeter: number;
  viewMode: StageViewMode;
  stage: StageConfig;
}

/**
 * Computes a centered, aspect-preserving pixel viewport for the physical stage floor
 * inside the given canvas CSS dimensions.
 */
export function computeStageViewport(
  canvasWidth: number,
  canvasHeight: number,
  stage: StageConfig,
  viewMode: StageViewMode,
  paddingPx = 56,
): StageViewport {
  const safeCanvasW = Math.max(1, canvasWidth);
  const safeCanvasH = Math.max(1, canvasHeight);
  const safeStageW = Math.max(1, stage.widthMeters);
  const safeStageD = Math.max(1, stage.depthMeters);

  const effectivePadX =
    safeCanvasW > paddingPx * 2 + 20 ? paddingPx : Math.max(0, (safeCanvasW - 20) * 0.5);
  const effectivePadY =
    safeCanvasH > paddingPx * 2 + 20 ? paddingPx : Math.max(0, (safeCanvasH - 20) * 0.5);

  const availW = Math.max(1, safeCanvasW - effectivePadX * 2);
  const availH = Math.max(1, safeCanvasH - effectivePadY * 2);

  const pxPerMeter = Math.min(availW / safeStageW, availH / safeStageD);
  const stageWidthPx = safeStageW * pxPerMeter;
  const stageHeightPx = safeStageD * pxPerMeter;

  const stageLeft = (safeCanvasW - stageWidthPx) * 0.5;
  const stageTop = (safeCanvasH - stageHeightPx) * 0.5;

  return {
    canvasWidth: safeCanvasW,
    canvasHeight: safeCanvasH,
    stageLeft,
    stageTop,
    stageWidthPx,
    stageHeightPx,
    pxPerMeter,
    viewMode,
    stage,
  };
}

/**
 * Maps real-world stage coordinates (meters) to canvas CSS pixels.
 *
 * - Audience view: x = -W/2 left, x = +W/2 right, y = depth (Upstage) top, y = 0 (Downstage) bottom.
 * - Mirror view (180° flip): x = +W/2 (Stage Left) left, x = -W/2 (Stage Right) right,
 *   y = 0 (Downstage/Mirror) top, y = depth (Upstage) bottom.
 */
export function stageToScreen(vp: StageViewport, pos: Vec2Meters): { x: number; y: number } {
  const halfW = vp.stage.widthMeters * 0.5;

  if (vp.viewMode === 'mirror') {
    return {
      x: vp.stageLeft + (halfW - pos.x) * vp.pxPerMeter,
      y: vp.stageTop + pos.y * vp.pxPerMeter,
    };
  }

  return {
    x: vp.stageLeft + (pos.x + halfW) * vp.pxPerMeter,
    y: vp.stageTop + (vp.stage.depthMeters - pos.y) * vp.pxPerMeter,
  };
}

/**
 * Exact inverse of `stageToScreen`: maps canvas CSS pixels back to stage coordinates (meters).
 */
export function screenToStage(vp: StageViewport, sx: number, sy: number): Vec2Meters {
  if (vp.pxPerMeter <= 0) {
    return { x: 0, y: 0 };
  }

  const halfW = vp.stage.widthMeters * 0.5;

  if (vp.viewMode === 'mirror') {
    return {
      x: halfW - (sx - vp.stageLeft) / vp.pxPerMeter,
      y: (sy - vp.stageTop) / vp.pxPerMeter,
    };
  }

  return {
    x: (sx - vp.stageLeft) / vp.pxPerMeter - halfW,
    y: vp.stage.depthMeters - (sy - vp.stageTop) / vp.pxPerMeter,
  };
}

/**
 * Scales a physical distance in meters to canvas CSS pixels.
 */
export function metersToPixels(vp: StageViewport, meters: number): number {
  return meters * vp.pxPerMeter;
}

/**
 * Converts stage facing angle (degrees) into canvas screen angle (radians).
 *
 * Stage convention:
 * - 0°   = Downstage (-y)
 * - 90°  = Stage Left (+x)
 * - 180° = Upstage (+y)
 * - 270° = Stage Right (-x)
 *
 * Projects the unit vector (sin(rad), -cos(rad)) through the active view orientation.
 */
export function facingDegToCanvasRad(facingDeg: number, viewMode: StageViewMode): number {
  const rad = (facingDeg * Math.PI) / 180;
  const vx = Math.sin(rad);
  const vy = -Math.cos(rad);

  const dxScreen = viewMode === 'mirror' ? -vx : vx;
  const dyScreen = viewMode === 'mirror' ? vy : -vy;

  return Math.atan2(dyScreen, dxScreen);
}
