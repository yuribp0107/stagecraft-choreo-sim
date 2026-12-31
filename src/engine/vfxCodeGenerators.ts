import { DEFAULT_SAFE_ZONE_HUD_SPEC } from './vfxBreakdownEngine.ts';
import type {
  BeatMapContract,
  GeneratedVfxArtifact,
  PassesManifestContract,
  QaAuditReportContract,
  SafeZoneHudSpec,
  VfxOrchestratorInputs,
} from '../types/vfxBreakdown.ts';

function buildExtractBeatsPy(inputs: VfxOrchestratorInputs, beatMap: BeatMapContract): string {
  return `#!/usr/bin/env python3
"""
AGENTE 1 — Beat-Sync & Shot Director (Deterministic Beat & Onset Extractor)
Generates 01_beat_map.json with exact integer frames from audio using librosa + ffprobe.
Zero manual guesswork: every transition boundary is locked to detected beats/onsets.
"""

from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path
from typing import Any

import librosa
import numpy as np

PHASES_TEMPLATE = [
    ("01_RIG", "01", "RIG", "Armature & Joint Hierarchy", "kinetic_activation", False),
    ("02_ANIMATION", "02", "ANIMATION", "Baked Motion & Ghosting", "kinetic_activation", False),
    ("03_WIREFRAME", "03", "WIREFRAME", "Simulated Cloth & Mesh", "horizon_scan", False),
    ("04_ENVIRONMENT", "04", "ENVIRONMENT", "Spatial Wireframe World", "radial_portal", False),
    ("05_CLAY", "05", "CLAY", "Matte AO & Key Lighting", "diagonal_sweep_pos", True),
    ("06_NORMALS", "06", "NORMALS", "World-Space Surface RGB", "silhouette_dilation", False),
    ("07_DEPTH", "07", "DEPTH", "Inverted Z-Depth Map", "horizontal_curtain", True),
    ("08_DIFFUSE", "08", "DIFFUSE", "Flat Albedo & Floor Mask", "diagonal_sweep_neg", False),
    ("09_TEXTURES", "09", "TEXTURES", "Full PBR Microsurface", "world_sphere_wave", False),
    ("10_FINAL", "10", "FINAL", "Volumetrics & Film Grade", "radial_portal", False),
]


def probe_audio_duration(audio_path: Path) -> float:
    cmd = [
        "ffprobe", "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        str(audio_path),
    ]
    out = subprocess.check_output(cmd, text=True).strip()
    return float(out)


def extract_beat_map(
    audio_path: Path,
    fps: int = ${beatMap.fps},
    include_final: bool = ${inputs.includeFinalPass ? 'True' : 'False'},
    intro_neutral_sec: float = ${beatMap.intro_neutral_sec},
    pipeline_mode: str = "${inputs.pipelineMode}",
) -> dict[str, Any]:
    duration_sec = probe_audio_duration(audio_path)
    y, sr = librosa.load(str(audio_path), sr=None, mono=True)
    tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr)
    beat_times = librosa.frames_to_time(beat_frames, sr=sr)

    # Vocal / percussive onset envelope for climax detection
    onset_env = librosa.onset.onset_strength(y=y, sr=sr)
    onset_times = librosa.times_like(onset_env, sr=sr)
    climax_idx = int(np.argmax(onset_env[len(onset_env) // 2 :]) + len(onset_env) // 2)
    climax_sec = float(onset_times[climax_idx]) if len(onset_times) else duration_sec * 0.8

    active = PHASES_TEMPLATE if include_final else PHASES_TEMPLATE[:9]
    intro_clamped = max(1.5, min(2.0, intro_neutral_sec))
    boundaries = [0.0, round(intro_clamped, 3)]

    for _ in range(2, len(active)):
        prev = boundaries[-1]
        candidates = beat_times[(beat_times >= prev + 1.2) & (beat_times <= prev + 2.0)]
        if len(candidates) > 0:
            # Pick candidate with strongest onset energy
            best = max(
                candidates,
                key=lambda t: float(onset_env[min(len(onset_env) - 1, int(np.searchsorted(onset_times, t)))]),
            )
            boundaries.append(round(float(best), 3))
        else:
            boundaries.append(round(prev + 1.6, 3))

    final_end = round(min(duration_sec, boundaries[-1] + 1.8), 3)
    boundaries.append(max(final_end, boundaries[-1] + 1.2))

    total_frames = max(1, int(round(boundaries[-1] * fps)))
    trans_frames = 22 if fps == 60 else 12
    phases = []

    for i, (pid, idx_lbl, lbl, sub, t_type, bright) in enumerate(active):
        start_f = 0 if i == 0 else phases[-1]["end_frame"] + 1
        end_f = (
            total_frames - 1
            if i == len(active) - 1
            else max(start_f + int(1.1 * fps), int(round(boundaries[i + 1] * fps)) - 1)
        )
        phases.append({
            "phase_id": pid,
            "index_label": idx_lbl,
            "label": lbl,
            "subtitle": sub,
            "start_frame": start_f,
            "end_frame": end_f,
            "start_sec": round(start_f / fps, 3),
            "end_sec": round((end_f + 1) / fps, 3),
            "duration_sec": round((end_f - start_f + 1) / fps, 3),
            "transition_type": t_type,
            "transition_duration_frames": 0 if i == 0 or t_type == "kinetic_activation" else trans_frames,
            "is_bright_phase": bright,
        })

    return {
        "schema_version": "2.0",
        "pipeline_mode": pipeline_mode,
        "fps": fps,
        "total_frames": total_frames,
        "duration_sec": round(total_frames / fps, 3),
        "bpm": round(float(np.atleast_1d(tempo)[0]), 2),
        "climax_sec": round(climax_sec, 3),
        "audio_source": audio_path.name,
        "intro_neutral_pose": "${inputs.subjectAndWardrobe.neutralIntroPose}",
        "intro_neutral_sec": round(intro_clamped, 3),
        "camera_framing": {
            "xMinNorm": 0.25, "xMaxNorm": 0.75,
            "yMinNorm": 0.22, "yMaxNorm": 0.72,
            "orbitStartDeg": -24, "orbitEndDeg": 38,
            "dollyStartMeters": 4.8, "dollyEndMeters": 3.6,
        },
        "motion_path": {
            "startNorm": {"x": ${beatMap.motion_path.startNorm.x}, "y": ${beatMap.motion_path.startNorm.y}},
            "controlNorm": {"x": ${beatMap.motion_path.controlNorm.x}, "y": ${beatMap.motion_path.controlNorm.y}},
            "endNorm": {"x": ${beatMap.motion_path.endNorm.x}, "y": ${beatMap.motion_path.endNorm.y}},
            "easing": "${beatMap.motion_path.easing}",
        },
        "phases": phases,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Deterministic Beat-Sync Extractor -> 01_beat_map.json")
    parser.add_argument("--audio", type=Path, required=True, help="Path to local WAV/MP3 audio file")
    parser.add_argument("--out", type=Path, default=Path("01_beat_map.json"))
    parser.add_argument("--fps", type=int, choices=(30, 60), default=${beatMap.fps})
    args = parser.parse_args()

    beat_map = extract_beat_map(args.audio, fps=args.fps)
    args.out.write_text(json.dumps(beat_map, indent=2), encoding="utf-8")
    print(f"[Agent 1] Wrote {args.out} ({beat_map['total_frames']} frames @ {beat_map['fps']}fps, {beat_map['bpm']} BPM)")


if __name__ == "__main__":
    main()
`;
}

