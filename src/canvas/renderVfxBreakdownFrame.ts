import {
  DEFAULT_SAFE_ZONE_HUD_SPEC,
  evaluateTransitionSdf,
  evaluateVfxFrameState,
  evaluateVfxMotionPath,
  isPointInsideFramingWindow,
  sampleVfxMotionPath,
} from '../engine/vfxBreakdownEngine.ts';
import type {
  AuxPassId,
  BeatMapContract,
  EvaluatedVfxFrame,
  SafeZoneHudSpec,
  VfxMotionPath,
  VfxOrchestratorInputs,
  VfxPassId,
  VfxPointNorm,
  VfxPreviewLayer,
} from '../types/vfxBreakdown.ts';

export type MotionHandleId = 'start' | 'control' | 'end';

export interface RenderVfxFrameOptions {
  beatMap: BeatMapContract;
  inputs: VfxOrchestratorInputs;
  timeSec: number;
  previewLayer: VfxPreviewLayer;
  showHud: boolean;
  showSocialSafeZone: boolean;
  showMotionGizmo?: boolean;
  activeHandle?: MotionHandleId | null;
  hoveredHandle?: MotionHandleId | null;
  hudSpec?: SafeZoneHudSpec;
}

interface ProjectedJoint {
  x: number;
  y: number;
  z: number;
}

interface RigPose2D {
  pelvis: ProjectedJoint;
  spine: ProjectedJoint;
  chest: ProjectedJoint;
  head: ProjectedJoint;
  shoulderL: ProjectedJoint;
  elbowL: ProjectedJoint;
  handL: ProjectedJoint;
  shoulderR: ProjectedJoint;
  elbowR: ProjectedJoint;
  handR: ProjectedJoint;
  hipL: ProjectedJoint;
  kneeL: ProjectedJoint;
  footL: ProjectedJoint;
  hipR: ProjectedJoint;
  kneeR: ProjectedJoint;
  footR: ProjectedJoint;
  capePoints: Array<{ x: number; y: number }>;
}

function projectPoint(
  wx: number,
  wy: number,
  wz: number,
  w: number,
  h: number,
  orbitDeg: number,
  dollyMeters: number,
  subjectNorm: VfxPointNorm,
): ProjectedJoint {
  const rad = (orbitDeg * Math.PI) / 180;
  const rx = wx * Math.cos(rad) - wz * Math.sin(rad);
  const rz = wx * Math.sin(rad) + wz * Math.cos(rad);
  // Subtle perspective depth scaling as the technical position moves up/down the frame
  const depthFactor = 1 + (0.49 - subjectNorm.y) * 0.45;
  const camDist = dollyMeters * Math.max(0.72, Math.min(1.32, depthFactor)) + rz;
  const focal = h * 0.92;
  const scale = focal / Math.max(1.5, camDist);
  const anchorX = subjectNorm.x * w;
  const anchorY = subjectNorm.y * h + h * 0.09;
  return {
    x: anchorX + rx * scale,
    y: anchorY - (wy - 0.55) * scale,
    z: camDist,
  };
}

function buildDancerRig(
  w: number,
  h: number,
  timeSec: number,
  blend: number,
  introPose: 'T-pose' | 'A-pose',
  orbitDeg: number,
  dollyMeters: number,
  subjectNorm: VfxPointNorm,
): RigPose2D {
  const phase = timeSec * 2.4;
  const spin = Math.sin(phase * 0.65) * 0.35 * blend;
  const swayX = Math.sin(phase * 0.8) * 0.14 * blend;
  const bounceY = Math.abs(Math.sin(phase * 1.4)) * 0.07 * blend;

  const armDropNeutral = introPose === 'T-pose' ? 0.0 : -0.34;
  const armLHeight = (1 - blend) * armDropNeutral + blend * (0.24 * Math.sin(phase) + 0.12);
  const armRHeight = (1 - blend) * armDropNeutral + blend * (0.28 * Math.cos(phase * 0.9) - 0.05);

  const legStride = Math.sin(phase) * 0.24 * blend;
  const kneeLift = Math.max(0, Math.cos(phase)) * 0.16 * blend;

  const p = (wx: number, wy: number, wz: number) =>
    projectPoint(
      wx + swayX,
      wy + bounceY,
      wz,
      w,
      h,
      orbitDeg + spin * 42,
      dollyMeters,
      subjectNorm,
    );

  const pelvis = p(0, 0.96, 0);
  const spine = p(0.03 * blend * Math.sin(phase), 1.18, 0.02 * blend);
  const chest = p(0.05 * blend * Math.sin(phase), 1.42, 0.04 * blend);
  const head = p(0.06 * blend * Math.sin(phase), 1.66, 0.03 * blend);

  const shoulderL = p(-0.2, 1.4, -0.04 * blend);
  const elbowL = p(-0.46, 1.4 + armLHeight * 0.55, 0.08 * blend);
  const handL = p(-0.72 + 0.15 * blend * Math.cos(phase), 1.4 + armLHeight, 0.18 * blend);

  const shoulderR = p(0.2, 1.4, 0.04 * blend);
  const elbowR = p(0.46, 1.4 + armRHeight * 0.55, -0.08 * blend);
  const handR = p(0.72 - 0.12 * blend * Math.sin(phase), 1.4 + armRHeight, -0.14 * blend);

  const hipL = p(-0.11, 0.93, 0);
  const kneeL = p(-0.15 - legStride * 0.45, 0.5 + kneeLift, 0.14 * blend);
  const footL = p(-0.17 - legStride, 0.04 + kneeLift * 0.35, 0.06 * blend);

  const hipR = p(0.11, 0.93, 0);
  const kneeR = p(0.15 + legStride * 0.45, 0.5, -0.1 * blend);
  const footR = p(0.17 + legStride, 0.04, -0.08 * blend);

  // Flowing cloth coat/ribbon trailing behind motion
  const trail = -Math.cos(phase * 0.8) * 0.42 * blend;
  const capePoints = [
    shoulderL,
    shoulderR,
    p(0.32 + trail * 0.6, 0.72, -0.25 * blend),
    p(0.42 + trail, 0.28, -0.45 * blend),
    p(-0.12 + trail * 0.85, 0.22, -0.4 * blend),
    p(-0.36 + trail * 0.55, 0.66, -0.22 * blend),
  ].map((pt) => ({ x: pt.x, y: pt.y }));

  return {
    pelvis,
    spine,
    chest,
    head,
    shoulderL,
    elbowL,
    handL,
    shoulderR,
    elbowR,
    handR,
    hipL,
    kneeL,
    footL,
    hipR,
    kneeR,
    footR,
    capePoints,
  };
}

