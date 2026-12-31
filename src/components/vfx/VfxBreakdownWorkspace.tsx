import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  Film,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Unlock,
} from 'lucide-react';
import {
  DEFAULT_SAFE_ZONE_HUD_SPEC,
  DEFAULT_VFX_MOTION_PATH,
  createDefaultVfxInputs,
  estimateProxyRenderStats,
  generateAllVfxArtifacts,
  generateBeatMap,
  generatePassesManifest,
  runDeterministicProxyQaAudit,
} from '../../engine/index.ts';
import { validateVfxPipeline } from '../../validator/index.ts';
import { renderQaContactSheetToCanvas } from '../../canvas/renderVfxBreakdownFrame.ts';
import { exportVfxBreakdownVideo } from '../../canvas/vfxVideoExporter.ts';
import { useChoreoStore } from '../../store/useChoreoStore.ts';
import { VfxBreakdownPreviewPanel } from './VfxBreakdownPreviewPanel.tsx';
import type {
  ChoreographySourceKind,
  NeutralIntroPose,
  PipelineMode,
  RenderProfile,
  VfxOrchestratorInputs,
} from '../../types/vfxBreakdown.ts';

type OrchestratorTab = 'phase1_inputs' | 'phase2_artifacts' | 'phase3_qa';

function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadBlobFile(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function VfxBreakdownWorkspace() {
  const project = useChoreoStore((s) => s.project);

  const [inputs, setInputs] = useState<VfxOrchestratorInputs>(() => createDefaultVfxInputs(project));
  const [activeTab, setActiveTab] = useState<OrchestratorTab>('phase1_inputs');
  const [selectedArtifactId, setSelectedArtifactId] = useState<string>('beat-map-json');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Strict HITL Gate state (Section 3 & 4 of System Prompt v2.0)
  const [hitl1Approved, setHitl1Approved] = useState(false);
  const [hitl2Approved, setHitl2Approved] = useState(false);

  // Live preview state
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [previewProfile, setPreviewProfile] = useState<RenderProfile>('draft_proxy');

  // Browser 9:16 video export state
  const [exportingProfile, setExportingProfile] = useState<RenderProfile | null>(null);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStatusMsg, setExportStatusMsg] = useState<string | null>(null);

  const contactSheetRef = useRef<HTMLCanvasElement>(null);

  // Pure deterministic contracts
  const beatMap = useMemo(() => generateBeatMap(inputs), [inputs]);
  const manifest = useMemo(() => generatePassesManifest(inputs, beatMap), [inputs, beatMap]);
  const renderEstimate = useMemo(
    () => estimateProxyRenderStats(beatMap, manifest),
    [beatMap, manifest],
  );
  const validation = useMemo(
    () => validateVfxPipeline(inputs, beatMap, manifest, DEFAULT_SAFE_ZONE_HUD_SPEC),
    [inputs, beatMap, manifest],
  );
  const qaReport = useMemo(
    () =>
      runDeterministicProxyQaAudit(
        beatMap,
        manifest,
        hitl2Approved ? 'master' : 'draft_proxy',
        DEFAULT_SAFE_ZONE_HUD_SPEC,
      ),
    [beatMap, manifest, hitl2Approved],
  );
  const artifacts = useMemo(
    () => generateAllVfxArtifacts(inputs, beatMap, manifest, qaReport, DEFAULT_SAFE_ZONE_HUD_SPEC),
    [inputs, beatMap, manifest, qaReport],
  );

  const selectedArtifact =
    artifacts.find((a) => a.id === selectedArtifactId) ?? artifacts[0];

  // Reset HITL approvals whenever critical pipeline inputs mutate
  const updateInputs = (updater: (prev: VfxOrchestratorInputs) => VfxOrchestratorInputs) => {
    setInputs(updater);
    setHitl1Approved(false);
    setHitl2Approved(false);
    setPreviewProfile('draft_proxy');
  };

  // Keep playhead within valid beatMap duration
  useEffect(() => {
    if (currentTimeSec > beatMap.duration_sec) {
      setCurrentTimeSec(0);
    }
  }, [beatMap.duration_sec, currentTimeSec]);

  // Render live QA Contact Sheet whenever Phase 3 tab is visible
  useEffect(() => {
    if (activeTab !== 'phase3_qa' || !hitl1Approved) return;
    const canvas = contactSheetRef.current;
    if (!canvas) return;
    renderQaContactSheetToCanvas(canvas, beatMap, inputs);
  }, [activeTab, hitl1Approved, beatMap, inputs]);

  const handleSyncFromStageCraft = () => {
    updateInputs(() => createDefaultVfxInputs(project));
    setCurrentTimeSec(0);
  };

  const handleCopyArtifact = async (id: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      // Clipboard fallback ignored if blocked
    }
  };

  const handleDownloadAllBundle = () => {
    const bundle = {
      orchestrator: 'VFX Breakdown Choreographic Pipeline v2.0 (9:16)',
      generatedAt: new Date().toISOString(),
      hitl1Approved,
      hitl2Approved,
      inputs,
      artifacts: artifacts.map((a) => ({
        filename: a.filename,
        agent: a.agent,
        language: a.language,
        content: a.content,
      })),
    };
    downloadTextFile('vfx_breakdown_9x16_pipeline_bundle.json', JSON.stringify(bundle, null, 2));
  };

  const handleDownloadContactSheet = () => {
    const canvas = contactSheetRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (blob) downloadBlobFile('qa_contact_sheet.png', blob);
    }, 'image/png');
  };

  const handleExportVideo = async (profile: RenderProfile) => {
    if (exportingProfile) return;
    setExportingProfile(profile);
    setExportProgress(0);
    setExportStatusMsg(
      profile === 'draft_proxy'
        ? 'Renderizando Draft Proxy 540×960 @ 15fps...'
        : `Renderizando Master 1080×1920 @ ${beatMap.fps}fps...`,
    );
    try {
      const res = await exportVfxBreakdownVideo(
        beatMap,
        inputs,
        profile,
        true,
        false,
        (pct) => setExportProgress(pct),
      );
      downloadBlobFile(res.fileName, res.blob);
      setExportStatusMsg(`Exportado: ${res.fileName} (${res.width}×${res.height} @ ${res.fps}fps)`);
    } catch (err) {
      setExportStatusMsg(err instanceof Error ? err.message : 'Error al exportar video 9:16.');
    } finally {
      setExportingProfile(null);
    }
  };

  const TABS: ReadonlyArray<{ id: OrchestratorTab; label: string; badge: string; locked: boolean }> = [
    {
      id: 'phase1_inputs',
      label: 'Fase 1: Inputs & Beat Map',
      badge: hitl1Approved ? 'HITL 1 OK' : 'HITL 1',
      locked: false,
    },
    {
      id: 'phase2_artifacts',
      label: 'Fase 2: Agentes 2–4',
      badge: `${artifacts.length} archivos`,
      locked: !hitl1Approved,
    },
    {
      id: 'phase3_qa',
      label: 'Fase 3: QA & Master',
      badge: hitl2Approved ? 'MASTER OK' : qaReport.status,
      locked: !hitl1Approved,
    },
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const nextIdx =
        e.key === 'ArrowRight' ? (idx + 1) % TABS.length : (idx - 1 + TABS.length) % TABS.length;
      setActiveTab(TABS[nextIdx].id);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#0A0D12] lg:flex-row">
      {/* Left Orchestrator Workspace */}
      <section
        aria-label="Orquestador VFX Breakdown Coreográfico 9:16"
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      >
        {/* Header banner */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#243042] bg-[#11161F] px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-md border border-[#FF8C24]/50 bg-[#FF8C24]/15 text-[#FFF3C4]">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-[#F1F5F9]">
                Orquestador VFX Breakdown Coreográfico (9:16) · v2.0
              </h1>
              <p className="text-[11px] text-[#94A3B8]">
                Pixel-Locked Oner · 01 RIG → {inputs.includeFinalPass ? '10 FINAL' : '09 TEXTURES'} · Proxy antes de Master · Compuertas HITL 1 y 2
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                validation.ok
                  ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#6EE7B7]'
                  : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
              }`}
            >
              {validation.ok ? (
                <>
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  Invariantes OK
                </>
              ) : (
                <>
                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                  {validation.issues.filter((i) => i.severity === 'error').length} errores
                </>
              )}
            </span>

            <button
              type="button"
              onClick={handleSyncFromStageCraft}
              className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-2.5 py-1 text-xs font-medium text-[#67E8F9] transition-colors hover:bg-[#22D3EE]/20"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Sincronizar con StageCraft
            </button>
          </div>
        </div>

        {/* Accessible Tabs (Modern Web Guidance: aria-selected shape underline, no dimension shift) */}
        <div
          role="tablist"
          aria-label="Fases del Orquestador VFX"
          className="flex shrink-0 overflow-x-auto border-b border-[#243042] bg-[#0D121B] px-3"
        >
          {TABS.map((tab, idx) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`vfx-tab-${tab.id}`}
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`relative flex shrink-0 cursor-pointer items-center gap-2 px-3.5 py-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#22D3EE] ${
                  selected
                    ? 'text-[#67E8F9] after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-[#22D3EE] after:content-[""]'
                    : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                {tab.locked && <Lock className="h-3 w-3 text-[#F59E0B]" aria-hidden="true" />}
                <span>{tab.label}</span>
                <span className="rounded bg-[#18202C] px-1.5 py-0.5 font-mono-tabular text-[10px] text-[#CBD5E1]">
                  {tab.badge}
                </span>
              </button>
            );
          })}
        </div>

        {/* Tab Panels */}
        <div className="studio-scroll min-h-0 flex-1 overflow-y-auto p-4">
          {/* TAB 1: PHASE 1 INPUTS + BEAT MAP + HITL GATE 1 */}
          {activeTab === 'phase1_inputs' && (
            <div role="tabpanel" aria-labelledby="vfx-tab-phase1_inputs" className="space-y-4">
              {/* 5 Validated Inputs Grid */}
              <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                {/* 1. SUBJECT_AND_WARDROBE */}
                <div className="rounded-lg border border-[#243042] bg-[#11161F] p-3.5">
                  <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#22D3EE]">
                    1. SUBJECT_AND_WARDROBE
                  </h2>
                  <div className="space-y-2 text-xs">
                    <label className="block">
                      <span className="text-[11px] text-[#94A3B8]">Personaje / Silueta</span>
                      <input
                        type="text"
                        value={inputs.subjectAndWardrobe.character}
                        onChange={(e) =>
                          updateInputs((prev) => ({
                            ...prev,
                            subjectAndWardrobe: { ...prev.subjectAndWardrobe, character: e.target.value },
                          }))
                        }
                        className="mt-1 w-full rounded border border-[#243042] bg-[#0D131C] px-2.5 py-1.5 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-[#94A3B8]">Prendas con simulación física secundaria</span>
                      <input
                        type="text"
                        value={inputs.subjectAndWardrobe.secondarySimGarments}
                        onChange={(e) =>
                          updateInputs((prev) => ({
                            ...prev,
                            subjectAndWardrobe: {
                              ...prev.subjectAndWardrobe,
                              secondarySimGarments: e.target.value,
                            },
                          }))
                        }
                        className="mt-1 w-full rounded border border-[#243042] bg-[#0D131C] px-2.5 py-1.5 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="text-[11px] text-[#94A3B8]">Calzado / Contacto</span>
                        <input
                          type="text"
                          value={inputs.subjectAndWardrobe.footwearAndContact}
                          onChange={(e) =>
                            updateInputs((prev) => ({
                              ...prev,
                              subjectAndWardrobe: {
                                ...prev.subjectAndWardrobe,
                                footwearAndContact: e.target.value,
                              },
                            }))
                          }
                          className="mt-1 w-full rounded border border-[#243042] bg-[#0D131C] px-2 py-1.5 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[11px] text-[#94A3B8]">Pose técnica inicial</span>
                        <select
                          value={inputs.subjectAndWardrobe.neutralIntroPose}
                          onChange={(e) =>
                            updateInputs((prev) => ({
                              ...prev,
                              subjectAndWardrobe: {
                                ...prev.subjectAndWardrobe,
                                neutralIntroPose: e.target.value as NeutralIntroPose,
                              },
                            }))
                          }
                          className="mt-1 w-full rounded border border-[#243042] bg-[#0D131C] px-2 py-1.5 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
                        >
                          <option value="A-pose">A-pose (1.5–2.0s)</option>
                          <option value="T-pose">T-pose (1.5–2.0s)</option>
                        </select>
                      </label>
                    </div>
                  </div>
                </div>

                {/* 2. CHOREOGRAPHY_SOURCE + 4. AUDIO_TRACK */}
                <div className="rounded-lg border border-[#243042] bg-[#11161F] p-3.5">
                  <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#22D3EE]">
                    2. CHOREOGRAPHY_SOURCE & 4. AUDIO_TRACK
                  </h2>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <label className="col-span-2 block">
                      <span className="text-[11px] text-[#94A3B8]">Fuente de movimiento</span>
                      <select
                        value={inputs.choreographySource.sourceKind}
                        onChange={(e) =>
                          updateInputs((prev) => ({
                            ...prev,
                            choreographySource: {
                              ...prev.choreographySource,
                              sourceKind: e.target.value as ChoreographySourceKind,
                            },
                          }))
                        }
                        className="mt-1 w-full rounded border border-[#243042] bg-[#0D131C] px-2 py-1.5 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
                      >
                        <option value="procedural_stagecraft">Keyframing Procedural (StageCraft Sync)</option>
                        <option value="mixamo_fbx">Mixamo Mocap (.fbx)</option>
                        <option value="rokoko_bvh">Rokoko Studio (.bvh)</option>
                        <option value="video_pose_estimation">Video Referencia (Pose Estimation)</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-[#94A3B8]">FPS Master</span>
                      <select
                        value={inputs.choreographySource.fps}
                        onChange={(e) =>
                          updateInputs((prev) => ({
                            ...prev,
                            choreographySource: {
                              ...prev.choreographySource,
                              fps: Number(e.target.value) as 30 | 60,
                            },
                          }))
                        }
                        className="mt-1 w-full rounded border border-[#243042] bg-[#0D131C] px-2 py-1.5 font-mono-tabular text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
                      >
                        <option value={30}>30 fps</option>
                        <option value={60}>60 fps</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-[#94A3B8]">Duración objetivo (s)</span>
                      <input
                        type="number"
                        min={12}
                        max={24}
                        step={0.5}
                        value={inputs.choreographySource.durationSec}
                        onChange={(e) =>
                          updateInputs((prev) => ({
                            ...prev,
                            choreographySource: {
                              ...prev.choreographySource,
                              durationSec: Math.max(12, Math.min(24, Number(e.target.value) || 16)),
                            },
                          }))
                        }
                        className="mt-1 w-full rounded border border-[#243042] bg-[#0D131C] px-2 py-1.5 font-mono-tabular text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-[#94A3B8]">Audio BPM</span>
                      <input
                        type="number"
                        min={60}
                        max={200}
                        value={inputs.audioTrack.bpm}
                        onChange={(e) =>
                          updateInputs((prev) => ({
                            ...prev,
                            audioTrack: {
                              ...prev.audioTrack,
                              bpm: Math.max(60, Math.min(200, Number(e.target.value) || 120)),
                            },
                          }))
                        }
                        className="mt-1 w-full rounded border border-[#243042] bg-[#0D131C] px-2 py-1.5 font-mono-tabular text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-[#94A3B8]">Clímax vocal/inst. (s)</span>
                      <input
                        type="number"
                        min={8}
                        max={23}
                        step={0.1}
                        value={inputs.audioTrack.climaxSec}
                        onChange={(e) =>
                          updateInputs((prev) => ({
                            ...prev,
                            audioTrack: {
                              ...prev.audioTrack,
                              climaxSec: Number(e.target.value) || 13,
                            },
                          }))
                        }
                        className="mt-1 w-full rounded border border-[#243042] bg-[#0D131C] px-2 py-1.5 font-mono-tabular text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
                      />
                    </label>
                  </div>
                </div>

                {/* 3. ENVIRONMENT_AND_FLOOR */}
                <div className="rounded-lg border border-[#243042] bg-[#11161F] p-3.5">
                  <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#22D3EE]">
                    3. ENVIRONMENT_AND_FLOOR
                  </h2>
                  <div className="space-y-2 text-xs">
                    <label className="block">
                      <span className="text-[11px] text-[#94A3B8]">Entorno 3D</span>
                      <input
                        type="text"
                        value={inputs.environmentAndFloor.environment}
                        onChange={(e) =>
                          updateInputs((prev) => ({
                            ...prev,
                            environmentAndFloor: { ...prev.environmentAndFloor, environment: e.target.value },
                          }))
                        }
                        className="mt-1 w-full rounded border border-[#243042] bg-[#0D131C] px-2.5 py-1.5 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-[#94A3B8]">Suelo reflectante / interactivo</span>
                      <input
                        type="text"
                        value={inputs.environmentAndFloor.floorProperty}
                        onChange={(e) =>
                          updateInputs((prev) => ({
                            ...prev,
                            environmentAndFloor: {
                              ...prev.environmentAndFloor,
                              floorProperty: e.target.value,
                            },
                          }))
                        }
                        className="mt-1 w-full rounded border border-[#243042] bg-[#0D131C] px-2.5 py-1.5 text-xs text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none"
                      />
                    </label>
                  </div>
                </div>

                {/* 5. PIPELINE_MODE (Strict single choice) */}
                <div className="rounded-lg border border-[#243042] bg-[#11161F] p-3.5">
                  <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#22D3EE]">
                    5. PIPELINE_MODE (Exclusivo · Sin mezclar)
                  </h2>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {(
                      [
                        {
                          mode: 'MODE_3D_PURE' as PipelineMode,
                          title: 'MODE_3D_PURE',
                          desc: 'Blender Headless (bpy) + Compositor/FFmpeg (100% determinista).',
                        },
                        {
                          mode: 'MODE_HYBRID_AI' as PipelineMode,
                          title: 'MODE_HYBRID_AI',
                          desc: 'Pases 3D + ComfyUI Depth/Normal/OpenPose + AUX_SUBJECT_ALPHA.',
                        },
                      ] as const
                    ).map((opt) => {
                      const active = inputs.pipelineMode === opt.mode;
                      return (
                        <button
                          key={opt.mode}
                          type="button"
                          aria-pressed={active}
                          onClick={() => updateInputs((prev) => ({ ...prev, pipelineMode: opt.mode }))}
                          className={`cursor-pointer rounded-md border p-2.5 text-left transition-colors ${
                            active
                              ? 'border-[#22D3EE] bg-[#22D3EE]/12 text-[#F1F5F9]'
                              : 'border-[#243042] bg-[#0D131C] text-[#94A3B8] hover:border-[#334155]'
                          }`}
                        >
                          <div className="font-mono-tabular text-xs font-semibold">{opt.title}</div>
                          <div className="mt-1 text-[11px] leading-snug text-[#CBD5E1]">{opt.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                  <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-xs text-[#CBD5E1]">
                    <input
                      type="checkbox"
                      checked={inputs.includeFinalPass}
                      onChange={(e) =>
                        updateInputs((prev) => ({ ...prev, includeFinalPass: e.target.checked }))
                      }
                      className="h-3.5 w-3.5 rounded border-[#334155] accent-[#22D3EE]"
                    />
                    Incluir fase opcional <code className="font-mono-tabular text-[#67E8F9]">10_FINAL</code> (volumétricos, partículas y color grading)
                  </label>
                </div>
              </div>

              {/* Agent 1 Output Table: 01_beat_map.json */}
              <div className="rounded-lg border border-[#243042] bg-[#11161F] p-3.5">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-[#F1F5F9]">
                      Agente 1 — Contrato <code className="font-mono-tabular text-[#67E8F9]">01_beat_map.json</code>
                    </h2>
                    <p className="text-[11px] text-[#94A3B8]">
                      Haz clic en cualquier fase para saltar al frame exacto de transición en el Preview 9:16.
                    </p>
                  </div>
                  <span className="font-mono-tabular text-[11px] text-[#CBD5E1]">
                    {beatMap.total_frames} frames · {beatMap.duration_sec}s @ {beatMap.fps}fps · {beatMap.bpm} BPM
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#243042] text-[10px] uppercase tracking-wider text-[#94A3B8]">
                        <th className="py-1.5 pr-2">Fase</th>
                        <th className="py-1.5 pr-2">HUD</th>
                        <th className="py-1.5 pr-2">Frames</th>
                        <th className="py-1.5 pr-2">Duración</th>
                        <th className="py-1.5 pr-2">Transición SDF</th>
                        <th className="py-1.5">Scrim</th>
                      </tr>
                    </thead>
                    <tbody>
                      {beatMap.phases.map((phase) => (
                        <tr
                          key={phase.phase_id}
                          onClick={() =>
                            setCurrentTimeSec(
                              Number(
                                (
                                  (phase.start_frame + Math.floor(phase.transition_duration_frames / 2)) /
                                  beatMap.fps
                                ).toFixed(4),
                              ),
                            )
                          }
                          className="cursor-pointer border-b border-[#1A2434] transition-colors hover:bg-[#18202C]"
                        >
                          <td className="py-1.5 pr-2 font-mono-tabular font-semibold text-[#67E8F9]">
                            {phase.phase_id}
                          </td>
                          <td className="py-1.5 pr-2 text-[#F1F5F9]">
                            {phase.label}{' '}
                            <span className="text-[11px] text-[#94A3B8]">· {phase.subtitle}</span>
                          </td>
                          <td className="py-1.5 pr-2 font-mono-tabular text-[#CBD5E1]">
                            {phase.start_frame}–{phase.end_frame}
                          </td>
                          <td className="py-1.5 pr-2 font-mono-tabular text-[#CBD5E1]">
                            {phase.duration_sec.toFixed(2)}s
                          </td>
                          <td className="py-1.5 pr-2 font-mono-tabular text-[11px] text-[#FDE68A]">
                            {phase.transition_type}
                            {phase.transition_duration_frames > 0
                              ? ` (${phase.transition_duration_frames}f)`
                              : ''}
                          </td>
                          <td className="py-1.5 text-[11px]">
                            {phase.is_bright_phase ? (
                              <span className="rounded bg-[#F59E0B]/15 px-1.5 py-0.5 text-[#FDE68A]">
                                Reforzado
                              </span>
                            ) : (
                              <span className="text-[#94A3B8]">Base 45%</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* HITL GATE 1 CARD */}
              <div className="rounded-lg border border-[#F59E0B]/50 bg-[#F59E0B]/8 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#FDE68A]">
                      <ShieldAlert className="h-4 w-4 text-[#F59E0B]" aria-hidden="true" />
                      Compuerta HITL 1 — Aprobación de Previsualización Proxy (540×960 @ 15fps)
                    </div>
                    <p className="max-w-2xl text-xs text-[#CBD5E1]">
                      Según la Regla 4 (Proxy antes de Master), audita la tabla de{' '}
                      <code className="font-mono-tabular text-[#67E8F9]">01_beat_map.json</code> y el
                      presupuesto de render Proxy antes de desbloquear los scripts de Agentes 2–5.
                    </p>
                    <div className="mt-2 flex flex-wrap gap-3 font-mono-tabular text-[11px] text-[#F1F5F9]">
                      <span className="rounded bg-[#0D131C] px-2 py-1">
                        Proxy: {renderEstimate.proxyResolution} @ {renderEstimate.proxyFps}fps (
                        {renderEstimate.proxyFrames}f · ~{renderEstimate.proxyEstimatedMinutes} min · ~
                        {renderEstimate.proxyEstimatedDiskMb} MB)
                      </span>
                      <span className="rounded bg-[#0D131C] px-2 py-1 text-[#94A3B8]">
                        Master diferido: {renderEstimate.masterResolution} @ {renderEstimate.masterFps}fps (
                        {renderEstimate.masterFrames}f · ~{renderEstimate.masterEstimatedMinutes} min · ~
                        {renderEstimate.masterEstimatedDiskGb} GB)
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid="hitl1-approve-btn"
                    disabled={!validation.ok}
                    onClick={() => {
                      setHitl1Approved(true);
                      setActiveTab('phase2_artifacts');
                    }}
                    className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      hitl1Approved
                        ? 'border-[#10B981]/60 bg-[#10B981]/20 text-[#6EE7B7]'
                        : 'border-[#F59E0B] bg-[#F59E0B] text-[#0A0D12] hover:bg-[#FBBF24]'
                    }`}
                  >
                    {hitl1Approved ? (
                      <>
                        <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                        HITL 1 Aprobada (Ver Fase 2)
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Aprobar HITL 1 y Emitir Agentes 2–5
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: PHASE 2 EXECUTABLE ARTIFACTS (GATED BY HITL 1) */}
          {activeTab === 'phase2_artifacts' && (
            <div role="tabpanel" aria-labelledby="vfx-tab-phase2_artifacts" className="space-y-3">
              {!hitl1Approved ? (
                <div className="rounded-lg border border-[#F59E0B]/50 bg-[#11161F] p-6 text-center">
                  <Lock className="mx-auto h-7 w-7 text-[#F59E0B]" aria-hidden="true" />
                  <h2 className="mt-2 text-sm font-semibold text-[#F1F5F9]">
                    Fase 2 bloqueada por Compuerta HITL 1
                  </h2>
                  <p className="mx-auto mt-1 max-w-md text-xs text-[#94A3B8]">
                    Revisa los inputs, la tabla <code className="font-mono-tabular">01_beat_map.json</code> y
                    el presupuesto Proxy en Fase 1 antes de emitir los scripts de render, shaders GLSL y QA.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('phase1_inputs')}
                    className="mt-3 cursor-pointer rounded-md border border-[#22D3EE]/50 bg-[#22D3EE]/12 px-3 py-1.5 text-xs font-medium text-[#67E8F9]"
                  >
                    Volver a Fase 1
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#243042] bg-[#11161F] px-3.5 py-2.5">
                    <div>
                      <h2 className="text-xs font-semibold text-[#F1F5F9]">
                        Contratos y Scripts Ejecutables ({inputs.pipelineMode})
                      </h2>
                      <p className="text-[11px] text-[#94A3B8]">
                        Incluye <code className="font-mono-tabular text-[#67E8F9]">AUX_POSITION_EXR</code>,{' '}
                        <code className="font-mono-tabular text-[#67E8F9]">AUX_SUBJECT_ALPHA</code> y{' '}
                        <code className="font-mono-tabular text-[#67E8F9]">08_DIFFUSE</code> (Flat Unlit + Planar Reflection).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleDownloadAllBundle}
                      className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#10B981]/50 bg-[#10B981]/15 px-3 py-1.5 text-xs font-medium text-[#6EE7B7] hover:bg-[#10B981]/25"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Descargar Bundle JSON Completo
                    </button>
                  </div>

                  {/* Artifact selector pills */}
                  <div className="flex flex-wrap gap-1.5">
                    {artifacts.map((art) => {
                      const active = art.id === selectedArtifact.id;
                      return (
                        <button
                          key={art.id}
                          type="button"
                          onClick={() => setSelectedArtifactId(art.id)}
                          className={`cursor-pointer rounded-md border px-2.5 py-1 font-mono-tabular text-[11px] transition-colors ${
                            active
                              ? 'border-[#22D3EE] bg-[#22D3EE]/15 text-[#67E8F9]'
                              : 'border-[#243042] bg-[#11161F] text-[#CBD5E1] hover:border-[#334155]'
                          }`}
                        >
                          <span className="mr-1.5 text-[10px] text-[#94A3B8]">{art.agent}</span>
                          {art.filename}
                        </button>
                      );
                    })}
                  </div>

                  {/* Active Artifact Code Viewer */}
                  <div className="overflow-hidden rounded-lg border border-[#243042] bg-[#0D131C]">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#243042] bg-[#11161F] px-3.5 py-2">
                      <div>
                        <span className="font-mono-tabular text-xs font-semibold text-[#F1F5F9]">
                          {selectedArtifact.filename}
                        </span>
                        <span className="ml-2 text-[11px] text-[#94A3B8]">
                          {selectedArtifact.description}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyArtifact(selectedArtifact.id, selectedArtifact.content)
                          }
                          className="flex cursor-pointer items-center gap-1 rounded border border-[#243042] bg-[#18202C] px-2 py-1 text-[11px] text-[#CBD5E1] hover:text-[#F1F5F9]"
                        >
                          {copiedId === selectedArtifact.id ? (
                            <>
                              <Check className="h-3 w-3 text-[#10B981]" aria-hidden="true" />
                              Copiado
                            </>
                          ) : (
                            <>
                              <ClipboardCopy className="h-3 w-3" aria-hidden="true" />
                              Copiar
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadTextFile(selectedArtifact.filename, selectedArtifact.content)
                          }
                          className="flex cursor-pointer items-center gap-1 rounded border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-2 py-1 text-[11px] text-[#67E8F9] hover:bg-[#22D3EE]/20"
                        >
                          <Download className="h-3 w-3" aria-hidden="true" />
                          Descargar
                        </button>
                      </div>
                    </div>
                    <pre className="studio-scroll max-h-[420px] overflow-auto p-3.5 font-mono-tabular text-[11px] leading-relaxed text-[#CBD5E1]">
                      <code>{selectedArtifact.content}</code>
                    </pre>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 3: PHASE 3 CLEAN-ROOM QA + CONTACT SHEET + HITL GATE 2 */}
          {activeTab === 'phase3_qa' && (
            <div role="tabpanel" aria-labelledby="vfx-tab-phase3_qa" className="space-y-4">
              {!hitl1Approved ? (
                <div className="rounded-lg border border-[#F59E0B]/50 bg-[#11161F] p-6 text-center">
                  <Lock className="mx-auto h-7 w-7 text-[#F59E0B]" aria-hidden="true" />
                  <h2 className="mt-2 text-sm font-semibold text-[#F1F5F9]">
                    Auditoría Clean-Room bloqueada hasta aprobar Compuerta HITL 1
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('phase1_inputs')}
                    className="mt-3 cursor-pointer rounded-md border border-[#22D3EE]/50 bg-[#22D3EE]/12 px-3 py-1.5 text-xs font-medium text-[#67E8F9]"
                  >
                    Ir a Fase 1
                  </button>
                </div>
              ) : (
                <>
                  {/* QA Summary Cards */}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    <div className="rounded-lg border border-[#243042] bg-[#11161F] p-3">
                      <div className="text-[10px] uppercase tracking-wider text-[#94A3B8]">
                        Agente 5 · Estado QA
                      </div>
                      <div
                        className={`mt-1 flex items-center gap-1.5 font-mono-tabular text-lg font-bold ${
                          qaReport.status === 'PASS' ? 'text-[#10B981]' : 'text-[#EF4444]'
                        }`}
                      >
                        <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                        {qaReport.status}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                        {qaReport.verified_passes} pases auditados · {qaReport.resolution} @ {qaReport.fps}fps
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#243042] bg-[#11161F] p-3">
                      <div className="text-[10px] uppercase tracking-wider text-[#94A3B8]">
                        Pixel-Lock IoU (5 frames)
                      </div>
                      <div className="mt-1 font-mono-tabular text-lg font-bold text-[#67E8F9]">
                        min {qaReport.pixel_lock_check.min_iou.toFixed(4)}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                        Umbral exigido ≥ {qaReport.pixel_lock_check.threshold_iou} · media{' '}
                        {qaReport.pixel_lock_check.mean_iou.toFixed(4)}
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#243042] bg-[#11161F] p-3">
                      <div className="text-[10px] uppercase tracking-wider text-[#94A3B8]">
                        Zona Segura 9:16 (Reels/TikTok)
                      </div>
                      <div className="mt-1 font-mono-tabular text-lg font-bold text-[#6EE7B7]">
                        {qaReport.safe_zone_check.reels_tiktok_overlap_px} px solapamiento
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                        Margen izq {qaReport.safe_zone_check.hud_left_margin_pct}% · Ancla inf{' '}
                        {qaReport.safe_zone_check.hud_bottom_anchor_pct}%
                      </div>
                    </div>
                  </div>

                  {/* Pixel-Lock 5-frame IoU Table */}
                  <div className="rounded-lg border border-[#243042] bg-[#11161F] p-3.5">
                    <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#F1F5F9]">
                      Muestreo Subpíxel{' '}
                      <code className="font-mono-tabular lowercase text-[#67E8F9]">05_qa_report.json</code>
                    </h2>
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#243042] text-[10px] uppercase text-[#94A3B8]">
                          <th className="py-1 pr-2">Muestra</th>
                          <th className="py-1 pr-2">Frame / Tiempo</th>
                          <th className="py-1 pr-2">Comparación Alfa</th>
                          <th className="py-1 pr-2">IoU</th>
                          <th className="py-1">Resultado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {qaReport.pixel_lock_check.samples.map((s) => (
                          <tr key={s.sampleIndex} className="border-b border-[#1A2434]">
                            <td className="py-1.5 pr-2 font-mono-tabular text-[#94A3B8]">#{s.sampleIndex}</td>
                            <td className="py-1.5 pr-2 font-mono-tabular text-[#CBD5E1]">
                              f{s.frame} ({s.timeSec.toFixed(2)}s)
                            </td>
                            <td className="py-1.5 pr-2 font-mono-tabular text-[#F1F5F9]">
                              {s.passComparison}
                            </td>
                            <td className="py-1.5 pr-2 font-mono-tabular text-[#67E8F9]">
                              {s.iou.toFixed(4)}
                            </td>
                            <td className="py-1.5">
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold ${
                                  s.passed
                                    ? 'bg-[#10B981]/15 text-[#6EE7B7]'
                                    : 'bg-[#EF4444]/15 text-[#FCA5A5]'
                                }`}
                              >
                                {s.passed ? 'PASS' : 'FAIL'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Live QA Contact Sheet Canvas */}
                  <div className="rounded-lg border border-[#243042] bg-[#11161F] p-3.5">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#F1F5F9]">
                          Mosaico Visual <code className="font-mono-tabular text-[#67E8F9]">qa_contact_sheet.png</code>
                        </h2>
                        <p className="text-[11px] text-[#94A3B8]">
                          Frame medio de cada transición SDF con overlay real de Reels/TikTok/Shorts para validar 0 letras tapadas.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleDownloadContactSheet}
                        className="flex cursor-pointer items-center gap-1 rounded border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-2.5 py-1 text-xs font-medium text-[#67E8F9] hover:bg-[#22D3EE]/20"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Descargar qa_contact_sheet.png
                      </button>
                    </div>
                    <div className="overflow-x-auto rounded border border-[#243042] bg-[#0A0D12] p-2">
                      <canvas
                        ref={contactSheetRef}
                        className="mx-auto max-w-full rounded"
                        aria-label="Mosaico de control de calidad con Zona Segura de Reels y TikTok"
                      />
                    </div>
                  </div>

                  {/* HITL GATE 2 + MASTER EXPORT */}
                  <div className="rounded-lg border border-[#10B981]/50 bg-[#10B981]/8 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#6EE7B7]">
                          <ShieldCheck className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
                          Compuerta HITL 2 — Aprobación Visual antes de Master (1080×1920)
                        </div>
                        <p className="max-w-2xl text-xs text-[#CBD5E1]">
                          Solo habilita el render Master cuando <code className="font-mono-tabular">05_qa_report.json == PASS</code>{' '}
                          y confirmes visualmente en el mosaico superior que las transiciones y el HUD 9:16 están despejados.
                        </p>
                      </div>

                      <button
                        type="button"
                        data-testid="hitl2-approve-btn"
                        disabled={qaReport.status !== 'PASS'}
                        onClick={() => {
                          setHitl2Approved((prev) => {
                            const next = !prev;
                            setPreviewProfile(next ? 'master' : 'draft_proxy');
                            return next;
                          });
                        }}
                        className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-3.5 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                          hitl2Approved
                            ? 'border-[#10B981] bg-[#10B981] text-[#05100B]'
                            : 'border-[#10B981]/70 bg-[#10B981]/15 text-[#6EE7B7] hover:bg-[#10B981]/25'
                        }`}
                      >
                        {hitl2Approved ? (
                          <>
                            <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                            HITL 2 Aprobada (Master Desbloqueado)
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Aprobar HITL 2 y Habilitar Master 1080×1920
                          </>
                        )}
                      </button>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#10B981]/25 pt-3">
                      <button
                        type="button"
                        disabled={exportingProfile !== null}
                        onClick={() => handleExportVideo('draft_proxy')}
                        className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#F59E0B]/60 bg-[#F59E0B]/15 px-3 py-1.5 text-xs font-medium text-[#FDE68A] hover:bg-[#F59E0B]/25 disabled:opacity-40"
                      >
                        <Film className="h-3.5 w-3.5" aria-hidden="true" />
                        Exportar Video Proxy (540×960 · 15fps)
                      </button>

                      <button
                        type="button"
                        disabled={!hitl2Approved || exportingProfile !== null}
                        title={
                          hitl2Approved
                            ? 'Exportar Master 1080×1920'
                            : 'Bloqueado hasta aprobar Compuerta HITL 2'
                        }
                        onClick={() => handleExportVideo('master')}
                        className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#10B981]/70 bg-[#10B981]/20 px-3 py-1.5 text-xs font-semibold text-[#6EE7B7] hover:bg-[#10B981]/30 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Film className="h-3.5 w-3.5" aria-hidden="true" />
                        Exportar Master 1080×1920 ({beatMap.fps}fps)
                      </button>

                      {exportStatusMsg && (
                        <span className="font-mono-tabular text-[11px] text-[#CBD5E1]">
                          {exportStatusMsg}
                          {exportingProfile ? ` (${Math.round(exportProgress * 100)}%)` : ''}
                        </span>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Right Live 9:16 Vertical Viewport */}
      <VfxBreakdownPreviewPanel
        beatMap={beatMap}
        inputs={inputs}
        currentTimeSec={currentTimeSec}
        onChangeTimeSec={setCurrentTimeSec}
        previewProfile={previewProfile}
        onChangePreviewProfile={setPreviewProfile}
        onChangeMotionPath={(nextMotionPath) =>
          setInputs((prev) => ({ ...prev, motionPath: nextMotionPath }))
        }
        onResetMotionPath={() =>
          setInputs((prev) => ({
            ...prev,
            motionPath: {
              startNorm: { ...DEFAULT_VFX_MOTION_PATH.startNorm },
              endNorm: { ...DEFAULT_VFX_MOTION_PATH.endNorm },
              controlNorm: { ...DEFAULT_VFX_MOTION_PATH.controlNorm },
              easing: DEFAULT_VFX_MOTION_PATH.easing,
            },
          }))
        }
        hitl2Approved={hitl2Approved}
      />
    </div>
  );
}