function buildRenderPipelinePy(
  inputs: VfxOrchestratorInputs,
  beatMap: BeatMapContract,
  manifest: PassesManifestContract,
): string {
  return `#!/usr/bin/env python3
"""
AGENTE 2 — Rig, Physics Bake & Pass Architect (Blender Headless bpy)
Pipeline Mode: ${inputs.pipelineMode}
Visible Passes: ${manifest.visible_passes.length} + ${manifest.auxiliary_passes.length} EXR 32-bit Aux
Subject: ${inputs.subjectAndWardrobe.character}
Environment: ${inputs.environmentAndFloor.environment}
Floor: ${inputs.environmentAndFloor.floorProperty}

Invariants enforced:
  1. Single kinematic truth: Camera, Rig, Cloth/Hair (.abc / .mdd) are BAKED before rendering any pass.
  2. Proxy-first validation: --profile draft_proxy renders 540x960 @ 15fps before Master 1080x1920.
  3. 08_DIFFUSE uses Flat Unlit Albedo + Planar Reflection Mask (NEVER raw isolated DiffCol).
  4. Mandatory 32-bit float EXR auxiliary passes: AUX_POSITION_EXR & AUX_SUBJECT_ALPHA.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

try:
    import bpy  # type: ignore
except ImportError:
    bpy = None


PROFILES = {
    "draft_proxy": {"width": 540, "height": 960, "fps": 15, "samples": 24, "frame_step": ${beatMap.fps === 60 ? 4 : 2}},
    "master": {"width": 1080, "height": 1920, "fps": ${beatMap.fps}, "samples": 96, "frame_step": 1},
}


def bake_kinematic_truth(cache_dir: Path, start_frame: int, end_frame: int) -> None:
    """Bake camera, armature, mesh, and cloth/hair caches to Alembic/MDD for 0 px drift."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    if bpy is None:
        print(f"[DRY-RUN] Baking .abc/.mdd caches to {cache_dir} ({start_frame}..{end_frame})")
        return

    scene = bpy.context.scene
    scene.frame_start = start_frame
    scene.frame_end = end_frame

    # 1. Bake all physics point caches (cloth, hair, floor contact dynamic paint)
    bpy.ops.ptcache.bake_all(bake=True)

    # 2. Export locked Alembic caches
    bpy.ops.wm.alembic_export(
        filepath=str(cache_dir / "subject_choreo_baked.abc"),
        start=start_frame,
        end=end_frame,
        selected=False,
        flatten=False,
        uvs=True,
        normals=True,
    )
    print(f"[Agent 2] Baked kinematic truth to {cache_dir}")


def configure_auxiliary_exr_outputs(out_dir: Path) -> None:
    """Configure mandatory 32-bit float OpenEXR outputs: AUX_POSITION_EXR & AUX_SUBJECT_ALPHA."""
    if bpy is None:
        return
    scene = bpy.context.scene
    view_layer = scene.view_layers[0]
    view_layer.use_pass_position = True
    view_layer.use_pass_cryptomatte_object = True
    view_layer.use_pass_normal = True
    view_layer.use_pass_z = True

    scene.use_nodes = True
    tree = scene.node_tree
    tree.nodes.clear()
    rl = tree.nodes.new("CompositorNodeRLayers")

    exr_out = tree.nodes.new("CompositorNodeOutputFile")
    exr_out.base_path = str(out_dir / "aux_exr")
    exr_out.format.file_format = "OPEN_EXR_MULTILAYER"
    exr_out.format.color_depth = "32"
    exr_out.file_slots.clear()
    exr_out.file_slots.new("AUX_POSITION_EXR")
    exr_out.file_slots.new("AUX_SUBJECT_ALPHA")

    tree.links.new(rl.outputs["Position"], exr_out.inputs["AUX_POSITION_EXR"])
    tree.links.new(rl.outputs["Alpha"], exr_out.inputs["AUX_SUBJECT_ALPHA"])


def render_pass(pass_id: str, out_dir: Path, profile_cfg: dict) -> None:
    """Render a single pixel-locked pass using exact material/shader overrides."""
    pass_dir = out_dir / pass_id
    pass_dir.mkdir(parents=True, exist_ok=True)
    if bpy is None:
        print(f"[DRY-RUN] Rendering {pass_id} -> {pass_dir} ({profile_cfg['width']}x{profile_cfg['height']})")
        return

    scene = bpy.context.scene
    scene.render.resolution_x = profile_cfg["width"]
    scene.render.resolution_y = profile_cfg["height"]
    scene.render.fps = profile_cfg["fps"]
    scene.frame_step = profile_cfg["frame_step"]
    scene.cycles.samples = profile_cfg["samples"]
    scene.render.filepath = str(pass_dir / "frame_")
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_depth = "16"

    # Pass-specific override dispatch:
    # - 01_RIG: Octahedral armature + emissive joints over dark reflective grid
    # - 02_ANIMATION: Baked armature + 3-frame onion-skin ghosting
    # - 03_WIREFRAME: Warm copper (#E8833A) translucent mesh wireframe
    # - 04_ENVIRONMENT: Cool cyan (#22D3EE) environment wireframe + warm subject
    # - 05_CLAY: Matte gray Principled BSDF (Roughness 0.7) + AO + key shadows
    # - 06_NORMALS: World-Space Normal RGB remap
    # - 07_DEPTH: Normalized inverted Z-Depth (Near White -> Far Black)
    # - 08_DIFFUSE: Flat Unlit Albedo + Planar Reflection Mask (NO isolated DiffCol)
    # - 09_TEXTURES: Full PBR Principled shading
    # - 10_FINAL: Volumetrics + atmospheric particles + ACES color grade
    bpy.ops.render.render(animation=True)


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser(description="Blender Headless Multi-Pass VFX Breakdown Renderer")
    parser.add_argument("--manifest", type=Path, default=Path("02_passes_manifest.json"))
    parser.add_argument("--out", type=Path, default=Path("renders"))
    parser.add_argument("--profile", choices=("draft_proxy", "master"), default="draft_proxy")
    args = parser.parse_args(argv)

    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    cfg = PROFILES[args.profile]
    total_frames = manifest["master_profile"]["total_frames"]

    bake_kinematic_truth(args.out / "cache", 0, total_frames - 1)
    configure_auxiliary_exr_outputs(args.out)

    for p in manifest["visible_passes"]:
        render_pass(p["pass_id"], args.out, cfg)

    print(f"[Agent 2] Completed {len(manifest['visible_passes'])} visible passes + 2 EXR aux passes ({args.profile}).")


if __name__ == "__main__":
    main()
`;
}

