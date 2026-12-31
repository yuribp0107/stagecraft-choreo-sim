import type {
  ChoreographyProject,
  CollisionEvent,
  FrameSnapshot,
  Keyframe,
  Performer,
  PerformerSegmentTrajectory,
  SpatialDiagnostics,
  Vec2Meters,
} from '../types/choreography.ts';
import {
  facingDegToCanvasRad,
  metersToPixels,
  stageToScreen,
  type StageViewport,
} from './viewport.ts';

export interface RenderStageParams {
  project: ChoreographyProject;
  snapshot: FrameSnapshot;
  trajectories: PerformerSegmentTrajectory[];
  diagnostics: SpatialDiagnostics;
  selectedPerformerId: string | null;
  selectedKeyframeId: string;
  hoveredPerformerId: string | null;
  hoveredTargetPerformerId?: string | null;
  draggingTargetPerformerId?: string | null;
  showGrid: boolean;
  showOnionSkin: boolean;
  showSafetyRings: boolean;
  showBezierHandles: boolean;
  cursorMeters: Vec2Meters | null;
}

const COLORS = {
  bgCanvas: '#0A0D12',
  stageFloor: '#0D131C',
  stageBorder: '#334155',
  gridMinor: '#1E293B',
  gridMajor: '#29384F',
  cyan: '#22D3EE',
  emerald: '#10B981',
  amber: '#F59E0B',
  crimson: '#EF4444',
  textPrimary: '#F1F5F9',
  textSecondary: '#CBD5E1',
  textMuted: '#64748B',
  darkInk: '#081018',
  pillBg: 'rgba(10, 13, 18, 0.88)',
  dangerPillBg: 'rgba(28, 10, 14, 0.94)',
} as const;

