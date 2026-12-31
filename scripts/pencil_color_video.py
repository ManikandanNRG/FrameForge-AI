"""Picture -> blank page, pencil drawing, colouring, ending exactly on the uploaded picture.

Method
  1. Build the FINISHED pencil drawing first (grey tones, not a black/white line mask).
  2. Plan strokes: a light outline sketch, then shading strokes that follow hair/skin/cloth
     direction, finished one area at a time, faces first.
  3. Strokes only uncover the finished drawing.
  4. Colouring: one colour area at a time, faces first, coloured-pencil strokes that uncover the
     ORIGINAL picture over the pencil drawing. The last frames are the original picture itself.

Usage
  python scripts/pencil_color_video.py --input art.png --output video.mp4 [--duration 45]
         [--focus 0.3,0.25 --focus 0.7,0.25] [--hand scripts/assets/hands/hand_tan.png]
         [--target-image my_pencil_version.png] [--ffmpeg ffmpeg]
Needs: opencv-python, numpy, pillow, ffmpeg.
"""
import argparse
import json
import math
import os
import subprocess
import tempfile

import cv2
import numpy as np
from PIL import Image

try:
    import mediapipe as mp
    from mediapipe.tasks import python as mp_python
    from mediapipe.tasks.python import vision as mp_vision
    HAS_MEDIAPIPE = True
except Exception:
    HAS_MEDIAPIPE = False

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
FACE_MODEL_PATH = os.path.join(SCRIPT_DIR, "assets", "models", "blaze_face_short_range.tflite")
MULTICLASS_MODEL_PATH = os.path.join(SCRIPT_DIR, "assets", "models", "selfie_multiclass_256x256.tflite")

W, H = 1080, 1920
PAPER = np.array([247, 245, 240], np.float32)      # RGB
GRAPHITE = np.array([34, 34, 38], np.float32)


def write_progress(path, percent, stage, label, detail=""):
    if not path:
        return
    try:
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        payload = {
            "percent": int(max(0, min(100, round(percent)))),
            "stage": str(stage),
            "label": str(label),
            "detail": str(detail),
        }
        fd, tmp_p = tempfile.mkstemp(prefix="pc_prog_", suffix=".json", dir=os.path.dirname(os.path.abspath(path)))
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(payload, fh)
            os.replace(tmp_p, path)
        except Exception:
            if os.path.exists(tmp_p):
                os.remove(tmp_p)
    except Exception:
        pass