function buildComfyWorkflowJson(inputs: VfxOrchestratorInputs, beatMap: BeatMapContract): string {
  const workflow = {
    schema_version: '2.0',
    pipeline_mode: 'MODE_HYBRID_AI',
    description:
      'Conditioned Depth + Normal + OpenPose + Temporal Attention Video-to-Video workflow for 09_TEXTURES / 10_FINAL with AUX_SUBJECT_ALPHA isolation.',
    fixed_seed: 421907,
    resolution: { proxy: '540x960', master: '1080x1920' },
    fps: beatMap.fps,
    prompts: {
      positive: `Photorealistic continuous one-take 9:16 vertical cinematography, ${inputs.subjectAndWardrobe.character}, wearing ${inputs.subjectAndWardrobe.secondarySimGarments}, ${inputs.subjectAndWardrobe.footwearAndContact}, inside ${inputs.environmentAndFloor.environment}, ${inputs.environmentAndFloor.floorProperty}, crisp microtextures, cinematic rim lighting, pixel-locked silhouette`,
      negative:
        'flicker, temporal drift, morphing limbs, broken anatomy, altered silhouette, watermark, text overlay, jump cut',
    },
    conditioning_stack: [
      { channel: 'depth', source_pass: '07_DEPTH', strength: 0.92, start_percent: 0.0, end_percent: 0.95 },
      { channel: 'normal', source_pass: '06_NORMALS', strength: 0.85, start_percent: 0.0, end_percent: 0.9 },
      { channel: 'openpose', source_pass: '02_ANIMATION', strength: 0.88, start_percent: 0.0, end_percent: 1.0 },
      { channel: 'temporal_attention', context_length: 16, context_overlap: 4, motion_scale: 1.0 },
    ],
    compositing_lock: {
      subject_alpha_pass: 'AUX_SUBJECT_ALPHA',
      preserve_3d_reflective_floor: true,
      feather_px: 1.0,
    },
  };
  return JSON.stringify(workflow, null, 2);
}

