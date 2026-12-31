import type {
  BeatMapContract,
  PassesManifestContract,
  SafeZoneHudSpec,
  VfxOrchestratorInputs,
  VfxValidationIssue,
  VfxValidationResult,
} from '../types/vfxBreakdown.ts';

export function validateVfxPipeline(
  inputs: VfxOrchestratorInputs,
  beatMap: BeatMapContract,
  manifest: PassesManifestContract,
  hudSpec: SafeZoneHudSpec,
): VfxValidationResult {
  const issues: VfxValidationIssue[] = [];

  if (inputs.pipelineMode !== 'MODE_3D_PURE' && inputs.pipelineMode !== 'MODE_HYBRID_AI') {
    issues.push({
      severity: 'error',
      code: 'INVALID_PIPELINE_MODE',
      message: 'PIPELINE_MODE must be strictly MODE_3D_PURE or MODE_HYBRID_AI (never mixed).',
    });
  }

  if (inputs.choreographySource.fps !== 30 && inputs.choreographySource.fps !== 60) {
    issues.push({
      severity: 'error',
      code: 'INVALID_FPS',
      message: 'Master FPS must be 30 or 60.',
    });
  }

  if (beatMap.intro_neutral_sec < 1.5 || beatMap.intro_neutral_sec > 2.0) {
    issues.push({
      severity: 'error',
      code: 'INTRO_POSE_DURATION',
      message: `Neutral ${beatMap.intro_neutral_pose} intro must be between 1.5s and 2.0s (got ${beatMap.intro_neutral_sec}s).`,
    });
  }

  if (beatMap.phases.length < 9) {
    issues.push({
      severity: 'error',
      code: 'MISSING_PHASES',
      message: 'Beat map must include at least 9 visible phases (01_RIG through 09_TEXTURES).',
    });
  }

  for (let i = 0; i < beatMap.phases.length; i += 1) {
    const phase = beatMap.phases[i];
    if (phase.end_frame < phase.start_frame) {
      issues.push({
        severity: 'error',
        code: 'INVERTED_FRAME_RANGE',
        message: `Phase ${phase.phase_id} has end_frame < start_frame.`,
      });
    }
    if (i > 0) {
      const prev = beatMap.phases[i - 1];
      if (phase.start_frame !== prev.end_frame + 1) {
        issues.push({
          severity: 'error',
          code: 'NON_CONTIGUOUS_FRAMES',
          message: `Gap or overlap detected between ${prev.phase_id} and ${phase.phase_id}.`,
        });
      }
      if (i > 1 && phase.transition_type === prev.transition_type) {
        issues.push({
          severity: 'error',
          code: 'REPEATED_TRANSITION',
          message: `Consecutive phases ${prev.phase_id} and ${phase.phase_id} repeat transition "${phase.transition_type}".`,
        });
      }
    }
    if (i > 0 && (phase.duration_sec < 1.1 || phase.duration_sec > 2.2)) {
      issues.push({
        severity: 'warning',
        code: 'PHASE_DURATION_OUT_OF_RANGE',
        message: `Phase ${phase.phase_id} duration (${phase.duration_sec}s) sits outside the target 1.2s–2.0s beat cadence.`,
      });
    }
  }

  if (!manifest.bake_artifacts.baked_before_render) {
    issues.push({
      severity: 'error',
      code: 'UNBAKED_SIMULATION',
      message: 'Camera, rig, animation, and cloth/hair caches MUST be baked (.abc/.mdd) before rendering passes.',
    });
  }

  const auxIds = new Set(manifest.auxiliary_passes.map((p) => p.pass_id));
  if (!auxIds.has('AUX_POSITION_EXR') || !auxIds.has('AUX_SUBJECT_ALPHA')) {
    issues.push({
      severity: 'error',
      code: 'MISSING_AUX_EXR',
      message: 'Mandatory 32-bit EXR auxiliary passes (AUX_POSITION_EXR, AUX_SUBJECT_ALPHA) must be configured.',
    });
  }

  const diffusePass = manifest.visible_passes.find((p) => p.pass_id === '08_DIFFUSE');
  if (!diffusePass || diffusePass.uses_raw_diffcol || !diffusePass.preserves_floor_reflection) {
    issues.push({
      severity: 'error',
      code: 'RAW_DIFFCOL_FORBIDDEN',
      message: '08_DIFFUSE must use Flat Unlit Albedo + Planar Reflection Mask (never raw isolated DiffCol).',
    });
  }

  if (
    hudSpec.leftMarginPct < 7 ||
    hudSpec.leftMarginPct > 8 ||
    hudSpec.bottomAnchorPct < 28 ||
    hudSpec.bottomAnchorPct > 36
  ) {
    issues.push({
      severity: 'error',
      code: 'SAFE_ZONE_VIOLATION',
      message: '9:16 Safe Zone requires left margin 7%–8% and bottom anchor 28%–36% above Reels/TikTok overlays.',
    });
  }

  return {
    ok: !issues.some((i) => i.severity === 'error'),
    issues,
  };
}