const FONT_MONO = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
const FONT_SANS = '"Inter", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawBadgePill(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  text: string,
  opts: {
    bg: string;
    border: string;
    textColor: string;
    font?: string;
    padX?: number;
    height?: number;
  },
): void {
  ctx.save();
  ctx.font = opts.font ?? `600 10px ${FONT_MONO}`;
  const padX = opts.padX ?? 6;
  const height = opts.height ?? 16;
  const width = ctx.measureText(text).width + padX * 2;
  const x = cx - width * 0.5;
  const y = cy - height * 0.5;

  drawRoundedRectPath(ctx, x, y, width, height, 4);
  ctx.fillStyle = opts.bg;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = opts.border;
  ctx.stroke();

  ctx.fillStyle = opts.textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

function drawBackgroundAndStageFloor(ctx: CanvasRenderingContext2D, vp: StageViewport): void {
  const { canvasWidth, canvasHeight, stageLeft, stageTop, stageWidthPx, stageHeightPx } = vp;

  // Obsidian canvas backdrop
  ctx.fillStyle = COLORS.bgCanvas;
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  // Subtle cool theatrical lighting wash behind the stage
  const cx = stageLeft + stageWidthPx * 0.5;
  const cy = stageTop + stageHeightPx * 0.5;
  const glowRadius = Math.max(stageWidthPx, stageHeightPx) * 0.78;
  const bgGrad = ctx.createRadialGradient(cx, cy, Math.min(stageWidthPx, stageHeightPx) * 0.15, cx, cy, glowRadius);
  bgGrad.addColorStop(0, 'rgba(34, 211, 238, 0.045)');
  bgGrad.addColorStop(0.55, 'rgba(15, 23, 42, 0.12)');
  bgGrad.addColorStop(1, 'rgba(10, 13, 18, 0)');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  // Subtle apron frame shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = COLORS.stageFloor;
  ctx.fillRect(stageLeft, stageTop, stageWidthPx, stageHeightPx);
  ctx.restore();

  // Floor radial depth gradient (slightly brighter near downstage edge)
  const dsPoint = stageToScreen(vp, { x: 0, y: 0 });
  const floorGrad = ctx.createRadialGradient(
    dsPoint.x,
    dsPoint.y,
    0,
    dsPoint.x,
    dsPoint.y,
    Math.max(stageWidthPx, stageHeightPx) * 0.9,
  );
  floorGrad.addColorStop(0, 'rgba(34, 211, 238, 0.055)');
  floorGrad.addColorStop(0.5, 'rgba(13, 19, 28, 0)');
  floorGrad.addColorStop(1, 'rgba(2, 6, 12, 0.35)');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(stageLeft, stageTop, stageWidthPx, stageHeightPx);
}

function drawGridAndCenterLine(ctx: CanvasRenderingContext2D, vp: StageViewport): void {
  const { stage, stageLeft, stageTop, stageWidthPx, stageHeightPx, pxPerMeter, viewMode } = vp;
  const halfW = stage.widthMeters * 0.5;
  const depth = stage.depthMeters;
  const step = stage.gridStepMeters > 0 ? stage.gridStepMeters : 1;

  ctx.save();
  ctx.beginPath();
  ctx.rect(stageLeft, stageTop, stageWidthPx, stageHeightPx);
  ctx.clip();

  // Vertical meter lines (drawn symmetrically outward from Center Line x = 0)
  const maxStepIndex = Math.floor(halfW / step);
  for (let i = -maxStepIndex; i <= maxStepIndex; i++) {
    if (i === 0) continue;
    const xMeters = i * step;
    const topPt = stageToScreen(vp, { x: xMeters, y: depth });
    const isMajor = Math.abs(i) % 2 === 0;
    ctx.beginPath();
    ctx.moveTo(topPt.x, stageTop);
    ctx.lineTo(topPt.x, stageTop + stageHeightPx);
    ctx.lineWidth = isMajor ? 1.1 : 0.75;
    ctx.strokeStyle = isMajor ? COLORS.gridMajor : COLORS.gridMinor;
    ctx.globalAlpha = isMajor ? 0.72 : 0.48;
    ctx.stroke();
  }

  // Horizontal meter lines (from y = 0 up to depth)
  const maxDepthIndex = Math.floor(depth / step);
  for (let j = 1; j < maxDepthIndex; j++) {
    const yMeters = j * step;
    const leftPt = stageToScreen(vp, { x: -halfW, y: yMeters });
    const isMajor = j % 2 === 0;
    ctx.beginPath();
    ctx.moveTo(stageLeft, leftPt.y);
    ctx.lineTo(stageLeft + stageWidthPx, leftPt.y);
    ctx.lineWidth = isMajor ? 1.1 : 0.75;
    ctx.strokeStyle = isMajor ? COLORS.gridMajor : COLORS.gridMinor;
    ctx.globalAlpha = isMajor ? 0.72 : 0.48;
    ctx.stroke();
  }

  // Center Stage marley tape mark
  const centerPt = stageToScreen(vp, { x: 0, y: depth * 0.5 });
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = COLORS.cyan;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(centerPt.x - 6, centerPt.y);
  ctx.lineTo(centerPt.x + 6, centerPt.y);
  ctx.moveTo(centerPt.x, centerPt.y - 6);
  ctx.lineTo(centerPt.x, centerPt.y + 6);
  ctx.stroke();

  // Bold Center Line (0m) in cyan dashed stroke
  const clTop = stageToScreen(vp, { x: 0, y: viewMode === 'mirror' ? 0 : depth });
  const clBottom = stageToScreen(vp, { x: 0, y: viewMode === 'mirror' ? depth : 0 });
  ctx.globalAlpha = 0.68;
  ctx.strokeStyle = COLORS.cyan;
  ctx.lineWidth = 1.65;
  ctx.setLineDash([7, 5]);
  ctx.beginPath();
  ctx.moveTo(clTop.x, clTop.y);
  ctx.lineTo(clBottom.x, clBottom.y);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.restore();

  // CL 0m pill tag inset near the upstage end of the center line
  const clTagY = viewMode === 'mirror' ? stageTop + stageHeightPx - 14 : stageTop + 14;
  drawBadgePill(ctx, clTop.x, clTagY, 'CL 0m', {
    bg: 'rgba(8, 22, 32, 0.92)',
    border: 'rgba(34, 211, 238, 0.58)',
    textColor: COLORS.cyan,
    font: `700 9.5px ${FONT_MONO}`,
    padX: 5,
    height: 15,
  });

  // Perimeter meter tick labels (outside stage border)
  ctx.save();
  ctx.font = `500 10px ${FONT_MONO}`;
  const labelEvery = pxPerMeter >= 38 ? 1 : 2;
  const xTickY = stageTop + stageHeightPx + 12;

  for (let i = -maxStepIndex; i <= maxStepIndex; i++) {
    if (i % labelEvery !== 0 && i !== 0) continue;
    const xMeters = i * step;
    const pt = stageToScreen(vp, { x: xMeters, y: 0 });
    const text = i === 0 ? '0m' : `${xMeters > 0 ? '+' : ''}${Number(xMeters.toFixed(1))}m`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = i === 0 ? COLORS.cyan : COLORS.textMuted;
    ctx.fillText(text, pt.x, xTickY);
  }

  for (let j = 0; j <= maxDepthIndex; j++) {
    if (j % labelEvery !== 0 && j !== 0 && j !== maxDepthIndex) continue;
    const yMeters = j * step;
    const pt = stageToScreen(vp, { x: viewMode === 'mirror' ? halfW : -halfW, y: yMeters });
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = j === 0 ? COLORS.cyan : COLORS.textMuted;
    ctx.fillText(`${Number(yMeters.toFixed(1))}m`, stageLeft - 8, pt.y);
  }

  ctx.restore();
}

function drawStageBorderAndLabels(ctx: CanvasRenderingContext2D, vp: StageViewport): void {
  const { stageLeft, stageTop, stageWidthPx, stageHeightPx, viewMode, canvasWidth } = vp;
  const centerX = stageLeft + stageWidthPx * 0.5;
  const centerY = stageTop + stageHeightPx * 0.5;

  // Stage perimeter border
  ctx.save();
  ctx.strokeStyle = COLORS.stageBorder;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(stageLeft, stageTop, stageWidthPx, stageHeightPx);

  // Subtle theatrical downstage footlight strip accent (audience/mirror wall)
  const dsY = viewMode === 'mirror' ? stageTop : stageTop + stageHeightPx;
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.72)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(stageLeft, dsY);
  ctx.lineTo(stageLeft + stageWidthPx, dsY);
  ctx.stroke();

  // Corner registration ticks (CAD feel)
  const tick = 8;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(stageLeft - tick, stageTop);
  ctx.lineTo(stageLeft, stageTop);
  ctx.lineTo(stageLeft, stageTop - tick);
  ctx.moveTo(stageLeft + stageWidthPx + tick, stageTop);
  ctx.lineTo(stageLeft + stageWidthPx, stageTop);
  ctx.lineTo(stageLeft + stageWidthPx, stageTop - tick);
  ctx.moveTo(stageLeft - tick, stageTop + stageHeightPx);
  ctx.lineTo(stageLeft, stageTop + stageHeightPx);
  ctx.lineTo(stageLeft, stageTop + stageHeightPx + tick);
  ctx.moveTo(stageLeft + stageWidthPx + tick, stageTop + stageHeightPx);
  ctx.lineTo(stageLeft + stageWidthPx, stageTop + stageHeightPx);
  ctx.lineTo(stageLeft + stageWidthPx, stageTop + stageHeightPx + tick);
  ctx.stroke();

  // Edge orientation labels dynamically flipped between Audience and Mirror view
  const topLabel = viewMode === 'mirror' ? 'DOWNSTAGE (MIRROR)' : 'UPSTAGE (BACK)';
  const bottomLabel = viewMode === 'mirror' ? 'UPSTAGE (BACK)' : 'DOWNSTAGE (AUDIENCE)';
  const leftLabel = viewMode === 'mirror' ? 'STAGE LEFT (+X)' : 'STAGE RIGHT (-X)';
  const rightLabel = viewMode === 'mirror' ? 'STAGE RIGHT (-X)' : 'STAGE LEFT (+X)';

  ctx.font = `700 10px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Top edge label
  ctx.fillStyle = viewMode === 'mirror' ? COLORS.cyan : COLORS.textMuted;
  ctx.fillText(topLabel, centerX, Math.max(12, stageTop - 16));

  // Bottom edge label
  ctx.fillStyle = viewMode === 'mirror' ? COLORS.textMuted : COLORS.cyan;
  ctx.fillText(bottomLabel, centerX, stageTop + stageHeightPx + 30);

  // Left edge label (rotated -90 deg)
  ctx.save();
  ctx.translate(Math.max(12, stageLeft - 42), centerY);
  ctx.rotate(-Math.PI * 0.5);
  ctx.fillStyle = COLORS.textMuted;
  ctx.fillText(leftLabel, 0, 0);
  ctx.restore();

  // Right edge label (rotated +90 deg)
  ctx.save();
  ctx.translate(Math.min(canvasWidth - 12, stageLeft + stageWidthPx + 24), centerY);
  ctx.rotate(Math.PI * 0.5);
  ctx.fillStyle = COLORS.textMuted;
  ctx.fillText(rightLabel, 0, 0);
  ctx.restore();

  ctx.restore();
}

function drawCursorCrosshair(
  ctx: CanvasRenderingContext2D,
  vp: StageViewport,
  cursorMeters: Vec2Meters | null,
): void {
  if (!cursorMeters) return;
  const halfW = vp.stage.widthMeters * 0.5;
  if (
    cursorMeters.x < -halfW ||
    cursorMeters.x > halfW ||
    cursorMeters.y < 0 ||
    cursorMeters.y > vp.stage.depthMeters
  ) {
    return;
  }

  const pt = stageToScreen(vp, cursorMeters);
  ctx.save();
  ctx.beginPath();
  ctx.rect(vp.stageLeft, vp.stageTop, vp.stageWidthPx, vp.stageHeightPx);
  ctx.clip();

  ctx.strokeStyle = 'rgba(34, 211, 238, 0.22)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(vp.stageLeft, pt.y);
  ctx.lineTo(vp.stageLeft + vp.stageWidthPx, pt.y);
  ctx.moveTo(pt.x, vp.stageTop);
  ctx.lineTo(pt.x, vp.stageTop + vp.stageHeightPx);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = 'rgba(34, 211, 238, 0.55)';
  ctx.beginPath();
  ctx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function strokeTrajectoryPolyline(
  ctx: CanvasRenderingContext2D,
  vp: StageViewport,
  traj: PerformerSegmentTrajectory,
): void {
  if (traj.samples.length < 2) return;
  ctx.beginPath();
  const first = stageToScreen(vp, traj.samples[0]);
  ctx.moveTo(first.x, first.y);
  for (let i = 1; i < traj.samples.length; i++) {
    const pt = stageToScreen(vp, traj.samples[i]);
    ctx.lineTo(pt.x, pt.y);
  }
  ctx.stroke();
}

function drawTrajectoryArrowhead(
  ctx: CanvasRenderingContext2D,
  vp: StageViewport,
  traj: PerformerSegmentTrajectory,
  color: string,
  alpha: number,
): void {
  if (traj.samples.length < 4 || traj.arcLengthMeters < 0.35) return;
  const idx = Math.floor(traj.samples.length * 0.62);
  const prev = stageToScreen(vp, traj.samples[Math.max(0, idx - 2)]);
  const curr = stageToScreen(vp, traj.samples[idx]);
  const dx = curr.x - prev.x;
  const dy = curr.y - prev.y;
  if (Math.hypot(dx, dy) < 1) return;

  const angle = Math.atan2(dy, dx);
  const size = 6;
  ctx.save();
  ctx.translate(curr.x, curr.y);
  ctx.rotate(angle);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(-size * 0.75, -size * 0.62);
  ctx.lineTo(-size * 0.4, 0);
  ctx.lineTo(-size * 0.75, size * 0.62);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawTrajectoriesAndGhosts(
  ctx: CanvasRenderingContext2D,
  vp: StageViewport,
  performersById: Map<string, Performer>,
  keyframesById: Map<string, Keyframe>,
  trajectories: PerformerSegmentTrajectory[],
  isActiveTrajectory: (traj: PerformerSegmentTrajectory) => boolean,
  selectedPerformerId: string | null,
  hoveredPerformerId: string | null,
  hoveredTargetPerformerId: string | null,
  draggingTargetPerformerId: string | null,
  showOnionSkin: boolean,
): void {
  if (!showOnionSkin) return;

  // 1) Inactive trajectories lightly at 0.18 alpha
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const traj of trajectories) {
    if (isActiveTrajectory(traj)) continue;
    const performer = performersById.get(traj.performerId);
    if (!performer) continue;
    ctx.globalAlpha = 0.18;
    ctx.strokeStyle = performer.color;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 5]);
    strokeTrajectoryPolyline(ctx, vp, traj);
  }
  ctx.setLineDash([]);
  ctx.restore();

  // 2) Active outgoing trajectories highlighted clearly (0.72 alpha, boosted when selected/hovered)
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const traj of trajectories) {
    if (!isActiveTrajectory(traj)) continue;
    const performer = performersById.get(traj.performerId);
    if (!performer) continue;
    const isTargetHovered = traj.performerId === hoveredTargetPerformerId;
    const isTargetDragging = traj.performerId === draggingTargetPerformerId;
    const isTargetActive = isTargetHovered || isTargetDragging;
    const isFocused =
      isTargetActive ||
      traj.performerId === selectedPerformerId ||
      traj.performerId === hoveredPerformerId;

    ctx.globalAlpha = isFocused ? 0.94 : 0.72;
    ctx.strokeStyle = performer.color;
    ctx.lineWidth = isFocused ? 2.8 : 2.1;
    strokeTrajectoryPolyline(ctx, vp, traj);

    drawTrajectoryArrowhead(ctx, vp, traj, performer.color, isFocused ? 0.95 : 0.78);

    // Ghost target position circle at endpoint of active/selected formation transition
    if (traj.arcLengthMeters >= 0.08 || isTargetDragging) {
      const endPt = stageToScreen(vp, traj.end);
      const safetyPx = metersToPixels(vp, performer.radiusMeters);
      const ghostR = Math.max(11, Math.min(15, safetyPx * 0.65));

      ctx.save();
      if (isTargetActive) {
        ctx.save();
        ctx.shadowColor = 'rgba(34, 211, 238, 0.55)';
        ctx.shadowBlur = 12;
        ctx.strokeStyle = COLORS.cyan;
        ctx.lineWidth = 2;
        ctx.globalAlpha = isTargetDragging ? 0.98 : 0.85;
        ctx.beginPath();
        ctx.arc(endPt.x, endPt.y, ghostR + 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      ctx.fillStyle = performer.color;
      ctx.globalAlpha = isTargetActive ? 0.3 : isFocused ? 0.2 : 0.12;
      ctx.beginPath();
      ctx.arc(endPt.x, endPt.y, ghostR, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = isTargetActive ? 0.98 : isFocused ? 0.78 : 0.56;
      ctx.strokeStyle = isTargetActive ? COLORS.cyan : performer.color;
      ctx.lineWidth = isTargetActive ? 2.2 : 1.5;
      ctx.setLineDash(isTargetDragging ? [] : [3, 3]);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.globalAlpha = isTargetActive ? 1 : isFocused ? 0.9 : 0.7;
      ctx.fillStyle = COLORS.textPrimary;
      ctx.font = `700 9.5px ${FONT_SANS}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(performer.label, endPt.x, endPt.y + 0.5);
      ctx.restore();

      if (isTargetActive) {
        const nextKfName = keyframesById.get(traj.toKeyframeId)?.name ?? 'Next';
        const pillText = `→ ${nextKfName} · ${traj.end.x.toFixed(1)}m, ${traj.end.y.toFixed(1)}m`;
        const pillY =
          endPt.y - ghostR - 16 < vp.stageTop + 10 ? endPt.y + ghostR + 16 : endPt.y - ghostR - 16;
        drawBadgePill(ctx, endPt.x, pillY, pillText, {
          bg: 'rgba(8, 22, 32, 0.94)',
          border: 'rgba(34, 211, 238, 0.85)',
          textColor: '#CFFAFE',
          font: `600 9.5px ${FONT_MONO}`,
          padX: 6,
          height: 16,
        });
      }
    }
  }
  ctx.restore();
}