function drawPerspectiveFloorGrid(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  orbitDeg: number,
  lineColor: string,
  fillTop: string,
  fillBottom: string,
  drawContactTrails: boolean,
): void {
  const horizonY = h * 0.58;
  const grad = ctx.createLinearGradient(0, horizonY, 0, h);
  grad.addColorStop(0, fillTop);
  grad.addColorStop(1, fillBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, horizonY, w, h - horizonY);

  ctx.save();
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = Math.max(1, w / 540);
  const shift = ((orbitDeg / 90) % 1) * 0.5;
  for (let i = -8; i <= 8; i += 1) {
    const t = (i + shift) / 8;
    ctx.beginPath();
    ctx.moveTo(w * 0.5 + t * w * 0.14, horizonY);
    ctx.lineTo(w * 0.5 + t * w * 1.45, h);
    ctx.stroke();
  }
  for (let row = 1; row <= 10; row += 1) {
    const p = Math.pow(row / 10, 1.85);
    const y = horizonY + p * (h - horizonY);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  if (drawContactTrails) {
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.32)';
    ctx.lineWidth = Math.max(1.5, w / 360);
    ctx.beginPath();
    ctx.ellipse(w * 0.5, horizonY + (h - horizonY) * 0.36, w * 0.24, (h - horizonY) * 0.08, 0.12, 0.2, Math.PI * 1.75);
    ctx.stroke();
  }
  ctx.restore();
}

