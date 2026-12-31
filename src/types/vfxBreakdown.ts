export type PipelineMode = 'MODE_3D_PURE' | 'MODE_HYBRID_AI';

export type VfxPassId =
  | '01_RIG'
  | '02_ANIMATION'
  | '03_WIREFRAME'
  | '04_ENVIRONMENT'
  | '05_CLAY'
  | '06_NORMALS'
  | '07_DEPTH'
  | '08_DIFFUSE'
  | '09_TEXTURES'
  | '10_FINAL';

export type AuxPassId = 'AUX_POSITION_EXR' | 'AUX_SUBJECT_ALPHA';

export type VfxPreviewLayer = VfxPassId | AuxPassId | 'COMPOSITE';

export type TransitionType =
  | 'kinetic_activation'
  | 'horizon_scan'
  | 'radial_portal'
  | 'diagonal_sweep_pos'
  | 'diagonal_sweep_neg'
  | 'silhouette_dilation'
  | 'horizontal_curtain'
  | 'world_sphere_wave';

export type ChoreographySourceKind = 'mixamo_fbx' | 'rokoko_bvh' | 'procedural_stagecraft' | 'video_pose_estimation';

export type NeutralIntroPose = 'T-pose' | 'A-pose';

export type RenderProfile = 'draft_proxy' | 'master';

export interface EmissiveSignature {
  coreHex: string;
  haloHex: string;
  bloomPx: number;
}

export interface VfxPointNorm {
  /** Normalized horizontal screen coordinate [0..1] (0 = left, 1 = right). */
  x: number;
  /** Normalized vertical screen coordinate [0..1] (0 = top, 1 = bottom). */
  y: number;
}

export interface VfxMotionPath {
  /** Starting technical position (where neutral T/A-pose begins). */
  startNorm: VfxPointNorm;
  /** Target arrival position (where choreographic movement finishes). */
  endNorm: VfxPointNorm;
  /** Quadratic Bézier curve control point between start and end. */
  controlNorm: VfxPointNorm;
  /** Motion easing profile along the A -> B trajectory. */
  easing: 'linear' | 'easeInOutQuad' | 'easeInOutCubic';
}

export interface VfxOrchestratorInputs {
  projectTitle: string;
  subjectAndWardrobe: {
    character: string;
    secondarySimGarments: string;
    footwearAndContact: string;
    neutralIntroPose: NeutralIntroPose;
  };
  choreographySource: {
    sourceKind: ChoreographySourceKind;
    sourceLabel: string;
    durationSec: number;
    fps: 30 | 60;
    introNeutralSec: number;
  };
  environmentAndFloor: {
    environment: string;
    floorProperty: string;
  };
  audioTrack: {
    fileName: string;
    bpm: number;
    climaxSec: number;
  };
  pipelineMode: PipelineMode;
  includeFinalPass: boolean;
  emissiveSignature: EmissiveSignature;
  motionPath: VfxMotionPath;
}

export interface CameraFramingWindow {
  xMinNorm: number;
  xMaxNorm: number;
  yMinNorm: number;
  yMaxNorm: number;
  orbitStartDeg: number;
  orbitEndDeg: number;
  dollyStartMeters: number;
  dollyEndMeters: number;
}

export interface BeatMapPhase {
  phase_id: VfxPassId;
  index_label: string;
  label: string;
  subtitle: string;
  start_frame: number;
  end_frame: number;
  start_sec: number;
  end_sec: number;
  duration_sec: number;
  transition_type: TransitionType;
  transition_duration_frames: number;
  is_bright_phase: boolean;
}

export interface BeatMapContract {
  schema_version: '2.0';
  pipeline_mode: PipelineMode;
  fps: 30 | 60;
  total_frames: number;
  duration_sec: number;
  bpm: number;
  climax_sec: number;
  audio_source: string;
  intro_neutral_pose: NeutralIntroPose;
  intro_neutral_sec: number;
  camera_framing: CameraFramingWindow;
  motion_path: VfxMotionPath;
  phases: BeatMapPhase[];
}

export interface VisiblePassSpec {
  pass_id: VfxPassId;
  index: number;
  display_label: string;
  subtitle: string;
  engine_override: string;
  material_notes: string;
  preserves_floor_reflection: boolean;
  uses_raw_diffcol: boolean;
  onion_skin_ghost_frames: number;
  output_format: 'PNG_16BIT' | 'EXR_16BIT';
}