def fit_to_canvas(rgb, margin=0.03):
    h, w = rgb.shape[:2]
    s = min(W * (1 - 2 * margin) / w, H * (1 - 2 * margin) / h)
    nw, nh = int(w * s), int(h * s)
    out = cv2.resize(rgb, (nw, nh), interpolation=cv2.INTER_LANCZOS4)
    return out, ((W - nw) // 2, (H - nh) // 2)


def detect_skin_mask(rgb):
    """Returns soft 0..1 skin probability (face + neck + arms + hands) so skin gets airy light shading."""
    h, w = rgb.shape[:2]
    if HAS_MEDIAPIPE and os.path.exists(MULTICLASS_MODEL_PATH):
        try:
            opts = mp_vision.ImageSegmenterOptions(
                base_options=mp_python.BaseOptions(model_asset_path=MULTICLASS_MODEL_PATH),
                running_mode=mp_vision.RunningMode.IMAGE,
                output_confidence_masks=True,
                output_category_mask=False,
            )
            with mp_vision.ImageSegmenter.create_from_options(opts) as seg:
                res = seg.segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
                if res and res.confidence_masks and len(res.confidence_masks) >= 4:
                    body_s = cv2.resize(np.squeeze(res.confidence_masks[2].numpy_view()).astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR)
                    face_s = cv2.resize(np.squeeze(res.confidence_masks[3].numpy_view()).astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR)
                    skin = np.clip(np.maximum(body_s, face_s), 0.0, 1.0)
                    return cv2.GaussianBlur(skin, (0, 0), max(2.5, w * 0.004))
        except Exception as exc:
            print(f"Multiclass skin mask skipped: {exc}", flush=True)

    # Graceful fallback: warm YCrCb skin probability
    ycrcb = cv2.cvtColor(rgb, cv2.COLOR_RGB2YCrCb)
    y, cr, cb = ycrcb[:, :, 0], ycrcb[:, :, 1], ycrcb[:, :, 2]
    mask = ((y > 55) & (cr >= 133) & (cr <= 178) & (cb >= 77) & (cb <= 128)).astype(np.float32)
    return cv2.GaussianBlur(mask, (0, 0), max(3.0, w * 0.005))


def pencil_target(rgb, skin_mask=None):
    """Grey pencil rendering with AIRY LIGHT SKIN (keeping hair, eyes, brows, lips & clothing folds rich dark)."""
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    saturation = float(cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)[:, :, 1].mean())
    if saturation < 18:                      # already a drawing / B&W photo: keep its tones
        g0 = gray.astype(np.float32)
        g0 = g0 + 0.8 * (g0 - cv2.GaussianBlur(g0, (0, 0), 2.5))
        d = (250.0 - g0) / 238.0
        return np.clip(d, 0, 1)
    g = cv2.createCLAHE(clipLimit=1.6, tileGridSize=(8, 8)).apply(gray).astype(np.float32)
    sigma = max(3.0, rgb.shape[1] * 0.008)
    blur = cv2.GaussianBlur(255.0 - g, (0, 0), sigma)
    dodge = np.clip(g * 256.0 / (256.0 - blur), 0, 255) / 255.0       # edges and fine strands
    tone = (g / 255.0) ** 0.72                                         # soft shading
    tone = np.clip((tone - 0.10) / 0.86, 0, 1)
    out = tone * dodge ** 1.6
    soft = cv2.GaussianBlur(out, (0, 0), 1.6)
    out = np.clip(out + 0.7 * (out - soft), 0, 1)                      # crisper pencil edges
    dark = np.clip(1.0 - out, 0, 1).astype(np.float32)

    # Lighten smooth midtone skin shading while preserving dark hair, brows, lashes, irises, lips & sharp contour lines
    if skin_mask is not None:
        raw_gray = gray.astype(np.float32) / 255.0
        feature_keep = np.clip((0.50 - raw_gray) / 0.18, 0.0, 1.0)
        edge_keep = np.clip((0.86 - dodge) / 0.24, 0.0, 1.0)
        keep = np.maximum(feature_keep, edge_keep * 0.82)
        lighten = np.clip(skin_mask, 0.0, 1.0) * (1.0 - keep)
        # Drop smooth skin shading by ~74% so cheeks/neck/arms stay luminous light paper before colouring
        dark = np.clip(dark * (1.0 - 0.74 * lighten), 0.0, 1.0)
        dark = np.where((lighten > 0.35) & (dark < 0.065), dark * 0.35, dark)
    return dark.astype(np.float32)


def detect_eye_regions(rgb, focus):
    """Returns (eye_mask_float 0..1, eye_centers list) covering eyes, brows & upper crease for the early retention hook."""
    h, w = rgb.shape[:2]
    mask = np.zeros((h, w), np.float32)
    eye_centers = []

    if HAS_MEDIAPIPE and os.path.exists(FACE_MODEL_PATH):
        try:
            opts = mp_vision.FaceDetectorOptions(
                base_options=mp_python.BaseOptions(model_asset_path=FACE_MODEL_PATH),
                min_detection_confidence=0.35,
            )
            with mp_vision.FaceDetector.create_from_options(opts) as det:
                res = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
                if res and res.detections:
                    dets = sorted(res.detections, key=lambda d: -(d.bounding_box.width * d.bounding_box.height))[:4]
                    for d in dets:
                        if len(d.keypoints) >= 2:
                            r_eye = (d.keypoints[0].x * w, d.keypoints[0].y * h)
                            l_eye = (d.keypoints[1].x * w, d.keypoints[1].y * h)
                            eye_dist = max(24.0, math.hypot(l_eye[0] - r_eye[0], l_eye[1] - r_eye[1]))
                            ang = math.degrees(math.atan2(l_eye[1] - r_eye[1], l_eye[0] - r_eye[0]))
                            rx = max(18, int(round(eye_dist * 0.44)))
                            ry = max(14, int(round(eye_dist * 0.28)))
                            for ex, ey in (r_eye, l_eye):
                                cy_i = int(round(ey - eye_dist * 0.05))
                                cv2.ellipse(mask, (int(round(ex)), cy_i), (rx, ry), ang, 0, 360, 1.0, -1)
                                eye_centers.append((ex, float(cy_i)))
        except Exception as exc:
            print(f"BlazeFace eye keypoints skipped: {exc}", flush=True)

    if not eye_centers:
        rx = max(26, int(round(w * 0.085)))
        ry = max(18, int(round(h * 0.028)))
        for fx, fy in focus:
            cy_i = int(round(fy - h * 0.015))
            cv2.ellipse(mask, (int(round(fx)), cy_i), (rx, ry), 0.0, 0, 360, 1.0, -1)
            eye_centers.append((float(fx), float(cy_i)))

    k = max(9, int(round(w * 0.014)) | 1)
    mask = cv2.GaussianBlur(mask, (k, k), k * 0.25)
    return np.clip(mask, 0.0, 1.0), eye_centers


