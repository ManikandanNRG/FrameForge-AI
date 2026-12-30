"""Cartoon puppet dance: draw a character once, let a dance video move it.

Only body-point positions are read from the video. None of its pixels reach the output.

  python cartoon_puppet.py --video dance.mp4 --model pose_landmarker_heavy.task --out puppet.mp4
  python cartoon_puppet.py --export-parts my_parts        # write editable part pictures
  python cartoon_puppet.py ... --parts my_parts           # use your own drawings

Keep each part the same canvas size as the exported one, or update parts.json
("a" = where the part starts, "b" = where it ends, in pixels).
"""
import argparse
import json
import os
import shutil
import subprocess
import tempfile

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H = 1080, 1920
SS = 4  # parts are drawn large, then shrunk for smooth edges

INK = (45, 30, 40, 255)
SKIN = (196, 138, 98, 255)
BLOUSE = (112, 56, 140, 255)
SKIRT = (232, 166, 36, 255)
TRIM = (112, 56, 140, 255)
HAIR = (36, 24, 30, 255)


def _find_ffmpeg():
    env_ff = os.environ.get("FFMPEG_PATH")
    if env_ff and os.path.isfile(env_ff):
        return env_ff
    which_ff = shutil.which("ffmpeg")
    if which_ff:
        return which_ff
    win_default = r"C:\ffmpeg-9.0.2-essentials_build\bin\ffmpeg.exe"
    if os.path.isfile(win_default):
        return win_default
    return "ffmpeg"


def _canvas(w, h):
    im = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0))
    return im, ImageDraw.Draw(im)


def _s(pts):
    return [(x * SS, y * SS) for x, y in pts]


def _poly(d, pts, fill, width=5):
    d.polygon(_s(pts), fill=fill)
    d.line(_s(pts + pts[:1]), fill=INK, width=width * SS, joint="curve")


def _ellipse(d, box, fill, width=5):
    d.ellipse([v * SS for v in box], fill=fill, outline=INK if width else None, width=width * SS)


