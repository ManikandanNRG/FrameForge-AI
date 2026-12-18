#!/usr/bin/env python3
"""Cinema Sketch Feature 1 — Flipbook & Desk-Card Stop-Motion Renderer.

Converts any uploaded video segment (or multi-pose sprite grid / frame list) into either:
  1. `desk_cards` (Chammak Challo / #sudipto_arts style): numbered textured paper cards
     with optional "Drawing Card #1" intro + Desk Showcase Grid glide + sequential playback.
  2. `thumb_flip` (Classic Handheld Flipbook style): left binder-clipped stack with
     right thumb hold + realistic upward page-flip motion sweep.

Uses MediaPipe `selfie_segmenter.tflite` (when available) + OpenCV bilateral/edge filters
to isolate the performer/subject onto clean textured drawing paper with flat comic colors,
pencil ink, or colored-pencil look, and muxes synced song audio + procedural paper-flip ASMR.
"""

import argparse
import math
import os
import subprocess
import tempfile
import wave
from typing import List, Optional, Tuple

os.environ.setdefault("MPLCONFIGDIR", os.path.join(tempfile.gettempdir(), "mplconfig_cache"))
os.makedirs(os.environ["MPLCONFIGDIR"], exist_ok=True)

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps

try:
    import mediapipe as mp
    from mediapipe.tasks import python as mp_python
    from mediapipe.tasks.python import vision as mp_vision
    HAS_MEDIAPIPE = True
except Exception:
    HAS_MEDIAPIPE = False

ASPECT_DIMS = {
    "9:16": (1080, 1920),
    "16:9": (1920, 1080),
    "1:1": (1080, 1080),
}

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
SEG_MODEL_PATH = os.path.join(SCRIPT_DIR, "assets", "models", "selfie_segmenter.tflite")
HANDS_DIR = os.path.join(SCRIPT_DIR, "assets", "hands")


class SubjectIsolator:
    """Lazy-loaded MediaPipe SelfieSegmenter for isolating human dancers/subjects onto blank paper."""

    def __init__(self, enabled: bool = True) -> None:
        self.segmenter = None
        if enabled and HAS_MEDIAPIPE and os.path.exists(SEG_MODEL_PATH):
            try:
                options = mp_vision.ImageSegmenterOptions(
                    base_options=mp_python.BaseOptions(model_asset_path=SEG_MODEL_PATH),
                    output_confidence_masks=True,
                )
                self.segmenter = mp_vision.ImageSegmenter.create_from_options(options)
            except Exception:
                self.segmenter = None

    def get_mask(self, rgb_arr: np.ndarray) -> Optional[np.ndarray]:
        if self.segmenter is None:
            return None
        try:
            mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb_arr))
            result = self.segmenter.segment(mp_img)
            if not result.confidence_masks:
                return None
            # Selfie segmenter outputs [background, person] or [person]
            conf = result.confidence_masks[-1].numpy_view()
            if conf.ndim == 3:
                conf = conf[:, :, 0]
            mask = np.clip(conf.astype(np.float32), 0.0, 1.0)
            bin_u8 = ((mask > 0.48).astype(np.uint8)) * 255
            k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
            bin_u8 = cv2.morphologyEx(bin_u8, cv2.MORPH_OPEN, k)
            bin_u8 = cv2.morphologyEx(bin_u8, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))

            # Connected-component cleanup: keep ONLY major human bodies, drop detached noise islands (< 8% area / tiny blobs)
            num_c, lbl_c, stats_c, _ = cv2.connectedComponentsWithStats(bin_u8)
            if num_c <= 1:
                return None
            areas = [int(stats_c[i, cv2.CC_STAT_AREA]) for i in range(1, num_c)]
            max_area = max(areas)
            total_px = float(bin_u8.shape[0] * bin_u8.shape[1])
            # If the largest person shape is < 7.5% of frame, skip cutout (avoids Rorschach blobs on wide overhead shots)
            if max_area < total_px * 0.075:
                return None
            cleaned = np.zeros_like(bin_u8)
            for idx_c in range(1, num_c):
                a = int(stats_c[idx_c, cv2.CC_STAT_AREA])
                if a >= max(max_area * 0.28, int(total_px * 0.05)):
                    cleaned[lbl_c == idx_c] = 255

            fg_frac = float((cleaned > 0).mean())
            if fg_frac < 0.075 or fg_frac > 0.94:
                return None
            soft = cv2.GaussianBlur(cleaned.astype(np.float32) / 255.0, (7, 7), 1.5)
            return np.clip(soft, 0.0, 1.0)
        except Exception:
            return None


def _load_card_font(size: int) -> ImageFont.ImageFont:
    for fname in ("segoesc.ttf", "arialbd.ttf", "arial.ttf"):
        try:
            return ImageFont.truetype(fname, size)
        except Exception:
            continue
    return ImageFont.load_default()


def _crop_bottom_watermark(rgb_arr: np.ndarray, crop_bottom_pct: float) -> np.ndarray:
    if crop_bottom_pct <= 0.0:
        return rgb_arr
    h = rgb_arr.shape[0]
    keep_h = max(32, int(round(h * (1.0 - min(0.28, crop_bottom_pct)))))
    return rgb_arr[:keep_h, :, :]