export interface AuxPassSpec {
  pass_id: AuxPassId;
  bit_depth: '32-bit float';
  format: 'OPEN_EXR';
  visible_in_final_cut: false;
  purpose: string;
}

export interface HybridAiConditioningSpec {
  enabled: boolean;
  seed: number;
  conditioning_channels: ReadonlyArray<'depth' | 'normal' | 'openpose' | 'temporal_attention'>;
  subject_alpha_composite_pass: 'AUX_SUBJECT_ALPHA';
  workflow_file: '02_comfy_workflow.json';
}

export interface PassesManifestContract {
  schema_version: '2.0';
  pipeline_mode: PipelineMode;
  bake_artifacts: {
    camera_alembic: string;
    rig_and_mesh_alembic: string;
    cloth_hair_mdd: string;
    floor_contact_cache: string;
    baked_before_render: true;
  };
  proxy_profile: {
    width: 540;
    height: 960;
    fps: 15;
    total_frames: number;
  };
  master_profile: {
    width: 1080;
    height: 1920;
    fps: 30 | 60;
    total_frames: number;
  };
  visible_passes: VisiblePassSpec[];
  auxiliary_passes: AuxPassSpec[];
  hybrid_ai_conditioning: HybridAiConditioningSpec | null;
}

export interface SafeZoneHudSpec {
  aspectRatio: '9:16';
  leftMarginPct: number;
  bottomAnchorPct: number;
  indexFontPx: number;
  indexOpacity: number;
  titleFontPx: number;
  titleSlideFrames: number;
  titleCubicBezier: string;
  subtitleFontPx: number;
  subtitleOpacity: number;
  baseScrimAlpha: number;
  brightPhaseScrimAlpha: number;
  scrimBlurPx: number;
}

export interface EvaluatedVfxFrame {
  timeSec: number;
  frameIndex: number;
  totalFrames: number;
  activePhase: BeatMapPhase;
  previousPhase: BeatMapPhase | null;
  phaseIndex: number;
  inTransition: boolean;
  transitionProgress: number;
  transitionType: TransitionType;
  hudSlideProgress: number;
  scrimOpacity: number;
  isNeutralIntro: boolean;
  neutralToChoreoBlend: number;
  motionPathProgress: number;
  subjectNorm: VfxPointNorm;
  cameraOrbitDeg: number;
  cameraDollyMeters: number;
}

export interface PixelLockSample {
  sampleIndex: number;
  frame: number;
  timeSec: number;
  passComparison: string;
  iou: number;
  passed: boolean;
}

export interface QaAuditReportContract {
  schema_version: '2.0';
  status: 'PASS' | 'FAIL';
  profile: RenderProfile;
  resolution: string;
  fps: number;
  expected_frames: number;
  verified_passes: number;
  technical_integrity: {
    ffprobe_resolution_match: boolean;
    ffprobe_fps_match: boolean;
    ffprobe_frame_count_match: boolean;
    auxiliary_exr_present: boolean;
  };
  pixel_lock_check: {
    threshold_iou: 0.995;
    min_iou: number;
    mean_iou: number;
    samples: PixelLockSample[];
    passed: boolean;
  };
  safe_zone_check: {
    hud_left_margin_pct: number;
    hud_bottom_anchor_pct: number;
    reels_tiktok_overlap_px: number;
    passed: boolean;
  };
  contact_sheet_file: 'qa_contact_sheet.png';
}

export interface ProxyRenderEstimate {
  proxyResolution: '540x960';
  proxyFps: 15;
  proxyFrames: number;
  proxyEstimatedMinutes: number;
  proxyEstimatedDiskMb: number;
  masterResolution: '1080x1920';
  masterFps: 30 | 60;
  masterFrames: number;
  masterEstimatedMinutes: number;
  masterEstimatedDiskGb: number;
}

export interface GeneratedVfxArtifact {
  id: string;
  filename: string;
  agent: 'Agente 1' | 'Agente 2' | 'Agente 3' | 'Agente 4' | 'Agente 5' | 'Orquestador';
  language: 'json' | 'python' | 'glsl' | 'markdown';
  description: string;
  requiresHitl1: boolean;
  content: string;
}

export interface VfxValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
}

export interface VfxValidationResult {
  ok: boolean;
  issues: VfxValidationIssue[];
}
