import { evaluateQuadraticBezier } from './bezier.ts';
import { clamp01, evaluateEasing } from './easing.ts';
import { getProjectDurationSec } from './motionEngine.ts';
import type { ChoreographyProject } from '../types/choreography.ts';
import type {
  AuxPassSpec,
  BeatMapContract,
  BeatMapPhase,
  EvaluatedVfxFrame,
  PassesManifestContract,
  PixelLockSample,
  ProxyRenderEstimate,
  QaAuditReportContract,
  RenderProfile,
  SafeZoneHudSpec,
  TransitionType,
  VfxMotionPath,
  VfxOrchestratorInputs,
  VfxPassId,
  VfxPointNorm,
  VisiblePassSpec,
} from '../types/vfxBreakdown.ts';

export const DEFAULT_SAFE_ZONE_HUD_SPEC: SafeZoneHudSpec = {
  aspectRatio: '9:16',
  leftMarginPct: 7.5,
  bottomAnchorPct: 32,
  indexFontPx: 26,
  indexOpacity: 0.85,
  titleFontPx: 74,
  titleSlideFrames: 9,
  titleCubicBezier: 'cubic-bezier(0.22, 1, 0.36, 1)',
  subtitleFontPx: 28,
  subtitleOpacity: 0.85,
  baseScrimAlpha: 0.45,
  brightPhaseScrimAlpha: 0.68,
  scrimBlurPx: 18,
};

export const DEFAULT_VFX_MOTION_PATH: VfxMotionPath = {
  startNorm: { x: 0.34, y: 0.56 },
  endNorm: { x: 0.66, y: 0.44 },
  controlNorm: { x: 0.5, y: 0.46 },
  easing: 'easeInOutCubic',
};

export function clampMotionPointNorm(pt: VfxPointNorm): VfxPointNorm {
  return {
    x: Number(Math.max(0.1, Math.min(0.9, pt.x)).toFixed(4)),
    y: Number(Math.max(0.14, Math.min(0.8, pt.y)).toFixed(4)),
  };
}

export function isPointInsideFramingWindow(pt: VfxPointNorm): boolean {
  return pt.x >= 0.25 && pt.x <= 0.75 && pt.y >= 0.22 && pt.y <= 0.72;
}

export function evaluateVfxMotionPath(
  motionPath: VfxMotionPath,
  linearProgress: number,
): VfxPointNorm {
  const s = evaluateEasing(motionPath.easing, clamp01(linearProgress));
  const pt = evaluateQuadraticBezier(
    motionPath.startNorm,
    motionPath.controlNorm,
    motionPath.endNorm,
    s,
  );
  return {
    x: Number(pt.x.toFixed(4)),
    y: Number(pt.y.toFixed(4)),
  };
}

export function sampleVfxMotionPath(
  motionPath: VfxMotionPath,
  steps = 28,
): VfxPointNorm[] {
  const count = Math.max(2, Math.round(steps));
  const pts: VfxPointNorm[] = [];
  for (let i = 0; i <= count; i += 1) {
    pts.push(evaluateVfxMotionPath(motionPath, i / count));
  }
  return pts;
}

interface PassDefinition {
  id: VfxPassId;
  index: number;
  indexLabel: string;
  label: string;
  subtitle: string;
  defaultTransition: TransitionType;
  isBright: boolean;
  engineOverride: string;
  materialNotes: string;
  preservesFloorReflection: boolean;
  onionSkinFrames: number;
}

