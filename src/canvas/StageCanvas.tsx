import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { clampToStage } from '../engine/formations.ts';
import { useChoreoStore } from '../store/useChoreoStore.ts';
import type {
  ChoreographyProject,
  FrameSnapshot,
  Performer,
  PerformerSegmentTrajectory,
  SpatialDiagnostics,
  StageViewMode,
  Vec2Meters,
} from '../types/choreography.ts';
import { renderStage } from './renderStage.ts';
import { StageHudOverlay } from './StageHudOverlay.tsx';
import {
  computeStageViewport,
  metersToPixels,
  screenToStage,
  stageToScreen,
} from './viewport.ts';

export interface StageCanvasProps {
  project: ChoreographyProject;
  snapshot: FrameSnapshot;
  trajectories: PerformerSegmentTrajectory[];
  diagnostics: SpatialDiagnostics;
  selectedPerformerId: string | null;
  selectedKeyframeId: string;
  viewMode: StageViewMode;
  showGrid: boolean;
  showOnionSkin: boolean;
  showSafetyRings: boolean;
  showBezierHandles: boolean;
}

type DragState =
  | {
      kind: 'performer';
      pointerId: number;
      keyframeId: string;
      performerId: string;
      marginMeters: number;
      offsetX: number;
      offsetY: number;
      startClientX: number;
      startClientY: number;
      batchStarted: boolean;
    }
  | {
      kind: 'target';
      pointerId: number;
      targetKeyframeId: string;
      performerId: string;
      marginMeters: number;
      offsetX: number;
      offsetY: number;
      startClientX: number;
      startClientY: number;
      batchStarted: boolean;
    }
  | {
      kind: 'bezier';
      pointerId: number;
      keyframeId: string;
      performerId: string;
      marginMeters: number;
      startClientX: number;
      startClientY: number;
      batchStarted: boolean;
    };

const SNAP_STEP_METERS = 0.25;
const DRAG_THRESHOLD_PX = 2;

function snapToQuarterMeter(pos: Vec2Meters): Vec2Meters {
  return {
    x: Math.round(pos.x / SNAP_STEP_METERS) * SNAP_STEP_METERS,
    y: Math.round(pos.y / SNAP_STEP_METERS) * SNAP_STEP_METERS,
  };
}

