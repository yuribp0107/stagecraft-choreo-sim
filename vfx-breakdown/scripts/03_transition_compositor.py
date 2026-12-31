#!/usr/bin/env python3
"""
AGENTE 3 — Procedural Luminous Transition Engine
Composites pixel-locked VFX breakdown passes using non-repeating alternating SDF transitions
with emissive bloom (#FFF3C4 core + #FF8C24 halo) mathematically derived from the mask SDF,
including real 3D world_sphere_wave evaluated over AUX_POSITION_EXR.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import cv2
import numpy as np


def hex_to_bgr(hex_color: str) -> np.ndarray:
    h = hex_color.lstrip("#")
    r, g, b = int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0
    return np.array([b, g, r], dtype=np.float32)


def smoothstep(e0: float, e1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - e0) / max(1e-6, e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def evaluate_sdf(
    transition_type: str,
    h: int,
    w: int,
    progress: float,
    aux_position: np.ndarray | None = None,
    aux_alpha: np.ndarray | None = None,
    subject_origin: tuple[float, float, float] = (0.0, 0.85, 0.0),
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
            inv = (aux_alpha < 0.5).astype(np.uint8)
            dist = cv2.distanceTransform(inv, cv2.DIST_L2, 5) / float(max(h, w))
            return dist - (progress * 0.85)
        return np.hypot((nx - 0.5) / 0.16, (ny - 0.47) / 0.28) * 0.22 - (progress * 0.92)
    if transition_type == "horizontal_curtain":
        return ny - (progress * 1.08 - 0.04)
    if transition_type == "world_sphere_wave" and aux_position is not None:
        origin = np.array(subject_origin, dtype=np.float32).reshape(1, 1, 3)
        dist3d = np.linalg.norm(aux_position - origin, axis=2)
        return (dist3d - progress * 5.6) / 5.6
    return np.full((h, w), -1.0, dtype=np.float32)


def composite_pair(
    img_from: np.ndarray,
    img_to: np.ndarray,
    transition_type: str,
    progress: float,
    core_hex: str = "#FFF3C4",
    halo_hex: str = "#FF8C24",
    bloom_px: int = 22,
    aux_position: np.ndarray | None = None,
    aux_alpha: np.ndarray | None = None,
) -> np.ndarray:
    if transition_type == "kinetic_activation" or progress >= 1.0:
        return img_to
    h, w = img_from.shape[:2]
    sdf = evaluate_sdf(transition_type, h, w, progress, aux_position, aux_alpha)
    mask = (1.0 - smoothstep(-0.008, 0.008, sdf))[..., None]
    fade = float(
        smoothstep(0.0, 0.08, np.array([progress]))[0]
        * (1.0 - smoothstep(0.92, 1.0, np.array([progress]))[0])
    )
    edge_core = (1.0 - smoothstep(0.0, 0.012, np.abs(sdf))) * fade
    edge_halo = (1.0 - smoothstep(0.0, 0.042, np.abs(sdf))) * fade

    bloom_layer = edge_core[..., None] * hex_to_bgr(core_hex) * 1.45 + edge_halo[..., None] * hex_to_bgr(halo_hex) * 0.9
    ksize = max(3, int(bloom_px) | 1)
    glow = cv2.GaussianBlur(bloom_layer, (ksize, ksize), 0)

    blended = (
        img_from.astype(np.float32) / 255.0 * (1.0 - mask)
        + img_to.astype(np.float32) / 255.0 * mask
    )
    out = np.clip(blended + bloom_layer * 0.75 + glow * 0.85, 0.0, 1.0)
    return (out * 255.0).astype(np.uint8)


def main() -> None:
    parser = argparse.ArgumentParser(description="Agent 3 — Procedural Luminous Transition Compositor")
    parser.add_argument("--beat-map", type=Path, required=True)
    parser.add_argument("--renders", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=Path("composite_no_hud"))
    parser.add_argument("--core-hex", default="#FFF3C4")
    parser.add_argument("--halo-hex", default="#FF8C24")
    parser.add_argument("--bloom-px", type=int, default=22)
    args = parser.parse_args()

    beat_map = json.loads(args.beat_map.read_text(encoding="utf-8"))
    args.out.mkdir(parents=True, exist_ok=True)

    phases = beat_map["phases"]
    total = int(beat_map["total_frames"])
    processed = 0

    for frame_idx in range(total):
        active_idx = 0
        for idx, p in enumerate(phases):
            if p["start_frame"] <= frame_idx <= p["end_frame"]:
                active_idx = idx
                break

        phase = phases[active_idx]
        to_path = args.renders / phase["phase_id"] / f"frame_{frame_idx:04d}.png"
        if not to_path.exists():
            continue

        img_to = cv2.imread(str(to_path), cv2.IMREAD_COLOR)
        frames_in = frame_idx - phase["start_frame"]
        trans_len = int(phase["transition_duration_frames"])

        if active_idx > 0 and trans_len > 0 and frames_in < trans_len:
            prev_phase = phases[active_idx - 1]
            from_path = args.renders / prev_phase["phase_id"] / f"frame_{frame_idx:04d}.png"
            img_from = cv2.imread(str(from_path), cv2.IMREAD_COLOR) if from_path.exists() else img_to
            progress = (frames_in + 0.5) / float(trans_len)
            out_img = composite_pair(
                img_from,
                img_to,
                phase["transition_type"],
                progress,
                core_hex=args.core_hex,
                halo_hex=args.halo_hex,
                bloom_px=args.bloom_px,
            )
        else:
            out_img = img_to

        cv2.imwrite(str(args.out / f"frame_{frame_idx:04d}.png"), out_img)
        processed += 1

    print(f"[Agent 3] Composited {processed}/{total} frames into {args.out}")


if __name__ == "__main__":
    main()