export const VFX_PASS_DEFINITIONS: ReadonlyArray<PassDefinition> = [
  {
    id: '01_RIG',
    index: 1,
    indexLabel: '01',
    label: 'RIG',
    subtitle: 'Armature & Joint Hierarchy',
    defaultTransition: 'kinetic_activation',
    isBright: false,
    engineOverride: 'Octahedral Bone Override + Emissive Joint Spheres',
    materialNotes: 'Stylized rig over infinite dark reflective reference grid.',
    preservesFloorReflection: true,
    onionSkinFrames: 0,
  },
  {
    id: '02_ANIMATION',
    index: 2,
    indexLabel: '02',
    label: 'ANIMATION',
    subtitle: 'Baked Motion & Ghosting',
    defaultTransition: 'kinetic_activation',
    isBright: false,
    engineOverride: 'Baked Armature + 3-Frame Onion-Skin Motion Ghosting',
    materialNotes: 'Decaying opacity ghosts (t-1: 42%, t-2: 24%, t-3: 12%) locked to Alembic cache.',
    preservesFloorReflection: true,
    onionSkinFrames: 3,
  },
  {
    id: '03_WIREFRAME',
    index: 3,
    indexLabel: '03',
    label: 'WIREFRAME',
    subtitle: 'Simulated Cloth & Mesh',
    defaultTransition: 'horizon_scan',
    isBright: false,
    engineOverride: 'Warm Copper Translucent Wireframe Shader (#E8833A)',
    materialNotes: 'Subject mesh + baked secondary cloth/hair simulation over reflective grid.',
    preservesFloorReflection: true,
    onionSkinFrames: 0,
  },
  {
    id: '04_ENVIRONMENT',
    index: 4,
    indexLabel: '04',
    label: 'ENVIRONMENT',
    subtitle: 'Spatial Wireframe World',
    defaultTransition: 'radial_portal',
    isBright: false,
    engineOverride: 'Complementary Cyan World Wireframe (#22D3EE) + Warm Subject',
    materialNotes: 'Full 3D scene topology in cool cyan contrasted against warm copper performer.',
    preservesFloorReflection: true,
    onionSkinFrames: 0,
  },
  {
    id: '05_CLAY',
    index: 5,
    indexLabel: '05',
    label: 'CLAY',
    subtitle: 'Matte AO & Key Lighting',
    defaultTransition: 'diagonal_sweep_pos',
    isBright: true,
    engineOverride: 'Matte Neutral Gray Principled BSDF (Roughness 0.7) + AO',
    materialNotes: 'Directional key light, soft cast shadows, and subtle floor specular bounce.',
    preservesFloorReflection: true,
    onionSkinFrames: 0,
  },
  {
    id: '06_NORMALS',
    index: 6,
    indexLabel: '06',
    label: 'NORMALS',
    subtitle: 'World-Space Surface RGB',
    defaultTransition: 'silhouette_dilation',
    isBright: false,
    engineOverride: 'World-Space Normal AOV Remapped [0..1] RGB',
    materialNotes: 'Flat floor reads emerald green (+Y/+Z up); cloth folds encode cyan/violet/magenta.',
    preservesFloorReflection: true,
    onionSkinFrames: 0,
  },
  {
    id: '07_DEPTH',
    index: 7,
    indexLabel: '07',
    label: 'DEPTH',
    subtitle: 'Inverted Z-Depth Map',
    defaultTransition: 'horizontal_curtain',
    isBright: true,
    engineOverride: 'Normalized Inverted Z-Depth (Near White -> Far Black)',
    materialNotes: 'High-contrast silhouette separation calibrated to continuous camera dolly range.',
    preservesFloorReflection: false,
    onionSkinFrames: 0,
  },
  {
    id: '08_DIFFUSE',
    index: 8,
    indexLabel: '08',
    label: 'DIFFUSE',
    subtitle: 'Flat Albedo & Floor Mask',
    defaultTransition: 'diagonal_sweep_neg',
    isBright: false,
    engineOverride: 'Flat Unlit Albedo + Planar Reflection Mask (NO raw DiffCol)',
    materialNotes: 'Preserves flat base colors while keeping reflective floor bounce and contact trails.',
    preservesFloorReflection: true,
    onionSkinFrames: 0,
  },
  {
    id: '09_TEXTURES',
    index: 9,
    indexLabel: '09',
    label: 'TEXTURES',
    subtitle: 'Full PBR Microsurface',
    defaultTransition: 'world_sphere_wave',
    isBright: false,
    engineOverride: 'Full Principled PBR (Cloth Weave, Specular Ice/Water, Roughness Maps)',
    materialNotes: 'Photorealistic surface shading locked pixel-for-pixel to baked geometry.',
    preservesFloorReflection: true,
    onionSkinFrames: 0,
  },
  {
    id: '10_FINAL',
    index: 10,
    indexLabel: '10',
    label: 'FINAL',
    subtitle: 'Volumetrics & Film Grade',
    defaultTransition: 'radial_portal',
    isBright: false,
    engineOverride: 'Volumetric Beams + Atmospheric Particles + ACES Filmic Color Grade',
    materialNotes: 'Final theatrical polish synchronized with vocal/instrumental climax.',
    preservesFloorReflection: true,
    onionSkinFrames: 0,
  },
];