def eye_hook_strokes(rgb, dark, eye_mask, eye_centers, offset):
    """Builds delicate high-detail strokes finishing ~60-65% of the eye/brow/iris area right after initial outlines."""
    eye_dark = dark * eye_mask
    raw = shading_strokes(rgb, eye_dark, spacing=4, seed=17)
    if not raw:
        return []
    ranked = sorted(raw, key=lambda item: -item[1])
    keep_n = max(1, int(round(len(ranked) * 0.65)))
    kept = ranked[:keep_n]
    kept.sort(key=lambda item: (
        min(range(len(eye_centers)), key=lambda ci: math.dist(item[0].mean(axis=0), eye_centers[ci])),
        -item[1],
    ))
    ordered = [(pts[::-1] if i % 2 else pts, 0.72, 6) for i, (pts, _) in enumerate(kept)]
    return to_segments(ordered, offset)


def find_focus(rgb):
    h, w = rgb.shape[:2]
    # 1) Primary: MediaPipe BlazeFace (shipped in scripts/assets/models/blaze_face_short_range.tflite)
    if HAS_MEDIAPIPE and os.path.exists(FACE_MODEL_PATH):
        try:
            opts = mp_vision.FaceDetectorOptions(
                base_options=mp_python.BaseOptions(model_asset_path=FACE_MODEL_PATH),
                min_detection_confidence=0.35,
            )
            with mp_vision.FaceDetector.create_from_options(opts) as det:
                mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb))
                res = det.detect(mp_img)
                if res and res.detections:
                    boxes = []
                    for d in res.detections:
                        bb = d.bounding_box
                        cx = bb.origin_x + bb.width * 0.5
                        cy = bb.origin_y + bb.height * 0.5
                        if 0 <= cx < w and 0 <= cy < h:
                            boxes.append((bb.width * bb.height, cx, cy))
                    if boxes:
                        boxes.sort(key=lambda item: -item[0])
                        pts = [(cx, cy) for _, cx, cy in boxes[:4]]
                        print(f"faces found (BlazeFace): {len(pts)}", flush=True)
                        return pts
        except Exception as exc:
            print(f"BlazeFace check skipped: {exc}", flush=True)

    # 2) Fallback: OpenCV Haar cascade if shipped
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    faces = []
    xml = os.path.join(getattr(getattr(cv2, "data", None), "haarcascades", ""), "haarcascade_frontalface_default.xml")
    if hasattr(cv2, "CascadeClassifier") and os.path.exists(xml):
        faces = cv2.CascadeClassifier(xml).detectMultiScale(gray, 1.08, 4, minSize=(gray.shape[1] // 8,) * 2)
    faces = sorted(faces, key=lambda f: -f[2] * f[3])[:2]
    pts = [(x + fw / 2, y + fh / 2) for x, y, fw, fh in faces]
    if pts:
        print(f"faces found (Haar): {len(pts)}", flush=True)
        return pts

    print("no face found: starting at upper centre (click faces or use --focus x,y to choose)", flush=True)
    return [(w * 0.5, h * 0.35)]


def outline_strokes(rgb):
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    smooth = cv2.bilateralFilter(gray, 9, 60, 7)
    edges = cv2.Canny(smooth, 45, 120)
    contours, _ = cv2.findContours(edges, cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE)
    strokes = []
    for c in sorted(contours, key=lambda c: -cv2.arcLength(c, False))[:260]:
        if cv2.arcLength(c, False) < 70:
            break
        p = c[: max(2, len(c) // 2 + 2), 0, :]      # a contour walks each edge twice
        strokes.append(p[::4].astype(np.float32))
    return [s for s in strokes if len(s) > 1]


def shading_strokes(rgb, dark, spacing=8, seed=7):
    rng = np.random.default_rng(seed)
    h, w = dark.shape
    gray = cv2.GaussianBlur(cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32), (0, 0), 1.5)
    gx, gy = cv2.Sobel(gray, cv2.CV_32F, 1, 0), cv2.Sobel(gray, cv2.CV_32F, 0, 1)
    jxx = cv2.GaussianBlur(gx * gx, (0, 0), 7)
    jyy = cv2.GaussianBlur(gy * gy, (0, 0), 7)
    jxy = cv2.GaussianBlur(gx * gy, (0, 0), 7)
    angle = 0.5 * np.arctan2(2 * jxy, jxx - jyy) + math.pi / 2          # along the form
    coher = np.sqrt((jxx - jyy) ** 2 + 4 * jxy ** 2) / (jxx + jyy + 1e-3)
    strength = jxx + jyy
    flat = (coher < 0.22) | (strength < 60)
    angle[flat] = -math.pi / 4                                          # plain 45 degree hatching

    strokes = []
    for y0 in range(0, h, spacing):
        for x0 in range(0, w, spacing):
            x = x0 + rng.uniform(0, spacing)
            y = y0 + rng.uniform(0, spacing)
            if x >= w or y >= h or dark[int(y), int(x)] < 0.035:
                continue
            length = rng.uniform(26, 70)
            base = gray[int(y), int(x)]
            halves = []
            for sign in (1.0, -1.0):
                px, py, pts, prev = x, y, [], None
                for _ in range(int(length / 2 / 5)):
                    a = angle[int(py), int(px)]
                    vx, vy = math.cos(a) * sign, math.sin(a) * sign
                    if prev is not None and vx * prev[0] + vy * prev[1] < 0:
                        vx, vy = -vx, -vy
                    prev = (vx, vy)
                    px, py = px + vx * 5, py + vy * 5
                    if not (0 <= px < w and 0 <= py < h) or abs(gray[int(py), int(px)] - base) > 55:
                        break
                    pts.append((px, py))
                halves.append(pts)
            line = halves[1][::-1] + [(x, y)] + halves[0]
            if len(line) > 1:
                strokes.append((np.array(line, np.float32), float(dark[int(y), int(x)])))
    return strokes


def order_by_area(strokes, size, focus, cell=170, include_dark_pass=True):
    """One patch at a time, nearest to a face first; zig-zag inside the patch like a real hand."""
    w, h = size
    rng = np.random.default_rng(11)
    warp = [cv2.GaussianBlur(rng.normal(0, 1, (h, w)).astype(np.float32), (0, 0), 28) for _ in range(2)]
    warp = [v / v.std() * cell * 0.33 for v in warp]
    cells = {}
    for pts, d in strokes:
        mx, my = pts.mean(axis=0)
        ix, iy = min(w - 1, max(0, int(mx))), min(h - 1, max(0, int(my)))
        cells.setdefault((int((my + warp[1][iy, ix]) // cell), int((mx + warp[0][iy, ix]) // cell)), []).append((pts, d))

    def centre(k):
        return ((k[1] + 0.5) * cell, (k[0] + 0.5) * cell)

    todo, current, ordered = set(cells), focus[0], []
    while todo:
        def cost(k):
            c = centre(k)
            near_face = min(math.dist(c, f) for f in focus)
            return near_face + 1.3 * math.dist(c, current)
        key = min(todo, key=cost)
        todo.remove(key)
        current = centre(key)
        group = sorted(cells[key], key=lambda s: s[0][:, 0].mean() + s[0][:, 1].mean())
        for i, (pts, d) in enumerate(group):
            ordered.append((pts[::-1] if i % 2 else pts, 0.62, 13))
        if include_dark_pass:
            for i, (pts, d) in enumerate(s for s in group if s[1] > 0.42):   # second pass on darks
                ordered.append((pts[::-1] if i % 2 else pts, 0.75, 9))
    return ordered


def to_segments(strokes, offset):
    ox, oy = offset
    segs = []
    for pts, alpha, width in strokes:
        p = pts + (ox, oy)
        for a, b in zip(p[:-1], p[1:]):
            segs.append((a, b, alpha, width))
    return segs


def load_hand(path, width=640):
    if not path or not os.path.exists(path):
        return None
    img = Image.open(path).convert("RGBA")
    ax, ay = 0.04, 0.25
    anchor = os.path.splitext(path)[0] + ".anchor"
    if os.path.exists(anchor):
        ax, ay = [float(v) for v in open(anchor).read().strip().split(",")[:2]]
    img = img.resize((width, int(img.height * width / img.width)), Image.LANCZOS)
    return img, (int(ax * img.width), int(ay * img.height))


def paper_colour(art):
    border = np.concatenate([art[:12].reshape(-1, 3), art[:, :12].reshape(-1, 3), art[:, -12:].reshape(-1, 3)])
    light = border[border.min(axis=1) > 232]
    return np.median(light, axis=0).astype(np.float32) if len(light) > 0.15 * len(border) else PAPER


def colour_areas(art, paper_rgb, k=9):
    """Split the picture into colour areas (label 0..k-1, or -1 for bare paper)."""
    h, w = art.shape[:2]
    small = cv2.resize(art, (w // 4, h // 4), interpolation=cv2.INTER_AREA)
    lab = cv2.cvtColor(small, cv2.COLOR_RGB2LAB).astype(np.float32)
    yy, xx = np.mgrid[0:small.shape[0], 0:small.shape[1]].astype(np.float32)
    feat = np.dstack([lab[:, :, 0] * 0.6, lab[:, :, 1] * 2.2, lab[:, :, 2] * 2.2, xx * 0.35, yy * 0.35])
    fg = np.abs(small.astype(np.float32) - paper_rgb).max(axis=2) > 10
    cv2.setRNGSeed(5)
    _, lbl, _ = cv2.kmeans(feat[fg], k, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 30, 0.5),
                           4, cv2.KMEANS_PP_CENTERS)
    out = np.zeros(small.shape[:2], np.uint8)
    out[fg] = lbl[:, 0] + 1
    out = cv2.medianBlur(out, 7)
    return cv2.resize(out, (w, h), interpolation=cv2.INTER_NEAREST).astype(np.int16) - 1


def colour_plan(art, areas, focus, offset):
    """Strokes per area: a light first coat, then a second coat, before moving to the next colour."""
    h, w = areas.shape
    present = [a for a in range(areas.max() + 1) if (areas == a).sum() > 200]

    def distance(a):
        ys, xs = np.nonzero(areas == a)
        d = np.min([np.hypot(xs - fx, ys - fy) for fx, fy in focus], axis=0)
        return float(np.percentile(d, 35))

    present.sort(key=distance)
    everywhere = np.where(areas >= 0, 1.0, 0.0).astype(np.float32)
    first = shading_strokes(art, everywhere, spacing=13, seed=21)
    second = shading_strokes(art, everywhere, spacing=13, seed=22)

    def inside(strokes, a):
        keep = []
        for pts, d in strokes:
            mx, my = pts[len(pts) // 2]
            ix = max(0, min(w - 1, int(mx)))
            iy = max(0, min(h - 1, int(my)))
            if areas[iy, ix] == a:
                keep.append((pts, d))
        return keep

    segs = []
    for a in present:
        for coat, alpha, width in ((first, 0.55, 24), (second, 0.8, 18)):
            group = inside(coat, a)
            if group:
                ordered = order_by_area(group, (w, h), focus, cell=210, include_dark_pass=False)
                ordered = [(p, alpha, width) for p, _, _ in ordered]
                segs += [(p0, p1, al, wd, a) for p0, p1, al, wd in to_segments(ordered, offset)]
    return segs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True)
    ap.add_argument("--output", required=True)
    ap.add_argument("--duration", type=float, default=45.0)
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--hand", default="")
    ap.add_argument("--focus", action="append", default=[], help="face position x,y as fractions; repeatable")
    ap.add_argument("--target-image", default="", help="ready-made pencil version, same composition")
    ap.add_argument("--ffmpeg", default="ffmpeg", help="path to ffmpeg binary")
    ap.add_argument("--progress-json", default="", help="optional path to write live progress JSON")
    args = ap.parse_args()

    prog_path = args.progress_json.strip() or None
    write_progress(prog_path, 3, "preparing", "Preparing Artwork", "Loading image & finding faces...")

    rgb = np.array(Image.open(args.input).convert("RGB"))
    art, offset = fit_to_canvas(rgb, margin=0.0)
    ah, aw = art.shape[:2]
    ox, oy = offset
    if args.target_image:
        t = np.array(Image.open(args.target_image).convert("L").resize((aw, ah), Image.LANCZOS))
        dark_art = np.clip((250.0 - t.astype(np.float32)) / 220.0, 0, 1)
    else:
        skin_mask = detect_skin_mask(art)
        dark_art = pencil_target(art, skin_mask=skin_mask)
    bg = paper_colour(art)
    focus = [(float(a) * aw, float(b) * ah) for a, b in (f.split(",") for f in args.focus)] or find_focus(art)

    write_progress(prog_path, 8, "planning", "Planning Pencil & Colour Strokes", "Building eyes-first & directional strokes...")
    eye_mask_art, eye_centers = detect_eye_regions(art, focus)
    outlines = sorted(outline_strokes(art), key=lambda s: min(math.dist(s.mean(axis=0), f) for f in focus))
    outline_segs = to_segments([(s, 0.8, 4) for s in outlines], offset)
    split_out = max(1, int(round(len(outline_segs) * 0.62)))
    outline_a_segs = outline_segs[:split_out]
    outline_b_segs = outline_segs[split_out:]
    eye_segs = eye_hook_strokes(art, dark_art, eye_mask_art, eye_centers, offset)
    shade_segs = to_segments(order_by_area(shading_strokes(art, dark_art), (aw, ah), focus), offset)
    areas_art = colour_areas(art, bg)
    colour_segs = colour_plan(art, areas_art, focus, offset)
    print(f"segments: outline {len(outline_a_segs)}+{len(outline_b_segs)}, eyes {len(eye_segs)}, shading {len(shade_segs)}, colour {len(colour_segs)}", flush=True)
    write_progress(prog_path, 14, "outlining", "Drawing Light Outlines", f"0% · {len(outline_a_segs)} initial outline segments")

    rng = np.random.default_rng(3)
    tooth = cv2.GaussianBlur(rng.normal(0, 1, (H, W)).astype(np.float32), (0, 0), 0.8)
    tooth = tooth / tooth.std()
    dark = np.zeros((H, W), np.float32)
    dark[oy:oy + ah, ox:ox + aw] = dark_art
    dark = np.clip(dark * (1.0 + 0.09 * tooth), 0, 1)
    paper = np.clip(bg[None, None, :] + tooth[:, :, None] * 1.4, 0, 255)
    final = np.empty((H, W, 3), np.float32)
    final[:] = bg
    final[oy:oy + ah, ox:ox + aw] = art
    areas = np.full((H, W), -1, np.int16)
    areas[oy:oy + ah, ox:ox + aw] = areas_art
    kernel = np.ones((9, 9), np.uint8)
    area_mask = {a: cv2.GaussianBlur(cv2.dilate((areas == a).astype(np.uint8) * 255, kernel), (7, 7), 0)
                 .astype(np.float32) / 255.0 for a in {s[4] for s in colour_segs}}

    grain = np.clip(0.82 + 0.22 * tooth, 0.35, 1.0)
    reveal = np.zeros((H, W), np.float32)
    colour = np.zeros((H, W), np.float32)

    def stroke(target, segs, mask=None):
        layer = np.zeros((H, W), np.uint8)
        for a, b, alpha, width in segs:
            cv2.line(layer, tuple(int(v) for v in a), tuple(int(v) for v in b), int(alpha * 255), width, cv2.LINE_AA)
        x, y, bw, bh = cv2.boundingRect(layer)
        if not bw:
            return
        box = (slice(y, y + bh), slice(x, x + bw))
        add = cv2.GaussianBlur(layer[box], (5, 5), 0).astype(np.float32) / 255.0 * grain[box]
        if mask is not None:
            add *= mask[box]
        target[box] += add * (1.0 - target[box])

    hand = load_hand(args.hand, width=580)
    total = int(args.duration * args.fps)
    # Retention timeline: 7% initial outlines -> 8% eyes-first hook (~65% eyes) -> 3% remaining outlines -> 30% light-skin shading -> 42% colour -> 4% finish -> 6% hold
    n_out_a, n_eyes, n_out_b, n_shade, n_col, n_fin = (int(total * r) for r in (0.07, 0.08, 0.03, 0.30, 0.42, 0.04))
    e_out_a = n_out_a
    e_eyes = e_out_a + n_eyes
    e_out_b = e_eyes + n_out_b
    e_shade = e_out_b + n_shade
    e_col = e_shade + n_col
    e_fin = e_col + n_fin

    eye_canvas = np.zeros((H, W), np.float32)
    eye_canvas[oy:oy + ah, ox:ox + aw] = eye_mask_art

    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    enc = subprocess.Popen(
        [args.ffmpeg, "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
         "-r", str(args.fps), "-i", "pipe:0", "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p",
         "-movflags", "+faststart", args.output], stdin=subprocess.PIPE)

    done = [0, 0, 0, 0, 0]
    tip = np.array(outline_a_segs[0][0] if outline_a_segs else (W / 2, H / 2), np.float32)
    for f in range(total):
        if f < e_out_a:
            upto = int(len(outline_a_segs) * (f + 1) / max(1, n_out_a))
            new, done[0] = outline_a_segs[done[0]:upto], upto
            if new:
                stroke(reveal, new)
                tip = tip * 0.4 + np.array(new[-1][1], np.float32) * 0.6
        elif f < e_eyes:
            upto = int(len(eye_segs) * (f - e_out_a + 1) / max(1, n_eyes))
            new, done[1] = eye_segs[done[1]:upto], upto
            if new:
                stroke(reveal, new, eye_canvas)
                tip = tip * 0.35 + np.array(new[-1][1], np.float32) * 0.65
        elif f < e_out_b:
            upto = int(len(outline_b_segs) * (f - e_eyes + 1) / max(1, n_out_b))
            new, done[2] = outline_b_segs[done[2]:upto], upto
            if new:
                stroke(reveal, new)
                tip = tip * 0.4 + np.array(new[-1][1], np.float32) * 0.6
        elif f < e_shade:
            upto = int(len(shade_segs) * (f - e_out_b + 1) / max(1, n_shade))
            new, done[3] = shade_segs[done[3]:upto], upto
            if new:
                stroke(reveal, new)
                tip = tip * 0.4 + np.array(new[-1][1], np.float32) * 0.6
        elif f < e_col:
            reveal += (1.0 - reveal) / 8.0                      # settle the last pencil gaps gently
            upto = int(len(colour_segs) * (f - e_shade + 1) / max(1, n_col))
            new, done[4] = colour_segs[done[4]:upto], upto
            for a in dict.fromkeys(s[4] for s in new):
                stroke(colour, [s[:4] for s in new if s[4] == a], area_mask[a])
            if new:
                tip = tip * 0.4 + np.array(new[-1][1], np.float32) * 0.6
        elif f < e_fin:
            step = 1.0 / max(1, e_fin - f)
            colour += (1.0 - colour) * step
            reveal += (1.0 - reveal) * step
            tip = tip * 0.85 + np.array((W + 500, H + 300), np.float32) * 0.15

        if f >= e_fin:
            frame = final.astype(np.uint8)                      # exactly the uploaded picture
        else:
            amount = (dark * reveal)[:, :, None]
            pencil = paper * (1.0 - amount) + GRAPHITE * amount
            c = colour[:, :, None]
            frame = (pencil * (1.0 - c) + final * c).astype(np.uint8)
        if hand is not None and f < e_fin:
            sprite, (hx, hy) = hand
            pil = Image.fromarray(frame)
            pil.paste(sprite, (int(tip[0]) - hx, int(tip[1]) - hy), sprite)
            frame = np.asarray(pil)
        if f == e_col - 1:
            fg = (areas >= 0)
            print(f"colour strokes covered {100 * float(colour[fg].mean()):.0f}% of the picture", flush=True)
        if ((f + 1) % max(10, args.fps) == 0) or (f == total - 1):
            frac = (f + 1) / float(max(1, total))
            if f < e_out_a:
                st, lbl = "outlining", "Drawing Initial Outlines"
            elif f < e_eyes:
                st, lbl = "eyes", "Drawing Eyes First (Hook)"
            elif f < e_out_b:
                st, lbl = "outlining", "Finishing Outlines"
            elif f < e_shade:
                st, lbl = "shading", "Light-Skin Pencil Shading"
            elif f < e_col:
                st, lbl = "colouring", "Colouring Areas"
            elif f < e_fin:
                st, lbl = "finishing", "Finishing & Holding Original"
            else:
                st, lbl = "finishing", "Holding Final Picture"
            write_progress(prog_path, 14 + int(round(84 * frac)), st, lbl, f"Frame {f + 1}/{total}")
        enc.stdin.write(frame.tobytes())
    enc.stdin.close()
    if enc.wait() != 0:
        write_progress(prog_path, 0, "failed", "Render Failed", "FFmpeg encoding failed")
        raise SystemExit("ffmpeg failed")
    write_progress(prog_path, 100, "completed", "Pencil then Colour Ready", "Video render complete!")


if __name__ == "__main__":
    main()
