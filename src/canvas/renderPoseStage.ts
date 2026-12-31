import { solveSkeletonJoints } from '../engine/skeletonKinematics.ts';
import type {
  BodyPose,
  ChoreographyProject,
  DraggableJointId,
  FrameSnapshot,
  Performer,
  PoseStudioViewScope,
} from '../types/choreography.ts';
import {
  DRAGGABLE_JOINTS,
  computePoseViewport,
  dancerLocalToWorld,
  projectDancerSkeleton,
  projectWorldToScreen,
  stagePointToWorld,
  type DancerPlacement,
  type PoseViewportConfig,
  type ProjectedPoint2D,
  type ProjectedSkeleton2D,
} from './poseViewport.ts';

export interface RenderPoseStageParams {
  project: ChoreographyProject;
  snapshot: FrameSnapshot;
  scope: PoseStudioViewScope;
  cameraYawDeg: number;
  selectedPerformerId: string | null;
  hoveredJointId: DraggableJointId | null;
  activeJointId: DraggableJointId | null;
  hoveredPerformerId: string | null;
  showJoints: boolean;
  showOnionSkin: boolean;
  showFloorGrid: boolean;
  onionPrevPose?: BodyPose | null;
  onionNextPose?: BodyPose | null;
}

const FONT_MONO =
  '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
const FONT_SANS =
  '"Inter", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

export const JOINT_LABELS_ES: Record<DraggableJointId, string> = {
  handL: 'Mano Izq.',
  handR: 'Mano Der.',
  footL: 'Pie Izq.',
  footR: 'Pie Der.',
  elbowL: 'Codo Izq.',
  elbowR: 'Codo Der.',
  kneeL: 'Rodilla Izq.',
  kneeR: 'Rodilla Der.',
  pelvis: 'Pelvis',
  chest: 'Torso',
  head: 'Cabeza',
};