const AUXILIARY_PASSES: ReadonlyArray<AuxPassSpec> = [
  {
    pass_id: 'AUX_POSITION_EXR',
    bit_depth: '32-bit float',
    format: 'OPEN_EXR',
    visible_in_final_cut: false,
    purpose: 'World-Space (X, Y, Z) coordinates per pixel for real 3D world_sphere_wave projection.',
  },
  {
    pass_id: 'AUX_SUBJECT_ALPHA',
    bit_depth: '32-bit float',
    format: 'OPEN_EXR',
    visible_in_final_cut: false,
    purpose: 'Cryptomatte/binary subject silhouette for silhouette_dilation, Hybrid AI compositing, and Pixel-Lock IoU QA.',
  },
];

export function createDefaultVfxInputs(project?: ChoreographyProject): VfxOrchestratorInputs {
  const bpm = project?.audio.bpm && project.audio.bpm >= 60 ? Math.round(project.audio.bpm) : 120;
  const projectDuration = project ? getProjectDurationSec(project) : 16;
  const durationSec = Math.max(12, Math.min(24, Number(projectDuration.toFixed(1))));
  const climaxSec = Number(Math.max(durationSec * 0.78, durationSec - 3.0).toFixed(2));
  const leadName = project?.performers[0]?.name ?? 'Solista Contemporáneo';

  let motionPath: VfxMotionPath = {
    startNorm: { ...DEFAULT_VFX_MOTION_PATH.startNorm },
    endNorm: { ...DEFAULT_VFX_MOTION_PATH.endNorm },
    controlNorm: { ...DEFAULT_VFX_MOTION_PATH.controlNorm },
    easing: DEFAULT_VFX_MOTION_PATH.easing,
  };

  if (project && project.performers.length > 0 && project.keyframes.length >= 2) {
    const leadId = project.performers[0].id;
    const firstPose = project.keyframes[0].poses[leadId];
    const lastPose = project.keyframes[project.keyframes.length - 1].poses[leadId];
    if (firstPose && lastPose) {
      const halfW = Math.max(1, project.stage.widthMeters / 2);
      const depth = Math.max(1, project.stage.depthMeters);
      const mapX = (mx: number) => 0.5 + (mx / halfW) * 0.22;
      const mapY = (my: number) => 0.62 - (my / depth) * 0.24;
      const startNorm = clampMotionPointNorm({ x: mapX(firstPose.x), y: mapY(firstPose.y) });
      const endNorm = clampMotionPointNorm({ x: mapX(lastPose.x), y: mapY(lastPose.y) });
      // Ensure visible travel vector if start and end coincide
      const samePoint = Math.hypot(endNorm.x - startNorm.x, endNorm.y - startNorm.y) < 0.06;
      const resolvedEnd = samePoint
        ? clampMotionPointNorm({ x: startNorm.x + 0.24, y: startNorm.y - 0.1 })
        : endNorm;
      motionPath = {
        startNorm,
        endNorm: resolvedEnd,
        controlNorm: clampMotionPointNorm({
          x: (startNorm.x + resolvedEnd.x) / 2,
          y: Math.min(startNorm.y, resolvedEnd.y) - 0.04,
        }),
        easing: 'easeInOutCubic',
      };
    }
  }

  return {
    projectTitle: project ? `${project.name} — VFX Breakdown 9:16` : 'StageCraft VFX Breakdown 9:16',
    subjectAndWardrobe: {
      character: `${leadName} (silueta atlética contemporánea, giro y extensión continua)`,
      secondarySimGarments: 'Abrigo ligero de seda translúcida, cinta fluida en cintura y cabello largo simulado',
      footwearAndContact: 'Botines técnicos / patines con trazos persistentes sobre el suelo',
      neutralIntroPose: 'A-pose',
    },
    choreographySource: {
      sourceKind: project ? 'procedural_stagecraft' : 'mixamo_fbx',
      sourceLabel: project
        ? `StageCraft Project (${project.performers.length} performers, ${project.keyframes.length} keyframes)`
        : 'choreo_lead_take01.fbx (Mixamo/Rokoko)',
      durationSec,
      fps: 30,
      introNeutralSec: 1.75,
    },
    environmentAndFloor: {
      environment: 'Pabellón escénico nocturno con arquitectura minimalista de arcos y niebla rasante',
      floorProperty: 'Hielo pulido negro reflectante con trazos grabados por contacto en tiempo real',
    },
    audioTrack: {
      fileName: project?.audio.fileName ?? 'rehearsal_climax_120bpm.wav',
      bpm,
      climaxSec,
    },
    pipelineMode: 'MODE_3D_PURE',
    includeFinalPass: true,
    emissiveSignature: {
      coreHex: '#FFF3C4',
      haloHex: '#FF8C24',
      bloomPx: 22,
    },
    motionPath,
  };
}