function drawHighSpeedSegments(
  ctx: CanvasRenderingContext2D,
  vp: StageViewport,
  project: ChoreographyProject,
  trajectories: PerformerSegmentTrajectory[],
  diagnostics: SpatialDiagnostics,
  isActiveTrajectory: (traj: PerformerSegmentTrajectory) => boolean,
): void {
  const maxSafe = project.stage.maxSafeSpeedMs;

  // Read pre-evaluated sample.speedMs directly from PerformerSegmentTrajectory.samples
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const traj of trajectories) {
    const active = isActiveTrajectory(traj);
    let hasExceeded = false;

    for (let i = 1; i < traj.samples.length; i++) {
      const prev = traj.samples[i - 1];
      const curr = traj.samples[i];
      if (curr.speedMs <= maxSafe) continue;
      hasExceeded = true;

      const p0 = stageToScreen(vp, prev);
      const p1 = stageToScreen(vp, curr);

      // Soft outer amber glow
      ctx.globalAlpha = active ? 0.34 : 0.14;
      ctx.strokeStyle = COLORS.amber;
      ctx.lineWidth = active ? 8 : 5;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();

      // Core crisp amber warning stroke
      ctx.globalAlpha = active ? 0.96 : 0.42;
      ctx.strokeStyle = COLORS.amber;
      ctx.lineWidth = active ? 3.2 : 1.8;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }

    if (hasExceeded && active) {
      const peakPt = stageToScreen(vp, traj.peakPosition);
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = COLORS.amber;
      ctx.beginPath();
      ctx.arc(peakPt.x, peakPt.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // Compact speed badge at peakPosition for active warnings
  for (const warning of diagnostics.speedWarnings) {
    const matchesActive = trajectories.some(
      (t) =>
        isActiveTrajectory(t) &&
        t.segmentIndex === warning.segmentIndex &&
        t.performerId === warning.performerId,
    );
    if (!matchesActive) continue;

    const pt = stageToScreen(vp, warning.peakPosition);
    drawBadgePill(ctx, pt.x, pt.y - 16, `⚡ ${warning.peakSpeedMs.toFixed(1)}m/s`, {
      bg: 'rgba(30, 20, 6, 0.92)',
      border: 'rgba(245, 158, 11, 0.8)',
      textColor: '#FCD34D',
      font: `700 9.5px ${FONT_MONO}`,
      padX: 5,
      height: 15,
    });
  }
}

function drawCollisionZones(
  ctx: CanvasRenderingContext2D,
  vp: StageViewport,
  diagnostics: SpatialDiagnostics,
  activeSegmentIndex: number,
  snapshotTimeSec: number,
): void {
  for (const collision of diagnostics.collisions) {
    const isActive =
      collision.segmentIndex === activeSegmentIndex ||
      Math.abs(collision.timeSec - snapshotTimeSec) < 0.25;

    const midPt = stageToScreen(vp, collision.midpoint);
    const ptA = stageToScreen(vp, collision.positionA);
    const ptB = stageToScreen(vp, collision.positionB);

    const haloRadiusMeters = Math.max(0.55, collision.requiredClearanceMeters * 0.65);
    const haloR = Math.max(20, metersToPixels(vp, haloRadiusMeters));

    ctx.save();
    if (isActive) {
      // Translucent crimson radial danger halo
      const haloGrad = ctx.createRadialGradient(midPt.x, midPt.y, 2, midPt.x, midPt.y, haloR * 1.15);
      haloGrad.addColorStop(0, 'rgba(239, 68, 68, 0.42)');
      haloGrad.addColorStop(0.65, 'rgba(239, 68, 68, 0.2)');
      haloGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(midPt.x, midPt.y, haloR * 1.15, 0, Math.PI * 2);
      ctx.fill();

      // Crisp dashed perimeter halo
      ctx.strokeStyle = COLORS.crimson;
      ctx.lineWidth = 1.8;
      ctx.globalAlpha = 0.92;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(midPt.x, midPt.y, haloR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Dashed line connecting colliding performer centers positionA <-> positionB
      ctx.strokeStyle = '#FCA5A5';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(ptA.x, ptA.y);
      ctx.lineTo(ptB.x, ptB.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Endpoints at positionA and positionB
      ctx.fillStyle = COLORS.crimson;
      ctx.beginPath();
      ctx.arc(ptA.x, ptA.y, 3.2, 0, Math.PI * 2);
      ctx.arc(ptB.x, ptB.y, 3.2, 0, Math.PI * 2);
      ctx.fill();

      // Dark pill badge showing COLLISION -X.XXm deficit
      const label = `COLLISION -${collision.clearanceDeficitMeters.toFixed(2)}m`;
      const badgeY =
        midPt.y - haloR - 11 < vp.stageTop + 10 ? midPt.y + haloR + 11 : midPt.y - haloR - 11;
      drawBadgePill(ctx, midPt.x, badgeY, label, {
        bg: COLORS.dangerPillBg,
        border: COLORS.crimson,
        textColor: '#FCA5A5',
        font: `700 10px ${FONT_MONO}`,
        padX: 7,
        height: 18,
      });
    } else {
      // Subtle ghost danger zone for collisions in non-active segments
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = COLORS.crimson;
      ctx.beginPath();
      ctx.arc(midPt.x, midPt.y, haloR * 0.72, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 0.45;
      ctx.strokeStyle = COLORS.crimson;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }
}

function drawBezierHandles(
  ctx: CanvasRenderingContext2D,
  vp: StageViewport,
  trajectories: PerformerSegmentTrajectory[],
  selectedKeyframeId: string,
  selectedPerformerId: string | null,
  hoveredPerformerId: string | null,
  showBezierHandles: boolean,
): void {
  if (!showBezierHandles) return;

  for (const traj of trajectories) {
    if (traj.fromKeyframeId !== selectedKeyframeId) continue;

    const startPt = stageToScreen(vp, traj.start);
    const cpPt = stageToScreen(vp, traj.controlPoint);
    const endPt = stageToScreen(vp, traj.end);

    const isSelected = traj.performerId === selectedPerformerId;
    const isHovered = traj.performerId === hoveredPerformerId;
    const isEmphasized = isSelected || isHovered || traj.hasCustomControlPoint;

    // Guide arms: start -> controlPoint -> end
    ctx.save();
    ctx.strokeStyle = isEmphasized ? COLORS.cyan : COLORS.textMuted;
    ctx.globalAlpha = isSelected ? 0.78 : traj.hasCustomControlPoint ? 0.58 : 0.34;
    ctx.lineWidth = isSelected ? 1.4 : 1.0;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(startPt.x, startPt.y);
    ctx.lineTo(cpPt.x, cpPt.y);
    ctx.lineTo(endPt.x, endPt.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Diamond control-point marker
    const halfDiag = isSelected ? 7.5 : traj.hasCustomControlPoint ? 6.5 : 5.5;
    ctx.translate(cpPt.x, cpPt.y);
    ctx.rotate(Math.PI * 0.25);

    if (isSelected) {
      ctx.shadowColor = 'rgba(34, 211, 238, 0.55)';
      ctx.shadowBlur = 10;
    }

    ctx.beginPath();
    ctx.rect(-halfDiag * 0.72, -halfDiag * 0.72, halfDiag * 1.44, halfDiag * 1.44);
    ctx.fillStyle = isSelected
      ? COLORS.cyan
      : traj.hasCustomControlPoint
        ? 'rgba(34, 211, 238, 0.85)'
        : '#0F172A';
    ctx.fill();
    ctx.lineWidth = isSelected ? 1.8 : 1.4;
    ctx.strokeStyle = isEmphasized ? COLORS.darkInk : COLORS.textMuted;
    ctx.stroke();
    ctx.restore();
  }
}

function drawPerformers(
  ctx: CanvasRenderingContext2D,
  vp: StageViewport,
  project: ChoreographyProject,
  snapshot: FrameSnapshot,
  collidingPerformerIds: Set<string>,
  selectedPerformerId: string | null,
  hoveredPerformerId: string | null,
  showSafetyRings: boolean,
): void {
  // Draw non-selected performers first, hovered next, selected last (on top)
  const sorted = [...project.performers].sort((a, b) => {
    const rank = (id: string) => (id === selectedPerformerId ? 2 : id === hoveredPerformerId ? 1 : 0);
    return rank(a.id) - rank(b.id);
  });

  const maxSafeSpeed = project.stage.maxSafeSpeedMs;

  for (const performer of sorted) {
    const state = snapshot.performers[performer.id];
    if (!state) continue;

    const pt = stageToScreen(vp, state);
    const safetyR = metersToPixels(vp, performer.radiusMeters);
    const discR = Math.max(11, Math.min(20, safetyR * 0.76));

    const isSelected = performer.id === selectedPerformerId;
    const isHovered = performer.id === hoveredPerformerId;
    const isColliding = collidingPerformerIds.has(performer.id);
    const isSpeeding = state.speedMs > maxSafeSpeed;

    // Safety ring scaled to physical radiusMeters
    if (showSafetyRings) {
      ctx.save();
      if (isColliding) {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.16)';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, safetyR, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.strokeStyle = isColliding
        ? COLORS.crimson
        : isSpeeding
          ? COLORS.amber
          : performer.color;
      ctx.globalAlpha = isColliding ? 0.95 : isSelected ? 0.78 : isSpeeding ? 0.85 : 0.42;
      ctx.lineWidth = isColliding ? 2 : 1.3;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, safetyR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Outer focus/selection ring
    if (isSelected) {
      ctx.save();
      ctx.shadowColor = 'rgba(34, 211, 238, 0.45)';
      ctx.shadowBlur = 12;
      ctx.strokeStyle = COLORS.cyan;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, discR + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (isHovered) {
      ctx.save();
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, discR + 2.8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Directional facing chevron mounted along facingDegToCanvasRad
    const facingRad = facingDegToCanvasRad(state.facingDeg, vp.viewMode);
    ctx.save();
    ctx.translate(pt.x, pt.y);
    ctx.rotate(facingRad);
    const baseDist = discR + 0.5;
    const tipDist = discR + 7.5;
    const halfSpread = 4.6;
    ctx.beginPath();
    ctx.moveTo(tipDist, 0);
    ctx.lineTo(baseDist, -halfSpread);
    ctx.lineTo(baseDist + 1.5, 0);
    ctx.lineTo(baseDist, halfSpread);
    ctx.closePath();
    ctx.fillStyle = isSelected ? COLORS.cyan : COLORS.textPrimary;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.darkInk;
    ctx.stroke();

    // Subtle top-down arm reach cues derived from evaluated body pose
    const armScale = Math.min(20, vp.pxPerMeter * 0.46);
    const maxReachPx = discR + 13;
    const clampArm = (x: number, y: number) => {
      const len = Math.hypot(x, y);
      if (len <= maxReachPx || len < 1e-6) return { x, y, len };
      const ratio = maxReachPx / len;
      return { x: x * ratio, y: y * ratio, len: maxReachPx };
    };
    const leftTip = clampArm(state.armHint.leftZ * armScale, -state.armHint.leftX * armScale);
    const rightTip = clampArm(state.armHint.rightZ * armScale, -state.armHint.rightX * armScale);
    const shoulderOffset = discR * 0.52;
    const armAlpha = 0.55 + state.armHint.elevationNorm * 0.35;
    const highHands = state.armHint.elevationNorm > 0.62;

    for (const [tip, anchorY] of [
      [leftTip, -shoulderOffset],
      [rightTip, shoulderOffset],
    ] as const) {
      if (tip.len <= discR * 0.85) continue;
      ctx.save();
      ctx.globalAlpha = armAlpha;
      ctx.strokeStyle = performer.color;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, anchorY);
      ctx.lineTo(tip.x, tip.y);
      ctx.stroke();

      ctx.fillStyle = highHands ? COLORS.textPrimary : performer.color;
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // Solid performer disc with crisp dark inner border
    ctx.save();
    ctx.fillStyle = performer.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, discR, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.darkInk;
    ctx.stroke();

    // Crisp bold centered label in high-contrast dark ink
    ctx.fillStyle = COLORS.darkInk;
    ctx.font = `800 ${Math.round(Math.max(10, Math.min(13, discR * 0.72)))}px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(performer.label, pt.x, pt.y + 0.5);
    ctx.restore();

    // Compact name (+ active step / speed) pill directly below performer
    const pillText =
      state.activeStepName && isSelected
        ? state.isMoving
          ? `${performer.name} · ${state.activeStepName} · ${state.speedMs.toFixed(1)}m/s`
          : `${performer.name} · ${state.activeStepName}`
        : state.activeStepName && !state.isMoving
          ? `${performer.name} · ${state.activeStepName}`
          : state.isMoving
            ? `${performer.name} · ${state.speedMs.toFixed(1)}m/s`
            : performer.name;
    const showsStep = Boolean(state.activeStepName && (isSelected || !state.isMoving));
    const pillOffset = showSafetyRings ? Math.max(discR, safetyR) + 14 : discR + 18;
    const pillBorder = isColliding
      ? 'rgba(239, 68, 68, 0.85)'
      : isSpeeding
        ? 'rgba(245, 158, 11, 0.85)'
        : showsStep
          ? 'rgba(16, 185, 129, 0.78)'
          : isSelected
            ? 'rgba(34, 211, 238, 0.8)'
            : 'rgba(36, 48, 66, 0.9)';
    const pillTextColor = isColliding
      ? '#FCA5A5'
      : isSpeeding
        ? '#FCD34D'
        : showsStep
          ? '#6EE7B7'
          : isSelected
            ? COLORS.textPrimary
            : COLORS.textSecondary;

    drawBadgePill(ctx, pt.x, pt.y + pillOffset, pillText, {
      bg: COLORS.pillBg,
      border: pillBorder,
      textColor: pillTextColor,
      font: `600 9.5px ${FONT_MONO}`,
      padX: 5.5,
      height: 15,
    });
  }
}

/**
 * Renders the full high-contrast 2D obsidian StageCraft stage canvas.
 * Consumes strictly pre-evaluated snapshot, trajectory samples, and diagnostics.
 */
export function renderStage(
  ctx: CanvasRenderingContext2D,
  vp: StageViewport,
  params: RenderStageParams,
): void {
  const {
    project,
    snapshot,
    trajectories,
    diagnostics,
    selectedPerformerId,
    selectedKeyframeId,
    hoveredPerformerId,
    hoveredTargetPerformerId = null,
    draggingTargetPerformerId = null,
    showGrid,
    showOnionSkin,
    showSafetyRings,
    showBezierHandles,
    cursorMeters,
  } = params;

  const performersById = new Map<string, Performer>();
  for (const p of project.performers) {
    performersById.set(p.id, p);
  }
  const keyframesById = new Map<string, Keyframe>();
  for (const kf of project.keyframes) {
    keyframesById.set(kf.id, kf);
  }

  const hasSelectedOutgoing = trajectories.some((t) => t.fromKeyframeId === selectedKeyframeId);
  const isActiveTrajectory = (traj: PerformerSegmentTrajectory): boolean =>
    hasSelectedOutgoing
      ? traj.fromKeyframeId === selectedKeyframeId
      : traj.segmentIndex === snapshot.segmentIndex;

  const activeSegmentIndex = hasSelectedOutgoing
    ? (trajectories.find((t) => t.fromKeyframeId === selectedKeyframeId)?.segmentIndex ??
      snapshot.segmentIndex)
    : snapshot.segmentIndex;

  // Identify performers involved in active collisions
  const collidingPerformerIds = new Set<string>();
  const activeCollisions: CollisionEvent[] = diagnostics.collisions.filter(
    (c) => c.segmentIndex === activeSegmentIndex || Math.abs(c.timeSec - snapshot.timeSec) < 0.25,
  );
  for (const c of activeCollisions) {
    collidingPerformerIds.add(c.performerA);
    collidingPerformerIds.add(c.performerB);
  }

  ctx.clearRect(0, 0, vp.canvasWidth, vp.canvasHeight);

  drawBackgroundAndStageFloor(ctx, vp);
  if (showGrid) {
    drawGridAndCenterLine(ctx, vp);
  }
  drawStageBorderAndLabels(ctx, vp);
  drawCursorCrosshair(ctx, vp, cursorMeters);
  drawTrajectoriesAndGhosts(
    ctx,
    vp,
    performersById,
    keyframesById,
    trajectories,
    isActiveTrajectory,
    selectedPerformerId,
    hoveredPerformerId,
    hoveredTargetPerformerId,
    draggingTargetPerformerId,
    showOnionSkin,
  );
  drawHighSpeedSegments(ctx, vp, project, trajectories, diagnostics, isActiveTrajectory);
  drawCollisionZones(ctx, vp, diagnostics, activeSegmentIndex, snapshot.timeSec);
  drawBezierHandles(
    ctx,
    vp,
    trajectories,
    selectedKeyframeId,
    selectedPerformerId,
    hoveredPerformerId,
    showBezierHandles,
  );
  drawPerformers(
    ctx,
    vp,
    project,
    snapshot,
    collidingPerformerIds,
    selectedPerformerId,
    hoveredPerformerId,
    showSafetyRings,
  );
}
