import type {
  FormationPresetType,
  Performer,
  PerformerPose,
  StageConfig,
  Vec2Meters,
} from '../types/choreography.ts';

function round2(n: number): number {
  return Number(n.toFixed(2));
}

export function clampToStage(
  pos: Vec2Meters,
  stage: StageConfig,
  marginMeters = stage.defaultPerformerRadiusM,
): Vec2Meters {
  const safeMarginX = Math.min(Math.max(0, marginMeters), stage.widthMeters * 0.45);
  const safeMarginY = Math.min(Math.max(0, marginMeters), stage.depthMeters * 0.45);
  const halfW = stage.widthMeters * 0.5;
  return {
    x: round2(Math.min(Math.max(pos.x, -halfW + safeMarginX), halfW - safeMarginX)),
    y: round2(Math.min(Math.max(pos.y, safeMarginY), stage.depthMeters - safeMarginY)),
  };
}

export function generateFormationPreset(
  preset: FormationPresetType,
  performers: Performer[],
  stage: StageConfig,
): Record<string, PerformerPose> {
  const poses: Record<string, PerformerPose> = {};
  const count = performers.length;
  if (count === 0) return poses;

  const maxRadius = Math.max(
    stage.defaultPerformerRadiusM,
    ...performers.map((p) => p.radiusMeters),
  );
  const padX = Math.max(maxRadius + 0.35, stage.widthMeters * 0.12);
  const padY = Math.max(maxRadius + 0.35, stage.depthMeters * 0.14);
  const usableW = Math.max(1, stage.widthMeters - padX * 2);
  const usableD = Math.max(1, stage.depthMeters - padY * 2);
  const centerY = stage.depthMeters * 0.5;

  if (preset === 'v-formation') {
    const apexY = padY + usableD * 0.08;
    const maxWingDepth = Math.min(usableD * 0.82, 4.4);
    const maxPairs = Math.ceil((count - 1) / 2);

    performers.forEach((p, idx) => {
      let raw: Vec2Meters;
      if (idx === 0) {
        raw = { x: 0, y: apexY };
      } else {
        const pairIndex = Math.ceil(idx / 2);
        const side = idx % 2 === 1 ? -1 : 1;
        const frac = maxPairs > 0 ? pairIndex / maxPairs : 1;
        const xSpread = (usableW * 0.5) * frac;
        const yStep = maxWingDepth * frac;
        raw = { x: side * xSpread, y: apexY + yStep };
      }
      const clamped = clampToStage(raw, stage, p.radiusMeters);
      poses[p.id] = { x: clamped.x, y: clamped.y, facingDeg: 0 };
    });
    return poses;
  }

  if (preset === 'diamond') {
    const rx = Math.min(usableW * 0.44, 4.4);
    const ry = Math.min(usableD * 0.46, 2.8);
    // Walk perimeter of a diamond starting at downstage apex (0, centerY - ry)
    const vertices: Vec2Meters[] = [
      { x: 0, y: centerY - ry },
      { x: rx, y: centerY },
      { x: 0, y: centerY + ry },
      { x: -rx, y: centerY },
    ];
    performers.forEach((p, idx) => {
      let raw: Vec2Meters;
      if (count === 1) {
        raw = { x: 0, y: centerY };
      } else {
        const t = (idx / count) * 4;
        const edge = Math.floor(t) % 4;
        const local = t - Math.floor(t);
        const v0 = vertices[edge];
        const v1 = vertices[(edge + 1) % 4];
        raw = {
          x: v0.x + (v1.x - v0.x) * local,
          y: v0.y + (v1.y - v0.y) * local,
        };
      }
      const clamped = clampToStage(raw, stage, p.radiusMeters);
      poses[p.id] = { x: clamped.x, y: clamped.y, facingDeg: 0 };
    });
    return poses;
  }

  if (preset === 'staggered-lines') {
    const rows = count <= 2 ? 1 : Math.min(3, Math.ceil(count / 4));
    const basePerRow = Math.floor(count / rows);
    const extra = count % rows;
    const rowSpanY = rows === 1 ? 0 : Math.min(usableD * 0.68, 3.6);
    const startY = centerY - rowSpanY * 0.5;
    let cursor = 0;

    for (let r = 0; r < rows; r++) {
      const rowCount = basePerRow + (r < extra ? 1 : 0);
      const y = rows === 1 ? centerY : startY + (rowSpanY * r) / (rows - 1);
      const rowWidth = Math.min(usableW * 0.85, Math.max(2, (rowCount - 1) * 2.2));
      const staggerShift = rows > 1 && r % 2 === 1 ? Math.min(0.95, usableW * 0.1) : 0;

      for (let c = 0; c < rowCount; c++) {
        const p = performers[cursor++];
        if (!p) break;
        const xBase =
          rowCount === 1 ? 0 : -rowWidth * 0.5 + (rowWidth * c) / (rowCount - 1);
        const raw: Vec2Meters = { x: xBase + staggerShift * (rows > 1 && r % 2 === 1 ? 1 : -1), y };
        const clamped = clampToStage(raw, stage, p.radiusMeters);
        poses[p.id] = { x: clamped.x, y: clamped.y, facingDeg: 0 };
      }
    }
    return poses;
  }

  // Circle preset
  const rx = Math.min(usableW * 0.42, usableD * 0.42 * 1.15, 3.4);
  const ry = Math.min(usableD * 0.42, 2.5);
  performers.forEach((p, idx) => {
    if (count === 1) {
      const clamped = clampToStage({ x: 0, y: centerY }, stage, p.radiusMeters);
      poses[p.id] = { x: clamped.x, y: clamped.y, facingDeg: 0 };
      return;
    }
    // Start at downstage center (-PI/2) moving counterclockwise
    const angle = -Math.PI * 0.5 + (idx / count) * Math.PI * 2;
    const raw: Vec2Meters = {
      x: Math.cos(angle) * rx,
      y: centerY + Math.sin(angle) * ry,
    };
    const clamped = clampToStage(raw, stage, p.radiusMeters);
    // Face toward center of circle using stage facingDeg convention:
    // 0° = Downstage (-y), 90° = Stage Left (+x), 180° = Upstage (+y), 270° = Stage Right (-x)
    const dx = -clamped.x;
    const dy = centerY - clamped.y;
    const facingRad = Math.atan2(dx, -dy);
    const facingDeg = ((facingRad * 180) / Math.PI + 360) % 360;
    poses[p.id] = { x: clamped.x, y: clamped.y, facingDeg: round2(facingDeg) };
  });

  return poses;
}
