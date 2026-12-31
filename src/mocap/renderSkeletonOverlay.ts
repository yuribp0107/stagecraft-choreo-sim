import type { SkeletonJointId } from '../types/choreography.ts';
import type { MotionCaptureFrame } from '../types/mocap.ts';

const BONE_PAIRS: ReadonlyArray<[SkeletonJointId, SkeletonJointId]> = [
  ['pelvis', 'spine'],
  ['spine', 'chest'],
  ['chest', 'head'],
  ['shoulderL', 'shoulderR'],
  ['hipL', 'hipR'],
  ['shoulderL', 'elbowL'],
  ['elbowL', 'handL'],
  ['shoulderR', 'elbowR'],
  ['elbowR', 'handR'],
  ['hipL', 'kneeL'],
  ['kneeL', 'footL'],
  ['hipR', 'kneeR'],
  ['kneeR', 'footR'],
];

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

function confidenceColor(conf: number): string {
  if (conf >= 0.6) return '#22D3EE';
  if (conf >= 0.35) return '#F59E0B';
  return '#EF4444';
}

function computeContainedRect(
  containerW: number,
  containerH: number,
  mediaW?: number,
  mediaH?: number,
): { x: number; y: number; w: number; h: number } {
  if (!mediaW || !mediaH || mediaW <= 0 || mediaH <= 0) {
    return { x: 0, y: 0, w: containerW, h: containerH };
  }
  const mediaRatio = mediaW / mediaH;
  const boxRatio = containerW / Math.max(1, containerH);
  if (mediaRatio > boxRatio) {
    const h = containerW / mediaRatio;
    return { x: 0, y: (containerH - h) * 0.5, w: containerW, h };
  }
  const w = containerH * mediaRatio;
  return { x: (containerW - w) * 0.5, y: 0, w, h: containerH };
}

/**
 * Renders a 2D confidence-colored skeleton aligned to the letterboxed `object-contain` video rect.
 */
export function renderVideoSkeletonOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  frame: MotionCaptureFrame | null,
  opts?: { videoWidth?: number; videoHeight?: number; mirrored?: boolean },
): void {
  ctx.clearRect(0, 0, width, height);
  if (!frame?.overlay2D) return;

  const rect = computeContainedRect(width, height, opts?.videoWidth, opts?.videoHeight);
  const ov = frame.overlay2D;

  const toPx = (jointId: SkeletonJointId): { x: number; y: number; confidence: number } | null => {
    const s = ov[jointId];
    if (!s) return null;
    const nx = opts?.mirrored ? 1 - s.x : s.x;
    return {
      x: rect.x + nx * rect.w,
      y: rect.y + s.y * rect.h,
      confidence: s.confidence,
    };
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineWidth = 2.6;

  for (const [aId, bId] of BONE_PAIRS) {
    const a = toPx(aId);
    const b = toPx(bId);
    if (!a || !b) continue;
    const c = Math.min(a.confidence, b.confidence);
    ctx.strokeStyle = confidenceColor(c);
    ctx.setLineDash(c < 0.35 ? [4, 4] : []);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  for (const id of ALL_JOINTS) {
    const pt = toPx(id);
    if (!pt) continue;
    const r = id === 'head' ? 4.5 : 3.2;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.fillStyle = confidenceColor(pt.confidence);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#0A0D12';
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Renders a raw MotionCaptureFrame in the left preview pane when no video file is loaded
 * (e.g., Phase 2 GVHMR / FlowHMR JSON clips). Prefers `overlay2D` when present, otherwise
 * projects `frame.joints` orthographically in front view (+x right, +y up).
 */
export function renderRawClip3DSkeleton(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  frame: MotionCaptureFrame | null,
  mirrored = false,
): void {
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#0A0D12';
  ctx.fillRect(0, 0, width, height);

  // Subtle background grid
  ctx.save();
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.32)';
  ctx.lineWidth = 1;
  const step = 32;
  for (let x = step; x < width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = step; y < height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  ctx.restore();

  if (!frame) return;

  if (frame.overlay2D && Object.keys(frame.overlay2D).length >= 10) {
    renderVideoSkeletonOverlay(ctx, width, height, frame, { mirrored });
    return;
  }

  // Orthographic front projection of raw 3D joints
  const j = frame.joints;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const id of ALL_JOINTS) {
    const s = j[id];
    const sx = mirrored ? -s.x : s.x;
    if (sx < minX) minX = sx;
    if (sx > maxX) maxX = sx;
    if (s.y < minY) minY = s.y;
    if (s.y > maxY) maxY = s.y;
  }

  const spanX = Math.max(0.9, maxX - minX);
  const spanY = Math.max(1.4, maxY - minY);
  const scale = Math.min((width * 0.72) / spanX, (height * 0.78) / spanY);
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;

  const toPx = (id: SkeletonJointId) => {
    const s = j[id];
    const sx = mirrored ? -s.x : s.x;
    return {
      x: width * 0.5 + (sx - cx) * scale,
      y: height * 0.52 - (s.y - cy) * scale,
      confidence: s.confidence,
    };
  };

  ctx.save();
  // Floor line when near y = 0
  if (minY >= -0.25 && minY <= 0.35) {
    const floorY = height * 0.52 - (0 - cy) * scale;
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.28)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(width * 0.14, floorY);
    ctx.lineTo(width * 0.86, floorY);
    ctx.stroke();
  }

  ctx.lineCap = 'round';
  ctx.lineWidth = 2.6;
  for (const [aId, bId] of BONE_PAIRS) {
    const a = toPx(aId);
    const b = toPx(bId);
    const c = Math.min(a.confidence, b.confidence);
    ctx.strokeStyle = confidenceColor(c);
    ctx.setLineDash(c < 0.35 ? [4, 4] : []);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  for (const id of ALL_JOINTS) {
    const pt = toPx(id);
    const r = id === 'head' ? Math.max(6, scale * 0.085) : 3.5;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    if (id === 'head') {
      ctx.fillStyle = '#18202C';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = confidenceColor(pt.confidence);
      ctx.stroke();
    } else {
      ctx.fillStyle = confidenceColor(pt.confidence);
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#0A0D12';
      ctx.stroke();
    }
  }
  ctx.restore();
}
