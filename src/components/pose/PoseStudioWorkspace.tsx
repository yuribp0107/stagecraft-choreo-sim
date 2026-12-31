import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardCopy,
  ClipboardPaste,
  FlipHorizontal2,
  Plus,
  RotateCcw,
  Trash2,
  Users,
} from 'lucide-react';
import {
  collectPerformerPoseNodes,
  formatSeconds,
  snapTimeToBeatDivision,
} from '../../engine/index.ts';
import { useChoreoStore } from '../../store/useChoreoStore.ts';
import type { BodyPose, FrameSnapshot } from '../../types/choreography.ts';
import { PoseStudioCanvas } from './PoseStudioCanvas.tsx';

interface PoseStudioWorkspaceProps {
  snapshot: FrameSnapshot;
}

interface BodySliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  decimals?: number;
  onStartBatch: () => void;
  onEndBatch: () => void;
  onChange: (value: number) => void;
}

function BodySlider({
  label,
  value,
  min,
  max,
  step,
  unit,
  decimals = 0,
  onStartBatch,
  onEndBatch,
  onChange,
}: BodySliderProps) {
  return (
    <label className="flex flex-col gap-0.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[#CBD5E1]">{label}</span>
        <span className="font-mono-tabular text-[#67E8F9]">
          {value.toFixed(decimals)}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onPointerDown={onStartBatch}
        onPointerUp={onEndBatch}
        onPointerCancel={onEndBatch}
        onChange={(e) => onChange(Number(e.target.value))}
        className="studio-slider !h-5"
      />
    </label>
  );
}

