#!/usr/bin/env python3
"""Builds a 9:16 (or 16:9 / 1:1) overlapping diagonal-brush Story Collage Poster
AND a numbered 2x2 / 1x3 AI Reference Sheet from 3–4 extracted song-video keyframes.

Supports zero-cost local painterly / oil-paint & doodle-ink stylization plus optional
bottom-edge watermark trimming so low-res status MP4 clips still yield clean collages
or accurate ChatGPT / Gemini reference sheets.
"""

import argparse
import math
import os
from typing import List, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps

ASPECT_DIMS = {
    "9:16": (1080, 1920),
    "16:9": (1920, 1080),
    "1:1": (1080, 1080),
}


def _stylize_frame(im: Image.Image, mode: str, crop_bottom_pct: float) -> Image.Image:
    im = ImageOps.exif_transpose(im).convert("RGB")
    w, h = im.size
    if crop_bottom_pct > 0.0:
        keep_h = max(32, int(round(h * (1.0 - min(0.28, crop_bottom_pct)))))
        im = im.crop((0, 0, w, keep_h))

    # Gentle shadow lift only for genuinely dark frames so sunlit/warm faces never clip
    stat_arr = np.asarray(im, dtype=np.float32)
    mean_luma = float((0.299 * stat_arr[:, :, 0] + 0.587 * stat_arr[:, :, 1] + 0.114 * stat_arr[:, :, 2]).mean())
    if mean_luma < 85.0:
        lifted = np.power(np.clip(stat_arr / 255.0, 0.0, 1.0), 0.82) * 255.0
        im = Image.fromarray(np.clip(lifted, 0, 255).astype(np.uint8), mode="RGB")

    if mode == "clean_photo":
        out = ImageEnhance.Contrast(im).enhance(1.06)
        out = ImageEnhance.Color(out).enhance(1.12)
        return out.filter(ImageFilter.UnsharpMask(radius=1.4, percent=115, threshold=2))

    # Work at high normalized scale so filters smooth compression blocks instead of losing facial features
    tw = 960
    th = max(64, int(round(im.height * (tw / max(1, im.width)))))
    hi = im.resize((tw, th), Image.Resampling.LANCZOS)

    if mode == "doodle_ink":
        # Smooth color blocks + crisp dark ink contours for clean cartoon/sticker doodle feel
        smooth = hi.filter(ImageFilter.MedianFilter(size=3)).filter(ImageFilter.SMOOTH_MORE)
        flat = smooth.quantize(colors=24, method=Image.Quantize.MEDIANCUT).convert("RGB")
        flat = ImageEnhance.Color(flat).enhance(1.26)
        flat = ImageEnhance.Brightness(flat).enhance(1.06)

        gray = np.asarray(ImageOps.grayscale(hi.filter(ImageFilter.GaussianBlur(radius=0.9))), dtype=np.float32)
        gx = np.abs(np.diff(gray, axis=1, prepend=gray[:, :1]))
        gy = np.abs(np.diff(gray, axis=0, prepend=gray[:1, :]))
        edge = np.hypot(gx, gy)
        ink = np.clip((edge - 14.0) / 16.0, 0.0, 1.0)
        arr = np.asarray(flat, dtype=np.float32)
        ink_col = np.array([26.0, 22.0, 24.0], dtype=np.float32)
        blended = arr * (1.0 - ink[:, :, None] * 0.72) + ink_col * (ink[:, :, None] * 0.72)
        return Image.fromarray(np.clip(blended, 0, 255).astype(np.uint8), mode="RGB")

    # Default: "oil_paint" — luminous painterly illustration keeping clean facial highlights (zero muddy posterize)
    painterly = hi.filter(ImageFilter.MedianFilter(size=3)).filter(ImageFilter.SMOOTH)
    p_arr = np.asarray(painterly, dtype=np.float32) * 0.62 + np.asarray(hi, dtype=np.float32) * 0.38
    out = Image.fromarray(np.clip(p_arr, 0, 255).astype(np.uint8), mode="RGB")
    out = ImageEnhance.Brightness(out).enhance(1.05)
    out = ImageEnhance.Color(out).enhance(1.22)
    out = ImageEnhance.Contrast(out).enhance(1.06)
    out = out.filter(ImageFilter.UnsharpMask(radius=1.5, percent=105, threshold=2))
    return out