def _stylize_to_card_art(
    rgb_arr: np.ndarray,
    art_style: str,
    fg_mask: Optional[np.ndarray],
    paper_rgb: Tuple[int, int, int] = (250, 248, 243),
) -> np.ndarray:
    """Converts a video frame or grid cell into unmistakably hand-drawn Flipbook art on textured paper."""
    h, w, _ = rgb_arr.shape

    # Equalize harsh movie studio lighting via gentle CLAHE on luminance + warm shadow lift
    bgr0 = cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2BGR)
    lab = cv2.cvtColor(bgr0, cv2.COLOR_BGR2LAB)
    l_ch, a_ch, b_ch = cv2.split(lab)
    clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(6, 6))
    l_eq = clahe.apply(l_ch)
    # Blend balanced 60% CLAHE + 40% brightness-lifted luma so shadows clear without washing skin out
    l_blend = np.clip(l_eq.astype(np.float32) * 0.55 + np.power(l_ch.astype(np.float32) / 255.0, 0.72) * 255.0 * 0.45, 0, 255).astype(np.uint8)
    rgb_lit = cv2.cvtColor(cv2.cvtColor(cv2.merge([l_blend, a_ch, b_ch]), cv2.COLOR_LAB2BGR), cv2.COLOR_BGR2RGB)

    # Crisp facial & clothing ink linework computed on RAW un-blurred grayscale (preserves eyes, brows, lips, collar!)
    raw_gray = cv2.cvtColor(rgb_lit, cv2.COLOR_RGB2GRAY)
    g_fine = cv2.GaussianBlur(raw_gray.astype(np.float32), (3, 3), 0.65)
    g_broad = cv2.GaussianBlur(raw_gray.astype(np.float32), (7, 7), 1.9)
    local_mean = cv2.blur(raw_gray.astype(np.float32), (11, 11))

    dog_pos = (g_broad - g_fine) > 3.2
    dark_val = (local_mean - raw_gray.astype(np.float32)) > 6.5
    very_dark = raw_gray < 48

    # Smooth edges & remove 1-4px compression specks while preserving all eyes/nose/lips strokes
    raw_ink_u8 = ((dog_pos | dark_val | very_dark).astype(np.uint8)) * 255
    num_l, lbl_l, stats_l, _ = cv2.connectedComponentsWithStats(raw_ink_u8)
    clean_lines = np.zeros_like(raw_ink_u8)
    for lid in range(1, num_l):
        if stats_l[lid, cv2.CC_STAT_AREA] >= 6:
            clean_lines[lbl_l == lid] = 255
    line_dark = cv2.GaussianBlur(clean_lines.astype(np.float32) / 255.0, (3, 3), 0.5)

    # Strong bilateral filter ONLY for color fills (so color fills stay flat & clean like markers/pencil!)
    bgr_lit = cv2.cvtColor(rgb_lit, cv2.COLOR_RGB2BGR)
    smooth = cv2.bilateralFilter(bgr_lit, d=9, sigmaColor=78, sigmaSpace=78)
    smooth = cv2.bilateralFilter(smooth, d=7, sigmaColor=62, sigmaSpace=62)
    smooth_rgb = cv2.cvtColor(smooth, cv2.COLOR_BGR2RGB)

    # Restrict dark lines strictly inside silhouette & draw a crisp hand-inked outer character outline
    if fg_mask is not None:
        fg_bin = (fg_mask > 0.42).astype(np.uint8)
        halo = cv2.dilate(fg_bin, np.ones((7, 7), np.uint8))
        line_dark = line_dark * halo.astype(np.float32)
        outer = cv2.dilate(fg_bin, np.ones((5, 5), np.uint8))
        inner = cv2.erode(fg_bin, np.ones((3, 3), np.uint8))
        rim = np.clip(outer.astype(np.float32) - inner.astype(np.float32), 0.0, 1.0)
        line_dark = np.maximum(line_dark, rim * 0.92)

    paper_arr = np.full((h, w, 3), np.array(paper_rgb, dtype=np.float32), dtype=np.float32)

    if art_style == "pencil_ink":
        # Pure Classic B&W Ink + Diagonal Graphite Shading (white paper + crisp inked face/eyes/hair, zero solid grey blob!)
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        hatch = np.clip(0.5 + 0.5 * np.sin((xx * 0.78 + yy * 0.62) * 0.55), 0.0, 1.0)
        # Only mid-dark areas receive crisp diagonal pencil hatching lines
        tone = np.clip((145.0 - g_fine) / 145.0, 0.0, 0.55) * hatch
        if fg_mask is not None:
            tone = tone * np.clip((fg_mask - 0.2) / 0.6, 0.0, 1.0)
        ink_col = np.array([22.0, 20.0, 22.0], dtype=np.float32)
        out = paper_arr * (1.0 - tone[:, :, None] * 0.55) + ink_col * (tone[:, :, None] * 0.55)
        out = out * (1.0 - line_dark[:, :, None] * 0.94) + ink_col * (line_dark[:, :, None] * 0.94)
        return np.clip(out, 0, 255).astype(np.uint8)

    if art_style == "color_pencil":
        # True Colored-Pencil Sketch: crisp graphite outlines + vivid color laid in bold diagonal paper-tooth strokes!
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        rng_p = np.random.default_rng(13)
        tooth = rng_p.uniform(0.84, 1.16, size=(h, w)).astype(np.float32)
        # Visible bold 38-deg & -52-deg cross-hatch pencil ridges so strokes read clearly at any resolution
        stroke1 = np.clip(0.5 + 0.5 * np.sin((xx * 0.78 + yy * 0.62) * 0.52), 0.0, 1.0)
        stroke2 = np.clip(0.5 + 0.5 * np.sin((xx * 0.62 - yy * 0.78) * 0.44), 0.0, 1.0)
        hatch_mask = np.clip((0.36 + 0.46 * stroke1 + 0.18 * stroke2) * tooth, 0.22, 1.0)

        pil = Image.fromarray(smooth_rgb, mode="RGB")
        pil = ImageEnhance.Color(pil).enhance(1.52)
        pil = ImageEnhance.Brightness(pil).enhance(1.16)
        col_f = np.asarray(pil, dtype=np.float32)
        fill_alpha = hatch_mask[:, :, None]
        if fg_mask is not None:
            fill_alpha = fill_alpha * np.clip((fg_mask - 0.18) / 0.65, 0.0, 1.0)[:, :, None]
        sketched_col = paper_arr * (1.0 - fill_alpha) + col_f * fill_alpha
        ink_col = np.array([28.0, 24.0, 26.0], dtype=np.float32)
        out = sketched_col * (1.0 - line_dark[:, :, None] * 0.90) + ink_col * (line_dark[:, :, None] * 0.90)
        return np.clip(out, 0, 255).astype(np.uint8)

    # Default: "flat_comic" (Chammak Challo Flat Marker / Cel Animation Look: 10 bold flat tones + sharp black ink contours!)
    small_rgb = Image.fromarray(smooth_rgb, mode="RGB").resize(
        (max(64, w // 2), max(64, h // 2)), Image.Resampling.BILINEAR
    )
    flat_pal = small_rgb.quantize(colors=10, method=Image.Quantize.MEDIANCUT).convert("RGB")
    flat_pil = flat_pal.resize((w, h), Image.Resampling.NEAREST)
    flat_pil = ImageEnhance.Color(flat_pil).enhance(1.38)
    flat_pil = ImageEnhance.Brightness(flat_pil).enhance(1.12)
    col_f = np.asarray(flat_pil, dtype=np.float32)

    if fg_mask is not None:
        fg_hard = np.clip((fg_mask - 0.20) / 0.60, 0.0, 1.0)
        col_f = paper_arr * (1.0 - fg_hard[:, :, None]) + col_f * fg_hard[:, :, None]

    ink_col = np.array([18.0, 16.0, 18.0], dtype=np.float32)
    out = col_f * (1.0 - line_dark[:, :, None] * 0.92) + ink_col * (line_dark[:, :, None] * 0.92)
    return np.clip(out, 0, 255).astype(np.uint8)


def _render_desk_backdrop(width: int, height: int) -> np.ndarray:
    """Renders a clean warm sunlit matte artist studio table (smooth, zero periodic stripes)."""
    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
    nx = (xx / max(1.0, width)) - 0.5
    ny = (yy / max(1.0, height)) - 0.5
    dist = np.hypot(nx * 0.92, ny * 0.72)

    spot = np.clip(1.02 - dist * 0.42, 0.68, 1.04)
    rng = np.random.default_rng(17)
    fine_noise = rng.integers(-3, 4, size=(height, width), dtype=np.int16).astype(np.float32)
    # Soft diagonal directional studio light sweep (non-repeating smooth light)
    sweep = ((nx * 0.5 + ny * 0.35) * -10.0)

    r = np.clip(218.0 * spot + sweep + fine_noise, 130, 232)
    g = np.clip(206.0 * spot + sweep + fine_noise, 122, 220)
    b = np.clip(190.0 * spot + sweep + fine_noise, 112, 205)
    return np.stack([r, g, b], axis=2).astype(np.uint8)


def _render_card_template(
    card_w: int,
    card_h: int,
    paper_rgb: Tuple[int, int, int] = (249, 248, 244),
) -> Image.Image:
    """Creates a realistic paper card with fine cotton grain."""
    rng = np.random.default_rng(7)
    grain = rng.integers(-3, 4, size=(card_h, card_w, 1), dtype=np.int16)
    arr = np.clip(np.array(paper_rgb, dtype=np.int16)[None, None, :] + grain, 232, 255).astype(np.uint8)
    return Image.fromarray(arr, mode="RGB")


def _compose_desk_card_frame(
    backdrop_pil: Image.Image,
    art_rgb: np.ndarray,
    card_idx: int,
    total_w: int,
    total_h: int,
    font_num: ImageFont.ImageFont,
    seed: int,
) -> Image.Image:
    """Places numbered hand-drawn paper card cleanly onto matte studio desk with soft shadow & micro-jitter."""
    rng = np.random.default_rng(seed)
    canvas = backdrop_pil.copy().convert("RGBA")

    card_w = int(round(total_w * 0.72))
    card_h = int(round(total_h * 0.76))

    # Crisp paper card + subtle soft outer margin fade so tight crops never form square border boxes
    card = _render_card_template(card_w, card_h)
    raw_pil = Image.fromarray(art_rgb, mode="RGB")
    art_pil = ImageOps.contain(raw_pil, (card_w - 56, card_h - 102), method=Image.Resampling.LANCZOS)
    ax = (card_w - art_pil.width) // 2
    ay = max(50, (card_h - art_pil.height) // 2 + 8)
    # Gentle 6px edge feather to blend cropped card borders cleanly into cotton card paper
    aw, ah = art_pil.size
    a_mask = Image.new("L", (aw, ah), 255)
    mdr = ImageDraw.Draw(a_mask)
    for b in range(6):
        alpha_v = int(255 * ((b + 1) / 7.0))
        mdr.rectangle((b, b, aw - 1 - b, ah - 1 - b), outline=alpha_v)
    card.paste(art_pil, (ax, ay), a_mask)

    # Crisp handwritten-style card number top-right + subtle bottom registration mark (like flipbook cards)
    dr = ImageDraw.Draw(card)
    label = str(card_idx + 1)
    dr.text((card_w - 64, 20), label, fill=(75, 78, 86), font=font_num)
    dr.line([(card_w - 30, card_h - 16), (card_w - 14, card_h - 16), (card_w - 14, card_h - 32)], fill=(120, 122, 128), width=2)

    # Very subtle micro-tilt/offset mimics photographed real hand-placed cards cleanly without dizzying shake
    angle = float(rng.uniform(-0.45, 0.45))
    jx = int(round(rng.uniform(-2.0, 2.0)))
    jy = int(round(rng.uniform(-2.0, 2.0)))

    # Stacked physical paper card edges underneath (4 layered card edges along bottom-right)
    pad_s = 34
    stack_layer = Image.new("RGBA", (card_w + pad_s * 2, card_h + pad_s * 2), (0, 0, 0, 0))
    st_dr = ImageDraw.Draw(stack_layer)
    for step_k in range(4, 0, -1):
        off = step_k * 3
        tone = 234 - step_k * 6
        st_dr.rounded_rectangle(
            (pad_s + off, pad_s + off, pad_s + card_w + off, pad_s + card_h + off),
            radius=4,
            fill=(tone, tone - 3, tone - 7, 255),
            outline=(180, 174, 166, 255),
            width=1,
        )

    shadow = Image.new("RGBA", (card_w + pad_s * 2, card_h + pad_s * 2), (0, 0, 0, 0))
    sdr = ImageDraw.Draw(shadow)
    sdr.rounded_rectangle((pad_s + 14, pad_s + 18, pad_s + card_w + 14, pad_s + card_h + 18), radius=6, fill=(32, 24, 18, 98))
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=10)).rotate(angle, expand=True, resample=Image.Resampling.BILINEAR)

    rot_stack = stack_layer.rotate(angle, expand=True, resample=Image.Resampling.BICUBIC)
    rot_card = card.convert("RGBA").rotate(angle, expand=True, resample=Image.Resampling.BICUBIC)
    cx = (total_w - rot_card.width) // 2 + jx
    cy = (total_h - rot_card.height) // 2 + jy
    canvas.alpha_composite(shadow, dest=((total_w - shadow.width) // 2 + jx, (total_h - shadow.height) // 2 + jy))
    canvas.alpha_composite(rot_stack, dest=((total_w - rot_stack.width) // 2 + jx, (total_h - rot_stack.height) // 2 + jy))
    canvas.alpha_composite(rot_card, dest=(cx, cy))
    return canvas.convert("RGB")


def _compose_thumb_flip_frame(
    backdrop_pil: Image.Image,
    art_rgb: np.ndarray,
    next_art_rgb: Optional[np.ndarray],
    is_flipping: bool,
    total_w: int,
    total_h: int,
) -> Image.Image:
    """Places drawing onto a left binder-clipped paper pad with layered stack edges & thumb flip blur."""
    canvas = backdrop_pil.copy().convert("RGBA")
    # Auto-size flipbook pad cleanly to source aspect so tall/square drawings fill the sheet generously
    src_h, src_w = art_rgb.shape[:2]
    is_tall_src = src_h > src_w * 1.15
    pad_w = int(round(total_w * (0.76 if is_tall_src else 0.86)))
    pad_h = int(round(total_h * (0.68 if is_tall_src else 0.50)))
    px = (total_w - pad_w) // 2
    py = (total_h - pad_h) // 2

    # Bottom paper stack thickness edge (10 stacked sheet ridges)
    dr_bg = ImageDraw.Draw(canvas)
    for k in range(10, 0, -1):
        shade = 205 + k * 4
        dr_bg.rounded_rectangle(
            (px + 2, py + pad_h - 4 + k * 2, px + pad_w + k, py + pad_h + k * 2),
            radius=4,
            fill=(shade, shade - 2, shade - 6, 255),
        )

    card = _render_card_template(pad_w, pad_h, paper_rgb=(251, 250, 246))
    art_pil = ImageOps.contain(Image.fromarray(art_rgb, mode="RGB"), (pad_w - 92, pad_h - 36), method=Image.Resampling.LANCZOS)
    ax = max(56, (pad_w - art_pil.width) // 2)
    ay = (pad_h - art_pil.height) // 2
    card.paste(art_pil, (ax, ay))

    if is_flipping and next_art_rgb is not None:
        # Realistic curved upward page-flip motion blur sweep
        next_card = _render_card_template(pad_w, pad_h, paper_rgb=(251, 250, 246))
        np_im = ImageOps.contain(Image.fromarray(next_art_rgb, mode="RGB"), (pad_w - 92, pad_h - 36), method=Image.Resampling.LANCZOS)
        next_card.paste(np_im, (max(56, (pad_w - np_im.width) // 2), (pad_h - np_im.height) // 2))
        blended = Image.blend(card, next_card, 0.52)
        card = blended.filter(ImageFilter.BoxBlur(radius=2.2))

    # Drop shadow + pad paste
    sh = Image.new("RGBA", (pad_w + 30, pad_h + 44), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((14, 18, 14 + pad_w, 28 + pad_h), radius=6, fill=(20, 22, 28, 95))
    sh = sh.filter(ImageFilter.GaussianBlur(radius=8))
    canvas.alpha_composite(sh, dest=(px - 10, py - 10))
    canvas.alpha_composite(card.convert("RGBA"), dest=(px, py))

    # Left metal binder clip + realistic soft-shaded right thumb grip holding the stack
    ov = ImageDraw.Draw(canvas)
    ov.rounded_rectangle((px - 16, py + pad_h // 2 - 56, px + 26, py + pad_h // 2 + 56), radius=8, fill=(28, 30, 36, 255), outline=(65, 68, 76, 255), width=2)
    thumb_box = (px + pad_w - 36, py + pad_h // 2 - 26, px + pad_w + 46, py + pad_h // 2 + 26)
    ov.rounded_rectangle(thumb_box, radius=24, fill=(214, 162, 128, 255), outline=(168, 114, 84, 255), width=2)
    ov.rounded_rectangle((px + pad_w - 28, py + pad_h // 2 - 14, px + pad_w - 2, py + pad_h // 2 + 14), radius=9, fill=(238, 200, 176, 240))
    return canvas.convert("RGB")


def _stream_desk_intro(
    proc_stdin,
    cards_art: List[np.ndarray],
    card1_raw: np.ndarray,
    card1_mask: Optional[np.ndarray],
    backdrop_pil: Image.Image,
    font_num: ImageFont.ImageFont,
    total_w: int,
    total_h: int,
    fps: int,
    n_cards: int,
) -> float:
    """Streams real Ink Line Sketch -> Color Paint reveal on Card #1 + laid-out Desk Card Showcase glide."""
    c1_art = cards_art[0]
    blank_paper = np.full(c1_art.shape, np.array([250, 248, 243], dtype=np.uint8), dtype=np.uint8)
    ink_only_art = _stylize_to_card_art(card1_raw, "pencil_ink", card1_mask)

    blank_card = _compose_desk_card_frame(backdrop_pil, blank_paper, 0, total_w, total_h, font_num, seed=1)
    ink_card = _compose_desk_card_frame(backdrop_pil, ink_only_art, 0, total_w, total_h, font_num, seed=1)
    color_card = _compose_desk_card_frame(backdrop_pil, c1_art, 0, total_w, total_h, font_num, seed=1)

    pencil_pil = None
    for p_name in ("feather_pen.png", "hand_tan.png"):
        hp = os.path.join(HANDS_DIR, p_name)
        if os.path.exists(hp):
            pencil_pil = Image.open(hp).convert("RGBA")
            pw = max(140, int(total_w * 0.32))
            pencil_pil = pencil_pil.resize((pw, int(pw * pencil_pil.height / max(1, pencil_pil.width))), Image.Resampling.LANCZOS)
            break

    intro_a_frames = int(round(2.1 * fps))
    b_arr = np.asarray(blank_card, dtype=np.float32)
    i_arr = np.asarray(ink_card, dtype=np.float32)
    c_arr = np.asarray(color_card, dtype=np.float32)
    yy, xx = np.mgrid[0:total_h, 0:total_w]

    for f in range(intro_a_frames):
        u = f / max(1.0, intro_a_frames - 1.0)
        if u < 0.55:
            # Stage 1: Sketch black ink contours top-to-bottom on blank white card
            lu = u / 0.55
            y_cut = total_h * (0.14 + 0.74 * lu)
            m = np.clip((y_cut - yy) / 42.0, 0.0, 1.0)[:, :, None]
            comp = np.clip(b_arr * (1.0 - m) + i_arr * m, 0, 255).astype(np.uint8)
            nx = int(total_w * 0.50 + math.sin(lu * 18.0) * total_w * 0.14)
            ny = int(y_cut)
        else:
            # Stage 2: Color marker washes swiftly over the sketched ink outlines
            cu = (u - 0.55) / 0.45
            y_cut = total_h * (0.14 + 0.76 * min(1.0, cu * 1.15))
            m = np.clip((y_cut - yy) / 52.0, 0.0, 1.0)[:, :, None]
            comp = np.clip(i_arr * (1.0 - m) + c_arr * m, 0, 255).astype(np.uint8)
            nx = int(total_w * 0.50 + math.cos(cu * 14.0) * total_w * 0.13)
            ny = int(y_cut)

        frame = Image.fromarray(comp, mode="RGB").convert("RGBA")
        if pencil_pil is not None and u < 0.92:
            frame.alpha_composite(pencil_pil, dest=(nx - pencil_pil.width // 6, ny - pencil_pil.height + 24))
        dr = ImageDraw.Draw(frame)
        pill = f"CARD 1 / {n_cards}"
        dr.rounded_rectangle((total_w // 2 - 115, 58, total_w // 2 + 115, 108), radius=24, fill=(15, 23, 42, 200))
        dr.text((total_w // 2 - 68, 70), pill, fill=(255, 255, 255, 255), font=_load_card_font(24))
        proc_stdin.write(frame.convert("RGB").tobytes())

    # Phase B (1.8s): Desk Grid Pan showcasing 9 laid-out numbered cards (just like Chammak Challo 5-12s!)
    grid_samples = [cards_art[int(i * (n_cards - 1) / 8)] if n_cards > 1 else cards_art[0] for i in range(9)]
    sample_indices = [int(i * (n_cards - 1) / 8) if n_cards > 1 else 0 for i in range(9)]
    gw, gh = int(total_w * 1.35), int(total_h * 1.35)
    big_desk = backdrop_pil.resize((gw, gh), Image.Resampling.BILINEAR).convert("RGBA")
    tw, th = int(gw * 0.28), int(gh * 0.28)
    for idx_g, art_g in enumerate(grid_samples):
        r, c = divmod(idx_g, 3)
        card = _render_card_template(tw, th)
        ap = ImageOps.contain(Image.fromarray(art_g, mode="RGB"), (tw - 20, th - 40), method=Image.Resampling.BILINEAR)
        card.paste(ap, ((tw - ap.width) // 2, (th - ap.height) // 2 + 8))
        ImageDraw.Draw(card).text((tw - 42, 10), str(sample_indices[idx_g] + 1), fill=(70, 72, 80), font=_load_card_font(20))
        px = int(gw * 0.06 + c * (tw + gw * 0.03))
        py = int(gh * 0.06 + r * (th + gh * 0.03))
        big_desk.alpha_composite(card.convert("RGBA"), dest=(px, py))

    intro_b_frames = int(round(1.8 * fps))
    big_rgb = big_desk.convert("RGB")
    max_ox = max(1, gw - total_w)
    max_oy = max(1, gh - total_h)
    for f in range(intro_b_frames):
        u = f / max(1.0, intro_b_frames - 1.0)
        ox = int(round(u * max_ox))
        oy = int(round((1.0 - u) * max_oy * 0.65))
        crop = big_rgb.crop((ox, oy, ox + total_w, oy + total_h))
        proc_stdin.write(crop.tobytes())

    return (intro_a_frames + intro_b_frames) / float(fps)


def _synth_flip_asmr_wav(wav_path: str, duration: float, flip_times: List[float], intro_dur: float) -> None:
    """Synthesizes warm crisp paper-flip flutter transients matching actual flip timestamps."""
    sr = 44100
    n_samples = max(sr, int(round(duration * sr)))
    buf = np.zeros(n_samples, dtype=np.float32)
    rng = np.random.default_rng(31)

    for ft in flip_times:
        pos = int(round((intro_dur + ft) * sr))
        tick_len = int(0.032 * sr)
        if pos >= n_samples - tick_len:
            continue
        t = np.linspace(0.0, 1.0, tick_len, dtype=np.float32)
        noise = rng.normal(0.0, 1.0, tick_len).astype(np.float32)
        # Soft paper crisp flick (rapid bandpass transient)
        env = np.sin(np.pi * t) * np.exp(-3.8 * t)
        flick = (noise * 0.55 + np.roll(noise, 1) * 0.45) * env * 0.22
        buf[pos : pos + tick_len] += flick

    peak = float(np.abs(buf).max())
    if peak > 0.75:
        buf = buf * (0.75 / peak)
    pcm = np.clip(buf * 32767.0, -32768, 32767).astype(np.int16)
    stereo = np.stack([pcm, pcm], axis=1)
    with wave.open(wav_path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(stereo.tobytes())


def extract_cards_from_video(
    ffmpeg_bin: str,
    video_path: str,
    start_sec: float,
    end_sec: float,
    flip_fps: float,
    max_cards: int = 300,
) -> Tuple[List[np.ndarray], Optional[str]]:
    """Extracts evenly paced source RGB frames from video clip + clipped WAV audio segment."""
    tmp_dir = tempfile.mkdtemp(prefix="flipbook_src_")
    span = max(2.0, end_sec - start_sec)
    target_n = min(max_cards, max(8, int(round(span * flip_fps))))
    eff_fps = target_n / span

    subprocess.run(
        [
            ffmpeg_bin, "-y", "-v", "error",
            "-ss", f"{start_sec:.3f}",
            "-t", f"{span:.3f}",
            "-i", video_path,
            "-vf", f"fps={eff_fps:.4f},scale=720:-2",
            os.path.join(tmp_dir, "card_%04d.png"),
        ],
        check=True,
    )

    audio_wav = os.path.join(tmp_dir, "clip_audio.wav")
    aud_res = subprocess.run(
        [
            ffmpeg_bin, "-y", "-v", "error",
            "-ss", f"{start_sec:.3f}",
            "-t", f"{max(span + 5.0, 20.0):.3f}",
            "-i", video_path,
            "-vn", "-ac", "2", "-ar", "44100",
            audio_wav,
        ],
        capture_output=True,
    )
    has_audio = aud_res.returncode == 0 and os.path.exists(audio_wav) and os.path.getsize(audio_wav) > 2048

    files = sorted(f for f in os.listdir(tmp_dir) if f.endswith(".png"))
    frames: List[np.ndarray] = []
    for fn in files[:max_cards]:
        im = Image.open(os.path.join(tmp_dir, fn)).convert("RGB")
        frames.append(np.asarray(im, dtype=np.uint8))

    return frames, (audio_wav if has_audio else None)


def slice_grid_into_cards(grid_path: str, cols: int, rows: int) -> List[np.ndarray]:
    """Slices a ChatGPT/AI multi-pose sprite sheet (e.g. 3x2 or 4x2) into sequential flipbook cards."""
    im = ImageOps.exif_transpose(Image.open(grid_path)).convert("RGB")
    gw, gh = im.size
    cw = max(16, gw // max(1, cols))
    ch = max(16, gh // max(1, rows))
    cards: List[np.ndarray] = []
    for r in range(rows):
        for c in range(cols):
            # 3% inner margin removes grid borders cleanly
            mx, my = max(2, int(cw * 0.03)), max(2, int(ch * 0.03))
            box = (c * cw + mx, r * ch + my, (c + 1) * cw - mx, (r + 1) * ch - my)
            cards.append(np.asarray(im.crop(box), dtype=np.uint8))
    return cards


def render_flipbook_video(
    output_path: str,
    input_video: Optional[str] = None,
    input_grid: Optional[str] = None,
    grid_cols: int = 3,
    grid_rows: int = 2,
    start_sec: float = 0.0,
    end_sec: float = 12.0,
    flip_fps: float = 8.0,
    flip_style: str = "desk_cards",
    art_style: str = "flat_comic",
    aspect: str = "9:16",
    isolate_subject: bool = True,
    include_intro: bool = True,
    crop_bottom_pct: float = 0.08,
    audio_mode: str = "song_and_flip",
    custom_audio: Optional[str] = None,
    output_fps: int = 30,
    preview_only: bool = False,
    ffmpeg_bin: str = "ffmpeg",
) -> None:
    width, height = ASPECT_DIMS.get(aspect, ASPECT_DIMS["9:16"])

    extracted_wav: Optional[str] = None
    if preview_only and input_video:
        # Fast preview: sample ONLY 4 evenly spaced keyframes across [start_sec..end_sec] in ~2s
        tmp_prev = tempfile.mkdtemp(prefix="flipbook_prev_")
        span = max(2.0, end_sec - start_sec)
        raw_frames = []
        for k in range(4):
            ts = start_sec + (span - 0.3) * (k / 3.0)
            p_png = os.path.join(tmp_prev, f"p_{k}.png")
            subprocess.run(
                [ffmpeg_bin, "-y", "-v", "error", "-ss", f"{ts:.3f}", "-i", input_video, "-frames:v", "1", "-vf", "scale=720:-2", p_png],
                check=True,
            )
            if os.path.exists(p_png):
                raw_frames.append(np.asarray(Image.open(p_png).convert("RGB"), dtype=np.uint8))
    elif input_video:
        raw_frames, extracted_wav = extract_cards_from_video(
            ffmpeg_bin=ffmpeg_bin,
            video_path=input_video,
            start_sec=max(0.0, start_sec),
            end_sec=max(start_sec + 2.0, end_sec),
            flip_fps=max(3.0, min(15.0, flip_fps)),
        )
    elif input_grid:
        raw_frames = slice_grid_into_cards(input_grid, grid_cols, grid_rows)
    else:
        raise ValueError("Provide either --input-video or --input-grid")

    if not raw_frames:
        raise ValueError("No source frames available to build flipbook")

    isolator = SubjectIsolator(enabled=isolate_subject)
    cropped_frames: List[np.ndarray] = [_crop_bottom_watermark(r, crop_bottom_pct) for r in raw_frames]
    masks: List[Optional[np.ndarray]] = [
        (isolator.get_mask(cr) if isolate_subject else None) for cr in cropped_frames
    ]
    cards_art: List[np.ndarray] = [
        _stylize_to_card_art(cr, art_style, mk) for cr, mk in zip(cropped_frames, masks)
    ]

    backdrop_pil = Image.fromarray(_render_desk_backdrop(width, height), mode="RGB")
    font_num = _load_card_font(28)

    if preview_only:
        # Fast 4-card contact preview sheet showing converted desk/flipbook pages
        n = len(cards_art)
        idxs = [int(i * (n - 1) / 3) if n > 1 else 0 for i in range(4)]
        th = 460
        tw = max(200, int(round(th * (width / height))))
        sheet = Image.new("RGB", (tw * 4 + 30, th + 20), (241, 245, 249))
        for k, c_idx in enumerate(idxs):
            if flip_style == "thumb_flip":
                nxt = cards_art[min(n - 1, c_idx + 1)]
                fr = _compose_thumb_flip_frame(backdrop_pil, cards_art[c_idx], nxt, k == 1, width, height)
            else:
                fr = _compose_desk_card_frame(backdrop_pil, cards_art[c_idx], c_idx, width, height, font_num, seed=50 + k)
            sheet.paste(fr.resize((tw, th), Image.Resampling.LANCZOS), (6 + k * (tw + 6), 10))
        os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
        sheet.save(output_path, format="PNG")
        return

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    tmp_vid = tempfile.NamedTemporaryFile(suffix=".mp4", delete=False).name
    tmp_flip_wav = tempfile.NamedTemporaryFile(suffix=".wav", delete=False).name

    try:
        encode_cmd = [
            ffmpeg_bin, "-y",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{width}x{height}", "-r", str(output_fps), "-i", "pipe:0",
            "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
            tmp_vid,
        ]
        proc = subprocess.Popen(encode_cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
        assert proc.stdin is not None

        intro_dur = 0.0
        if include_intro and flip_style == "desk_cards":
            intro_dur = _stream_desk_intro(
                proc_stdin=proc.stdin,
                cards_art=cards_art,
                card1_raw=cropped_frames[0],
                card1_mask=masks[0],
                backdrop_pil=backdrop_pil,
                font_num=font_num,
                total_w=width,
                total_h=height,
                fps=output_fps,
                n_cards=len(cards_art),
            )

        # Render flipbook sequence cleanly synced to exact Trim duration (no fractional rounding drift!)
        n_cards = len(cards_art)
        repeat_cycles = 3 if (input_grid and n_cards <= 12) else 1
        total_steps = n_cards * repeat_cycles
        target_flip_sec = (
            max(2.0, end_sec - start_sec)
            if input_video
            else max(3.0, total_steps / max(2.0, flip_fps))
        )
        target_flip_frames = max(total_steps, int(round(target_flip_sec * output_fps)))
        flip_times: List[float] = []
        flip_frames = 0
        prev_end_f = 0

        for step_idx in range(total_steps):
            c_idx = step_idx % n_cards
            art = cards_art[c_idx]
            nxt_art = cards_art[(c_idx + 1) % n_cards]
            end_f = max(prev_end_f + 1, int(round(((step_idx + 1) * target_flip_frames) / total_steps)))
            step_count = end_f - prev_end_f
            prev_end_f = end_f

            flip_times.append(flip_frames / float(output_fps))
            if flip_style == "thumb_flip":
                base_fr = _compose_thumb_flip_frame(backdrop_pil, art, nxt_art, False, width, height)
                blur_fr = _compose_thumb_flip_frame(backdrop_pil, art, nxt_art, True, width, height)
                for step_f in range(step_count):
                    out = blur_fr if (step_f == step_count - 1 and step_count >= 2) else base_fr
                    proc.stdin.write(out.tobytes())
                    flip_frames += 1
            else:
                card_fr = _compose_desk_card_frame(backdrop_pil, art, c_idx, width, height, font_num, seed=200 + c_idx)
                out_bytes = card_fr.tobytes()
                for _step_f in range(step_count):
                    proc.stdin.write(out_bytes)
                    flip_frames += 1

        # Clean 1.0s final card hold
        last_fr = (
            _compose_thumb_flip_frame(backdrop_pil, cards_art[-1], None, False, width, height)
            if flip_style == "thumb_flip"
            else _compose_desk_card_frame(backdrop_pil, cards_art[-1], n_cards - 1, width, height, font_num, seed=999)
        )
        hold_bytes = last_fr.tobytes()
        for _ in range(output_fps):
            proc.stdin.write(hold_bytes)
            flip_frames += 1

        proc.stdin.close()
        stderr_out = proc.stderr.read().decode(errors="ignore")
        ret = proc.wait()
        if ret != 0:
            raise RuntimeError(f"FFmpeg flipbook encode failed ({ret}): {stderr_out[-500:]}")

        total_dur = intro_dur + flip_frames / float(output_fps)
        _synth_flip_asmr_wav(tmp_flip_wav, total_dur, flip_times, intro_dur)

        song_source = (
            custom_audio
            if (custom_audio and os.path.exists(custom_audio))
            else extracted_wav
        )

        if audio_mode == "mute":
            os.replace(tmp_vid, output_path)
            tmp_vid = None
        elif audio_mode in ("song_and_flip", "song_only", "custom_audio") and song_source and os.path.exists(song_source):
            fade_st = max(0.0, total_dur - 1.0)
            if audio_mode == "song_and_flip":
                mux_cmd = [
                    ffmpeg_bin, "-y",
                    "-i", tmp_vid,
                    "-stream_loop", "-1", "-i", song_source,
                    "-i", tmp_flip_wav,
                    "-filter_complex",
                    f"[1:a]atrim=0:{total_dur:.3f},asetpts=PTS-STARTPTS,volume=0.88,afade=t=out:st={fade_st:.3f}:d=1.0[s];[2:a]volume=0.65[f];[s][f]amix=inputs=2:duration=first:normalize=0[aout]",
                    "-map", "0:v:0", "-map", "[aout]",
                    "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart",
                    output_path,
                ]
            else:
                mux_cmd = [
                    ffmpeg_bin, "-y",
                    "-i", tmp_vid,
                    "-stream_loop", "-1", "-i", song_source,
                    "-map", "0:v:0", "-map", "1:a:0",
                    "-af", f"atrim=0:{total_dur:.3f},afade=t=in:st=0:d=0.25,afade=t=out:st={fade_st:.3f}:d=1.0",
                    "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart",
                    output_path,
                ]
            res = subprocess.run(mux_cmd, capture_output=True, text=True)
            if res.returncode != 0:
                raise RuntimeError(f"FFmpeg audio mux failed: {res.stderr[-500:]}")
        else:
            # Paper ASMR fallback
            res = subprocess.run(
                [
                    ffmpeg_bin, "-y", "-i", tmp_vid, "-i", tmp_flip_wav,
                    "-map", "0:v:0", "-map", "1:a:0",
                    "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart",
                    output_path,
                ],
                capture_output=True, text=True,
            )
            if res.returncode != 0:
                raise RuntimeError(f"FFmpeg flip ASMR mux failed: {res.stderr[-500:]}")
    finally:
        for p in (tmp_vid, tmp_flip_wav):
            if p and os.path.exists(p):
                os.unlink(p)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input-video", default=None)
    parser.add_argument("--input-grid", default=None)
    parser.add_argument("--output", required=True)
    parser.add_argument("--grid-cols", type=int, default=3)
    parser.add_argument("--grid-rows", type=int, default=2)
    parser.add_argument("--start-sec", type=float, default=0.0)
    parser.add_argument("--end-sec", type=float, default=12.0)
    parser.add_argument("--flip-fps", type=float, default=8.0)
    parser.add_argument("--flip-style", choices=["desk_cards", "thumb_flip"], default="desk_cards")
    parser.add_argument("--art-style", choices=["flat_comic", "pencil_ink", "color_pencil"], default="flat_comic")
    parser.add_argument("--aspect", choices=["9:16", "16:9", "1:1"], default="9:16")
    parser.add_argument("--isolate-subject", choices=["0", "1"], default="1")
    parser.add_argument("--include-intro", choices=["0", "1"], default="1")
    parser.add_argument("--crop-bottom", type=float, default=0.08)
    parser.add_argument("--audio-mode", choices=["song_and_flip", "song_only", "paper_asmr", "custom_audio", "mute"], default="song_and_flip")
    parser.add_argument("--custom-audio", default=None)
    parser.add_argument("--preview-only", action="store_true")
    parser.add_argument("--ffmpeg", default="ffmpeg")
    args = parser.parse_args()

    render_flipbook_video(
        output_path=args.output,
        input_video=args.input_video,
        input_grid=args.input_grid,
        grid_cols=args.grid_cols,
        grid_rows=args.grid_rows,
        start_sec=args.start_sec,
        end_sec=args.end_sec,
        flip_fps=args.flip_fps,
        flip_style=args.flip_style,
        art_style=args.art_style,
        aspect=args.aspect,
        isolate_subject=(args.isolate_subject == "1"),
        include_intro=(args.include_intro == "1"),
        crop_bottom_pct=max(0.0, min(0.28, args.crop_bottom)),
        audio_mode=args.audio_mode,
        custom_audio=args.custom_audio,
        preview_only=args.preview_only,
        ffmpeg_bin=args.ffmpeg,
    )


if __name__ == "__main__":
    main()
