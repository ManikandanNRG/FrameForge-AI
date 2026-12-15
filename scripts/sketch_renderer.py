"""Progressive Sketch & Virtual Pen-Plotter Renderer (Cinema Scene Sketch).

Converts ANY uploaded still image (3-panel Tamil cinema art, portrait, drawing,
or photograph) into a 1080x1920 9:16 progressive drawing reveal MP4:
  Stage 1: Nearest-neighbor contour-ordered ink/pencil outline drawing
  Stage 2: Graphite pencil shading -> warm color bloom
  Stage 3: Unobstructed final artwork reveal with subtle gallery hold

Uses only numpy + Pillow + FFmpeg (piped raw RGB24 + procedural paper/plotter audio).
"""

import argparse
import math
import os
import subprocess
import sys
import tempfile
import wave
from typing import List, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

WIDTH = 1080
HEIGHT = 1920


def load_fitted_layers(input_path: str) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, Tuple[int, int, int, int]]:
    """Loads any image onto a 1080x1920 textured ivory sketchpad and derives edge/shade/color layers."""
    raw = Image.open(input_path)
    raw = ImageOps.exif_transpose(raw).convert("RGB")

    # Subtle archival ivory sketchpad background with light paper tooth
    rng = np.random.default_rng(42)
    base_grain = rng.integers(-3, 4, size=(HEIGHT, WIDTH, 1), dtype=np.int16)
    paper_rgb = np.clip(
        np.array([247, 244, 237], dtype=np.int16)[None, None, :] + base_grain,
        232,
        255,
    ).astype(np.uint8)

    pad_x = 44
    pad_y = 90
    max_w = WIDTH - pad_x * 2
    max_h = HEIGHT - pad_y * 2

    scale = min(max_w / max(raw.width, 1), max_h / max(raw.height, 1))
    target_w = max(64, int(round(raw.width * scale)))
    target_h = max(64, int(round(raw.height * scale)))
    resized = raw.resize((target_w, target_h), Image.Resampling.LANCZOS)

    x0 = (WIDTH - target_w) // 2
    y0 = (HEIGHT - target_h) // 2

    # Subtle drop shadow behind sheet art area
    color_img = Image.fromarray(paper_rgb, mode="RGB")
    color_img.paste(resized, (x0, y0))
    color_arr = np.asarray(color_img, dtype=np.uint8)

    # Luminance & edge extraction for both line illustrations and photos
    gray_pil = ImageOps.grayscale(resized)
    blurred_pil = gray_pil.filter(ImageFilter.GaussianBlur(radius=1.2))
    local_mean_pil = gray_pil.filter(ImageFilter.BoxBlur(radius=9))

    gray = np.asarray(gray_pil, dtype=np.float32)
    blur = np.asarray(blurred_pil, dtype=np.float32)
    local_mean = np.asarray(local_mean_pil, dtype=np.float32)

    # Sobel edge magnitude inside content box
    gx = np.zeros_like(blur)
    gy = np.zeros_like(blur)
    gx[:, 1:-1] = (blur[:, 2:] - blur[:, :-2]) * 0.5
    gy[1:-1, :] = (blur[2:, :] - blur[:-2, :]) * 0.5
    grad = np.hypot(gx, gy)

    # Adaptive ink lines: crisp gradient edges + strong local dark strokes
    grad_thresh = max(8.5, float(np.percentile(grad, 83)))
    ink_mask_small = (grad > grad_thresh) | ((local_mean - gray) > 13.0) | (gray < 52.0)

    # Keep ink borders clean (avoid artificial box edges unless artwork has panel lines)
    full_ink_mask = np.zeros((HEIGHT, WIDTH), dtype=bool)
    full_ink_mask[y0 : y0 + target_h, x0 : x0 + target_w] = ink_mask_small

    # Build crisp charcoal-ink line layer on textured paper
    ink_arr = paper_rgb.copy()
    ink_strength = np.zeros((HEIGHT, WIDTH), dtype=np.float32)
    darkness = np.clip((225.0 - gray) / 185.0, 0.35, 1.0)
    small_strength = np.where(ink_mask_small, darkness, 0.0)
    ink_strength[y0 : y0 + target_h, x0 : x0 + target_w] = small_strength

    ink_color = np.array([26, 24, 23], dtype=np.float32)
    alpha = ink_strength[:, :, None] * 0.92
    ink_arr = np.clip(paper_rgb.astype(np.float32) * (1.0 - alpha) + ink_color[None, None, :] * alpha, 0, 255).astype(np.uint8)

    # Stage 2 intermediate: Monochrome graphite shading with crisp pencil grain
    gray_full = np.full((HEIGHT, WIDTH), 245.0, dtype=np.float32)
    gray_full[y0 : y0 + target_h, x0 : x0 + target_w] = gray
    # Boost tonal richness for pencil look while keeping ink crisp
    bw_tone = np.clip((gray_full - 18.0) * 1.06 + 10.0, 18.0, 249.0)
    bw_rgb = np.stack([bw_tone, bw_tone * 0.99, bw_tone * 0.97], axis=-1)
    bw_arr = np.clip(bw_rgb * (1.0 - alpha * 0.55) + ink_color[None, None, :] * (alpha * 0.55), 0, 255).astype(np.uint8)

    return paper_rgb, ink_arr, bw_arr, color_arr, (x0, y0, target_w, target_h)


