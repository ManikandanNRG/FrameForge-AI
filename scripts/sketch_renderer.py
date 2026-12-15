"""Progressive Sketch, Whiteboard, Chalkboard & Virtual Pen-Plotter Renderer.

Converts ANY uploaded still image (3-panel Tamil cinema art, portrait, drawing,
or photograph) into a 1080p progressive drawing reveal MP4 (or fast 4-step preview PNG):
  Stage 1: Nearest-neighbor contour-ordered ink/chalk/marker outline trace
  Stage 2: Optional monochrome shading -> Subject-First / Background-First / Sweep color reveal
  Stage 3: Clean unobstructed final artwork reveal with subtle gallery push-in

Supports 9:16 (1080x1920), 16:9 (1920x1080), and 1:1 (1080x1080), custom Lines/Colour split,
multiple surfaces (ivory sketchpad, whiteboard, dark chalkboard), Pen Hold detail levels,
and multiple pointer tools (Pen Plotter, Light/Tan/Dark Realistic Hand + Pen, Clean/No Hand).
"""

import argparse
import math
import os
import subprocess
import tempfile
import wave
from typing import List, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

ASPECT_DIMS = {
    "9:16": (1080, 1920),
    "16:9": (1920, 1080),
    "1:1": (1080, 1080),
}

PEN_HOLD_PARAMS = {
    "light": {"pct": 90.0, "local_diff": 18.0, "dark_cut": 34.0, "blur_r": 1.5, "ink_boost": 0.78},
    "medium": {"pct": 83.0, "local_diff": 13.0, "dark_cut": 52.0, "blur_r": 1.2, "ink_boost": 0.92},
    "strong": {"pct": 74.0, "local_diff": 8.5, "dark_cut": 70.0, "blur_r": 0.9, "ink_boost": 1.00},
}


def build_surface_canvas(surface: str, width: int, height: int) -> Tuple[np.ndarray, np.ndarray, bool]:
    """Generates paper/whiteboard/chalkboard textured backdrop + default stroke color."""
    rng = np.random.default_rng(42)
    is_dark_board = surface == "chalkboard"

    if surface == "whiteboard":
        base = np.array([251, 252, 254], dtype=np.int16)
        grain = rng.integers(-2, 2, size=(height, width, 1), dtype=np.int16)
        board = np.clip(base[None, None, :] + grain, 245, 255).astype(np.uint8)
        stroke_color = np.array([20, 22, 26], dtype=np.float32)
    elif surface == "chalkboard":
        base = np.array([26, 33, 30], dtype=np.int16)
        fine = rng.integers(-5, 6, size=(height, width, 1), dtype=np.int16)
        # Subtle diagonal slate smudge
        yy, xx = np.mgrid[0:height, 0:width]
        vignette = (np.sin(xx / 180.0) * 3.0 + np.cos(yy / 210.0) * 3.0).astype(np.int16)[:, :, None]
        board = np.clip(base[None, None, :] + fine + vignette, 14, 48).astype(np.uint8)
        stroke_color = np.array([242, 244, 236], dtype=np.float32)
    else:
        # Archival warm cream sketchpad with paper tooth
        base = np.array([247, 244, 237], dtype=np.int16)
        grain = rng.integers(-3, 4, size=(height, width, 1), dtype=np.int16)
        board = np.clip(base[None, None, :] + grain, 232, 255).astype(np.uint8)
        stroke_color = np.array([26, 24, 23], dtype=np.float32)

    return board, stroke_color, is_dark_board