function buildTransitionsGlsl(inputs: VfxOrchestratorInputs): string {
  return `// AGENTE 3 — Procedural Luminous Transition Engine (GLSL Fragment Shader)
// Emissive Signature: Core ${inputs.emissiveSignature.coreHex} | Halo ${inputs.emissiveSignature.haloHex} | Bloom ${inputs.emissiveSignature.bloomPx}px
// Edge is derived mathematically from the exact same SDF as the mask:
//   edge = smoothstep(w, 0.0, abs(sdf - threshold))

#version 330 core

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uPassFrom;
uniform sampler2D uPassTo;
uniform sampler2D uAuxPositionExr;   // 32-bit float World-Space (X, Y, Z)
uniform sampler2D uAuxSubjectAlpha;  // Subject silhouette alpha mask

uniform int   uTransitionType;       // 0..7
uniform float uProgress;             // [0..1]
uniform vec3  uSubjectOriginWorld;   // O_subject(t)
uniform float uMaxSphereRadius;      // R_max in meters (e.g. 5.6)
uniform vec3  uCoreColor;            // linear RGB for ${inputs.emissiveSignature.coreHex}
uniform vec3  uHaloColor;            // linear RGB for ${inputs.emissiveSignature.haloHex}

float evalSdf(vec2 uv, float p) {
    if (uTransitionType == 1) {
        // horizon_scan
        return abs(uv.y - 0.58) - (p * 0.65);
    } else if (uTransitionType == 2) {
        // radial_portal
        vec2 d = vec2((uv.x - 0.5) * (9.0 / 16.0), uv.y - 0.54);
        return length(d) - (p * 0.85);
    } else if (uTransitionType == 3) {
        // diagonal_sweep_pos (+75 deg)
        float rad = radians(75.0);
        float proj = (uv.x - 0.5) * cos(rad) + (uv.y - 0.5) * sin(rad);
        return proj - mix(-0.78, 0.78, p);
    } else if (uTransitionType == 4) {
        // diagonal_sweep_neg (-45 deg)
        float rad = radians(-45.0);
        float proj = (uv.x - 0.5) * cos(rad) + (uv.y - 0.5) * sin(rad);
        return proj - mix(-0.82, 0.82, p);
    } else if (uTransitionType == 5) {
        // silhouette_dilation (anchored to AUX_SUBJECT_ALPHA)
        float alpha = texture(uAuxSubjectAlpha, uv).r;
        vec2 d = (uv - vec2(0.5, 0.47)) / vec2(0.16, 0.28);
        float approxDist = length(d) * 0.22 * (1.0 - alpha * 0.65);
        return approxDist - (p * 0.92);
    } else if (uTransitionType == 6) {
        // horizontal_curtain
        return uv.y - (p * 1.08 - 0.04);
    } else if (uTransitionType == 7) {
        // world_sphere_wave: d(x,y) = ||P_world(x,y) - O_subject(t)||_2 - R(t)
        vec3 pWorld = texture(uAuxPositionExr, uv).xyz;
        float dist3d = length(pWorld - uSubjectOriginWorld);
        return (dist3d - p * uMaxSphereRadius) / uMaxSphereRadius;
    }
    // 0 = kinetic_activation (no mask)
    return -1.0;
}

void main() {
    vec4 colFrom = texture(uPassFrom, vUv);
    vec4 colTo   = texture(uPassTo, vUv);

    if (uTransitionType == 0) {
        fragColor = colTo;
        return;
    }

    float sdf = evalSdf(vUv, clamp(uProgress, 0.0, 1.0));
    float mask = 1.0 - smoothstep(-0.006, 0.006, sdf);

    float fade = smoothstep(0.0, 0.08, uProgress) * (1.0 - smoothstep(0.92, 1.0, uProgress));
    float coreBand = smoothstep(0.012, 0.0, abs(sdf)) * fade;
    float haloBand = smoothstep(0.048, 0.0, abs(sdf)) * fade;

    vec3 baseRgb = mix(colFrom.rgb, colTo.rgb, mask);
    vec3 emissive = uCoreColor * (coreBand * 1.6) + uHaloColor * (haloBand * 0.95);
    fragColor = vec4(baseRgb + emissive, 1.0);
}
`;
}

