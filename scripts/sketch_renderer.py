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
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

ASPECT_DIMS: Dict[str, Tuple[int, int]] = {
    "9:16": (1080, 1920),
    "16:9": (1920, 1080),
    "1:1": (1080, 1080),
}

PEN_HOLD_PARAMS: Dict[str, Dict[str, float]] = {
    "light": {"dog_r": 2.6, "dog_thresh": 6.4, "local_diff": 21.0, "dark_cut": 30.0, "ink_boost": 0.90, "min_path_len": 8},
    "medium": {"dog_r": 2.3, "dog_thresh": 4.9, "local_diff": 16.0, "dark_cut": 42.0, "ink_boost": 0.96, "min_path_len": 5},
    "strong": {"dog_r": 1.8, "dog_thresh": 2.6, "local_diff": 9.0, "dark_cut": 64.0, "ink_boost": 1.00, "min_path_len": 3},
}

# Precomputed soft circular brush kernels keyed by radius
_BRUSH_CACHE: Dict[int, np.ndarray] = {}


def get_soft_brush(radius: int) -> np.ndarray:
    """Returns a cached float32 soft circular nib kernel (0..1) of size (2r+1)x(2r+1)."""
    if radius in _BRUSH_CACHE:
        return _BRUSH_CACHE[radius]
    yy, xx = np.mgrid[-radius : radius + 1, -radius : radius + 1]
    dist = np.hypot(xx, yy) / max(1.0, float(radius))
    kernel = np.clip((1.0 - dist) * 1.45, 0.0, 1.0).astype(np.float32)
    _BRUSH_CACHE[radius] = kernel
    return kernel


def stamp_line_mask(mask: np.ndarray, p0: Tuple[float, float], p1: Tuple[float, float], radius: int) -> None:
    """In-place anti-aliased float32 capsule stamp from p0 to p1 onto (H, W) mask."""
    h, w = mask.shape
    x0, y0 = p0
    x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0
    dist = math.hypot(dx, dy)
    steps = max(1, int(math.ceil(dist / max(2.0, radius * 0.45))))
    kernel = get_soft_brush(radius)
    kh, kw = kernel.shape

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
        if x_a >= x_b or y_a >= y_b:
            continue
        sub_k = kernel[ky_a : ky_a + (y_b - y_a), kx_a : kx_a + (x_b - x_a)]
        np.maximum(mask[y_a:y_b, x_a:x_b], sub_k, out=mask[y_a:y_b, x_a:x_b])


