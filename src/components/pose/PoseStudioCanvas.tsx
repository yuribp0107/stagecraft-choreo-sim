import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Eye, Layers, RotateCcw, UserRound, Users } from 'lucide-react';
import {
  applyJointDragToBodyPose,
  evaluatePerformerBodyPoseAtTime,
  getAdjacentPoseOnionTimes,
  snapTimeToBeatDivision,
  solveSkeletonJoints,
} from '../../engine/index.ts';
import {
  CAMERA_PRESETS,
  computePoseViewport,
  hitTestGroupPerformer,
  hitTestPoseJoint,
  projectDancerSkeleton,
  screenToDancerLocalOnDepth,
  type DancerPlacement,
} from '../../canvas/poseViewport.ts';
import {
  buildProjectedPerformers,
  renderPoseStage,
} from '../../canvas/renderPoseStage.ts';
import { useChoreoStore } from '../../store/useChoreoStore.ts';
import type {
  BodyPose,
  DraggableJointId,
  FrameSnapshot,
  PoseStudioCameraPreset,
} from '../../types/choreography.ts';

interface PoseStudioCanvasProps {
  snapshot: FrameSnapshot;
  effectiveEditTimeSec: number;
}

type CanvasDragState =
  | {
      kind: 'joint';
      pointerId: number;
      performerId: string;
      jointId: DraggableJointId;
      depth: number;
      placement: DancerPlacement;
      editTimeSec: number;
      startClientX: number;
      startClientY: number;
      batchStarted: boolean;
      currentPose: BodyPose;
    }
  | {
      kind: 'orbit';
      pointerId: number;
      startClientX: number;
      startYawDeg: number;
    };

const CAMERA_BUTTONS: ReadonlyArray<{
  preset: PoseStudioCameraPreset;
  label: string;
  yaw: number;
}> = [
  { preset: 'front', label: 'Frontal', yaw: CAMERA_PRESETS.front },
  { preset: 'three-quarter', label: '3/4', yaw: CAMERA_PRESETS['three-quarter'] },
  { preset: 'side', label: 'Lateral', yaw: CAMERA_PRESETS.side },
  { preset: 'back', label: 'Espalda', yaw: CAMERA_PRESETS.back },
];