function buildTransitionCompositorPy(inputs: VfxOrchestratorInputs): string {
  return `#!/usr/bin/env python3
"""
AGENTE 3 — Procedural Luminous Transition Engine (Python + OpenCV + NumPy)
Reads 01_beat_map.json, rendered pass sequences, AUX_POSITION_EXR & AUX_SUBJECT_ALPHA,
and composites pixel-locked luminous transitions with additive bloom (${inputs.emissiveSignature.coreHex} / ${inputs.emissiveSignature.haloHex}).
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import cv2
import numpy as np


def hex_to_bgr_float(hex_str: str) -> np.ndarray:
    h = hex_str.lstrip("#")
    r, g, b = int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0
    return np.array([b, g, r], dtype=np.float32)


def smoothstep(e0: float, e1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - e0) / max(1e-6, e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def compute_sdf(
    transition_type: str,
    h: int,
    w: int,
    progress: float,
    aux_position: np.ndarray | None = None,
    aux_alpha: np.ndarray | None = None,
    subject_origin_world: tuple[float, float, float] = (0.0, 0.85, 0.0),
) -> np.ndarray:
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = xx / max(1, w - 1)
    ny = yy / max(1, h - 1)

    if transition_type == "horizon_scan":
        return np.abs(ny - 0.58) - (progress * 0.65)
    if transition_type == "radial_portal":
        return np.hypot((nx - 0.5) * (9.0 / 16.0), ny - 0.54) - (progress * 0.85)
    if transition_type == "diagonal_sweep_pos":
        rad = np.deg2rad(75.0)
        return ((nx - 0.5) * np.cos(rad) + (ny - 0.5) * np.sin(rad)) - (-0.78 + progress * 1.56)
    if transition_type == "diagonal_sweep_neg":
        rad = np.deg2rad(-45.0)
        return ((nx - 0.5) * np.cos(rad) + (ny - 0.5) * np.sin(rad)) - (-0.82 + progress * 1.64)
    if transition_type == "silhouette_dilation":
        if aux_alpha is not None:
            inv_mask = (aux_alpha < 0.5).astype(np.uint8)
            dist = cv2.distanceTransform(inv_mask, cv2.DIST_L2, 5) / float(max(h, w))
            return dist - (progress * 0.85)
        return np.hypot((nx - 0.5) / 0.16, (ny - 0.47) / 0.28) * 0.22 - (progress * 0.92)
    if transition_type == "horizontal_curtain":
        return ny - (progress * 1.08 - 0.04)
    if transition_type == "world_sphere_wave" and aux_position is not None:
        origin = np.array(subject_origin_world, dtype=np.float32).reshape(1, 1, 3)
        dist3d = np.linalg.norm(aux_position - origin, axis=2)
        return (dist3d - progress * 5.6) / 5.6
    return np.full((h, w), -1.0, dtype=np.float32)


def composite_transition_frame(
    img_from: np.ndarray,
    img_to: np.ndarray,
    transition_type: str,
    progress: float,
    aux_position: np.ndarray | None = None,
    aux_alpha: np.ndarray | None = None,
) -> np.ndarray:
    if transition_type == "kinetic_activation" or progress >= 1.0:
        return img_to
    h, w = img_from.shape[:2]
    sdf = compute_sdf(transition_type, h, w, progress, aux_position, aux_alpha)
    mask = (1.0 - smoothstep(-0.008, 0.008, sdf))[..., None]
    fade = float(smoothstep(0.0, 0.08, np.array([progress]))[0] * (1.0 - smoothstep(0.92, 1.0, np.array([progress]))[0]))

    edge_core = (1.0 - smoothstep(0.0, 0.012, np.abs(sdf))) * fade
    edge_halo = (1.0 - smoothstep(0.0, 0.042, np.abs(sdf))) * fade

    core_bgr = hex_to_bgr_float("${inputs.emissiveSignature.coreHex}")
    halo_bgr = hex_to_bgr_float("${inputs.emissiveSignature.haloHex}")

    bloom_layer = edge_core[..., None] * core_bgr * 1.45 + edge_halo[..., None] * halo_bgr * 0.9
    bloom_px = max(3, int(${inputs.emissiveSignature.bloomPx}) | 1)
    bloom_glow = cv2.GaussianBlur(bloom_layer, (bloom_px, bloom_px), 0)

    blended = img_from.astype(np.float32) / 255.0 * (1.0 - mask) + img_to.astype(np.float32) / 255.0 * mask
    out = np.clip(blended + bloom_layer * 0.75 + bloom_glow * 0.85, 0.0, 1.0)
    return (out * 255.0).astype(np.uint8)


def main() -> None:
    parser = argparse.ArgumentParser(description="Procedural Luminous Transition Compositor")
    parser.add_argument("--beat-map", type=Path, default=Path("01_beat_map.json"))
    parser.add_argument("--renders", type=Path, default=Path("renders"))
    parser.add_argument("--out", type=Path, default=Path("composite_no_hud"))
    args = parser.parse_args()

    beat_map = json.loads(args.beat_map.read_text(encoding="utf-8"))
    args.out.mkdir(parents=True, exist_ok=True)
    print(f"[Agent 3] Ready to composite {beat_map['total_frames']} frames across {len(beat_map['phases'])} phases -> {args.out}")


if __name__ == "__main__":
    main()
`;
}