export function StageCanvas({
  project,
  snapshot,
  trajectories,
  diagnostics,
  selectedPerformerId,
  selectedKeyframeId,
  viewMode,
  showGrid,
  showOnionSkin,
  showSafetyRings,
  showBezierHandles,
}: StageCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragState | null>(null);

  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 800,
    height: 520,
  });
  const [hoveredPerformerId, setHoveredPerformerId] = useState<string | null>(null);
  const [hoveredTargetPerformerId, setHoveredTargetPerformerId] = useState<string | null>(null);
  const [draggingTargetPerformerId, setDraggingTargetPerformerId] = useState<string | null>(null);
  const [cursorMeters, setCursorMeters] = useState<Vec2Meters | null>(null);

  const selectPerformer = useChoreoStore((s) => s.selectPerformer);
  const selectKeyframe = useChoreoStore((s) => s.selectKeyframe);
  const setPerformerPose = useChoreoStore((s) => s.setPerformerPose);
  const setControlPoint = useChoreoStore((s) => s.setControlPoint);
  const beginHistoryBatch = useChoreoStore((s) => s.beginHistoryBatch);
  const endHistoryBatch = useChoreoStore((s) => s.endHistoryBatch);
  const applyAutoResolveCollisions = useChoreoStore((s) => s.applyAutoResolveCollisions);
  const setCurrentTimeSec = useChoreoStore((s) => s.setCurrentTimeSec);

  // Measure container dynamically via ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = (width: number, height: number) => {
      if (width > 0 && height > 0) {
        setCanvasSize((prev) =>
          Math.abs(prev.width - width) < 0.5 && Math.abs(prev.height - height) < 0.5
            ? prev
            : { width, height },
        );
      }
    };

    const rect = el.getBoundingClientRect();
    updateSize(rect.width, rect.height);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      updateSize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(el);

    return () => observer.disconnect();
  }, []);

  // Ensure any interrupted history batch closes cleanly on unmount
  useEffect(() => {
    return () => {
      if (dragRef.current?.batchStarted) {
        endHistoryBatch();
      }
      dragRef.current = null;
    };
  }, [endHistoryBatch]);

  const paddingPx = canvasSize.height < 420 ? 48 : 74;
  const viewport = useMemo(
    () =>
      computeStageViewport(
        canvasSize.width,
        canvasSize.height,
        project.stage,
        viewMode,
        paddingPx,
      ),
    [canvasSize.width, canvasSize.height, project.stage, viewMode, paddingPx],
  );

  // Render HiDPI canvas frame whenever inputs or dimensions change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const bufferW = Math.max(1, Math.round(viewport.canvasWidth * dpr));
    const bufferH = Math.max(1, Math.round(viewport.canvasHeight * dpr));

    if (canvas.width !== bufferW || canvas.height !== bufferH) {
      canvas.width = bufferW;
      canvas.height = bufferH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderStage(ctx, viewport, {
      project,
      snapshot,
      trajectories,
      diagnostics,
      selectedPerformerId,
      selectedKeyframeId,
      hoveredPerformerId,
      hoveredTargetPerformerId,
      draggingTargetPerformerId,
      showGrid,
      showOnionSkin,
      showSafetyRings,
      showBezierHandles,
      cursorMeters,
    });
  }, [
    viewport,
    project,
    snapshot,
    trajectories,
    diagnostics,
    selectedPerformerId,
    selectedKeyframeId,
    hoveredPerformerId,
    hoveredTargetPerformerId,
    draggingTargetPerformerId,
    showGrid,
    showOnionSkin,
    showSafetyRings,
    showBezierHandles,
    cursorMeters,
  ]);

  const clientToStage = useCallback(
    (clientX: number, clientY: number): Vec2Meters | null => {
      const el = containerRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return screenToStage(viewport, clientX - rect.left, clientY - rect.top);
    },
    [viewport],
  );

  const selectedKeyframe = useMemo(
    () =>
      project.keyframes.find((kf) => kf.id === selectedKeyframeId) ?? project.keyframes[0],
    [project.keyframes, selectedKeyframeId],
  );

  const performersById = useMemo(() => {
    const map = new Map<string, Performer>();
    for (const p of project.performers) map.set(p.id, p);
    return map;
  }, [project.performers]);

  // Outgoing trajectories for the active selectedKeyframeId (empty if it's the final keyframe)
  const outgoingBezierHandles = useMemo(() => {
    if (!showBezierHandles) return [];
    return trajectories.filter((t) => t.fromKeyframeId === selectedKeyframeId);
  }, [showBezierHandles, trajectories, selectedKeyframeId]);

  // Keep dragging target handle mounted even if dragged momentarily close to start (< 0.08m)
  const outgoingTargetHandles = useMemo(() => {
    if (!showOnionSkin) return [];
    return trajectories.filter(
      (t) =>
        t.fromKeyframeId === selectedKeyframeId &&
        (t.arcLengthMeters >= 0.08 || t.performerId === draggingTargetPerformerId),
    );
  }, [showOnionSkin, trajectories, selectedKeyframeId, draggingTargetPerformerId]);

  const handleContainerPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const stagePos = clientToStage(e.clientX, e.clientY);
      setCursorMeters(stagePos);
    },
    [clientToStage],
  );

  const handleContainerPointerLeave = useCallback(() => {
    if (!dragRef.current) {
      setCursorMeters(null);
      setHoveredPerformerId(null);
      setHoveredTargetPerformerId(null);
    }
  }, []);

  const handleCanvasPointerDown = useCallback(() => {
    selectPerformer(null);
  }, [selectPerformer]);

  // Performer drag & keyboard handlers
  const handlePerformerPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>, performer: Performer) => {
      e.stopPropagation();
      e.preventDefault();

      const targetKfId = selectedKeyframe?.id ?? selectedKeyframeId;
      selectPerformer(performer.id);
      // Lock playhead to selectedKeyframeId immediately so drag edits the actual keyframe pose
      selectKeyframe(targetKfId, true);

      const cursorStage = clientToStage(e.clientX, e.clientY);
      const kfPose = project.keyframes.find((k) => k.id === targetKfId)?.poses[performer.id];

      let offsetX = 0;
      let offsetY = 0;
      if (cursorStage && kfPose) {
        const distToKfPose = Math.hypot(kfPose.x - cursorStage.x, kfPose.y - cursorStage.y);
        // Preserve grab offset when grabbing inside the keyframe disc; snap directly if pulled from a mid-transition frame
        if (distToKfPose <= Math.max(performer.radiusMeters, 0.55)) {
          offsetX = kfPose.x - cursorStage.x;
          offsetY = kfPose.y - cursorStage.y;
        }
      }

      dragRef.current = {
        kind: 'performer',
        pointerId: e.pointerId,
        keyframeId: targetKfId,
        performerId: performer.id,
        marginMeters: performer.radiusMeters,
        offsetX,
        offsetY,
        startClientX: e.clientX,
        startClientY: e.clientY,
        batchStarted: false,
      };

      e.currentTarget.setPointerCapture(e.pointerId);
    },
    [clientToStage, project.keyframes, selectKeyframe, selectPerformer, selectedKeyframe, selectedKeyframeId],
  );

  const handlePerformerPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.kind !== 'performer' || drag.pointerId !== e.pointerId) return;

      const stagePos = clientToStage(e.clientX, e.clientY);
      if (!stagePos) return;
      setCursorMeters(stagePos);

      if (!drag.batchStarted) {
        if (Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) < DRAG_THRESHOLD_PX) {
          return;
        }
        beginHistoryBatch();
        drag.batchStarted = true;
      }

      const rawPos: Vec2Meters = {
        x: stagePos.x + drag.offsetX,
        y: stagePos.y + drag.offsetY,
      };
      const maybeSnapped = e.shiftKey ? snapToQuarterMeter(rawPos) : rawPos;
      const clamped = clampToStage(maybeSnapped, project.stage, drag.marginMeters);

      setPerformerPose(drag.keyframeId, drag.performerId, clamped, false);
    },
    [beginHistoryBatch, clientToStage, project.stage, setPerformerPose],
  );

  const finishDrag = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;

      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (drag.batchStarted) {
        endHistoryBatch();
      }
      if (drag.kind === 'target') {
        setDraggingTargetPerformerId(null);
      }
      dragRef.current = null;
    },
    [endHistoryBatch],
  );

  // Destination / arrival ghost drag, double-click jump & keyboard nudge handlers
  const handleTargetPointerDown = useCallback(
    (
      e: ReactPointerEvent<HTMLButtonElement>,
      traj: PerformerSegmentTrajectory,
      performer: Performer,
    ) => {
      e.stopPropagation();
      e.preventDefault();

      // Keep performer selected WITHOUT switching selectedKeyframeId or playhead,
      // so the full outgoing path, speed warning, and collision overlays update live.
      selectPerformer(performer.id);

      const cursorStage = clientToStage(e.clientX, e.clientY);
      const offsetX = cursorStage ? traj.end.x - cursorStage.x : 0;
      const offsetY = cursorStage ? traj.end.y - cursorStage.y : 0;

      dragRef.current = {
        kind: 'target',
        pointerId: e.pointerId,
        targetKeyframeId: traj.toKeyframeId,
        performerId: performer.id,
        marginMeters: performer.radiusMeters,
        offsetX,
        offsetY,
        startClientX: e.clientX,
        startClientY: e.clientY,
        batchStarted: false,
      };
      setDraggingTargetPerformerId(performer.id);
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    [clientToStage, selectPerformer],
  );

  const handleTargetPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.kind !== 'target' || drag.pointerId !== e.pointerId) return;

      const stagePos = clientToStage(e.clientX, e.clientY);
      if (!stagePos) return;
      setCursorMeters(stagePos);

      if (!drag.batchStarted) {
        if (Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) < DRAG_THRESHOLD_PX) {
          return;
        }
        beginHistoryBatch();
        drag.batchStarted = true;
      }

      const rawPos: Vec2Meters = {
        x: stagePos.x + drag.offsetX,
        y: stagePos.y + drag.offsetY,
      };
      const maybeSnapped = e.shiftKey ? snapToQuarterMeter(rawPos) : rawPos;
      const clamped = clampToStage(maybeSnapped, project.stage, drag.marginMeters);

      setPerformerPose(drag.targetKeyframeId, drag.performerId, clamped, false);
    },
    [beginHistoryBatch, clientToStage, project.stage, setPerformerPose],
  );

  const handleTargetDoubleClick = useCallback(
    (e: ReactMouseEvent<HTMLButtonElement>, traj: PerformerSegmentTrajectory) => {
      e.stopPropagation();
      selectPerformer(traj.performerId);
      selectKeyframe(traj.toKeyframeId, true);
    },
    [selectKeyframe, selectPerformer],
  );

  const handleTargetKeyDown = useCallback(
    (
      e: ReactKeyboardEvent<HTMLButtonElement>,
      traj: PerformerSegmentTrajectory,
      performer: Performer,
    ) => {
      const step = e.shiftKey ? 0.5 : SNAP_STEP_METERS;
      const dir = viewMode === 'mirror' ? -1 : 1;

      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowRight') dx = step * dir;
      else if (e.key === 'ArrowLeft') dx = -step * dir;
      else if (e.key === 'ArrowUp') dy = step * dir;
      else if (e.key === 'ArrowDown') dy = -step * dir;
      else return;

      e.preventDefault();
      selectPerformer(performer.id);
      const targetPose =
        project.keyframes.find((k) => k.id === traj.toKeyframeId)?.poses[performer.id] ?? traj.end;
      const clamped = clampToStage(
        { x: targetPose.x + dx, y: targetPose.y + dy },
        project.stage,
        performer.radiusMeters,
      );
      setPerformerPose(traj.toKeyframeId, performer.id, clamped, true);
    },
    [project.keyframes, project.stage, selectPerformer, setPerformerPose, viewMode],
  );

  const handlePerformerKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLButtonElement>, performer: Performer) => {
      const step = e.shiftKey ? 0.5 : SNAP_STEP_METERS;
      const dir = viewMode === 'mirror' ? -1 : 1;

      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowRight') dx = step * dir;
      else if (e.key === 'ArrowLeft') dx = -step * dir;
      else if (e.key === 'ArrowUp') dy = step * dir;
      else if (e.key === 'ArrowDown') dy = -step * dir;
      else return;

      e.preventDefault();
      const targetKfId = selectedKeyframe?.id ?? selectedKeyframeId;
      selectPerformer(performer.id);
      selectKeyframe(targetKfId, true);

      const kfPose = project.keyframes.find((k) => k.id === targetKfId)?.poses[performer.id];
      const fallback = snapshot.performers[performer.id];
      const base = kfPose ?? fallback ?? { x: 0, y: project.stage.depthMeters * 0.5 };

      const clamped = clampToStage(
        { x: base.x + dx, y: base.y + dy },
        project.stage,
        performer.radiusMeters,
      );
      setPerformerPose(targetKfId, performer.id, clamped, true);
    },
    [
      project.keyframes,
      project.stage,
      selectKeyframe,
      selectPerformer,
      selectedKeyframe,
      selectedKeyframeId,
      setPerformerPose,
      snapshot.performers,
      viewMode,
    ],
  );

  // Bézier control-point drag & reset handlers
  const handleBezierPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>, traj: PerformerSegmentTrajectory) => {
      e.stopPropagation();
      e.preventDefault();

      selectPerformer(traj.performerId);
      dragRef.current = {
        kind: 'bezier',
        pointerId: e.pointerId,
        keyframeId: selectedKeyframe?.id ?? selectedKeyframeId,
        performerId: traj.performerId,
        marginMeters: 0.15,
        startClientX: e.clientX,
        startClientY: e.clientY,
        batchStarted: false,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    [selectPerformer, selectedKeyframe, selectedKeyframeId],
  );

  const handleBezierPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.kind !== 'bezier' || drag.pointerId !== e.pointerId) return;

      const stagePos = clientToStage(e.clientX, e.clientY);
      if (!stagePos) return;
      setCursorMeters(stagePos);

      if (!drag.batchStarted) {
        if (Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) < DRAG_THRESHOLD_PX) {
          return;
        }
        beginHistoryBatch();
        drag.batchStarted = true;
      }

      const maybeSnapped = e.shiftKey ? snapToQuarterMeter(stagePos) : stagePos;
      const clamped = clampToStage(maybeSnapped, project.stage, drag.marginMeters);
      setControlPoint(drag.keyframeId, drag.performerId, clamped, false);
    },
    [beginHistoryBatch, clientToStage, project.stage, setControlPoint],
  );

  const handleBezierDoubleClick = useCallback(
    (e: ReactMouseEvent<HTMLButtonElement>, performerId: string) => {
      e.stopPropagation();
      const targetKfId = selectedKeyframe?.id ?? selectedKeyframeId;
      setControlPoint(targetKfId, performerId, undefined, true);
    },
    [selectedKeyframe, selectedKeyframeId, setControlPoint],
  );

  const handleAutoResolve = useCallback(() => {
    applyAutoResolveCollisions();
  }, [applyAutoResolveCollisions]);

  const handleJumpToCollision = useCallback(
    (timeSec: number) => {
      setCurrentTimeSec(timeSec);
    },
    [setCurrentTimeSec],
  );

  return (
    <div
      ref={containerRef}
      data-testid="stage-canvas-container"
      data-view-mode={viewMode}
      data-collision-count={diagnostics.collisions.length}
      data-speed-warning-count={diagnostics.speedWarnings.length}
      onPointerMove={handleContainerPointerMove}
      onPointerLeave={handleContainerPointerLeave}
      className="relative h-full w-full min-h-[320px] select-none overflow-hidden bg-[#0A0D12]"
    >
      {/* Crisp HiDPI 2D stage renderer */}
      <canvas
        ref={canvasRef}
        onPointerDown={handleCanvasPointerDown}
        className="block h-full w-full touch-none"
        aria-hidden="true"
      />

      {/* Accessible interactive destination / arrival ghost drag handles */}
      {outgoingTargetHandles.map((traj) => {
        const performer = performersById.get(traj.performerId);
        if (!performer) return null;
        const pt = stageToScreen(viewport, traj.end);
        const nextKfName =
          project.keyframes.find((k) => k.id === traj.toKeyframeId)?.name ?? 'next keyframe';

        return (
          <button
            key={`target-${traj.toKeyframeId}-${traj.performerId}`}
            type="button"
            data-testid={`target-handle-${traj.performerId}`}
            data-target-keyframe-id={traj.toKeyframeId}
            aria-label={`Destination for ${performer.name} in ${nextKfName} at x ${traj.end.x.toFixed(2)}m, y ${traj.end.y.toFixed(2)}m`}
            title={`Drag to move ${performer.name}'s arrival point (${nextKfName}) · Double-click to jump to ${nextKfName}`}
            onPointerDown={(e) => handleTargetPointerDown(e, traj, performer)}
            onPointerMove={handleTargetPointerMove}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            onDoubleClick={(e) => handleTargetDoubleClick(e, traj)}
            onKeyDown={(e) => handleTargetKeyDown(e, traj, performer)}
            onPointerEnter={() => setHoveredTargetPerformerId(traj.performerId)}
            onPointerLeave={() => {
              if (!dragRef.current) setHoveredTargetPerformerId(null);
            }}
            style={{
              left: `${pt.x}px`,
              top: `${pt.y}px`,
              width: '30px',
              height: '30px',
            }}
            className="absolute z-20 -translate-x-1/2 -translate-y-1/2 touch-none cursor-grab rounded-full bg-transparent active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
          />
        );
      })}

      {/* Accessible interactive Bézier control-point handles */}
      {outgoingBezierHandles.map((traj) => {
        const performer = performersById.get(traj.performerId);
        if (!performer) return null;
        const pt = stageToScreen(viewport, traj.controlPoint);

        return (
          <button
            key={`bezier-${traj.performerId}`}
            type="button"
            data-testid={`bezier-handle-${traj.performerId}`}
            aria-label={`Curve handle for ${performer.name}`}
            title={`Drag to curve ${performer.name}'s path · Double-click to reset`}
            onPointerDown={(e) => handleBezierPointerDown(e, traj)}
            onPointerMove={handleBezierPointerMove}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            onDoubleClick={(e) => handleBezierDoubleClick(e, traj.performerId)}
            onPointerEnter={() => setHoveredPerformerId(traj.performerId)}
            onPointerLeave={() => {
              if (!dragRef.current) setHoveredPerformerId(null);
            }}
            style={{
              left: `${pt.x}px`,
              top: `${pt.y}px`,
              width: '22px',
              height: '22px',
            }}
            className="absolute z-20 -translate-x-1/2 -translate-y-1/2 touch-none cursor-move rounded-full bg-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
          />
        );
      })}

      {/* Accessible interactive performer drag/nudge handles */}
      {project.performers.map((performer) => {
        const state = snapshot.performers[performer.id];
        if (!state) return null;
        const pt = stageToScreen(viewport, state);
        const safetyPx = metersToPixels(viewport, performer.radiusMeters);
        const hitSize = Math.max(34, Math.min(44, Math.round(safetyPx * 1.65)));

        return (
          <button
            key={`performer-${performer.id}`}
            type="button"
            data-testid={`performer-handle-${performer.id}`}
            aria-label={`Performer ${performer.name} at x ${state.x.toFixed(2)}m, y ${state.y.toFixed(2)}m`}
            onPointerDown={(e) => handlePerformerPointerDown(e, performer)}
            onPointerMove={handlePerformerPointerMove}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            onKeyDown={(e) => handlePerformerKeyDown(e, performer)}
            onPointerEnter={() => setHoveredPerformerId(performer.id)}
            onPointerLeave={() => {
              if (!dragRef.current) setHoveredPerformerId(null);
            }}
            style={{
              left: `${pt.x}px`,
              top: `${pt.y}px`,
              width: `${hitSize}px`,
              height: `${hitSize}px`,
            }}
            className="absolute z-30 -translate-x-1/2 -translate-y-1/2 touch-none cursor-grab rounded-full bg-transparent active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
          />
        );
      })}

      {/* Floating obsidian HUD overlay */}
      <StageHudOverlay
        project={project}
        snapshot={snapshot}
        diagnostics={diagnostics}
        viewMode={viewMode}
        selectedKeyframeName={selectedKeyframe?.name ?? 'Formation'}
        cursorMeters={cursorMeters}
        onAutoResolve={handleAutoResolve}
        onJumpToCollision={handleJumpToCollision}
      />
    </div>
  );
}

export default StageCanvas;