def build_surface_canvas(surface: str, width: int, height: int) -> Tuple[np.ndarray, np.ndarray, bool]:
    """Generates crisp paper/whiteboard/chalkboard textured backdrop + stroke ink color."""
    rng = np.random.default_rng(42)
    is_dark_board = surface == "chalkboard"

    if surface == "whiteboard":
        base = np.array([252, 252, 254], dtype=np.int16)
        grain = rng.integers(-1, 2, size=(height, width, 1), dtype=np.int16)
        board = np.clip(base[None, None, :] + grain, 248, 255).astype(np.uint8)
        stroke_color = np.array([18, 20, 24], dtype=np.float32)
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
        stroke_color = np.array([22, 20, 19], dtype=np.float32)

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
    sal_scores: List[float] = []
    meta_chains: List[Tuple[int, float, bool, List[Tuple[float, float]]]] = []

    for pts in full_chains:
        mid_x, mid_y = pts[len(pts) // 2]
        band = int(max(0, min(num_bands - 1, (mid_y - y0) // max(1, th / float(num_bands))))) if num_bands > 1 else 0
        xs_c = [max(0, min(width - 1, int(p[0]))) for p in pts]
        ys_c = [max(0, min(height - 1, int(p[1]))) for p in pts]
        sal_val = float(np.mean(subject_map[ys_c, xs_c]))
        # Detect straight outer box borders/pillars hugging left/right frame margins
        avg_x = sum(xs_c) / len(xs_c)
        border_hug = avg_x < (x0 + tw * 0.11) or avg_x > (x0 + tw * 0.89)
        sal_scores.append(sal_val)
        meta_chains.append((band, sal_val, border_hug, pts))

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
) -> List[Tuple[Tuple[float, float], Tuple[float, float], bool, int]]:
    """Builds segmented zig-zag brush strokes so colors paint progressively under the moving hand."""
    x0, y0, tw, th = bbox
    zone_size = 44
    gz_h = height // zone_size
    gz_w = width // zone_size

    # Identify pixels containing non-background color pigment
    diff = np.abs(color_arr.astype(np.int16) - board_arr.astype(np.int16)).max(axis=2)
    luma = (0.299 * color_arr[:, :, 0] + 0.587 * color_arr[:, :, 1] + 0.114 * color_arr[:, :, 2])
    if is_dark_board:
        has_color = diff > 14
    else:
        # Exclude pure paper margin so background white isn't unnecessarily brushed
        has_color = (diff > 14) & (luma < 244.0)

    zones: List[Tuple[int, float, int, int, int, int]] = []
    for zy in range(gz_h):
        py0, py1 = zy * zone_size, min(height, (zy + 1) * zone_size)
        for zx in range(gz_w):
            px0, px1 = zx * zone_size, min(width, (zx + 1) * zone_size)
            if px1 <= x0 or px0 >= x0 + tw or py1 <= y0 or py0 >= y0 + th:
                continue
            patch_mask = has_color[py0:py1, px0:px1]
            if float(patch_mask.mean()) < 0.04:
                continue
            sal_mean = float(subject_map[py0:py1, px0:px1].mean())
            cx, cy = (px0 + px1) // 2, (py0 + py1) // 2
            panel = int(max(0, min(num_bands - 1, (cy - y0) // max(1, th / float(num_bands))))) if num_bands > 1 else 0
            # Border zones fill very last in subject_first (like Frame 10 outer frame in WhiteboardAnimation.ai!)
            near_border = (
                px0 < x0 + int(tw * 0.07)
                or px1 > x0 + int(tw * 0.93)
                or py0 < y0 + int(th * 0.04)
                or py1 > y0 + int(th * 0.96)
            )
            zones.append((panel, sal_mean if not near_border else sal_mean * 0.25, px0, py0, px1, py1))

    if not zones:
        cx, cy = float(width * 0.5), float(height * 0.5)
        return [((cx, cy), (cx + 1.0, cy + 1.0), True, 40)]

    # Order zones cleanly by Subject-First, Background-First, or Top-Bottom Sweep
    if color_order == "subject_first":
        # High-saliency foreground zones per panel first, background + edges afterwards
        zones.sort(key=lambda z: (z[0], 0 if z[1] >= 0.42 else 1, z[3], z[2]))
    elif color_order == "background_first":
        zones.sort(key=lambda z: (z[0], 0 if z[1] < 0.42 else 1, z[3], z[2]))
    else:
        zones.sort(key=lambda z: (z[0], z[3], z[2]))

    # Spatial nearest-neighbor smoothing within same panel/tier so the brush moves organically
    ordered_zones: List[Tuple[int, float, int, int, int, int]] = []
    remaining = list(zones)
    cur = remaining.pop(0)
    ordered_zones.append(cur)
    while remaining:
        cur_p, cur_tier = cur[0], (0 if cur[1] >= 0.42 else 1) if color_order != "sweep" else 0
        cx, cy = (cur[2] + cur[4]) * 0.5, (cur[3] + cur[5]) * 0.5
        best_i = 0
        best_cost = 1e12
        for idx, z in enumerate(remaining):
            zp, zt = z[0], (0 if z[1] >= 0.42 else 1) if color_order != "sweep" else 0
            tier_pen = 0.0 if (zp == cur_p and (zt == cur_tier if color_order == "subject_first" else True)) else 9000.0
            if color_order == "subject_first":
                tier_pen = (zp * 2 + zt) * 8000.0
            elif color_order == "background_first":
                tier_pen = (zp * 2 + (1 - zt)) * 8000.0
            else:
                tier_pen = zp * 8000.0
            zcx, zcy = (z[2] + z[4]) * 0.5, (z[3] + z[5]) * 0.5
            cost = tier_pen + math.hypot(zcx - cx, zcy - cy)
            if cost < best_cost:
                best_cost = cost
                best_i = idx
        cur = remaining.pop(best_i)
        ordered_zones.append(cur)

    brush_ops: List[Tuple[Tuple[float, float], Tuple[float, float], bool, int]] = []
    prev_end: Optional[Tuple[float, float]] = None
    brush_r = max(24, int(width * 0.026))

    for _, _, px0, py0, px1, py1 in ordered_zones:
        # Diagonal zig-zag strokes inside each color zone matching hand painting motion
        pA = (float(px0 + 6), float(py0 + 10))
        pB = (float(px1 - 6), float(py0 + 6))
        pC = (float(px0 + 6), float(py1 - 6))
        pD = (float(px1 - 6), float(py1 - 10))
        pts = [pA, pB, pC, pD]
        if prev_end is not None and math.hypot(pA[0] - prev_end[0], pA[1] - prev_end[1]) > 70:
            # Smooth pen hover jump (no paint dropped during quick transition)
            brush_ops.append((prev_end, pA, False, brush_r))
        for k in range(len(pts) - 1):
            brush_ops.append((pts[k], pts[k + 1], True, brush_r))
        prev_end = pts[-1]

    return brush_ops


def load_fitted_layers(
    input_path: str,
    width: int,
    height: int,
    fit_mode: str = "contain",
    surface: str = "paper",
    pen_hold: str = "medium",
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, Tuple[int, int, int, int], bool]:
    """Loads any image cleanly onto chosen surface and computes clean DoG ink lines + color + saliency."""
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
        color_img = Image.fromarray(board_arr, mode="RGB")
        color_img.paste(resized, (x0, y0))
        color_arr = np.asarray(color_img, dtype=np.uint8)

    # Difference of Gaussians + Adaptive Dark Valley -> crisp ink line art (zero noisy halftone wash)
    hp = PEN_HOLD_PARAMS.get(pen_hold, PEN_HOLD_PARAMS["medium"])
    gray_pil = ImageOps.grayscale(resized)
    g_fine = np.asarray(gray_pil.filter(ImageFilter.GaussianBlur(radius=0.7)), dtype=np.float32)
    g_broad = np.asarray(gray_pil.filter(ImageFilter.GaussianBlur(radius=hp["dog_r"])), dtype=np.float32)
    local_mean = np.asarray(gray_pil.filter(ImageFilter.BoxBlur(radius=7)), dtype=np.float32)
    gray = np.asarray(gray_pil, dtype=np.float32)

    dog = g_broad - g_fine
    dark_valley = local_mean - gray
    ink_small = (dog > hp["dog_thresh"]) | (dark_valley > hp["local_diff"]) | (gray < hp["dark_cut"])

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

    # Pure high-contrast ink alpha inside contours (clean white paper everywhere else)
    ink_strength = np.zeros((height, width), dtype=np.float32)
    stroke_wt = np.clip(np.maximum(dog / max(1.0, hp["dog_thresh"] * 1.35), (220.0 - gray) / 170.0), 0.55, 1.0)
    ink_strength[y0 : y0 + target_h, x0 : x0 + target_w] = np.where(ink_small, stroke_wt, 0.0)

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


def draw_plotter_overlay(frame_img: Image.Image, nib_x: float, nib_y: float, width: int, height: int) -> Image.Image:
    """Draws the signature orange-and-aluminum XY pen-plotter gantry anchored cleanly at (nib_x, nib_y)."""
    overlay = frame_img.copy()
    draw = ImageDraw.Draw(overlay, "RGBA")
    nx, ny = float(nib_x), float(nib_y)

    rail_y0, rail_y1 = int(ny - 58), int(ny - 22)
    if rail_y1 > 0 and rail_y0 < height:
        draw.rectangle([0, rail_y0, width, rail_y1], fill=(205, 210, 218, 235), outline=(95, 102, 112, 240), width=2)
        draw.line([(0, rail_y0 + 10), (width, rail_y0 + 10)], fill=(125, 132, 145, 220), width=3)
        draw.line([(0, rail_y1 - 8), (width, rail_y1 - 8)], fill=(145, 152, 165, 200), width=2)

    draw.rounded_rectangle([int(nx - 52), int(ny - 125), int(nx + 78), int(ny + 10)], radius=14, fill=(0, 0, 0, 42))
    draw.rounded_rectangle(
        [int(nx - 56), int(ny - 130), int(nx + 68), int(ny - 2)],
        radius=12, fill=(242, 118, 28, 248), outline=(150, 62, 10, 255), width=3,
    )
    draw.rectangle([int(nx - 68), int(ny - 92), int(nx + 18), int(ny - 76)], fill=(185, 192, 202, 250), outline=(90, 96, 104, 255), width=2)
    draw.ellipse([int(nx + 36), int(ny - 115), int(nx + 58), int(ny - 93)], fill=(65, 70, 78, 255), outline=(220, 224, 230, 255), width=2)

    p0, p1, p2, p3 = (nx + 60, ny - 65), (nx + 130, ny - 165), (nx + 230, ny - 30), (width + 24, ny + 45)
    cable_pts = []
    for k in range(17):
        u = k / 16.0
        v = 1.0 - u
        cable_pts.append((
            (v**3)*p0[0] + 3*(v**2)*u*p1[0] + 3*v*(u**2)*p2[0] + (u**3)*p3[0],
            (v**3)*p0[1] + 3*(v**2)*u*p1[1] + 3*v*(u**2)*p2[1] + (u**3)*p3[1],
        ))
    draw.line(cable_pts, fill=(24, 24, 28, 235), width=8)
    draw.polygon([(nx - 14, ny - 148), (nx + 14, ny - 148), (nx + 11, ny - 22), (nx, ny), (nx - 11, ny - 22)], fill=(32, 34, 38, 255), outline=(12, 12, 15, 255))
    draw.rectangle([int(nx - 14), int(ny - 110), int(nx + 14), int(ny - 94)], fill=(232, 178, 42, 255))
    draw.ellipse([int(nx - 4), int(ny - 4), int(nx + 4), int(ny + 4)], fill=(18, 18, 20, 255))
    return overlay


_HAND_SPRITE_CACHE: Dict[str, Tuple[Image.Image, int, int]] = {}


def load_hand_sprite(pointer_variant: str, target_width: int) -> Optional[Tuple[Image.Image, int, int]]:
    """Loads calibrated transparent photorealistic RGBA hand sprite from scripts/assets/hands/."""
    key = f"{pointer_variant}:{target_width}"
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

    scale = max(360, int(target_width * 0.70)) / max(1, sprite.width)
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
    """Composites photorealistic hand sprite (if available) or sculpted fallback arm cleanly at (nib_x, nib_y)."""
    loaded = load_hand_sprite(pointer_variant, frame_img.width)
    if loaded is not None:
        sprite, ax, ay = loaded
        canvas = frame_img.copy()
        px = int(round(nib_x - ax))
        py = int(round(nib_y - ay))
        canvas.paste(sprite, (px, py), sprite)
        return canvas

    # Fallback stylized angled hand if PNG sprite hasn't been added yet
    overlay = frame_img.copy()
    draw = ImageDraw.Draw(overlay, "RGBA")
    nx, ny = float(nib_x), float(nib_y)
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


def synth_pencil_audio_wav(wav_path: str, duration: float, speeds: List[float], audio_style: str) -> None:
    """Generates plotter servo, felt marker, chalk dust, or silence track synced to active drawing."""
    sample_rate = 44100
    total_samples = max(1, int(round(duration * sample_rate)))
    rng = np.random.default_rng(7)
    noise = rng.standard_normal(total_samples + 1).astype(np.float32)

    speeds_arr = np.array(speeds, dtype=np.float32) if speeds else np.zeros(1, dtype=np.float32)
    env = np.interp(np.linspace(0.0, len(speeds_arr) - 1.0, total_samples), np.arange(len(speeds_arr)), speeds_arr)

    if audio_style == "plotter":
        scratch = noise[1:] - 0.55 * noise[:-1]
        t = np.arange(total_samples, dtype=np.float32) / sample_rate
        servo = (np.sin(2.0 * math.pi * 195.0 * t) * 0.14 + np.sin(2.0 * math.pi * 390.0 * t) * 0.08) * np.clip(env * 1.4, 0.0, 1.0)
        mixed = (scratch * 0.045 * env) + (servo * 0.05)
    elif audio_style == "chalk":
        mixed = (noise[1:] - 0.72 * noise[:-1]) * 0.068 * env
    elif audio_style == "marker":
        mixed = ((noise[1:] + noise[:-1]) * 0.5) * 0.036 * env
    else:
        mixed = np.zeros(total_samples, dtype=np.float32)

    pcm = np.clip(mixed * 32767.0, -32767, 32767).astype(np.int16)
    with wave.open(wav_path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(np.stack([pcm, pcm], axis=-1).tobytes())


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
    """Renders a high-CTR WIP thumbnail: ~70-75% vibrant finished hero art dissolving softly into faint loose pencil construction lines."""
    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    x0, y0, tw, th = bbox
    yy, xx = np.mgrid[0:height, 0:width]

    # Punchy +8% contrast pop on the main finished artwork
    c_f = color_arr.astype(np.float32)
    c_pop = np.clip((c_f - 128.0) * 1.08 + 128.0, 0, 255)
    board_f = board_arr.astype(np.float32)
    ink_f = ink_arr.astype(np.float32)

    is_dark = surface == "chalkboard"
    is_three_panel = detect_num_bands(np.abs(ink_f - board_f).max(axis=2) > 40, bbox, "9:16" if height > width else "1:1") == 3

    # Build clean LARGE-SCALE soft graphite/chalk construction lines (never harsh black Xerox ink)
    c_pil = Image.fromarray(color_arr, mode="RGB").convert("L")
    c_fine = np.asarray(c_pil.filter(ImageFilter.GaussianBlur(radius=0.8)), dtype=np.float32)
    c_broad = np.asarray(c_pil.filter(ImageFilter.GaussianBlur(radius=3.0)), dtype=np.float32)
    macro_dog = np.clip((c_broad - c_fine - 2.4) / 6.0, 0.0, 1.0)

    # Restrict strictly to main hero contours (zero background train walls/straps/borders)
    roi_sal = subject_map[y0 : y0 + th, x0 : x0 + tw]
    sal_cut = float(np.percentile(roi_sal, 46 if is_three_panel else 32)) if roi_sal.size > 0 else 0.40
    inner_mask = (
        (xx >= x0 + tw * 0.14)
        & (xx <= x0 + tw * 0.86)
        & (yy >= y0 + th * 0.03)
        & (yy <= y0 + th * 0.96)
    ).astype(np.float32)
    hero_zone = np.clip((subject_map - sal_cut) / 0.16, 0.0, 1.0) * inner_mask

    pencil_col = np.array([104, 96, 88], dtype=np.float32) if not is_dark else np.array([205, 212, 204], dtype=np.float32)
    line_alpha = macro_dog * hero_zone * 0.62

    def blend_with_fade(finished_weight: np.ndarray, dist_past_seam: np.ndarray, nib_x: float, nib_y: float) -> Image.Image:
        # Pencil construction lines are sharpest near the transition seam and softly fade out to blank paper further away
        fade_span = max(80.0, th * 0.24)
        pencil_fade = np.exp(-np.clip(dist_past_seam, 0.0, fade_span * 3.0) / fade_span).astype(np.float32)
        eff_line_a = (line_alpha * pencil_fade)[:, :, None]
        unfinished_f = board_f * (1.0 - eff_line_a) + pencil_col[None, None, :] * eff_line_a

        w = np.clip(finished_weight, 0.0, 1.0)[:, :, None]
        mixed = np.clip(unfinished_f * (1.0 - w) + c_pop * w, 0, 255).astype(np.uint8)
        pil = Image.fromarray(mixed, mode="RGB")
        if pointer == "plotter":
            return draw_plotter_overlay(pil, nib_x, nib_y, width, height)
        if pointer in ("hand", "hand_light", "hand_tan", "hand_dark"):
            variant = "hand_light" if pointer == "hand" else pointer
            return draw_artist_hand_overlay(pil, nib_x, nib_y, pointer_variant=variant, surface=surface)
        return pil

    if thumb_style == "diagonal_split":
        # Shift diagonal down-right so ~74% is finished main art and only bottom-right dissolves to faint pencil
        cx, cy = x0 + tw * 0.62, y0 + th * 0.62
        dist = (xx - cx) * 0.66 + (yy - cy) * 0.75
        soft_span = max(36.0, min(tw, th) * 0.085)
        finished_w = np.clip((soft_span * 0.5 - dist) / soft_span, 0.0, 1.0)
        nib_x, nib_y = x0 + tw * 0.56, y0 + th * 0.66
        blend_with_fade(finished_w, np.maximum(0.0, dist), nib_x, nib_y).save(output_path, format="PNG")
        return

    if thumb_style == "color_spotlight":
        if is_three_panel:
            # 3-Panel layout: keep ONLY the center panel hero couple in vivid full color; top & bottom stay crisp faint pencil lines
            mid_y0 = y0 + th * 0.335
            mid_y1 = y0 + th * 0.665
            feather = max(14.0, th * 0.018)
            in_mid = np.clip((yy - (mid_y0 - feather)) / feather, 0.0, 1.0) * np.clip(((mid_y1 + feather) - yy) / feather, 0.0, 1.0)
            finished_w = in_mid
            dist_out = np.maximum(0.0, np.maximum(mid_y0 - yy, yy - mid_y1))
            nib_x = x0 + tw * 0.68
            nib_y = mid_y1 - th * 0.03
            blend_with_fade(finished_w, dist_out, nib_x, nib_y).save(output_path, format="PNG")
            return

        # Single portrait/scene: illuminate ONLY the central hero subject focus in color, leaving edges clean faint pencil
        roi_c = subject_map[y0 + int(th * 0.15) : y0 + int(th * 0.75), x0 : x0 + tw]
        if roi_c.size > 0:
            py_rel, px_rel = np.unravel_index(int(np.argmax(roi_c)), roi_c.shape)
            peak_x, peak_y = float(x0 + px_rel), float(y0 + int(th * 0.15) + py_rel)
        else:
            peak_x, peak_y = x0 + tw * 0.5, y0 + th * 0.42

        rad = max(170.0, min(tw, th) * 0.34)
        d = np.hypot((xx - peak_x) * 0.90, (yy - peak_y) * 1.02)
        wobble = np.sin(np.arctan2(yy - peak_y, xx - peak_x) * 6.0) * (rad * 0.05)
        finished_w = np.clip((rad + wobble - d) / (rad * 0.28), 0.0, 1.0) * np.clip(hero_zone * 1.3, 0.0, 1.0)
        nib_x = min(float(x0 + tw - 25), peak_x + rad * 0.60)
        nib_y = min(float(y0 + th - 25), peak_y + rad * 0.44)
        blend_with_fade(finished_w, np.maximum(0.0, d - rad), nib_x, nib_y).save(output_path, format="PNG")
        return

    # Default: eyes_wip ("~70% top hero masterpiece softly dissolving into faint pencil construction lines")
    seam_frac = 0.68 if is_three_panel else 0.55
    # Slight upward diagonal right-side tilt matches real artist sketching posture (like Trisha/Vijay reference!)
    tilt_y = (y0 + th * seam_frac) - (xx - (x0 + tw * 0.5)) * 0.14
    wave = np.sin((xx - x0) / max(36.0, tw * 0.11)) * 12.0 + np.cos((xx - x0) / max(18.0, tw * 0.05)) * 6.0
    seam_y = tilt_y + wave
    soft_span = max(48.0, th * 0.11)
    finished_w = np.clip((seam_y - yy) / soft_span, 0.0, 1.0)
    nib_x = x0 + tw * 0.64
    nib_y = float(y0 + th * seam_frac - (tw * 0.14) * 0.14)
    blend_with_fade(finished_w, np.maximum(0.0, yy - seam_y), nib_x, nib_y).save(output_path, format="PNG")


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
    thumbnail_only: bool = False,
    thumb_style: str = "eyes_wip",
    ffmpeg_bin: str = "ffmpeg",
) -> None:
    width, height = ASPECT_DIMS.get(aspect, ASPECT_DIMS["9:16"])

    board_arr, full_ink_mask, ink_arr, color_arr, subject_map, bbox, is_dark_board = load_fitted_layers(
        input_path=input_path, width=width, height=height, fit_mode=fit_mode, surface=surface, pen_hold=pen_hold,
    )
    if thumbnail_only:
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
    curve_ops: List[Tuple[Tuple[float, float], Tuple[float, float], bool]] = []
    prev_tail: Optional[Tuple[float, float]] = None
    for poly in polylines:
        head = poly[0]
        if prev_tail is not None:
            gap = math.hypot(head[0] - prev_tail[0], head[1] - prev_tail[1])
            if gap > 36.0:
                hops = min(8, max(2, int(gap / 120.0)))
                for h in range(hops):
                    u0, u1 = h / hops, (h + 1) / hops
                    curve_ops.append((
                        (prev_tail[0] + (head[0] - prev_tail[0]) * u0, prev_tail[1] + (head[1] - prev_tail[1]) * u0),
                        (prev_tail[0] + (head[0] - prev_tail[0]) * u1, prev_tail[1] + (head[1] - prev_tail[1]) * u1),
                        False,
                    ))
            else:
                curve_ops.append((prev_tail, head, True))
        for k in range(len(poly) - 1):
            curve_ops.append((poly[k], poly[k + 1], True))
        prev_tail = poly[-1]

    if not curve_ops:
        cx, cy = width * 0.5, height * 0.5
        curve_ops = [((cx, cy), (cx + 1.0, cy + 1.0), True)]

    nib_radius = max(7, int(width * 0.0075))

    # 2. Extract diagonal brush swaths for segmented coloring
    brush_ops = build_color_brush_ops(
        color_arr=color_arr, board_arr=board_arr, subject_map=subject_map, bbox=bbox,
        width=width, height=height, aspect=aspect, color_order=color_order, is_dark_board=is_dark_board,
        num_bands=num_bands,
    )

    def draw_tool(img_arr: np.ndarray, nx: float, ny: float) -> Image.Image:
        pil = Image.fromarray(img_arr, mode="RGB")
        if pointer == "plotter":
            return draw_plotter_overlay(pil, nx, ny, width, height)
        if pointer in ("hand", "hand_light", "hand_tan", "hand_dark"):
            variant = "hand_light" if pointer == "hand" else pointer
            return draw_artist_hand_overlay(pil, nx, ny, pointer_variant=variant, surface=surface)
        return pil

    board_f = board_arr.astype(np.float32)
    ink_f = ink_arr.astype(np.float32)
    color_f = color_arr.astype(np.float32)

    # Fast 4-panel trace preview mode (shows real curves + segmented brush reveal)
    if preview_only:
        os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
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
            for p0, p1, down, br in brush_ops[:lim_c]:
                if down:
                    stamp_line_mask(cm, p0, p1, br)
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
    include_audio = audio_style != "mute"
    tmp_wav = tempfile.NamedTemporaryFile(suffix=".wav", delete=False).name if include_audio else None
    tmp_vid = tempfile.NamedTemporaryFile(suffix=".mp4", delete=False).name if include_audio else None
    pipe_target = tmp_vid if include_audio else output_path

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
    final_frame_arr = ink_arr if draw_mode == "lines_only" else color_arr

    try:
        for f_idx in range(total_frames):
            draw_cursor = True
            frame_speed = 0.0

            if f_idx <= outline_end_f:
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
                frame_speed = 0.88 if any_down else 0.22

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
                for op_i in range(prev_brush_op, target_op):
                    p0, p1, down, br = brush_ops[op_i]
                    if down:
                        stamp_line_mask(color_reveal, p0, p1, br)
                prev_brush_op = target_op
                last_idx = max(0, target_op - 1)
                tx, ty = brush_ops[last_idx][1]
                cur_x = cur_x * 0.55 + tx * 0.45
                cur_y = cur_y * 0.55 + ty * 0.45

                ca = color_reveal[:, :, None]
                # Untouched zones stay crisp B&W line art; brushed zones blend directly to rich color!
                frame_arr = np.clip(ink_f * (1.0 - ca) + color_f * ca, 0, 255).astype(np.uint8)
                frame_speed = 0.82

            elif f_idx <= lift_end_f:
                t = (f_idx - color_end_f) / max(1, lift_end_f - color_end_f)
                frame_arr = final_frame_arr
                cur_x = cur_x + (width + 240 - cur_x) * 0.25
                cur_y = cur_y + (height + 240 - cur_y) * 0.25
                frame_speed = max(0.0, 0.28 * (1.0 - t))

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
            out_bytes = draw_tool(frame_arr, cur_x, cur_y).tobytes() if (draw_cursor and pointer != "clean") else frame_arr.tobytes()
            proc.stdin.write(out_bytes)

        proc.stdin.close()
        stderr_out = proc.stderr.read().decode(errors="ignore")
        ret = proc.wait()
        if ret != 0:
            raise RuntimeError(f"FFmpeg video encode failed ({ret}): {stderr_out[-600:]}")

        if include_audio and tmp_wav and tmp_vid:
            synth_pencil_audio_wav(tmp_wav, total_frames / fps, speeds, audio_style)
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
    parser.add_argument("--thumbnail-only", action="store_true")
    parser.add_argument("--thumb-style", choices=["eyes_wip", "diagonal_split", "color_spotlight"], default="eyes_wip")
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
        color_order=args.color_order, pen_hold=args.pen_hold, lines_ratio=args.lines_ratio,
        duration=max(8.0, min(120.0, args.duration)), fps=max(15, min(60, args.fps)),
        audio_style=resolved_audio, preview_only=args.preview_only,
        thumbnail_only=args.thumbnail_only, thumb_style=args.thumb_style, ffmpeg_bin=args.ffmpeg,
    )


if __name__ == "__main__":
    main()
