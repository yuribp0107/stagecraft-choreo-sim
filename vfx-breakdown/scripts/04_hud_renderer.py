#!/usr/bin/env python3
"""
AGENTE 4 — Adaptive Technical HUD & Audio Muxer (9:16 Safe Zone)
Draws the programmatic HUD inside the real 9:16 Safe Zone:
  - Left margin: 7.5% (within 7%-8%)
  - Bottom anchor: 32% from bottom (within 28%-36%, safely above Reels/TikTok/Edits overlays)
  - Adaptive radial/soft backdrop scrim intensified on bright phases (05_CLAY, 07_DEPTH)
  - Muxes final sequence with lossless/AAC 320k audio via FFmpeg.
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


def load_font(size: int, bold: bool = False) -> ImageFont.ImageFont:
    candidates = (
        ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]
        if bold
        else ["/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"]
    )
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size=max(10, size))
    return ImageFont.load_default()


def draw_adaptive_hud(frame: Image.Image, phase: dict, frame_in_phase: int, slide_frames: int = 9) -> Image.Image:
    w, h = frame.size
    scale = w / 1080.0
    left_x = int(w * 0.075)
    anchor_y = int(h * 0.68)  # 32% from bottom -> strictly inside 28%-36%

    scrim = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    scrim_draw = ImageDraw.Draw(scrim)
    scrim_alpha = int(255 * (0.68 if phase.get("is_bright_phase") else 0.45))
    scrim_draw.rounded_rectangle(
        (
            max(0, left_x - int(36 * scale)),
            max(0, anchor_y - int(155 * scale)),
            min(w, left_x + int(680 * scale)),
            min(h, anchor_y + int(72 * scale)),
        ),
        radius=int(24 * scale),
        fill=(0, 0, 0, scrim_alpha),
    )
    scrim = scrim.filter(ImageFilter.GaussianBlur(radius=max(1, int(18 * scale))))

    hud = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(hud)

    idx_font = load_font(int(26 * scale), bold=False)
    title_font = load_font(int(74 * scale), bold=True)
    sub_font = load_font(int(28 * scale), bold=False)

    slide = out_expo_bezier(frame_in_phase / max(1, slide_frames))
    title_dy = int((1.0 - slide) * 64 * scale)

    draw.text((left_x, anchor_y - int(118 * scale)), str(phase["index_label"]), fill=(241, 245, 249, 217), font=idx_font)

    # Overflow-hidden vertical clip for title slide-up
    clip_h = int(96 * scale)
    title_layer = Image.new("RGBA", (w, clip_h), (0, 0, 0, 0))
    t_draw = ImageDraw.Draw(title_layer)
    t_draw.text((left_x, title_dy), str(phase["label"]).upper(), fill=(255, 255, 255, 255), font=title_font)
    hud.alpha_composite(title_layer, dest=(0, anchor_y - int(84 * scale)))

    draw.text((left_x, anchor_y + int(16 * scale)), str(phase["subtitle"]), fill=(226, 232, 240, 217), font=sub_font)

    merged = Image.alpha_composite(frame.convert("RGBA"), scrim)
    return Image.alpha_composite(merged, hud).convert("RGB")


def mux_with_audio(frames_dir: Path, audio_path: Path, out_mp4: Path, fps: int) -> None:
    cmd = [
        "ffmpeg",
        "-y",
        "-framerate",
        str(fps),
        "-i",
        str(frames_dir / "frame_%04d.png"),
        "-i",
        str(audio_path),
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        "16",
        "-preset",
        "slow",
        "-c:a",
        "aac",
        "-b:a",
        "320k",
        "-shortest",
        str(out_mp4),
    ]
    subprocess.run(cmd, check=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Agent 4 — 9:16 Safe-Zone Adaptive HUD & Audio Muxer")
    parser.add_argument("--beat-map", type=Path, required=True)
    parser.add_argument("--frames-dir", type=Path, required=True)
    parser.add_argument("--hud-frames-out", type=Path, default=Path("composite_with_hud"))
    parser.add_argument("--audio", type=Path, required=False)
    parser.add_argument("--out", type=Path, default=Path("vfx_breakdown_9x16.mp4"))
    args = parser.parse_args()

    beat_map = json.loads(args.beat_map.read_text(encoding="utf-8"))
    phases = beat_map["phases"]
    args.hud_frames_out.mkdir(parents=True, exist_ok=True)

    count = 0
    for frame_idx in range(int(beat_map["total_frames"])):
        src = args.frames_dir / f"frame_{frame_idx:04d}.png"
        if not src.exists():
            continue
        phase = next((p for p in phases if p["start_frame"] <= frame_idx <= p["end_frame"]), phases[-1])
        img = Image.open(src)
        out_img = draw_adaptive_hud(img, phase, frame_idx - int(phase["start_frame"]))
        out_img.save(args.hud_frames_out / f"frame_{frame_idx:04d}.png")
        count += 1

    print(f"[Agent 4] Rendered 9:16 Safe-Zone HUD onto {count} frames -> {args.hud_frames_out}")
    if args.audio and count > 0:
        mux_with_audio(args.hud_frames_out, args.audio, args.out, int(beat_map["fps"]))
        print(f"[Agent 4] Muxed final video -> {args.out}")


if __name__ == "__main__":
    main()
