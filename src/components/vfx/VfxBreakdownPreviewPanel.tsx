import { useEffect, useRef, useState } from 'react';
import {
  Eye,
  Layers,
  Move,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import {
  clampMotionPointNorm,
  evaluateVfxFrameState,
  isPointInsideFramingWindow,
} from '../../engine/vfxBreakdownEngine.ts';
import {
  renderVfxBreakdownFrame,
  type MotionHandleId,
} from '../../canvas/renderVfxBreakdownFrame.ts';
import type {
  BeatMapContract,
  RenderProfile,
  VfxMotionPath,
  VfxOrchestratorInputs,
  VfxPointNorm,
  VfxPreviewLayer,
} from '../../types/vfxBreakdown.ts';

interface VfxBreakdownPreviewPanelProps {
  beatMap: BeatMapContract;
  inputs: VfxOrchestratorInputs;
  currentTimeSec: number;
  onChangeTimeSec: (sec: number) => void;
  previewProfile: RenderProfile;
  onChangePreviewProfile: (profile: RenderProfile) => void;
  onChangeMotionPath: (next: VfxMotionPath) => void;
  onResetMotionPath: () => void;
  hitl2Approved: boolean;
}

const LAYER_OPTIONS: ReadonlyArray<{ id: VfxPreviewLayer; label: string }> = [
  { id: 'COMPOSITE', label: 'COMPOSITE (Full Breakdown)' },
  { id: '01_RIG', label: '01_RIG — Octahedral Armature' },
  { id: '02_ANIMATION', label: '02_ANIMATION — Onion-Skin (3f)' },
  { id: '03_WIREFRAME', label: '03_WIREFRAME — Copper Cloth' },
  { id: '04_ENVIRONMENT', label: '04_ENVIRONMENT — Cyan World' },
  { id: '05_CLAY', label: '05_CLAY — Matte Gray + AO' },
  { id: '06_NORMALS', label: '06_NORMALS — World RGB' },
  { id: '07_DEPTH', label: '07_DEPTH — Inverted Z-Depth' },
  { id: '08_DIFFUSE', label: '08_DIFFUSE — Unlit + Floor Mask' },
  { id: '09_TEXTURES', label: '09_TEXTURES — Full PBR' },
  { id: '10_FINAL', label: '10_FINAL — Volumetrics & Grade' },
  { id: 'AUX_POSITION_EXR', label: 'AUX_POSITION_EXR (32-bit XYZ)' },
  { id: 'AUX_SUBJECT_ALPHA', label: 'AUX_SUBJECT_ALPHA (Cryptomatte)' },
];

type DragMode =
  | { kind: 'handle'; handle: MotionHandleId }
  | { kind: 'sketch'; origin: VfxPointNorm };

export function VfxBreakdownPreviewPanel({
  beatMap,
  inputs,
  currentTimeSec,
  onChangeTimeSec,
  previewProfile,
  onChangePreviewProfile,
  onChangeMotionPath,
  onResetMotionPath,
  hitl2Approved,
}: VfxBreakdownPreviewPanelProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [previewLayer, setPreviewLayer] = useState<VfxPreviewLayer>('COMPOSITE');
  const [showHud, setShowHud] = useState(true);
  const [showSocialSafeZone, setShowSocialSafeZone] = useState(false);
  const [showMotionGizmo, setShowMotionGizmo] = useState(true);

  const [dragMode, setDragMode] = useState<DragMode | null>(null);
  const [hoveredHandle, setHoveredHandle] = useState<MotionHandleId | null>(null);

  const frameState = evaluateVfxFrameState(beatMap, currentTimeSec);
  const activeHandle: MotionHandleId | null =
    dragMode?.kind === 'handle'
      ? dragMode.handle
      : dragMode?.kind === 'sketch'
        ? 'end'
        : null;

  const framingInside =
    isPointInsideFramingWindow(inputs.motionPath.startNorm) &&
    isPointInsideFramingWindow(inputs.motionPath.endNorm);

  // Playback loop synced to preview profile FPS
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      const next = currentTimeSec + dt;
      if (next >= beatMap.duration_sec) {
        onChangeTimeSec(0);
      } else {
        onChangeTimeSec(Number(next.toFixed(4)));
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, currentTimeSec, beatMap.duration_sec, onChangeTimeSec]);

  // Deterministic canvas frame draw
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const width = previewProfile === 'draft_proxy' ? 270 : 360;
    const height = previewProfile === 'draft_proxy' ? 480 : 640;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    renderVfxBreakdownFrame(ctx, width, height, {
      beatMap,
      inputs,
      timeSec: currentTimeSec,
      previewLayer,
      showHud,
      showSocialSafeZone,
      showMotionGizmo,
      activeHandle,
      hoveredHandle,
    });
  }, [
    beatMap,
    inputs,
    currentTimeSec,
    previewLayer,
    showHud,
    showSocialSafeZone,
    showMotionGizmo,
    activeHandle,
    hoveredHandle,
    previewProfile,
  ]);

  const pointerToNorm = (e: React.PointerEvent<HTMLCanvasElement>): VfxPointNorm | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return clampMotionPointNorm({
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
    });
  };

  const hitTestHandle = (
    e: React.PointerEvent<HTMLCanvasElement>,
  ): MotionHandleId | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const hitRadiusPx = 20;

    const candidates: Array<{ id: MotionHandleId; pt: VfxPointNorm }> = [
      { id: 'start', pt: inputs.motionPath.startNorm },
      { id: 'end', pt: inputs.motionPath.endNorm },
      { id: 'control', pt: inputs.motionPath.controlNorm },
    ];

    let best: { id: MotionHandleId; dist: number } | null = null;
    for (const c of candidates) {
      const cx = c.pt.x * rect.width;
      const cy = c.pt.y * rect.height;
      const d = Math.hypot(px - cx, py - cy);
      if (d <= hitRadiusPx && (!best || d < best.dist)) {
        best = { id: c.id, dist: d };
      }
    }
    return best ? best.id : null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!showMotionGizmo) return;
    const norm = pointerToNorm(e);
    if (!norm) return;
    setIsPlaying(false);
    e.currentTarget.setPointerCapture(e.pointerId);

    const hit = hitTestHandle(e);
    if (hit) {
      setDragMode({ kind: 'handle', handle: hit });
      if (hit === 'start') {
        onChangeTimeSec(0);
      } else if (hit === 'end') {
        onChangeTimeSec(beatMap.duration_sec);
      } else {
        const midSec =
          beatMap.intro_neutral_sec + (beatMap.duration_sec - beatMap.intro_neutral_sec) * 0.5;
        onChangeTimeSec(Number(midSec.toFixed(3)));
      }
      return;
    }

    // Direct mouse sketch: press sets A (Desde), drag sets B (Hasta)
    setDragMode({ kind: 'sketch', origin: norm });
    onChangeMotionPath({
      ...inputs.motionPath,
      startNorm: norm,
      endNorm: norm,
      controlNorm: norm,
    });
    onChangeTimeSec(0);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!showMotionGizmo) return;
    if (!dragMode) {
      setHoveredHandle(hitTestHandle(e));
      return;
    }

    const norm = pointerToNorm(e);
    if (!norm) return;

    if (dragMode.kind === 'handle') {
      const prev = inputs.motionPath;
      if (dragMode.handle === 'start') {
        // Keep control point subtly centered relative to A -> B displacement
        const dx = norm.x - prev.startNorm.x;
        const dy = norm.y - prev.startNorm.y;
        onChangeMotionPath({
          ...prev,
          startNorm: norm,
          controlNorm: clampMotionPointNorm({
            x: prev.controlNorm.x + dx * 0.5,
            y: prev.controlNorm.y + dy * 0.5,
          }),
        });
      } else if (dragMode.handle === 'end') {
        const dx = norm.x - prev.endNorm.x;
        const dy = norm.y - prev.endNorm.y;
        onChangeMotionPath({
          ...prev,
          endNorm: norm,
          controlNorm: clampMotionPointNorm({
            x: prev.controlNorm.x + dx * 0.5,
            y: prev.controlNorm.y + dy * 0.5,
          }),
        });
      } else {
        onChangeMotionPath({
          ...prev,
          controlNorm: norm,
        });
      }
    } else {
      // Sketch mode: A is drag origin, B follows cursor, C sits at midpoint
      const origin = dragMode.origin;
      onChangeMotionPath({
        ...inputs.motionPath,
        startNorm: origin,
        endNorm: norm,
        controlNorm: clampMotionPointNorm({
          x: (origin.x + norm.x) / 2,
          y: (origin.y + norm.y) / 2,
        }),
      });
      onChangeTimeSec(beatMap.duration_sec);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragMode) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragMode(null);
  };

  const handleDoubleClick = () => {
    if (!showMotionGizmo) return;
    const { startNorm, endNorm } = inputs.motionPath;
    onChangeMotionPath({
      ...inputs.motionPath,
      controlNorm: clampMotionPointNorm({
        x: (startNorm.x + endNorm.x) / 2,
        y: (startNorm.y + endNorm.y) / 2,
      }),
    });
  };

  const stepFrame = (delta: number) => {
    setIsPlaying(false);
    const frameDur = 1 / beatMap.fps;
    const next = Math.max(0, Math.min(beatMap.duration_sec, currentTimeSec + delta * frameDur));
    onChangeTimeSec(Number(next.toFixed(4)));
  };

  const canvasCursorClass = !showMotionGizmo
    ? 'cursor-default'
    : dragMode
      ? 'cursor-grabbing'
      : hoveredHandle
        ? 'cursor-grab'
        : 'cursor-crosshair';

  return (
    <aside
      aria-label="9:16 VFX Breakdown Live Preview"
      className="flex h-full w-full flex-col border-l border-[#243042] bg-[#0B0F17] lg:w-[440px] xl:w-[480px] shrink-0"
    >
      {/* Preview top controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#243042] bg-[#11161F] px-3 py-2">
        <div className="flex items-center gap-1.5">
          <Layers className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
          <span className="text-xs font-semibold text-[#F1F5F9]">Preview 9:16 Oner</span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onChangePreviewProfile('draft_proxy')}
            className={`cursor-pointer rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
              previewProfile === 'draft_proxy'
                ? 'border-[#F59E0B]/60 bg-[#F59E0B]/15 text-[#FDE68A]'
                : 'border-[#243042] bg-[#0D131C] text-[#94A3B8] hover:text-[#CBD5E1]'
            }`}
          >
            Proxy 540×960
          </button>
          <button
            type="button"
            disabled={!hitl2Approved}
            title={hitl2Approved ? 'Preview Master 1080×1920' : 'Requiere aprobación en Compuerta HITL 2'}
            onClick={() => onChangePreviewProfile('master')}
            className={`cursor-pointer rounded border px-2 py-0.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              previewProfile === 'master'
                ? 'border-[#10B981]/60 bg-[#10B981]/15 text-[#6EE7B7]'
                : 'border-[#243042] bg-[#0D131C] text-[#94A3B8] hover:text-[#CBD5E1]'
            }`}
          >
            Master 1080×1920
          </button>
        </div>
      </div>

      {/* Pass & Overlay Toggles */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#243042] bg-[#0E131D] px-3 py-2">
        <label className="sr-only" htmlFor="vfx-layer-select">
          Capa de previsualización
        </label>
        <select
          id="vfx-layer-select"
          value={previewLayer}
          onChange={(e) => setPreviewLayer(e.target.value as VfxPreviewLayer)}
          className="min-w-0 flex-1 rounded-md border border-[#243042] bg-[#18202C] px-2 py-1 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
        >
          {LAYER_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          data-testid="toggle-motion-gizmo-btn"
          aria-pressed={showMotionGizmo}
          onClick={() => setShowMotionGizmo((v) => !v)}
          title="Arrastrar con mouse Desde (A) -> Hasta (B) y Curva (C)"
          className={`flex cursor-pointer items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${
            showMotionGizmo
              ? 'border-[#22D3EE]/60 bg-[#22D3EE]/15 text-[#67E8F9]'
              : 'border-[#243042] bg-[#18202C] text-[#94A3B8]'
          }`}
        >
          <Move className="h-3 w-3" aria-hidden="true" />
          A→B
        </button>

        <button
          type="button"
          aria-pressed={showHud}
          onClick={() => setShowHud((v) => !v)}
          className={`flex cursor-pointer items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${
            showHud
              ? 'border-[#22D3EE]/50 bg-[#22D3EE]/12 text-[#67E8F9]'
              : 'border-[#243042] bg-[#18202C] text-[#94A3B8]'
          }`}
        >
          <Eye className="h-3 w-3" aria-hidden="true" />
          HUD
        </button>

        <button
          type="button"
          aria-pressed={showSocialSafeZone}
          onClick={() => setShowSocialSafeZone((v) => !v)}
          title="Superponer Zona Segura de Reels / TikTok / Shorts"
          className={`flex cursor-pointer items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${
            showSocialSafeZone
              ? 'border-[#10B981]/60 bg-[#10B981]/15 text-[#6EE7B7]'
              : 'border-[#243042] bg-[#18202C] text-[#94A3B8]'
          }`}
        >
          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
          Safe
        </button>
      </div>

      {/* Centered 9:16 Interactive Canvas */}
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-2.5">
        <div className="relative flex h-full max-h-[500px] aspect-[9/16] items-center justify-center overflow-hidden rounded-xl border border-[#334155] bg-[#05070B] shadow-2xl">
          <canvas
            ref={canvasRef}
            data-testid="vfx-preview-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={() => {
              if (!dragMode) setHoveredHandle(null);
            }}
            onDoubleClick={handleDoubleClick}
            className={`h-full w-full touch-none select-none object-contain ${canvasCursorClass}`}
            aria-label={`Previsualización interactiva 9:16 fase ${frameState.activePhase.phase_id}. Arrastra los puntos A (Desde) y B (Hasta) para definir la posición técnica del movimiento.`}
          />
          <div className="pointer-events-none absolute left-2 top-2 flex flex-col items-start gap-1">
            <div className="rounded bg-[#0A0D12]/80 px-2 py-0.5 font-mono-tabular text-[10px] text-[#CBD5E1] backdrop-blur-xs">
              {previewProfile === 'draft_proxy' ? 'PROXY 540×960 · 15fps' : `MASTER 1080×1920 · ${beatMap.fps}fps`}
            </div>
            {frameState.inTransition && (
              <div className="rounded border border-[#FF8C24]/60 bg-[#0A0D12]/80 px-2 py-0.5 font-mono-tabular text-[10px] font-semibold text-[#FFF3C4]">
                SDF: {frameState.transitionType}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Interactive Technical Position Readout & Quick Controls */}
      <div className="border-t border-[#243042] bg-[#0E131D] px-3 py-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
          <div className="flex items-center gap-1.5 font-mono-tabular">
            <span className="rounded border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-1.5 py-0.5 text-[#67E8F9]">
              A {Math.round(inputs.motionPath.startNorm.x * 100)}%,{Math.round(inputs.motionPath.startNorm.y * 100)}%
            </span>
            <span className="text-[#94A3B8]">→</span>
            <span className="rounded border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-1.5 py-0.5 text-[#FDE68A]">
              B {Math.round(inputs.motionPath.endNorm.x * 100)}%,{Math.round(inputs.motionPath.endNorm.y * 100)}%
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <span
              className={`rounded px-1.5 py-0.5 font-medium ${
                framingInside
                  ? 'bg-[#10B981]/15 text-[#6EE7B7]'
                  : 'bg-[#F59E0B]/15 text-[#FDE68A]'
              }`}
            >
              {framingInside ? 'Encuadre OK' : 'Fuera 25–75%'}
            </span>
            <select
              aria-label="Curva de aceleración de trayectoria"
              value={inputs.motionPath.easing}
              onChange={(e) =>
                onChangeMotionPath({
                  ...inputs.motionPath,
                  easing: e.target.value as VfxMotionPath['easing'],
                })
              }
              className="rounded border border-[#243042] bg-[#18202C] px-1.5 py-0.5 text-[10px] text-[#CBD5E1] focus:border-[#22D3EE] focus:outline-none"
            >
              <option value="easeInOutCubic">Cubic</option>
              <option value="easeInOutQuad">Quad</option>
              <option value="linear">Linear</option>
            </select>
            <button
              type="button"
              onClick={onResetMotionPath}
              title="Restablecer trayectoria A → B"
              className="cursor-pointer rounded border border-[#243042] bg-[#18202C] px-1.5 py-0.5 text-[10px] text-[#CBD5E1] hover:text-[#F1F5F9]"
            >
              Reset
            </button>
          </div>
        </div>
        {showMotionGizmo && (
          <p className="mt-1 text-[10px] text-[#94A3B8]">
            Arrastra <span className="text-[#67E8F9]">A (Desde)</span>,{' '}
            <span className="text-[#FDE68A]">B (Hasta)</span>,{' '}
            <span className="text-[#6EE7B7]">C (Curva)</span> o traza directo sobre el lienzo.
          </p>
        )}
      </div>

      {/* Scrubber & Deterministic Transport */}
      <div className="border-t border-[#243042] bg-[#11161F] px-3 py-2">
        {/* Phase cut bar */}
        <div className="mb-1.5 flex h-2 w-full overflow-hidden rounded-full bg-[#0A0D12]">
          {beatMap.phases.map((p, idx) => {
            const widthPct = ((p.end_frame - p.start_frame + 1) / beatMap.total_frames) * 100;
            const active = p.phase_id === frameState.activePhase.phase_id;
            return (
              <button
                key={p.phase_id}
                type="button"
                title={`${p.phase_id} (${p.start_frame}–${p.end_frame}) · ${p.transition_type}`}
                onClick={() => {
                  setIsPlaying(false);
                  onChangeTimeSec(Number((p.start_frame / beatMap.fps).toFixed(4)));
                }}
                style={{ width: `${widthPct}%` }}
                className={`h-full cursor-pointer border-r border-[#0A0D12] transition-opacity ${
                  active
                    ? 'bg-[#22D3EE]'
                    : idx % 2 === 0
                      ? 'bg-[#334155] hover:bg-[#475569]'
                      : 'bg-[#1E293B] hover:bg-[#475569]'
                }`}
              />
            );
          })}
        </div>

        <input
          type="range"
          aria-label="Timeline VFX Breakdown"
          min={0}
          max={beatMap.duration_sec}
          step={1 / beatMap.fps}
          value={currentTimeSec}
          onChange={(e) => {
            setIsPlaying(false);
            onChangeTimeSec(Number(e.target.value));
          }}
          style={
            {
              '--attr-min': 0,
              '--attr-max': beatMap.duration_sec,
              '--control-value': currentTimeSec,
            } as React.CSSProperties
          }
          className="studio-slider"
        />

        <div className="mt-1 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Reiniciar a frame 0"
              onClick={() => {
                setIsPlaying(false);
                onChangeTimeSec(0);
              }}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded border border-[#243042] bg-[#18202C] text-[#CBD5E1] hover:text-[#F1F5F9]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Retroceder 1 frame"
              onClick={() => stepFrame(-1)}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded border border-[#243042] bg-[#18202C] text-[#CBD5E1] hover:text-[#F1F5F9]"
            >
              <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
              onClick={() => setIsPlaying((p) => !p)}
              className="flex h-7 cursor-pointer items-center gap-1 rounded border border-[#22D3EE]/60 bg-[#22D3EE]/15 px-2.5 text-xs font-semibold text-[#67E8F9] hover:bg-[#22D3EE]/25"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Pausar</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Play</span>
                </>
              )}
            </button>
            <button
              type="button"
              aria-label="Avanzar 1 frame"
              onClick={() => stepFrame(1)}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded border border-[#243042] bg-[#18202C] text-[#CBD5E1] hover:text-[#F1F5F9]"
            >
              <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="text-right font-mono-tabular text-[11px] text-[#94A3B8]">
            <div className="text-[#F1F5F9]">
              f{frameState.frameIndex} / {beatMap.total_frames - 1} · {frameState.timeSec.toFixed(2)}s
            </div>
            <div className="text-[10px]">
              {frameState.activePhase.phase_id} · Pos {Math.round(frameState.subjectNorm.x * 100)}%,
              {Math.round(frameState.subjectNorm.y * 100)}%
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
