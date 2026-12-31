import { useEffect, useRef, useState } from 'react';
import {
  Eye,
  Layers,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { evaluateVfxFrameState } from '../../engine/vfxBreakdownEngine.ts';
import { renderVfxBreakdownFrame } from '../../canvas/renderVfxBreakdownFrame.ts';
import type {
  BeatMapContract,
  RenderProfile,
  VfxOrchestratorInputs,
  VfxPreviewLayer,
} from '../../types/vfxBreakdown.ts';

interface VfxBreakdownPreviewPanelProps {
  beatMap: BeatMapContract;
  inputs: VfxOrchestratorInputs;
  currentTimeSec: number;
  onChangeTimeSec: (sec: number) => void;
  previewProfile: RenderProfile;
  onChangePreviewProfile: (profile: RenderProfile) => void;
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

export function VfxBreakdownPreviewPanel({
  beatMap,
  inputs,
  currentTimeSec,
  onChangeTimeSec,
  previewProfile,
  onChangePreviewProfile,
  hitl2Approved,
}: VfxBreakdownPreviewPanelProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [previewLayer, setPreviewLayer] = useState<VfxPreviewLayer>('COMPOSITE');
  const [showHud, setShowHud] = useState(true);
  const [showSocialSafeZone, setShowSocialSafeZone] = useState(false);

  const frameState = evaluateVfxFrameState(beatMap, currentTimeSec);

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
    });
  }, [beatMap, inputs, currentTimeSec, previewLayer, showHud, showSocialSafeZone, previewProfile]);

  const stepFrame = (delta: number) => {
    setIsPlaying(false);
    const frameDur = 1 / beatMap.fps;
    const next = Math.max(0, Math.min(beatMap.duration_sec, currentTimeSec + delta * frameDur));
    onChangeTimeSec(Number(next.toFixed(4)));
  };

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
      <div className="flex flex-wrap items-center gap-2 border-b border-[#243042] bg-[#0E131D] px-3 py-2">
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
          Safe-Zone
        </button>
      </div>

      {/* Centered 9:16 Stage Canvas */}
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3">
        <div className="relative flex h-full max-h-[540px] aspect-[9/16] items-center justify-center overflow-hidden rounded-xl border border-[#334155] bg-[#05070B] shadow-2xl">
          <canvas
            ref={canvasRef}
            className="h-full w-full object-contain"
            aria-label={`Previsualización 9:16 fase ${frameState.activePhase.phase_id}`}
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

      {/* Scrubber & Deterministic Transport */}
      <div className="border-t border-[#243042] bg-[#11161F] px-3 py-2.5">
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
              {frameState.activePhase.phase_id} · Orbit {frameState.cameraOrbitDeg.toFixed(1)}° · Dolly{' '}
              {frameState.cameraDollyMeters.toFixed(2)}m
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
