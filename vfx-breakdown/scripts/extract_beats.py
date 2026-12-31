#!/usr/bin/env python3
"""
AGENTE 1 — Beat-Sync & Shot Director
Deterministic audio beat & onset analyzer using librosa + ffprobe.
Produces 01_beat_map.json with exact integer frames, 1.5-2.0s neutral intro pose,
1.2-2.0s beat-aligned transitions, and alternating non-repeating transition geometries.
"""

from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path
from typing import Any

PHASES_TEMPLATE: list[tuple[str, str, str, str, str, bool]] = [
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
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        str(audio_path),
    ]
    return float(subprocess.check_output(cmd, text=True).strip())


def build_beat_map_from_audio(
    audio_path: Path,
    fps: int = 30,
    include_final: bool = True,
    intro_neutral_sec: float = 1.75,
    intro_pose: str = "A-pose",
    pipeline_mode: str = "MODE_3D_PURE",
) -> dict[str, Any]:
    import librosa
    import numpy as np

    duration_sec = probe_audio_duration(audio_path)
    y, sr = librosa.load(str(audio_path), sr=None, mono=True)
    tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr)
    beat_times = librosa.frames_to_time(beat_frames, sr=sr)

    onset_env = librosa.onset.onset_strength(y=y, sr=sr)
    onset_times = librosa.times_like(onset_env, sr=sr)
    half = len(onset_env) // 2
    climax_idx = int(np.argmax(onset_env[half:]) + half) if len(onset_env) > 2 else 0
    climax_sec = float(onset_times[climax_idx]) if len(onset_times) else duration_sec * 0.8

    active = PHASES_TEMPLATE if include_final else PHASES_TEMPLATE[:9]
    intro_clamped = max(1.5, min(2.0, intro_neutral_sec))
    boundaries: list[float] = [0.0, round(intro_clamped, 3)]

    for _ in range(2, len(active)):
        prev = boundaries[-1]
        candidates = beat_times[(beat_times >= prev + 1.2) & (beat_times <= prev + 2.0)]
        if len(candidates) > 0:
            best = max(
                candidates,
                key=lambda t: float(
                    onset_env[min(len(onset_env) - 1, int(np.searchsorted(onset_times, t)))]
                ),
            )
            boundaries.append(round(float(best), 3))
        else:
            boundaries.append(round(prev + 1.6, 3))

    final_end = round(min(duration_sec, boundaries[-1] + 1.8), 3)
    boundaries.append(max(final_end, boundaries[-1] + 1.2))

    total_frames = max(1, int(round(boundaries[-1] * fps)))
    trans_frames = 22 if fps == 60 else 12
    phases: list[dict[str, Any]] = []

    for i, (pid, idx_lbl, lbl, sub, t_type, bright) in enumerate(active):
        start_f = 0 if i == 0 else phases[-1]["end_frame"] + 1
        end_f = (
            total_frames - 1
            if i == len(active) - 1
            else max(start_f + int(1.1 * fps), int(round(boundaries[i + 1] * fps)) - 1)
        )
        phases.append(
            {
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
                "transition_duration_frames": 0
                if i == 0 or t_type == "kinetic_activation"
                else trans_frames,
                "is_bright_phase": bright,
            }
        )

    return {
        "schema_version": "2.0",
        "pipeline_mode": pipeline_mode,
        "fps": fps,
        "total_frames": total_frames,
        "duration_sec": round(total_frames / fps, 3),
        "bpm": round(float(np.atleast_1d(tempo)[0]), 2),
        "climax_sec": round(climax_sec, 3),
        "audio_source": audio_path.name,
        "intro_neutral_pose": intro_pose,
        "intro_neutral_sec": round(intro_clamped, 3),
        "camera_framing": {
            "xMinNorm": 0.25,
            "xMaxNorm": 0.75,
            "yMinNorm": 0.22,
            "yMaxNorm": 0.72,
            "orbitStartDeg": -24,
            "orbitEndDeg": 38,
            "dollyStartMeters": 4.8,
            "dollyEndMeters": 3.6,
        },
        "phases": phases,
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Agent 1 — Deterministic beat & onset extractor -> 01_beat_map.json"
    )
    parser.add_argument("--audio", type=Path, required=True, help="Local audio file (.wav/.mp3)")
    parser.add_argument("--out", type=Path, default=Path("01_beat_map.json"))
    parser.add_argument("--fps", type=int, choices=(30, 60), default=30)
    parser.add_argument("--intro-sec", type=float, default=1.75)
    parser.add_argument("--intro-pose", choices=("T-pose", "A-pose"), default="A-pose")
    parser.add_argument("--mode", choices=("MODE_3D_PURE", "MODE_HYBRID_AI"), default="MODE_3D_PURE")
    parser.add_argument("--no-final", action="store_true", help="Stop at 09_TEXTURES")
    args = parser.parse_args()

    beat_map = build_beat_map_from_audio(
        audio_path=args.audio,
        fps=args.fps,
        include_final=not args.no_final,
        intro_neutral_sec=args.intro_sec,
        intro_pose=args.intro_pose,
        pipeline_mode=args.mode,
    )
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(beat_map, indent=2), encoding="utf-8")
    print(
        f"[Agent 1] Generated {args.out}: {beat_map['total_frames']} frames @ {beat_map['fps']}fps "
        f"({beat_map['bpm']} BPM, climax @ {beat_map['climax_sec']}s)"
    )


if __name__ == "__main__":
    main()