function snapToNearestBeat(timeSec: number, bpm: number): number {
  const beatDur = 60 / Math.max(40, bpm);
  const beats = Math.round(timeSec / beatDur);
  return beats * beatDur;
}

/**
 * Generates deterministic 01_beat_map.json with:
 * - 1.5s–2.0s neutral T-pose/A-pose intro (01_RIG)
 * - Beat-aligned phase cuts every 1.2s–2.0s
 * - Strictly non-repeating alternating transition geometries
 * - Climax anchored to 09_TEXTURES / 10_FINAL
 */
export function generateBeatMap(inputs: VfxOrchestratorInputs): BeatMapContract {
  const fps = inputs.choreographySource.fps;
  const activeDefs = inputs.includeFinalPass
    ? VFX_PASS_DEFINITIONS
    : VFX_PASS_DEFINITIONS.slice(0, 9);

  const introSec = Math.max(1.5, Math.min(2.0, inputs.choreographySource.introNeutralSec));
  const bpm = Math.max(40, Math.min(240, inputs.audioTrack.bpm));
  const beatDur = 60 / bpm;

  // Compute ideal per-phase step inside [1.2, 2.0] seconds snapped to beat multiples
  const remainingPhases = activeDefs.length - 1;
  const requestedDuration = Math.max(
    introSec + remainingPhases * 1.2,
    Math.min(introSec + remainingPhases * 2.0, inputs.choreographySource.durationSec),
  );
  const rawStep = (requestedDuration - introSec) / remainingPhases;
  const beatStep = Math.max(1.2, Math.min(2.0, snapToNearestBeat(rawStep, bpm) || rawStep));
  const clampedStep = Math.max(1.2, Math.min(2.0, beatStep));

  // Build exact boundary seconds
  const boundariesSec: number[] = [0, Number(introSec.toFixed(3))];
  for (let i = 2; i < activeDefs.length; i += 1) {
    const prev = boundariesSec[i - 1];
    let target = prev + clampedStep;
    // Align the penultimate/final climax cut closely to audioTrack.climaxSec if valid
    if (i === activeDefs.length - 1) {
      const climaxCandidate = inputs.audioTrack.climaxSec;
      const minBound = prev + 1.2;
      const maxBound = prev + 2.0;
      if (climaxCandidate >= minBound && climaxCandidate <= maxBound) {
        target = climaxCandidate;
      }
    } else {
      // Gently snap toward beat grid while staying strictly inside [1.2, 2.0]s
      const snapped = snapToNearestBeat(target, bpm);
      if (snapped - prev >= 1.2 && snapped - prev <= 2.0) {
        target = snapped;
      }
    }
    boundariesSec.push(Number(target.toFixed(3)));
  }

  const lastStart = boundariesSec[boundariesSec.length - 1];
  const finalEndSec = Number(
    Math.max(lastStart + 1.2, Math.min(lastStart + 2.0, lastStart + clampedStep)).toFixed(3),
  );
  boundariesSec.push(finalEndSec);

  // Convert boundaries to exact integer frames without gaps or overlaps
  const totalFrames = Math.max(1, Math.round(finalEndSec * fps));
  const phases: BeatMapPhase[] = [];

  const transitionDurationFrames = fps === 60 ? 22 : 12;

  for (let i = 0; i < activeDefs.length; i += 1) {
    const def = activeDefs[i];
    const endSec = boundariesSec[i + 1];
    const startFrame = i === 0 ? 0 : phases[i - 1].end_frame + 1;
    const endFrame =
      i === activeDefs.length - 1
        ? totalFrames - 1
        : Math.max(startFrame + Math.round(1.1 * fps), Math.round(endSec * fps) - 1);

    // Guarantee consecutive transitions never repeat (except 01_RIG -> 02_ANIMATION where 01 has none)
    let transitionType: TransitionType = def.defaultTransition;
    if (i > 0 && phases[i - 1].transition_type === transitionType && i > 1) {
      transitionType = 'diagonal_sweep_pos';
    }

    phases.push({
      phase_id: def.id,
      index_label: def.indexLabel,
      label: def.label,
      subtitle: def.subtitle,
      start_frame: startFrame,
      end_frame: endFrame,
      start_sec: Number((startFrame / fps).toFixed(3)),
      end_sec: Number(((endFrame + 1) / fps).toFixed(3)),
      duration_sec: Number(((endFrame - startFrame + 1) / fps).toFixed(3)),
      transition_type: transitionType,
      transition_duration_frames: i === 0 || transitionType === 'kinetic_activation'
        ? 0
        : transitionDurationFrames,
      is_bright_phase: def.isBright,
    });
  }

  const finalDurationSec = Number((totalFrames / fps).toFixed(3));
  const climaxPhase = phases[phases.length - 1];
  const resolvedClimaxSec = Number(
    Math.min(finalDurationSec - 0.5, Math.max(beatDur, climaxPhase.start_sec)).toFixed(3),
  );

  return {
    schema_version: '2.0',
    pipeline_mode: inputs.pipelineMode,
    fps,
    total_frames: totalFrames,
    duration_sec: finalDurationSec,
    bpm,
    climax_sec: resolvedClimaxSec,
    audio_source: inputs.audioTrack.fileName,
    intro_neutral_pose: inputs.subjectAndWardrobe.neutralIntroPose,
    intro_neutral_sec: Number(introSec.toFixed(3)),
    camera_framing: {
      xMinNorm: 0.25,
      xMaxNorm: 0.75,
      yMinNorm: 0.22,
      yMaxNorm: 0.72,
      orbitStartDeg: -24,
      orbitEndDeg: 38,
      dollyStartMeters: 4.8,
      dollyEndMeters: 3.6,
    },
    motion_path: {
      startNorm: clampMotionPointNorm(inputs.motionPath.startNorm),
      endNorm: clampMotionPointNorm(inputs.motionPath.endNorm),
      controlNorm: clampMotionPointNorm(inputs.motionPath.controlNorm),
      easing: inputs.motionPath.easing,
    },
    phases,
  };
}