def _fit_cover_region(im: Image.Image, target_w: int, target_h: int, focus_y: float = 0.42) -> Image.Image:
    iw, ih = im.size
    # Use a gentle blend of cover and centered subject framing so portraits never zoom into just forehead/hair
    scale = max(target_w / max(1, iw), target_h / max(1, ih))
    nw = max(target_w, int(round(iw * scale)))
    nh = max(target_h, int(round(ih * scale)))
    resized = im.resize((nw, nh), Image.Resampling.LANCZOS)
    x0 = max(0, (nw - target_w) // 2)
    max_y = max(0, nh - target_h)
    y0 = max(0, min(max_y, int(round(max_y * focus_y))))
    return resized.crop((x0, y0, x0 + target_w, y0 + target_h))


def _make_diagonal_bristle_mask(
    w: int,
    h: int,
    seed: int,
    tilt_deg: float = -28.0,
    soften_top: bool = True,
    soften_bot: bool = True,
    soften_left: bool = True,
    soften_right: bool = True,
) -> np.ndarray:
    """Generates a dreamy soft rounded-vignette watercolor wash mask (zero harsh sawtooth edges)."""
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    rad = math.radians(tilt_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    # Softly tilted super-ellipse distance so edges wrap naturally around faces without slicing eyes
    nx = (xx - w * 0.5) / max(1.0, w * 0.44)
    ny = (yy - h * 0.48) / max(1.0, h * 0.43)
    rx = nx * ca + ny * sa * 0.25
    ry = -nx * sa * 0.25 + ny * ca
    ellip = np.sqrt((np.abs(rx) ** 2.4) + (np.abs(ry) ** 2.4))

    # Gentle organic edge variation blurred smoothly instead of sharp zig-zags
    organic = (
        np.sin((xx * sa - yy * ca) * 0.025 + rng.uniform(0, 6.28)) * 0.055
        + np.sin((xx * ca + yy * sa) * 0.04 + rng.uniform(0, 6.28)) * 0.035
    )
    alpha = np.clip((1.05 - (ellip + organic)) / 0.24, 0.0, 1.0)

    if not soften_top:
        alpha = np.where(yy < h * 0.35, np.maximum(alpha, np.clip((1.04 - np.abs(nx)) / 0.16, 0.0, 1.0)), alpha)
    if not soften_bot:
        alpha = np.where(yy > h * 0.65, np.maximum(alpha, np.clip((1.04 - np.abs(nx)) / 0.16, 0.0, 1.0)), alpha)
    if not soften_left:
        alpha = np.where(xx < w * 0.25, np.maximum(alpha, 0.9), alpha)
    if not soften_right:
        alpha = np.where(xx > w * 0.75, np.maximum(alpha, 0.9), alpha)

    blur_r = max(12.0, min(w, h) * 0.038)
    alpha_im = Image.fromarray(np.clip(alpha * 255.0, 0, 255).astype(np.uint8), mode="L").filter(
        ImageFilter.GaussianBlur(radius=blur_r)
    )
    return np.clip(np.asarray(alpha_im, dtype=np.float32) / 255.0, 0.0, 1.0)


def build_diagonal_collage(
    frame_paths: List[str],
    output_path: str,
    stylize_mode: str = "oil_paint",
    aspect: str = "9:16",
    crop_bottom_pct: float = 0.11,
) -> None:
    cw, ch = ASPECT_DIMS.get(aspect, ASPECT_DIMS["9:16"])
    # Warm clean artist white/ivory paper background
    canvas = np.full((ch, cw, 3), np.array([251, 249, 245], dtype=np.float32), dtype=np.float32)

    styled = [_stylize_frame(Image.open(p), stylize_mode, crop_bottom_pct) for p in frame_paths]
    count = len(styled)

    if aspect == "16:9":
        # Horizontal staggered brush-masked panels
        slot_w = int(round(cw * (1.0 / max(1, count) + 0.08)))
        for idx, im in enumerate(styled):
            x0 = int(round((cw - slot_w) * (idx / max(1, count - 1)))) if count > 1 else 0
            crop = _fit_cover_region(im, slot_w, ch, focus_y=0.38)
            arr = np.asarray(crop, dtype=np.float32)
            m = _make_diagonal_bristle_mask(
                slot_w, ch, seed=40 + idx * 17,
                soften_top=False, soften_bot=False,
                soften_left=(idx > 0), soften_right=(idx < count - 1),
            )[:, :, None]
            canvas[:, x0 : x0 + slot_w] = canvas[:, x0 : x0 + slot_w] * (1.0 - m) + arr * m
    else:
        # Staggered portrait-aspect blocks matching 9:16 video source ratios so faces & shoulders show in full
        if count == 3:
            boxes = [
                (0.01, 0.46, 0.03, 0.72, False, True, True, True, 0.45),
                (0.28, 0.73, 0.28, 0.97, True, True, True, True, 0.45),
                (0.55, 0.99, 0.05, 0.76, True, False, True, True, 0.48),
            ]
        else:
            # 4 portrait-friendly staggered blocks (~600x820) so vertical MP4 frames keep full face + expression
            boxes = [
                (0.01, 0.41, 0.03, 0.66, False, True, True, True, 0.44),
                (0.18, 0.58, 0.36, 0.97, True, True, True, True, 0.46),
                (0.41, 0.81, 0.03, 0.65, True, True, True, True, 0.45),
                (0.58, 0.99, 0.30, 0.97, True, False, True, True, 0.48),
            ]

        for idx, im in enumerate(styled[: len(boxes)]):
            yf0, yf1, xf0, xf1, s_top, s_bot, s_left, s_right, fy = boxes[idx]
            y0 = int(round(ch * yf0))
            y1 = min(ch, int(round(ch * yf1)))
            x0 = int(round(cw * xf0))
            x1 = min(cw, int(round(cw * xf1)))
            bw = max(40, x1 - x0)
            bh = max(40, y1 - y0)
            crop = _fit_cover_region(im, bw, bh, focus_y=fy)
            arr = np.asarray(crop, dtype=np.float32)
            mask = _make_diagonal_bristle_mask(
                bw, bh, seed=101 + idx * 31, tilt_deg=-28.0,
                soften_top=s_top, soften_bot=s_bot, soften_left=s_left, soften_right=s_right,
            )[:, :, None]
            canvas[y0:y1, x0:x1] = canvas[y0:y1, x0:x1] * (1.0 - mask) + arr * mask

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    Image.fromarray(np.clip(canvas, 0, 255).astype(np.uint8), mode="RGB").save(output_path, format="PNG")


def build_reference_sheet(
    frame_paths: List[str],
    output_path: str,
    crop_bottom_pct: float = 0.11,
) -> None:
    """Builds a clean numbered 2x2 / 1x3 Reference Sheet ready for ChatGPT or Gemini upload."""
    count = len(frame_paths)
    cols = 2 if count >= 4 else count
    rows = (count + cols - 1) // cols
    tile_w, tile_h = 540, 820
    pad = 24
    sheet_w = cols * tile_w + (cols + 1) * pad
    sheet_h = rows * tile_h + (rows + 1) * pad

    sheet = Image.new("RGB", (sheet_w, sheet_h), (248, 246, 242))
    draw = ImageDraw.Draw(sheet)

    try:
        font = ImageFont.truetype("arialbd.ttf", 34)
    except Exception:
        font = ImageFont.load_default()

    for idx, p in enumerate(frame_paths):
        im = ImageOps.exif_transpose(Image.open(p)).convert("RGB")
        if crop_bottom_pct > 0.0:
            keep_h = max(32, int(round(im.height * (1.0 - min(0.28, crop_bottom_pct)))))
            im = im.crop((0, 0, im.width, keep_h))
        # Soft clean-up for clearer AI face reading
        im = ImageEnhance.Sharpness(im).enhance(1.15)
        tile = _fit_cover_region(im, tile_w, tile_h, focus_y=0.45)

        r, c = divmod(idx, cols)
        x = pad + c * (tile_w + pad)
        y = pad + r * (tile_h + pad)
        sheet.paste(tile, (x, y))

        # Crisp number pill top-left of each reference tile
        draw.rounded_rectangle((x + 14, y + 14, x + 98, y + 66), radius=14, fill=(15, 23, 42))
        draw.text((x + 30, y + 22), f"#{idx + 1}", fill=(251, 191, 36), font=font)

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    sheet.save(output_path, format="PNG")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--frames", nargs="+", required=True)
    parser.add_argument("--output-collage", required=True)
    parser.add_argument("--output-sheet", required=True)
    parser.add_argument("--stylize", choices=["oil_paint", "doodle_ink", "clean_photo"], default="oil_paint")
    parser.add_argument("--aspect", choices=["9:16", "16:9", "1:1"], default="9:16")
    parser.add_argument("--crop-bottom", type=float, default=0.11)
    args = parser.parse_args()

    frames = args.frames[:4]
    if len(frames) < 2:
        raise ValueError("At least 2 frame paths are required to build a collage")

    build_diagonal_collage(
        frame_paths=frames,
        output_path=args.output_collage,
        stylize_mode=args.stylize,
        aspect=args.aspect,
        crop_bottom_pct=max(0.0, min(0.28, args.crop_bottom)),
    )
    build_reference_sheet(
        frame_paths=frames,
        output_path=args.output_sheet,
        crop_bottom_pct=max(0.0, min(0.28, args.crop_bottom)),
    )


if __name__ == "__main__":
    main()