def builtin_parts():
    """Original placeholder character. Returns {name: (RGBA image, anchor_a, anchor_b)}."""
    parts = {}

    im, d = _canvas(300, 320)                       # head: a = neck, b = crown
    _ellipse(d, (178, 20, 282, 124), HAIR)          # bun
    _ellipse(d, (40, 30, 260, 262), HAIR)
    _poly(d, [(125, 240), (175, 240), (178, 305), (122, 305)], SKIN)
    _ellipse(d, (62, 66, 238, 272), SKIN)
    d.pieslice([v * SS for v in (56, 44, 244, 200)], 180, 360, fill=HAIR)
    for x in (112, 188):
        _ellipse(d, (x - 17, 148, x + 17, 188), (255, 255, 255, 255), 4)
        _ellipse(d, (x - 9, 156, x + 9, 182), INK, 0)
        _ellipse(d, (x - 2, 160, x + 5, 167), (255, 255, 255, 255), 0)
        d.arc([v * SS for v in (x - 22, 128, x + 22, 156)], 200, 340, fill=INK, width=5 * SS)
    for x in (92, 208):
        _ellipse(d, (x - 14, 196, x + 14, 214), (220, 110, 100, 255), 0)
    d.chord([v * SS for v in (122, 195, 178, 245)], 0, 180, fill=(150, 40, 60, 255), outline=INK, width=4 * SS)
    _ellipse(d, (143, 122, 157, 136), (200, 30, 40, 255), 0)
    for x in (62, 238):
        _ellipse(d, (x - 11, 205, x + 11, 232), (240, 190, 40, 255), 3)
    parts["head"] = (im, (150, 280), (150, 40))

    im, d = _canvas(260, 340)                       # torso: a = shoulders, b = waist
    _poly(d, [(35, 45), (95, 22), (165, 22), (225, 45), (196, 180), (180, 320), (80, 320), (64, 180)], BLOUSE)
    _poly(d, [(100, 22), (160, 22), (130, 70)], SKIN)
    _poly(d, [(36, 60), (82, 36), (196, 270), (184, 318), (148, 318)], SKIRT)
    parts["torso"] = (im, (130, 45), (130, 300))

    im, d = _canvas(100, 260)                       # upper arm: a = shoulder, b = elbow
    d.line(_s([(50, 40), (50, 220)]), fill=INK, width=66 * SS)
    d.line(_s([(50, 40), (50, 220)]), fill=SKIN, width=56 * SS)
    _ellipse(d, (17, 7, 83, 73), BLOUSE)
    _ellipse(d, (19, 189, 81, 251), SKIN, 0)
    _poly(d, [(16, 40), (84, 40), (80, 130), (20, 130)], BLOUSE)
    parts["upper_arm"] = (im, (50, 40), (50, 220))

    im, d = _canvas(90, 240)                        # forearm: a = elbow, b = wrist
    _poly(d, [(18, 30), (72, 30), (62, 215), (28, 215)], SKIN)
    _ellipse(d, (18, 3, 72, 57), SKIN, 0)
    for y in (168, 184):
        _poly(d, [(22, y), (68, y), (67, y + 11), (23, y + 11)], (240, 190, 40, 255), 3)
    parts["forearm"] = (im, (45, 30), (45, 212))

    im, d = _canvas(110, 140)                       # hand: a = wrist, b = fingertips
    _ellipse(d, (26, 8, 84, 92), SKIN)
    for x in (28, 43, 58, 70):
        _poly(d, [(x, 55), (x + 13, 55), (x + 12, 128), (x + 2, 128)], SKIN, 3)
    d.line(_s([(30, 45), (8, 88)]), fill=SKIN, width=18 * SS)
    parts["hand"] = (im, (55, 15), (55, 125))

    im, d = _canvas(620, 640)                       # skirt: a = waist, b = hem
    hem = [(40, 570)] + [(40 + 540 * i / 12, 590 + 22 * (i % 2)) for i in range(1, 12)] + [(580, 570)]
    outline = [(240, 40), (380, 40), (470, 250)] + hem[::-1] + [(150, 250)]
    _poly(d, outline, SKIRT)
    for i in range(1, 8):
        d.line(_s([(240 + 140 * i / 8, 60), (40 + 540 * i / 8, 575)]), fill=(196, 128, 20, 255), width=6 * SS)
    d.line(_s([(48, 535), (310, 560), (572, 535)]), fill=TRIM, width=30 * SS, joint="curve")
    _poly(d, [(236, 30), (384, 30), (390, 68), (230, 68)], TRIM)
    parts["skirt"] = (im, (310, 45), (310, 590))

    return {k: (v[0].resize((v[0].width // SS, v[0].height // SS), Image.LANCZOS), v[1], v[2])
            for k, v in parts.items()}


def export_parts(folder):
    os.makedirs(folder, exist_ok=True)
    meta = {}
    for name, (im, a, b) in builtin_parts().items():
        im.save(os.path.join(folder, name + ".png"))
        meta[name] = {"a": a, "b": b}
    with open(os.path.join(folder, "parts.json"), "w") as f:
        json.dump(meta, f, indent=2)


def load_parts(folder):
    if not folder:
        return builtin_parts()
    with open(os.path.join(folder, "parts.json")) as f:
        meta = json.load(f)
    return {k: (Image.open(os.path.join(folder, k + ".png")).convert("RGBA"), v["a"], v["b"])
            for k, v in meta.items()}


# ---------------------------------------------------------------- movements

def read_poses(video, model, start, seconds, fps):
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions, vision

    opts = vision.PoseLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=model),
        running_mode=vision.RunningMode.VIDEO)
    cap = cv2.VideoCapture(video)
    if not cap.isOpened():
        raise SystemExit("Cannot open the video")
    src_fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    frames, visible, last_ok = [], [], None
    missing, index, next_t = 0, 0, start
    with vision.PoseLandmarker.create_from_options(opts) as landmarker:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            t = index / src_fps
            index += 1
            if t < next_t:
                continue
            if seconds and t >= start + seconds:
                break
            next_t += 1.0 / fps
            h, w = frame.shape[:2]
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
            res = landmarker.detect_for_video(image, int(t * 1000))
            if res.pose_landmarks:
                lm = res.pose_landmarks[0]
                last_ok = np.array([[p.x * w, p.y * h, p.z * w] for p in lm])
                visible.append(np.array([p.visibility for p in lm]))
            else:
                missing += 1
                visible.append(visible[-1] if visible else np.zeros(33))
            frames.append(last_ok)
    cap.release()
    if last_ok is None:
        raise SystemExit("No person found in the video")
    first = next(f for f in frames if f is not None)
    pts = np.stack([first if f is None else f for f in frames])
    # light smoothing to stop jitter without flattening fast moves
    sm = pts.copy()
    sm[1:-1] = 0.2 * pts[:-2] + 0.6 * pts[1:-1] + 0.2 * pts[2:]
    print(f"{len(sm)} poses read, person missing in {missing}")
    return sm, np.stack(visible)


# ---------------------------------------------------------------- drawing

def place(layer, part, p0, p1, width_scale):
    """Put a part so that its anchor a lands on p0 and b on p1."""
    im, a, b = part
    a, b = np.array(a, float), np.array(b, float)
    src_axis, dst_axis = b - a, p1 - p0
    src_len, dst_len = np.linalg.norm(src_axis), max(np.linalg.norm(dst_axis), 1.0)
    u = src_axis / src_len
    v = dst_axis / dst_len
    src = np.stack([u, [-u[1], u[0]]], axis=1)
    dst = np.stack([v, [-v[1], v[0]]], axis=1)
    m = dst @ np.diag([dst_len / src_len, width_scale]) @ src.T
    t = p0 - m @ a
    warped = cv2.warpAffine(np.array(im), np.hstack([m, t[:, None]]), (W, H), flags=cv2.INTER_LINEAR)
    layer.alpha_composite(Image.fromarray(warped, "RGBA"))


def unit(v, fallback=(0.0, 1.0)):
    n = np.linalg.norm(v)
    return v / n if n > 1e-6 else np.array(fallback)


def background():
    rng = np.random.default_rng(3)
    base = np.full((H, W, 3), (243, 236, 222), np.float32)
    base += rng.normal(0, 3.0, (H, W, 1))
    yy, xx = np.mgrid[0:H, 0:W]
    fall = ((xx - W / 2) / W) ** 2 + ((yy - H * 0.45) / H) ** 2
    base *= (1.0 - 0.22 * fall)[..., None]
    return Image.fromarray(np.clip(base, 0, 255).astype(np.uint8)).convert("RGBA")


def render(poses, vis, parts, out, fps, frames_dir=None):
    xy = poses[..., :2]
    mid = lambda i, j: (xy[:, i] + xy[:, j]) / 2
    shoulders, hips = mid(11, 12), mid(23, 24)
    torso_len = np.median(np.linalg.norm(shoulders - hips, axis=1))
    scale = 390.0 / max(torso_len, 1.0)          # one fixed zoom for the whole clip
    origin = np.median(hips, axis=0)
    target = np.array([W / 2, H * 0.52])
    to_screen = lambda p: (p - origin) * scale + target
    k = 390.0 / 255.0                            # size of drawn parts on screen

    bg = background()
    tmp = frames_dir if frames_dir else tempfile.mkdtemp()
    if frames_dir:
        os.makedirs(frames_dir, exist_ok=True)
    sway = 0.0
    for n in range(len(poses)):
        P = to_screen(xy[n])
        z = poses[n, :, 2]
        sh, hp = to_screen(shoulders[n]), to_screen(hips[n])
        down = unit(hp - sh)
        waist = sh + down * 390

        def arm(layer, s, e, wr, idx):
            if vis[n, e] < 0.3:
                return
            upper = P[s] + unit(P[e] - P[s]) * min(np.linalg.norm(P[e] - P[s]), 300)
            fore = upper + unit(P[wr] - P[e]) * min(np.linalg.norm(P[wr] - P[e]), 280)
            place(layer, parts["upper_arm"], P[s], upper, k * 0.85)
            place(layer, parts["forearm"], upper, fore, k * 0.85)
            place(layer, parts["hand"], fore, fore + unit(P[idx] - P[wr]) * 125, k * 0.85)

        arms = [(11, 13, 15, 19), (12, 14, 16, 20)]
        behind = [a for a in arms if z[a[2]] > z[a[0]] + 0.6 * torso_len]
        figure = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        for a in behind:
            arm(figure, *a)
        # skirt swings a little against sideways hip movement
        vel = (hips[n][0] - hips[max(n - 1, 0)][0]) * scale
        sway = 0.6 * sway + 0.4 * float(np.clip(-vel * 1.6, -110, 110))
        place(figure, parts["skirt"], waist - down * 10, waist + np.array([sway, 660.0]), k)
        place(figure, parts["torso"], sh, waist, k)
        neck = sh - down * 20
        ears = unit(P[7] - P[8], (1.0, 0.0))     # left ear minus right ear
        up = np.array([ears[1], -ears[0]])
        if up[1] > -0.5:                         # turned away or unreliable
            up = -down
        head_c = neck + up * 240 * k * 0.9
        place(figure, parts["head"], neck, head_c, k * 0.9)
        for a in arms:
            if a not in behind:
                arm(figure, *a)

        # white cut-out border and soft shadow
        alpha = figure.getchannel("A")
        rim = Image.fromarray(cv2.dilate(np.array(alpha), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (19, 19))))
        frame = bg.copy()
        shadow = Image.new("RGBA", (W, H), (60, 40, 20, 0))
        shadow.putalpha(rim.point(lambda a: a * 90 // 255).filter(ImageFilter.GaussianBlur(14)))
        frame.alpha_composite(shadow, (14, 20))
        white = Image.new("RGBA", (W, H), (255, 255, 255, 0))
        white.putalpha(rim)
        frame.alpha_composite(white)
        frame.alpha_composite(figure)
        frame.convert("RGB").save(os.path.join(tmp, f"{n:05d}.png"), compress_level=1)

    if not frames_dir:
        subprocess.run([
            _find_ffmpeg(), "-y", "-loglevel", "error", "-framerate", str(fps),
            "-i", os.path.join(tmp, "%05d.png"), "-r", "30",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", out], check=True)
        shutil.rmtree(tmp)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--video")
    ap.add_argument("--model")
    ap.add_argument("--out", default="puppet.mp4")
    ap.add_argument("--parts")
    ap.add_argument("--export-parts")
    ap.add_argument("--frames-dir", help="save rendered PNG frames here and skip ffmpeg encoding")
    ap.add_argument("--start", type=float, default=0)
    ap.add_argument("--seconds", type=float, default=0, help="0 = to the end")
    ap.add_argument("--fps", type=int, default=10, help="poses per second")
    a = ap.parse_args()
    if a.export_parts:
        export_parts(a.export_parts)
        print("Parts written to", a.export_parts)
        return
    if not a.video or not a.model:
        ap.error("--video and --model are required")
    poses, vis = read_poses(a.video, a.model, a.start, a.seconds, a.fps)
    render(poses, vis, load_parts(a.parts), a.out, a.fps, frames_dir=a.frames_dir)
    if a.frames_dir:
        print("Saved frames to", a.frames_dir)
    else:
        print("Saved", a.out)


if __name__ == "__main__":
    main()