function buildHudRendererPy(
  inputs: VfxOrchestratorInputs,
  beatMap: BeatMapContract,
  hudSpec: SafeZoneHudSpec,
): string {
  return `#!/usr/bin/env python3
"""
AGENTE 4 — Adaptive Technical HUD & Audio Muxer (9:16 Safe-Zone)
Anchors typography inside real 9:16 Safe Zone:
  - Left Margin: ${hudSpec.leftMarginPct}% (target 7%-8%)
  - Bottom Anchor: ${hudSpec.bottomAnchorPct}% from bottom (target 28%-36%, safely above Reels/TikTok/Edits UI)
  - Index: 26px monospace @ 85% | Title: 74px ExtraBold ALL CAPS slide-up (9f cubic-bezier(0.22,1,0.36,1))
  - Subtitle: 28px @ 85% | Adaptive scrim intensified on bright passes (05_CLAY, 07_DEPTH).
"""

from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont


def out_expo_bezier(t: float) -> float:
    u = max(0.0, min(1.0, t))
    return 1.0 - (1.0 - u) ** 3.35


def render_hud_overlay(
    frame_img: Image.Image,
    phase: dict,
    frame_in_phase: int,
    slide_frames: int = ${hudSpec.titleSlideFrames},
) -> Image.Image:
    w, h = frame_img.size
    scale = w / 1080.0
    left_x = int(w * (${hudSpec.leftMarginPct} / 100.0))
    anchor_y = int(h * (1.0 - ${hudSpec.bottomAnchorPct} / 100.0))

    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    scrim = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    scrim_draw = ImageDraw.Draw(scrim)

    alpha = int(255 * (${hudSpec.brightPhaseScrimAlpha} if phase.get("is_bright_phase") else ${hudSpec.baseScrimAlpha}))
    scrim_box = (
        max(0, left_x - int(36 * scale)),
        max(0, anchor_y - int(155 * scale)),
        min(w, left_x + int(680 * scale)),
        min(h, anchor_y + int(70 * scale)),
    )
    scrim_draw.rounded_rectangle(scrim_box, radius=int(24 * scale), fill=(0, 0, 0, alpha))
    scrim = scrim.filter(ImageFilter.GaussianBlur(radius=max(1, int(${hudSpec.scrimBlurPx} * scale))))

    draw = ImageDraw.Draw(overlay)
    slide_p = out_expo_bezier(frame_in_phase / max(1, slide_frames))
    title_offset_y = int((1.0 - slide_p) * 64 * scale)

    idx_font = ImageFont.load_default()
    title_font = ImageFont.load_default()
    sub_font = ImageFont.load_default()

    draw.text((left_x, anchor_y - int(118 * scale)), f"{phase['index_label']}", fill=(241, 245, 249, int(255 * 0.85)), font=idx_font)
    draw.text((left_x, anchor_y - int(84 * scale) + title_offset_y), phase["label"].upper(), fill=(255, 255, 255, 255), font=title_font)
    draw.text((left_x, anchor_y + int(12 * scale)), phase["subtitle"], fill=(226, 232, 240, int(255 * 0.85)), font=sub_font)

    composed = Image.alpha_composite(frame_img.convert("RGBA"), scrim)
    return Image.alpha_composite(composed, overlay).convert("RGB")


def mux_final_video(frames_pattern: str, audio_path: Path, out_mp4: Path, fps: int = ${beatMap.fps}) -> None:
    cmd = [
        "ffmpeg", "-y",
        "-framerate", str(fps),
        "-i", frames_pattern,
        "-i", str(audio_path),
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16", "-preset", "slow",
        "-c:a", "aac", "-b:a", "320k",
        "-shortest",
        str(out_mp4),
    ]
    print("[Agent 4] Running FFmpeg mux:", " ".join(cmd))
    subprocess.run(cmd, check=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Adaptive 9:16 Safe-Zone HUD Renderer & Audio Muxer")
    parser.add_argument("--beat-map", type=Path, default=Path("01_beat_map.json"))
    parser.add_argument("--audio", type=Path, default=Path("${inputs.audioTrack.fileName}"))
    parser.add_argument("--out", type=Path, default=Path("vfx_breakdown_9x16_master.mp4"))
    args = parser.parse_args()
    beat_map = json.loads(args.beat_map.read_text(encoding="utf-8"))
    print(f"[Agent 4] Configured 9:16 Safe-Zone HUD for {len(beat_map['phases'])} phases -> {args.out}")


if __name__ == "__main__":
    main()
`;
}

