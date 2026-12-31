import { describe, expect, it } from 'vitest';
import { createDemoChoreography } from '../../data/demoChoreography.ts';
import {
  DEFAULT_SAFE_ZONE_HUD_SPEC,
  createDefaultVfxInputs,
  estimateProxyRenderStats,
  evaluateTransitionSdf,
  evaluateVfxFrameState,
  evaluateVfxMotionPath,
  generateAllVfxArtifacts,
  generateBeatMap,
  generatePassesManifest,
  isPointInsideFramingWindow,
  runDeterministicProxyQaAudit,
  sampleVfxMotionPath,
} from '../index.ts';
import type { TransitionType } from '../../types/vfxBreakdown.ts';

describe('VFX Breakdown 9:16 pure engine', () => {
  it('syncs defaults from an active StageCraft choreography project', () => {
    const project = createDemoChoreography();
    const inputs = createDefaultVfxInputs(project);

    expect(inputs.audioTrack.bpm).toBe(Math.round(project.audio.bpm));
    expect(inputs.pipelineMode).toBe('MODE_3D_PURE');
    expect(inputs.choreographySource.fps).toBe(30);
    expect(inputs.subjectAndWardrobe.neutralIntroPose).toBe('A-pose');
  });

  it('generates contiguous, non-overlapping 01_beat_map.json with non-repeating transitions', () => {
    const inputs = createDefaultVfxInputs();
    const beatMap = generateBeatMap(inputs);

    expect(beatMap.schema_version).toBe('2.0');
    expect(beatMap.phases.length).toBe(10);
    expect(beatMap.intro_neutral_sec).toBeGreaterThanOrEqual(1.5);
    expect(beatMap.intro_neutral_sec).toBeLessThanOrEqual(2.0);
    expect(beatMap.phases[0].start_frame).toBe(0);
    expect(beatMap.phases[beatMap.phases.length - 1].end_frame).toBe(beatMap.total_frames - 1);

    for (let i = 1; i < beatMap.phases.length; i += 1) {
      expect(beatMap.phases[i].start_frame).toBe(beatMap.phases[i - 1].end_frame + 1);
      if (i > 1) {
        expect(beatMap.phases[i].transition_type).not.toBe(beatMap.phases[i - 1].transition_type);
      }
    }

    // Optional 10_FINAL toggle removes the 10th phase cleanly
    const withoutFinal = generateBeatMap({ ...inputs, includeFinalPass: false });
    expect(withoutFinal.phases.length).toBe(9);
    expect(withoutFinal.phases[8].phase_id).toBe('09_TEXTURES');
  });

  it('enforces baked caches, auxiliary 32-bit EXR passes, and Flat Unlit + Planar Reflection 08_DIFFUSE', () => {
    const inputs = createDefaultVfxInputs();
    const beatMap = generateBeatMap(inputs);
    const manifest = generatePassesManifest(inputs, beatMap);

    expect(manifest.bake_artifacts.baked_before_render).toBe(true);
    expect(manifest.proxy_profile.width).toBe(540);
    expect(manifest.proxy_profile.height).toBe(960);
    expect(manifest.proxy_profile.fps).toBe(15);
    expect(manifest.master_profile.width).toBe(1080);
    expect(manifest.master_profile.height).toBe(1920);

    const auxIds = manifest.auxiliary_passes.map((p) => p.pass_id);
    expect(auxIds).toContain('AUX_POSITION_EXR');
    expect(auxIds).toContain('AUX_SUBJECT_ALPHA');
    expect(manifest.auxiliary_passes.every((p) => p.bit_depth === '32-bit float')).toBe(true);

    const diffuse = manifest.visible_passes.find((p) => p.pass_id === '08_DIFFUSE');
    expect(diffuse?.uses_raw_diffcol).toBe(false);
    expect(diffuse?.preserves_floor_reflection).toBe(true);

    const anim = manifest.visible_passes.find((p) => p.pass_id === '02_ANIMATION');
    expect(anim?.onion_skin_ghost_frames).toBe(3);

    expect(manifest.hybrid_ai_conditioning).toBeNull();

    const hybridInputs = { ...inputs, pipelineMode: 'MODE_HYBRID_AI' as const };
    const hybridManifest = generatePassesManifest(hybridInputs, generateBeatMap(hybridInputs));
    expect(hybridManifest.hybrid_ai_conditioning?.enabled).toBe(true);
    expect(hybridManifest.hybrid_ai_conditioning?.subject_alpha_composite_pass).toBe(
      'AUX_SUBJECT_ALPHA',
    );
  });

  it('evaluates deterministic frame states and intensifies adaptive scrim on bright passes', () => {
    const inputs = createDefaultVfxInputs();
    const beatMap = generateBeatMap(inputs);

    const clayPhase = beatMap.phases.find((p) => p.phase_id === '05_CLAY')!;
    const rigPhase = beatMap.phases.find((p) => p.phase_id === '01_RIG')!;

    const clayStateA = evaluateVfxFrameState(beatMap, (clayPhase.start_frame + 5) / beatMap.fps);
    const clayStateB = evaluateVfxFrameState(beatMap, (clayPhase.start_frame + 5) / beatMap.fps);
    const rigState = evaluateVfxFrameState(beatMap, (rigPhase.start_frame + 2) / beatMap.fps);

    expect(clayStateA).toEqual(clayStateB);
    expect(clayStateA.activePhase.phase_id).toBe('05_CLAY');
    expect(clayStateA.scrimOpacity).toBe(DEFAULT_SAFE_ZONE_HUD_SPEC.brightPhaseScrimAlpha);
    expect(rigState.scrimOpacity).toBe(DEFAULT_SAFE_ZONE_HUD_SPEC.baseScrimAlpha);
    expect(clayStateA.scrimOpacity).toBeGreaterThan(rigState.scrimOpacity);
  });

  it('evaluates all 8 procedural SDF transition geometries cleanly', () => {
    const types: TransitionType[] = [
      'kinetic_activation',
      'horizon_scan',
      'radial_portal',
      'diagonal_sweep_pos',
      'diagonal_sweep_neg',
      'silhouette_dilation',
      'horizontal_curtain',
      'world_sphere_wave',
    ];

    for (const type of types) {
      const start = evaluateTransitionSdf(type, 0.5, 0.5, 0);
      const mid = evaluateTransitionSdf(type, 0.5, 0.5, 0.5);
      const end = evaluateTransitionSdf(type, 0.5, 0.5, 1);

      expect(end.revealMask).toBe(1);
      expect(end.emissiveEdge).toBe(0);
      expect(mid.revealMask).toBeGreaterThanOrEqual(0);
      expect(mid.revealMask).toBeLessThanOrEqual(1);
      expect(mid.emissiveEdge).toBeGreaterThanOrEqual(0);
      expect(mid.emissiveEdge).toBeLessThanOrEqual(1);
      if (type !== 'kinetic_activation') {
        expect(start.revealMask).toBe(0);
      }
    }
  });

  it('runs Clean-Room QA audit with 5-frame Pixel-Lock IoU >= 0.995 and generates pipeline artifacts', () => {
    const inputs = createDefaultVfxInputs();
    const beatMap = generateBeatMap(inputs);
    const manifest = generatePassesManifest(inputs, beatMap);
    const estimate = estimateProxyRenderStats(beatMap, manifest);
    const qa = runDeterministicProxyQaAudit(beatMap, manifest, 'draft_proxy');

    expect(estimate.proxyFrames).toBeLessThan(estimate.masterFrames);
    expect(qa.status).toBe('PASS');
    expect(qa.pixel_lock_check.samples.length).toBe(5);
    expect(qa.pixel_lock_check.min_iou).toBeGreaterThanOrEqual(0.995);
    expect(qa.safe_zone_check.reels_tiktok_overlap_px).toBe(0);

    const pureArtifacts = generateAllVfxArtifacts(inputs, beatMap, manifest, qa);
    expect(pureArtifacts.some((a) => a.filename === '01_beat_map.json')).toBe(true);
    expect(pureArtifacts.some((a) => a.filename === '03_transitions.glsl')).toBe(true);
    expect(pureArtifacts.some((a) => a.filename === '02_comfy_workflow.json')).toBe(false);

    const hybridInputs = { ...inputs, pipelineMode: 'MODE_HYBRID_AI' as const };
    const hybridBeatMap = generateBeatMap(hybridInputs);
    const hybridManifest = generatePassesManifest(hybridInputs, hybridBeatMap);
    const hybridArtifacts = generateAllVfxArtifacts(hybridInputs, hybridBeatMap, hybridManifest, qa);
    expect(hybridArtifacts.some((a) => a.filename === '02_comfy_workflow.json')).toBe(true);
  });

  it('tracks technical A (start) -> C (control) -> B (end) motion path deterministically', () => {
    const base = createDefaultVfxInputs();
    const customPath = {
      startNorm: { x: 0.28, y: 0.62 },
      controlNorm: { x: 0.5, y: 0.34 },
      endNorm: { x: 0.72, y: 0.42 },
      easing: 'easeInOutCubic' as const,
    };
    const beatMap = generateBeatMap({ ...base, motionPath: customPath });

    // During neutral intro, subject remains strictly anchored at A (startNorm)
    const introFrame = evaluateVfxFrameState(beatMap, 0.5);
    expect(introFrame.subjectNorm).toEqual(customPath.startNorm);
    expect(introFrame.motionPathProgress).toBe(0);

    // At end of timeline, subject reaches B (endNorm)
    const endFrame = evaluateVfxFrameState(beatMap, beatMap.duration_sec);
    expect(endFrame.subjectNorm).toEqual(customPath.endNorm);
    expect(endFrame.motionPathProgress).toBe(1);

    // Midpoint curves upward toward controlNorm
    const midPt = evaluateVfxMotionPath(customPath, 0.5);
    expect(midPt.x).toBeCloseTo(0.5, 2);
    expect(midPt.y).toBeLessThan(0.52);

    const samples = sampleVfxMotionPath(customPath, 16);
    expect(samples).toHaveLength(17);
    expect(samples[0]).toEqual(customPath.startNorm);
    expect(samples[16]).toEqual(customPath.endNorm);

    expect(isPointInsideFramingWindow(customPath.startNorm)).toBe(true);
    expect(isPointInsideFramingWindow({ x: 0.12, y: 0.5 })).toBe(false);
  });
});
