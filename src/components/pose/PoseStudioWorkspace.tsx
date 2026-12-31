import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ClipboardCopy,
  ClipboardPaste,
  Film,
  FlipHorizontal2,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import {
  DANCE_STEP_PRESETS,
  STATIC_POSE_PRESETS,
  beatToSeconds,
  bpmToBeatDurationSec,
  collectPerformerPoseNodes,
  formatSeconds,
  getDanceStepPresetMeta,
  snapTimeToBeatDivision,
} from '../../engine/index.ts';
import { useChoreoStore } from '../../store/useChoreoStore.ts';
import type {
  BodyPose,
  DanceStepPresetId,
  FrameSnapshot,
} from '../../types/choreography.ts';
import { PoseStudioCanvas } from './PoseStudioCanvas.tsx';
import { PoseThumbnailSvg } from './PoseThumbnailSvg.tsx';

interface PoseStudioWorkspaceProps {
  snapshot: FrameSnapshot;
  onOpenMocapDialog?: () => void;
}

type RightLibraryTab = 'poses' | 'steps' | 'body';
type StepRangeMode = 'segment' | '4-beats' | '8-beats';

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

const CYCLE_BEAT_OPTIONS: ReadonlyArray<number> = [1, 2, 4, 8];

export function PoseStudioWorkspace({ snapshot, onOpenMocapDialog }: PoseStudioWorkspaceProps) {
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
  const addDanceStepClip = useChoreoStore((s) => s.addDanceStepClip);
  const updateDanceStepClip = useChoreoStore((s) => s.updateDanceStepClip);
  const removeDanceStepClip = useChoreoStore((s) => s.removeDanceStepClip);

  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<RightLibraryTab>('poses');
  const [stepRangeMode, setStepRangeMode] = useState<StepRangeMode>('segment');
  const [stepBeatsOverride, setStepBeatsOverride] = useState<number | null>(null);
  const [stepIntensity, setStepIntensity] = useState<number>(1.0);
  const [stepMirrored, setStepMirrored] = useState<boolean>(false);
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
  const activeStepClips = useMemo(
    () => (activePerformerId ? (project.stepClips?.[activePerformerId] ?? []) : []),
    [project.stepClips, activePerformerId],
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

  const resolveStepWindow = (): { startTimeSec: number; endTimeSec: number } => {
    const beatDur = bpmToBeatDurationSec(project.audio.bpm);
    const maxDur = Math.max(
      project.keyframes[project.keyframes.length - 1]?.timeSec ?? 12,
      project.audio.durationSec ?? 0,
      4,
    );

    if (stepRangeMode === 'segment' && project.keyframes.length >= 2) {
      const segIdx = Math.max(
        0,
        Math.min(project.keyframes.length - 2, snapshot.segmentIndex),
      );
      const kfA = project.keyframes[segIdx];
      const kfB = project.keyframes[segIdx + 1];
      return {
        startTimeSec: kfA.timeSec,
        endTimeSec: Math.max(kfA.timeSec + 0.5, kfB.timeSec),
      };
    }

    const beats = stepRangeMode === '4-beats' ? 4 : 8;
    const start = Math.max(0, effectiveEditTimeSec);
    const end = Math.min(maxDur, start + beats * beatDur);
    if (end - start < 0.5) {
      const altStart = Math.max(0, maxDur - beats * beatDur);
      return { startTimeSec: altStart, endTimeSec: maxDur };
    }
    return {
      startTimeSec: start,
      endTimeSec: Math.max(start + 0.5, end),
    };
  };

  const handleApplyStep = (presetId: DanceStepPresetId, applyToAll: boolean) => {
    const targetIds = applyToAll
      ? project.performers.map((p) => p.id)
      : activePerformerId
        ? [activePerformerId]
        : [];
    if (targetIds.length === 0) return;

    const meta = getDanceStepPresetMeta(presetId);
    const { startTimeSec, endTimeSec } = resolveStepWindow();
    const beatsPerCycle = stepBeatsOverride ?? meta.defaultBeatsPerCycle;

    addDanceStepClip(targetIds, {
      presetId,
      startTimeSec,
      endTimeSec,
      beatsPerCycle,
      intensity: stepIntensity,
      mirrored: stepMirrored,
    });

    if (currentTimeSec < startTimeSec || currentTimeSec > endTimeSec) {
      setIsPlaying(false);
      setCurrentTimeSec(Math.min(endTimeSec, startTimeSec + (endTimeSec - startTimeSec) * 0.25));
    }

    flash(
      applyToAll
        ? `${meta.name} aplicado a todos`
        : `${meta.name} (${formatSeconds(startTimeSec)}–${formatSeconds(endTimeSec)})`,
    );
  };

  const stepRangePreview = resolveStepWindow();
  const oneBeatSec = beatToSeconds(1, project.audio.bpm, 0);

  return (
    <main className="flex min-h-0 flex-1 overflow-hidden bg-[#0A0D12]">
      {/* Left column: Compact dancer selector + pose nodes + cyclic steps */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-[#243042] bg-[#11161F]">
        <div className="border-b border-[#243042] px-3 py-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Bailarines
            </h2>
            <span className="font-mono-tabular text-[10px] text-[#64748B]">
              {project.performers.length}
            </span>
          </div>
          <div className="studio-scroll mt-1.5 flex max-h-36 flex-col gap-1 overflow-y-auto pr-0.5">
            {project.performers.map((p) => {
              const isSelected = p.id === activePerformerId;
              const intermediateCount = project.poseTracks?.[p.id]?.length ?? 0;
              const clipCount = project.stepClips?.[p.id]?.length ?? 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  data-testid={`pose-performer-${p.id}`}
                  aria-pressed={isSelected}
                  onClick={() => selectPerformer(p.id)}
                  className={`flex cursor-pointer items-center justify-between rounded-md border px-2 py-1 text-left transition-colors ${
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
                  <span className="flex shrink-0 items-center gap-1">
                    {intermediateCount > 0 && (
                      <span
                        title={`${intermediateCount} poses intermedias`}
                        className="font-mono-tabular rounded border border-[#A855F7]/40 bg-[#A855F7]/15 px-1 py-0.5 text-[9px] font-medium text-[#D8B4FE]"
                      >
                        +{intermediateCount}
                      </span>
                    )}
                    {clipCount > 0 && (
                      <span
                        title={`${clipCount} pasos cíclicos`}
                        className="font-mono-tabular rounded border border-[#10B981]/40 bg-[#10B981]/15 px-1 py-0.5 text-[9px] font-medium text-[#6EE7B7]"
                      >
                        {clipCount}p
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Pose nodes list for selected dancer */}
        <div className="flex min-h-0 flex-1 flex-col border-b border-[#243042] px-3 py-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Poses en el tiempo
            </h2>
            <span className="font-mono-tabular text-[10px] text-[#64748B]">
              {poseNodes.length}
            </span>
          </div>

          <div className="studio-scroll mt-1.5 flex-1 space-y-1 overflow-y-auto pr-0.5">
            {poseNodes.length === 0 ? (
              <p className="rounded-md border border-dashed border-[#243042] p-2 text-[11px] text-[#94A3B8]">
                Sin poses guardadas. Arrastra una articulación o elige un preset.
              </p>
            ) : (
              poseNodes.map((node) => {
                const isNearNow = Math.abs(node.timeSec - currentTimeSec) <= 0.08;
                const isTrack = node.source === 'pose-track';
                return (
                  <div
                    key={`${node.source}-${node.id}`}
                    className={`flex items-center gap-1 rounded-md border px-2 py-1 transition-colors ${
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
                        <span className="truncate text-[11px] font-medium text-[#F1F5F9]">
                          {node.name}
                        </span>
                      </span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-[9.5px]">
                        <span className="font-mono-tabular text-[#94A3B8]">
                          {formatSeconds(node.timeSec)}
                        </span>
                        <span
                          className={`rounded px-1 text-[8.5px] font-medium ${
                            node.origin === 'mocap'
                              ? 'bg-[#38BDF8]/15 text-[#7DD3FC]'
                              : isTrack
                                ? 'bg-[#A855F7]/15 text-[#D8B4FE]'
                                : 'bg-[#22D3EE]/12 text-[#67E8F9]'
                          }`}
                        >
                          {node.origin === 'mocap' ? 'Mocap' : isTrack ? 'Pose' : 'Formación'}
                        </span>
                      </span>
                    </button>

                    {isTrack && activePerformerId && (
                      <button
                        type="button"
                        aria-label={`Eliminar pose ${node.name}`}
                        title="Eliminar pose intermedia"
                        onClick={() => deleteBodyPoseKeyframe(activePerformerId, node.id)}
                        className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-[#94A3B8] hover:bg-[#EF4444]/15 hover:text-[#FCA5A5]"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Cyclic step clips list for selected dancer */}
        <div className="flex min-h-0 flex-1 flex-col px-3 py-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Pasos cíclicos
            </h2>
            <span className="font-mono-tabular text-[10px] text-[#6EE7B7]">
              {activeStepClips.length}
            </span>
          </div>

          <div className="studio-scroll mt-1.5 flex-1 space-y-1 overflow-y-auto pr-0.5">
            {activeStepClips.length === 0 ? (
              <p className="rounded-md border border-dashed border-[#243042] p-2 text-[11px] text-[#94A3B8]">
                Sin pasos asignados. Abre la pestaña «Pasos» para añadir uno.
              </p>
            ) : (
              activeStepClips.map((clip) => {
                const meta = getDanceStepPresetMeta(clip.presetId);
                const isActiveNow =
                  currentTimeSec >= clip.startTimeSec && currentTimeSec <= clip.endTimeSec;
                const nextBeats =
                  CYCLE_BEAT_OPTIONS[
                    (CYCLE_BEAT_OPTIONS.indexOf(clip.beatsPerCycle) + 1) %
                      CYCLE_BEAT_OPTIONS.length
                  ] ?? 4;

                return (
                  <div
                    key={clip.id}
                    className={`rounded-md border px-2 py-1.5 transition-colors ${
                      isActiveNow
                        ? 'border-[#10B981]/75 bg-[#0D231C]'
                        : 'border-[#243042] bg-[#0D131C] hover:border-[#334155]'
                    }`}
                  >
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          setCurrentTimeSec(clip.startTimeSec);
                        }}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                      >
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: meta.accentColor }}
                        />
                        <span className="truncate text-[11px] font-medium text-[#F1F5F9]">
                          {meta.name}
                        </span>
                      </button>

                      <button
                        type="button"
                        title="Invertir paso (Izq ↔ Der)"
                        aria-label={`Invertir ${meta.name}`}
                        aria-pressed={Boolean(clip.mirrored)}
                        onClick={() =>
                          activePerformerId &&
                          updateDanceStepClip(activePerformerId, clip.id, {
                            mirrored: !clip.mirrored,
                          })
                        }
                        className={`flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-[10px] ${
                          clip.mirrored
                            ? 'bg-[#22D3EE]/20 text-[#67E8F9]'
                            : 'text-[#94A3B8] hover:bg-[#18202C] hover:text-[#F1F5F9]'
                        }`}
                      >
                        <FlipHorizontal2 className="h-3 w-3" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        title="Cambiar duración del ciclo (beats)"
                        aria-label={`Cambiar beats por ciclo de ${meta.name}`}
                        onClick={() =>
                          activePerformerId &&
                          updateDanceStepClip(activePerformerId, clip.id, {
                            beatsPerCycle: nextBeats,
                          })
                        }
                        className="font-mono-tabular h-5 shrink-0 cursor-pointer rounded border border-[#243042] bg-[#18202C] px-1 text-[9.5px] text-[#CBD5E1] hover:border-[#10B981]"
                      >
                        {clip.beatsPerCycle}b
                      </button>

                      <button
                        type="button"
                        title="Eliminar paso"
                        aria-label={`Eliminar ${meta.name}`}
                        onClick={() =>
                          activePerformerId && removeDanceStepClip(activePerformerId, clip.id)
                        }
                        className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-[#94A3B8] hover:bg-[#EF4444]/15 hover:text-[#FCA5A5]"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="font-mono-tabular mt-0.5 flex items-center justify-between text-[9.5px] text-[#94A3B8]">
                      <span>
                        {formatSeconds(clip.startTimeSec)} – {formatSeconds(clip.endTimeSec)}
                      </span>
                      <span className="text-[#6EE7B7]">{clip.intensity.toFixed(1)}×</span>
                    </div>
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

            {onOpenMocapDialog && (
              <button
                type="button"
                data-testid="pose-studio-mocap-btn"
                onClick={onOpenMocapDialog}
                className="flex cursor-pointer items-center gap-1 rounded-md border border-[#38BDF8]/50 bg-[#38BDF8]/12 px-2 py-1 text-xs font-medium text-[#7DD3FC] transition-colors hover:border-[#38BDF8]/80 hover:bg-[#38BDF8]/20"
              >
                <Film className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Video → Pose</span>
              </button>
            )}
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

      {/* Right column: Tabbed library (Poses | Pasos | Cuerpo) */}
      <aside className="flex w-80 shrink-0 flex-col border-l border-[#243042] bg-[#11161F]">
        <div
          role="tablist"
          aria-label="Biblioteca del Estudio de Poses"
          className="grid shrink-0 grid-cols-3 border-b border-[#243042] bg-[#0D131C] p-1"
        >
          <button
            type="button"
            role="tab"
            data-testid="pose-lib-tab-poses"
            aria-selected={rightTab === 'poses'}
            onClick={() => setRightTab('poses')}
            className={`flex cursor-pointer items-center justify-center gap-1 rounded px-2 py-1.5 text-xs font-medium transition-colors ${
              rightTab === 'poses'
                ? 'bg-[#18202C] text-[#67E8F9]'
                : 'text-[#94A3B8] hover:text-[#CBD5E1]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Poses</span>
          </button>
          <button
            type="button"
            role="tab"
            data-testid="pose-lib-tab-steps"
            aria-selected={rightTab === 'steps'}
            onClick={() => setRightTab('steps')}
            className={`flex cursor-pointer items-center justify-center gap-1 rounded px-2 py-1.5 text-xs font-medium transition-colors ${
              rightTab === 'steps'
                ? 'bg-[#18202C] text-[#6EE7B7]'
                : 'text-[#94A3B8] hover:text-[#CBD5E1]'
            }`}
          >
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Pasos</span>
          </button>
          <button
            type="button"
            role="tab"
            data-testid="pose-lib-tab-body"
            aria-selected={rightTab === 'body'}
            onClick={() => setRightTab('body')}
            className={`flex cursor-pointer items-center justify-center gap-1 rounded px-2 py-1.5 text-xs font-medium transition-colors ${
              rightTab === 'body'
                ? 'bg-[#18202C] text-[#F1F5F9]'
                : 'text-[#94A3B8] hover:text-[#CBD5E1]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cuerpo</span>
          </button>
        </div>

        <div className="studio-scroll flex-1 overflow-y-auto p-3">
          {rightTab === 'poses' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  Poses Estáticas ({STATIC_POSE_PRESETS.length})
                </h2>
                <span className="font-mono-tabular text-[10px] text-[#67E8F9]">
                  t = {formatSeconds(effectiveEditTimeSec)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {STATIC_POSE_PRESETS.map((preset) => (
                  <div
                    key={preset.id}
                    className="flex flex-col rounded-lg border border-[#243042] bg-[#0D131C] p-1.5 transition-colors hover:border-[#22D3EE]/60"
                  >
                    <button
                      type="button"
                      data-testid={`static-pose-${preset.id}`}
                      onClick={() => {
                        if (!activePerformerId) return;
                        syncSnapPlayhead();
                        upsertBodyPoseAtTime(
                          activePerformerId,
                          effectiveEditTimeSec,
                          preset.pose,
                          true,
                          preset.name,
                        );
                        flash(`Pose: ${preset.name}`);
                      }}
                      className="flex flex-1 cursor-pointer flex-col items-center rounded p-1 text-center transition-colors hover:bg-[#18202C]"
                      title={preset.description}
                    >
                      <PoseThumbnailSvg
                        pose={preset.pose}
                        accentColor={activePerformer?.color ?? '#22D3EE'}
                        className="h-14 w-12"
                      />
                      <span className="mt-1 text-[11px] font-medium leading-tight text-[#F1F5F9]">
                        {preset.name}
                      </span>
                      <span className="mt-0.5 rounded bg-[#18202C] px-1.5 py-0.5 text-[8.5px] uppercase tracking-wider text-[#94A3B8]">
                        {preset.category}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        syncSnapPlayhead();
                        applyBodyPoseToAllPerformers(
                          effectiveEditTimeSec,
                          preset.pose,
                          preset.name,
                        );
                        flash(`${preset.name} aplicada a todos`);
                      }}
                      className="mt-1 w-full cursor-pointer rounded border border-[#243042] bg-[#11161F] py-0.5 text-[9.5px] font-medium text-[#94A3B8] transition-colors hover:border-[#22D3EE]/50 hover:text-[#67E8F9]"
                    >
                      Aplicar a todos
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {rightTab === 'steps' && (
            <div className="space-y-2.5">
              {/* Step configurator card */}
              <div className="space-y-2 rounded-lg border border-[#243042] bg-[#0D131C] p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                    Rango ({project.audio.bpm} BPM)
                  </span>
                  <span className="font-mono-tabular text-[10px] text-[#6EE7B7]">
                    {formatSeconds(stepRangePreview.startTimeSec)} –{' '}
                    {formatSeconds(stepRangePreview.endTimeSec)}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1">
                  {[
                    { id: 'segment' as const, label: 'Segmento' },
                    { id: '4-beats' as const, label: '4 beats' },
                    { id: '8-beats' as const, label: '8 beats' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={stepRangeMode === opt.id}
                      onClick={() => setStepRangeMode(opt.id)}
                      className={`cursor-pointer rounded border px-1.5 py-1 text-[10px] font-medium transition-colors ${
                        stepRangeMode === opt.id
                          ? 'border-[#10B981]/60 bg-[#10B981]/15 text-[#6EE7B7]'
                          : 'border-[#243042] bg-[#11161F] text-[#94A3B8] hover:text-[#CBD5E1]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-[#CBD5E1]">Ciclo</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-pressed={stepBeatsOverride === null}
                      onClick={() => setStepBeatsOverride(null)}
                      className={`cursor-pointer rounded border px-1.5 py-0.5 text-[9.5px] font-medium ${
                        stepBeatsOverride === null
                          ? 'border-[#10B981]/60 bg-[#10B981]/15 text-[#6EE7B7]'
                          : 'border-[#243042] bg-[#11161F] text-[#94A3B8]'
                      }`}
                    >
                      Auto
                    </button>
                    {CYCLE_BEAT_OPTIONS.map((b) => (
                      <button
                        key={b}
                        type="button"
                        aria-pressed={stepBeatsOverride === b}
                        onClick={() => setStepBeatsOverride(b)}
                        className={`font-mono-tabular cursor-pointer rounded border px-1.5 py-0.5 text-[9.5px] font-medium ${
                          stepBeatsOverride === b
                            ? 'border-[#10B981]/60 bg-[#10B981]/15 text-[#6EE7B7]'
                            : 'border-[#243042] bg-[#11161F] text-[#94A3B8]'
                        }`}
                      >
                        {b}b
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="text-[#CBD5E1]">Intensidad</span>
                    <span className="font-mono-tabular text-[#6EE7B7]">
                      {stepIntensity.toFixed(1)}× ({(oneBeatSec * (stepBeatsOverride ?? 4)).toFixed(2)}s/ciclo)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.3}
                    max={1.5}
                    step={0.1}
                    value={stepIntensity}
                    onChange={(e) => setStepIntensity(Number(e.target.value))}
                    className="studio-slider !h-4"
                  />
                </label>

                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[#CBD5E1]">
                  <input
                    type="checkbox"
                    checked={stepMirrored}
                    onChange={(e) => setStepMirrored(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#10B981]"
                  />
                  <span>Espejar paso (Izq ↔ Der)</span>
                </label>
              </div>

              {/* 8 Cyclic step cards */}
              <div className="space-y-1.5">
                {DANCE_STEP_PRESETS.map((step) => (
                  <div
                    key={step.id}
                    className="rounded-lg border border-[#243042] bg-[#0D131C] p-2 transition-colors hover:border-[#10B981]/50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: step.accentColor }}
                        />
                        <span className="text-xs font-semibold text-[#F1F5F9]">
                          {step.name}
                        </span>
                      </span>
                      <span className="font-mono-tabular rounded bg-[#18202C] px-1.5 py-0.5 text-[9px] text-[#CBD5E1]">
                        {stepBeatsOverride ?? step.defaultBeatsPerCycle} beats
                      </span>
                    </div>
                    <p className="mt-1 text-[10.5px] leading-snug text-[#94A3B8]">
                      {step.description}
                    </p>
                    <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        data-testid={`apply-step-${step.id}`}
                        disabled={!activePerformerId}
                        onClick={() => handleApplyStep(step.id, false)}
                        className="cursor-pointer rounded border border-[#10B981]/50 bg-[#10B981]/12 py-1 text-[10.5px] font-medium text-[#6EE7B7] transition-colors hover:border-[#10B981] hover:bg-[#10B981]/20 disabled:opacity-40"
                      >
                        Aplicar
                      </button>
                      <button
                        type="button"
                        data-testid={`apply-step-all-${step.id}`}
                        onClick={() => handleApplyStep(step.id, true)}
                        className="cursor-pointer rounded border border-[#243042] bg-[#18202C] py-1 text-[10.5px] font-medium text-[#CBD5E1] transition-colors hover:border-[#22D3EE]/60 hover:text-[#67E8F9]"
                      >
                        A todos
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {rightTab === 'body' && (
            <div className="space-y-3">
              <div className="rounded-lg border border-[#243042] bg-[#0D131C] p-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                    Ajuste de Cuerpo y Giro
                  </h2>
                  {activePerformer && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#243042] bg-[#18202C] px-2 py-0.5 text-[10px] font-medium text-[#F1F5F9]">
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
                            min={-Math.min(
                              1800,
                              Math.max(360, Math.ceil(Math.abs(activePose.rootYawDeg) / 360) * 360),
                            )}
                            max={Math.min(
                              1800,
                              Math.max(360, Math.ceil(Math.abs(activePose.rootYawDeg) / 360) * 360),
                            )}
                            step={1}
                            unit="°"
                            onStartBatch={beginHistoryBatch}
                            onEndBatch={endHistoryBatch}
                            onChange={(val) =>
                              updateBodyField((p) => ({
                                ...p,
                                rootYawDeg: val,
                                presetName: undefined,
                              }))
                            }
                          />
                        </div>
                        <button
                          type="button"
                          title="Restablecer giro a 0°"
                          aria-label="Restablecer giro a 0°"
                          onClick={() => {
                            if (!activePerformerId || !activePose) return;
                            syncSnapPlayhead();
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
            </div>
          )}
        </div>
      </aside>
    </main>
  );
}