def compute_subject_map(resized_rgb: Image.Image) -> np.ndarray:
    """Computes a smooth 0..1 subject-importance map using edge density + chroma + center prior."""
    arr = np.asarray(resized_rgb, dtype=np.float32) / 255.0
    h, w, _ = arr.shape

    # 1. Local color saturation (subjects/characters typically carry richer chroma than pale backgrounds)
    cmax = arr.max(axis=2)
    cmin = arr.min(axis=2)
    chroma = cmax - cmin

    # 2. Edge detail energy
    gray = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
    gx = np.zeros_like(gray)
    gy = np.zeros_like(gray)
    gx[:, 1:-1] = np.abs(gray[:, 2:] - gray[:, :-2])
    gy[1:-1, :] = np.abs(gray[2:, :] - gray[:-2, :])
    edge_energy = np.clip((gx + gy) * 2.5, 0.0, 1.0)

    # 3. Distance from border center bias
    yy, xx = np.mgrid[0:h, 0:w]
    nx = (xx - w * 0.5) / max(1.0, w * 0.5)
    ny = (yy - h * 0.5) / max(1.0, h * 0.5)
    center_prior = np.exp(-0.9 * (nx**2 + 0.55 * (ny**2)))

    # Non-white ink dominance (areas darker than white background tend to be subjects)
    ink_presence = np.clip((0.92 - gray) * 1.4, 0.0, 1.0)

    raw_sal = 0.35 * chroma + 0.30 * edge_energy + 0.25 * ink_presence + 0.15 * center_prior
    sal_pil = Image.fromarray(np.clip(raw_sal * 255.0, 0, 255).astype(np.uint8), mode="L")
    # Heavy blur turns local edges into contiguous semantic subject regions
    blur_radius = max(12, int(min(w, h) * 0.055))
    smooth_sal = np.asarray(sal_pil.filter(ImageFilter.GaussianBlur(radius=blur_radius)), dtype=np.float32) / 255.0

    # Normalize to clean 0..1 percentiles
    lo = float(np.percentile(smooth_sal, 8))
    hi = float(np.percentile(smooth_sal, 95))
    norm = np.clip((smooth_sal - lo) / max(0.05, hi - lo), 0.0, 1.0)
    return norm.astype(np.float32)


def load_fitted_layers(
    input_path: str,
    width: int,
    height: int,
    fit_mode: str = "contain",
    surface: str = "paper",
    pen_hold: str = "medium",
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, Tuple[int, int, int, int]]:
    """Loads any image onto the chosen surface & builds ink mask, line layer, B&W layer, color layer, & saliency map."""
    raw = Image.open(input_path)
    raw = ImageOps.exif_transpose(raw).convert("RGB")
    board_arr, stroke_color, is_dark_board = build_surface_canvas(surface, width, height)

    if fit_mode == "cover":
        resized = ImageOps.fit(raw, (width, height), method=Image.Resampling.LANCZOS)
        x0, y0 = 0, 0
        target_w, target_h = width, height
    else:
        pad_x = max(24, int(width * 0.04))
        pad_y = max(28, int(height * 0.045))
        max_w = width - pad_x * 2
        max_h = height - pad_y * 2
        scale = min(max_w / max(raw.width, 1), max_h / max(raw.height, 1))
        target_w = max(64, int(round(raw.width * scale)))
        target_h = max(64, int(round(raw.height * scale)))
        resized = raw.resize((target_w, target_h), Image.Resampling.LANCZOS)
        x0 = (width - target_w) // 2
        y0 = (height - target_h) // 2

    # Final color frame
    if is_dark_board:
        # On chalkboard, blend bright chalk strokes & lifted vibrant pigments over dark slate
        src_arr = np.asarray(resized, dtype=np.float32)
        src_luma = (0.299 * src_arr[:, :, 0] + 0.587 * src_arr[:, :, 1] + 0.114 * src_arr[:, :, 2]) / 255.0
        # Invert very bright pure-paper backgrounds so chalkboard stays dark & glowing!
        is_bright_bg = (src_luma > 0.85) & ((src_arr.max(axis=2) - src_arr.min(axis=2)) < 28.0)
        chalk_content = np.where(
            is_bright_bg[:, :, None],
            board_arr[y0 : y0 + target_h, x0 : x0 + target_w].astype(np.float32),
            np.clip(255.0 - (255.0 - src_arr) * 0.92, 32.0, 252.0) * 0.85
            + src_arr * 0.25,
        )
        color_arr = board_arr.copy()
        color_arr[y0 : y0 + target_h, x0 : x0 + target_w] = np.clip(chalk_content, 16, 252).astype(np.uint8)
    else:
        color_img = Image.fromarray(board_arr, mode="RGB")
        color_img.paste(resized, (x0, y0))
        color_arr = np.asarray(color_img, dtype=np.uint8)

    # Extract adaptive strokes according to pen-hold strength
    hp = PEN_HOLD_PARAMS.get(pen_hold, PEN_HOLD_PARAMS["medium"])
    gray_pil = ImageOps.grayscale(resized)
    blurred_pil = gray_pil.filter(ImageFilter.GaussianBlur(radius=hp["blur_r"]))
    local_mean_pil = gray_pil.filter(ImageFilter.BoxBlur(radius=9))

    gray = np.asarray(gray_pil, dtype=np.float32)
    blur = np.asarray(blurred_pil, dtype=np.float32)
    local_mean = np.asarray(local_mean_pil, dtype=np.float32)

    gx = np.zeros_like(blur)
    gy = np.zeros_like(blur)
    gx[:, 1:-1] = (blur[:, 2:] - blur[:, :-2]) * 0.5
    gy[1:-1, :] = (blur[2:, :] - blur[:-2, :]) * 0.5
    grad = np.hypot(gx, gy)

    grad_thresh = max(6.5, float(np.percentile(grad, hp["pct"])))
    ink_mask_small = (
        (grad > grad_thresh)
        | ((local_mean - gray) > hp["local_diff"])
        | (gray < hp["dark_cut"])
    )

    full_ink_mask = np.zeros((height, width), dtype=bool)
    full_ink_mask[y0 : y0 + target_h, x0 : x0 + target_w] = ink_mask_small

    # Stroke darkness strength inside mask
    ink_strength = np.zeros((height, width), dtype=np.float32)
    darkness = np.clip((232.0 - gray) / 185.0, 0.40, 1.0)
    ink_strength[y0 : y0 + target_h, x0 : x0 + target_w] = np.where(ink_mask_small, darkness, 0.0)

    alpha = ink_strength[:, :, None] * hp["ink_boost"]
    ink_arr = np.clip(
        board_arr.astype(np.float32) * (1.0 - alpha) + stroke_color[None, None, :] * alpha,
        0,
        255,
    ).astype(np.uint8)

    # Intermediate monochrome shaded layer
    if is_dark_board:
        chalk_gray = np.clip((245.0 - gray) * 0.95, 20.0, 240.0)
        bw_arr = board_arr.copy().astype(np.float32)
        bw_patch = np.stack([chalk_gray * 0.98, chalk_gray, chalk_gray * 0.96], axis=-1)
        bw_arr[y0 : y0 + target_h, x0 : x0 + target_w] = np.maximum(
            board_arr[y0 : y0 + target_h, x0 : x0 + target_w].astype(np.float32),
            bw_patch * 0.85,
        )
        bw_arr = np.clip(bw_arr * (1.0 - alpha * 0.45) + stroke_color[None, None, :] * (alpha * 0.65), 0, 255).astype(np.uint8)
    else:
        gray_full = np.full((height, width), float(board_arr[0, 0, 0]), dtype=np.float32)
        gray_full[y0 : y0 + target_h, x0 : x0 + target_w] = gray
        bw_tone = np.clip((gray_full - 16.0) * 1.05 + 10.0, 18.0, 250.0)
        bw_rgb = np.stack([bw_tone, bw_tone * 0.99, bw_tone * 0.98], axis=-1)
        bw_arr = np.clip(
            bw_rgb * (1.0 - alpha * 0.55) + stroke_color[None, None, :] * (alpha * 0.55),
            0,
            255,
        ).astype(np.uint8)

    # Full-frame subject saliency map (0..1, 1 = foreground hero subject)
    sal_small = compute_subject_map(resized)
    subject_map = np.zeros((height, width), dtype=np.float32)
    subject_map[y0 : y0 + target_h, x0 : x0 + target_w] = sal_small

    return board_arr, full_ink_mask, ink_arr, bw_arr, color_arr, subject_map, (x0, y0, target_w, target_h)