const END_EFFECTOR_JOINTS = new Set<DraggableJointId>(['handL', 'handR', 'footL', 'footR']);

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  text: string,
  opts: { bg: string; border: string; textColor: string; font?: string; padX?: number; height?: number },
): void {
  ctx.save();
  ctx.font = opts.font ?? `600 10px ${FONT_MONO}`;
  const padX = opts.padX ?? 6;
  const h = opts.height ?? 17;
  const w = ctx.measureText(text).width + padX * 2;
  drawRoundedRectPath(ctx, cx - w * 0.5, cy - h * 0.5, w, h, 4);
  ctx.fillStyle = opts.bg;
  ctx.fill();
  ctx.strokeStyle = opts.border;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = opts.textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

function drawBackdrop(ctx: CanvasRenderingContext2D, vp: PoseViewportConfig): void {
  ctx.fillStyle = '#0A0D12';
  ctx.fillRect(0, 0, vp.canvasWidth, vp.canvasHeight);

  const grad = ctx.createRadialGradient(
    vp.centerX,
    vp.canvasHeight * 0.45,
    Math.min(vp.canvasWidth, vp.canvasHeight) * 0.06,
    vp.centerX,
    vp.canvasHeight * 0.5,
    Math.max(vp.canvasWidth, vp.canvasHeight) * 0.72,
  );
  grad.addColorStop(0, 'rgba(34, 211, 238, 0.08)');
  grad.addColorStop(0.45, 'rgba(13, 19, 28, 0.42)');
  grad.addColorStop(1, 'rgba(10, 13, 18, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, vp.canvasWidth, vp.canvasHeight);
}

function drawSoloFloor(ctx: CanvasRenderingContext2D, vp: PoseViewportConfig): void {
  const halfExtent = 2.0;
  const step = 0.5;

  // Soft stage pad circle under dancer
  ctx.save();
  ctx.beginPath();
  const segments = 48;
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const pt = projectWorldToScreen(vp, {
      x: Math.cos(a) * 1.45,
      y: 0,
      z: Math.sin(a) * 1.45,
    });
    if (i === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(13, 19, 28, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.25)';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  // Perspective grid lines
  ctx.lineWidth = 1;
  for (let v = -halfExtent; v <= halfExtent + 1e-6; v += step) {
    const isCenter = Math.abs(v) < 1e-4;
    ctx.strokeStyle = isCenter ? 'rgba(34, 211, 238, 0.34)' : 'rgba(51, 65, 85, 0.42)';
    const a = projectWorldToScreen(vp, { x: v, y: 0, z: -halfExtent });
    const b = projectWorldToScreen(vp, { x: v, y: 0, z: halfExtent });
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    const c = projectWorldToScreen(vp, { x: -halfExtent, y: 0, z: v });
    const d = projectWorldToScreen(vp, { x: halfExtent, y: 0, z: v });
    ctx.beginPath();
    ctx.moveTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.stroke();
  }

  // Forward direction arrow (Audience side, +z world) kept clear of bottom hint bar
  const arrowTail = projectWorldToScreen(vp, { x: 0, y: 0, z: 0.22 });
  const arrowTip = projectWorldToScreen(vp, { x: 0, y: 0, z: 0.54 });
  const arrowLeft = projectWorldToScreen(vp, { x: 0.1, y: 0, z: 0.42 });
  const arrowRight = projectWorldToScreen(vp, { x: -0.1, y: 0, z: 0.42 });
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.72)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(arrowTail.x, arrowTail.y);
  ctx.lineTo(arrowTip.x, arrowTip.y);
  ctx.moveTo(arrowLeft.x, arrowLeft.y);
  ctx.lineTo(arrowTip.x, arrowTip.y);
  ctx.lineTo(arrowRight.x, arrowRight.y);
  ctx.stroke();

  const pillY = Math.min(vp.canvasHeight - 38, arrowTip.y + 10);
  drawPill(ctx, arrowTip.x, pillY, 'FRENTE', {
    bg: 'rgba(10, 13, 18, 0.9)',
    border: 'rgba(34, 211, 238, 0.5)',
    textColor: '#67E8F9',
    font: `700 8.5px ${FONT_MONO}`,
    padX: 5,
    height: 13,
  });
  ctx.restore();
}

function drawGroupFloor(ctx: CanvasRenderingContext2D, vp: PoseViewportConfig): void {
  const { widthMeters, depthMeters, gridStepMeters } = vp.stage;
  const halfW = widthMeters * 0.5;
  const step = gridStepMeters > 0 ? gridStepMeters : 1;

  const c0 = projectWorldToScreen(vp, stagePointToWorld(-halfW, 0, depthMeters));
  const c1 = projectWorldToScreen(vp, stagePointToWorld(halfW, 0, depthMeters));
  const c2 = projectWorldToScreen(vp, stagePointToWorld(halfW, depthMeters, depthMeters));
  const c3 = projectWorldToScreen(vp, stagePointToWorld(-halfW, depthMeters, depthMeters));

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(c0.x, c0.y);
  ctx.lineTo(c1.x, c1.y);
  ctx.lineTo(c2.x, c2.y);
  ctx.lineTo(c3.x, c3.y);
  ctx.closePath();
  ctx.fillStyle = '#0D131C';
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Grid lines
  for (let x = -Math.floor(halfW / step) * step; x <= halfW + 1e-6; x += step) {
    const isCenter = Math.abs(x) < 1e-4;
    const pA = projectWorldToScreen(vp, stagePointToWorld(x, 0, depthMeters));
    const pB = projectWorldToScreen(vp, stagePointToWorld(x, depthMeters, depthMeters));
    ctx.beginPath();
    if (isCenter) ctx.setLineDash([6, 4]);
    else ctx.setLineDash([]);
    ctx.strokeStyle = isCenter ? 'rgba(34, 211, 238, 0.6)' : 'rgba(41, 56, 79, 0.65)';
    ctx.lineWidth = isCenter ? 1.5 : 0.9;
    ctx.moveTo(pA.x, pA.y);
    ctx.lineTo(pB.x, pB.y);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  for (let y = step; y < depthMeters - 1e-6; y += step) {
    const pA = projectWorldToScreen(vp, stagePointToWorld(-halfW, y, depthMeters));
    const pB = projectWorldToScreen(vp, stagePointToWorld(halfW, y, depthMeters));
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(41, 56, 79, 0.58)';
    ctx.lineWidth = 0.9;
    ctx.moveTo(pA.x, pA.y);
    ctx.lineTo(pB.x, pB.y);
    ctx.stroke();
  }

  // Cyan downstage edge (Audience side)
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.78)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(c0.x, c0.y);
  ctx.lineTo(c1.x, c1.y);
  ctx.stroke();

  const dsLabelPt = projectWorldToScreen(vp, stagePointToWorld(0, -0.55, depthMeters));
  drawPill(ctx, dsLabelPt.x, dsLabelPt.y, 'PÚBLICO / FRENTE', {
    bg: 'rgba(10, 13, 18, 0.88)',
    border: 'rgba(34, 211, 238, 0.5)',
    textColor: '#67E8F9',
    font: `700 9px ${FONT_MONO}`,
    padX: 7,
    height: 15,
  });

  const clLabelPt = projectWorldToScreen(vp, stagePointToWorld(0, depthMeters + 0.35, depthMeters));
  drawPill(ctx, clLabelPt.x, clLabelPt.y, 'CL 0m', {
    bg: 'rgba(8, 22, 32, 0.9)',
    border: 'rgba(34, 211, 238, 0.45)',
    textColor: '#22D3EE',
    font: `700 8.5px ${FONT_MONO}`,
    padX: 5,
    height: 14,
  });
  ctx.restore();
}

function drawGroundShadow(
  ctx: CanvasRenderingContext2D,
  vp: PoseViewportConfig,
  placement: DancerPlacement,
  pelvisHeight: number,
  color: string,
): void {
  const originDepth = vp.scope === 'solo' ? 0 : vp.stage.depthMeters;
  const stageX = vp.scope === 'solo' ? 0 : placement.stageX;
  const stageY = vp.scope === 'solo' ? 0 : placement.stageY;
  const centerWorld = dancerLocalToWorld(
    { x: 0, y: 0, z: 0 },
    stageX,
    stageY,
    originDepth,
    placement.totalYawDeg,
  );
  const center = projectWorldToScreen(vp, centerWorld);
  const heightFade = Math.max(0.25, 1 - Math.max(0, pelvisHeight - 0.9) * 0.9);
  const rx = Math.max(8, 0.36 * center.scale * heightFade);
  const ry = Math.max(3, rx * Math.max(0.22, Math.sin(vp.pitchRad) * 1.15));

  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
  ctx.beginPath();
  ctx.ellipse(center.x, center.y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.25;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(center.x, center.y, rx * 0.92, ry * 0.92, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawBoneSegment(
  ctx: CanvasRenderingContext2D,
  a: ProjectedPoint2D,
  b: ProjectedPoint2D,
  thicknessPx: number,
  fill: string,
  outline?: string,
): void {
  ctx.save();
  ctx.lineCap = 'round';
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = thicknessPx + 2.5;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.strokeStyle = fill;
  ctx.lineWidth = thicknessPx;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.restore();
}

function drawGhostSkeleton(
  ctx: CanvasRenderingContext2D,
  p: ProjectedSkeleton2D,
  strokeColor: string,
  isSolo: boolean,
): void {
  const w = isSolo ? 4 : 2.2;
  ctx.save();
  ctx.strokeStyle = strokeColor;
  ctx.fillStyle = strokeColor;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = w;
  ctx.setLineDash([isSolo ? 5 : 3, isSolo ? 4 : 3]);

  const segments: ReadonlyArray<[ProjectedPoint2D, ProjectedPoint2D]> = [
    [p.pelvis, p.spine],
    [p.spine, p.chest],
    [p.chest, p.head],
    [p.shoulderL, p.shoulderR],
    [p.hipL, p.hipR],
    [p.shoulderL, p.elbowL],
    [p.elbowL, p.handL],
    [p.shoulderR, p.elbowR],
    [p.elbowR, p.handR],
    [p.hipL, p.kneeL],
    [p.kneeL, p.footL],
    [p.hipR, p.kneeR],
    [p.kneeR, p.footR],
  ];

  ctx.beginPath();
  for (const [a, b] of segments) {
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  const headR = Math.max(4, (isSolo ? 0.1 : 0.11) * p.head.scale);
  ctx.beginPath();
  ctx.arc(p.head.x, p.head.y, headR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawDancerRig(
  ctx: CanvasRenderingContext2D,
  vp: PoseViewportConfig,
  performer: Performer,
  pose: BodyPose,
  projected: ProjectedSkeleton2D,
  placement: DancerPlacement,
  opts: {
    isSelected: boolean;
    isHovered: boolean;
    showJoints: boolean;
    hoveredJointId: DraggableJointId | null;
    activeJointId: DraggableJointId | null;
    activeStepName?: string;
  },
): void {
  const isSolo = vp.scope === 'solo';
  const scaleAvg = projected.pelvis.scale;
  const limbW = Math.max(3, Math.min(18, scaleAvg * (isSolo ? 0.048 : 0.055)));
  const torsoOutline = opts.isSelected ? '#22D3EE' : '#0A0D12';
  const limbFill = opts.isSelected ? '#1E293B' : '#161F2D';

  // Torso polygon (hips -> shoulders)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(projected.shoulderL.x, projected.shoulderL.y);
  ctx.lineTo(projected.shoulderR.x, projected.shoulderR.y);
  ctx.lineTo(projected.hipR.x, projected.hipR.y);
  ctx.lineTo(projected.hipL.x, projected.hipL.y);
  ctx.closePath();
  ctx.fillStyle = limbFill;
  ctx.fill();
  ctx.strokeStyle = opts.isSelected ? performer.color : opts.isHovered ? '#F1F5F9' : '#334155';
  ctx.lineWidth = isSolo ? 2.2 : opts.isSelected ? 1.8 : 1.2;
  ctx.stroke();

  // Performer accent chest chevron / stripe
  ctx.strokeStyle = performer.color;
  ctx.globalAlpha = opts.isSelected ? 0.95 : 0.72;
  ctx.lineWidth = Math.max(1.5, limbW * 0.42);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(projected.pelvis.x, projected.pelvis.y);
  ctx.lineTo(projected.chest.x, projected.chest.y);
  ctx.stroke();
  ctx.restore();

  // Limbs ordered cleanly
  const boneOutline = opts.isSelected ? '#081018' : '#06090F';
  drawBoneSegment(ctx, projected.hipL, projected.kneeL, limbW * 1.12, limbFill, boneOutline);
  drawBoneSegment(ctx, projected.kneeL, projected.footL, limbW * 0.95, limbFill, boneOutline);
  drawBoneSegment(ctx, projected.hipR, projected.kneeR, limbW * 1.12, limbFill, boneOutline);
  drawBoneSegment(ctx, projected.kneeR, projected.footR, limbW * 0.95, limbFill, boneOutline);

  drawBoneSegment(ctx, projected.shoulderL, projected.elbowL, limbW * 0.92, performer.color, boneOutline);
  drawBoneSegment(ctx, projected.elbowL, projected.handL, limbW * 0.78, performer.color, boneOutline);
  drawBoneSegment(ctx, projected.shoulderR, projected.elbowR, limbW * 0.92, performer.color, boneOutline);
  drawBoneSegment(ctx, projected.elbowR, projected.handR, limbW * 0.78, performer.color, boneOutline);

  // Subtle foot shoes pointing along dancer forward vector
  const originDepth = isSolo ? 0 : vp.stage.depthMeters;
  const stageX = isSolo ? 0 : placement.stageX;
  const stageY = isSolo ? 0 : placement.stageY;
  const joints = solveSkeletonJoints(pose);
  for (const footKey of ['footL', 'footR'] as const) {
    const f = joints[footKey];
    const toeWorld = dancerLocalToWorld(
      { x: f.x, y: f.y, z: f.z + 0.14 },
      stageX,
      stageY,
      originDepth,
      placement.totalYawDeg,
    );
    const toeScreen = projectWorldToScreen(vp, toeWorld);
    drawBoneSegment(
      ctx,
      projected[footKey],
      toeScreen,
      Math.max(2.5, limbW * 0.72),
      '#CBD5E1',
      torsoOutline,
    );
  }

  // Head + face direction visor cue
  const headR = Math.max(5, Math.min(34, scaleAvg * 0.105));
  drawBoneSegment(ctx, projected.chest, projected.head, Math.max(2.5, limbW * 0.65), limbFill, boneOutline);
  ctx.save();
  ctx.fillStyle = '#18202C';
  ctx.strokeStyle = opts.isSelected ? performer.color : '#64748B';
  ctx.lineWidth = isSolo ? 2.2 : 1.5;
  ctx.beginPath();
  ctx.arc(projected.head.x, projected.head.y, headR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Visor dot showing which direction the head faces
  const headForwardLocal = {
    x: Math.sin(((pose.torsoTwistDeg + pose.headTurnDeg) * Math.PI) / 180) * 0.11,
    y: joints.head.y,
    z: Math.cos(((pose.torsoTwistDeg + pose.headTurnDeg) * Math.PI) / 180) * 0.11,
  };
  const visorWorld = dancerLocalToWorld(
    { x: joints.head.x + headForwardLocal.x, y: headForwardLocal.y, z: joints.head.z + headForwardLocal.z },
    stageX,
    stageY,
    originDepth,
    placement.totalYawDeg,
  );
  const visorPt = projectWorldToScreen(vp, visorWorld);
  if (visorPt.depth < projected.head.depth + 0.05) {
    ctx.fillStyle = performer.color;
    ctx.beginPath();
    ctx.arc(visorPt.x, visorPt.y, Math.max(2, headR * 0.28), 0, Math.PI * 2);
    ctx.fill();
  }

  // Performer initial inside head in Group mode when zoomed out slightly
  if (!isSolo) {
    ctx.fillStyle = '#F1F5F9';
    ctx.font = `700 ${Math.max(8, Math.round(headR * 0.9))}px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(performer.label, projected.head.x, projected.head.y + 0.5);
  }
  ctx.restore();

  // Active step pill in Solo mode (Group mode pills render in a foreground pass)
  if (isSolo && opts.activeStepName) {
    drawPill(ctx, projected.head.x, Math.max(58, projected.head.y - headR - 20), `● ${opts.activeStepName}`, {
      bg: 'rgba(6, 40, 30, 0.92)',
      border: '#10B981',
      textColor: '#6EE7B7',
      font: `600 10px ${FONT_MONO}`,
      padX: 7,
      height: 18,
    });
  }

  // Interactive joint handles (selected dancer only)
  if (opts.showJoints && opts.isSelected) {
    for (const jointId of DRAGGABLE_JOINTS) {
      const pt = projected[jointId];
      const isEffector = END_EFFECTOR_JOINTS.has(jointId);
      const isHovered = jointId === opts.hoveredJointId;
      const isActive = jointId === opts.activeJointId;
      const baseR = isSolo ? (isEffector ? 7 : 5.2) : isEffector ? 5.5 : 4;
      const r = isActive ? baseR + 3 : isHovered ? baseR + 2 : baseR;

      ctx.save();
      if (isActive || isHovered) {
        ctx.shadowColor = isEffector ? 'rgba(34, 211, 238, 0.85)' : 'rgba(245, 158, 11, 0.75)';
        ctx.shadowBlur = 12;
      }
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.fillStyle = isActive
        ? '#F1F5F9'
        : isEffector
          ? '#22D3EE'
          : isHovered
            ? '#FDE68A'
            : '#F59E0B';
      ctx.fill();
      ctx.lineWidth = isActive ? 2.4 : 1.6;
      ctx.strokeStyle = '#081018';
      ctx.stroke();
      ctx.restore();
    }

    const tooltipId = opts.activeJointId ?? opts.hoveredJointId;
    if (tooltipId) {
      const pt = projected[tooltipId];
      drawPill(ctx, pt.x, pt.y - 20, JOINT_LABELS_ES[tooltipId], {
        bg: 'rgba(10, 13, 18, 0.94)',
        border: END_EFFECTOR_JOINTS.has(tooltipId) ? '#22D3EE' : '#F59E0B',
        textColor: '#F1F5F9',
        font: `600 10px ${FONT_MONO}`,
        padX: 7,
        height: 18,
      });
    }
  }
}

export interface ProjectedPerformerBundle {
  performer: Performer;
  pose: BodyPose;
  placement: DancerPlacement;
  projected: ProjectedSkeleton2D;
  activeStepName?: string;
}

export function buildProjectedPerformers(
  vp: PoseViewportConfig,
  project: ChoreographyProject,
  snapshot: FrameSnapshot,
  selectedPerformerId: string | null,
): ProjectedPerformerBundle[] {
  const list =
    vp.scope === 'solo'
      ? project.performers.filter((p) => p.id === (selectedPerformerId ?? project.performers[0]?.id))
      : project.performers;

  return list
    .map((performer) => {
      const state = snapshot.performers[performer.id];
      if (!state) return null;
      const placement: DancerPlacement = {
        stageX: vp.scope === 'solo' ? 0 : state.x,
        stageY: vp.scope === 'solo' ? 0 : state.y,
        totalYawDeg:
          vp.scope === 'solo'
            ? state.bodyPose.rootYawDeg
            : state.facingDeg + state.bodyPose.rootYawDeg,
      };
      const joints = solveSkeletonJoints(state.bodyPose);
      const projected = projectDancerSkeleton(vp, joints, placement);
      return {
        performer,
        pose: state.bodyPose,
        placement,
        projected,
        ...(state.activeStepName ? { activeStepName: state.activeStepName } : {}),
      };
    })
    .filter((item): item is ProjectedPerformerBundle => item !== null)
    .sort((a, b) => b.projected.pelvis.depth - a.projected.pelvis.depth);
}

function drawGroupPerformerPill(
  ctx: CanvasRenderingContext2D,
  item: ProjectedPerformerBundle,
  isSelected: boolean,
): void {
  const feetMidY = Math.max(item.projected.footL.y, item.projected.footR.y);
  const labelText =
    isSelected && item.activeStepName
      ? `${item.performer.name} · ${item.activeStepName}`
      : item.performer.name;
  drawPill(ctx, item.projected.pelvis.x, feetMidY + 14, labelText, {
    bg: 'rgba(10, 13, 18, 0.92)',
    border: isSelected && item.activeStepName
      ? '#10B981'
      : isSelected
        ? '#22D3EE'
        : 'rgba(51, 65, 85, 0.85)',
    textColor: isSelected && item.activeStepName
      ? '#6EE7B7'
      : isSelected
        ? '#F1F5F9'
        : '#CBD5E1',
    font: `600 9.5px ${FONT_MONO}`,
    padX: 5.5,
    height: 15,
  });
}

/**
 * Renders the Pose Studio canvas in either Solo detail view or full Group 3D perspective stage view.
 */
export function renderPoseStage(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  params: RenderPoseStageParams,
): { vp: PoseViewportConfig; projectedPerformers: ProjectedPerformerBundle[] } {
  const {
    project,
    snapshot,
    scope,
    cameraYawDeg,
    selectedPerformerId,
    hoveredJointId,
    activeJointId,
    hoveredPerformerId,
    showJoints,
    showOnionSkin,
    showFloorGrid,
    onionPrevPose = null,
    onionNextPose = null,
  } = params;

  const vp = computePoseViewport(canvasWidth, canvasHeight, project.stage, scope, cameraYawDeg);
  const projectedPerformers = buildProjectedPerformers(vp, project, snapshot, selectedPerformerId);

  ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  drawBackdrop(ctx, vp);

  if (showFloorGrid) {
    if (scope === 'solo') drawSoloFloor(ctx, vp);
    else drawGroupFloor(ctx, vp);
  }

  // Draw contact shadows beneath dancers first
  for (const item of projectedPerformers) {
    const pelvisY = 0.9 + item.pose.pelvisOffset.y;
    drawGroundShadow(ctx, vp, item.placement, pelvisY, item.performer.color);
  }

  // Draw Onion-Skin silhouettes for the active dancer
  if (showOnionSkin) {
    const selectedBundle =
      projectedPerformers.find((item) => item.performer.id === selectedPerformerId) ??
      projectedPerformers[0];
    if (selectedBundle) {
      if (onionPrevPose) {
        const prevJoints = solveSkeletonJoints(onionPrevPose);
        const prevProj = projectDancerSkeleton(vp, prevJoints, selectedBundle.placement);
        drawGhostSkeleton(ctx, prevProj, 'rgba(34, 211, 238, 0.36)', scope === 'solo');
      }
      if (onionNextPose) {
        const nextJoints = solveSkeletonJoints(onionNextPose);
        const nextProj = projectDancerSkeleton(vp, nextJoints, selectedBundle.placement);
        drawGhostSkeleton(ctx, nextProj, 'rgba(245, 158, 11, 0.36)', scope === 'solo');
      }
    }
  }

  // Painter's-order render (furthest -> closest)
  for (const item of projectedPerformers) {
    const isSelected =
      scope === 'solo' || item.performer.id === (selectedPerformerId ?? project.performers[0]?.id);
    drawDancerRig(ctx, vp, item.performer, item.pose, item.projected, item.placement, {
      isSelected,
      isHovered: item.performer.id === hoveredPerformerId,
      showJoints,
      hoveredJointId,
      activeJointId,
      activeStepName: item.activeStepName,
    });
  }

  // Foreground label pass in Group view (non-selected first, selected last on top)
  if (scope === 'group') {
    const activePid = selectedPerformerId ?? project.performers[0]?.id ?? null;
    for (const item of projectedPerformers) {
      if (item.performer.id === activePid) continue;
      drawGroupPerformerPill(ctx, item, false);
    }
    const selectedBundle = projectedPerformers.find((item) => item.performer.id === activePid);
    if (selectedBundle) {
      drawGroupPerformerPill(ctx, selectedBundle, true);
    }
  }

  return { vp, projectedPerformers };
}