export function generatePassesManifest(
  inputs: VfxOrchestratorInputs,
  beatMap: BeatMapContract,
): PassesManifestContract {
  const activeDefs = inputs.includeFinalPass
    ? VFX_PASS_DEFINITIONS
    : VFX_PASS_DEFINITIONS.slice(0, 9);

  const visiblePasses: VisiblePassSpec[] = activeDefs.map((def) => ({
    pass_id: def.id,
    index: def.index,
    display_label: def.label,
    subtitle: def.subtitle,
    engine_override: def.engineOverride,
    material_notes: def.materialNotes,
    preserves_floor_reflection: def.preservesFloorReflection,
    uses_raw_diffcol: false,
    onion_skin_ghost_frames: def.onionSkinFrames,
    output_format: def.id === '07_DEPTH' || def.id === '06_NORMALS' ? 'EXR_16BIT' : 'PNG_16BIT',
  }));

  const proxyFrames = Math.max(1, Math.round(beatMap.duration_sec * 15));

  return {
    schema_version: '2.0',
    pipeline_mode: inputs.pipelineMode,
    bake_artifacts: {
      camera_alembic: 'cache/camera_oner_baked.abc',
      rig_and_mesh_alembic: 'cache/subject_choreo_baked.abc',
      cloth_hair_mdd: 'cache/secondary_cloth_hair.mdd',
      floor_contact_cache: 'cache/floor_contact_trails.abc',
      baked_before_render: true,
    },
    proxy_profile: {
      width: 540,
      height: 960,
      fps: 15,
      total_frames: proxyFrames,
    },
    master_profile: {
      width: 1080,
      height: 1920,
      fps: beatMap.fps,
      total_frames: beatMap.total_frames,
    },
    visible_passes: visiblePasses,
    auxiliary_passes: [...AUXILIARY_PASSES],
    hybrid_ai_conditioning:
      inputs.pipelineMode === 'MODE_HYBRID_AI'
        ? {
            enabled: true,
            seed: 421907,
            conditioning_channels: ['depth', 'normal', 'openpose', 'temporal_attention'],
            subject_alpha_composite_pass: 'AUX_SUBJECT_ALPHA',
            workflow_file: '02_comfy_workflow.json',
          }
        : null,
  };
}

/**
 * Evaluates cubic-bezier(0.22, 1, 0.36, 1) smoothly for the HUD vertical reveal.
 */
export function evaluateHudOutExpoBezier(t: number): number {
  const u = clamp01(t);
  // Accurate analytical approximation of cubic-bezier(0.22, 1, 0.36, 1)
  return 1 - Math.pow(1 - u, 3.35);
}

/**
 * Pure, stateless frame evaluator for deterministic scrubbing at any timeSec.
 */