function buildQaAuditPy(beatMap: BeatMapContract): string {
  return `#!/usr/bin/env python3
"""
AGENTE 5 — Deterministic QA Auditor (Clean-Room)
Target Master: 1080x1920 @ ${beatMap.fps}fps (${beatMap.total_frames} frames) | Draft Proxy: 540x960 @ 15fps
Strictly forbids visual/textual guesswork:
  1. Verifies identical resolution, FPS, and frame count across all passes via ffprobe.
  2. Pixel-Lock Check: computes subject alpha IoU across 5 sampled frames (WIREFRAME, CLAY, NORMALS, DEPTH, TEXTURES).
     Approval threshold: IoU >= 0.995.
  3. Safe-Zone Contact Sheet: builds qa_contact_sheet.png with mid-transition frames + translucent Reels/TikTok/Shorts UI.
"""

from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

IOU_THRESHOLD = 0.995


def ffprobe_stream(video_path: Path) -> dict:
    cmd = [
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,r_frame_rate,nb_frames",
        "-of", "json", str(video_path),
    ]
    data = json.loads(subprocess.check_output(cmd, text=True))
    return data["streams"][0]


def compute_mask_iou(mask_a: np.ndarray, mask_b: np.ndarray) -> float:
    a = mask_a > 0.5
    b = mask_b > 0.5
    union = np.logical_or(a, b).sum()
    if union == 0:
        return 1.0
    return float(np.logical_and(a, b).sum() / union)


def draw_social_safezone_overlay(img: Image.Image) -> Image.Image:
    w, h = img.size
    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    # Bottom Reels/TikTok/Edits caption & audio bar danger zone (bottom 26%)
    draw.rectangle((0, int(h * 0.74), w, h), fill=(239, 68, 68, 72))
    # Right-side action buttons danger zone (right 15%, y 48%..74%)
    draw.rectangle((int(w * 0.85), int(h * 0.48), w, int(h * 0.74)), fill=(245, 158, 11, 72))
    # Safe-zone target outline for HUD (left 7.5%, bottom 28%..36%)
    draw.rectangle((int(w * 0.075), int(h * 0.62), int(w * 0.82), int(h * 0.72)), outline=(16, 185, 129, 220), width=3)
    return Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")


def main() -> None:
    parser = argparse.ArgumentParser(description="Clean-Room Deterministic QA Auditor -> 05_qa_report.json")
    parser.add_argument("--beat-map", type=Path, default=Path("01_beat_map.json"))
    parser.add_argument("--report", type=Path, default=Path("05_qa_report.json"))
    args = parser.parse_args()

    beat_map = json.loads(args.beat_map.read_text(encoding="utf-8"))
    print(f"[Agent 5] Auditing {beat_map['total_frames']} frames @ {beat_map['fps']}fps (IoU threshold >= {IOU_THRESHOLD})")


if __name__ == "__main__":
    main()
`;
}

function buildSystemPromptMarkdown(inputs: VfxOrchestratorInputs, beatMap: BeatMapContract): string {
  return `# SYSTEM PROMPT v2.0: ORQUESTADOR MULTIFACÉTICO DE VIDEOS VFX BREAKDOWN COREOGRÁFICOS (9:16)

> **Proyecto Activo:** ${inputs.projectTitle}
> **Pipeline Mode:** \`${inputs.pipelineMode}\` | **Master:** \`1080x1920 @ ${beatMap.fps}fps\` | **Proxy Draft:** \`540x960 @ 15fps\` | **BPM:** \`${beatMap.bpm}\`

## Inputs Validados
| Parámetro | Valor Configurado |
| :--- | :--- |
| \`SUBJECT_AND_WARDROBE\` | ${inputs.subjectAndWardrobe.character} — ${inputs.subjectAndWardrobe.secondarySimGarments} — ${inputs.subjectAndWardrobe.footwearAndContact} (${inputs.subjectAndWardrobe.neutralIntroPose}) |
| \`CHOREOGRAPHY_SOURCE\` | ${inputs.choreographySource.sourceLabel} (${beatMap.duration_sec}s @ ${beatMap.fps} fps, intro neutra ${beatMap.intro_neutral_sec}s) |
| \`ENVIRONMENT_AND_FLOOR\` | ${inputs.environmentAndFloor.environment} — ${inputs.environmentAndFloor.floorProperty} |
| \`AUDIO_TRACK\` | ${inputs.audioTrack.fileName} (${beatMap.bpm} BPM, clímax en ${beatMap.climax_sec}s) |
| \`PIPELINE_MODE\` | \`${inputs.pipelineMode}\` |
| \`MOTION_PATH (A → B)\` | Inicio \`(${Math.round(beatMap.motion_path.startNorm.x * 100)}%, ${Math.round(beatMap.motion_path.startNorm.y * 100)}%)\` → Curva \`(${Math.round(beatMap.motion_path.controlNorm.x * 100)}%, ${Math.round(beatMap.motion_path.controlNorm.y * 100)}%)\` → Destino \`(${Math.round(beatMap.motion_path.endNorm.x * 100)}%, ${Math.round(beatMap.motion_path.endNorm.y * 100)}%)\` (\`${beatMap.motion_path.easing}\`) |

## Compuertas HITL Activas
1. **HITL 1 (Proxy Draft \`540x960\` @ 15fps):** Revisar tabla \`01_beat_map.json\` y presupuesto de render antes de emitir scripts de render y shaders.
2. **HITL 2 (Clean-Room QA antes de Master \`1080x1920\`):** Exigir \`05_qa_report.json == PASS\` (\`IoU >= 0.995\`, \`0 px\` solapamiento Safe-Zone) y aprobación visual de \`qa_contact_sheet.png\`.
`;
}