export function PoseStudioCanvas({
  snapshot,
  effectiveEditTimeSec,
}: PoseStudioCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<CanvasDragState | null>(null);

  const project = useChoreoStore((s) => s.project);
  const currentTimeSec = useChoreoStore((s) => s.currentTimeSec);
  const selectedPerformerId = useChoreoStore((s) => s.selectedPerformerId);
  const scope = useChoreoStore((s) => s.poseStudioScope);
  const cameraYawDeg = useChoreoStore((s) => s.poseStudioCameraYawDeg);
  const showJoints = useChoreoStore((s) => s.poseStudioShowJoints);
  const showOnionSkin = useChoreoStore((s) => s.poseStudioShowOnionSkin);
  const poseSnapToHalfBeat = useChoreoStore((s) => s.poseSnapToHalfBeat);

  const setScope = useChoreoStore((s) => s.setPoseStudioScope);
  const setCameraYawDeg = useChoreoStore((s) => s.setPoseStudioCameraYawDeg);
  const toggleShowJoints = useChoreoStore((s) => s.togglePoseStudioJoints);
  const toggleShowOnionSkin = useChoreoStore((s) => s.togglePoseStudioOnionSkin);
  const selectPerformer = useChoreoStore((s) => s.selectPerformer);
  const setCurrentTimeSec = useChoreoStore((s) => s.setCurrentTimeSec);
  const setIsPlaying = useChoreoStore((s) => s.setIsPlaying);
  const beginHistoryBatch = useChoreoStore((s) => s.beginHistoryBatch);
  const endHistoryBatch = useChoreoStore((s) => s.endHistoryBatch);
  const upsertBodyPoseAtTime = useChoreoStore((s) => s.upsertBodyPoseAtTime);

  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 720,
    height: 480,
  });
  const [hoveredJointId, setHoveredJointId] = useState<DraggableJointId | null>(null);
  const [activeJointId, setActiveJointId] = useState<DraggableJointId | null>(null);
  const [hoveredPerformerId, setHoveredPerformerId] = useState<string | null>(null);

  const activePerformerId = selectedPerformerId ?? project.performers[0]?.id ?? null;

  // Dynamic container measurement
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

  // Ensure any active drag closes its Undo batch on unmount
  useEffect(() => {
    return () => {
      if (dragRef.current?.kind === 'joint' && dragRef.current.batchStarted) {
        endHistoryBatch();
      }
      dragRef.current = null;
    };
  }, [endHistoryBatch]);

  // Evaluate Onion-Skin previous & next poses purely from engine
  const onionPoses = useMemo(() => {
    if (!showOnionSkin || !activePerformerId) {
      return { prev: null, next: null };
    }
    const { prevTimeSec, nextTimeSec } = getAdjacentPoseOnionTimes(
      project,
      activePerformerId,
      currentTimeSec,
    );
    return {
      prev:
        prevTimeSec !== null
          ? evaluatePerformerBodyPoseAtTime(project, activePerformerId, prevTimeSec).bodyPose
          : null,
      next:
        nextTimeSec !== null
          ? evaluatePerformerBodyPoseAtTime(project, activePerformerId, nextTimeSec).bodyPose
          : null,
    };
  }, [showOnionSkin, activePerformerId, project, currentTimeSec]);

  // Render canvas deterministically on state changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const backingW = Math.max(1, Math.round(canvasSize.width * dpr));
    const backingH = Math.max(1, Math.round(canvasSize.height * dpr));
    if (canvas.width !== backingW) canvas.width = backingW;
    if (canvas.height !== backingH) canvas.height = backingH;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderPoseStage(ctx, canvasSize.width, canvasSize.height, {
      project,
      snapshot,
      scope,
      cameraYawDeg,
      selectedPerformerId: activePerformerId,
      hoveredJointId,
      activeJointId,
      hoveredPerformerId,
      showJoints,
      showOnionSkin,
      showFloorGrid: true,
      onionPrevPose: onionPoses.prev,
      onionNextPose: onionPoses.next,
    });
  }, [
    canvasSize,
    project,
    snapshot,
    scope,
    cameraYawDeg,
    activePerformerId,
    hoveredJointId,
    activeJointId,
    hoveredPerformerId,
    showJoints,
    showOnionSkin,
    onionPoses,
  ]);

  const getLocalPointer = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const resolveEditTime = (): number => {
    const nearStageKf = project.keyframes.some(
      (kf) => Math.abs(kf.timeSec - currentTimeSec) <= 0.08,
    );
    if (nearStageKf || !poseSnapToHalfBeat) return effectiveEditTimeSec;
    return snapTimeToBeatDivision(
      currentTimeSec,
      project.audio.bpm,
      project.audio.offsetSec,
      2,
    );
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const pt = getLocalPointer(e);
    if (!pt) return;

    const vp = computePoseViewport(
      canvasSize.width,
      canvasSize.height,
      project.stage,
      scope,
      cameraYawDeg,
    );

    // Right-click or Shift+drag always orbits camera
    if (e.button === 2 || e.shiftKey) {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        kind: 'orbit',
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startYawDeg: cameraYawDeg,
      };
      return;
    }

    if (showJoints && activePerformerId) {
      const state = snapshot.performers[activePerformerId];
      if (state) {
        const placement: DancerPlacement = {
          stageX: scope === 'solo' ? 0 : state.x,
          stageY: scope === 'solo' ? 0 : state.y,
          totalYawDeg:
            scope === 'solo'
              ? state.bodyPose.rootYawDeg
              : state.facingDeg + state.bodyPose.rootYawDeg,
        };
        const projected = projectDancerSkeleton(vp, solveSkeletonJoints(state.bodyPose), placement);
        const hitJoint = hitTestPoseJoint(projected, pt.x, pt.y, scope === 'solo' ? 18 : 13);
        if (hitJoint) {
          e.currentTarget.setPointerCapture(e.pointerId);
          setIsPlaying(false);
          const editTimeSec = resolveEditTime();
          if (Math.abs(editTimeSec - currentTimeSec) > 0.005) {
            setCurrentTimeSec(editTimeSec);
          }
          const initialDragPose = evaluatePerformerBodyPoseAtTime(
            project,
            activePerformerId,
            editTimeSec,
          ).bodyPose;
          setActiveJointId(hitJoint);
          dragRef.current = {
            kind: 'joint',
            pointerId: e.pointerId,
            performerId: activePerformerId,
            jointId: hitJoint,
            depth: projected[hitJoint].depth,
            placement,
            editTimeSec,
            startClientX: e.clientX,
            startClientY: e.clientY,
            batchStarted: false,
            currentPose: initialDragPose,
          };
          return;
        }
      }
    }

    if (scope === 'group') {
      const bundles = buildProjectedPerformers(vp, project, snapshot, activePerformerId);
      const hitPid = hitTestGroupPerformer(
        bundles.map((b) => ({ performerId: b.performer.id, projected: b.projected })),
        pt.x,
        pt.y,
      );
      if (hitPid) {
        selectPerformer(hitPid);
        return;
      }
    }

    // Drag empty canvas background to rotate camera smoothly
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: 'orbit',
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startYawDeg: cameraYawDeg,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const pt = getLocalPointer(e);
    if (!pt) return;

    const drag = dragRef.current;
    if (drag) {
      if (drag.pointerId !== e.pointerId) return;

      if (drag.kind === 'orbit') {
        const dx = e.clientX - drag.startClientX;
        setCameraYawDeg(drag.startYawDeg + dx * 0.45);
        return;
      }

      if (!drag.batchStarted) {
        if (
          Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) < 2
        ) {
          return;
        }
        beginHistoryBatch();
        drag.batchStarted = true;
      }

      const vp = computePoseViewport(
        canvasSize.width,
        canvasSize.height,
        project.stage,
        scope,
        cameraYawDeg,
      );
      const targetLocal = screenToDancerLocalOnDepth(
        vp,
        pt.x,
        pt.y,
        drag.depth,
        drag.placement,
      );
      const nextPose = applyJointDragToBodyPose(drag.currentPose, drag.jointId, targetLocal);
      drag.currentPose = nextPose;
      upsertBodyPoseAtTime(drag.performerId, drag.editTimeSec, nextPose, false);
      return;
    }

    // Hover feedback
    const vp = computePoseViewport(
      canvasSize.width,
      canvasSize.height,
      project.stage,
      scope,
      cameraYawDeg,
    );

    if (showJoints && activePerformerId) {
      const state = snapshot.performers[activePerformerId];
      if (state) {
        const placement: DancerPlacement = {
          stageX: scope === 'solo' ? 0 : state.x,
          stageY: scope === 'solo' ? 0 : state.y,
          totalYawDeg:
            scope === 'solo'
              ? state.bodyPose.rootYawDeg
              : state.facingDeg + state.bodyPose.rootYawDeg,
        };
        const projected = projectDancerSkeleton(vp, solveSkeletonJoints(state.bodyPose), placement);
        const hitJoint = hitTestPoseJoint(projected, pt.x, pt.y, scope === 'solo' ? 18 : 13);
        setHoveredJointId(hitJoint);
        if (hitJoint) {
          setHoveredPerformerId(null);
          return;
        }
      }
    } else {
      setHoveredJointId(null);
    }

    if (scope === 'group') {
      const bundles = buildProjectedPerformers(vp, project, snapshot, activePerformerId);
      setHoveredPerformerId(
        hitTestGroupPerformer(
          bundles.map((b) => ({ performerId: b.performer.id, projected: b.projected })),
          pt.x,
          pt.y,
        ),
      );
    } else {
      setHoveredPerformerId(null);
    }
  };

  const finishDrag = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (drag.kind === 'joint' && drag.batchStarted) {
      endHistoryBatch();
    }
    dragRef.current = null;
    setActiveJointId(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const cursorClass = activeJointId
    ? 'cursor-grabbing'
    : hoveredJointId
      ? 'cursor-grab'
      : hoveredPerformerId
        ? 'cursor-pointer'
        : 'cursor-move';

  return (
    <div
      ref={containerRef}
      className="relative flex min-h-0 flex-1 overflow-hidden bg-[#0A0D12]"
    >
      <canvas
        ref={canvasRef}
        data-testid="pose-studio-canvas"
        aria-label="Lienzo interactivo de poses y articulaciones"
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onPointerLeave={() => {
          if (!dragRef.current) {
            setHoveredJointId(null);
            setHoveredPerformerId(null);
          }
        }}
        className={`block h-full w-full touch-none select-none ${cursorClass}`}
      />

      {/* Top camera & view overlay */}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Alcance de vista"
          className="pointer-events-auto flex items-center rounded-md border border-[#243042] bg-[#11161F]/92 p-0.5 backdrop-blur-sm"
        >
          <button
            type="button"
            data-testid="pose-scope-solo"
            aria-pressed={scope === 'solo'}
            onClick={() => setScope('solo')}
            className={`flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
              scope === 'solo'
                ? 'bg-[#22D3EE]/20 text-[#67E8F9]'
                : 'text-[#94A3B8] hover:text-[#CBD5E1]'
            }`}
          >
            <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Individual</span>
          </button>
          <button
            type="button"
            data-testid="pose-scope-group"
            aria-pressed={scope === 'group'}
            onClick={() => setScope('group')}
            className={`flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
              scope === 'group'
                ? 'bg-[#22D3EE]/20 text-[#67E8F9]'
                : 'text-[#94A3B8] hover:text-[#CBD5E1]'
            }`}
          >
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Grupo (Escena)</span>
          </button>
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-md border border-[#243042] bg-[#11161F]/92 px-2 py-1 backdrop-blur-sm">
          <div role="group" aria-label="Ángulo de cámara" className="flex items-center gap-0.5">
            {CAMERA_BUTTONS.map((btn) => {
              const active = Math.abs(cameraYawDeg - btn.yaw) < 2;
              return (
                <button
                  key={btn.preset}
                  type="button"
                  data-testid={`camera-preset-${btn.preset}`}
                  aria-pressed={active}
                  onClick={() => setCameraYawDeg(btn.yaw)}
                  className={`cursor-pointer rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[#22D3EE]/20 text-[#67E8F9]'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>

          <span aria-hidden="true" className="h-3.5 w-px bg-[#243042]" />

          <div className="flex items-center gap-1.5">
            <input
              type="range"
              aria-label="Rotación libre de cámara"
              min={-180}
              max={180}
              step={1}
              value={cameraYawDeg}
              onChange={(e) => setCameraYawDeg(Number(e.target.value))}
              className="studio-slider !h-4 !w-20"
            />
            <span className="font-mono-tabular w-9 text-right text-[10px] text-[#CBD5E1]">
              {Math.round(cameraYawDeg)}°
            </span>
            <button
              type="button"
              title="Restablecer cámara frontal"
              aria-label="Restablecer cámara frontal"
              onClick={() => setCameraYawDeg(0)}
              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[#94A3B8] hover:bg-[#18202C] hover:text-[#F1F5F9]"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-1">
          <button
            type="button"
            data-testid="pose-toggle-joints"
            aria-pressed={showJoints}
            onClick={toggleShowJoints}
            className={`flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors backdrop-blur-sm ${
              showJoints
                ? 'border-[#22D3EE]/50 bg-[#11161F]/92 text-[#67E8F9]'
                : 'border-[#243042] bg-[#11161F]/80 text-[#94A3B8] hover:text-[#CBD5E1]'
            }`}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Articulaciones</span>
          </button>
          <button
            type="button"
            data-testid="pose-toggle-onion"
            aria-pressed={showOnionSkin}
            onClick={toggleShowOnionSkin}
            className={`flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors backdrop-blur-sm ${
              showOnionSkin
                ? 'border-[#F59E0B]/50 bg-[#11161F]/92 text-[#FDE68A]'
                : 'border-[#243042] bg-[#11161F]/80 text-[#94A3B8] hover:text-[#CBD5E1]'
            }`}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Onion-Skin</span>
          </button>
        </div>
      </div>

      {/* Bottom interaction hint */}
      <div className="pointer-events-none absolute inset-x-3 bottom-2.5 flex items-center justify-between gap-2 text-[10px] text-[#94A3B8]">
        <span className="rounded border border-[#243042]/80 bg-[#0A0D12]/80 px-2 py-0.5 backdrop-blur-sm">
          Arrastra manos, pies, codos, rodillas o torso · Arrastra el fondo para rotar cámara
        </span>
        {showOnionSkin && (
          <span className="hidden items-center gap-2 rounded border border-[#243042]/80 bg-[#0A0D12]/80 px-2 py-0.5 backdrop-blur-sm sm:inline-flex">
            <span className="inline-flex items-center gap-1 text-[#67E8F9]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#22D3EE]" />
              Anterior
            </span>
            <span className="inline-flex items-center gap-1 text-[#FDE68A]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" />
              Siguiente
            </span>
          </span>
        )}
      </div>
    </div>
  );
}
