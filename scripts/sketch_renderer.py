"""Progressive Sketch, Whiteboard, Chalkboard & Virtual Pen-Plotter Renderer.

Upgraded Vector-Arc & Brush-Swath Engine:
  1. Line Extraction (DoG + local dark valley + speckle removal) for clean pure ink contours.
  2. Vectorized Zhang-Suen 1px Skeletonization + Tangent-Continuous Polyline Chaining
     so outlines draw along real continuous curves, eyes, hairlines & arcs — zero block wiping.
  3. Incremental stroke rasterization + smooth pen-lift glides between disconnected arcs.
  4. Segmented Diagonal Zig-Zag Brush Colouring (Subject-First / Background-First / Sweep)
     keeping untouched panels crisp B&W line art (zero premature muddy grey wash).
  5. Photorealistic RGBA Studio Hand-with-Pen sprites (with automatic calibrated nib anchor),
     Signature Pen Plotter gantry, and Clean/No-Hand modes across 9:16, 16:9, and 1:1.
"""

import argparse
import math
import os
import subprocess
import tempfile
import wave
from collections import deque
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

ASPECT_DIMS: Dict[str, Tuple[int, int]] = {
    "9:16": (1080, 1920),
    "16:9": (1920, 1080),
    "1:1": (1080, 1080),
}

PEN_HOLD_PARAMS: Dict[str, Dict[str, float]] = {
    "light": {"dog_r": 2.5, "dog_thresh": 6.8, "local_diff": 23.0, "dark_cut": 18.0, "ink_boost": 0.56, "min_path_len": 8},
    "medium": {"dog_r": 2.2, "dog_thresh": 5.3, "local_diff": 18.0, "dark_cut": 26.0, "ink_boost": 0.66, "min_path_len": 5},
    "strong": {"dog_r": 1.8, "dog_thresh": 3.0, "local_diff": 11.0, "dark_cut": 38.0, "ink_boost": 0.78, "min_path_len": 3},
}

# Precomputed soft circular and textured bristle brush kernels keyed by radius
_BRUSH_CACHE: Dict[Tuple[int, bool], np.ndarray] = {}


def get_soft_brush(radius: int, bristle: bool = False) -> np.ndarray:
    """Returns cached float32 brush kernel (0..1): crisp nib circle for ink outlines, or solid core + 38-deg bristle-streak skirt for painterly color."""
    key = (radius, bristle)
    if key in _BRUSH_CACHE:
        return _BRUSH_CACHE[key]
    yy, xx = np.mgrid[-radius : radius + 1, -radius : radius + 1]
    r_f = max(1.0, float(radius))
    dist = np.hypot(xx, yy) / r_f
    base = np.clip((1.0 - dist) * 1.45, 0.0, 1.0)
    if bristle and radius >= 14:
        # Rotate coordinates along ~38-deg painter stroke direction (v = perpendicular fiber axis)
        v_ax = -xx * 0.62 + yy * 0.78
        u_ax = xx * 0.78 + yy * 0.62
        # Multi-frequency bristle hair streaks ONLY in outer skirt (dist > 0.56); keep center 56% 100% solid (zero holes!)
        rng_b = np.random.default_rng(31)
        fiber_noise = rng_b.normal(0.0, 0.16, (1, 2 * radius + 1)).astype(np.float32)
        v_idx = np.clip(np.round(v_ax + radius).astype(np.int32), 0, 2 * radius)
        fibers = np.sin(v_ax * 0.78) * 0.18 + np.sin(v_ax * 1.85) * 0.11 + fiber_noise[0, v_idx]
        # Elliptical painter bristle elongation slightly along stroke vector u
        e_dist = np.hypot(u_ax * 0.88, v_ax * 1.08) / r_f
        outer = np.clip((1.0 - e_dist) * 1.85 + fibers * 0.75, 0.0, 1.0)
        core = np.clip((0.64 - e_dist) * 6.0, 0.0, 1.0)
        kernel = np.maximum(core, outer).astype(np.float32)
    else:
        kernel = base.astype(np.float32)
    _BRUSH_CACHE[key] = kernel
    return kernel


def stamp_line_mask(
    mask: np.ndarray,
    p0: Tuple[float, float],
    p1: Tuple[float, float],
    radius: int,
    region_crop: Optional[Tuple[int, int, np.ndarray]] = None,
    bristle: bool = False,
) -> None:
    """In-place anti-aliased float32 capsule stamp from p0 to p1 onto (H, W) mask, optionally using textured bristle edge."""
    h, w = mask.shape
    x0, y0 = p0
    x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0
    dist = math.hypot(dx, dy)
    steps = max(1, int(math.ceil(dist / max(2.0, radius * 0.36))))
    kernel = get_soft_brush(radius, bristle=bristle)

    if region_crop is not None:
        rx0, ry0, r_alpha = region_crop
        rh, rw = r_alpha.shape
    else:
        rx0, ry0, r_alpha, rh, rw = 0, 0, None, h, w

    for s in range(steps + 1):
        u = s / steps
        cx = int(round(x0 + dx * u))
        cy = int(round(y0 + dy * u))
        x_a, x_b = cx - radius, cx + radius + 1
        y_a, y_b = cy - radius, cy + radius + 1
        kx_a, ky_a = 0, 0
        if x_a < 0:
            kx_a = -x_a
            x_a = 0
        if y_a < 0:
            ky_a = -y_a
            y_a = 0
        if x_b > w:
            x_b = w
        if y_b > h:
            y_b = h
        if r_alpha is not None:
            if x_a < rx0:
                kx_a += rx0 - x_a
                x_a = rx0
            if y_a < ry0:
                ky_a += ry0 - y_a
                y_a = ry0
            if x_b > rx0 + rw:
                x_b = rx0 + rw
            if y_b > ry0 + rh:
                y_b = ry0 + rh
        if x_a >= x_b or y_a >= y_b:
            continue
        sub_k = kernel[ky_a : ky_a + (y_b - y_a), kx_a : kx_a + (x_b - x_a)]
        if r_alpha is not None:
            sub_k = sub_k * r_alpha[y_a - ry0 : y_b - ry0, x_a - rx0 : x_b - rx0]
        np.maximum(mask[y_a:y_b, x_a:x_b], sub_k, out=mask[y_a:y_b, x_a:x_b])


def build_surface_canvas(surface: str, width: int, height: int) -> Tuple[np.ndarray, np.ndarray, bool]:
    """Generates crisp paper/whiteboard/chalkboard textured backdrop + stroke ink color."""
    rng = np.random.default_rng(42)
    is_dark_board = surface == "chalkboard"

    if surface == "whiteboard":
        base = np.array([252, 252, 254], dtype=np.int16)
        grain = rng.integers(-1, 2, size=(height, width, 1), dtype=np.int16)
        board = np.clip(base[None, None, :] + grain, 248, 255).astype(np.uint8)
        stroke_color = np.array([62, 64, 70], dtype=np.float32)
    elif surface == "chalkboard":
        base = np.array([26, 33, 30], dtype=np.int16)
        fine = rng.integers(-5, 6, size=(height, width, 1), dtype=np.int16)
        yy, xx = np.mgrid[0:height, 0:width]
        vignette = (np.sin(xx / 180.0) * 3.0 + np.cos(yy / 210.0) * 3.0).astype(np.int16)[:, :, None]
        board = np.clip(base[None, None, :] + fine + vignette, 14, 48).astype(np.uint8)
        stroke_color = np.array([242, 244, 236], dtype=np.float32)
    else:
        base = np.array([248, 245, 238], dtype=np.int16)
        grain = rng.integers(-2, 3, size=(height, width, 1), dtype=np.int16)
        board = np.clip(base[None, None, :] + grain, 236, 255).astype(np.uint8)
        stroke_color = np.array([66, 62, 58], dtype=np.float32)

    return board, stroke_color, is_dark_board


def compute_subject_map(resized_rgb: Image.Image) -> np.ndarray:
    """Computes a 0..1 human/hero subject saliency map (skin + hair/eyes + garment chroma + outer border taper)."""
    arr = np.asarray(resized_rgb, dtype=np.float32) / 255.0
    h, w, _ = arr.shape
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]

    chroma = arr.max(axis=2) - arr.min(axis=2)
    gray = 0.299 * r + 0.587 * g + 0.114 * b

    # Human portrait cues: warm skin tone + deep dark hair/eyes
    skin_cue = np.clip((r - b) * 3.2, 0.0, 1.0) * ((gray > 0.22) & (gray < 0.88)).astype(np.float32)
    hair_eye_cue = np.clip((0.46 - gray) * 2.4, 0.0, 1.0)

    gx = np.zeros_like(gray)
    gy = np.zeros_like(gray)
    gx[:, 1:-1] = np.abs(gray[:, 2:] - gray[:, :-2])
    gy[1:-1, :] = np.abs(gray[2:, :] - gray[:-2, :])
    edge_energy = np.clip((gx + gy) * 2.2, 0.0, 1.0)

    yy, xx = np.mgrid[0:h, 0:w]
    nx = (xx - w * 0.5) / max(1.0, w * 0.5)
    # Keep wide central 76% hero zone high while strongly down-weighting outer wall/border strips
    border_taper = np.clip(1.0 - 0.72 * (nx**4), 0.18, 1.0)

    raw_sal = (0.34 * skin_cue + 0.30 * hair_eye_cue + 0.24 * chroma + 0.14 * edge_energy) * border_taper
    sal_pil = Image.fromarray(np.clip(raw_sal * 255.0, 0, 255).astype(np.uint8), mode="L")
    blur_radius = max(14, int(min(w, h) * 0.06))
    smooth_sal = np.asarray(sal_pil.filter(ImageFilter.GaussianBlur(radius=blur_radius)), dtype=np.float32) / 255.0
    smooth_sal = smooth_sal * np.clip(1.0 - 0.55 * (nx**6), 0.2, 1.0)

    lo = float(np.percentile(smooth_sal, 8))
    hi = float(np.percentile(smooth_sal, 95))
    return np.clip((smooth_sal - lo) / max(0.05, hi - lo), 0.0, 1.0).astype(np.float32)


def zhang_suen_thin(binary: np.ndarray, max_iters: int = 20) -> np.ndarray:
    """Fast vectorized Zhang-Suen topological thinning reducing strokes to 1px curves."""
    img = binary.astype(np.uint8).copy()
    # Clear 1px border safely
    img[0, :] = 0
    img[-1, :] = 0
    img[:, 0] = 0
    img[:, -1] = 0

    for _ in range(max_iters):
        changed = False
        for step in (0, 1):
            p2 = img[:-2, 1:-1]
            p3 = img[:-2, 2:]
            p4 = img[1:-1, 2:]
            p5 = img[2:, 2:]
            p6 = img[2:, 1:-1]
            p7 = img[2:, :-2]
            p8 = img[1:-1, :-2]
            p9 = img[:-2, :-2]

            center = img[1:-1, 1:-1] > 0
            n_sum = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9

            # 0 -> 1 clockwise transitions around boundary
            a = (
                ((p2 == 0) & (p3 == 1)).astype(np.uint8)
                + ((p3 == 0) & (p4 == 1)).astype(np.uint8)
                + ((p4 == 0) & (p5 == 1)).astype(np.uint8)
                + ((p5 == 0) & (p6 == 1)).astype(np.uint8)
                + ((p6 == 0) & (p7 == 1)).astype(np.uint8)
                + ((p7 == 0) & (p8 == 1)).astype(np.uint8)
                + ((p8 == 0) & (p9 == 1)).astype(np.uint8)
                + ((p9 == 0) & (p2 == 1)).astype(np.uint8)
            )

            if step == 0:
                cond = (p2 * p4 * p6 == 0) & (p4 * p6 * p8 == 0)
            else:
                cond = (p2 * p4 * p8 == 0) & (p2 * p6 * p8 == 0)

            to_clear = center & (n_sum >= 2) & (n_sum <= 6) & (a == 1) & cond
            if np.any(to_clear):
                img[1:-1, 1:-1][to_clear] = 0
                changed = True
        if not changed:
            break
    return img > 0


_OFFSETS_8: Tuple[Tuple[int, int], ...] = (
    (-1, -1), (0, -1), (1, -1),
    (-1, 0),           (1, 0),
    (-1, 1),  (0, 1),  (1, 1),
)


def detect_num_bands(
    ink_mask: np.ndarray,
    bbox: Tuple[int, int, int, int],
    aspect: str,
) -> int:
    """Auto-detects whether a 9:16 image actually contains 3 stacked panels vs a single portrait/scene."""
    if aspect != "9:16":
        return 1
    x0, y0, tw, th = bbox
    roi = ink_mask[y0 : y0 + th, x0 + int(tw * 0.12) : x0 + int(tw * 0.88)]
    if roi.size == 0 or th < 120:
        return 1
    row_density = roi.mean(axis=1)

    def has_panel_seam(frac_lo: float, frac_hi: float) -> bool:
        band = row_density[int(th * frac_lo) : int(th * frac_hi)]
        if len(band) < 3:
            return False
        # Either a strong continuous horizontal border rule (> 0.62) OR a wide clean white gutter (< 0.025 across 4+ rows)
        if float(band.max()) >= 0.62:
            return True
        low = band < 0.025
        # check 4 consecutive clean rows
        for k in range(len(low) - 3):
            if low[k : k + 4].all():
                return True
        return False

    return 3 if (has_panel_seam(0.24, 0.42) and has_panel_seam(0.58, 0.76)) else 1


