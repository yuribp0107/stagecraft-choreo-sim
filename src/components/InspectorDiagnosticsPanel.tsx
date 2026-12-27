import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  Gauge,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { formatSeconds } from '../engine/timing.ts';
import { useChoreoStore } from '../store/useChoreoStore.ts';
import type { FrameSnapshot, SpatialDiagnostics } from '../types/choreography.ts';

interface InspectorDiagnosticsPanelProps {
  snapshot: FrameSnapshot;
  diagnostics: SpatialDiagnostics;
}

interface NumericDraftInputProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  onCommit: (next: number) => void;
}

function NumericDraftInput({
  label,
  value,
  min,
  max,
  step = 0.1,
  decimals = 2,
  onCommit,
}: NumericDraftInputProps) {
  const [draft, setDraft] = useState(value.toFixed(decimals));

  useEffect(() => {
    setDraft(value.toFixed(decimals));
  }, [value, decimals]);

  const clampValue = (num: number) => {
    let next = num;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    return Number(next.toFixed(decimals));
  };

  const handleChange = (raw: string) => {
    setDraft(raw);
    const parsed = Number.parseFloat(raw);
    if (!Number.isFinite(parsed)) return;
    if (min !== undefined && parsed < min) return;
    if (max !== undefined && parsed > max) return;
    onCommit(Number(parsed.toFixed(decimals)));
  };

  const handleBlur = () => {
    const parsed = Number.parseFloat(draft);
    if (!Number.isFinite(parsed)) {
      setDraft(value.toFixed(decimals));
      return;
    }
    const clamped = clampValue(parsed);
    setDraft(clamped.toFixed(decimals));
    if (clamped !== value) {
      onCommit(clamped);
    }
  };

  return (
    <label className="flex flex-col gap-1">
      <span className="text-[10px] font-medium uppercase tracking-wider text-[#94A3B8]">
        {label}
      </span>
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={draft}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={handleBlur}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        className="font-mono-tabular w-full rounded border border-[#243042] bg-[#0D131C] px-2 py-1 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
      />
    </label>
  );
}