export function PoseStudioWorkspace({ snapshot }: PoseStudioWorkspaceProps) {
  const project = useChoreoStore((s) => s.project);
  const currentTimeSec = useChoreoStore((s) => s.currentTimeSec);
  const selectedPerformerId = useChoreoStore((s) => s.selectedPerformerId);
  const viewMode = useChoreoStore((s) => s.viewMode);
  const poseStudioCameraYawDeg = useChoreoStore((s) => s.poseStudioCameraYawDeg);
  const poseSnapToHalfBeat = useChoreoStore((s) => s.poseSnapToHalfBeat);
  const copiedBodyPose = useChoreoStore((s) => s.copiedBodyPose);

  const selectPerformer = useChoreoStore((s) => s.selectPerformer);
  const setCurrentTimeSec = useChoreoStore((s) => s.setCurrentTimeSec);
  const setIsPlaying = useChoreoStore((s) => s.setIsPlaying);
  const setPoseStudioCameraYawDeg = useChoreoStore((s) => s.setPoseStudioCameraYawDeg);
  const togglePoseSnapToHalfBeat = useChoreoStore((s) => s.togglePoseSnapToHalfBeat);
  const beginHistoryBatch = useChoreoStore((s) => s.beginHistoryBatch);
  const endHistoryBatch = useChoreoStore((s) => s.endHistoryBatch);
  const upsertBodyPoseAtTime = useChoreoStore((s) => s.upsertBodyPoseAtTime);
  const deleteBodyPoseKeyframe = useChoreoStore((s) => s.deleteBodyPoseKeyframe);
  const applyBodyPoseToAllPerformers = useChoreoStore((s) => s.applyBodyPoseToAllPerformers);
  const mirrorPerformerPose = useChoreoStore((s) => s.mirrorPerformerPose);
  const copyBodyPose = useChoreoStore((s) => s.copyBodyPose);
  const pasteBodyPose = useChoreoStore((s) => s.pasteBodyPose);
  const resetPerformerPoseToNeutral = useChoreoStore((s) => s.resetPerformerPoseToNeutral);

  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const mirrorInitDoneRef = useRef(false);

  // Align camera once with Stage 2D Mirror View when entering the studio in rehearsal perspective
  useEffect(() => {
    if (mirrorInitDoneRef.current) return;
    mirrorInitDoneRef.current = true;
    if (viewMode === 'mirror' && poseStudioCameraYawDeg === 0) {
      setPoseStudioCameraYawDeg(180);
    }
  }, [viewMode, poseStudioCameraYawDeg, setPoseStudioCameraYawDeg]);

  useEffect(() => {
    if (!feedbackMsg) return;
    const id = window.setTimeout(() => setFeedbackMsg(null), 1800);
    return () => window.clearTimeout(id);
  }, [feedbackMsg]);

  const activePerformerId = selectedPerformerId ?? project.performers[0]?.id ?? null;
  const activePerformer = project.performers.find((p) => p.id === activePerformerId) ?? null;
  const activeState = activePerformerId ? snapshot.performers[activePerformerId] : null;
  const activePose: BodyPose | null = activeState?.bodyPose ?? null;

  const poseNodes = useMemo(
    () => (activePerformerId ? collectPerformerPoseNodes(project, activePerformerId) : []),
    [project, activePerformerId],
  );

  const effectiveEditTimeSec = useMemo(() => {
    const nearKf = project.keyframes.some((kf) => Math.abs(kf.timeSec - currentTimeSec) <= 0.08);
    if (nearKf || !poseSnapToHalfBeat) return currentTimeSec;
    return snapTimeToBeatDivision(
      currentTimeSec,
      project.audio.bpm,
      project.audio.offsetSec,
      2,
    );
  }, [currentTimeSec, poseSnapToHalfBeat, project.audio.bpm, project.audio.offsetSec, project.keyframes]);

  const flash = (msg: string) => setFeedbackMsg(msg);

  const syncSnapPlayhead = () => {
    if (Math.abs(effectiveEditTimeSec - currentTimeSec) > 0.005) {
      setCurrentTimeSec(effectiveEditTimeSec);
    }
  };

  const updateBodyField = (updater: (pose: BodyPose) => BodyPose) => {
    if (!activePerformerId || !activePose) return;
    syncSnapPlayhead();
    const next = updater(activePose);
    upsertBodyPoseAtTime(activePerformerId, effectiveEditTimeSec, next, false);
  };

  const handleSavePoseHere = () => {
    if (!activePerformerId || !activePose) return;
    upsertBodyPoseAtTime(
      activePerformerId,
      effectiveEditTimeSec,
      activePose,
      true,
      `Pose ${snapshot.eightCountLabel}`,
    );
    syncSnapPlayhead();
    flash(`Pose guardada en ${formatSeconds(effectiveEditTimeSec)}`);
  };

  return (
    <main className="flex min-h-0 flex-1 overflow-hidden bg-[#0A0D12]">
      {/* Left column: Compact dancer selector + pose timeline nodes */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-[#243042] bg-[#11161F]">
        <div className="border-b border-[#243042] px-3 py-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Bailarines
            </h2>
            <span className="font-mono-tabular text-[10px] text-[#64748B]">
              {project.performers.length}
            </span>
          </div>
          <div className="studio-scroll mt-2 flex max-h-48 flex-col gap-1 overflow-y-auto pr-0.5">
            {project.performers.map((p) => {
              const isSelected = p.id === activePerformerId;
              const intermediateCount = project.poseTracks?.[p.id]?.length ?? 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  data-testid={`pose-performer-${p.id}`}
                  aria-pressed={isSelected}
                  onClick={() => selectPerformer(p.id)}
                  className={`flex cursor-pointer items-center justify-between rounded-md border px-2 py-1.5 text-left transition-colors ${
                    isSelected
                      ? 'border-[#22D3EE]/70 bg-[#18202C] text-[#F1F5F9]'
                      : 'border-transparent bg-[#0D131C] text-[#CBD5E1] hover:border-[#243042]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-[#081018]"
                      style={{ backgroundColor: p.color }}
                    >
                      {p.label}
                    </span>
                    <span className="truncate text-xs font-medium">{p.name}</span>
                  </span>
                  {intermediateCount > 0 && (
                    <span className="font-mono-tabular rounded border border-[#A855F7]/40 bg-[#A855F7]/15 px-1.5 py-0.5 text-[9px] font-medium text-[#D8B4FE]">
                      +{intermediateCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Pose nodes list for selected dancer */}
        <div className="flex min-h-0 flex-1 flex-col px-3 py-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Poses en el tiempo
            </h2>
            <span className="font-mono-tabular text-[10px] text-[#64748B]">
              {poseNodes.length}
            </span>
          </div>

          <div className="studio-scroll mt-2 flex-1 space-y-1 overflow-y-auto pr-0.5">
            {poseNodes.length === 0 ? (
              <p className="rounded-md border border-dashed border-[#243042] p-3 text-[11px] text-[#94A3B8]">
                Aún no hay poses guardadas para este bailarín. Arrastra una articulación o pulsa
                «+ Pose aquí».
              </p>
            ) : (
              poseNodes.map((node) => {
                const isNearNow = Math.abs(node.timeSec - currentTimeSec) <= 0.08;
                const isTrack = node.source === 'pose-track';
                return (
                  <div
                    key={`${node.source}-${node.id}`}
                    className={`flex items-center gap-1 rounded-md border px-2 py-1.5 transition-colors ${
                      isNearNow
                        ? 'border-[#22D3EE]/70 bg-[#18202C]'
                        : 'border-[#243042] bg-[#0D131C] hover:border-[#334155]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        setCurrentTimeSec(node.timeSec);
                      }}
                      className="flex min-w-0 flex-1 cursor-pointer flex-col text-left"
                    >
                      <span className="flex items-center gap-1.5">
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            isTrack ? 'bg-[#A855F7]' : 'bg-[#22D3EE]'
                          }`}
                        />
                        <span className="truncate text-xs font-medium text-[#F1F5F9]">
                          {node.name}
                        </span>
                      </span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-[10px]">
                        <span className="font-mono-tabular text-[#94A3B8]">
                          {formatSeconds(node.timeSec)}
                        </span>
                        <span
                          className={`rounded px-1 text-[9px] font-medium ${
                            isTrack
                              ? 'bg-[#A855F7]/15 text-[#D8B4FE]'
                              : 'bg-[#22D3EE]/12 text-[#67E8F9]'
                          }`}
                        >
                          {isTrack ? 'Pose' : 'Formación'}
                        </span>
                      </span>
                    </button>

                    {isTrack && activePerformerId && (
                      <button
                        type="button"
                        aria-label={`Eliminar pose ${node.name}`}
                        title="Eliminar pose intermedia"
                        onClick={() => deleteBodyPoseKeyframe(activePerformerId, node.id)}
                        className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-[#94A3B8] hover:bg-[#EF4444]/15 hover:text-[#FCA5A5]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </aside>

      {/* Center column: Quick choreographer action bar + interactive IK canvas */}
      <section
        aria-label="Estudio de Poses interactivo"
        className="flex min-w-0 flex-1 flex-col bg-[#0A0D12]"
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#243042] bg-[#0F151E] px-3 py-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="pose-save-here-btn"
              onClick={handleSavePoseHere}
              disabled={!activePerformerId}
              className="flex cursor-pointer items-center gap-1 rounded-md border border-[#A855F7]/50 bg-[#A855F7]/15 px-2.5 py-1 text-xs font-medium text-[#E9D5FF] transition-colors hover:border-[#A855F7] hover:bg-[#A855F7]/25 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Pose aquí</span>
            </button>

            <button
              type="button"
              data-testid="pose-mirror-btn"
              onClick={() => {
                if (!activePerformerId) return;
                syncSnapPlayhead();
                mirrorPerformerPose(activePerformerId, effectiveEditTimeSec);
                flash('Pose espejada (Izq ↔ Der)');
              }}
              disabled={!activePerformerId}
              className="flex cursor-pointer items-center gap-1 rounded-md border border-[#243042] bg-[#18202C] px-2 py-1 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#334155] hover:text-[#F1F5F9] disabled:opacity-40"
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Espejar</span>
            </button>

            <button
              type="button"
              data-testid="pose-copy-btn"
              onClick={() => {
                if (!activePose) return;
                copyBodyPose(activePose);
                flash('Pose copiada');
              }}
              disabled={!activePose}
              className="flex cursor-pointer items-center gap-1 rounded-md border border-[#243042] bg-[#18202C] px-2 py-1 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#334155] hover:text-[#F1F5F9] disabled:opacity-40"
            >
              <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copiar</span>
            </button>

            <button
              type="button"
              data-testid="pose-paste-btn"
              onClick={() => {
                if (!activePerformerId || !copiedBodyPose) return;
                syncSnapPlayhead();
                pasteBodyPose(activePerformerId, effectiveEditTimeSec);
                flash('Pose pegada');
              }}
              disabled={!activePerformerId || !copiedBodyPose}
              className="flex cursor-pointer items-center gap-1 rounded-md border border-[#243042] bg-[#18202C] px-2 py-1 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#334155] hover:text-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Pegar</span>
            </button>

            <button
              type="button"
              data-testid="pose-apply-all-btn"
              onClick={() => {
                if (!activePose) return;
                syncSnapPlayhead();
                applyBodyPoseToAllPerformers(effectiveEditTimeSec, activePose);
                flash('Pose aplicada a todos');
              }}
              disabled={!activePose}
              className="flex cursor-pointer items-center gap-1 rounded-md border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-2 py-1 text-xs font-medium text-[#67E8F9] transition-colors hover:border-[#22D3EE]/70 hover:bg-[#22D3EE]/20 disabled:opacity-40"
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Aplicar a todos</span>
            </button>

            <button
              type="button"
              data-testid="pose-reset-neutral-btn"
              onClick={() => {
                if (!activePerformerId) return;
                syncSnapPlayhead();
                resetPerformerPoseToNeutral(activePerformerId, effectiveEditTimeSec);
                flash('Pose neutra aplicada');
              }}
              disabled={!activePerformerId}
              className="flex cursor-pointer items-center gap-1 rounded-md border border-[#243042] bg-[#18202C] px-2 py-1 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#334155] hover:text-[#F1F5F9] disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Neutra</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {feedbackMsg && (
              <span
                role="status"
                className="rounded-full border border-[#10B981]/40 bg-[#10B981]/12 px-2 py-0.5 text-[11px] font-medium text-[#6EE7B7]"
              >
                {feedbackMsg}
              </span>
            )}
            <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#243042] bg-[#11161F] px-2 py-1 text-[11px] text-[#CBD5E1]">
              <input
                type="checkbox"
                checked={poseSnapToHalfBeat}
                onChange={togglePoseSnapToHalfBeat}
                className="h-3.5 w-3.5 accent-[#22D3EE]"
              />
              <span>Ajustar ½ beat</span>
            </label>
          </div>
        </div>

        <PoseStudioCanvas
          snapshot={snapshot}
          effectiveEditTimeSec={effectiveEditTimeSec}
        />
      </section>

      {/* Right column: Fine body controls & Stage 2D live coupling readout */}
      <aside className="studio-scroll flex w-72 shrink-0 flex-col gap-3 overflow-y-auto border-l border-[#243042] bg-[#11161F] p-3">
        <div className="rounded-lg border border-[#243042] bg-[#0D131C] p-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Ajuste de Cuerpo y Giro
            </h2>
            {activePerformer && (
              <span
                className="inline-flex items-center gap-1 rounded-full border border-[#243042] bg-[#18202C] px-2 py-0.5 text-[10px] font-medium text-[#F1F5F9]"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: activePerformer.color }}
                />
                {activePerformer.name}
              </span>
            )}
          </div>

          {activePose ? (
            <div className="mt-3 space-y-2.5">
              <BodySlider
                label="Altura / Plié-Salto"
                value={activePose.pelvisOffset.y}
                min={-0.45}
                max={0.65}
                step={0.01}
                unit=" m"
                decimals={2}
                onStartBatch={beginHistoryBatch}
                onEndBatch={endHistoryBatch}
                onChange={(val) =>
                  updateBodyField((p) => ({
                    ...p,
                    pelvisOffset: { ...p.pelvisOffset, y: val },
                    presetName: undefined,
                  }))
                }
              />
              <BodySlider
                label="Desplazamiento lateral"
                value={activePose.pelvisOffset.x}
                min={-0.35}
                max={0.35}
                step={0.01}
                unit=" m"
                decimals={2}
                onStartBatch={beginHistoryBatch}
                onEndBatch={endHistoryBatch}
                onChange={(val) =>
                  updateBodyField((p) => ({
                    ...p,
                    pelvisOffset: { ...p.pelvisOffset, x: val },
                    presetName: undefined,
                  }))
                }
              />
              <BodySlider
                label="Inclinación torso"
                value={activePose.torsoTiltDeg}
                min={-40}
                max={40}
                step={1}
                unit="°"
                onStartBatch={beginHistoryBatch}
                onEndBatch={endHistoryBatch}
                onChange={(val) =>
                  updateBodyField((p) => ({ ...p, torsoTiltDeg: val, presetName: undefined }))
                }
              />
              <BodySlider
                label="Flexión torso"
                value={activePose.torsoLeanDeg}
                min={-35}
                max={50}
                step={1}
                unit="°"
                onStartBatch={beginHistoryBatch}
                onEndBatch={endHistoryBatch}
                onChange={(val) =>
                  updateBodyField((p) => ({ ...p, torsoLeanDeg: val, presetName: undefined }))
                }
              />
              <BodySlider
                label="Torsión torso"
                value={activePose.torsoTwistDeg}
                min={-60}
                max={60}
                step={1}
                unit="°"
                onStartBatch={beginHistoryBatch}
                onEndBatch={endHistoryBatch}
                onChange={(val) =>
                  updateBodyField((p) => ({ ...p, torsoTwistDeg: val, presetName: undefined }))
                }
              />
              <div className="border-t border-[#243042] pt-2">
                <div className="flex items-end gap-1.5">
                  <div className="min-w-0 flex-1">
                    <BodySlider
                      label="Giro cuerpo (Spin)"
                      value={activePose.rootYawDeg}
                      min={-180}
                      max={180}
                      step={1}
                      unit="°"
                      onStartBatch={beginHistoryBatch}
                      onEndBatch={endHistoryBatch}
                      onChange={(val) =>
                        updateBodyField((p) => ({ ...p, rootYawDeg: val, presetName: undefined }))
                      }
                    />
                  </div>
                  <button
                    type="button"
                    title="Restablecer giro a 0°"
                    aria-label="Restablecer giro a 0°"
                    onClick={() => {
                      if (!activePerformerId || !activePose) return;
                      upsertBodyPoseAtTime(
                        activePerformerId,
                        effectiveEditTimeSec,
                        { ...activePose, rootYawDeg: 0 },
                        true,
                      );
                    }}
                    className="mb-0.5 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded border border-[#243042] bg-[#18202C] text-[10px] font-medium text-[#CBD5E1] hover:border-[#22D3EE] hover:text-[#67E8F9]"
                  >
                    0°
                  </button>
                </div>
              </div>
              <BodySlider
                label="Cabeza (giro)"
                value={activePose.headTurnDeg}
                min={-50}
                max={50}
                step={1}
                unit="°"
                onStartBatch={beginHistoryBatch}
                onEndBatch={endHistoryBatch}
                onChange={(val) =>
                  updateBodyField((p) => ({ ...p, headTurnDeg: val, presetName: undefined }))
                }
              />
            </div>
          ) : (
            <p className="mt-2 text-xs text-[#94A3B8]">Selecciona un bailarín para editar.</p>
          )}
        </div>

        {/* Live coupling readout with Stage 2D */}
        <div className="rounded-lg border border-[#243042] bg-[#0D131C] p-3">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            Estado en Escenario 2D
          </h2>
          {activeState ? (
            <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded border border-[#243042] bg-[#11161F] px-2 py-1.5">
                <div className="text-[10px] text-[#94A3B8]">Posición X</div>
                <div className="font-mono-tabular font-semibold text-[#F1F5F9]">
                  {activeState.x.toFixed(2)} m
                </div>
              </div>
              <div className="rounded border border-[#243042] bg-[#11161F] px-2 py-1.5">
                <div className="text-[10px] text-[#94A3B8]">Posición Y</div>
                <div className="font-mono-tabular font-semibold text-[#F1F5F9]">
                  {activeState.y.toFixed(2)} m
                </div>
              </div>
              <div className="rounded border border-[#243042] bg-[#11161F] px-2 py-1.5">
                <div className="text-[10px] text-[#94A3B8]">Orientación</div>
                <div className="font-mono-tabular font-semibold text-[#F1F5F9]">
                  {Math.round(activeState.facingDeg)}°
                </div>
              </div>
              <div className="rounded border border-[#243042] bg-[#11161F] px-2 py-1.5">
                <div className="text-[10px] text-[#94A3B8]">Velocidad</div>
                <div className="font-mono-tabular font-semibold text-[#22D3EE]">
                  {activeState.speedMs.toFixed(2)} m/s
                </div>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-[#94A3B8]">Sin datos activos.</p>
          )}
          <div className="mt-2 flex items-center justify-between border-t border-[#243042] pt-2 text-[10px] text-[#94A3B8]">
            <span>Edición en t =</span>
            <span className="font-mono-tabular text-[#67E8F9]">
              {formatSeconds(effectiveEditTimeSec)} · {snapshot.eightCountLabel}
            </span>
          </div>
        </div>
      </aside>
    </main>
  );
}