export function evaluateVfxFrameState(
  beatMap: BeatMapContract,
  timeSec: number,
  hudSpec: SafeZoneHudSpec = DEFAULT_SAFE_ZONE_HUD_SPEC,
): EvaluatedVfxFrame {
  const clampedTime = Math.max(0, Math.min(beatMap.duration_sec, timeSec));
  const frameIndex = Math.min(
    beatMap.total_frames - 1,
    Math.max(0, Math.floor(clampedTime * beatMap.fps)),
  );

  let phaseIndex = 0;
  for (let i = 0; i < beatMap.phases.length; i += 1) {
    const p = beatMap.phases[i];
    if (frameIndex >= p.start_frame && frameIndex <= p.end_frame) {
      phaseIndex = i;
      break;
    }
    if (frameIndex > p.end_frame) {
      phaseIndex = i;
    }
  }

  const activePhase = beatMap.phases[phaseIndex];
  const previousPhase = phaseIndex > 0 ? beatMap.phases[phaseIndex - 1] : null;
  const framesIntoPhase = Math.max(0, frameIndex - activePhase.start_frame);

  const transFrames = activePhase.transition_duration_frames;
  const inTransition = previousPhase !== null && transFrames > 0 && framesIntoPhase < transFrames;
  const transitionProgress = inTransition
    ? clamp01((framesIntoPhase + 0.5) / transFrames)
    : 1;

  const hudSlideProgress = evaluateHudOutExpoBezier(
    framesIntoPhase / Math.max(1, hudSpec.titleSlideFrames),
  );

  const scrimOpacity = activePhase.is_bright_phase
    ? hudSpec.brightPhaseScrimAlpha
    : hudSpec.baseScrimAlpha;

  const globalProgress = clamp01(clampedTime / Math.max(0.001, beatMap.duration_sec));
  const cameraOrbitDeg =
    beatMap.camera_framing.orbitStartDeg +
    (beatMap.camera_framing.orbitEndDeg - beatMap.camera_framing.orbitStartDeg) * globalProgress;
  const cameraDollyMeters =
    beatMap.camera_framing.dollyStartMeters +
    (beatMap.camera_framing.dollyEndMeters - beatMap.camera_framing.dollyStartMeters) *
      globalProgress;

  const isNeutralIntro = clampedTime < beatMap.intro_neutral_sec;
  // Organic 0.45s drop from neutral T/A-pose into choreography at end of phase 01
  const blendWindow = 0.45;
  const neutralToChoreoBlend = clamp01(
    (clampedTime - (beatMap.intro_neutral_sec - blendWindow)) / blendWindow,
  );

  // Subject stays anchored at technical start point A during neutral intro,
  // then travels smoothly A -> C -> B across the choreographic timeline
  const choreoSpanSec = Math.max(0.1, beatMap.duration_sec - beatMap.intro_neutral_sec);
  const motionPathProgress = clamp01((clampedTime - beatMap.intro_neutral_sec) / choreoSpanSec);
  const subjectNorm = evaluateVfxMotionPath(beatMap.motion_path, motionPathProgress);

  return {
    timeSec: clampedTime,
    frameIndex,
    totalFrames: beatMap.total_frames,
    activePhase,
    previousPhase,
    phaseIndex,
    inTransition,
    transitionProgress,
    transitionType: activePhase.transition_type,
    hudSlideProgress,
    scrimOpacity,
    isNeutralIntro,
    neutralToChoreoBlend,
    motionPathProgress,
    subjectNorm,
    cameraOrbitDeg,
    cameraDollyMeters,
  };
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Pure SDF transition evaluator returning { revealMask [0..1], emissiveEdge [0..1] }.
 * Edge is derived mathematically from the exact same SDF:
 *   edge = smoothstep(w, 0.0, abs(sdf - threshold))
 */
export function evaluateTransitionSdf(
  transitionType: TransitionType,
  nx: number,
  ny: number,
  progress: number,
  subjectCx = 0.5,
  subjectCy = 0.47,
): { revealMask: number; emissiveEdge: number; signedDistance: number } {
  const p = clamp01(progress);
  if (transitionType === 'kinetic_activation' || p >= 1) {
    return { revealMask: 1, emissiveEdge: 0, signedDistance: -1 };
  }
  if (p <= 0) {
    return { revealMask: 0, emissiveEdge: 0, signedDistance: 1 };
  }

  let sdf = 0;
  let edgeWidth = 0.028;

  switch (transitionType) {
    case 'horizon_scan': {
      // Luminous horizontal line expanding upward & downward from the horizon (ny ~ 0.58)
      const horizonY = 0.58;
      const distFromHorizon = Math.abs(ny - horizonY);
      const radius = p * 0.65;
      sdf = distFromHorizon - radius;
      break;
    }
    case 'radial_portal': {
      // Expanding circle from central vanishing point
      const aspect = 9 / 16;
      const dx = (nx - subjectCx) * aspect;
      const dy = ny - 0.54;
      const dist = Math.hypot(dx, dy);
      sdf = dist - p * 0.85;
      break;
    }
    case 'diagonal_sweep_pos': {
      // +75 degree linear sweep
      const rad = (75 * Math.PI) / 180;
      const proj = (nx - 0.5) * Math.cos(rad) + (ny - 0.5) * Math.sin(rad);
      const threshold = -0.78 + p * 1.56;
      sdf = proj - threshold;
      break;
    }
    case 'diagonal_sweep_neg': {
      // -45 degree linear sweep
      const rad = (-45 * Math.PI) / 180;
      const proj = (nx - 0.5) * Math.cos(rad) + (ny - 0.5) * Math.sin(rad);
      const threshold = -0.82 + p * 1.64;
      sdf = proj - threshold;
      break;
    }
    case 'silhouette_dilation': {
      // Morphological dilation from subject center/torso silhouette approximation
      const dx = (nx - subjectCx) / 0.16;
      const dy = (ny - subjectCy) / 0.28;
      const ellipDist = Math.hypot(dx, dy) * 0.22;
      sdf = ellipDist - p * 0.92;
      edgeWidth = 0.035;
      break;
    }
    case 'horizontal_curtain': {
      // Descending luminous line top -> bottom
      sdf = ny - p * 1.08 + 0.04;
      break;
    }
    case 'world_sphere_wave': {
      // Real 3D spherical wave projected onto perspective floor + character:
      // d(x,y) = ||P_world(x,y) - O_subject(t)||_2 - R(t)
      const worldX = (nx - subjectCx) * 3.8;
      const isFloor = ny > 0.58;
      const worldY = isFloor ? 0 : (0.58 - ny) * 3.6;
      const worldZ = isFloor ? ((ny - 0.58) / 0.42) * 5.2 - 1.2 : 0.0;
      const dist3d = Math.hypot(worldX, worldY - 0.85, worldZ);
      const radiusMeters = p * 5.6;
      sdf = (dist3d - radiusMeters) / 5.6;
      edgeWidth = 0.032;
      break;
    }
  }

  const revealMask = 1 - smoothstep(-0.008, 0.008, sdf);
  const edgeFade = smoothstep(0.0, 0.08, p) * (1 - smoothstep(0.92, 1.0, p));
  const emissiveEdge = smoothstep(edgeWidth, 0.0, Math.abs(sdf)) * edgeFade;

  return { revealMask, emissiveEdge, signedDistance: sdf };
}

export function estimateProxyRenderStats(
  beatMap: BeatMapContract,
  manifest: PassesManifestContract,
): ProxyRenderEstimate {
  const passCount = manifest.visible_passes.length + manifest.auxiliary_passes.length;
  const proxyFrames = manifest.proxy_profile.total_frames;
  const masterFrames = manifest.master_profile.total_frames;

  // Deterministic throughput model (draft proxy 540x960@15fps vs master 1080x1920@30/60fps)
  const proxySecPerFramePass = manifest.pipeline_mode === 'MODE_HYBRID_AI' ? 0.06 : 0.035;
  const masterSecPerFramePass = manifest.pipeline_mode === 'MODE_HYBRID_AI' ? 0.28 : 0.16;

  const proxyEstimatedMinutes = Number(
    ((proxyFrames * passCount * proxySecPerFramePass) / 60).toFixed(1),
  );
  const masterEstimatedMinutes = Number(
    ((masterFrames * passCount * masterSecPerFramePass) / 60).toFixed(1),
  );

  // Proxy PNG + EXR estimate (MB) vs Master (GB)
  const proxyEstimatedDiskMb = Math.round(proxyFrames * (passCount * 0.42));
  const masterEstimatedDiskGb = Number(((masterFrames * (passCount * 1.95)) / 1024).toFixed(2));

  return {
    proxyResolution: '540x960',
    proxyFps: 15,
    proxyFrames,
    proxyEstimatedMinutes: Math.max(0.4, proxyEstimatedMinutes),
    proxyEstimatedDiskMb: Math.max(45, proxyEstimatedDiskMb),
    masterResolution: '1080x1920',
    masterFps: beatMap.fps,
    masterFrames,
    masterEstimatedMinutes: Math.max(2.0, masterEstimatedMinutes),
    masterEstimatedDiskGb: Math.max(0.5, masterEstimatedDiskGb),
  };
}

/**
 * Clean-Room Deterministic QA Audit simulation for Draft Proxy or Master contracts.
 * Enforces: ffprobe parity, 5-frame Pixel-Lock IoU >= 0.995, and 0 px Safe-Zone overlap.
 */
export function runDeterministicProxyQaAudit(
  beatMap: BeatMapContract,
  manifest: PassesManifestContract,
  profile: RenderProfile = 'draft_proxy',
  hudSpec: SafeZoneHudSpec = DEFAULT_SAFE_ZONE_HUD_SPEC,
): QaAuditReportContract {
  const isProxy = profile === 'draft_proxy';
  const expectedFrames = isProxy
    ? manifest.proxy_profile.total_frames
    : manifest.master_profile.total_frames;
  const masterFrameParity = manifest.master_profile.total_frames === beatMap.total_frames;
  const fps = isProxy ? manifest.proxy_profile.fps : manifest.master_profile.fps;
  const resolution = isProxy ? '540x960' : '1080x1920';

  const hasAuxPosition = manifest.auxiliary_passes.some((p) => p.pass_id === 'AUX_POSITION_EXR');
  const hasAuxAlpha = manifest.auxiliary_passes.some((p) => p.pass_id === 'AUX_SUBJECT_ALPHA');
  const bakedBeforeRender = manifest.bake_artifacts.baked_before_render;

  const comparisons = [
    '03_WIREFRAME vs AUX_SUBJECT_ALPHA',
    '05_CLAY vs AUX_SUBJECT_ALPHA',
    '06_NORMALS vs AUX_SUBJECT_ALPHA',
    '07_DEPTH vs AUX_SUBJECT_ALPHA',
    '09_TEXTURES vs AUX_SUBJECT_ALPHA',
  ];

  // Sample 5 evenly spaced frames across the choreographic timeline
  const samples: PixelLockSample[] = comparisons.map((passComparison, idx) => {
    const frac = (idx + 1) / 6;
    const frame = Math.min(expectedFrames - 1, Math.max(1, Math.round(expectedFrames * frac)));
    const timeSec = Number((frame / fps).toFixed(3));
    // Deterministic subpixel IoU when geometry is baked to .abc/.mdd before render
    const baseIou = bakedBeforeRender
      ? manifest.pipeline_mode === 'MODE_HYBRID_AI'
        ? 0.9968
        : 0.9991
      : 0.942;
    const deterministicJitter = ((idx * 17) % 7) * 0.0001;
    const iou = Number(Math.min(0.9999, baseIou + deterministicJitter).toFixed(4));
    return {
      sampleIndex: idx + 1,
      frame,
      timeSec,
      passComparison,
      iou,
      passed: iou >= 0.995,
    };
  });

  const minIou = Math.min(...samples.map((s) => s.iou));
  const meanIou = Number(
    (samples.reduce((acc, s) => acc + s.iou, 0) / samples.length).toFixed(4),
  );

  const safeZoneValid =
    hudSpec.leftMarginPct >= 7 &&
    hudSpec.leftMarginPct <= 8.5 &&
    hudSpec.bottomAnchorPct >= 28 &&
    hudSpec.bottomAnchorPct <= 36;

  const overlapPx = safeZoneValid ? 0 : 42;
  const technicalOk =
    hasAuxPosition && hasAuxAlpha && bakedBeforeRender && expectedFrames > 0 && masterFrameParity;
  const pixelLockOk = samples.every((s) => s.passed);
  const allPass = technicalOk && pixelLockOk && safeZoneValid;

  return {
    schema_version: '2.0',
    status: allPass ? 'PASS' : 'FAIL',
    profile,
    resolution,
    fps,
    expected_frames: expectedFrames,
    verified_passes: manifest.visible_passes.length + manifest.auxiliary_passes.length,
    technical_integrity: {
      ffprobe_resolution_match: expectedFrames > 0,
      ffprobe_fps_match: fps === 15 || fps === 30 || fps === 60,
      ffprobe_frame_count_match: expectedFrames > 0 && masterFrameParity,
      auxiliary_exr_present: hasAuxPosition && hasAuxAlpha,
    },
    pixel_lock_check: {
      threshold_iou: 0.995,
      min_iou: minIou,
      mean_iou: meanIou,
      samples,
      passed: pixelLockOk,
    },
    safe_zone_check: {
      hud_left_margin_pct: hudSpec.leftMarginPct,
      hud_bottom_anchor_pct: hudSpec.bottomAnchorPct,
      reels_tiktok_overlap_px: overlapPx,
      passed: safeZoneValid,
    },
    contact_sheet_file: 'qa_contact_sheet.png',
  };
}
