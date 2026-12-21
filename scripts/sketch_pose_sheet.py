#!/usr/bin/env python3
"""Builds a clean numbered cols×rows Reference Pose Sheet PNG from sequential video frames
for ChatGPT / Gemini Multi-Pose Action Grid generation.
"""

import argparse
import os
from typing import List

from PIL import Image, ImageDraw, ImageEnhance, ImageFont, ImageOps


def _fit_cover(im: Image.Image, target_w: int, target_h: int) -> Image.Image:
    iw, ih = im.size
    scale = max(target_w / max(1, iw), target_h / max(1, ih))
    nw = max(target_w, int(round(iw * scale)))
    nh = max(target_h, int(round(ih * scale)))
    resized = im.resize((nw, nh), Image.Resampling.LANCZOS)
    x0 = max(0, (nw - target_w) // 2)
    max_y = max(0, nh - target_h)
    y0 = max(0, min(max_y, int(round(max_y * 0.40))))
    return resized.crop((x0, y0, x0 + target_w, y0 + target_h))


def build_pose_reference_sheet(
    frame_paths: List[str],
    timestamps: List[float],
    output_path: str,
    cols: int,
    rows: int,
    crop_bottom_pct: float = 0.10,
) -> None:
    """Renders a clean numbered cols×rows reference sheet with pose badges & timestamps."""
    first = ImageOps.exif_transpose(Image.open(frame_paths[0])).convert("RGB")
    keep_h0 = max(32, int(round(first.height * (1.0 - min(0.28, max(0.0, crop_bottom_pct))))))
    is_tall = keep_h0 > first.width * 1.1
    tile_w = 360 if cols <= 4 else 280
    tile_h = 520 if is_tall else 320
    pad = 18

    sheet_w = cols * tile_w + (cols + 1) * pad
    sheet_h = rows * tile_h + (rows + 1) * pad
    sheet = Image.new("RGB", (sheet_w, sheet_h), (248, 246, 242))
    draw = ImageDraw.Draw(sheet)

    try:
        font = ImageFont.truetype("arialbd.ttf", 22)
    except Exception:
        font = ImageFont.load_default()

    total = cols * rows
    for idx in range(min(total, len(frame_paths))):
        im = ImageOps.exif_transpose(Image.open(frame_paths[idx])).convert("RGB")
        if crop_bottom_pct > 0.0:
            keep_h = max(32, int(round(im.height * (1.0 - min(0.28, crop_bottom_pct)))))
            im = im.crop((0, 0, im.width, keep_h))
        im = ImageEnhance.Sharpness(im).enhance(1.12)
        tile = _fit_cover(im, tile_w, tile_h)

        r, c = divmod(idx, cols)
        x = pad + c * (tile_w + pad)
        y = pad + r * (tile_h + pad)
        sheet.paste(tile, (x, y))

        ts = timestamps[idx] if idx < len(timestamps) else 0.0
        badge = f"#{idx + 1} · {ts:.1f}s"
        draw.rounded_rectangle((x + 10, y + 10, x + 132, y + 44), radius=10, fill=(15, 23, 42))
        draw.text((x + 20, y + 16), badge, fill=(251, 191, 36), font=font)

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    sheet.save(output_path, format="PNG")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--frames", nargs="+", required=True)
    parser.add_argument("--timestamps", nargs="*", type=float, default=[])
    parser.add_argument("--output", required=True)
    parser.add_argument("--cols", type=int, default=3)
    parser.add_argument("--rows", type=int, default=2)
    parser.add_argument("--crop-bottom", type=float, default=0.10)
    args = parser.parse_args()

    build_pose_reference_sheet(
        frame_paths=args.frames,
        timestamps=args.timestamps,
        output_path=args.output,
        cols=max(2, min(6, args.cols)),
        rows=max(1, min(6, args.rows)),
        crop_bottom_pct=max(0.0, min(0.28, args.crop_bottom)),
    )


if __name__ == "__main__":
    main()