def build_stroke_order(ink_mask: np.ndarray, bbox: Tuple[int, int, int, int], cell_size: int = 8) -> Tuple[np.ndarray, List[Tuple[float, float]]]:
    """Builds nearest-neighbor stroke reveal steps over active ink cells."""
    x0, y0, tw, th = bbox
    grid_h = HEIGHT // cell_size
    grid_w = WIDTH // cell_size

    # Downsample mask to cell grid via max pooling
    trimmed = ink_mask[: grid_h * cell_size, : grid_w * cell_size]
    pooled = trimmed.reshape(grid_h, cell_size, grid_w, cell_size).any(axis=(1, 3))

    ys, xs = np.nonzero(pooled)
    if len(xs) == 0:
        cx, cy = WIDTH / 2.0, HEIGHT / 2.0
        order_grid = np.ones((grid_h, grid_w), dtype=np.int32)
        return order_grid, [(cx, cy)]

    # Split vertical canvas into 3 horizontal bands (top panel -> mid panel -> bottom panel) for natural artist order
    band_h = max(1, th // 3)
    band_idx = np.clip(((ys * cell_size - y0) // band_h), 0, 2)

    ordered_cells: List[Tuple[int, int]] = []
    for b in (0, 1, 2):
        mask_b = band_idx == b
        b_pts = list(zip(xs[mask_b].tolist(), ys[mask_b].tolist()))
        if not b_pts:
            continue

        # Sort start near top-left of band, then greedy spatial nearest-neighbor chunks
        remaining = set(b_pts)
        # Bucket lookup via numpy for fast nearest-neighbor without O(N^2) slowdown
        pts_arr = np.array(b_pts, dtype=np.int32)
        used = np.zeros(len(b_pts), dtype=bool)

        # Pick top-leftmost unused point
        scores = pts_arr[:, 1] * 2 + pts_arr[:, 0]
        cur_idx = int(np.argmin(scores))
        used[cur_idx] = True
        ordered_cells.append((int(pts_arr[cur_idx, 0]), int(pts_arr[cur_idx, 1])))

        cur_pt = pts_arr[cur_idx]
        count = len(b_pts)
        for _ in range(count - 1):
            unused_idxs = np.flatnonzero(~used)
            if len(unused_idxs) == 0:
                break
            diffs = pts_arr[unused_idxs] - cur_pt
            # Slight downward/rightward bias so strokes sweep cleanly across faces/panels
            dist2 = diffs[:, 0] ** 2 + diffs[:, 1] ** 2
            nearest_rel = int(np.argmin(dist2))
            next_idx = int(unused_idxs[nearest_rel])
            used[next_idx] = True
            cur_pt = pts_arr[next_idx]
            ordered_cells.append((int(cur_pt[0]), int(cur_pt[1])))

    order_grid = np.full((grid_h, grid_w), len(ordered_cells) + 10, dtype=np.int32)
    coords: List[Tuple[float, float]] = []
    for step_idx, (gx_i, gy_i) in enumerate(ordered_cells, start=1):
        order_grid[gy_i, gx_i] = step_idx
        coords.append((gx_i * cell_size + cell_size * 0.5, gy_i * cell_size + cell_size * 0.5))

    return order_grid, coords


def draw_plotter_overlay(frame_img: Image.Image, nib_x: float, nib_y: float) -> Image.Image:
    """Draws the signature orange-and-aluminum XY pen-plotter gantry anchored to exact active (nib_x, nib_y)."""
    overlay = frame_img.copy()
    draw = ImageDraw.Draw(overlay, "RGBA")

    nx = float(nib_x)
    ny = float(nib_y)

    # Horizontal aluminum extrusion bar riding just above the nib carriage
    rail_y0 = int(ny - 58)
    rail_y1 = int(ny - 22)
    if rail_y1 > 0 and rail_y0 < HEIGHT:
        draw.rectangle([0, rail_y0, WIDTH, rail_y1], fill=(205, 210, 218, 235), outline=(95, 102, 112, 240), width=2)
        draw.line([(0, rail_y0 + 10), (WIDTH, rail_y0 + 10)], fill=(125, 132, 145, 220), width=3)
        draw.line([(0, rail_y1 - 8), (WIDTH, rail_y1 - 8)], fill=(145, 152, 165, 200), width=2)

    # Drop shadow under gantry carriage
    draw.rounded_rectangle([int(nx - 52), int(ny - 125), int(nx + 78), int(ny + 10)], radius=14, fill=(0, 0, 0, 42))

    # Signature 3D-printed bright orange plotter carriage block
    draw.rounded_rectangle(
        [int(nx - 56), int(ny - 130), int(nx + 68), int(ny - 2)],
        radius=12,
        fill=(242, 118, 28, 248),
        outline=(150, 62, 10, 255),
        width=3,
    )
    # Brass & steel guide rod / spring screw detail
    draw.rectangle([int(nx - 68), int(ny - 92), int(nx + 18), int(ny - 76)], fill=(185, 192, 202, 250), outline=(90, 96, 104, 255), width=2)
    draw.ellipse([int(nx + 36), int(ny - 115), int(nx + 58), int(ny - 93)], fill=(65, 70, 78, 255), outline=(220, 224, 230, 255), width=2)

    # Smooth cubic Bezier stepper cable arching cleanly toward right frame edge
    p0 = (nx + 60, ny - 65)
    p1 = (nx + 130, ny - 165)
    p2 = (nx + 230, ny - 30)
    p3 = (WIDTH + 24, ny + 45)
    cable_pts = []
    for k in range(17):
        u = k / 16.0
        v = 1.0 - u
        bx = (v**3)*p0[0] + 3*(v**2)*u*p1[0] + 3*v*(u**2)*p2[0] + (u**3)*p3[0]
        by = (v**3)*p0[1] + 3*(v**2)*u*p1[1] + 3*v*(u**2)*p2[1] + (u**3)*p3[1]
        cable_pts.append((bx, by))
    draw.line(cable_pts, fill=(24, 24, 28, 235), width=8)

    # Matte black fine-liner pen barrel & needle nib landing squarely on (nx, ny)
    draw.polygon(
        [
            (nx - 14, ny - 148),
            (nx + 14, ny - 148),
            (nx + 11, ny - 22),
            (nx, ny),
            (nx - 11, ny - 22),
        ],
        fill=(32, 34, 38, 255),
        outline=(12, 12, 15, 255),
    )
    draw.rectangle([int(nx - 14), int(ny - 110), int(nx + 14), int(ny - 94)], fill=(232, 178, 42, 255))
    draw.ellipse([int(nx - 4), int(ny - 4), int(nx + 4), int(ny + 4)], fill=(18, 18, 20, 255))

    return overlay


def draw_pencil_hand_overlay(frame_img: Image.Image, nib_x: float, nib_y: float) -> Image.Image:
    """Draws a crisp minimalist angled wooden artist pencil touching exact active (nib_x, nib_y)."""
    overlay = frame_img.copy()
    draw = ImageDraw.Draw(overlay, "RGBA")

    nx = float(nib_x)
    ny = float(nib_y)

    # Soft cast shadow on sketchpad
    draw.line([(nx + 4, ny + 4), (nx + 185, ny + 260)], fill=(0, 0, 0, 38), width=24)

    # Sharpened cone + graphite tip at (nx, ny)
    draw.polygon(
        [(nx, ny), (nx + 28, ny + 62), (nx + 58, ny + 38)],
        fill=(228, 192, 146, 255),
        outline=(120, 88, 52, 255),
    )
    draw.polygon(
        [(nx, ny), (nx + 10, ny + 22), (nx + 21, ny + 14)],
        fill=(34, 34, 38, 255),
    )

    # Hexagonal yellow-gold artist pencil body
    draw.polygon(
        [(nx + 28, ny + 62), (nx + 58, ny + 38), (nx + 290, ny + 340), (nx + 260, ny + 364)],
        fill=(226, 174, 48, 255),
        outline=(135, 92, 18, 255),
    )
    draw.line([(nx + 43, ny + 50), (nx + 275, ny + 352)], fill=(246, 204, 88, 245), width=9)

    return overlay


def synth_pencil_audio_wav(wav_path: str, duration: float, fps: int, speeds: List[float], style: str) -> None:
    """Generates crisp low-level pencil scratch + optional soft servo whisper synced to cursor speed."""
    sample_rate = 44100
    total_samples = int(round(duration * sample_rate))
    rng = np.random.default_rng(7)

    # White noise shaped lightly via difference filter for realistic graphite-on-tooth grain
    noise = rng.standard_normal(total_samples + 1).astype(np.float32)
    scratch = noise[1:] - 0.55 * noise[:-1]

    # Map per-frame speed (0..1) cleanly to audio envelope
    speeds_arr = np.array(speeds, dtype=np.float32)
    if len(speeds_arr) == 0:
        speeds_arr = np.zeros(1, dtype=np.float32)
    sample_times = np.linspace(0.0, len(speeds_arr) - 1.0, total_samples)
    env = np.interp(sample_times, np.arange(len(speeds_arr)), speeds_arr)

    # Subtle plotter stepper hum when style == "plotter"
    if style == "plotter":
        t = np.arange(total_samples, dtype=np.float32) / sample_rate
        servo = (
            np.sin(2.0 * math.pi * 195.0 * t) * 0.14 + np.sin(2.0 * math.pi * 390.0 * t) * 0.08
        ) * np.clip(env * 1.4, 0.0, 1.0)
        mixed = (scratch * 0.045 * env) + (servo * 0.05)
    else:
        mixed = scratch * 0.048 * env

    pcm = np.clip(mixed * 32767.0, -32767, 32767).astype(np.int16)
    stereo = np.stack([pcm, pcm], axis=-1)

    with wave.open(wav_path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(stereo.tobytes())


def render_sketch_video(
    input_path: str,
    output_path: str,
    style: str = "plotter",
    duration: float = 50.0,
    fps: int = 30,
    include_audio: bool = True,
    ffmpeg_bin: str = "ffmpeg",
) -> None:
    paper_arr, ink_arr, bw_arr, color_arr, bbox = load_fitted_layers(input_path)
    x0, y0, target_w, target_h = bbox

    cell_size = 8
    ink_mask = np.any(ink_arr < paper_arr - 18, axis=2)
    order_grid, stroke_coords = build_stroke_order(ink_mask, bbox, cell_size=cell_size)

    # Upsample stroke step thresholds to 1080x1920 cleanly
    grid_h, grid_w = order_grid.shape
    order_full = np.repeat(np.repeat(order_grid, cell_size, axis=0), cell_size, axis=1)
    if order_full.shape[0] < HEIGHT or order_full.shape[1] < WIDTH:
        padded = np.full((HEIGHT, WIDTH), len(stroke_coords) + 10, dtype=np.int32)
        padded[: order_full.shape[0], : order_full.shape[1]] = order_full
        order_full = padded
    order_full = order_full[:HEIGHT, :WIDTH]

    total_strokes = max(1, len(stroke_coords))
    total_frames = max(90, int(round(duration * fps)))

    # Normalize timeline fractions
    outline_end_f = int(total_frames * 0.56)
    shade_end_f = int(total_frames * 0.68)
    color_end_f = int(total_frames * 0.88)
    lift_end_f = int(total_frames * 0.92)

    # Coordinate mesh for smooth diagonal/vertical shading & color bloom sweep
    yy, xx = np.mgrid[0:HEIGHT, 0:WIDTH]
    sweep_norm = np.clip(((yy - y0) * 0.78 + (xx - x0) * 0.22) / max(1.0, target_h * 0.78 + target_w * 0.22), 0.0, 1.0).astype(np.float32)

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    tmp_wav = None
    if include_audio:
        tmp_wav = tempfile.NamedTemporaryFile(suffix=".wav", delete=False).name

    # Smooth cursor starting position
    cur_x, cur_y = stroke_coords[0]
    speeds: List[float] = []

    cmd = [
        ffmpeg_bin,
        "-y",
        "-f", "rawvideo",
        "-pix_fmt", "rgb24",
        "-s", f"{WIDTH}x{HEIGHT}",
        "-r", str(fps),
        "-i", "pipe:0",
    ]
    if include_audio and tmp_wav:
        cmd_audio_tail = []  # attached after first pass wav synthesis; pipe raw RGB directly to tmp video if audio needed
        tmp_vid = tempfile.NamedTemporaryFile(suffix=".mp4", delete=False).name
        pipe_target = tmp_vid
    else:
        tmp_vid = None
        pipe_target = output_path

    encode_cmd = cmd + [
        "-c:v", "libx264",
        "-preset", "medium",
        "-crf", "18",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        pipe_target,
    ]

    proc = subprocess.Popen(encode_cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdin is not None

    try:
        for f_idx in range(total_frames):
            draw_cursor = True
            frame_speed = 0.0

            if f_idx <= outline_end_f:
                t = f_idx / max(1, outline_end_f)
                cutoff = int(round(t * total_strokes))
                stroke_mask = order_full <= cutoff
                frame_arr = np.where(stroke_mask[:, :, None], ink_arr, paper_arr)

                coord_idx = min(total_strokes - 1, max(0, cutoff - 1))
                tx, ty = stroke_coords[coord_idx]
                cur_x = cur_x * 0.55 + tx * 0.45
                cur_y = cur_y * 0.55 + ty * 0.45
                frame_speed = 0.85 if f_idx > 0 else 0.2

            elif f_idx <= shade_end_f:
                t = (f_idx - outline_end_f) / max(1, shade_end_f - outline_end_f)
                alpha = np.clip((t * 1.12 - sweep_norm) * 7.0, 0.0, 1.0)[:, :, None]
                frame_arr = (ink_arr.astype(np.float32) * (1.0 - alpha) + bw_arr.astype(np.float32) * alpha).astype(np.uint8)
                tx = x0 + target_w * (0.25 + 0.5 * math.sin(t * math.pi * 6.0) ** 2)
                ty = y0 + target_h * t
                cur_x = cur_x * 0.65 + tx * 0.35
                cur_y = cur_y * 0.65 + ty * 0.35
                frame_speed = 0.72

            elif f_idx <= color_end_f:
                t = (f_idx - shade_end_f) / max(1, color_end_f - shade_end_f)
                alpha = np.clip((t * 1.12 - sweep_norm) * 6.0, 0.0, 1.0)[:, :, None]
                frame_arr = (bw_arr.astype(np.float32) * (1.0 - alpha) + color_arr.astype(np.float32) * alpha).astype(np.uint8)
                tx = x0 + target_w * (0.15 + 0.7 * abs(math.sin(t * math.pi * 8.0)))
                ty = y0 + target_h * t
                cur_x = cur_x * 0.65 + tx * 0.35
                cur_y = cur_y * 0.65 + ty * 0.35
                frame_speed = 0.90

            elif f_idx <= lift_end_f:
                # Smoothly retract virtual plotter/pencil off canvas
                t = (f_idx - color_end_f) / max(1, lift_end_f - color_end_f)
                frame_arr = color_arr
                cur_x = cur_x + (WIDTH + 220 - cur_x) * 0.25
                cur_y = cur_y + (HEIGHT + 220 - cur_y) * 0.25
                frame_speed = max(0.0, 0.3 * (1.0 - t))

            else:
                # Final clean gallery hold with subtle 1.5% cinematic micro-push-in
                draw_cursor = False
                t = (f_idx - lift_end_f) / max(1, total_frames - lift_end_f)
                zoom = 1.0 + 0.015 * t
                crop_w = int(round(WIDTH / zoom))
                crop_h = int(round(HEIGHT / zoom))
                cx0 = (WIDTH - crop_w) // 2
                cy0 = (HEIGHT - crop_h) // 2
                zoomed = Image.fromarray(color_arr, mode="RGB").crop((cx0, cy0, cx0 + crop_w, cy0 + crop_h)).resize((WIDTH, HEIGHT), Image.Resampling.BILINEAR)
                frame_arr = np.asarray(zoomed, dtype=np.uint8)
                frame_speed = 0.0

            speeds.append(frame_speed)

            if draw_cursor and style in ("plotter", "hand"):
                img_pil = Image.fromarray(frame_arr, mode="RGB")
                if style == "plotter":
                    img_pil = draw_plotter_overlay(img_pil, cur_x, cur_y)
                else:
                    img_pil = draw_pencil_hand_overlay(img_pil, cur_x, cur_y)
                out_bytes = img_pil.tobytes()
            else:
                out_bytes = frame_arr.tobytes()

            proc.stdin.write(out_bytes)

        proc.stdin.close()
        stderr_out = proc.stderr.read().decode(errors="ignore")
        ret = proc.wait()
        if ret != 0:
            raise RuntimeError(f"FFmpeg video encode failed ({ret}): {stderr_out[-600:]}")

        if include_audio and tmp_wav and tmp_vid:
            synth_pencil_audio_wav(tmp_wav, total_frames / fps, fps, speeds, style)
            mux_cmd = [
                ffmpeg_bin,
                "-y",
                "-i", tmp_vid,
                "-i", tmp_wav,
                "-map", "0:v:0",
                "-map", "1:a:0",
                "-c:v", "copy",
                "-c:a", "aac",
                "-b:a", "192k",
                "-shortest",
                "-movflags", "+faststart",
                output_path,
            ]
            mux_res = subprocess.run(mux_cmd, capture_output=True, text=True)
            if mux_res.returncode != 0:
                raise RuntimeError(f"FFmpeg audio mux failed: {mux_res.stderr[-500:]}")
    finally:
        if tmp_wav and os.path.exists(tmp_wav):
            os.unlink(tmp_wav)
        if tmp_vid and os.path.exists(tmp_vid):
            os.unlink(tmp_vid)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--style", choices=["plotter", "hand", "clean"], default="plotter")
    parser.add_argument("--duration", type=float, default=50.0)
    parser.add_argument("--fps", type=int, default=30)
    parser.add_argument("--audio", choices=["0", "1"], default="1")
    parser.add_argument("--ffmpeg", default="ffmpeg")
    args = parser.parse_args()

    render_sketch_video(
        input_path=args.input,
        output_path=args.output,
        style=args.style,
        duration=max(10.0, min(90.0, args.duration)),
        fps=max(15, min(60, args.fps)),
        include_audio=args.audio == "1",
        ffmpeg_bin=args.ffmpeg,
    )


if __name__ == "__main__":
    main()