def build_stroke_order(
    ink_mask: np.ndarray,
    bbox: Tuple[int, int, int, int],
    width: int,
    height: int,
    aspect: str = "9:16",
    cell_size: int = 8,
) -> Tuple[np.ndarray, List[Tuple[float, float]]]:
    """Builds nearest-neighbor stroke reveal steps over active ink cells."""
    x0, y0, tw, th = bbox
    grid_h = height // cell_size
    grid_w = width // cell_size

    trimmed = ink_mask[: grid_h * cell_size, : grid_w * cell_size]
    pooled = trimmed.reshape(grid_h, cell_size, grid_w, cell_size).any(axis=(1, 3))

    ys, xs = np.nonzero(pooled)
    if len(xs) == 0:
        cx, cy = width / 2.0, height / 2.0
        order_grid = np.ones((grid_h, grid_w), dtype=np.int32)
        return order_grid, [(cx, cy)]

    # Banding matches natural layout: 3 vertical panels for 9:16, 2 horizontal halves for 16:9 / 1:1
    if aspect == "9:16":
        band_h = max(1, th // 3)
        band_idx = np.clip(((ys * cell_size - y0) // band_h), 0, 2)
        bands = (0, 1, 2)
    else:
        band_w = max(1, tw // 2)
        band_idx = np.clip(((xs * cell_size - x0) // band_w), 0, 1)
        bands = (0, 1)

    ordered_cells: List[Tuple[int, int]] = []
    for b in bands:
        mask_b = band_idx == b
        b_pts = list(zip(xs[mask_b].tolist(), ys[mask_b].tolist()))
        if not b_pts:
            continue

        pts_arr = np.array(b_pts, dtype=np.int32)
        used = np.zeros(len(b_pts), dtype=bool)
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


def draw_plotter_overlay(frame_img: Image.Image, nib_x: float, nib_y: float, width: int, height: int) -> Image.Image:
    """Draws the signature orange-and-aluminum XY pen-plotter gantry anchored cleanly at (nib_x, nib_y)."""
    overlay = frame_img.copy()
    draw = ImageDraw.Draw(overlay, "RGBA")
    nx, ny = float(nib_x), float(nib_y)

    rail_y0 = int(ny - 58)
    rail_y1 = int(ny - 22)
    if rail_y1 > 0 and rail_y0 < height:
        draw.rectangle([0, rail_y0, width, rail_y1], fill=(205, 210, 218, 235), outline=(95, 102, 112, 240), width=2)
        draw.line([(0, rail_y0 + 10), (width, rail_y0 + 10)], fill=(125, 132, 145, 220), width=3)
        draw.line([(0, rail_y1 - 8), (width, rail_y1 - 8)], fill=(145, 152, 165, 200), width=2)

    draw.rounded_rectangle([int(nx - 52), int(ny - 125), int(nx + 78), int(ny + 10)], radius=14, fill=(0, 0, 0, 42))
    draw.rounded_rectangle(
        [int(nx - 56), int(ny - 130), int(nx + 68), int(ny - 2)],
        radius=12,
        fill=(242, 118, 28, 248),
        outline=(150, 62, 10, 255),
        width=3,
    )
    draw.rectangle([int(nx - 68), int(ny - 92), int(nx + 18), int(ny - 76)], fill=(185, 192, 202, 250), outline=(90, 96, 104, 255), width=2)
    draw.ellipse([int(nx + 36), int(ny - 115), int(nx + 58), int(ny - 93)], fill=(65, 70, 78, 255), outline=(220, 224, 230, 255), width=2)

    p0 = (nx + 60, ny - 65)
    p1 = (nx + 130, ny - 165)
    p2 = (nx + 230, ny - 30)
    p3 = (width + 24, ny + 45)
    cable_pts = []
    for k in range(17):
        u = k / 16.0
        v = 1.0 - u
        bx = (v**3)*p0[0] + 3*(v**2)*u*p1[0] + 3*v*(u**2)*p2[0] + (u**3)*p3[0]
        by = (v**3)*p0[1] + 3*(v**2)*u*p1[1] + 3*v*(u**2)*p2[1] + (u**3)*p3[1]
        cable_pts.append((bx, by))
    draw.line(cable_pts, fill=(24, 24, 28, 235), width=8)

    draw.polygon(
        [(nx - 14, ny - 148), (nx + 14, ny - 148), (nx + 11, ny - 22), (nx, ny), (nx - 11, ny - 22)],
        fill=(32, 34, 38, 255),
        outline=(12, 12, 15, 255),
    )
    draw.rectangle([int(nx - 14), int(ny - 110), int(nx + 14), int(ny - 94)], fill=(232, 178, 42, 255))
    draw.ellipse([int(nx - 4), int(ny - 4), int(nx + 4), int(ny + 4)], fill=(18, 18, 20, 255))
    return overlay


HAND_SKINS = {
    "hand_light": {
        "skin": (244, 208, 184, 255),
        "skin_shadow": (214, 168, 140, 255),
        "sleeve": (244, 246, 250, 255),
        "sleeve_trim": (195, 202, 214, 255),
    },
    "hand_tan": {
        "skin": (198, 146, 108, 255),
        "skin_shadow": (162, 112, 78, 255),
        "sleeve": (58, 96, 148, 255),
        "sleeve_trim": (42, 72, 115, 255),
    },
    "hand_dark": {
        "skin": (128, 86, 62, 255),
        "skin_shadow": (94, 58, 40, 255),
        "sleeve": (38, 42, 50, 255),
        "sleeve_trim": (24, 26, 32, 255),
    },
}


def draw_artist_hand_overlay(
    frame_img: Image.Image,
    nib_x: float,
    nib_y: float,
    pointer_variant: str = "hand_light",
    surface: str = "paper",
) -> Image.Image:
    """Draws a detailed stylized artist hand + forearm cuff gripping a pen/marker/chalk at exact (nib_x, nib_y)."""
    overlay = frame_img.copy()
    draw = ImageDraw.Draw(overlay, "RGBA")
    nx, ny = float(nib_x), float(nib_y)
    pal = HAND_SKINS.get(pointer_variant, HAND_SKINS["hand_light"])

    # Soft cast shadow beneath hand and pen
    draw.line([(nx + 4, ny + 4), (nx + 185, ny + 265)], fill=(0, 0, 0, 38), width=32)
    draw.polygon(
        [(nx + 38, ny + 55), (nx + 215, ny + 150), (nx + 335, ny + 430), (nx + 135, ny + 445)],
        fill=(0, 0, 0, 30),
    )

    if surface == "chalkboard":
        # Crisp white cylindrical chalk stick held at tip
        draw.polygon(
            [(nx, ny), (nx + 18, ny + 6), (nx + 132, ny + 156), (nx + 110, ny + 168)],
            fill=(242, 244, 236, 255),
            outline=(180, 184, 176, 255),
        )
    else:
        # Fine black marker / artist pen cone + barrel
        draw.polygon([(nx, ny), (nx + 24, ny + 46), (nx + 46, ny + 26)], fill=(38, 40, 46, 255), outline=(14, 14, 18, 255))
        draw.polygon(
            [(nx + 24, ny + 46), (nx + 46, ny + 26), (nx + 215, ny + 245), (nx + 190, ny + 268)],
            fill=(228, 174, 48, 255) if pointer_variant == "hand_light" else (34, 38, 46, 255),
            outline=(18, 20, 24, 255),
        )

    # Palm + curled fingers gripping pen naturally
    palm_pts = [
        (nx + 44, ny + 58),
        (nx + 108, ny + 42),
        (nx + 178, ny + 118),
        (nx + 235, ny + 230),
        (nx + 125, ny + 280),
        (nx + 58, ny + 158),
    ]
    draw.polygon(palm_pts, fill=pal["skin"], outline=pal["skin_shadow"])

    # Index finger pressing over pen barrel
    draw.polygon(
        [(nx + 36, ny + 44), (nx + 92, ny + 38), (nx + 132, ny + 92), (nx + 72, ny + 102)],
        fill=pal["skin"],
        outline=pal["skin_shadow"],
    )
    # Thumb pinching lower side
    draw.polygon(
        [(nx + 28, ny + 62), (nx + 64, ny + 54), (nx + 96, ny + 128), (nx + 54, ny + 142)],
        fill=pal["skin"],
        outline=pal["skin_shadow"],
    )
    # Knuckle/fingerfold creases
    draw.line([(nx + 82, ny + 58), (nx + 108, ny + 82)], fill=pal["skin_shadow"], width=3)
    draw.line([(nx + 64, ny + 98), (nx + 90, ny + 120)], fill=pal["skin_shadow"], width=3)

    # Forearm wrist leading off bottom-right into sleeve cuff
    draw.polygon(
        [(nx + 125, ny + 275), (nx + 235, ny + 225), (nx + 335, ny + 385), (nx + 205, ny + 435)],
        fill=pal["skin"],
        outline=pal["skin_shadow"],
    )
    draw.polygon(
        [(nx + 195, ny + 395), (nx + 335, ny + 345), (nx + 560, ny + 760), (nx + 360, ny + 820)],
        fill=pal["sleeve"],
        outline=pal["sleeve_trim"],
    )
    draw.line([(nx + 195, ny + 395), (nx + 335, ny + 345)], fill=pal["sleeve_trim"], width=6)

    return overlay


def synth_pencil_audio_wav(
    wav_path: str,
    duration: float,
    speeds: List[float],
    audio_style: str,
) -> None:
    """Generates audio matching plotter servo, marker glide, chalk grit, or silence."""
    sample_rate = 44100
    total_samples = max(1, int(round(duration * sample_rate)))
    rng = np.random.default_rng(7)

    noise = rng.standard_normal(total_samples + 1).astype(np.float32)
    speeds_arr = np.array(speeds, dtype=np.float32)
    if len(speeds_arr) == 0:
        speeds_arr = np.zeros(1, dtype=np.float32)
    sample_times = np.linspace(0.0, len(speeds_arr) - 1.0, total_samples)
    env = np.interp(sample_times, np.arange(len(speeds_arr)), speeds_arr)

    if audio_style == "plotter":
        scratch = noise[1:] - 0.55 * noise[:-1]
        t = np.arange(total_samples, dtype=np.float32) / sample_rate
        servo = (
            np.sin(2.0 * math.pi * 195.0 * t) * 0.14 + np.sin(2.0 * math.pi * 390.0 * t) * 0.08
        ) * np.clip(env * 1.4, 0.0, 1.0)
        mixed = (scratch * 0.045 * env) + (servo * 0.05)
    elif audio_style == "chalk":
        # Grittier mid-high bandpassed chalk dust resonance
        chalk = noise[1:] - 0.72 * noise[:-1]
        mixed = chalk * 0.068 * env
    elif audio_style == "marker":
        # Soft felt-tip marker glide (smoother low-passed swoosh)
        felt = (noise[1:] + noise[:-1]) * 0.5
        mixed = felt * 0.036 * env
    else:
        mixed = np.zeros(total_samples, dtype=np.float32)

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
    pointer: str = "plotter",
    aspect: str = "9:16",
    fit_mode: str = "contain",
    surface: str = "paper",
    draw_mode: str = "lines_color",
    color_order: str = "subject_first",
    pen_hold: str = "medium",
    lines_ratio: float = 0.60,
    duration: float = 50.0,
    fps: int = 30,
    audio_style: str = "plotter",
    preview_only: bool = False,
    ffmpeg_bin: str = "ffmpeg",
) -> None:
    width, height = ASPECT_DIMS.get(aspect, ASPECT_DIMS["9:16"])

    board_arr, full_ink_mask, ink_arr, bw_arr, color_arr, subject_map, bbox = load_fitted_layers(
        input_path=input_path,
        width=width,
        height=height,
        fit_mode=fit_mode,
        surface=surface,
        pen_hold=pen_hold,
    )
    x0, y0, target_w, target_h = bbox

    cell_size = 8
    order_grid, stroke_coords = build_stroke_order(full_ink_mask, bbox, width, height, aspect=aspect, cell_size=cell_size)

    order_full = np.repeat(np.repeat(order_grid, cell_size, axis=0), cell_size, axis=1)
    if order_full.shape[0] < height or order_full.shape[1] < width:
        padded = np.full((height, width), len(stroke_coords) + 10, dtype=np.int32)
        padded[: order_full.shape[0], : order_full.shape[1]] = order_full
        order_full = padded
    order_full = order_full[:height, :width]

    total_strokes = max(1, len(stroke_coords))

    # Build color-reveal threshold field (0..1) according to chosen order
    yy, xx = np.mgrid[0:height, 0:width]
    sweep_norm = np.clip(
        ((yy - y0) * 0.78 + (xx - x0) * 0.22) / max(1.0, target_h * 0.78 + target_w * 0.22),
        0.0,
        1.0,
    ).astype(np.float32)

    if color_order == "subject_first":
        # Hero foreground fills first (0.0 -> 0.55), background follows (0.45 -> 1.0)
        reveal_field = np.clip((1.0 - subject_map) * 0.75 + sweep_norm * 0.25, 0.0, 1.0).astype(np.float32)
    elif color_order == "background_first":
        # Background scenery enters first, focal character reveals last
        reveal_field = np.clip(subject_map * 0.75 + sweep_norm * 0.25, 0.0, 1.0).astype(np.float32)
    else:
        reveal_field = sweep_norm

    def draw_tool(img_arr: np.ndarray, nx: float, ny: float) -> Image.Image:
        pil = Image.fromarray(img_arr, mode="RGB")
        if pointer == "plotter":
            return draw_plotter_overlay(pil, nx, ny, width, height)
        if pointer in ("hand", "hand_light", "hand_tan", "hand_dark"):
            variant = "hand_light" if pointer == "hand" else pointer
            return draw_artist_hand_overlay(pil, nx, ny, pointer_variant=variant, surface=surface)
        return pil

    # Fast 4-frame trace preview PNG (1-2 seconds!)
    if preview_only:
        os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
        # Panel 1: ~32% lines traced with active tool
        cut1 = int(round(0.32 * total_strokes))
        cx1, cy1 = stroke_coords[min(total_strokes - 1, max(0, cut1 - 1))]
        f1 = draw_tool(np.where((order_full <= cut1)[:, :, None], ink_arr, board_arr), cx1, cy1)
        # Panel 2: Complete ink outline stage
        f2 = Image.fromarray(ink_arr, mode="RGB")
        # Panel 3: Mid-fill stage (subject_first vs background_first preview!)
        if draw_mode == "lines_only":
            f3 = Image.fromarray(bw_arr, mode="RGB")
            f4 = Image.fromarray(ink_arr, mode="RGB")
        else:
            alpha_mid = np.clip((0.52 * 1.15 - reveal_field) * 5.0, 0.0, 1.0)[:, :, None]
            mid_arr = (bw_arr.astype(np.float32) * (1.0 - alpha_mid) + color_arr.astype(np.float32) * alpha_mid).astype(np.uint8)
            f3 = Image.fromarray(mid_arr, mode="RGB")
            f4 = Image.fromarray(color_arr, mode="RGB")

        thumb_h = 460
        thumb_w = max(200, int(round(thumb_h * (width / height))))
        sheet = Image.new("RGB", (thumb_w * 4 + 30, thumb_h + 20), (241, 245, 249))
        for idx, pimg in enumerate((f1, f2, f3, f4)):
            sheet.paste(pimg.resize((thumb_w, thumb_h), Image.Resampling.LANCZOS), (6 + idx * (thumb_w + 6), 10))
        sheet.save(output_path, format="PNG")
        return

    # Video encode timeline frames
    total_frames = max(90, int(round(duration * fps)))
    clean_ratio = max(0.35, min(0.85, lines_ratio))
    active_ratio = 0.88  # remaining 12% = lift + final reveal hold

    if draw_mode == "lines_only":
        outline_end_f = int(total_frames * 0.85)
        shade_end_f = outline_end_f
        color_end_f = outline_end_f
    else:
        outline_end_f = int(total_frames * (active_ratio * clean_ratio))
        shade_end_f = int(total_frames * (active_ratio * (clean_ratio + (1.0 - clean_ratio) * 0.30)))
        color_end_f = int(total_frames * active_ratio)
    lift_end_f = int(total_frames * 0.92)

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    include_audio = audio_style != "mute"
    tmp_wav = tempfile.NamedTemporaryFile(suffix=".wav", delete=False).name if include_audio else None
    tmp_vid = tempfile.NamedTemporaryFile(suffix=".mp4", delete=False).name if include_audio else None
    pipe_target = tmp_vid if include_audio else output_path

    encode_cmd = [
        ffmpeg_bin,
        "-y",
        "-f", "rawvideo",
        "-pix_fmt", "rgb24",
        "-s", f"{width}x{height}",
        "-r", str(fps),
        "-i", "pipe:0",
        "-c:v", "libx264",
        "-preset", "medium",
        "-crf", "18",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        pipe_target,
    ]

    proc = subprocess.Popen(encode_cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdin is not None

    cur_x, cur_y = stroke_coords[0]
    speeds: List[float] = []
    final_frame_arr = ink_arr if draw_mode == "lines_only" else color_arr

    # Cache ordered high-salience coords for realistic hand tracking during Subject-First fill
    sal_ys, sal_xs = np.nonzero(subject_map > 0.52 if color_order == "subject_first" else subject_map < 0.35)
    anchor_x = float(np.mean(sal_xs)) if len(sal_xs) > 0 else width * 0.5
    anchor_y = float(np.mean(sal_ys)) if len(sal_ys) > 0 else height * 0.45

    try:
        for f_idx in range(total_frames):
            draw_cursor = True
            frame_speed = 0.0

            if f_idx <= outline_end_f:
                t = f_idx / max(1, outline_end_f)
                cutoff = int(round(t * total_strokes))
                stroke_mask = order_full <= cutoff
                frame_arr = np.where(stroke_mask[:, :, None], ink_arr, board_arr)
                coord_idx = min(total_strokes - 1, max(0, cutoff - 1))
                tx, ty = stroke_coords[coord_idx]
                cur_x = cur_x * 0.55 + tx * 0.45
                cur_y = cur_y * 0.55 + ty * 0.45
                frame_speed = 0.85 if f_idx > 0 else 0.2

            elif f_idx <= shade_end_f:
                t = (f_idx - outline_end_f) / max(1, shade_end_f - outline_end_f)
                alpha = np.clip((t * 1.15 - reveal_field) * 6.5, 0.0, 1.0)[:, :, None]
                frame_arr = (ink_arr.astype(np.float32) * (1.0 - alpha) + bw_arr.astype(np.float32) * alpha).astype(np.uint8)
                tx = anchor_x + target_w * 0.24 * math.sin(t * math.pi * 6.0)
                ty = y0 + target_h * (0.25 + 0.55 * t)
                cur_x = cur_x * 0.65 + tx * 0.35
                cur_y = cur_y * 0.65 + ty * 0.35
                frame_speed = 0.72

            elif f_idx <= color_end_f:
                t = (f_idx - shade_end_f) / max(1, color_end_f - shade_end_f)
                alpha = np.clip((t * 1.15 - reveal_field) * 5.8, 0.0, 1.0)[:, :, None]
                frame_arr = (bw_arr.astype(np.float32) * (1.0 - alpha) + color_arr.astype(np.float32) * alpha).astype(np.uint8)
                tx = x0 + target_w * (0.2 + 0.6 * abs(math.sin(t * math.pi * 7.5)))
                ty = (anchor_y * (1.0 - t) + (y0 + target_h * 0.65) * t) if color_order == "subject_first" else (y0 + target_h * t)
                cur_x = cur_x * 0.65 + tx * 0.35
                cur_y = cur_y * 0.65 + ty * 0.35
                frame_speed = 0.90

            elif f_idx <= lift_end_f:
                t = (f_idx - color_end_f) / max(1, lift_end_f - color_end_f)
                frame_arr = final_frame_arr
                cur_x = cur_x + (width + 240 - cur_x) * 0.25
                cur_y = cur_y + (height + 240 - cur_y) * 0.25
                frame_speed = max(0.0, 0.3 * (1.0 - t))

            else:
                draw_cursor = False
                t = (f_idx - lift_end_f) / max(1, total_frames - lift_end_f)
                zoom = 1.0 + 0.015 * t
                crop_w = int(round(width / zoom))
                crop_h = int(round(height / zoom))
                cx0 = (width - crop_w) // 2
                cy0 = (height - crop_h) // 2
                zoomed = (
                    Image.fromarray(final_frame_arr, mode="RGB")
                    .crop((cx0, cy0, cx0 + crop_w, cy0 + crop_h))
                    .resize((width, height), Image.Resampling.BILINEAR)
                )
                frame_arr = np.asarray(zoomed, dtype=np.uint8)
                frame_speed = 0.0

            speeds.append(frame_speed)

            if draw_cursor and pointer != "clean":
                out_bytes = draw_tool(frame_arr, cur_x, cur_y).tobytes()
            else:
                out_bytes = frame_arr.tobytes()
            proc.stdin.write(out_bytes)

        proc.stdin.close()
        stderr_out = proc.stderr.read().decode(errors="ignore")
        ret = proc.wait()
        if ret != 0:
            raise RuntimeError(f"FFmpeg video encode failed ({ret}): {stderr_out[-600:]}")

        if include_audio and tmp_wav and tmp_vid:
            synth_pencil_audio_wav(tmp_wav, total_frames / fps, speeds, audio_style)
            mux_cmd = [
                ffmpeg_bin, "-y",
                "-i", tmp_vid, "-i", tmp_wav,
                "-map", "0:v:0", "-map", "1:a:0",
                "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                "-shortest", "-movflags", "+faststart",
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
    # Backward compatible `--style` plus full `--pointer`
    parser.add_argument("--style", choices=["plotter", "hand", "clean"], default="plotter")
    parser.add_argument("--pointer", choices=["plotter", "hand", "hand_light", "hand_tan", "hand_dark", "clean"], default=None)
    parser.add_argument("--aspect", choices=["9:16", "16:9", "1:1"], default="9:16")
    parser.add_argument("--fit", choices=["contain", "cover"], default="contain")
    parser.add_argument("--surface", choices=["paper", "whiteboard", "chalkboard"], default="paper")
    parser.add_argument("--draw-mode", choices=["lines_color", "lines_only"], default="lines_color")
    parser.add_argument("--color-order", choices=["subject_first", "background_first", "sweep"], default="subject_first")
    parser.add_argument("--pen-hold", choices=["light", "medium", "strong"], default="medium")
    parser.add_argument("--lines-ratio", type=float, default=0.60)
    parser.add_argument("--duration", type=float, default=50.0)
    parser.add_argument("--fps", type=int, default=30)
    parser.add_argument("--audio", choices=["0", "1"], default="1")
    parser.add_argument("--audio-style", choices=["plotter", "marker", "chalk", "mute"], default=None)
    parser.add_argument("--preview-only", action="store_true")
    parser.add_argument("--ffmpeg", default="ffmpeg")
    args = parser.parse_args()

    resolved_pointer = args.pointer or args.style
    if args.audio_style is not None:
        resolved_audio = args.audio_style
    elif args.audio == "0":
        resolved_audio = "mute"
    else:
        resolved_audio = "chalk" if args.surface == "chalkboard" else ("plotter" if resolved_pointer == "plotter" else "marker")

    render_sketch_video(
        input_path=args.input,
        output_path=args.output,
        pointer=resolved_pointer,
        aspect=args.aspect,
        fit_mode=args.fit,
        surface=args.surface,
        draw_mode=args.draw_mode,
        color_order=args.color_order,
        pen_hold=args.pen_hold,
        lines_ratio=args.lines_ratio,
        duration=max(8.0, min(120.0, args.duration)),
        fps=max(15, min(60, args.fps)),
        audio_style=resolved_audio,
        preview_only=args.preview_only,
        ffmpeg_bin=args.ffmpeg,
    )


if __name__ == "__main__":
    main()