export function InspectorDiagnosticsPanel({
  snapshot,
  diagnostics,
}: InspectorDiagnosticsPanelProps) {
  const project = useChoreoStore((s) => s.project);
  const selectedKeyframeId = useChoreoStore((s) => s.selectedKeyframeId);
  const selectedPerformerId = useChoreoStore((s) => s.selectedPerformerId);

  const setCurrentTimeSec = useChoreoStore((s) => s.setCurrentTimeSec);
  const setIsPlaying = useChoreoStore((s) => s.setIsPlaying);
  const setPerformerPose = useChoreoStore((s) => s.setPerformerPose);
  const setControlPoint = useChoreoStore((s) => s.setControlPoint);
  const updateStageConfig = useChoreoStore((s) => s.updateStageConfig);
  const applyAutoResolveCollisions = useChoreoStore((s) => s.applyAutoResolveCollisions);

  const [resolveMessage, setResolveMessage] = useState<string | null>(null);

  useEffect(() => {
    setResolveMessage(null);
  }, [diagnostics.collisions.length, project.id]);

  const performerMap = new Map(project.performers.map((p) => [p.id, p]));
  const keyframeMap = new Map(project.keyframes.map((k) => [k.id, k]));

  const selectedPerformer = selectedPerformerId
    ? performerMap.get(selectedPerformerId) ?? null
    : null;
  const selectedKeyframeIndex = project.keyframes.findIndex(
    (k) => k.id === selectedKeyframeId,
  );
  const selectedKeyframe =
    selectedKeyframeIndex >= 0 ? project.keyframes[selectedKeyframeIndex] : null;
  const nextKeyframe =
    selectedKeyframeIndex >= 0 && selectedKeyframeIndex < project.keyframes.length - 1
      ? project.keyframes[selectedKeyframeIndex + 1]
      : null;
  const selectedPose =
    selectedKeyframe && selectedPerformerId
      ? selectedKeyframe.poses[selectedPerformerId] ?? null
      : null;
  const nextPose =
    nextKeyframe && selectedPerformerId
      ? nextKeyframe.poses[selectedPerformerId] ?? null
      : null;
  const liveState = selectedPerformerId
    ? snapshot.performers[selectedPerformerId] ?? null
    : null;

  const isOverSpeed =
    liveState !== null && liveState.speedMs > project.stage.maxSafeSpeedMs;

  const jumpToTimestamp = (timeSec: number) => {
    setIsPlaying(false);
    setCurrentTimeSec(timeSec);
  };

  const handleAutoResolve = () => {
    const result = applyAutoResolveCollisions();
    if (result.remainingCollisionsCount === 0) {
      setResolveMessage(
        `Resolved ${result.resolvedCollisionsCount} collision${result.resolvedCollisionsCount === 1 ? '' : 's'} — Stage Clear.`,
      );
    } else {
      setResolveMessage(
        `Resolved ${result.resolvedCollisionsCount}; ${result.remainingCollisionsCount} remaining.`,
      );
    }
  };

  const hasCustomControlPoint = Boolean(selectedPose?.controlPoint);
  const halfWidth = project.stage.widthMeters / 2;

  return (
    <aside className="studio-scroll flex min-h-0 w-72 shrink-0 flex-col gap-3 overflow-y-auto border-l border-[#243042] bg-[#11161F] p-3">
      {/* Selected Performer Telemetry HUD */}
      <section
        data-testid="performer-hud"
        className="rounded-lg border border-[#243042] bg-[#18202C]/70 p-2.5"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Crosshair className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Performer HUD
            </h2>
          </div>
          {selectedPerformer && (
            <span className="flex items-center gap-1.5 text-xs font-medium text-[#F1F5F9]">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: selectedPerformer.color }}
              />
              <span className="max-w-[7rem] truncate">{selectedPerformer.name}</span>
            </span>
          )}
        </div>

        {selectedPerformer && liveState ? (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              <div className="rounded-md border border-[#243042] bg-[#0D131C] px-2.5 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-[#94A3B8]">X (m)</div>
                <div
                  data-testid="hud-x"
                  className="font-mono-tabular mt-0.5 text-sm font-semibold text-[#F1F5F9]"
                >
                  {liveState.x.toFixed(2)} m
                </div>
              </div>

              <div className="rounded-md border border-[#243042] bg-[#0D131C] px-2.5 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-[#94A3B8]">Y (m)</div>
                <div
                  data-testid="hud-y"
                  className="font-mono-tabular mt-0.5 text-sm font-semibold text-[#F1F5F9]"
                >
                  {liveState.y.toFixed(2)} m
                </div>
              </div>

              <div className="rounded-md border border-[#243042] bg-[#0D131C] px-2.5 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-[#94A3B8]">Facing</div>
                <div
                  data-testid="hud-facing"
                  className="font-mono-tabular mt-0.5 text-sm font-semibold text-[#F1F5F9]"
                >
                  {Math.round(liveState.facingDeg)}°
                </div>
              </div>

              <div
                className={`rounded-md border px-2.5 py-1.5 ${
                  isOverSpeed
                    ? 'border-[#F59E0B]/50 bg-[#F59E0B]/10'
                    : 'border-[#243042] bg-[#0D131C]'
                }`}
              >
                <div className="text-[10px] uppercase tracking-wider text-[#94A3B8]">Speed</div>
                <div
                  data-testid="hud-speed"
                  className={`font-mono-tabular mt-0.5 text-sm font-semibold ${
                    isOverSpeed ? 'text-[#F59E0B]' : 'text-[#F1F5F9]'
                  }`}
                >
                  {liveState.speedMs.toFixed(2)} m/s
                </div>
              </div>
            </div>

            {selectedKeyframe && selectedPose && (
              <div className="mt-2.5 border-t border-[#243042] pt-2.5">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-medium uppercase tracking-wider text-[#94A3B8]">
                    Keyframe Pose
                  </span>
                  <span className="max-w-[8rem] truncate rounded bg-[#0D131C] px-1.5 py-0.5 text-[10px] text-[#CBD5E1]">
                    {selectedKeyframe.name}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <NumericDraftInput
                    label="X (m)"
                    value={selectedPose.x}
                    min={-halfWidth}
                    max={halfWidth}
                    step={0.1}
                    decimals={2}
                    onCommit={(x) => setPerformerPose(selectedKeyframe.id, selectedPerformer.id, { x })}
                  />
                  <NumericDraftInput
                    label="Y (m)"
                    value={selectedPose.y}
                    min={0}
                    max={project.stage.depthMeters}
                    step={0.1}
                    decimals={2}
                    onCommit={(y) => setPerformerPose(selectedKeyframe.id, selectedPerformer.id, { y })}
                  />
                  <NumericDraftInput
                    label="Facing °"
                    value={selectedPose.facingDeg}
                    min={-360}
                    max={360}
                    step={5}
                    decimals={0}
                    onCommit={(facingDeg) =>
                      setPerformerPose(selectedKeyframe.id, selectedPerformer.id, { facingDeg })
                    }
                  />
                </div>

                {hasCustomControlPoint && (
                  <button
                    type="button"
                    onClick={() =>
                      setControlPoint(selectedKeyframe.id, selectedPerformer.id, undefined)
                    }
                    className="mt-2 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[#243042] bg-[#0D131C] px-2.5 py-1.5 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:border-[#22D3EE]/50 hover:text-[#67E8F9] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    <span>Reset Curve to Linear</span>
                  </button>
                )}
              </div>
            )}

            {nextKeyframe && nextPose && (
              <div
                data-testid="arrival-pose-editor"
                className="mt-2.5 border-t border-[#243042] pt-2.5"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-medium uppercase tracking-wider text-[#22D3EE]/90">
                    Arrival Pose
                  </span>
                  <span className="max-w-[8.5rem] truncate rounded bg-[#0D131C] px-1.5 py-0.5 text-[10px] text-[#67E8F9]">
                    → {nextKeyframe.name}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <NumericDraftInput
                    label="X (m)"
                    value={nextPose.x}
                    min={-halfWidth}
                    max={halfWidth}
                    step={0.1}
                    decimals={2}
                    onCommit={(x) => setPerformerPose(nextKeyframe.id, selectedPerformer.id, { x })}
                  />
                  <NumericDraftInput
                    label="Y (m)"
                    value={nextPose.y}
                    min={0}
                    max={project.stage.depthMeters}
                    step={0.1}
                    decimals={2}
                    onCommit={(y) => setPerformerPose(nextKeyframe.id, selectedPerformer.id, { y })}
                  />
                  <NumericDraftInput
                    label="Facing °"
                    value={nextPose.facingDeg}
                    min={-360}
                    max={360}
                    step={5}
                    decimals={0}
                    onCommit={(facingDeg) =>
                      setPerformerPose(nextKeyframe.id, selectedPerformer.id, { facingDeg })
                    }
                  />
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="rounded-md border border-[#243042] bg-[#0D131C] px-3 py-3 text-center text-xs text-[#94A3B8]">
            Select a performer on stage or in the roster to inspect coordinates.
          </p>
        )}
      </section>

      {/* Spatial Diagnostics Panel */}
      <section
        data-testid="diagnostics-panel"
        className="space-y-2.5 rounded-lg border border-[#243042] bg-[#18202C]/70 p-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <AlertTriangle
              className={`h-3.5 w-3.5 ${
                diagnostics.collisions.length > 0 ? 'text-[#EF4444]' : 'text-[#10B981]'
              }`}
              aria-hidden="true"
            />
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Spatial Diagnostics
            </h2>
          </div>
          <span className="font-mono-tabular shrink-0 whitespace-nowrap text-[10px] text-[#94A3B8]">
            Peak {diagnostics.maxPeakSpeedMs.toFixed(2)} m/s
          </span>
        </div>

        {/* Collisions */}
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#CBD5E1]">
              Collisions ({diagnostics.collisions.length})
            </span>

            {diagnostics.collisions.length > 0 && (
              <button
                type="button"
                data-testid="diagnostics-auto-resolve-btn"
                onClick={handleAutoResolve}
                className="flex cursor-pointer items-center gap-1 rounded border border-[#22D3EE]/60 bg-[#22D3EE]/15 px-2 py-0.5 text-[11px] font-medium text-[#67E8F9] transition-colors hover:bg-[#22D3EE]/25 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
              >
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                <span>Auto-Resolve</span>
              </button>
            )}
          </div>

          {resolveMessage && (
            <p
              role="status"
              className="mb-1.5 rounded border border-[#10B981]/35 bg-[#10B981]/10 px-2 py-1 text-[11px] text-[#6EE7B7]"
            >
              {resolveMessage}
            </p>
          )}

          <div data-testid="collision-list" className="space-y-1.5">
            {diagnostics.collisions.length === 0 ? (
              <div className="flex items-center gap-2 rounded-md border border-[#10B981]/35 bg-[#10B981]/10 px-2.5 py-2 text-xs font-medium text-[#6EE7B7]">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#10B981]" aria-hidden="true" />
                <span>0 Collisions — Stage Clear</span>
              </div>
            ) : (
              diagnostics.collisions.map((collision) => {
                const pA = performerMap.get(collision.performerA)?.name ?? collision.performerA;
                const pB = performerMap.get(collision.performerB)?.name ?? collision.performerB;
                const fromKf = keyframeMap.get(collision.fromKeyframeId)?.name ?? 'Start';
                const toKf = keyframeMap.get(collision.toKeyframeId)?.name ?? 'End';

                return (
                  <div
                    key={collision.id}
                    className="rounded-md border border-[#EF4444]/45 bg-[#EF4444]/10 p-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[#FECACA]">
                          {pA} &amp; {pB}
                        </div>
                        <div className="truncate text-[10px] text-[#FCA5A5]/90">
                          {fromKf} → {toKf}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => jumpToTimestamp(collision.timeSec)}
                        className="shrink-0 cursor-pointer rounded border border-[#EF4444]/50 bg-[#0D131C]/80 px-2 py-0.5 text-[10px] font-medium text-[#FCA5A5] transition-colors hover:bg-[#EF4444]/25 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
                      >
                        Jump
                      </button>
                    </div>
                    <div className="font-mono-tabular mt-1.5 flex items-center justify-between gap-2 text-[10px] text-[#CBD5E1]">
                      <span>
                        {formatSeconds(collision.timeSec)} · {collision.eightCountLabel}
                      </span>
                      <span className="text-[#FCA5A5]">
                        {collision.minDistanceMeters.toFixed(2)} /{' '}
                        {collision.requiredClearanceMeters.toFixed(2)} m
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Speed Warnings */}
        <div className="border-t border-[#243042] pt-2">
          <div className="mb-1.5 flex items-center gap-1.5">
            <Gauge className="h-3.5 w-3.5 text-[#F59E0B]" aria-hidden="true" />
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#CBD5E1]">
              Speed Warnings ({diagnostics.speedWarnings.length})
            </span>
          </div>

          <div data-testid="speed-warning-list" className="space-y-1.5">
            {diagnostics.speedWarnings.length === 0 ? (
              <div className="flex items-center gap-2 rounded-md border border-[#243042] bg-[#0D131C] px-2.5 py-2 text-[11px] text-[#94A3B8]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#10B981]" aria-hidden="true" />
                <span>All transitions within {project.stage.maxSafeSpeedMs.toFixed(1)} m/s</span>
              </div>
            ) : (
              diagnostics.speedWarnings.map((warning) => {
                const name = performerMap.get(warning.performerId)?.name ?? warning.performerId;
                return (
                  <div
                    key={warning.id}
                    className="rounded-md border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[#FDE68A]">
                          {name}
                        </div>
                        <div className="font-mono-tabular text-[10px] text-[#FCD34D]">
                          {warning.peakSpeedMs.toFixed(2)} / {warning.thresholdMs.toFixed(1)} m/s
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => jumpToTimestamp(warning.peakTimeSec)}
                        className="shrink-0 cursor-pointer rounded border border-[#F59E0B]/50 bg-[#0D131C]/80 px-2 py-0.5 text-[10px] font-medium text-[#FDE68A] transition-colors hover:bg-[#F59E0B]/25 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#22D3EE]"
                      >
                        Jump
                      </button>
                    </div>
                    <div className="font-mono-tabular mt-1 flex items-center justify-between gap-2 text-[10px] text-[#CBD5E1]">
                      <span>Arc {warning.arcLengthMeters.toFixed(2)} m</span>
                      <span>Peak {formatSeconds(warning.peakTimeSec)}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>

      {/* Stage & Threshold Settings */}
      <section className="rounded-lg border border-[#243042] bg-[#18202C]/70 p-2.5">
        <div className="mb-2 flex items-center gap-1.5">
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            Stage &amp; Thresholds
          </h2>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <NumericDraftInput
            label="Width (m)"
            value={project.stage.widthMeters}
            min={4}
            max={40}
            step={0.5}
            decimals={1}
            onCommit={(widthMeters) => updateStageConfig({ widthMeters })}
          />
          <NumericDraftInput
            label="Depth (m)"
            value={project.stage.depthMeters}
            min={4}
            max={30}
            step={0.5}
            decimals={1}
            onCommit={(depthMeters) => updateStageConfig({ depthMeters })}
          />
          <NumericDraftInput
            label="Max (m/s)"
            value={project.stage.maxSafeSpeedMs}
            min={0.5}
            max={12}
            step={0.1}
            decimals={1}
            onCommit={(maxSafeSpeedMs) => updateStageConfig({ maxSafeSpeedMs })}
          />
        </div>
      </section>
    </aside>
  );
}