function drawArchitecturalArches(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  strokeStyle: string,
  fillStyle: string | null,
  lineWidth: number,
): void {
  const horizonY = h * 0.58;
  ctx.save();
  for (let k = 0; k < 3; k += 1) {
    const inset = (0.08 + k * 0.11) * w;
    const archW = w - inset * 2;
    const archTop = h * (0.12 + k * 0.085);
    ctx.beginPath();
    ctx.moveTo(inset, horizonY);
    ctx.lineTo(inset, archTop + archW * 0.32);
    ctx.quadraticCurveTo(w * 0.5, archTop - archW * 0.12, w - inset, archTop + archW * 0.32);
    ctx.lineTo(w - inset, horizonY);
    if (fillStyle) {
      ctx.fillStyle = fillStyle;
      ctx.fill();
    }
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
  ctx.restore();
}

function drawOctahedralBone(
  ctx: CanvasRenderingContext2D,
  a: ProjectedJoint,
  b: ProjectedJoint,
  color: string,
  alpha: number,
): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const nx = -dy / len;
  const ny = dx / len;
  const midX = a.x + dx * 0.25;
  const midY = a.y + dy * 0.25;
  const halfW = Math.min(len * 0.14, 11);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(midX + nx * halfW, midY + ny * halfW);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(midX - nx * halfW, midY - ny * halfW);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function drawSkeletonRig(
  ctx: CanvasRenderingContext2D,
  rig: RigPose2D,
  boneColor: string,
  jointGlow: string,
  alpha: number,
): void {
  const bones: Array<[ProjectedJoint, ProjectedJoint]> = [
    [rig.pelvis, rig.spine],
    [rig.spine, rig.chest],
    [rig.chest, rig.head],
    [rig.chest, rig.shoulderL],
    [rig.shoulderL, rig.elbowL],
    [rig.elbowL, rig.handL],
    [rig.chest, rig.shoulderR],
    [rig.shoulderR, rig.elbowR],
    [rig.elbowR, rig.handR],
    [rig.pelvis, rig.hipL],
    [rig.hipL, rig.kneeL],
    [rig.kneeL, rig.footL],
    [rig.pelvis, rig.hipR],
    [rig.hipR, rig.kneeR],
    [rig.kneeR, rig.footR],
  ];
  for (const [a, b] of bones) {
    drawOctahedralBone(ctx, a, b, boneColor, alpha);
  }
  const joints = [
    rig.pelvis,
    rig.chest,
    rig.head,
    rig.shoulderL,
    rig.elbowL,
    rig.handL,
    rig.shoulderR,
    rig.elbowR,
    rig.handR,
    rig.kneeL,
    rig.footL,
    rig.kneeR,
    rig.footR,
  ];
  ctx.save();
  ctx.globalAlpha = alpha;
  for (const j of joints) {
    ctx.beginPath();
    ctx.arc(j.x, j.y, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = jointGlow;
    ctx.fill();
  }
  ctx.restore();
}

function tracePerformerSilhouette(ctx: CanvasRenderingContext2D, rig: RigPose2D, scale: number): void {
  // Flowing secondary garment (cape/coat)
  ctx.beginPath();
  rig.capePoints.forEach((pt, idx) => {
    if (idx === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  });
  ctx.closePath();
  ctx.fill();

  // Torso polygon
  ctx.beginPath();
  ctx.moveTo(rig.shoulderL.x, rig.shoulderL.y);
  ctx.lineTo(rig.shoulderR.x, rig.shoulderR.y);
  ctx.lineTo(rig.hipR.x, rig.hipR.y);
  ctx.lineTo(rig.hipL.x, rig.hipL.y);
  ctx.closePath();
  ctx.fill();

  // Head
  ctx.beginPath();
  ctx.arc(rig.head.x, rig.head.y, 17 * scale, 0, Math.PI * 2);
  ctx.fill();

  // Limbs as thick capsules
  const limbs: Array<[ProjectedJoint, ProjectedJoint, number]> = [
    [rig.shoulderL, rig.elbowL, 12 * scale],
    [rig.elbowL, rig.handL, 9 * scale],
    [rig.shoulderR, rig.elbowR, 12 * scale],
    [rig.elbowR, rig.handR, 9 * scale],
    [rig.hipL, rig.kneeL, 15 * scale],
    [rig.kneeL, rig.footL, 11 * scale],
    [rig.hipR, rig.kneeR, 15 * scale],
    [rig.kneeR, rig.footR, 11 * scale],
  ];
  ctx.lineCap = 'round';
  for (const [a, b, lw] of limbs) {
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
}

function drawPassContent(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  passId: VfxPassId | AuxPassId,
  frameState: EvaluatedVfxFrame,
  inputs: VfxOrchestratorInputs,
): void {
  const scale = w / 540;
  const rig = buildDancerRig(
    w,
    h,
    frameState.timeSec,
    frameState.neutralToChoreoBlend,
    inputs.subjectAndWardrobe.neutralIntroPose,
    frameState.cameraOrbitDeg,
    frameState.cameraDollyMeters,
    frameState.subjectNorm,
  );
  const horizonY = h * 0.58;

  // Auxiliary EXR passes
  if (passId === 'AUX_POSITION_EXR') {
    const gradX = ctx.createLinearGradient(0, 0, w, h);
    gradX.addColorStop(0, '#10243D');
    gradX.addColorStop(0.5, '#2E9E75');
    gradX.addColorStop(1, '#E06C3A');
    ctx.fillStyle = gradX;
    ctx.fillRect(0, 0, w, h);
    drawPerspectiveFloorGrid(ctx, w, h, frameState.cameraOrbitDeg, 'rgba(255,255,255,0.22)', '#1B5E7A', '#8A3B2A', false);
    ctx.fillStyle = '#F5C451';
    ctx.strokeStyle = '#F5C451';
    tracePerformerSilhouette(ctx, rig, scale);
    return;
  }

  if (passId === 'AUX_SUBJECT_ALPHA') {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#FFFFFF';
    tracePerformerSilhouette(ctx, rig, scale);
    return;
  }

  // Visible Passes 01..10
  switch (passId) {
    case '01_RIG':
    case '02_ANIMATION': {
      ctx.fillStyle = '#070A10';
      ctx.fillRect(0, 0, w, h);
      drawPerspectiveFloorGrid(
        ctx,
        w,
        h,
        frameState.cameraOrbitDeg,
        'rgba(56, 189, 248, 0.22)',
        '#0B111C',
        '#05070C',
        false,
      );

      // Subtle reflected rig under floor
      ctx.save();
      ctx.translate(0, horizonY * 2 + h * 0.14);
      ctx.scale(1, -0.52);
      drawSkeletonRig(ctx, rig, 'rgba(56, 189, 248, 0.22)', 'rgba(251, 191, 36, 0.35)', 0.35);
      ctx.restore();

      if (passId === '02_ANIMATION') {
        const ghostOffsets = [0.24, 0.15, 0.07];
        const ghostAlphas = [0.14, 0.26, 0.42];
        ghostOffsets.forEach((dt, idx) => {
          const ghostProg = Math.max(0, frameState.motionPathProgress - dt * 0.14);
          const ghostSubject = evaluateVfxMotionPath(inputs.motionPath, ghostProg);
          const gRig = buildDancerRig(
            w,
            h,
            Math.max(0, frameState.timeSec - dt),
            frameState.neutralToChoreoBlend,
            inputs.subjectAndWardrobe.neutralIntroPose,
            frameState.cameraOrbitDeg - dt * 6,
            frameState.cameraDollyMeters,
            ghostSubject,
          );
          drawSkeletonRig(ctx, gRig, '#38BDF8', '#22D3EE', ghostAlphas[idx]);
        });
      }

      drawSkeletonRig(ctx, rig, '#CBD5E1', '#FBBF24', 1.0);
      break;
    }

    case '03_WIREFRAME':
    case '04_ENVIRONMENT': {
      ctx.fillStyle = '#080C14';
      ctx.fillRect(0, 0, w, h);
      const isEnv = passId === '04_ENVIRONMENT';
      drawPerspectiveFloorGrid(
        ctx,
        w,
        h,
        frameState.cameraOrbitDeg,
        isEnv ? 'rgba(34, 211, 238, 0.35)' : 'rgba(148, 163, 184, 0.2)',
        '#0D1524',
        '#05080F',
        isEnv,
      );
      if (isEnv) {
        drawArchitecturalArches(ctx, w, h, 'rgba(34, 211, 238, 0.72)', null, 1.4 * scale);
      }

      // Warm copper translucent subject wireframe
      ctx.save();
      ctx.fillStyle = 'rgba(232, 131, 58, 0.24)';
      ctx.strokeStyle = '#F59E0B';
      tracePerformerSilhouette(ctx, rig, scale);
      // Wireframe triangulation lines
      ctx.strokeStyle = 'rgba(253, 186, 116, 0.75)';
      ctx.lineWidth = 1 * scale;
      for (let i = 0; i < rig.capePoints.length; i += 1) {
        const a = rig.capePoints[i];
        const b = rig.capePoints[(i + 2) % rig.capePoints.length];
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case '05_CLAY': {
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#D4D9E2');
      bg.addColorStop(0.58, '#BCC4D1');
      bg.addColorStop(1, '#9BA5B5');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      drawArchitecturalArches(ctx, w, h, '#8E98A8', 'rgba(155, 165, 181, 0.32)', 2 * scale);
      drawPerspectiveFloorGrid(ctx, w, h, frameState.cameraOrbitDeg, 'rgba(71, 85, 105, 0.14)', '#C2C9D6', '#A0A9B8', true);

      // Soft cast shadow on floor
      ctx.fillStyle = 'rgba(30, 41, 59, 0.24)';
      ctx.beginPath();
      ctx.ellipse(rig.pelvis.x + 18 * scale, rig.footR.y + 8 * scale, 56 * scale, 16 * scale, 0.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#9EA8B8';
      ctx.strokeStyle = '#8C96A6';
      tracePerformerSilhouette(ctx, rig, scale);
      break;
    }

    case '06_NORMALS': {
      ctx.fillStyle = '#4B55D6';
      ctx.fillRect(0, 0, w, h);
      drawArchitecturalArches(ctx, w, h, '#38BDF8', 'rgba(139, 92, 246, 0.45)', 3 * scale);
      // Flat floor in emerald green (+Up normal)
      drawPerspectiveFloorGrid(ctx, w, h, frameState.cameraOrbitDeg, 'rgba(16, 185, 129, 0.45)', '#22C55E', '#15803D', false);

      const nGrad = ctx.createLinearGradient(rig.shoulderL.x, rig.head.y, rig.shoulderR.x, rig.footR.y);
      nGrad.addColorStop(0, '#22D3EE');
      nGrad.addColorStop(0.5, '#A855F7');
      nGrad.addColorStop(1, '#EC4899');
      ctx.fillStyle = nGrad;
      ctx.strokeStyle = '#67E8F9';
      tracePerformerSilhouette(ctx, rig, scale);
      break;
    }

    case '07_DEPTH': {
      // Inverted Z-Depth: near subject white/light gray -> far background black
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.52, w * 0.08, w * 0.5, h * 0.52, h * 0.72);
      bg.addColorStop(0, '#52525B');
      bg.addColorStop(0.55, '#1F2024');
      bg.addColorStop(1, '#040406');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      drawArchitecturalArches(ctx, w, h, '#3F3F46', 'rgba(39, 39, 42, 0.45)', 2 * scale);
      drawPerspectiveFloorGrid(ctx, w, h, frameState.cameraOrbitDeg, 'rgba(255,255,255,0.08)', '#27272A', '#A1A1AA', false);

      ctx.fillStyle = '#F8FAFC';
      ctx.strokeStyle = '#E2E8F0';
      tracePerformerSilhouette(ctx, rig, scale);
      break;
    }

    case '08_DIFFUSE': {
      // Flat Unlit Albedo + Planar Reflection Mask (NOT isolated DiffCol!)
      ctx.fillStyle = '#142033';
      ctx.fillRect(0, 0, w, h);
      drawArchitecturalArches(ctx, w, h, '#2B3E5C', '#1A2942', 2 * scale);
      drawPerspectiveFloorGrid(ctx, w, h, frameState.cameraOrbitDeg, 'rgba(148, 163, 184, 0.14)', '#1E2D45', '#0D1726', true);

      // Preserved planar reflection on floor
      ctx.save();
      ctx.translate(0, horizonY * 2 + h * 0.15);
      ctx.scale(1, -0.5);
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = '#9F1239';
      ctx.strokeStyle = '#9F1239';
      tracePerformerSilhouette(ctx, rig, scale);
      ctx.restore();

      ctx.fillStyle = '#BE123C';
      ctx.strokeStyle = '#E11D48';
      tracePerformerSilhouette(ctx, rig, scale);
      break;
    }

    case '09_TEXTURES':
    case '10_FINAL': {
      const isFinal = passId === '10_FINAL';
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, isFinal ? '#091529' : '#0E192B');
      sky.addColorStop(0.55, isFinal ? '#1A2C47' : '#18253A');
      sky.addColorStop(1, '#080E18');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      drawArchitecturalArches(ctx, w, h, isFinal ? '#60A5FA' : '#3B4F6B', 'rgba(15, 23, 42, 0.55)', 2 * scale);
      drawPerspectiveFloorGrid(ctx, w, h, frameState.cameraOrbitDeg, 'rgba(148, 163, 184, 0.16)', '#16253A', '#060B14', true);

      // Volumetric spotlights in 10_FINAL
      if (isFinal) {
        const beam = ctx.createRadialGradient(w * 0.5, h * 0.14, 12 * scale, w * 0.5, h * 0.45, h * 0.55);
        beam.addColorStop(0, 'rgba(255, 243, 196, 0.34)');
        beam.addColorStop(0.45, 'rgba(56, 189, 248, 0.14)');
        beam.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = beam;
        ctx.fillRect(0, 0, w, h);
      }

      // Glossy reflection on ice/water floor
      ctx.save();
      ctx.translate(0, horizonY * 2 + h * 0.15);
      ctx.scale(1, -0.5);
      ctx.globalAlpha = 0.38;
      ctx.fillStyle = '#FB7185';
      ctx.strokeStyle = '#9F1239';
      tracePerformerSilhouette(ctx, rig, scale);
      ctx.restore();

      // Rich PBR shaded silk/fabric performer
      const pbrGrad = ctx.createLinearGradient(rig.shoulderL.x, rig.head.y, rig.shoulderR.x, rig.footR.y);
      pbrGrad.addColorStop(0, '#FDA4AF');
      pbrGrad.addColorStop(0.35, '#E11D48');
      pbrGrad.addColorStop(1, '#4C0519');
      ctx.fillStyle = pbrGrad;
      ctx.strokeStyle = '#FB7185';
      tracePerformerSilhouette(ctx, rig, scale);

      // Specular rim highlight
      ctx.save();
      ctx.strokeStyle = isFinal ? 'rgba(255, 243, 196, 0.85)' : 'rgba(226, 232, 240, 0.5)';
      ctx.lineWidth = 2.2 * scale;
      ctx.beginPath();
      ctx.moveTo(rig.head.x - 10 * scale, rig.head.y - 12 * scale);
      ctx.lineTo(rig.shoulderL.x, rig.shoulderL.y);
      ctx.lineTo(rig.capePoints[5].x, rig.capePoints[5].y);
      ctx.stroke();
      ctx.restore();

      // Atmospheric floating particles on 10_FINAL
      if (isFinal) {
        ctx.fillStyle = 'rgba(255, 243, 196, 0.72)';
        for (let i = 0; i < 24; i += 1) {
          const px = ((i * 97 + frameState.timeSec * 28) % w + w) % w;
          const py = ((i * 173 - frameState.timeSec * 18) % (h * 0.75) + h * 0.75) % (h * 0.75);
          ctx.beginPath();
          ctx.arc(px, py, (1.4 + (i % 3) * 0.7) * scale, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 255;
  const g = parseInt(clean.slice(2, 4), 16) || 243;
  const b = parseInt(clean.slice(4, 6), 16) || 196;
  return [r, g, b];
}

function compositeTransitionMask(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  fromCanvas: HTMLCanvasElement,
  toCanvas: HTMLCanvasElement,
  frameState: EvaluatedVfxFrame,
  inputs: VfxOrchestratorInputs,
): void {
  const fromCtx = fromCanvas.getContext('2d');
  const toCtx = toCanvas.getContext('2d');
  if (!fromCtx || !toCtx) return;

  const fromData = fromCtx.getImageData(0, 0, w, h);
  const toData = toCtx.getImageData(0, 0, w, h);
  const out = ctx.createImageData(w, h);

  const f = fromData.data;
  const t = toData.data;
  const o = out.data;

  const [cr, cg, cb] = hexToRgb(inputs.emissiveSignature.coreHex);
  const [hr, hg, hb] = hexToRgb(inputs.emissiveSignature.haloHex);

  for (let y = 0; y < h; y += 1) {
    const ny = y / Math.max(1, h - 1);
    for (let x = 0; x < w; x += 1) {
      const nx = x / Math.max(1, w - 1);
      const { revealMask, emissiveEdge } = evaluateTransitionSdf(
        frameState.transitionType,
        nx,
        ny,
        frameState.transitionProgress,
        frameState.subjectNorm.x,
        frameState.subjectNorm.y,
      );
      const idx = (y * w + x) * 4;
      const inv = 1 - revealMask;
      const core = Math.pow(emissiveEdge, 2.2);
      const halo = emissiveEdge * 0.85;

      o[idx] = Math.min(255, f[idx] * inv + t[idx] * revealMask + cr * core * 1.15 + hr * halo * 0.85);
      o[idx + 1] = Math.min(255, f[idx + 1] * inv + t[idx + 1] * revealMask + cg * core * 1.15 + hg * halo * 0.85);
      o[idx + 2] = Math.min(255, f[idx + 2] * inv + t[idx + 2] * revealMask + cb * core * 1.15 + hb * halo * 0.85);
      o[idx + 3] = 255;
    }
  }

  ctx.putImageData(out, 0, 0);
}

function drawAdaptiveSafeZoneHud(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  frameState: EvaluatedVfxFrame,
  hudSpec: SafeZoneHudSpec,
): void {
  const scale = w / 1080;
  const leftX = w * (hudSpec.leftMarginPct / 100);
  const anchorY = h * (1 - hudSpec.bottomAnchorPct / 100);

  // Adaptive soft radial backdrop scrim behind text
  ctx.save();
  const scrimGrad = ctx.createRadialGradient(
    leftX + 220 * scale,
    anchorY - 35 * scale,
    24 * scale,
    leftX + 220 * scale,
    anchorY - 35 * scale,
    420 * scale,
  );
  scrimGrad.addColorStop(0, `rgba(0, 0, 0, ${frameState.scrimOpacity})`);
  scrimGrad.addColorStop(0.7, `rgba(0, 0, 0, ${frameState.scrimOpacity * 0.45})`);
  scrimGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = scrimGrad;
  ctx.fillRect(0, anchorY - 220 * scale, w, 340 * scale);

  // 01..10 Monospace index (26px @ 85%)
  ctx.font = `500 ${Math.round(hudSpec.indexFontPx * scale)}px "JetBrains Mono", monospace`;
  ctx.fillStyle = `rgba(241, 245, 249, ${hudSpec.indexOpacity})`;
  ctx.textBaseline = 'top';
  ctx.fillText(frameState.activePhase.index_label, leftX, anchorY - 122 * scale);

  // Overflow-hidden slide-up ExtraBold ALL CAPS title (74px)
  const clipTop = anchorY - 88 * scale;
  const clipH = 88 * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(leftX - 4 * scale, clipTop, w - leftX, clipH);
  ctx.clip();

  const slideOffset = (1 - frameState.hudSlideProgress) * 78 * scale;
  ctx.font = `800 ${Math.round(hudSpec.titleFontPx * scale)}px "Inter", system-ui, sans-serif`;
  ctx.fillStyle = '#FFFFFF';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = hudSpec.scrimBlurPx * scale;
  ctx.fillText(frameState.activePhase.label.toUpperCase(), leftX, clipTop + slideOffset);
  ctx.restore();

  // Brief technical subtitle (28px @ 85%)
  ctx.font = `500 ${Math.round(hudSpec.subtitleFontPx * scale)}px "Inter", system-ui, sans-serif`;
  ctx.fillStyle = `rgba(226, 232, 240, ${hudSpec.subtitleOpacity})`;
  ctx.fillText(frameState.activePhase.subtitle, leftX, anchorY + 12 * scale);
  ctx.restore();
}

function drawSocialSafeZoneOverlay(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const scale = w / 540;
  ctx.save();
  // Bottom 26% Reels/TikTok caption + audio ticker + "Creado con Edits" danger zone
  ctx.fillStyle = 'rgba(239, 68, 68, 0.22)';
  ctx.fillRect(0, h * 0.74, w, h * 0.26);
  ctx.strokeStyle = 'rgba(248, 113, 113, 0.8)';
  ctx.lineWidth = 1.5 * scale;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.74);
  ctx.lineTo(w, h * 0.74);
  ctx.stroke();

  // Mock Reels/TikTok bottom elements
  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.font = `600 ${Math.round(11 * scale)}px "Inter", sans-serif`;
  ctx.fillText('@stagecraft_vfx · Original Audio', w * 0.06, h * 0.81);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.font = `500 ${Math.round(10 * scale)}px "Inter", sans-serif`;
  ctx.fillText('Creado con Edits · Reels/TikTok Danger Zone (Bottom 26%)', w * 0.06, h * 0.855);

  // Right-side engagement icons rail
  ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
  ctx.fillRect(w * 0.85, h * 0.46, w * 0.15, h * 0.28);
  for (let i = 0; i < 4; i += 1) {
    ctx.beginPath();
    ctx.arc(w * 0.925, h * (0.51 + i * 0.062), 11 * scale, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.fill();
  }

  // Approved 9:16 Safe Zone box for HUD (left 7.5%, bottom 28%..36%)
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.9)';
  ctx.setLineDash([5 * scale, 4 * scale]);
  ctx.strokeRect(w * 0.075, h * 0.60, w * 0.74, h * 0.12);
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(16, 185, 129, 0.95)';
  ctx.font = `600 ${Math.round(9.5 * scale)}px "JetBrains Mono", monospace`;
  ctx.fillText('SAFE ZONE 9:16 (28%–36% BOTTOM · 0px OVERLAP)', w * 0.075, h * 0.59);
  ctx.restore();
}

// Offscreen scratch buffers reused across frames to avoid GC spikes during playback
let scratchFrom: HTMLCanvasElement | null = null;
let scratchTo: HTMLCanvasElement | null = null;

function ensureScratch(canvas: HTMLCanvasElement | null, w: number, h: number): HTMLCanvasElement {
  const c = canvas ?? document.createElement('canvas');
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  return c;
}

function drawMotionPathGizmo(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  motionPath: VfxMotionPath,
  frameState: EvaluatedVfxFrame,
  activeHandle: MotionHandleId | null,
  hoveredHandle: MotionHandleId | null,
): void {
  const scale = w / 360;
  const startPx = { x: motionPath.startNorm.x * w, y: motionPath.startNorm.y * h };
  const ctrlPx = { x: motionPath.controlNorm.x * w, y: motionPath.controlNorm.y * h };
  const endPx = { x: motionPath.endNorm.x * w, y: motionPath.endNorm.y * h };
  const currPx = { x: frameState.subjectNorm.x * w, y: frameState.subjectNorm.y * h };

  ctx.save();

  // Central-third technical framing guide (X: 25%-75%, Y: 22%-72%)
  const startInside = isPointInsideFramingWindow(motionPath.startNorm);
  const endInside = isPointInsideFramingWindow(motionPath.endNorm);
  const guideColor =
    startInside && endInside
      ? activeHandle
        ? 'rgba(34, 211, 238, 0.55)'
        : 'rgba(148, 163, 184, 0.25)'
      : 'rgba(245, 158, 11, 0.65)';
  ctx.strokeStyle = guideColor;
  ctx.lineWidth = 1 * scale;
  ctx.setLineDash([4 * scale, 4 * scale]);
  ctx.strokeRect(w * 0.25, h * 0.22, w * 0.5, h * 0.5);
  ctx.setLineDash([]);

  // Subtle Bézier tangent arms A -- C -- B
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 1 * scale;
  ctx.setLineDash([3 * scale, 3 * scale]);
  ctx.beginPath();
  ctx.moveTo(startPx.x, startPx.y);
  ctx.lineTo(ctrlPx.x, ctrlPx.y);
  ctx.lineTo(endPx.x, endPx.y);
  ctx.stroke();
  ctx.setLineDash([]);

  // Sampled quadratic Bézier trajectory A -> B from pure engine
  const samples = sampleVfxMotionPath(motionPath, 32);
  const pathGrad = ctx.createLinearGradient(startPx.x, startPx.y, endPx.x, endPx.y);
  pathGrad.addColorStop(0, '#22D3EE');
  pathGrad.addColorStop(0.5, '#10B981');
  pathGrad.addColorStop(1, '#F59E0B');

  ctx.strokeStyle = pathGrad;
  ctx.lineWidth = 2.6 * scale;
  ctx.lineCap = 'round';
  ctx.beginPath();
  samples.forEach((pt, idx) => {
    const px = pt.x * w;
    const py = pt.y * h;
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();

  // Directional chevrons along the trajectory (showing Desde -> Hasta direction clearly)
  const arrowIndices = [10, 20, 29];
  for (const idx of arrowIndices) {
    const prev = samples[idx - 1];
    const curr = samples[idx];
    const dx = (curr.x - prev.x) * w;
    const dy = (curr.y - prev.y) * h;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) continue;
    const angle = Math.atan2(dy, dx);
    const ax = curr.x * w;
    const ay = curr.y * h;
    const headLen = 7.5 * scale;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax - headLen * Math.cos(angle - 0.55), ay - headLen * Math.sin(angle - 0.55));
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax - headLen * Math.cos(angle + 0.55), ay - headLen * Math.sin(angle + 0.55));
    ctx.strokeStyle = idx === 29 ? '#FDE68A' : 'rgba(241, 245, 249, 0.85)';
    ctx.lineWidth = 2 * scale;
    ctx.stroke();
  }

  // Live subject position indicator pulse along path
  ctx.beginPath();
  ctx.arc(currPx.x, currPx.y, 4.5 * scale, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#0A0D12';
  ctx.lineWidth = 1.5 * scale;
  ctx.stroke();

  // Control Point Handle C (diamond)
  const cActive = activeHandle === 'control' || hoveredHandle === 'control';
  const cSize = (cActive ? 8.5 : 6.5) * scale;
  ctx.save();
  ctx.translate(ctrlPx.x, ctrlPx.y);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = cActive ? '#10B981' : '#0D131C';
  ctx.strokeStyle = '#10B981';
  ctx.lineWidth = 2 * scale;
  ctx.fillRect(-cSize / 2, -cSize / 2, cSize, cSize);
  ctx.strokeRect(-cSize / 2, -cSize / 2, cSize, cSize);
  ctx.restore();

  // Helper to draw draggable A (Start) and B (End) circular handles + badge
  const drawEndpointHandle = (
    px: { x: number; y: number },
    norm: VfxPointNorm,
    code: 'A' | 'B',
    tag: string,
    color: string,
    isHighlighted: boolean,
  ) => {
    const r = (isHighlighted ? 12.5 : 10.5) * scale;
    ctx.beginPath();
    ctx.arc(px.x, px.y, r + 3 * scale, 0, Math.PI * 2);
    ctx.fillStyle = isHighlighted ? `${color}44` : `${color}22`;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(px.x, px.y, r, 0, Math.PI * 2);
    ctx.fillStyle = '#0A0D12';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = (isHighlighted ? 2.8 : 2.2) * scale;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(10.5 * scale)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(code, px.x, px.y + 0.5 * scale);

    // Compact tag pill above handle
    const pctText = `${tag} ${Math.round(norm.x * 100)}%,${Math.round(norm.y * 100)}%`;
    ctx.font = `600 ${Math.round(8.5 * scale)}px "JetBrains Mono", monospace`;
    const pillW = ctx.measureText(pctText).width + 10 * scale;
    const pillH = 15 * scale;
    const pillX = Math.max(4 * scale, Math.min(w - pillW - 4 * scale, px.x - pillW / 2));
    const pillY = Math.max(42 * scale, px.y - r - pillH - 4 * scale);

    ctx.fillStyle = 'rgba(10, 13, 18, 0.88)';
    ctx.strokeStyle = `${color}AA`;
    ctx.lineWidth = 1 * scale;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 4 * scale);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(pctText, pillX + 5 * scale, pillY + pillH / 2 + 0.5 * scale);
  };

  drawEndpointHandle(
    startPx,
    motionPath.startNorm,
    'A',
    'DESDE',
    '#22D3EE',
    activeHandle === 'start' || hoveredHandle === 'start',
  );
  drawEndpointHandle(
    endPx,
    motionPath.endNorm,
    'B',
    'HASTA',
    '#F59E0B',
    activeHandle === 'end' || hoveredHandle === 'end',
  );

  ctx.restore();
}

export function renderVfxBreakdownFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  options: RenderVfxFrameOptions,
): EvaluatedVfxFrame {
  const hudSpec = options.hudSpec ?? DEFAULT_SAFE_ZONE_HUD_SPEC;
  const frameState = evaluateVfxFrameState(options.beatMap, options.timeSec, hudSpec);

  if (options.previewLayer !== 'COMPOSITE') {
    drawPassContent(ctx, w, h, options.previewLayer, frameState, options.inputs);
  } else if (frameState.inTransition && frameState.previousPhase) {
    scratchFrom = ensureScratch(scratchFrom, w, h);
    scratchTo = ensureScratch(scratchTo, w, h);
    const fCtx = scratchFrom.getContext('2d');
    const tCtx = scratchTo.getContext('2d');
    if (fCtx && tCtx) {
      drawPassContent(fCtx, w, h, frameState.previousPhase.phase_id, frameState, options.inputs);
      drawPassContent(tCtx, w, h, frameState.activePhase.phase_id, frameState, options.inputs);
      compositeTransitionMask(ctx, w, h, scratchFrom, scratchTo, frameState, options.inputs);
    }
  } else {
    drawPassContent(ctx, w, h, frameState.activePhase.phase_id, frameState, options.inputs);
  }

  if (options.showHud && options.previewLayer !== 'AUX_POSITION_EXR' && options.previewLayer !== 'AUX_SUBJECT_ALPHA') {
    drawAdaptiveSafeZoneHud(ctx, w, h, frameState, hudSpec);
  }

  if (options.showSocialSafeZone) {
    drawSocialSafeZoneOverlay(ctx, w, h);
  }

  if (options.showMotionGizmo) {
    drawMotionPathGizmo(
      ctx,
      w,
      h,
      options.beatMap.motion_path,
      frameState,
      options.activeHandle ?? null,
      options.hoveredHandle ?? null,
    );
  }

  return frameState;
}

/**
 * Generates qa_contact_sheet.png directly onto a target canvas showing the mid-transition frame
 * of every cut overlaid with the Reels/TikTok/Shorts Safe-Zone UI for HITL Gate 2 inspection.
 */
export function renderQaContactSheetToCanvas(
  canvas: HTMLCanvasElement,
  beatMap: BeatMapContract,
  inputs: VfxOrchestratorInputs,
): void {
  const transitions = beatMap.phases.slice(1);
  const cols = Math.min(4, Math.max(1, transitions.length));
  const rows = Math.ceil(transitions.length / cols);
  const tileW = 216;
  const tileH = 384;

  canvas.width = cols * tileW;
  canvas.height = rows * tileH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#0A0D12';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = tileW;
  tileCanvas.height = tileH;
  const tileCtx = tileCanvas.getContext('2d');
  if (!tileCtx) return;

  transitions.forEach((phase, idx) => {
    const midFrame = phase.start_frame + Math.floor(phase.transition_duration_frames / 2);
    const midSec = midFrame / beatMap.fps;
    renderVfxBreakdownFrame(tileCtx, tileW, tileH, {
      beatMap,
      inputs,
      timeSec: midSec,
      previewLayer: 'COMPOSITE',
      showHud: true,
      showSocialSafeZone: true,
    });

    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const ox = col * tileW;
    const oy = row * tileH;
    ctx.drawImage(tileCanvas, ox, oy);

    // Two-line tile header pill (prevents truncation of long SDF transition names)
    ctx.fillStyle = 'rgba(10, 13, 18, 0.86)';
    ctx.fillRect(ox + 6, oy + 6, tileW - 12, 32);
    ctx.fillStyle = '#F1F5F9';
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.fillText(`${phase.phase_id} · f${midFrame}`, ox + 11, oy + 18);
    ctx.fillStyle = '#FDE68A';
    ctx.font = '500 9.5px "JetBrains Mono", monospace';
    ctx.fillText(phase.transition_type, ox + 11, oy + 31);
  });
}