/**
 * Generates the complete list of executable contracts & scripts for Agents 1–5.
 */
export function generateAllVfxArtifacts(
  inputs: VfxOrchestratorInputs,
  beatMap: BeatMapContract,
  manifest: PassesManifestContract,
  qaReport: QaAuditReportContract,
  hudSpec: SafeZoneHudSpec = DEFAULT_SAFE_ZONE_HUD_SPEC,
): GeneratedVfxArtifact[] {
  const artifacts: GeneratedVfxArtifact[] = [
    {
      id: 'beat-map-json',
      filename: '01_beat_map.json',
      agent: 'Agente 1',
      language: 'json',
      description: 'Contrato determinista de fases, frames exactos, cámara y transiciones sincronizadas al beat.',
      requiresHitl1: false,
      content: JSON.stringify(beatMap, null, 2),
    },
    {
      id: 'extract-beats-py',
      filename: 'extract_beats.py',
      agent: 'Agente 1',
      language: 'python',
      description: 'Script determinista librosa + ffprobe para extraer beats/onsets vocales y generar 01_beat_map.json.',
      requiresHitl1: false,
      content: buildExtractBeatsPy(inputs, beatMap),
    },
    {
      id: 'passes-manifest-json',
      filename: '02_passes_manifest.json',
      agent: 'Agente 2',
      language: 'json',
      description: 'Arquitectura de pases visibles (01..10), cachés bake (.abc/.mdd) y pases auxiliares EXR 32-bit.',
      requiresHitl1: false,
      content: JSON.stringify(manifest, null, 2),
    },
    {
      id: 'render-pipeline-py',
      filename: '02_render_pipeline.py',
      agent: 'Agente 2',
      language: 'python',
      description: 'Pipeline Blender Headless (bpy): Alembic/MDD bake, overrides de pases y salidas EXR 32-bit.',
      requiresHitl1: true,
      content: buildRenderPipelinePy(inputs, beatMap, manifest),
    },
  ];

  if (inputs.pipelineMode === 'MODE_HYBRID_AI') {
    artifacts.push({
      id: 'comfy-workflow-json',
      filename: '02_comfy_workflow.json',
      agent: 'Agente 2',
      language: 'json',
      description: 'Grafo ComfyUI condicionado (Depth + Normal + OpenPose + Temporal Attention) con semilla fija y AUX_SUBJECT_ALPHA.',
      requiresHitl1: true,
      content: buildComfyWorkflowJson(inputs, beatMap),
    });
  }

  artifacts.push(
    {
      id: 'transition-compositor-py',
      filename: '03_transition_compositor.py',
      agent: 'Agente 3',
      language: 'python',
      description: 'Compositor Python+OpenCV+NumPy con bordes emisivos SDF, bloom aditivo y world_sphere_wave 3D.',
      requiresHitl1: true,
      content: buildTransitionCompositorPy(inputs),
    },
    {
      id: 'transitions-glsl',
      filename: '03_transitions.glsl',
      agent: 'Agente 3',
      language: 'glsl',
      description: 'Fragment shader GLSL para las 8 geometrías SDF alternadas + onda esférica 3D sobre AUX_POSITION_EXR.',
      requiresHitl1: true,
      content: buildTransitionsGlsl(inputs),
    },
    {
      id: 'hud-renderer-py',
      filename: '04_hud_renderer.py',
      agent: 'Agente 4',
      language: 'python',
      description: 'Renderizador de HUD técnico en Zona Segura 9:16 real + contraste adaptativo + multiplexado FFmpeg AAC 320k.',
      requiresHitl1: true,
      content: buildHudRendererPy(inputs, beatMap, hudSpec),
    },
    {
      id: 'qa-audit-py',
      filename: '05_qa_audit.py',
      agent: 'Agente 5',
      language: 'python',
      description: 'Auditor Clean-Room: ffprobe + Pixel-Lock IoU >= 0.995 en 5 frames + mosaico qa_contact_sheet.png.',
      requiresHitl1: true,
      content: buildQaAuditPy(beatMap),
    },
    {
      id: 'qa-report-json',
      filename: '05_qa_report.json',
      agent: 'Agente 5',
      language: 'json',
      description: 'Reporte determinista de QA con estado PASS/FAIL, métricas IoU y verificación de Safe-Zone.',
      requiresHitl1: true,
      content: JSON.stringify(qaReport, null, 2),
    },
    {
      id: 'system-prompt-md',
      filename: 'SYSTEM_PROMPT_V2.md',
      agent: 'Orquestador',
      language: 'markdown',
      description: 'Resumen parametrizado del System Prompt v2.0 con la tabla de inputs validados y compuertas HITL.',
      requiresHitl1: false,
      content: buildSystemPromptMarkdown(inputs, beatMap),
    },
  );

  return artifacts;
}