def extract_vector_polylines(
    ink_mask: np.ndarray,
    subject_map: np.ndarray,
    bbox: Tuple[int, int, int, int],
    width: int,
    height: int,
    aspect: str = "9:16",
    color_order: str = "subject_first",
    min_path_len: int = 4,
    num_bands: int = 1,
) -> List[List[Tuple[float, float]]]:
    """Skeletonizes ink_mask and orders curves in Two Passes: Hero Subjects first, then Background details."""
    # Downsample 2x via 2x2 max-pooling -> clean 1px curves in < 80ms
    scale = 2
    sw, sh = width // scale, height // scale
    small = ink_mask[: sh * scale, : sw * scale].reshape(sh, scale, sw, scale).any(axis=(1, 3))

    skel = zhang_suen_thin(small, max_iters=18)
    ys, xs = np.nonzero(skel)
    if len(xs) == 0:
        return [[(width * 0.5, height * 0.5)]]

    # Compute 8-neighbor degree per skeleton pixel to prioritize true curve endpoints first
    deg = np.zeros_like(skel, dtype=np.uint8)
    for dx, dy in _OFFSETS_8:
        deg[1:-1, 1:-1] += skel[1 + dy : sh - 1 + dy if dy != 1 else sh, 1 + dx : sw - 1 + dx if dx != 1 else sw]

    endpoints: List[Tuple[int, int]] = []
    other_pts: List[Tuple[int, int]] = []
    for x_i, y_i in zip(xs.tolist(), ys.tolist()):
        if deg[y_i, x_i] <= 1:
            endpoints.append((x_i, y_i))
        else:
            other_pts.append((x_i, y_i))

    visited = np.zeros_like(skel, dtype=bool)
    raw_chains: List[List[Tuple[int, int]]] = []

    def trace_from(sx: int, sy: int) -> List[Tuple[int, int]]:
        chain = [(sx, sy)]
        visited[sy, sx] = True
        cx, cy = sx, sy
        prev_dx, prev_dy = 0.0, 0.0

        while True:
            best_pt: Optional[Tuple[int, int]] = None
            best_score = -1e9
            for dx, dy in _OFFSETS_8:
                nx, ny = cx + dx, cy + dy
                if 0 <= nx < sw and 0 <= ny < sh and skel[ny, nx] and not visited[ny, nx]:
                    # Strong tangent continuity preference avoids jagged branch turns
                    step_len = math.hypot(dx, dy)
                    ux, uy = dx / step_len, dy / step_len
                    if prev_dx != 0.0 or prev_dy != 0.0:
                        align = ux * prev_dx + uy * prev_dy
                    else:
                        align = 0.25 if dx >= 0 else 0.0
                    # Slightly favor continuing in same direction over sharp orthogonal hop
                    score = align * 4.0 - (0.08 * step_len)
                    if score > best_score:
                        best_score = score
                        best_pt = (nx, ny)
            if best_pt is None:
                break
            nx, ny = best_pt
            step_dx, step_dy = nx - cx, ny - cy
            sl = math.hypot(step_dx, step_dy)
            prev_dx = prev_dx * 0.45 + (step_dx / sl) * 0.55
            prev_dy = prev_dy * 0.45 + (step_dy / sl) * 0.55
            visited[ny, nx] = True
            chain.append((nx, ny))
            cx, cy = nx, ny
            if len(chain) >= 260:
                break
        return chain

    for sx, sy in endpoints:
        if not visited[sy, sx]:
            c = trace_from(sx, sy)
            if len(c) >= min_path_len:
                raw_chains.append(c)

    for sx, sy in other_pts:
        if not visited[sy, sx]:
            c = trace_from(sx, sy)
            if len(c) >= min_path_len:
                raw_chains.append(c)

    if not raw_chains:
        return [[(width * 0.5, height * 0.5)]]

    # Scale polylines back to full 1080p canvas space and subsample gently (~5-7px per step)
    full_chains: List[List[Tuple[float, float]]] = []
    for ch in raw_chains:
        pts: List[Tuple[float, float]] = []
        last_pt: Optional[Tuple[float, float]] = None
        for idx, (px, py) in enumerate(ch):
            fx, fy = px * scale + 0.5, py * scale + 0.5
            if last_pt is None or idx == len(ch) - 1 or math.hypot(fx - last_pt[0], fy - last_pt[1]) >= 5.5:
                pts.append((fx, fy))
                last_pt = (fx, fy)
        if len(pts) >= 2:
            full_chains.append(pts)

    if not full_chains:
        return [[(width * 0.5, height * 0.5)]]

    # Classify each curve by auto-detected panel AND Subject Tier (0 = Hero Subject, 1 = Background details)
    x0, y0, tw, th = bbox
    dense_sketch = len(full_chains) > 1200
    filtered_chains: List[List[Tuple[float, float]]] = []
    for pts in full_chains:
        if dense_sketch and len(pts) < max(7, min_path_len + 2):
            continue
        filtered_chains.append(pts)
    if len(filtered_chains) >= 60:
        full_chains = filtered_chains

    sal_scores: List[float] = []
    meta_chains: List[Tuple[int, float, bool, List[Tuple[float, float]]]] = []

    for pts in full_chains:
        mid_x, mid_y = pts[len(pts) // 2]
        band = int(max(0, min(num_bands - 1, (mid_y - y0) // max(1, th / float(num_bands))))) if num_bands > 1 else 0
        xs_c = [max(0, min(width - 1, int(p[0]))) for p in pts]
        ys_c = [max(0, min(height - 1, int(p[1]))) for p in pts]
        sal_val = float(np.mean(subject_map[ys_c, xs_c]))
        # Slightly boost long continuous anatomical outlines when dense sketch texture is present
        anchor_boost = sal_val + (min(0.18, len(pts) * 0.004) if dense_sketch else 0.0)
        # Detect straight outer box borders/pillars hugging left/right frame margins
        avg_x = sum(xs_c) / len(xs_c)
        border_hug = avg_x < (x0 + tw * 0.11) or avg_x > (x0 + tw * 0.89)
        sal_scores.append(anchor_boost)
        meta_chains.append((band, anchor_boost, border_hug, pts))

    sal_cutoff = float(np.percentile(sal_scores, 48)) if sal_scores else 0.45

    def order_group(b_list: List[List[Tuple[float, float]]]) -> List[List[Tuple[float, float]]]:
        if not b_list:
            return []
        out_group: List[List[Tuple[float, float]]] = []
        idxs = list(range(len(b_list)))
        idxs.sort(key=lambda idx: b_list[idx][0][1] - len(b_list[idx]) * 1.4)
        first_idx = idxs[0]
        out_group.append(b_list[first_idx])
        cur_end = b_list[first_idx][-1]

        starts = np.array([b_list[i][0] for i in range(len(b_list))], dtype=np.float32)
        ends = np.array([b_list[i][-1] for i in range(len(b_list))], dtype=np.float32)
        lens = np.array([len(b_list[i]) for i in range(len(b_list))], dtype=np.float32)
        used = np.zeros(len(b_list), dtype=bool)
        used[first_idx] = True

        for _ in range(len(b_list) - 1):
            avail = np.flatnonzero(~used)
            if len(avail) == 0:
                break
            cx_f, cy_f = cur_end
            d_start = np.hypot(starts[avail, 0] - cx_f, starts[avail, 1] - cy_f)
            d_end = np.hypot(ends[avail, 0] - cx_f, ends[avail, 1] - cy_f)
            min_d = np.minimum(d_start, d_end)
            score = min_d - np.minimum(lens[avail] * 2.2, 65.0)
            best_rel = int(np.argmin(score))
            pick = int(avail[best_rel])
            used[pick] = True
            chosen = b_list[pick]
            if d_end[best_rel] < d_start[best_rel]:
                chosen = list(reversed(chosen))
            out_group.append(chosen)
            cur_end = chosen[-1]
        return out_group

    if color_order == "sweep":
        ordered: List[List[Tuple[float, float]]] = []
        for b_idx in range(num_bands):
            grp = [pts for b, _, _, pts in meta_chains if b == b_idx]
            ordered.extend(order_group(grp))
        return ordered

    tier_order = (0, 1) if color_order == "subject_first" else (1, 0)
    ordered = []
    for tier in tier_order:
        for b_idx in range(num_bands):
            grp: List[List[Tuple[float, float]]] = []
            for b, s_val, b_hug, pts in meta_chains:
                if b != b_idx:
                    continue
                is_hero = (s_val >= sal_cutoff) and (not b_hug)
                pts_tier = 0 if is_hero else 1
                if pts_tier == tier:
                    grp.append(pts)
            ordered.extend(order_group(grp))

    return ordered


def build_color_brush_ops(
    color_arr: np.ndarray,
    board_arr: np.ndarray,
    subject_map: np.ndarray,
    bbox: Tuple[int, int, int, int],
    width: int,
    height: int,
    aspect: str = "9:16",
    color_order: str = "subject_first",
    is_dark_board: bool = False,
    num_bands: int = 1,
) -> Tuple[List[Tuple[Tuple[float, float], Tuple[float, float], bool, int, int]], List[Tuple[int, int, np.ndarray]]]:
    """Generates silky continuous ~38-deg bristle brush strokes flowing smoothly outward from hero faces (never splits highlights from shadows)."""
    from collections import deque

    x0, y0, tw, th = bbox
    scale = 4
    sw, sh = max(48, width // scale), max(48, height // scale)

    # 1. Build UNBROKEN solid subject/paint mask (morphologically closed so skin/shoulder highlights never punch holes!)
    small_col = Image.fromarray(color_arr, mode="RGB").resize((sw, sh), Image.Resampling.BILINEAR)
    small_board = Image.fromarray(board_arr, mode="RGB").resize((sw, sh), Image.Resampling.BILINEAR)
    sc_arr = np.asarray(small_col, dtype=np.float32)
    sb_arr = np.asarray(small_board, dtype=np.float32)
    diff = np.abs(sc_arr - sb_arr).max(axis=2)
    luma_s = 0.299 * sc_arr[:, :, 0] + 0.587 * sc_arr[:, :, 1] + 0.114 * sc_arr[:, :, 2]
    raw_fg = (diff > 10) if is_dark_board else ((diff > 10) | (luma_s < 247.0))

    # Morphological closing on coarse grid bridges bright skin/flower highlights cleanly into 1 continuous painting plane
    fg_pil = Image.fromarray(np.where(raw_fg, 255, 0).astype(np.uint8), mode="L")
    closed_fg = fg_pil.filter(ImageFilter.MaxFilter(size=5)).filter(ImageFilter.MinFilter(size=3))
    has_paint = np.asarray(closed_fg, dtype=np.uint8) > 80

    sal_small = np.asarray(
        Image.fromarray(np.clip(subject_map * 255.0, 0, 255).astype(np.uint8), mode="L").resize((sw, sh), Image.Resampling.BILINEAR),
        dtype=np.float32,
    ) / 255.0

    # Find warm skin/face hero focus per panel so paint flows naturally Face -> Neck/Shoulder -> Hair/Garments
    r_c, b_c = sc_arr[:, :, 0], sc_arr[:, :, 2]
    skin_s = np.clip((r_c - b_c) / 38.0, 0.0, 1.0) * ((luma_s > 65) & (luma_s < 235)).astype(np.float32)
    hero_cue = sal_small * 0.65 + skin_s * 0.35

    bx0, by0 = max(0, x0 // scale), max(0, y0 // scale)
    bw, bh = max(1, tw // scale), max(1, th // scale)

    panel_anchors: List[Tuple[float, float]] = []
    for p_idx in range(num_bands):
        py_a = by0 + int(bh * (p_idx / float(num_bands)))
        py_b = by0 + int(bh * ((p_idx + 0.62) / float(num_bands)))
        sub_h = hero_cue[py_a:max(py_a + 2, py_b), bx0:min(sw, bx0 + bw)]
        if sub_h.size > 0 and float(sub_h.max()) > 0.05:
            hy, hx = np.unravel_index(int(np.argmax(sub_h)), sub_h.shape)
            panel_anchors.append((float(bx0 + hx) * scale, float(py_a + hy) * scale))
        else:
            panel_anchors.append((float(x0 + tw * 0.5), float(y0 + th * ((p_idx + 0.4) / float(num_bands)))))

    # 2. Extract whole spatial components per panel (no palette splitting!)
    visited = np.zeros((sh, sw), dtype=bool)
    whole_regions: List[Tuple[int, np.ndarray, np.ndarray]] = []
    for sy in range(by0, min(sh, by0 + bh + 1)):
        panel = int(max(0, min(num_bands - 1, (sy - by0) // max(1, bh / float(num_bands))))) if num_bands > 1 else 0
        for sx in range(bx0, min(sw, bx0 + bw + 1)):
            if visited[sy, sx] or not has_paint[sy, sx]:
                continue
            pts_y, pts_x = [], []
            q_bfs = deque([(sy, sx)])
            visited[sy, sx] = True
            while q_bfs:
                cy, cx = q_bfs.popleft()
                pts_y.append(cy)
                pts_x.append(cx)
                for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    ny_i, nx_i = cy + dy, cx + dx
                    if by0 <= ny_i < min(sh, by0 + bh + 1) and bx0 <= nx_i < min(sw, bx0 + bw + 1):
                        if not visited[ny_i, nx_i] and has_paint[ny_i, nx_i]:
                            p_ny = int(max(0, min(num_bands - 1, (ny_i - by0) // max(1, bh / float(num_bands))))) if num_bands > 1 else 0
                            if p_ny == panel:
                                visited[ny_i, nx_i] = True
                                q_bfs.append((ny_i, nx_i))
            if len(pts_y) >= 16:
                whole_regions.append((panel, np.array(pts_y, dtype=np.int32), np.array(pts_x, dtype=np.int32)))

    if not whole_regions:
        cx, cy = float(width * 0.5), float(height * 0.5)
        full_mask = np.ones((height, width), dtype=np.float32)
        return [((cx, cy), (cx + 1.0, cy + 1.0), True, 56, 0)], [(0, 0, full_mask)]

    # 3. Slice each whole component into angled ~38-deg artist brush ribbons & chunk long passes so faces/body paint smoothly
    brush_r = max(44, int(width * 0.048))
    stride = max(24.0, float(brush_r) * 0.56)
    seg_max_len = max(140.0, float(width) * 0.16)
    cos_a, sin_a = 0.78, 0.62

    region_crops: List[Tuple[int, int, np.ndarray]] = []
    # Each ribbon: (panel, dist_hero, u_coord, sal_m, p_start, p_stop, reg_idx)
    ribbons: List[Tuple[int, float, float, float, Tuple[float, float], Tuple[float, float], int]] = []

    for r_idx, (panel, ay, ax) in enumerate(whole_regions):
        pad = 18
        min_x = max(0, int(ax.min()) * scale - pad)
        max_x = min(width, (int(ax.max()) + 1) * scale + pad)
        min_y = max(0, int(ay.min()) * scale - pad)
        max_y = min(height, (int(ay.max()) + 1) * scale + pad)
        cw_r, ch_r = max(8, max_x - min_x), max(8, max_y - min_y)

        s_x0, s_y0 = max(0, min_x // scale), max(0, min_y // scale)
        s_x1, s_y1 = min(sw, (max_x + scale - 1) // scale), min(sh, (max_y + scale - 1) // scale)
        sub_bin = np.zeros((max(2, s_y1 - s_y0), max(2, s_x1 - s_x0)), dtype=np.uint8)
        sub_bin[np.clip(ay - s_y0, 0, sub_bin.shape[0] - 1), np.clip(ax - s_x0, 0, sub_bin.shape[1] - 1)] = 255
        sub_pil = Image.fromarray(sub_bin, mode="L").filter(ImageFilter.MaxFilter(size=3))
        alpha_r = (
            np.asarray(
                sub_pil.resize((cw_r, ch_r), Image.Resampling.BILINEAR).filter(ImageFilter.GaussianBlur(radius=4.5)),
                dtype=np.float32,
            )
            / 255.0
        )
        region_crops.append((min_x, min_y, np.clip(alpha_r * 1.25, 0.0, 1.0)))

        ry_pts = (ay.astype(np.float32) + 0.5) * scale
        rx_pts = (ax.astype(np.float32) + 0.5) * scale
        u_vals = rx_pts * cos_a + ry_pts * sin_a
        v_vals = -rx_pts * sin_a + ry_pts * cos_a
        u_min, u_max = float(u_vals.min()), float(u_vals.max())
        n_steps = max(2, int(math.ceil((u_max - u_min) / stride)) + 1)
        anchor_x, anchor_y = panel_anchors[panel]

        for s_i in range(n_steps):
            u_c = u_min + (u_max - u_min) * (s_i / max(1, n_steps - 1))
            band_m = np.abs(u_vals - u_c) <= max(20.0, stride * 0.90)
            if not np.any(band_m):
                continue
            v_lo = float(v_vals[band_m].min())
            v_hi = float(v_vals[band_m].max())
            # Split long strokes into coherent brush sweeps so the artist paints one section smoothly before moving outward
            n_sub = max(1, int(math.ceil((v_hi - v_lo) / seg_max_len)))
            for sub_k in range(n_sub):
                va = v_lo + (v_hi - v_lo) * (sub_k / float(n_sub))
                vb = v_lo + (v_hi - v_lo) * ((sub_k + 1) / float(n_sub))
                p0 = (
                    float(np.clip(u_c * cos_a - va * sin_a, x0, x0 + tw - 1)),
                    float(np.clip(u_c * sin_a + va * cos_a, y0, y0 + th - 1)),
                )
                p1 = (
                    float(np.clip(u_c * cos_a - vb * sin_a, x0, x0 + tw - 1)),
                    float(np.clip(u_c * sin_a + vb * cos_a, y0, y0 + th - 1)),
                )
                mx, my = (p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5
                sx_m = max(0, min(width - 1, int(mx)))
                sy_m = max(0, min(height - 1, int(my)))
                sal_m = float(subject_map[sy_m, sx_m])
                d_hero = math.hypot(mx - anchor_x, my - anchor_y)
                ribbons.append((panel, d_hero, u_c, sal_m, p0, p1, r_idx))

    if not ribbons:
        cx, cy = float(width * 0.5), float(height * 0.5)
        full_mask = np.ones((height, width), dtype=np.float32)
        return [((cx, cy), (cx + 1.0, cy + 1.0), True, brush_r, 0)], [(0, 0, full_mask)]

    # 4. Walk ribbons smoothly outward from Hero Face (or inward / diagonal sweep) with minimal travel jitter
    brush_ops: List[Tuple[Tuple[float, float], Tuple[float, float], bool, int, int]] = []
    for p_idx in range(num_bands):
        p_ribbons = [rb for rb in ribbons if rb[0] == p_idx]
        if not p_ribbons:
            continue

        if color_order == "sweep":
            # Smooth continuous 38-deg diagonal painterly sweep across the whole panel (zero straight horizontal wiper!)
            p_ribbons.sort(key=lambda rb: (round(rb[2] / max(1.0, stride)), rb[4][1]))
            ordered_p = p_ribbons
            # Zigzag adjacent sweeps smoothly
            prev_end_s: Optional[Tuple[float, float]] = None
            for idx_rb, (_, _, _, _, pa, pb, r_i) in enumerate(ordered_p):
                if idx_rb % 2 == 1:
                    pa, pb = pb, pa
                if prev_end_s is not None and math.hypot(pa[0] - prev_end_s[0], pa[1] - prev_end_s[1]) > brush_r * 2.2:
                    brush_ops.append((prev_end_s, pa, False, brush_r, -1))
                brush_ops.append((pa, pb, True, brush_r, r_i))
                prev_end_s = pb
            continue

        # Subject-First starts on closest hero face ribbon and ripples coherently outward; BG-First starts farthest out
        if color_order == "background_first":
            p_ribbons.sort(key=lambda rb: (-rb[1], rb[3]))
        else:
            p_ribbons.sort(key=lambda rb: (rb[1] - rb[3] * 140.0, rb[2]))

        used = np.zeros(len(p_ribbons), dtype=bool)
        cur_rb = p_ribbons[0]
        used[0] = True
        pa, pb, r_i = cur_rb[4], cur_rb[5], cur_rb[6]
        if brush_ops:
            brush_ops.append((brush_ops[-1][1], pa, False, brush_r, -1))
        brush_ops.append((pa, pb, True, brush_r, r_i))
        cur_end = pb

        starts = np.array([rb[4] for rb in p_ribbons], dtype=np.float32)
        ends = np.array([rb[5] for rb in p_ribbons], dtype=np.float32)
        d_heroes = np.array([rb[1] for rb in p_ribbons], dtype=np.float32)
        sals = np.array([rb[3] for rb in p_ribbons], dtype=np.float32)

        for _ in range(len(p_ribbons) - 1):
            avail = np.flatnonzero(~used)
            if len(avail) == 0:
                break
            cx_f, cy_f = cur_end
            d_s = np.hypot(starts[avail, 0] - cx_f, starts[avail, 1] - cy_f)
            d_e = np.hypot(ends[avail, 0] - cx_f, ends[avail, 1] - cy_f)
            min_d = np.minimum(d_s, d_e)
            if color_order == "background_first":
                radial_term = -d_heroes[avail] * 0.48
            else:
                radial_term = d_heroes[avail] * 0.48 - sals[avail] * 85.0
            cost = min_d + radial_term
            best_rel = int(np.argmin(cost))
            pick = int(avail[best_rel])
            used[pick] = True
            rb_p = p_ribbons[pick]
            pa_n, pb_n = (rb_p[5], rb_p[4]) if d_e[best_rel] < d_s[best_rel] else (rb_p[4], rb_p[5])
            if math.hypot(pa_n[0] - cur_end[0], pa_n[1] - cur_end[1]) > brush_r * 2.2:
                brush_ops.append((cur_end, pa_n, False, brush_r, -1))
            brush_ops.append((pa_n, pb_n, True, brush_r, rb_p[6]))
            cur_end = pb_n

    if not brush_ops:
        cx, cy = float(width * 0.5), float(height * 0.5)
        full_mask = np.ones((height, width), dtype=np.float32)
        return [((cx, cy), (cx + 1.0, cy + 1.0), True, brush_r, 0)], [(0, 0, full_mask)]

    return brush_ops, region_crops


def _strip_solid_studio_backdrop(resized_rgb: Image.Image, target_bg_arr: np.ndarray) -> Tuple[Image.Image, Optional[np.ndarray]]:
    """Detects uniform solid studio/sticker backdrops (e.g. terracotta/dark maroon on white boards)
    via border flood-fill and replaces them cleanly with paper/whiteboard while keeping characters untouched.
    Returns (cleaned_rgb_image, foreground_mask_or_None).
    """
    arr = np.asarray(resized_rgb, dtype=np.float32)
    h, w, _ = arr.shape
    if h < 48 or w < 48:
        return resized_rgb, None

    border_px = np.concatenate(
        [arr[0:3, :, :].reshape(-1, 3), arr[-3:, :, :].reshape(-1, 3), arr[:, 0:3, :].reshape(-1, 3), arr[:, -3:, :].reshape(-1, 3)],
        axis=0,
    )
    bg_rgb = np.median(border_px, axis=0)
    bg_luma = float(0.299 * bg_rgb[0] + 0.587 * bg_rgb[1] + 0.114 * bg_rgb[2])
    bg_chroma = float(bg_rgb.max() - bg_rgb.min())
    # Skip if the border is already clean light white/ivory paper
    if bg_luma >= 224.0 and bg_chroma < 26.0:
        return resized_rgb, None

    border_dist = np.linalg.norm(border_px - bg_rgb[None, :], axis=1)
    if float((border_dist < 28.0).mean()) < 0.55:
        return resized_rgb, None

    # Fast 4-connected BFS on 0.35x scaled grid
    sh, sw = max(32, int(round(h * 0.35))), max(32, int(round(w * 0.35)))
    small = np.asarray(resized_rgb.resize((sw, sh), Image.Resampling.BILINEAR), dtype=np.float32)
    match = np.linalg.norm(small - bg_rgb[None, None, :], axis=2) < 30.0
    bg_small = np.zeros((sh, sw), dtype=np.uint8)
    q: deque[Tuple[int, int]] = deque()
    for sx in range(sw):
        if match[0, sx]:
            bg_small[0, sx] = 1
            q.append((0, sx))
        if match[sh - 1, sx] and not bg_small[sh - 1, sx]:
            bg_small[sh - 1, sx] = 1
            q.append((sh - 1, sx))
    for sy in range(sh):
        if match[sy, 0] and not bg_small[sy, 0]:
            bg_small[sy, 0] = 1
            q.append((sy, 0))
        if match[sy, sw - 1] and not bg_small[sy, sw - 1]:
            bg_small[sy, sw - 1] = 1
            q.append((sy, sw - 1))

    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < sh and 0 <= nx < sw and not bg_small[ny, nx] and match[ny, nx]:
                bg_small[ny, nx] = 1
                q.append((ny, nx))

    bg_ratio = float(bg_small.mean())
    if bg_ratio < 0.14 or bg_ratio > 0.92:
        return resized_rgb, None

    fg_small = Image.fromarray(((1 - bg_small) * 255).astype(np.uint8), mode="L")
    fg_full = fg_small.resize((w, h), Image.Resampling.BILINEAR).filter(ImageFilter.GaussianBlur(radius=1.1))
    fg_alpha = np.clip(np.asarray(fg_full, dtype=np.float32) / 255.0, 0.0, 1.0)
    # Subtle soft drop edge around white die-cut sticker outlines on white boards so sticker borders remain crisp
    outer_ring = np.asarray(fg_full.filter(ImageFilter.MaxFilter(size=5)), dtype=np.float32) / 255.0
    rim = np.clip(outer_ring - fg_alpha, 0.0, 1.0)

    cleaned = target_bg_arr.astype(np.float32) * (1.0 - fg_alpha[:, :, None]) + arr * fg_alpha[:, :, None]
    # Add very faint warm graphite rim around white sticker borders so sticker shapes read clearly on white paper
    cleaned = cleaned * (1.0 - rim[:, :, None] * 0.14) + np.array([150.0, 146.0, 140.0]) * (rim[:, :, None] * 0.14)
    out_im = Image.fromarray(np.clip(cleaned, 0, 255).astype(np.uint8), mode="RGB")
    return out_im, fg_alpha > 0.15


def load_fitted_layers(
    input_path: str,
    width: int,
    height: int,
    fit_mode: str = "contain",
    surface: str = "paper",
    pen_hold: str = "medium",
    raw_override: Optional[Image.Image] = None,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, Tuple[int, int, int, int], bool]:
    """Loads any image cleanly onto chosen surface and computes clean DoG ink lines + color + saliency."""
    if raw_override is not None:
        raw = raw_override.convert("RGB")
    else:
        raw = Image.open(input_path)
        raw = ImageOps.exif_transpose(raw).convert("RGB")
    board_arr, stroke_color, is_dark_board = build_surface_canvas(surface, width, height)

    if fit_mode == "cover":
        resized = ImageOps.fit(raw, (width, height), method=Image.Resampling.LANCZOS)
        x0, y0, target_w, target_h = 0, 0, width, height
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

    fg_keep_mask: Optional[np.ndarray] = None
    if is_dark_board:
        src_arr = np.asarray(resized, dtype=np.float32)
        src_luma = (0.299 * src_arr[:, :, 0] + 0.587 * src_arr[:, :, 1] + 0.114 * src_arr[:, :, 2]) / 255.0
        is_bright_bg = (src_luma > 0.85) & ((src_arr.max(axis=2) - src_arr.min(axis=2)) < 28.0)
        chalk_content = np.where(
            is_bright_bg[:, :, None],
            board_arr[y0 : y0 + target_h, x0 : x0 + target_w].astype(np.float32),
            np.clip(255.0 - (255.0 - src_arr) * 0.92, 32.0, 252.0) * 0.85 + src_arr * 0.25,
        )
        color_arr = board_arr.copy()
        color_arr[y0 : y0 + target_h, x0 : x0 + target_w] = np.clip(chalk_content, 16, 252).astype(np.uint8)
    else:
        board_patch = board_arr[y0 : y0 + target_h, x0 : x0 + target_w]
        resized, fg_keep_mask = _strip_solid_studio_backdrop(resized, board_patch)
        color_img = Image.fromarray(board_arr, mode="RGB")
        color_img.paste(resized, (x0, y0))
        color_arr = np.asarray(color_img, dtype=np.uint8)

    # Difference of Gaussians + Adaptive Dark Valley -> crisp ink line art (auto-cleans colored-pencil grain!)
    hp = PEN_HOLD_PARAMS.get(pen_hold, PEN_HOLD_PARAMS["medium"])
    gray_pil = ImageOps.grayscale(resized)
    g_fine = np.asarray(gray_pil.filter(ImageFilter.GaussianBlur(radius=0.7)), dtype=np.float32)
    g_broad = np.asarray(gray_pil.filter(ImageFilter.GaussianBlur(radius=hp["dog_r"])), dtype=np.float32)
    local_mean = np.asarray(gray_pil.filter(ImageFilter.BoxBlur(radius=7)), dtype=np.float32)
    gray = np.asarray(gray_pil, dtype=np.float32)

    dog = g_broad - g_fine
    dark_valley = local_mean - gray
    ink_small = (dog > hp["dog_thresh"]) | (dark_valley > hp["local_diff"]) | (gray < hp["dark_cut"])
    if fg_keep_mask is not None:
        ink_small = ink_small & fg_keep_mask

    # If raw density > 8.5%, the input is a pre-textured colored-pencil/hatching illustration rather than a smooth photo:
    # apply edge-preserving Median + soft blur BEFORE line extraction so paper tooth on skin vanishes while keeping true outlines crisp!
    if float(ink_small.mean()) > 0.085:
        clean_gray_pil = gray_pil.filter(ImageFilter.MedianFilter(size=5)).filter(ImageFilter.GaussianBlur(radius=1.1))
        g_fine = np.asarray(clean_gray_pil.filter(ImageFilter.GaussianBlur(radius=0.85)), dtype=np.float32)
        g_broad = np.asarray(clean_gray_pil.filter(ImageFilter.GaussianBlur(radius=max(2.7, hp["dog_r"] + 0.7))), dtype=np.float32)
        local_mean = np.asarray(clean_gray_pil.filter(ImageFilter.BoxBlur(radius=8)), dtype=np.float32)
        gray = np.asarray(clean_gray_pil, dtype=np.float32)
        dog = g_broad - g_fine
        dark_valley = local_mean - gray
        ink_small = (
            (dog > hp["dog_thresh"] * 1.12)
            | (dark_valley > hp["local_diff"] * 1.45)
            | (gray < hp["dark_cut"] * 0.85)
        )
        if fg_keep_mask is not None:
            ink_small = ink_small & fg_keep_mask

    # Drop isolated 1-pixel film speckles so traced curves stay clean and continuous
    nbr_count = np.zeros_like(ink_small, dtype=np.uint8)
    u8 = ink_small.astype(np.uint8)
    nbr_count[1:-1, 1:-1] = (
        u8[:-2, :-2] + u8[:-2, 1:-1] + u8[:-2, 2:]
        + u8[1:-1, :-2] + u8[1:-1, 2:]
        + u8[2:, :-2] + u8[2:, 1:-1] + u8[2:, 2:]
    )
    ink_small = ink_small & (nbr_count >= 2)

    full_ink_mask = np.zeros((height, width), dtype=bool)
    full_ink_mask[y0 : y0 + target_h, x0 : x0 + target_w] = ink_small

    # Soft feathered graphite contour alpha (smooth pencil feel instead of harsh binary black blotches!)
    ink_strength = np.zeros((height, width), dtype=np.float32)
    wt_floor = 0.50 if is_dark_board else 0.24
    wt_ceil = 1.0 if is_dark_board else 0.90
    stroke_wt = np.clip(np.maximum(dog / max(1.0, hp["dog_thresh"] * 1.45), (215.0 - gray) / 185.0), wt_floor, wt_ceil)
    ink_strength[y0 : y0 + target_h, x0 : x0 + target_w] = np.where(ink_small, stroke_wt, 0.0)
    if not is_dark_board:
        ink_pil = Image.fromarray(np.clip(ink_strength * 255.0, 0, 255).astype(np.uint8), mode="L")
        ink_strength = np.asarray(ink_pil.filter(ImageFilter.GaussianBlur(radius=0.55)), dtype=np.float32) / 255.0

    alpha = ink_strength[:, :, None] * hp["ink_boost"]
    ink_arr = np.clip(
        board_arr.astype(np.float32) * (1.0 - alpha) + stroke_color[None, None, :] * alpha,
        0,
        255,
    ).astype(np.uint8)

    sal_small = compute_subject_map(resized)
    subject_map = np.zeros((height, width), dtype=np.float32)
    subject_map[y0 : y0 + target_h, x0 : x0 + target_w] = sal_small

    return board_arr, full_ink_mask, ink_arr, color_arr, subject_map, (x0, y0, target_w, target_h), is_dark_board


def _draw_chrome_rod(draw: ImageDraw.ImageDraw, x_start: int, x_end: int, cy: int, half_h: int = 7) -> None:
    """Draws a brushed steel linear guide rod extending cleanly from the carriage socket to the right frame edge."""
    if x_end <= x_start:
        return
    draw.rectangle([x_start, cy - half_h + 2, x_end, cy + half_h + 4], fill=(0, 0, 0, 28))
    draw.rectangle([x_start, cy - half_h, x_end, cy + half_h], fill=(132, 138, 148, 245), outline=(72, 78, 86, 255), width=1)
    draw.line([(x_start, cy - half_h + 2), (x_end, cy - half_h + 2)], fill=(238, 242, 248, 235), width=3)
    draw.line([(x_start, cy + half_h - 2), (x_end, cy + half_h - 2)], fill=(90, 96, 106, 210), width=2)


def draw_plotter_overlay(frame_img: Image.Image, nib_x: float, nib_y: float, width: int, height: int) -> Image.Image:
    """Composites photorealistic 3D-printed orange AxiDraw plotter head (with tall visible pen & nib) over right-side chrome steel guide rods."""
    overlay = frame_img.copy()
    draw = ImageDraw.Draw(overlay, "RGBA")
    nx, ny = float(nib_x), float(nib_y)

    loaded = load_hand_sprite("plotter_head", frame_img.width, width_fraction=0.25)
    if loaded is not None:
        sprite, ax, ay = loaded
        sw, sh = sprite.size
        px = int(round(nx - ax))
        py = int(round(ny - ay))

        # Twin brushed-steel guide rods + toothed timing belt + servo cable extending ONLY RIGHTWARD from rear carriage
        rx0 = max(0, int(px + sw * 0.56))
        ry1 = int(py + sh * 0.44)
        ry2 = int(py + sh * 0.72)
        if rx0 < width:
            _draw_chrome_rod(draw, rx0, width + 4, ry1, half_h=7)
            _draw_chrome_rod(draw, rx0, width + 4, ry2, half_h=7)
            # Dark toothed GT2 timing belt running between the twin steel rods
            by = (ry1 + ry2) // 2
            draw.rectangle([rx0, by - 5, width + 4, by + 5], fill=(34, 36, 42, 242), outline=(16, 18, 22, 255), width=1)
            for tx in range(rx0 + 4, width, 12):
                draw.line([(tx, by - 4), (tx, by + 4)], fill=(58, 62, 70, 210), width=3)

            # Curved 3-wire servo ribbon lead from MG90S motor plug to right edge
            sx0, sy0 = px + int(sw * 0.90), py + int(sh * 0.56)
            p0 = (sx0, sy0)
            p1 = (sx0 + 75, sy0 - 95)
            p2 = (sx0 + 185, sy0 - 20)
            p3 = (width + 24, sy0 + 45)
            cable_pts = []
            for k in range(19):
                u = k / 18.0
                v = 1.0 - u
                cable_pts.append((
                    (v**3) * p0[0] + 3 * (v**2) * u * p1[0] + 3 * v * (u**2) * p2[0] + (u**3) * p3[0],
                    (v**3) * p0[1] + 3 * (v**2) * u * p1[1] + 3 * v * (u**2) * p2[1] + (u**3) * p3[1],
                ))
            draw.line(cable_pts, fill=(140, 58, 24, 230), width=6)
            draw.line([(cx, cy - 2) for cx, cy in cable_pts], fill=(224, 118, 42, 220), width=2)

        overlay.paste(sprite, (px, py), sprite)
        return overlay

    # High-detail vector fallback if plotter_head sprite is missing
    rx0 = int(nx + 42)
    ry1, ry2 = int(ny - 150), int(ny - 75)
    _draw_chrome_rod(draw, rx0, width + 4, ry1, half_h=7)
    _draw_chrome_rod(draw, rx0, width + 4, ry2, half_h=7)
    draw.rectangle([rx0, (ry1 + ry2) // 2 - 4, width + 4, (ry1 + ry2) // 2 + 4], fill=(32, 34, 40, 240))
    # Orange carriage + clearly visible tilted clear/blue pen touching (nx, ny)
    draw.rounded_rectangle([int(nx + 10), int(ny - 185), int(nx + 115), int(ny - 38)], radius=12, fill=(244, 116, 26, 250), outline=(156, 62, 12, 255), width=3)
    draw.polygon([(nx, ny), (nx + 18, ny - 45), (nx + 32, ny - 40)], fill=(195, 202, 212, 255), outline=(60, 65, 72, 255))
    draw.line([(nx + 24, ny - 42), (nx + 82, ny - 310)], fill=(225, 232, 242, 210), width=20)
    draw.line([(nx + 24, ny - 42), (nx + 78, ny - 290)], fill=(32, 62, 145, 235), width=7)
    draw.line([(nx + 75, ny - 285), (nx + 85, ny - 325)], fill=(22, 68, 178, 255), width=22)
    draw.ellipse([int(nx - 3), int(ny - 3), int(nx + 3), int(ny + 3)], fill=(18, 18, 20, 255))
    return overlay


_HAND_SPRITE_CACHE: Dict[str, Tuple[Image.Image, int, int]] = {}


def load_hand_sprite(pointer_variant: str, target_width: int, width_fraction: float = 0.70) -> Optional[Tuple[Image.Image, int, int]]:
    """Loads calibrated transparent photorealistic RGBA tool/hand sprite from scripts/assets/hands/."""
    key = f"{pointer_variant}:{target_width}:{width_fraction:.2f}"
    if key in _HAND_SPRITE_CACHE:
        return _HAND_SPRITE_CACHE[key]

    assets_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets", "hands")
    candidate = os.path.join(assets_dir, f"{pointer_variant}.png")
    meta_file = os.path.join(assets_dir, f"{pointer_variant}.anchor")
    if not os.path.exists(candidate):
        return None

    sprite = Image.open(candidate).convert("RGBA")
    anchor_x_norm, anchor_y_norm = 0.04, 0.25
    if os.path.exists(meta_file):
        try:
            parts = open(meta_file, "r", encoding="utf-8").read().strip().split(",")
            anchor_x_norm, anchor_y_norm = float(parts[0]), float(parts[1])
        except Exception:
            pass

    scale = max(180, int(target_width * width_fraction)) / max(1, sprite.width)
    nw = max(64, int(round(sprite.width * scale)))
    nh = max(64, int(round(sprite.height * scale)))
    resized = sprite.resize((nw, nh), Image.Resampling.LANCZOS)
    ax = int(round(nw * anchor_x_norm))
    ay = int(round(nh * anchor_y_norm))
    _HAND_SPRITE_CACHE[key] = (resized, ax, ay)
    return resized, ax, ay


HAND_SKINS = {
    "hand_light": {"skin": (244, 208, 184, 255), "skin_shadow": (214, 168, 140, 255), "sleeve": (244, 246, 250, 255), "sleeve_trim": (195, 202, 214, 255)},
    "hand_tan": {"skin": (198, 146, 108, 255), "skin_shadow": (162, 112, 78, 255), "sleeve": (58, 96, 148, 255), "sleeve_trim": (42, 72, 115, 255)},
    "hand_dark": {"skin": (128, 86, 62, 255), "skin_shadow": (94, 58, 40, 255), "sleeve": (38, 42, 50, 255), "sleeve_trim": (24, 26, 32, 255)},
}


def draw_artist_hand_overlay(
    frame_img: Image.Image,
    nib_x: float,
    nib_y: float,
    pointer_variant: str = "hand_light",
    surface: str = "paper",
) -> Image.Image:
    """Composites photorealistic hand/quill/peacock sprite (if available) or sculpted fallback arm cleanly at (nib_x, nib_y)."""
    is_quill = pointer_variant in ("feather_pen", "peacock_feather")
    wf = 0.38 if is_quill else 0.70
    loaded = load_hand_sprite(pointer_variant, frame_img.width, width_fraction=wf)
    if loaded is not None:
        sprite, ax, ay = loaded
        canvas = frame_img.copy()
        px = int(round(nib_x - ax))
        py = int(round(nib_y - ay))
        canvas.paste(sprite, (px, py), sprite)
        return canvas

    # Fallback stylized angled quill or hand if PNG sprite hasn't been added yet
    overlay = frame_img.copy()
    draw = ImageDraw.Draw(overlay, "RGBA")
    nx, ny = float(nib_x), float(nib_y)
    if pointer_variant == "peacock_feather":
        draw.line([(nx, ny), (nx + 280, ny - 280)], fill=(185, 165, 95, 255), width=6)
        draw.ellipse([int(nx + 170), int(ny - 340), int(nx + 330), int(ny - 180)], fill=(24, 115, 98, 235), outline=(195, 155, 55, 255), width=6)
        draw.ellipse([int(nx + 215), int(ny - 295), int(nx + 285), int(ny - 225)], fill=(18, 48, 145, 255))
        draw.polygon([(nx, ny), (nx + 28, ny - 12), (nx + 12, ny - 28)], fill=(45, 48, 55, 255))
        return overlay
    if pointer_variant == "feather_pen":
        draw.line([(nx, ny), (nx + 280, ny - 280)], fill=(228, 224, 215, 255), width=7)
        draw.polygon([(nx + 75, ny - 95), (nx + 310, ny - 320), (nx + 265, ny - 210), (nx + 110, ny - 70)], fill=(248, 248, 245, 245), outline=(205, 200, 190, 255))
        draw.polygon([(nx, ny), (nx + 28, ny - 12), (nx + 12, ny - 28)], fill=(182, 144, 62, 255))
        return overlay
    pal = HAND_SKINS.get(pointer_variant, HAND_SKINS["hand_light"])
    draw.line([(nx + 4, ny + 4), (nx + 185, ny + 265)], fill=(0, 0, 0, 38), width=32)
    if surface == "chalkboard":
        draw.polygon([(nx, ny), (nx + 18, ny + 6), (nx + 132, ny + 156), (nx + 110, ny + 168)], fill=(242, 244, 236, 255), outline=(180, 184, 176, 255))
    else:
        draw.polygon([(nx, ny), (nx + 24, ny + 46), (nx + 46, ny + 26)], fill=(38, 40, 46, 255), outline=(14, 14, 18, 255))
        draw.polygon([(nx + 24, ny + 46), (nx + 46, ny + 26), (nx + 215, ny + 245), (nx + 190, ny + 268)], fill=(228, 174, 48, 255), outline=(18, 20, 24, 255))
    draw.polygon([(nx + 44, ny + 58), (nx + 108, ny + 42), (nx + 178, ny + 118), (nx + 235, ny + 230), (nx + 125, ny + 280), (nx + 58, ny + 158)], fill=pal["skin"], outline=pal["skin_shadow"])
    draw.polygon([(nx + 125, ny + 275), (nx + 235, ny + 225), (nx + 335, ny + 385), (nx + 205, ny + 435)], fill=pal["skin"], outline=pal["skin_shadow"])
    draw.polygon([(nx + 195, ny + 395), (nx + 335, ny + 345), (nx + 560, ny + 760), (nx + 360, ny + 820)], fill=pal["sleeve"], outline=pal["sleeve_trim"])
    return overlay


def draw_pointer_tool(
    pil: Image.Image,
    nib_x: float,
    nib_y: float,
    pointer: str,
    width: int,
    height: int,
    surface: str,
) -> Image.Image:
    """Dispatches active drawing tool sprite/overlay (plotter, hand, feather quill, peacock feather, or clean)."""
    if pointer == "plotter":
        return draw_plotter_overlay(pil, nib_x, nib_y, width, height)
    if pointer in ("hand", "hand_light", "hand_tan", "hand_dark", "feather_pen", "peacock_feather"):
        variant = "hand_light" if pointer == "hand" else pointer
        return draw_artist_hand_overlay(pil, nib_x, nib_y, pointer_variant=variant, surface=surface)
    return pil


def _load_optional_audio_clip(
    audio_style: str,
    pointer: str,
    total_samples: int,
    sample_rate: int,
    ffmpeg_bin: str,
) -> Optional[np.ndarray]:
    """Loads optional user-supplied .wav/.mp3 foley clip from scripts/assets/audio/ seamlessly tiled to total_samples."""
    audio_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets", "audio")
    if not os.path.isdir(audio_dir):
        return None
    candidates = [pointer, audio_style]
    if pointer in ("feather_pen", "peacock_feather"):
        candidates.insert(1, "quill")
    if audio_style == "marker":
        candidates.append("pencil")

    chosen: Optional[str] = None
    for base in candidates:
        for ext in (".wav", ".mp3", ".ogg", ".m4a"):
            p = os.path.join(audio_dir, f"{base}{ext}")
            if os.path.isfile(p):
                chosen = p
                break
        if chosen:
            break
    if not chosen:
        return None

    dur_sec = total_samples / float(sample_rate)
    cmd = [
        ffmpeg_bin, "-y", "-stream_loop", "-1", "-i", chosen,
        "-t", f"{dur_sec + 0.1:.3f}", "-ar", str(sample_rate), "-ac", "1", "-f", "s16le", "pipe:1",
    ]
    res = subprocess.run(cmd, capture_output=True)
    if res.returncode != 0 or not res.stdout:
        return None
    raw = np.frombuffer(res.stdout, dtype=np.int16).astype(np.float32) / 32768.0
    if len(raw) < total_samples:
        reps = int(math.ceil(total_samples / max(1, len(raw))))
        raw = np.tile(raw, reps)
    return raw[:total_samples]


def _bandpass_noise(noise: np.ndarray, sample_rate: int, f_lo: float, f_hi: float) -> np.ndarray:
    """FFT zero-phase bandpass filter shaping raw noise cleanly into warm tactile paper-grain texture (zero low hum / harsh hiss)."""
    n = len(noise)
    freqs = np.fft.rfftfreq(n, d=1.0 / float(sample_rate))
    spec = np.fft.rfft(noise)
    lo_gain = np.clip((freqs - f_lo * 0.65) / max(1.0, f_lo * 0.55), 0.0, 1.0)
    hi_gain = np.clip((f_hi * 1.35 - freqs) / max(1.0, f_hi * 0.55), 0.0, 1.0)
    # Soft warm peak around mid paper fiber frequencies
    warm_tilt = 1.0 / np.sqrt(1.0 + (freqs / max(200.0, f_lo * 2.2)) ** 2)
    shaped = spec * (lo_gain * hi_gain * (0.45 + 0.55 * warm_tilt))
    out = np.fft.irfft(shaped, n=n).astype(np.float32)
    peak = float(np.max(np.abs(out))) if len(out) else 1.0
    return out / max(1e-5, peak)


def synth_pencil_audio_wav(
    wav_path: str,
    duration: float,
    speeds: List[float],
    audio_style: str,
    pen_downs: Optional[List[float]] = None,
    xs_norm: Optional[List[float]] = None,
    pointer: str = "plotter",
    ffmpeg_bin: str = "ffmpeg",
) -> None:
    """Generates clean, non-buzzing ASMR drawing audio (velocity-modulated paper/nib grain or stepper ticks, or optional foley clip)."""
    sample_rate = 44100
    total_samples = max(1, int(round(duration * sample_rate)))
    rng = np.random.default_rng(7)
    t = np.arange(total_samples, dtype=np.float32) / float(sample_rate)

    speeds_arr = np.array(speeds, dtype=np.float32) if speeds else np.zeros(1, dtype=np.float32)
    down_arr = np.array(pen_downs, dtype=np.float32) if pen_downs else np.ones_like(speeds_arr)
    x_arr = np.array(xs_norm, dtype=np.float32) if xs_norm else np.full_like(speeds_arr, 0.5)

    idx_grid = np.linspace(0.0, max(0, len(speeds_arr) - 1), total_samples, dtype=np.float32)
    f_idx = np.arange(len(speeds_arr), dtype=np.float32)
    env_speed = np.clip(np.interp(idx_grid, f_idx, speeds_arr), 0.0, 1.0)
    env_down = np.clip(np.interp(idx_grid, f_idx, down_arr), 0.0, 1.0)
    pan_pos = np.clip(np.interp(idx_grid, f_idx, x_arr), 0.08, 0.92)

    # Organic wrist-stroke amplitude cadence (~5.8 Hz subtle modulation so active strokes sound alive rather than continuous)
    stroke_gate = 0.62 + 0.38 * np.sin(2.0 * math.pi * 5.8 * t + np.sin(2.0 * math.pi * 1.3 * t) * 1.5)
    active_env = (env_speed ** 0.72) * env_down * stroke_gate

    if audio_style == "mute":
        mono = np.zeros(total_samples, dtype=np.float32)
        left, right = mono, mono
    else:
        custom_clip = _load_optional_audio_clip(audio_style, pointer, total_samples, sample_rate, ffmpeg_bin)
        if custom_clip is not None:
            mono = custom_clip * np.clip(0.18 + 0.82 * env_speed, 0.0, 1.0) * env_down * 0.78
        elif audio_style == "plotter":
            # Crisp paper-pen friction (900-3200 Hz, ZERO nonstop 195Hz/390Hz mosquito buzz!)
            paper_tex = _bandpass_noise(rng.standard_normal(total_samples).astype(np.float32), sample_rate, 900.0, 3200.0)
            pen_friction = paper_tex * 0.14 * active_env

            # Realistic sparse stepper micro-pulses only while gantry is actually moving
            move_active = (env_speed > 0.08).astype(np.float32)
            step_phase = np.cumsum(14.0 + 34.0 * env_speed) / float(sample_rate) * 2.0 * math.pi
            # Short 2.5ms pulse impulses at each stepper cycle boundary
            raw_ticks = np.clip((np.sin(step_phase) - 0.94) / 0.06, 0.0, 1.0) * move_active
            tick_body = _bandpass_noise(rng.standard_normal(total_samples).astype(np.float32), sample_rate, 1100.0, 2600.0)
            stepper_ticks = raw_ticks * tick_body * 0.095 * (0.35 + 0.65 * env_speed)

            # Subtle micro-servo "clk" ONLY on pen-up / pen-down transitions
            down_diff = np.abs(np.diff(down_arr, prepend=down_arr[0]))
            lift_pts = np.flatnonzero(down_diff > 0.45)
            lift_clicks = np.zeros(total_samples, dtype=np.float32)
            click_len = int(sample_rate * 0.014)
            click_t = np.arange(click_len, dtype=np.float32) / float(sample_rate)
            click_wave = np.sin(2.0 * math.pi * 1150.0 * click_t) * np.exp(-click_t * 260.0) * 0.09
            for fp in lift_pts:
                s0 = int((fp / max(1.0, float(len(down_arr)))) * total_samples)
                s1 = min(total_samples, s0 + click_len)
                if s1 > s0:
                    lift_clicks[s0:s1] += click_wave[: s1 - s0]

            mono = pen_friction + stepper_ticks + lift_clicks
        elif audio_style == "chalk":
            chalk_tex = _bandpass_noise(rng.standard_normal(total_samples).astype(np.float32), sample_rate, 750.0, 3400.0)
            mono = chalk_tex * 0.19 * active_env
        else:
            # Pencil / Marker / Feather Quill: warm tactile cellulose-paper ASMR scratch (650-3000 Hz, zero static buzz)
            warm_grain = _bandpass_noise(rng.standard_normal(total_samples).astype(np.float32), sample_rate, 680.0, 2900.0)
            fine_nib = _bandpass_noise(rng.standard_normal(total_samples).astype(np.float32), sample_rate, 1800.0, 4000.0)
            mono = (warm_grain * 0.14 + fine_nib * 0.05) * active_env

        # Subtle natural stereo width following pen X position across canvas (0.36..0.64)
        p_l = 0.65 + (1.0 - pan_pos) * 0.35
        p_r = 0.65 + pan_pos * 0.35
        # Soft limiter keeps audio warm & clean without clipping
        left = np.tanh(mono * p_l * 1.25) * 0.72
        right = np.tanh(mono * p_r * 1.25) * 0.72

    pcm_l = np.clip(left * 32767.0, -32767, 32767).astype(np.int16)
    pcm_r = np.clip(right * 32767.0, -32767, 32767).astype(np.int16)
    with wave.open(wav_path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(np.stack([pcm_l, pcm_r], axis=-1).tobytes())


def _detect_dual_face_peaks(rgb_arr: np.ndarray) -> Optional[Tuple[float, float, float]]:
    """Detects whether an RGB hero region holds TWO side-by-side main faces (returns normalized lx, vx, rx in 0..1) vs 1 main subject."""
    h, w = rgb_arr.shape[:2]
    if h < 48 or w < 80:
        return None
    arr = rgb_arr.astype(np.float32) / 255.0
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    gray = 0.299 * r + 0.587 * g + 0.114 * b
    skin = np.clip((r - b) * 3.5, 0.0, 1.0) * ((gray > 0.22) & (gray < 0.88)).astype(np.float32)
    hair = np.clip((0.40 - gray) * 2.8, 0.0, 1.0)

    y_a, y_b = int(h * 0.08), max(int(h * 0.08) + 8, int(h * 0.65))
    face_map = (0.55 * skin + 0.45 * hair)[y_a:y_b, :]
    col = face_map.mean(axis=0)
    win = max(5, int(w * 0.05))
    sc = np.convolve(col, np.ones(win, dtype=np.float32) / float(win), mode="same")

    l0, l1 = int(w * 0.08), int(w * 0.44)
    r0, r1 = int(w * 0.56), int(w * 0.92)
    if l1 <= l0 or r1 <= r0:
        return None
    lx = int(np.argmax(sc[l0:l1])) + l0
    rx = int(np.argmax(sc[r0:r1])) + r0
    if rx <= lx + int(w * 0.26):
        return None
    vx = int(np.argmin(sc[lx : rx + 1])) + lx
    p_min = float(min(sc[lx], sc[rx]))
    p_max = float(max(sc[lx], sc[rx]))
    valley = float(sc[vx])
    if p_min >= 0.14 and p_min >= 0.38 * p_max and valley <= 0.80 * p_min:
        return (lx / float(w), vx / float(w), rx / float(w))
    return None


def render_viral_thumbnail(
    output_path: str,
    board_arr: np.ndarray,
    ink_arr: np.ndarray,
    color_arr: np.ndarray,
    subject_map: np.ndarray,
    bbox: Tuple[int, int, int, int],
    width: int,
    height: int,
    pointer: str,
    surface: str,
    thumb_style: str,
) -> None:
    """Renders 3-part artist WIP thumbnail: Part 1 Color Painting, Part 2 Solid Pencil Sketch, Part 3 Mild Pencil Sketch (single or 2-person)."""
    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    x0, y0, tw, th = bbox
    yy, xx = np.mgrid[0:height, 0:width]

    board_f = board_arr.astype(np.float32)
    ink_f = ink_arr.astype(np.float32)
    is_dark = surface == "chalkboard"
    is_three_panel = detect_num_bands(np.abs(ink_f - board_f).max(axis=2) > 40, bbox, "9:16" if height > width else "1:1") == 3
    dual_peaks = None if is_three_panel else _detect_dual_face_peaks(color_arr[y0 : y0 + th, x0 : x0 + tw])

    # 1. Foreground Hero Isolation Mask (strips camera pillars, outer train windows & walls cleanly onto blank paper)
    c_pil_rgb = Image.fromarray(color_arr, mode="RGB")
    gray_pil = c_pil_rgb.convert("L")
    gray_arr = np.asarray(gray_pil, dtype=np.float32)
    c_arr_f = color_arr.astype(np.float32)

    # Locate human face / hero focus anchor in upper half of canvas
    r_c, g_c, b_c = c_arr_f[:, :, 0], c_arr_f[:, :, 1], c_arr_f[:, :, 2]
    skin_score = np.clip((r_c - b_c) / 45.0, 0.0, 1.0) * ((gray_arr > 60) & (gray_arr < 228)).astype(np.float32)
    head_y0 = y0 + int(th * 0.08)
    head_y1 = y0 + int(th * 0.52)
    head_sal = (subject_map[head_y0:head_y1, x0 : x0 + tw] * 0.6 + skin_score[head_y0:head_y1, x0 : x0 + tw] * 0.4)
    if head_sal.size > 0 and not is_three_panel and dual_peaks is None:
        # Smooth slightly to lock onto center of head/face rather than a tiny bright pixel
        hs_pil = Image.fromarray(np.clip(head_sal * 255.0, 0, 255).astype(np.uint8), mode="L").filter(ImageFilter.GaussianBlur(radius=18))
        py_r, px_r = np.unravel_index(int(np.argmax(np.asarray(hs_pil))), head_sal.shape)
        fcx, fcy = float(x0 + px_r), float(head_y0 + py_r)
    else:
        fcx, fcy = float(x0 + tw * 0.5), float(y0 + th * 0.30)

    if is_three_panel:
        roi_sal = subject_map[y0 : y0 + th, x0 : x0 + tw]
        sal_cut = float(np.percentile(roi_sal, 46)) if roi_sal.size > 0 else 0.42
        inner_b = ((xx >= x0 + tw * 0.13) & (xx <= x0 + tw * 0.87) & (yy >= y0 + th * 0.03) & (yy <= y0 + th * 0.96)).astype(np.float32)
        hero_fg = np.clip((subject_map - sal_cut) / 0.16, 0.0, 1.0) * inner_b
        anat_env = hero_fg
        frame_trim = inner_b
    elif dual_peaks is not None:
        lx_n, vx_n, rx_n = dual_peaks
        lx_a, vx_a, rx_a = x0 + tw * lx_n, x0 + tw * vx_n, x0 + tw * rx_n
        l_env = np.clip(1.0 - np.abs(xx - lx_a) / max(80.0, (vx_a - x0) * 0.95), 0.0, 1.0)
        r_env = np.clip(1.0 - np.abs(xx - rx_a) / max(80.0, (x0 + tw - vx_a) * 0.95), 0.0, 1.0)
        l_box = np.clip((1.05 - np.abs(xx - lx_a) / max(75.0, (vx_a - lx_a) * 1.15)) / 0.18, 0.0, 1.0)
        r_box = np.clip((1.05 - np.abs(xx - rx_a) / max(75.0, (rx_a - vx_a) * 1.15)) / 0.18, 0.0, 1.0)
        bridge_box = (np.clip((xx - lx_a + 20.0) / 30.0, 0.0, 1.0) * np.clip((rx_a + 20.0 - xx) / 30.0, 0.0, 1.0)) * 0.92
        anat_env = np.maximum.reduce([l_box, r_box, bridge_box, l_env * 0.5, r_env * 0.5])
        frame_trim = (
            np.clip((yy - (y0 + 18.0)) / 28.0, 0.0, 1.0)
            * np.clip((y0 + th - 18.0 - yy) / 28.0, 0.0, 1.0)
            * np.clip((xx - (x0 + 14.0)) / 20.0, 0.0, 1.0)
            * np.clip((x0 + tw - 14.0 - xx) / 20.0, 0.0, 1.0)
        )
        # Keep faces & outfits crisp while attenuating flat outer train-window boxes
        hero_fg = anat_env * frame_trim * np.clip(0.42 + 0.58 * subject_map, 0.0, 1.0)
    elif thumb_style == "hero_color_bloom":
        # Option 4 maximizes canvas coverage cleanly — keep full hair, ears, flowers, collar & shoulders cleanly framed without edge border bars!
        anat_env = np.ones((height, width), dtype=np.float32)
        bottom_fade = np.clip((y0 + th * 0.96 - yy) / max(44.0, th * 0.11), 0.0, 1.0)
        frame_trim = (
            np.clip((yy - (y0 + 12.0)) / 18.0, 0.0, 1.0)
            * np.clip((xx - (x0 + 14.0)) / 22.0, 0.0, 1.0)
            * np.clip((x0 + tw - 14.0 - xx) / 22.0, 0.0, 1.0)
        )
        hero_fg = anat_env * bottom_fade * frame_trim * np.clip(0.76 + 0.24 * subject_map, 0.0, 1.0)
    else:
        # Tighter Head Crown + Neck + Shoulders foreground envelope (rejects camera pillars & arches cleanly; widens for full-subject Hero Bloom!)
        head_rx = max(64.0, tw * (0.31 if thumb_style == "hero_color_bloom" else 0.205))
        head_d = np.hypot((xx - fcx) / head_rx, (yy - (fcy - th * 0.02)) / max(86.0, th * 0.285))
        head_env = np.clip((1.08 - head_d) / 0.20, 0.0, 1.0)
        # Torso / folded-arms silhouette below face (broad enough for lower pose B&W outlines, excludes side pillars)
        sw_base = 0.31 if thumb_style == "hero_color_bloom" else 0.25
        shoulder_w = np.where(yy > fcy + th * 0.12, tw * (sw_base + 0.17 * np.clip((yy - (fcy + th * 0.12)) / max(1.0, th * 0.24), 0.0, 1.0)), tw * (sw_base - 0.02))
        torso_d = np.abs(xx - fcx) / np.maximum(56.0, shoulder_w)
        torso_env = np.clip((1.02 - torso_d) / 0.22, 0.0, 1.0) * np.clip((yy - (fcy + th * 0.06)) / 36.0, 0.0, 1.0)
        anat_env = np.maximum(head_env, torso_env)

        # Bottom gentle fade removes watermarks/edges cleanly at ~78-88% while allowing ~22% lower pose outlines above it
        bottom_fade = np.clip((y0 + th * 0.86 - yy) / max(45.0, th * 0.11), 0.0, 1.0)
        # Trim outermost source-frame edges so JPEG letterbox bars never draw horizontal/vertical lines
        frame_trim = (
            np.clip((yy - (y0 + 16.0)) / 18.0, 0.0, 1.0)
            * np.clip((xx - (x0 + 14.0)) / 14.0, 0.0, 1.0)
            * np.clip((x0 + tw - 14.0 - xx) / 14.0, 0.0, 1.0)
        )
        # Reject blurred corner bokeh even if touching envelope
        sharp_lo = np.asarray(gray_pil.filter(ImageFilter.GaussianBlur(radius=0.8)), dtype=np.float32)
        sharp_hi = np.asarray(gray_pil.filter(ImageFilter.GaussianBlur(radius=3.8)), dtype=np.float32)
        crisp = np.clip(np.abs(sharp_lo - sharp_hi) / 14.0, 0.0, 1.0)
        hero_fg = anat_env * bottom_fade * frame_trim * np.clip(0.50 + 0.50 * np.maximum(crisp, subject_map), 0.0, 1.0)

    # 2. Stylize Monochrome Layer -> Authentic Color-Dodge Graphite Pencil Sketch (ZERO raw photo pixels!)
    inv_gray = (255.0 - gray_arr).astype(np.uint8)
    blur_inv = np.asarray(Image.fromarray(inv_gray, mode="L").filter(ImageFilter.GaussianBlur(radius=14)), dtype=np.float32)
    dodge = np.clip(gray_arr * 255.0 / np.maximum(2.0, 255.0 - blur_inv), 0.0, 255.0)
    # Crisp pencil darkness curve + crisp fine DoG contours
    c_fine = np.asarray(gray_pil.filter(ImageFilter.GaussianBlur(radius=0.7)), dtype=np.float32)
    c_broad = np.asarray(gray_pil.filter(ImageFilter.GaussianBlur(radius=2.6)), dtype=np.float32)
    fine_lines = np.clip((c_broad - c_fine - 2.2) / 5.5, 0.0, 1.0)
    if thumb_style == "hero_color_bloom":
        # Pre-clean paper-tooth micro-speckles cleanly so lines extract only REAL anatomy contours (hair, eyes, mustache, folds), never pixel dots!
        clean_gray_pil = gray_pil.filter(ImageFilter.MedianFilter(size=5))
        clean_gray_arr = np.asarray(clean_gray_pil, dtype=np.float32)
        cf_lo = np.asarray(clean_gray_pil.filter(ImageFilter.GaussianBlur(radius=0.8)), dtype=np.float32)
        cf_hi = np.asarray(clean_gray_pil.filter(ImageFilter.GaussianBlur(radius=3.0)), dtype=np.float32)
        clean_lines = np.clip((cf_hi - cf_lo - 3.8) / 7.5, 0.0, 1.0)

        # Clean artistic S-curve: deep crisp darks (hair/mustache/lashes <95), bright ivory-paper midtones/highlights (>155 -> near-paper)
        g_norm = np.clip((clean_gray_arr - 14.0) / 224.0, 0.0, 1.0)
        # Push skin/shirt lights cleanly upward while keeping shadows deep charcoal!
        tonal_curve = np.where(
            g_norm < 0.42,
            np.power(np.maximum(0.0, g_norm / 0.42), 1.15) * 0.36,
            0.36 + np.power(np.maximum(0.0, (g_norm - 0.42) / 0.58), 0.58) * 0.64,
        )
        pencil_body = np.clip(tonal_curve, 0.06, 1.0)
        # Crisp ~42-deg diagonal graphite pencil strokes strictly in medium shadow regions (clean light cheeks & shoulder!)
        hatch_stroke = np.sin((xx * 0.74 + yy * 0.67) * 1.12) * 0.026
        mid_weight = np.clip(1.0 - np.abs(pencil_body - 0.56) * 2.2, 0.0, 1.0)
        pencil_tone = np.clip(pencil_body * (1.0 - clean_lines * 0.52) + hatch_stroke * mid_weight, 0.05, 1.0)
        # Preserve clean fine_lines for mild lower contour outlines too
        fine_lines = clean_lines
    else:
        pencil_tone = np.clip((dodge / 255.0) ** 1.55, 0.08, 1.0) * (1.0 - fine_lines * 0.42)

    # Diagonal paper-pencil hatching grain
    rng = np.random.default_rng(19)
    hatch_noise = rng.normal(0.0, 1.0, (height, width)).astype(np.float32)
    if thumb_style != "hero_color_bloom":
        hatch_diag = (np.sin((xx * 0.75 - yy * 0.66) * 0.95) * 0.025 + hatch_noise * 0.018)
        pencil_tone = np.clip(pencil_tone + hatch_diag * (1.0 - pencil_tone * 0.5), 0.06, 1.0)

    if is_dark:
        chalk_ink = np.clip((1.0 - pencil_tone) * 235.0, 0.0, 245.0)[:, :, None]
        graphite_sketch_f = np.clip(board_f * (1.0 - hero_fg[:, :, None]) + (board_f + chalk_ink) * hero_fg[:, :, None], 0, 255)
    else:
        graphite_rgb = board_f * pencil_tone[:, :, None]
        graphite_sketch_f = board_f * (1.0 - hero_fg[:, :, None]) + graphite_rgb * hero_fg[:, :, None]

    # 3. Stylize Color Patch -> Painterly Colored-Pencil / Brush Art (NEVER smooth camera skin!)
    if thumb_style == "hero_color_bloom":
        smooth_med = np.asarray(c_pil_rgb.filter(ImageFilter.MedianFilter(size=5)), dtype=np.float32)
        p_arr = smooth_med * 0.68 + c_arr_f * 0.32
        p_mean = p_arr.mean(axis=2, keepdims=True)
        p_vivid = np.clip(p_mean + (p_arr - p_mean) * 1.28, 0, 255)
        # Silky 42-deg colored-pencil strokes with ZERO pixel dot speckle
        cp_hatch = (np.sin((xx * 0.74 + yy * 0.67) * 1.18) * 5.2)[:, :, None]
        p_textured = np.clip(p_vivid + cp_hatch * mid_weight[:, :, None], 0, 255)
        contour_mul = np.clip((1.0 - fine_lines[:, :, None] * 0.35), 0.38, 1.0)
        painted_color_f = p_textured * contour_mul
    else:
        painterly_pil = c_pil_rgb.filter(ImageFilter.MedianFilter(size=5))
        p_arr = np.asarray(painterly_pil, dtype=np.float32)
        p_mean = p_arr.mean(axis=2, keepdims=True)
        p_vivid = np.clip(p_mean + (p_arr - p_mean) * 1.32, 0, 255)
        p_vivid = np.clip((p_vivid - 128.0) * 1.06 + 128.0, 0, 255)
        pencil_grain = (np.sin((xx * 0.72 - yy * 0.69) * 1.1) * 9.0 + hatch_noise * 8.0)[:, :, None]
        p_textured = np.clip(p_vivid + pencil_grain, 0, 255)
        contour_mul = np.clip((dodge / 255.0) ** 0.55, 0.25, 1.0)[:, :, None] * (1.0 - fine_lines[:, :, None] * 0.38)
        painted_color_f = p_textured * contour_mul
    # Mask colored artwork strictly to hero foreground (clean cream paper behind head!)
    painted_hero_f = board_f * (1.0 - hero_fg[:, :, None]) + painted_color_f * hero_fg[:, :, None]

    # 4. Build Diagonal Brush-Bristle Streak Texture (produces authentic ragged brush stroke edges!)
    fiber_base = rng.uniform(0.0, 1.0, (height // 3 + 4, width // 3 + 4)).astype(np.float32)
    fiber_sm = np.zeros_like(fiber_base)
    # Motion-blur noise along ~40 degree artist brush stroke vector
    for sh in range(-5, 6):
        fiber_sm += np.roll(np.roll(fiber_base, sh, axis=0), -sh, axis=1)
    fiber_sm /= 11.0
    bristle_pil = Image.fromarray(np.clip(fiber_sm * 255.0, 0, 255).astype(np.uint8), mode="L").resize((width, height), Image.Resampling.BILINEAR)
    bristle_field = (np.asarray(bristle_pil, dtype=np.float32) / 255.0 - 0.5) * 2.0  # -1..+1 streaks

    # 4b. 3-Part Sketch Zone Masks:
    #     - Dual-person: Left Subject = Part 1 (Color), Center Bridge/Lower = Part 3 (Mild Pencil ~25%), Right Subject = Part 2 (Solid Pencil)
    #     - Single-person: Top-right eye/cheek = Part 1 (Color), Top-left/face/collar = Part 2 (Solid Pencil), Below collar = Part 3 (Mild Pencil ~25%)
    bw_contour = np.clip((fine_lines - 0.16) / 0.44, 0.0, 1.0)
    if is_three_panel:
        y_cut = (y0 + th * 0.64) - (xx - fcx) * 0.14 + bristle_field * max(20.0, th * 0.022)
        fade_span = max(35.0, th * 0.045)
        shaded_mask = np.clip((y_cut + fade_span - yy) / (fade_span * 1.65), 0.0, 1.0)
        lower_reach = np.clip((y0 + th * 0.85 - yy) / max(45.0, th * 0.12), 0.0, 1.0)
        contour_only = bw_contour * hero_fg * lower_reach
    elif dual_peaks is not None:
        lx_n, vx_n, rx_n = dual_peaks
        lx_a, vx_a, rx_a = x0 + tw * lx_n, x0 + tw * vx_n, x0 + tw * rx_n
        # Diagonal border between Part 1 (Trisha Color) and Part 3 (Center Mild Pencil)
        x13_top = lx_a + (vx_a - lx_a) * 0.72
        x13_bot = lx_a + (vx_a - lx_a) * 0.22
        x_line_13 = x13_top + (x13_bot - x13_top) * ((yy - y0) / max(1.0, float(th))) + bristle_field * max(16.0, tw * 0.025)
        # Border between Part 3 (Center Mild Pencil) and Part 2 (Ajith Solid Pencil)
        x_line_32 = vx_a + (rx_a - vx_a) * 0.36 + bristle_field * max(14.0, tw * 0.02)
        two_edge_span = max(24.0, tw * 0.03)
        part1_left = np.clip((x_line_13 - xx) / two_edge_span, 0.0, 1.0)
        part2_right = np.clip((xx - x_line_32) / two_edge_span, 0.0, 1.0)
        bot_mild = np.clip((y0 + th * 0.90 - yy) / max(24.0, th * 0.10), 0.0, 1.0)
        shaded_mask = np.clip(np.maximum(part1_left, part2_right) * bot_mild, 0.0, 1.0)
        contour_only = bw_contour * np.clip(anat_env * frame_trim, 0.0, 1.0)
    elif thumb_style == "hero_color_bloom":
        # Keep rich tonal graphite shading across left hero hair/face/shirt & upper right torso, softly dissolving ONLY near bottom edge (~86%)
        y_cut = (y0 + th * 0.86) - (xx - fcx) * 0.08 + bristle_field * max(20.0, th * 0.025)
        fade_span = max(48.0, th * 0.075)
        shaded_mask = np.clip((y_cut + fade_span - yy) / (fade_span * 1.85), 0.0, 1.0)
        lower_reach = np.clip((y0 + th * 0.99 - yy) / max(32.0, th * 0.07), 0.0, 1.0)
        contour_only = bw_contour * np.clip(frame_trim * lower_reach, 0.0, 1.0)
    else:
        # Cut shading right across neck / upper collar so face & eyes stay rich (Part 2) while lower body reads as Mild Pencil (Part 3)
        y_cut_anchor = min(float(y0 + th * 0.54), float(fcy + th * 0.145))
        y_cut = y_cut_anchor - (xx - fcx) * 0.14 + bristle_field * max(18.0, th * 0.022)
        fade_span = max(28.0, th * 0.042)
        shaded_mask = np.clip((y_cut + fade_span - yy) / (fade_span * 1.65), 0.0, 1.0)
        lower_reach = np.clip((y0 + th * 0.85 - yy) / max(45.0, th * 0.12), 0.0, 1.0)
        contour_only = bw_contour * np.clip(anat_env * frame_trim * lower_reach, 0.0, 1.0)

    if is_dark:
        sparse_outline_f = np.clip(board_f + contour_only[:, :, None] * 68.0, 0, 255)
    else:
        # Crisp ~25% B&W graphite line art over blank cream paper (Part 3 Mild Pencil Sketch)
        sparse_outline_f = board_f * (1.0 - contour_only[:, :, None] * 0.26)

    wip_sketch_f = sparse_outline_f * (1.0 - shaded_mask[:, :, None]) + graphite_sketch_f * shaded_mask[:, :, None]

    def finalize_thumbnail(color_mask: np.ndarray, nib_x: float, nib_y: float, add_ear_flare: bool = False, clamp_to_shaded: bool = True) -> Image.Image:
        # Never allow background bokeh or lower undrawn region into color swatch — keep only drawn hero focal region!
        cm = np.clip(color_mask, 0.0, 1.0)
        if clamp_to_shaded:
            cm = cm * shaded_mask
        if not is_three_panel:
            cm = cm * np.clip(hero_fg * 1.15, 0.0, 1.0)
        cm3 = cm[:, :, None]
        composed = np.clip(wip_sketch_f * (1.0 - cm3) + painted_hero_f * cm3, 0, 255).astype(np.uint8)
        pil = Image.fromarray(composed, mode="RGB")

        # Optional subtle artist pencil color-swatch flicks on paper beside ear/temple (for portrait flair)
        if add_ear_flare and not is_three_panel and not is_dark:
            dr = ImageDraw.Draw(pil, "RGBA")
            fx0 = int(min(width - 40, fcx + tw * 0.25))
            fy0 = int(max(40, fcy - th * 0.06))
            for idx_s, col in enumerate(((120, 102, 168, 70), (218, 148, 68, 85), (232, 184, 88, 65))):
                ox = fx0 + idx_s * 14
                oy = fy0 + idx_s * 24
                dr.line([(ox, oy + 45), (ox + 55, oy - 35)], fill=col, width=10)

        return draw_pointer_tool(pil, nib_x, nib_y, pointer, width, height, surface)

    if thumb_style == "hero_color_bloom":
        # Option 4: Full right-side focal hero face + neck/collarbone colored-pencil hatch bloom while left side/partner stays 100% B&W graphite, nib poised on lower neck seam!
        if dual_peaks is not None:
            lx_n, vx_n, rx_n = dual_peaks
            cx_split = x0 + tw * ((lx_n + rx_n) * 0.50)
            y_neck = y0 + th * 0.63 - (xx - cx_split) * 0.25 + bristle_field * max(20.0, tw * 0.04)
            right_bloom = np.clip((xx - (cx_split - tw * 0.04) + bristle_field * max(18.0, tw * 0.03)) / max(22.0, tw * 0.04), 0.0, 1.0)
            neck_cut = np.clip((y_neck - yy) / max(24.0, th * 0.04), 0.0, 1.0)
            seam_diag = (yy - (y0 + th * 0.69)) - (xx - (x0 + tw * 0.58)) * 0.55
            sari_streak = np.clip(1.0 - np.abs(seam_diag) / max(22.0, th * 0.045), 0.0, 1.0) * np.clip((xx - (cx_split + tw * 0.04)) / 24.0, 0.0, 1.0)
            color_mask = np.clip(np.maximum(right_bloom * neck_cut, sari_streak), 0.0, 1.0)
            # Keep Left partner rich B&W graphite + lower shoulder Mild Pencil
            shaded_mask = np.clip((y0 + th * 0.72 - yy) / max(36.0, th * 0.08), 0.0, 1.0)
            wip_sketch_f = sparse_outline_f * (1.0 - shaded_mask[:, :, None]) + graphite_sketch_f * shaded_mask[:, :, None]
            nib_x = min(float(x0 + tw - 25), float(x0 + tw * 0.66))
            nib_y = min(float(y0 + th - 25), float(y0 + th * 0.62))
            finalize_thumbnail(color_mask, nib_x, nib_y, add_ear_flare=False, clamp_to_shaded=False).save(output_path, format="PNG")
            return
        if is_three_panel:
            mid_y0 = y0 + th * 0.28
            mid_y1 = y0 + th * 0.68
            in_mid = np.clip((yy - mid_y0) / 22.0, 0.0, 1.0) * np.clip((mid_y1 - yy) / 22.0, 0.0, 1.0)
            cx_split = x0 + tw * 0.48
            right_bloom = np.clip((xx - cx_split + bristle_field * max(20.0, tw * 0.045)) / max(24.0, tw * 0.045), 0.0, 1.0)
            color_mask = in_mid * right_bloom
            nib_x, nib_y = x0 + tw * 0.66, y0 + th * 0.60
            finalize_thumbnail(color_mask, nib_x, nib_y, clamp_to_shaded=False).save(output_path, format="PNG")
            return
        # Single/couple focal frame: keep left hero/side 100% rich tonal B&W graphite, bloom full right face/jewelry/neck cleanly down to throat diagonal seam + crimson garment hatch streak
        cx_split = max(float(x0 + tw * 0.525), float(fcx + tw * 0.075)) - (yy - fcy) * 0.025
        right_half = np.clip((xx - cx_split + bristle_field * max(12.0, tw * 0.022)) / max(16.0, tw * 0.026), 0.0, 1.0)
        # Keep neck hatch seam angled cleanly right across throat/clavicle without bleeding orange onto bare left shoulder
        y_neck = y0 + th * 0.59 + (xx - (x0 + tw * 0.65)) * 0.35 + bristle_field * max(18.0, tw * 0.032)
        neck_cut = np.clip((y_neck - yy) / max(18.0, th * 0.030), 0.0, 1.0)
        shoulder_guard = np.clip((xx - (x0 + tw * 0.58) - (yy - y0 - th * 0.54) * 0.45) / 22.0, 0.0, 1.0)
        head_area = np.clip((y0 + th * 0.52 - yy) / 24.0, 0.0, 1.0)
        upper_bloom = right_half * neck_cut * np.maximum(head_area, shoulder_guard)
        # Bold angled crimson/accent hatch streak strictly along lower-right sari fold below plotter carriage
        sari_diag = (yy - (y0 + th * 0.73)) + (xx - (x0 + tw * 0.78)) * 0.62
        sari_streak = (
            np.clip(1.0 - np.abs(sari_diag) / max(24.0, th * 0.045), 0.0, 1.0)
            * np.clip((xx - (x0 + tw * 0.56) + bristle_field * 26.0) / 24.0, 0.0, 1.0)
            * np.clip((yy - (y0 + th * 0.65)) / 18.0, 0.0, 1.0)
        )
        color_mask = np.clip(np.maximum(upper_bloom, sari_streak), 0.0, 1.0)
        nib_x = min(float(x0 + tw - 25), float(x0 + tw * 0.67))
        nib_y = min(float(y0 + th - 25), float(y0 + th * 0.58))
        finalize_thumbnail(color_mask, nib_x, nib_y, add_ear_flare=False, clamp_to_shaded=False).save(output_path, format="PNG")
        return

    if dual_peaks is not None:
        # Two-person 3-Part Layout: Part 1 Left Color Painting | Part 3 Center Mild Pencil | Part 2 Right Solid Pencil
        nib_x = min(float(x0 + tw - 25), float(x13_top * 0.65 + x13_bot * 0.35))
        nib_y = min(float(y0 + th - 25), float(y0 + th * 0.48))
        finalize_thumbnail(part1_left, nib_x, nib_y, add_ear_flare=False).save(output_path, format="PNG")
        return

    if thumb_style == "diagonal_split":
        if is_three_panel:
            # 3-panel: diagonal partial brush covering ~48% upper-left while bottom/right stays light sketch
            cx, cy = x0 + tw * 0.50, y0 + th * 0.48
            dist = (xx - cx) * 0.66 + (yy - cy) * 0.75 + bristle_field * max(22.0, tw * 0.06)
            color_mask = np.clip((18.0 - dist) / 28.0, 0.0, 1.0)
            nib_x, nib_y = cx + tw * 0.06, cy - th * 0.02
            finalize_thumbnail(color_mask, nib_x, nib_y).save(output_path, format="PNG")
            return

        # Single Portrait: ~38% upper-right partial diagonal bristle swath (never full face!)
        ax = fcx + tw * 0.06
        ay = fcy - th * 0.02
        dist = ((ax - xx) * 0.68 + (yy - ay) * 0.72) + bristle_field * max(26.0, tw * 0.07)
        color_mask = np.clip((20.0 - dist) / 30.0, 0.0, 1.0)
        nib_x = min(float(x0 + tw - 25), fcx + tw * 0.16)
        nib_y = min(float(y0 + th - 25), fcy + th * 0.05)
        finalize_thumbnail(color_mask, nib_x, nib_y, add_ear_flare=True).save(output_path, format="PNG")
        return

    if thumb_style == "color_spotlight":
        if is_three_panel:
            # 3-panel layout: ONLY partial painterly brush inside the CENTER panel hero focus (Top & Bottom stay monochrome sketch!)
            mid_y0 = y0 + th * 0.335
            mid_y1 = y0 + th * 0.665
            in_mid = np.clip((yy - mid_y0) / 16.0, 0.0, 1.0) * np.clip((mid_y1 - yy) / 16.0, 0.0, 1.0)
            # Inside middle panel, paint ~55% left/center hero swatch with bristle feather so right face remains sketch!
            cx_m = x0 + tw * 0.48
            br_dist = (xx - cx_m) + bristle_field * max(28.0, tw * 0.075)
            color_mask = in_mid * np.clip((24.0 - br_dist) / 30.0, 0.0, 1.0)
            nib_x, nib_y = cx_m + tw * 0.04, (mid_y0 + mid_y1) * 0.52
            finalize_thumbnail(color_mask, nib_x, nib_y).save(output_path, format="PNG")
            return

        # Single portrait/scene: focused ~30% bristle color splash around ONE eye & cheek
        eye_x = fcx + tw * 0.085
        eye_y = fcy - th * 0.025
        rad = max(95.0, min(tw, th) * 0.22)
        d = np.hypot((xx - eye_x) * 0.85, (yy - eye_y) * 1.15) + bristle_field * (rad * 0.24)
        color_mask = np.clip((rad - d) / (rad * 0.26), 0.0, 1.0)
        nib_x = min(float(x0 + tw - 25), eye_x + rad * 0.58)
        nib_y = min(float(y0 + th - 25), eye_y + rad * 0.42)
        finalize_thumbnail(color_mask, nib_x, nib_y, add_ear_flare=True).save(output_path, format="PNG")
        return

    # Default: eyes_wip ("Partial One-Eye & Cheek Brush Swath over Graphite Sketch", matching reference aesthetic!)
    if is_three_panel:
        # Paint ~42% across middle panel hero faces only while top & bottom panels stay crisp monochrome sketch
        mid_y0 = y0 + th * 0.30
        mid_y1 = y0 + th * 0.64
        in_mid = np.clip((yy - mid_y0) / 22.0, 0.0, 1.0) * np.clip((mid_y1 - yy) / 22.0, 0.0, 1.0)
        d_diag = ((x0 + tw * 0.54) - xx) * 0.45 + (yy - mid_y1) * 0.20 + bristle_field * max(24.0, tw * 0.07)
        color_mask = in_mid * np.clip((18.0 - d_diag) / 26.0, 0.0, 1.0)
        nib_x, nib_y = x0 + tw * 0.56, mid_y0 + th * 0.18
        finalize_thumbnail(color_mask, nib_x, nib_y).save(output_path, format="PNG")
        return

    # Single Portrait: Paint ONLY ONE eye + nose bridge + upper right cheek (~30-35% partial brush mask!), never full face or both eyes!
    patch_x = fcx + tw * 0.145
    patch_y = fcy - th * 0.015
    rx = max(90.0, tw * 0.18)
    ry = max(105.0, th * 0.13)
    # Elliptical rotated brush patch slanted -32 deg across right eye -> cheek
    dx_r = (xx - patch_x) * 0.85 - (yy - patch_y) * 0.52
    dy_r = (xx - patch_x) * 0.52 + (yy - patch_y) * 0.85
    ellip_d = np.hypot(dx_r / rx, dy_r / ry) + bristle_field * 0.22
    color_mask = np.clip((1.0 - ellip_d) / 0.24, 0.0, 1.0)
    nib_x = min(float(x0 + tw - 25), patch_x + rx * 0.48)
    nib_y = min(float(y0 + th - 25), patch_y + ry * 0.62)
    finalize_thumbnail(color_mask, nib_x, nib_y, add_ear_flare=True).save(output_path, format="PNG")


def _detect_panel_seams_raw(raw_gray: np.ndarray) -> Optional[Tuple[int, int]]:
    """Detects horizontal divider seams of a 3-panel collage directly on the raw full-res grayscale image."""
    rh, rw = raw_gray.shape
    if rh < 120 or rw < 80:
        return None
    roi = raw_gray[:, int(rw * 0.10) : int(rw * 0.90)]
    dy = np.abs(roi[2:, :] - roi[:-2, :])
    hline = (dy > 14.0).mean(axis=1)
    row_std = roi.std(axis=1)

    def find_seam(f_lo: float, f_hi: float) -> Optional[int]:
        i0, i1 = int(rh * f_lo), min(len(hline), int(rh * f_hi))
        if i1 <= i0 + 2:
            return None
        sub = hline[i0:i1]
        best = int(np.argmax(sub))
        if float(sub[best]) >= 0.60:
            return i0 + best + 1
        # Fallback: clean white horizontal gutter strip (low std across consecutive rows)
        s_std = row_std[i0:i1]
        min_s = int(np.argmin(s_std))
        if float(s_std[min_s]) < 4.5:
            return i0 + min_s
        return None

    s1 = find_seam(0.24, 0.42)
    s2 = find_seam(0.58, 0.76)
    if s1 is not None and s2 is not None and (s2 - s1) > int(rh * 0.18):
        return (s1, s2)
    return None


def _extract_single_hero_crop(input_path: str, num_bands: int, aspect: str) -> Optional[Image.Image]:
    """For 3-panel collages or wide horizontal frames, zooms cleanly onto 1 centered hero (or tight outer box for 2-person scenes)."""
    raw = ImageOps.exif_transpose(Image.open(input_path)).convert("RGB")
    rw, rh = raw.size
    if rw < 64 or rh < 64:
        return None

    raw_seams = _detect_panel_seams_raw(np.asarray(ImageOps.grayscale(raw), dtype=np.float32))
    if raw_seams is not None or num_bands == 3:
        # Extract Panel 2 (middle panel) strictly inside its horizontal seam borders
        x_in = max(8, int(rw * 0.04))
        pad_y = max(8, int(rh * 0.015))
        y_top = (raw_seams[0] + pad_y) if raw_seams is not None else int(rh * 0.355)
        y_bot = (raw_seams[1] - pad_y) if raw_seams is not None else int(rh * 0.642)
        if y_bot <= y_top + 40:
            return None
        band_img = raw.crop((x_in, y_top, max(x_in + 40, rw - x_in), y_bot))
    elif aspect == "9:16" and rw > rh * 1.15:
        band_img = raw
    else:
        return None

    bw, bh = band_img.size
    dual = _detect_dual_face_peaks(np.asarray(band_img))
    if dual is not None:
        # Preserve BOTH side-by-side heroes cleanly inside an outer crop box (strips extreme left/right background windows)
        lx_n, _, rx_n = dual
        x_left = max(0, int((lx_n - 0.19) * bw))
        x_right = min(bw, int((rx_n + 0.21) * bw))
        if x_right - x_left > max(64, int(bw * 0.50)):
            return band_img.crop((x_left, 0, x_right, bh))
        return band_img

    # Single-hero panel: zoom horizontally around the strongest single hero face/subject
    crop_w = int(min(bw, max(bh * 0.92, bw * 0.46)))
    if crop_w < bw - 16:
        sal = compute_subject_map(band_img)
        face_band = sal[: max(12, int(sal.shape[0] * 0.68)), :]
        col_score = face_band.mean(axis=0)
        win = max(12, int(crop_w * 0.55))
        kernel = np.ones(win, dtype=np.float32) / float(win)
        smooth_col = np.convolve(col_score, kernel, mode="same")
        cx_bias = 1.0 - 0.12 * np.abs(np.linspace(-1.0, 1.0, bw, dtype=np.float32))
        peak_x = int(np.argmax(smooth_col * cx_bias))
        x0 = max(0, min(bw - crop_w, peak_x - crop_w // 2))
        band_img = band_img.crop((x0, 0, x0 + crop_w, bh))

    return band_img


def _find_perspective_coeffs(src_pts: List[Tuple[float, float]], dst_pts: List[Tuple[float, float]]) -> Tuple[float, ...]:
    """Computes 8-coeff projective homography mapping dst_pts <- src_pts for PIL PERSPECTIVE."""
    matrix = []
    for (sx, sy), (dx, dy) in zip(src_pts, dst_pts):
        matrix.append([dx, dy, 1.0, 0.0, 0.0, 0.0, -sx * dx, -sx * dy])
        matrix.append([0.0, 0.0, 0.0, dx, dy, 1.0, -sy * dx, -sy * dy])
    res = np.linalg.solve(np.array(matrix, dtype=np.float64), np.array([v for pt in src_pts for v in pt], dtype=np.float64))
    return tuple(res.tolist())


def _apply_robotic_angle(
    pil_img: Image.Image,
    board_rgb: Tuple[int, int, int],
    width: int,
    height: int,
    cx: float,
    cy: float,
    zoom: float,
    rot_deg: float,
    tilt_x: float,
    tilt_y: float,
) -> Image.Image:
    """Applies smooth 3D camera zoom + tilt perspective centered around live nib/hero coordinates."""
    if zoom <= 1.004 and abs(rot_deg) < 0.1 and abs(tilt_x) < 0.005 and abs(tilt_y) < 0.005:
        return pil_img
    hw = (width / 2.0) / max(1.0, zoom)
    hh = (height / 2.0) / max(1.0, zoom)
    cx_c = max(hw * 0.72, min(width - hw * 0.72, cx))
    cy_c = max(hh * 0.72, min(height - hh * 0.72, cy))
    ang = math.radians(rot_deg)
    ca, sa = math.cos(ang), math.sin(ang)
    raw_corners = [
        (-hw * (1.0 + tilt_y), -hh * (1.0 + tilt_x)),
        ( hw * (1.0 + tilt_y), -hh * (1.0 - tilt_x)),
        ( hw * (1.0 - tilt_y),  hh * (1.0 - tilt_x)),
        (-hw * (1.0 - tilt_y),  hh * (1.0 + tilt_x)),
    ]
    src_quad = [(cx_c + rx * ca - ry * sa, cy_c + rx * sa + ry * ca) for (rx, ry) in raw_corners]
    dst_quad = [(0.0, 0.0), (float(width), 0.0), (float(width), float(height)), (0.0, float(height))]
    coeffs = _find_perspective_coeffs(src_quad, dst_quad)
    return pil_img.transform((width, height), Image.Transform.PERSPECTIVE, coeffs, resample=Image.Resampling.BICUBIC, fillcolor=board_rgb)


def _stream_opening_hook_frames(
    opening_hook: str,
    proc_stdin,
    board_arr: np.ndarray,
    ink_arr: np.ndarray,
    color_arr: np.ndarray,
    subject_map: np.ndarray,
    bbox: Tuple[int, int, int, int],
    width: int,
    height: int,
    pointer: str,
    surface: str,
    curve_ops: List[Tuple[Tuple[float, float], Tuple[float, float], bool]],
    fps: int,
    speeds: List[float],
    pen_downs: List[float],
    xs_norm: List[float],
) -> None:
    """Streams a crisp 3.0s (90-frame) attention hook ahead of forward drawing for reverse_erase, confetti_crunch, or compare_wipe."""
    hook_frames = int(round(3.0 * fps))
    board_f = board_arr.astype(np.float32)
    plain_pil = Image.fromarray(board_arr.copy(), mode="RGB")
    board_rgb = tuple(int(c) for c in board_arr[0, 0])
    final_pil = Image.fromarray(color_arr, mode="RGB")

    # Build clean tonal B&W graphite version of finished image
    g_f = np.asarray(final_pil.convert("L"), dtype=np.float32)
    g_norm = np.clip((g_f - 14.0) / 224.0, 0.0, 1.0)
    bw_tone = np.where(
        g_norm < 0.42,
        np.power(np.maximum(0.0, g_norm / 0.42), 1.15) * 0.36,
        0.36 + np.power(np.maximum(0.0, (g_norm - 0.42) / 0.58), 0.58) * 0.64,
    )
    is_dark = surface == "chalkboard"
    bw_f = np.clip(ink_arr.astype(np.float32), 0, 255) if is_dark else np.clip(board_f * np.clip(bw_tone, 0.05, 1.0)[:, :, None], 0, 255)

    if opening_hook == "reverse_erase":
        # Generate unobstructed Option-4 Hero Bloom artwork cleanly into a temporary memory-backed file
        tmp_opt4 = tempfile.NamedTemporaryFile(suffix=".png", delete=False).name
        try:
            render_viral_thumbnail(
                output_path=tmp_opt4,
                board_arr=board_arr,
                ink_arr=ink_arr,
                color_arr=color_arr,
                subject_map=subject_map,
                bbox=bbox,
                width=width,
                height=height,
                pointer="clean",
                surface=surface,
                thumb_style="hero_color_bloom",
            )
            opt4_pil = Image.open(tmp_opt4).convert("RGB")
        finally:
            if os.path.exists(tmp_opt4):
                os.unlink(tmp_opt4)

        opt4_f = np.asarray(opt4_pil, dtype=np.float32)
        yy, xx = np.mgrid[0:height, 0:width]
        rng = np.random.default_rng(7)
        nf = rng.uniform(0.0, 1.0, (max(4, height // 4), max(4, width // 4))).astype(np.float32)
        bsm = sum(np.roll(np.roll(nf, sh, axis=0), -sh, axis=1) for sh in range(-4, 5)) / 9.0
        bristle = np.asarray(Image.fromarray((bsm * 255).astype(np.uint8), mode="L").resize((width, height), Image.Resampling.BILINEAR), dtype=np.float32) / 255.0
        diag_norm = np.clip(((xx / width) * 0.45 + (yy / height) * 0.55) + (bristle - 0.5) * 0.16, 0.0, 1.0)
        down_segs = [(op[0], op[1]) for op in curve_ops if op[2]]
        total_segs = max(1, len(down_segs))
        stroke_col = (232, 236, 244) if is_dark else (34, 32, 30)

        for f in range(hook_frames):
            u = f / max(1.0, hook_frames - 1.0)
            if u < 0.15:
                t = u / 0.15
                z = 1.04 - 0.04 * (1.0 - (1.0 - t) ** 2)
                zw, zh = max(64, int(width / z)), max(64, int(height / z))
                im = opt4_pil.crop(((width - zw) // 2, (height - zh) // 2, (width + zw) // 2, (height + zh) // 2)).resize((width, height), Image.Resampling.LANCZOS)
                nx, ny = width * 0.65, height * 0.58
                out = draw_pointer_tool(im, nx, ny, pointer, width, height, surface) if pointer != "clean" else im
                spd, pdown = 0.0, 0.0
            elif u < 0.45:
                t = (u - 0.15) / 0.30
                cut = 1.05 - t * 1.15
                ca = np.clip((cut - diag_norm) / 0.12, 0.0, 1.0)[:, :, None]
                comp = bw_f * (1.0 - ca) + opt4_f * ca
                im = Image.fromarray(np.clip(comp, 0, 255).astype(np.uint8), mode="RGB")
                nx = width * (0.65 - t * 0.18 + 0.04 * math.sin(t * 14.0))
                ny = height * (0.58 - t * 0.24)
                out = draw_pointer_tool(im, nx, ny, pointer, width, height, surface) if pointer != "clean" else im
                spd, pdown = 0.65, 0.45
            elif u < 0.94:
                t = (u - 0.45) / 0.49
                shade_amt = np.clip(1.0 - t * 2.1, 0.0, 1.0)
                rem_frac = max(0.0, 1.0 - (t ** 1.15))
                keep_n = int(round(rem_frac * total_segs))
                im = plain_pil
                if shade_amt > 0.02:
                    im = Image.fromarray(np.clip(board_f * (1.0 - shade_amt) + bw_f * shade_amt, 0, 255).astype(np.uint8), mode="RGB")
                if shade_amt <= 0.35 and keep_n > 0:
                    sc = Image.new("RGB", (width, height), board_rgb)
                    dr = ImageDraw.Draw(sc)
                    for si in range(keep_n):
                        dr.line([down_segs[si][0], down_segs[si][1]], fill=stroke_col, width=max(2, int(width * 0.0028)))
                    mix = np.clip((0.35 - shade_amt) / 0.35, 0.0, 1.0)
                    im = Image.fromarray(np.clip(np.asarray(im, dtype=np.float32) * (1.0 - mix) + np.asarray(sc, dtype=np.float32) * mix, 0, 255).astype(np.uint8), mode="RGB")
                pt = down_segs[min(max(0, keep_n - 1), total_segs - 1)][0] if keep_n > 0 else curve_ops[0][0]
                nx, ny = float(pt[0]), float(pt[1])
                out = draw_pointer_tool(im, nx, ny, pointer, width, height, surface) if pointer != "clean" else im
                spd, pdown = 0.85, 0.55
            else:
                out = plain_pil
                nx, ny = curve_ops[0][0]
                spd, pdown = 0.0, 0.0

            speeds.append(spd)
            pen_downs.append(pdown)
            xs_norm.append(float(nx) / max(1.0, float(width)))
            proc_stdin.write(out.tobytes())
        return

    if opening_hook == "confetti_crunch":
        cols, rows = 14, 22
        tw, th = max(8, width // cols), max(8, height // rows)
        rng = np.random.default_rng(42)
        tiles = []
        for r in range(rows):
            for c in range(cols):
                x0, y0 = c * tw, r * th
                tile_im = final_pil.crop((x0, y0, min(width, x0 + tw), min(height, y0 + th))).convert("RGBA")
                dx_n = (c + 0.5) / cols - 0.5
                dy_n = (r + 0.5) / rows - 0.45
                delay = float(rng.uniform(0.0, 0.20) + (1.0 - r / rows) * 0.14)
                vx = float(dx_n * width * 1.05 + rng.uniform(-width * 0.22, width * 0.22))
                vy = float(dy_n * height * 0.40 - rng.uniform(height * 0.10, height * 0.32))
                spin = float(rng.uniform(-420.0, 420.0))
                tiles.append((x0 + tw * 0.5, y0 + th * 0.5, tile_im, delay, vx, vy, spin))

        grav = height * 1.40
        for f in range(hook_frames):
            u = f / max(1.0, hook_frames - 1.0)
            if u < 0.18:
                t = u / 0.18
                z = 1.04 - 0.04 * t
                zw, zh = max(64, int(width / z)), max(64, int(height / z))
                out = final_pil.crop(((width - zw) // 2, (height - zh) // 2, (width + zw) // 2, (height + zh) // 2)).resize((width, height), Image.Resampling.LANCZOS)
                spd = 0.0
            elif u < 0.28:
                t = (u - 0.18) / 0.10
                pinch = 1.0 - 0.08 * t
                pw, ph = max(64, int(width * pinch)), max(64, int(height * pinch))
                jx = int(math.sin(f * 3.7) * 8 * t)
                jy = int(math.cos(f * 4.3) * 8 * t)
                out = Image.new("RGB", (width, height), board_rgb)
                out.paste(final_pil.resize((pw, ph), Image.Resampling.BICUBIC), ((width - pw) // 2 + jx, (height - ph) // 2 + jy))
                dr = ImageDraw.Draw(out)
                for ci in range(1, cols):
                    xl = (width - pw) // 2 + jx + int(ci * pw / cols)
                    dr.line([(xl, (height - ph) // 2), (xl, (height + ph) // 2)], fill=board_rgb, width=max(1, int(3 * t)))
                for ri in range(1, rows):
                    yl = (height - ph) // 2 + jy + int(ri * ph / rows)
                    dr.line([((width - pw) // 2, yl), ((width + pw) // 2, yl)], fill=board_rgb, width=max(1, int(3 * t)))
                spd = 0.4
            elif u < 0.90:
                base = plain_pil.convert("RGBA")
                t_burst = ((u - 0.28) / 0.62) * 1.85
                for (cx0, cy0, tile_im, delay, vx, vy, spin) in tiles:
                    dt = t_burst - delay
                    if dt <= 0.0:
                        px_t, py_t, ang_t, sc_t = cx0, cy0, 0.0, 0.93
                    else:
                        px_t = cx0 + vx * dt
                        py_t = cy0 + vy * dt + 0.5 * grav * (dt * dt)
                        ang_t = spin * dt
                        sc_t = max(0.25, 0.93 - dt * 0.28)
                    if py_t > height + 100 or px_t < -140 or px_t > width + 140:
                        continue
                    if dt <= 0.0:
                        rot_im = tile_im
                    else:
                        sw, sh = max(6, int(tile_im.width * sc_t)), max(6, int(tile_im.height * sc_t))
                        rot_im = tile_im.resize((sw, sh), Image.Resampling.BILINEAR).rotate(ang_t, expand=True, resample=Image.Resampling.BILINEAR)
                    base.alpha_composite(rot_im, dest=(int(round(px_t - rot_im.width / 2.0)), int(round(py_t - rot_im.height / 2.0))))
                out = base.convert("RGB")
                spd = 0.35
            else:
                out = plain_pil
                spd = 0.0

            speeds.append(spd)
            pen_downs.append(0.0)
            xs_norm.append(0.5)
            proc_stdin.write(out.tobytes())
        return

    if opening_hook == "compare_wipe":
        yy, xx = np.mgrid[0:height, 0:width]
        col_f = color_arr.astype(np.float32)
        for f in range(hook_frames):
            u = f / max(1.0, hook_frames - 1.0)
            if u < 0.85:
                t = u / 0.85
                split_u = (0.14 + (t / 0.62) * 0.74) if t < 0.62 else (0.88 - ((t - 0.62) / 0.38) * 0.38)
                split_x = int(round(split_u * width))
                mask_c = (xx >= split_x).astype(np.float32)[:, :, None]
                comp = bw_f * (1.0 - mask_c) + col_f * mask_c
                out = Image.fromarray(np.clip(comp, 0, 255).astype(np.uint8), mode="RGB")
                dr = ImageDraw.Draw(out)
                dr.line([(split_x, 0), (split_x, height)], fill=(56, 189, 248), width=max(4, int(width * 0.006)))
                r_dot = max(14, int(width * 0.022))
                dr.ellipse([(split_x - r_dot, height // 2 - r_dot), (split_x + r_dot, height // 2 + r_dot)], fill=(15, 23, 42), outline=(56, 189, 248), width=4)
            else:
                alpha = max(0.0, 1.0 - (u - 0.85) / 0.15)
                split_x = width // 2
                mask_c = (xx >= split_x).astype(np.float32)[:, :, None]
                comp = bw_f * (1.0 - mask_c) + col_f * mask_c
                out = Image.fromarray(np.clip(board_f * (1.0 - alpha) + comp * alpha, 0, 255).astype(np.uint8), mode="RGB")
            speeds.append(0.25 if u < 0.85 else 0.0)
            pen_downs.append(0.0)
            xs_norm.append(0.5)
            proc_stdin.write(out.tobytes())
        return


def _polylines_to_curve_ops(
    polylines: List[List[Tuple[float, float]]],
) -> List[Tuple[Tuple[float, float], Tuple[float, float], bool]]:
    """Converts ordered polylines into drawing segments separated by smooth hover hops."""
    ops: List[Tuple[Tuple[float, float], Tuple[float, float], bool]] = []
    prev_tail: Optional[Tuple[float, float]] = None
    for poly in polylines:
        head = poly[0]
        if prev_tail is not None:
            gap = math.hypot(head[0] - prev_tail[0], head[1] - prev_tail[1])
            if gap > 36.0:
                hops = min(8, max(2, int(gap / 120.0)))
                for h in range(hops):
                    u0, u1 = h / hops, (h + 1) / hops
                    ops.append((
                        (prev_tail[0] + (head[0] - prev_tail[0]) * u0, prev_tail[1] + (head[1] - prev_tail[1]) * u0),
                        (prev_tail[0] + (head[0] - prev_tail[0]) * u1, prev_tail[1] + (head[1] - prev_tail[1]) * u1),
                        False,
                    ))
            else:
                ops.append((prev_tail, head, True))
        for k in range(len(poly) - 1):
            ops.append((poly[k], poly[k + 1], True))
        prev_tail = poly[-1]
    return ops


def _build_vignette_stages(
    polylines: List[List[Tuple[float, float]]],
    brush_ops: List[Tuple[Tuple[float, float], Tuple[float, float], bool, int, int]],
    region_crops: List[Optional[Tuple[int, int, np.ndarray]]],
    full_ink_mask: np.ndarray,
    color_arr: np.ndarray,
    board_arr: np.ndarray,
    width: int,
    height: int,
    aspect: str,
    num_bands: int,
) -> List[Tuple[List[Tuple[Tuple[float, float], Tuple[float, float], bool]], List[Tuple[Tuple[float, float], Tuple[float, float], bool, int, int]], np.ndarray]]:
    """Groups lines and color ops into distinct 2D story vignettes / sticker islands
    ordered Top->Bottom (diagonal Left->Right tiebreak) so overlapping portraits and
    sticker cutouts each sketch in B&W and immediately bloom with color cleanly one by one.
    """
    horizontal = aspect == "16:9"
    painted = (full_ink_mask > 0) | (np.abs(color_arr.astype(np.float32) - board_arr.astype(np.float32)).max(axis=2) > 14.0)

    # Work on crisp 0.25x spatial grid to discover disconnected sticker islands or cluster touching diagonal vignettes
    sw = max(48, int(round(width * 0.25)))
    sh = max(48, int(round(height * 0.25)))
    p_small_im = Image.fromarray((painted.astype(np.uint8) * 255), mode="L").resize((sw, sh), Image.Resampling.BILINEAR)
    # 1px close on quarter-scale binds detached hair/eyebrows to their own face without bridging separate stickers
    p_small = np.asarray(p_small_im.filter(ImageFilter.MaxFilter(size=3)), dtype=np.uint8) > 35

    comp_map = np.full((sh, sw), -1, dtype=np.int32)
    islands: List[Tuple[int, float, float, float]] = []  # (cid, area, cx, cy)
    cid = 0
    for sy in range(sh):
        for sx in range(sw):
            if p_small[sy, sx] and comp_map[sy, sx] == -1:
                q: deque[Tuple[int, int]] = deque([(sy, sx)])
                comp_map[sy, sx] = cid
                pts_x, pts_y, min_y = [], [], sy
                while q:
                    cy, cx = q.popleft()
                    pts_x.append(cx)
                    pts_y.append(cy)
                    if cy < min_y:
                        min_y = cy
                    for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                        if 0 <= ny < sh and 0 <= nx < sw and p_small[ny, nx] and comp_map[ny, nx] == -1:
                            comp_map[ny, nx] = cid
                            q.append((ny, nx))
                area = len(pts_x)
                if area >= max(24, int(sw * sh * 0.015)):
                    islands.append((cid, float(area), float(np.mean(pts_x)), float(np.mean(pts_y))))
                cid += 1

    # Filter significant islands (>= 4% of foreground area, max 5)
    total_fg_area = max(1.0, sum(isl[1] for isl in islands))
    major_islands = [isl for isl in islands if isl[1] >= total_fg_area * 0.05]

    stage_grid: Optional[np.ndarray] = None  # sh x sw integer stage label
    target_v = 4

    if 2 <= len(major_islands) <= 5 and num_bands != 3:
        # Sort islands cleanly Top -> Bottom (with gentle Left->Right ordering for same-row overlaps)
        major_islands.sort(key=lambda isl: (round(isl[3] / max(1.0, sh * 0.14)), isl[2]))
        old_to_new = {isl[0]: idx for idx, isl in enumerate(major_islands)}
        target_v = len(major_islands)
        stage_grid = np.full((sh, sw), -1, dtype=np.int32)
        for old_id, new_id in old_to_new.items():
            stage_grid[comp_map == old_id] = new_id
        centroids = [(isl[2] / sw * width, isl[3] / sh * height) for isl in major_islands]
    else:
        # Continuous or touching 3/4 vignettes: use seeded 2D weighted spatial clustering (diagonal-aware)
        ys_fg, xs_fg = np.where(p_small)
        axis_density = p_small.mean(axis=0 if horizontal else 1).astype(np.float32)
        active_span = float((axis_density > 0.02).mean())
        target_v = 3 if (num_bands == 3 or horizontal or active_span < 0.58) else 4

        if len(ys_fg) >= target_v * 4:
            pts_n = np.stack([xs_fg / float(sw), ys_fg / float(sh)], axis=1).astype(np.float32)
            if horizontal:
                c_init = np.array([[(k + 0.5) / target_v, 0.5] for k in range(target_v)], dtype=np.float32)
                weights_xy = np.array([1.25, 0.45], dtype=np.float32)
            elif num_bands == 3:
                c_init = np.array([[0.5, 0.18], [0.5, 0.50], [0.5, 0.82]], dtype=np.float32)
                weights_xy = np.array([0.15, 1.35], dtype=np.float32)
            elif target_v == 3:
                c_init = np.array([[0.38, 0.18], [0.64, 0.50], [0.42, 0.82]], dtype=np.float32)
                weights_xy = np.array([0.55, 1.25], dtype=np.float32)
            else:
                # 4 diagonal overlapping story vignettes (matches Top-Left -> Upper-Right -> Mid-Left -> Bottom)
                c_init = np.array([[0.30, 0.16], [0.72, 0.34], [0.30, 0.58], [0.66, 0.84]], dtype=np.float32)
                weights_xy = np.array([0.65, 1.20], dtype=np.float32)

            centers = c_init.copy()
            for _ in range(4):
                dists = ((pts_n[:, None, :] - centers[None, :, :]) ** 2 * weights_xy[None, None, :]).sum(axis=2)
                lbls = np.argmin(dists, axis=1)
                for k in range(target_v):
                    mk = lbls == k
                    if np.any(mk):
                        centers[k] = pts_n[mk].mean(axis=0)

            order = sorted(range(target_v), key=lambda k: (float(centers[k, 1]), float(centers[k, 0])))
            centers = centers[order]
            centroids = [(float(c[0]) * width, float(c[1]) * height) for c in centers]

            gy, gx = np.mgrid[0:sh, 0:sw]
            grid_pts = np.stack([gx / float(sw), gy / float(sh)], axis=2)
            grid_d = ((grid_pts[:, :, None, :] - centers[None, None, :, :]) ** 2 * weights_xy[None, None, None, :]).sum(axis=3)
            stage_grid = np.argmin(grid_d, axis=2).astype(np.int32)
        else:
            centroids = [(width * 0.5, height * (k + 0.5) / target_v) for k in range(target_v)]

    def point_to_stage(px: float, py: float) -> int:
        if stage_grid is not None:
            sx = max(0, min(sw - 1, int(px / max(1.0, width) * sw)))
            sy = max(0, min(sh - 1, int(py / max(1.0, height) * sh)))
            lbl = int(stage_grid[sy, sx])
            if 0 <= lbl < target_v:
                return lbl
        best_i = 0
        best_d = float("inf")
        for idx, (cx, cy) in enumerate(centroids):
            d = (px - cx) ** 2 + (py - cy) ** 2
            if d < best_d:
                best_d = d
                best_i = idx
        return best_i

    stage_polys: List[List[List[Tuple[float, float]]]] = [[] for _ in range(target_v)]
    for poly in polylines:
        if not poly:
            continue
        pts_arr = np.asarray(poly, dtype=np.float32)
        mx = float(np.median(pts_arr[:, 0]))
        my = float(np.median(pts_arr[:, 1]))
        stage_polys[point_to_stage(mx, my)].append(poly)

    stage_brushes: List[List[Tuple[Tuple[float, float], Tuple[float, float], bool, int, int]]] = [[] for _ in range(target_v)]
    region_stage: Dict[int, int] = {}
    for r_i, rc in enumerate(region_crops):
        if rc is None:
            continue
        ox, oy, r_mask = rc
        rh, rw = r_mask.shape[:2]
        if rw <= width * 0.72 and rh <= (height / max(2, target_v)) * 1.15:
            region_stage[r_i] = point_to_stage(ox + rw * 0.5, oy + rh * 0.5)

    for op in brush_ops:
        p0, p1, _down, _br, r_idx = op
        if r_idx in region_stage:
            s_idx = region_stage[r_idx]
        else:
            s_idx = point_to_stage((p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5)
        stage_brushes[s_idx].append(op)

    stages: List[Tuple[List[Tuple[Tuple[float, float], Tuple[float, float], bool]], List[Tuple[Tuple[float, float], Tuple[float, float], bool, int, int]], np.ndarray]] = []
    for s_idx in range(target_v):
        c_ops = _polylines_to_curve_ops(stage_polys[s_idx])
        b_ops = stage_brushes[s_idx]
        if not c_ops and not b_ops:
            continue
        band_mask = np.zeros((height, width), dtype=np.float32)
        if stage_grid is not None:
            m_small = ((stage_grid == s_idx).astype(np.uint8)) * 255
            m_full = Image.fromarray(m_small, mode="L").resize((width, height), Image.Resampling.BILINEAR)
            band_mask = np.clip(np.asarray(m_full, dtype=np.float32) / 255.0, 0.0, 1.0)
        else:
            band_mask[:, :] = 1.0
        stages.append((c_ops, b_ops, band_mask))

    if not stages:
        full_mask = np.ones((height, width), dtype=np.float32)
        return [(_polylines_to_curve_ops(polylines), brush_ops, full_mask)]
    return stages


def render_sketch_video(
    input_path: str,
    output_path: str,
    pointer: str = "plotter",
    aspect: str = "9:16",
    fit_mode: str = "contain",
    surface: str = "paper",
    draw_mode: str = "lines_color",
    draw_sequence: str = "full_bw_then_color",
    color_order: str = "subject_first",
    pen_hold: str = "medium",
    lines_ratio: float = 0.60,
    duration: float = 50.0,
    fps: int = 30,
    audio_style: str = "plotter",
    custom_audio: Optional[str] = None,
    preview_only: bool = False,
    thumbnail_only: bool = False,
    thumb_style: str = "eyes_wip",
    opening_hook: str = "none",
    ffmpeg_bin: str = "ffmpeg",
) -> None:
    width, height = ASPECT_DIMS.get(aspect, ASPECT_DIMS["9:16"])

    thumb_fit_mode = fit_mode
    if thumbnail_only and thumb_style == "hero_color_bloom" and fit_mode != "cover":
        # Fill maximum vertical & horizontal area cleanly for Option 4 thumbnails without leaving huge empty top/bottom bands
        thumb_fit_mode = "cover"

    board_arr, full_ink_mask, ink_arr, color_arr, subject_map, bbox, is_dark_board = load_fitted_layers(
        input_path=input_path, width=width, height=height, fit_mode=thumb_fit_mode, surface=surface, pen_hold=pen_hold,
    )
    if thumbnail_only:
        num_bands_thumb = detect_num_bands(full_ink_mask, bbox, aspect)
        hero_crop = _extract_single_hero_crop(input_path, num_bands_thumb, aspect)
        if hero_crop is not None:
            board_arr, full_ink_mask, ink_arr, color_arr, subject_map, bbox, is_dark_board = load_fitted_layers(
                input_path=input_path,
                width=width,
                height=height,
                fit_mode=thumb_fit_mode,
                surface=surface,
                pen_hold=pen_hold,
                raw_override=hero_crop,
            )
        render_viral_thumbnail(
            output_path=output_path,
            board_arr=board_arr,
            ink_arr=ink_arr,
            color_arr=color_arr,
            subject_map=subject_map,
            bbox=bbox,
            width=width,
            height=height,
            pointer=pointer,
            surface=surface,
            thumb_style=thumb_style,
        )
        return

    hp = PEN_HOLD_PARAMS.get(pen_hold, PEN_HOLD_PARAMS["medium"])

    # 1. Auto-detect single portrait/scene vs stacked 3-panel layout & trace continuous curves
    num_bands = detect_num_bands(full_ink_mask, bbox, aspect)
    polylines = extract_vector_polylines(
        full_ink_mask,
        subject_map,
        bbox,
        width,
        height,
        aspect=aspect,
        color_order=color_order,
        min_path_len=int(hp["min_path_len"]),
        num_bands=num_bands,
    )

    # Flatten polylines into per-segment curve ops with smooth pen-hover hops between distant arcs
    curve_ops = _polylines_to_curve_ops(polylines)

    if not curve_ops:
        cx, cy = width * 0.5, height * 0.5
        curve_ops = [((cx, cy), (cx + 1.0, cy + 1.0), True)]

    nib_radius = max(7, int(width * 0.0075))

    # 2. Extract color-wise perceptual regions + diagonal artist brush swaths
    brush_ops, region_crops = build_color_brush_ops(
        color_arr=color_arr, board_arr=board_arr, subject_map=subject_map, bbox=bbox,
        width=width, height=height, aspect=aspect, color_order=color_order, is_dark_board=is_dark_board,
        num_bands=num_bands,
    )

    vignette_stages = (
        _build_vignette_stages(
            polylines=polylines,
            brush_ops=brush_ops,
            region_crops=region_crops,
            full_ink_mask=full_ink_mask,
            color_arr=color_arr,
            board_arr=board_arr,
            width=width,
            height=height,
            aspect=aspect,
            num_bands=num_bands,
        )
        if draw_sequence == "vignette_by_vignette"
        else None
    )

    def apply_brush_op(cm_mask: np.ndarray, op: Tuple[Tuple[float, float], Tuple[float, float], bool, int, int]) -> None:
        p0, p1, down, br, r_idx = op
        if not down:
            return
        rcrop = region_crops[r_idx] if 0 <= r_idx < len(region_crops) else None
        stamp_line_mask(cm_mask, p0, p1, br, region_crop=rcrop, bristle=True)

    def draw_tool(img_arr: np.ndarray, nx: float, ny: float) -> Image.Image:
        pil = Image.fromarray(img_arr, mode="RGB")
        return draw_pointer_tool(pil, nx, ny, pointer, width, height, surface)

    board_f = board_arr.astype(np.float32)
    ink_f = ink_arr.astype(np.float32)
    color_f = color_arr.astype(np.float32)

    # Fast 4-panel trace preview mode (shows real curves + color-wise region painting)
    if preview_only:
        os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
        if vignette_stages and len(vignette_stages) >= 2 and draw_mode != "lines_only":
            # Show progression across vignettes: Scene 1 B&W -> Scene 1 Color + Scene 2 B&W -> Mid -> Complete
            panels: List[Image.Image] = []
            im_v = np.zeros((height, width), dtype=np.float32)
            cm_v = np.zeros((height, width), dtype=np.float32)
            sn = len(vignette_stages)
            for p_idx in range(4):
                if p_idx == 0:
                    c_ops, _b_ops, _bm = vignette_stages[0]
                    for p0, p1, down in c_ops:
                        if down:
                            stamp_line_mask(im_v, p0, p1, nib_radius)
                    tx, ty = (c_ops[-1][1] if c_ops else (width * 0.5, height * 0.25))
                    base_p = np.clip(board_f * (1.0 - im_v[:, :, None]) + ink_f * im_v[:, :, None], 0, 255).astype(np.uint8)
                    panels.append(draw_tool(base_p, tx, ty))
                elif p_idx == 3:
                    panels.append(Image.fromarray(color_arr, mode="RGB"))
                else:
                    upto = min(sn, max(1, int(round(sn * (0.45 if p_idx == 1 else 0.80)))))
                    tx, ty = width * 0.5, height * 0.5
                    for s_k in range(upto):
                        c_ops, b_ops, b_mask = vignette_stages[s_k]
                        for p0, p1, down in c_ops:
                            if down:
                                stamp_line_mask(im_v, p0, p1, nib_radius)
                        for op in b_ops:
                            apply_brush_op(cm_v, op)
                        cm_v = np.maximum(cm_v, b_mask * 0.92)
                        if b_ops:
                            tx, ty = b_ops[-1][1]
                    if upto < sn:
                        nc_ops = vignette_stages[upto][0]
                        for p0, p1, down in nc_ops[: max(1, int(len(nc_ops) * 0.5))]:
                            if down:
                                stamp_line_mask(im_v, p0, p1, nib_radius)
                        if nc_ops:
                            tx, ty = nc_ops[max(0, int(len(nc_ops) * 0.5) - 1)][1]
                    base_p = board_f * (1.0 - im_v[:, :, None]) + ink_f * im_v[:, :, None]
                    comp_p = np.clip(base_p * (1.0 - cm_v[:, :, None]) + color_f * cm_v[:, :, None], 0, 255).astype(np.uint8)
                    panels.append(draw_tool(comp_p, tx, ty))

            thumb_h = 460
            thumb_w = max(200, int(round(thumb_h * (width / height))))
            sheet = Image.new("RGB", (thumb_w * 4 + 30, thumb_h + 20), (241, 245, 249))
            for idx, pimg in enumerate(panels):
                sheet.paste(pimg.resize((thumb_w, thumb_h), Image.Resampling.LANCZOS), (6 + idx * (thumb_w + 6), 10))
            sheet.save(output_path, format="PNG")
            return

        m1 = np.zeros((height, width), dtype=np.float32)
        lim1 = max(1, int(len(curve_ops) * 0.40))
        for p0, p1, down in curve_ops[:lim1]:
            if down:
                stamp_line_mask(m1, p0, p1, nib_radius)
        cx1, cy1 = curve_ops[lim1 - 1][1]
        arr1 = np.clip(board_f * (1.0 - m1[:, :, None]) + ink_f * m1[:, :, None], 0, 255).astype(np.uint8)
        f1 = draw_tool(arr1, cx1, cy1)
        f2 = Image.fromarray(ink_arr, mode="RGB")

        if draw_mode == "lines_only":
            f3 = f2
            f4 = f2
        else:
            cm = np.zeros((height, width), dtype=np.float32)
            lim_c = max(1, int(len(brush_ops) * 0.50))
            for op in brush_ops[:lim_c]:
                apply_brush_op(cm, op)
            cx3, cy3 = brush_ops[lim_c - 1][1]
            arr3 = np.clip(ink_f * (1.0 - cm[:, :, None]) + color_f * cm[:, :, None], 0, 255).astype(np.uint8)
            f3 = draw_tool(arr3, cx3, cy3)
            f4 = Image.fromarray(color_arr, mode="RGB")

        thumb_h = 460
        thumb_w = max(200, int(round(thumb_h * (width / height))))
        sheet = Image.new("RGB", (thumb_w * 4 + 30, thumb_h + 20), (241, 245, 249))
        for idx, pimg in enumerate((f1, f2, f3, f4)):
            sheet.paste(pimg.resize((thumb_w, thumb_h), Image.Resampling.LANCZOS), (6 + idx * (thumb_w + 6), 10))
        sheet.save(output_path, format="PNG")
        return

    # Video encode
    total_frames = max(90, int(round(duration * fps)))
    clean_ratio = max(0.35, min(0.85, lines_ratio))
    active_ratio = 0.88

    if draw_mode == "lines_only":
        outline_end_f = int(total_frames * 0.85)
        color_end_f = outline_end_f
    else:
        outline_end_f = int(total_frames * (active_ratio * clean_ratio))
        color_end_f = int(total_frames * active_ratio)
    lift_end_f = int(total_frames * 0.92)

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    has_custom_audio = bool(audio_style == "custom_audio" and custom_audio and os.path.exists(custom_audio))
    include_audio = audio_style != "mute" and audio_style != "custom_audio"
    needs_mux = include_audio or has_custom_audio
    tmp_wav = tempfile.NamedTemporaryFile(suffix=".wav", delete=False).name if include_audio else None
    tmp_vid = tempfile.NamedTemporaryFile(suffix=".mp4", delete=False).name if needs_mux else None
    pipe_target = tmp_vid if needs_mux else output_path

    encode_cmd = [
        ffmpeg_bin, "-y",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{width}x{height}", "-r", str(fps), "-i", "pipe:0",
        "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
        pipe_target,
    ]
    proc = subprocess.Popen(encode_cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdin is not None

    ink_reveal = np.zeros((height, width), dtype=np.float32)
    color_reveal = np.zeros((height, width), dtype=np.float32)
    prev_curve_op = 0
    prev_brush_op = 0
    cur_x, cur_y = curve_ops[0][0]
    speeds: List[float] = []
    pen_downs: List[float] = []
    xs_norm: List[float] = []
    final_frame_arr = ink_arr if draw_mode == "lines_only" else color_arr
    board_rgb_tuple = tuple(int(c) for c in board_arr[0, 0])
    smooth_cam_x, smooth_cam_y = float(cur_x), float(cur_y)

    try:
        if opening_hook in ("reverse_erase", "confetti_crunch", "compare_wipe"):
            _stream_opening_hook_frames(
                opening_hook=opening_hook,
                proc_stdin=proc.stdin,
                board_arr=board_arr,
                ink_arr=ink_arr,
                color_arr=final_frame_arr,
                subject_map=subject_map,
                bbox=bbox,
                width=width,
                height=height,
                pointer=pointer,
                surface=surface,
                curve_ops=curve_ops,
                fps=fps,
                speeds=speeds,
                pen_downs=pen_downs,
                xs_norm=xs_norm,
            )

        # Precompute balanced vignette stage timelines when draw_sequence == "vignette_by_vignette"
        stage_windows: List[Tuple[int, int, int]] = []
        stage_c_done: List[int] = []
        stage_b_done: List[int] = []
        use_vignette_loop = bool(vignette_stages and draw_mode != "lines_only" and draw_sequence == "vignette_by_vignette")
        if use_vignette_loop and vignette_stages:
            total_ops_v = max(1, sum(max(1, len(c) + len(b)) for c, b, _ in vignette_stages))
            nv = len(vignette_stages)
            raw_weights = [
                0.45 * ((len(c) + len(b)) / total_ops_v) + 0.55 / nv
                for c, b, _ in vignette_stages
            ]
            w_sum = max(1e-6, sum(raw_weights))
            cur_f = 0
            for s_idx, (c_ops_s, b_ops_s, _bm) in enumerate(vignette_stages):
                if s_idx == nv - 1:
                    end_f = color_end_f
                else:
                    span_f = max(4, int(round((color_end_f + 1) * (raw_weights[s_idx] / w_sum))))
                    end_f = min(color_end_f - (nv - 1 - s_idx) * 2, cur_f + span_f - 1)
                c_frac = clean_ratio if b_ops_s else 1.0
                fl_end = cur_f + max(1, int(round((end_f - cur_f) * c_frac)))
                if not b_ops_s:
                    fl_end = end_f
                stage_windows.append((cur_f, fl_end, end_f))
                stage_c_done.append(0)
                stage_b_done.append(0)
                cur_f = end_f + 1

        for f_idx in range(total_frames):
            draw_cursor = True
            frame_speed = 0.0
            frame_down = 0.0
            prev_x, prev_y = cur_x, cur_y

            if use_vignette_loop and vignette_stages and f_idx <= color_end_f:
                active_s = len(stage_windows) - 1
                for s_i, (sf0, _sfl, sf1) in enumerate(stage_windows):
                    if f_idx <= sf1:
                        active_s = s_i
                        break

                # Ensure all previous vignettes are 100% completed cleanly before drawing active_s
                for prev_s in range(active_s):
                    pc_ops, pb_ops, p_mask = vignette_stages[prev_s]
                    if stage_c_done[prev_s] < len(pc_ops):
                        for p0, p1, down in pc_ops[stage_c_done[prev_s]:]:
                            if down:
                                stamp_line_mask(ink_reveal, p0, p1, nib_radius)
                        stage_c_done[prev_s] = len(pc_ops)
                    if stage_b_done[prev_s] < len(pb_ops):
                        for op in pb_ops[stage_b_done[prev_s]:]:
                            apply_brush_op(color_reveal, op)
                        stage_b_done[prev_s] = len(pb_ops)
                    color_reveal = np.maximum(color_reveal, p_mask)

                c_ops_s, b_ops_s, b_mask_s = vignette_stages[active_s]
                sf0, sfl_end, sf1 = stage_windows[active_s]
                if f_idx <= sfl_end:
                    lt = (f_idx - sf0) / max(1, sfl_end - sf0)
                    target_c = min(len(c_ops_s), int(round(lt * len(c_ops_s))))
                    any_down = False
                    for op_i in range(stage_c_done[active_s], target_c):
                        p0, p1, down = c_ops_s[op_i]
                        if down:
                            stamp_line_mask(ink_reveal, p0, p1, nib_radius)
                            any_down = True
                    stage_c_done[active_s] = target_c
                    if c_ops_s:
                        tx, ty = c_ops_s[max(0, target_c - 1)][1]
                        cur_x = cur_x * 0.45 + tx * 0.55
                        cur_y = cur_y * 0.45 + ty * 0.55
                    move_dist = math.hypot(cur_x - prev_x, cur_y - prev_y)
                    frame_down = 1.0 if any_down else 0.0
                    frame_speed = min(1.0, 0.22 + move_dist / 34.0) if any_down else min(0.45, move_dist / 60.0)
                else:
                    if stage_c_done[active_s] < len(c_ops_s):
                        for p0, p1, down in c_ops_s[stage_c_done[active_s]:]:
                            if down:
                                stamp_line_mask(ink_reveal, p0, p1, nib_radius)
                        stage_c_done[active_s] = len(c_ops_s)
                    ct = (f_idx - sfl_end) / max(1, sf1 - sfl_end)
                    target_b = min(len(b_ops_s), int(round(ct * len(b_ops_s))))
                    any_down_c = False
                    for op_i in range(stage_b_done[active_s], target_b):
                        op = b_ops_s[op_i]
                        if op[2]:
                            apply_brush_op(color_reveal, op)
                            any_down_c = True
                    stage_b_done[active_s] = target_b
                    if b_ops_s:
                        tx, ty = b_ops_s[max(0, target_b - 1)][1]
                        cur_x = cur_x * 0.55 + tx * 0.45
                        cur_y = cur_y * 0.55 + ty * 0.45
                    edge_fill_s = max(0.0, (ct - 0.90) / 0.10) if ct > 0.90 else 0.0
                    if edge_fill_s > 0.0:
                        color_reveal = np.maximum(color_reveal, b_mask_s * edge_fill_s)
                    move_dist = math.hypot(cur_x - prev_x, cur_y - prev_y)
                    frame_down = 0.85 if any_down_c else 0.0
                    frame_speed = min(0.95, 0.25 + move_dist / 42.0) if any_down_c else min(0.35, move_dist / 65.0)

                sketch_base = board_f * (1.0 - ink_reveal[:, :, None]) + ink_f * ink_reveal[:, :, None]
                frame_arr = np.clip(sketch_base * (1.0 - color_reveal[:, :, None]) + color_f * color_reveal[:, :, None], 0, 255).astype(np.uint8)

            elif f_idx <= outline_end_f:
                t = f_idx / max(1, outline_end_f)
                target_op = min(len(curve_ops), int(round(t * len(curve_ops))))
                any_down = False
                for op_i in range(prev_curve_op, target_op):
                    p0, p1, down = curve_ops[op_i]
                    if down:
                        stamp_line_mask(ink_reveal, p0, p1, nib_radius)
                        any_down = True
                prev_curve_op = target_op
                last_idx = max(0, target_op - 1)
                tx, ty = curve_ops[last_idx][1]
                cur_x = cur_x * 0.45 + tx * 0.55
                cur_y = cur_y * 0.45 + ty * 0.55
                a = ink_reveal[:, :, None]
                frame_arr = np.clip(board_f * (1.0 - a) + ink_f * a, 0, 255).astype(np.uint8)
                move_dist = math.hypot(cur_x - prev_x, cur_y - prev_y)
                frame_down = 1.0 if any_down else 0.0
                frame_speed = min(1.0, 0.20 + move_dist / 36.0) if any_down else min(0.45, move_dist / 60.0)

            elif f_idx <= color_end_f:
                # Ensure all remaining tiny contour details are clean before color brushes pass
                if prev_curve_op < len(curve_ops):
                    for op_i in range(prev_curve_op, len(curve_ops)):
                        p0, p1, down = curve_ops[op_i]
                        if down:
                            stamp_line_mask(ink_reveal, p0, p1, nib_radius)
                    prev_curve_op = len(curve_ops)

                t = (f_idx - outline_end_f) / max(1, color_end_f - outline_end_f)
                target_op = min(len(brush_ops), int(round(t * len(brush_ops))))
                any_down_c = False
                for op_i in range(prev_brush_op, target_op):
                    op = brush_ops[op_i]
                    if op[2]:
                        apply_brush_op(color_reveal, op)
                        any_down_c = True
                prev_brush_op = target_op
                last_idx = max(0, target_op - 1)
                tx, ty = brush_ops[last_idx][1]
                cur_x = cur_x * 0.55 + tx * 0.45
                cur_y = cur_y * 0.55 + ty * 0.45

                # In the final 5% of color phase, smoothly fill any sub-14px edge pixels so transition into final frame has zero pop
                edge_fill = max(0.0, (t - 0.94) / 0.06) if t > 0.94 else 0.0
                ca = np.maximum(color_reveal, edge_fill)[:, :, None]
                frame_arr = np.clip(ink_f * (1.0 - ca) + color_f * ca, 0, 255).astype(np.uint8)
                move_dist = math.hypot(cur_x - prev_x, cur_y - prev_y)
                frame_down = 0.85 if any_down_c else 0.0
                frame_speed = min(0.95, 0.25 + move_dist / 42.0) if any_down_c else min(0.35, move_dist / 65.0)

            elif f_idx <= lift_end_f:
                t = (f_idx - color_end_f) / max(1, lift_end_f - color_end_f)
                frame_arr = final_frame_arr
                cur_x = cur_x + (width + 240 - cur_x) * 0.25
                cur_y = cur_y + (height + 240 - cur_y) * 0.25
                frame_down = 0.0
                frame_speed = max(0.0, 0.18 * (1.0 - t))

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
                frame_down = 0.0
                frame_speed = 0.0

            speeds.append(frame_speed)
            pen_downs.append(frame_down)
            xs_norm.append(float(cur_x) / max(1.0, float(width)))
            frame_pil = draw_tool(frame_arr, cur_x, cur_y) if (draw_cursor and pointer != "clean") else Image.fromarray(frame_arr, mode="RGB")

            if opening_hook == "robotic_angles":
                smooth_cam_x = smooth_cam_x * 0.85 + cur_x * 0.15
                smooth_cam_y = smooth_cam_y * 0.85 + cur_y * 0.15
                prog = f_idx / max(1.0, total_frames - 1.0)
                if prog < 0.16:
                    # Shot 1: 45-degree low tilted close pen-tip tracking pulling slightly outward
                    lt = prog / 0.16
                    frame_pil = _apply_robotic_angle(
                        frame_pil, board_rgb_tuple, width, height,
                        cx=smooth_cam_x * (1.0 - lt * 0.30) + (width * 0.48) * (lt * 0.30),
                        cy=smooth_cam_y * (1.0 - lt * 0.30) + (height * 0.42) * (lt * 0.30),
                        zoom=1.68 - 0.50 * (1.0 - (1.0 - lt) ** 2),
                        rot_deg=14.0 - 5.0 * lt,
                        tilt_x=0.14,
                        tilt_y=0.16,
                    )
                elif prog < 0.34:
                    # Shot 2: Opposite side-angle hero profile pan view
                    lt = (prog - 0.16) / 0.18
                    frame_pil = _apply_robotic_angle(
                        frame_pil, board_rgb_tuple, width, height,
                        cx=width * (0.42 + 0.12 * lt),
                        cy=height * (0.38 + 0.12 * lt),
                        zoom=1.34 - 0.22 * lt,
                        rot_deg=-12.0 + 6.0 * lt,
                        tilt_x=-0.15,
                        tilt_y=-0.11,
                    )
                elif prog < 0.45:
                    # Shot 3: Smooth overhead 1.08x -> 1.00x settle
                    lt = (prog - 0.34) / 0.11
                    frame_pil = _apply_robotic_angle(
                        frame_pil, board_rgb_tuple, width, height,
                        cx=width * 0.5, cy=height * 0.5,
                        zoom=1.08 - 0.08 * lt,
                        rot_deg=0.0, tilt_x=0.0, tilt_y=0.0,
                    )

            proc.stdin.write(frame_pil.tobytes())

        proc.stdin.close()
        stderr_out = proc.stderr.read().decode(errors="ignore")
        ret = proc.wait()
        if ret != 0:
            raise RuntimeError(f"FFmpeg video encode failed ({ret}): {stderr_out[-600:]}")

        actual_dur = len(speeds) / float(fps)
        if has_custom_audio and custom_audio and tmp_vid:
            fade_st = max(0.0, actual_dur - 1.0)
            mux_cmd = [
                ffmpeg_bin, "-y",
                "-i", tmp_vid,
                "-stream_loop", "-1",
                "-i", custom_audio,
                "-map", "0:v:0",
                "-map", "1:a:0",
                "-af", f"atrim=0:{actual_dur:.3f},afade=t=in:st=0:d=0.25,afade=t=out:st={fade_st:.3f}:d=1.0",
                "-c:v", "copy",
                "-c:a", "aac",
                "-b:a", "192k",
                "-shortest",
                "-movflags", "+faststart",
                output_path,
            ]
            mux_res = subprocess.run(mux_cmd, capture_output=True, text=True)
            if mux_res.returncode != 0:
                raise RuntimeError(f"FFmpeg custom audio mux failed: {mux_res.stderr[-500:]}")
        elif include_audio and tmp_wav and tmp_vid:
            synth_pencil_audio_wav(
                tmp_wav,
                actual_dur,
                speeds,
                audio_style,
                pen_downs=pen_downs,
                xs_norm=xs_norm,
                pointer=pointer,
                ffmpeg_bin=ffmpeg_bin,
            )
            mux_cmd = [
                ffmpeg_bin, "-y", "-i", tmp_vid, "-i", tmp_wav,
                "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart",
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
    parser.add_argument("--pointer", choices=["plotter", "hand", "hand_light", "hand_tan", "hand_dark", "feather_pen", "peacock_feather", "clean"], default=None)
    parser.add_argument("--aspect", choices=["9:16", "16:9", "1:1"], default="9:16")
    parser.add_argument("--fit", choices=["contain", "cover"], default="contain")
    parser.add_argument("--surface", choices=["paper", "whiteboard", "chalkboard"], default="paper")
    parser.add_argument("--draw-mode", choices=["lines_color", "lines_only"], default="lines_color")
    parser.add_argument("--draw-sequence", choices=["full_bw_then_color", "vignette_by_vignette"], default="full_bw_then_color")
    parser.add_argument("--color-order", choices=["subject_first", "background_first", "sweep"], default="subject_first")
    parser.add_argument("--pen-hold", choices=["light", "medium", "strong"], default="medium")
    parser.add_argument("--lines-ratio", type=float, default=0.60)
    parser.add_argument("--duration", type=float, default=50.0)
    parser.add_argument("--fps", type=int, default=30)
    parser.add_argument("--audio", choices=["0", "1"], default="1")
    parser.add_argument("--audio-style", choices=["plotter", "marker", "chalk", "mute", "custom_audio"], default=None)
    parser.add_argument("--custom-audio", default=None)
    parser.add_argument("--preview-only", action="store_true")
    parser.add_argument("--thumbnail-only", action="store_true")
    parser.add_argument("--thumb-style", choices=["eyes_wip", "diagonal_split", "color_spotlight", "hero_color_bloom"], default="eyes_wip")
    parser.add_argument("--opening-hook", choices=["none", "reverse_erase", "robotic_angles", "confetti_crunch", "compare_wipe"], default="none")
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
        input_path=args.input, output_path=args.output, pointer=resolved_pointer,
        aspect=args.aspect, fit_mode=args.fit, surface=args.surface, draw_mode=args.draw_mode,
        draw_sequence=args.draw_sequence,
        color_order=args.color_order, pen_hold=args.pen_hold, lines_ratio=args.lines_ratio,
        duration=max(8.0, min(120.0, args.duration)), fps=max(15, min(60, args.fps)),
        audio_style=resolved_audio, custom_audio=args.custom_audio, preview_only=args.preview_only,
        thumbnail_only=args.thumbnail_only, thumb_style=args.thumb_style,
        opening_hook=args.opening_hook, ffmpeg_bin=args.ffmpeg,
    )


if __name__ == "__main__":
    main()
