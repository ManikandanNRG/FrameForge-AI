"""Modular 2D Stickman Pose Renderer for Cinema Scene Sketch Studio.

Converts MediaPipe 33-joint pose sequences into crisp 2x-supersampled animated
stickman cards across 5 approved character styles:
  1. classic_hollow   — Seamless hollow white outline (DANCE 1..5 style, no waves)
  2. cap_mascot       — Baseball cap sticker mascot w/ wedge torso & thumb/finger hands
  3. hiphop_thin      — Razor-clean 100% connected thin single-line stickman
  4. sketch_mannequin — Artist pencil-sketch mannequin w/ 3D head & floor hatching
  5. solid_line       — Iconic solid black stickman (Pivot / FlipaClip style)
"""

from __future__ import annotations

import math
import os
from typing import List, Optional, Tuple

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision as mp_vision

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_POSE_MODEL = os.path.join(SCRIPT_DIR, "assets", "models", "pose_landmarker_heavy.task")

VALID_STICKMAN_TYPES = (
    "classic_hollow",
    "cap_mascot",
    "hiphop_thin",
    "sketch_mannequin",
    "solid_line",
)

INK = (16, 16, 20)
SOLID_BLK = (8, 8, 10)
PENCIL_DARK = (32, 32, 36)
PENCIL_MID = (86, 86, 94)
PENCIL_LIGHT = (146, 146, 156)
PENCIL_FAINT = (196, 196, 204)
PAPER_WHITE = (249, 248, 244)
STICKER_BG = (242, 243, 246)


def _quad_curve_pts(p0, p1, p2, n: int = 18) -> np.ndarray:
    p0 = np.asarray(p0, np.float32)
    p1 = np.asarray(p1, np.float32)
    p2 = np.asarray(p2, np.float32)
    t = np.linspace(0.0, 1.0, n, dtype=np.float32)[:, None]
    return ((1.0 - t) ** 2) * p0 + 2.0 * (1.0 - t) * t * p1 + (t ** 2) * p2


def _soft_bend_curve(p_a, p_b, p_c, bend_push: float = 0.14, n: int = 18) -> np.ndarray:
    p_a = np.asarray(p_a, np.float32)
    p_b = np.asarray(p_b, np.float32)
    p_c = np.asarray(p_c, np.float32)
    mid = (p_a + p_c) * 0.5
    vec = p_b - mid
    if float(np.linalg.norm(vec)) < 6.0:
        d = p_c - p_a
        dl = max(1.0, float(np.linalg.norm(d)))
        perp = np.array([-d[1], d[0]], dtype=np.float32) / dl
        ctrl = mid + perp * (dl * bend_push)
    else:
        ctrl = p_b + vec * 0.18
    return _quad_curve_pts(p_a, ctrl, p_c, n=n)


def _draw_poly_thick(img: np.ndarray, pts: np.ndarray, color: Tuple[int, int, int], thick: float, ss: int = 2) -> None:
    arr = np.round(pts * ss).astype(np.int32).reshape(-1, 1, 2)
    t = max(1, int(round(thick * ss)))
    cv2.polylines(img, [arr], False, color, thickness=t, lineType=cv2.LINE_AA)
    r = max(1, t // 2)
    cv2.circle(img, (int(arr[0, 0, 0]), int(arr[0, 0, 1])), r, color, -1, cv2.LINE_AA)
    cv2.circle(img, (int(arr[-1, 0, 0]), int(arr[-1, 0, 1])), r, color, -1, cv2.LINE_AA)


def _draw_tapered_limb_fill(
    img: np.ndarray,
    pts: np.ndarray,
    w_start: float,
    w_end: float,
    color: Tuple[int, int, int],
    ss: int = 2,
) -> Tuple[np.ndarray, np.ndarray]:
    n = len(pts)
    tan = np.gradient(pts, axis=0)
    tlen = np.maximum(1.0, np.linalg.norm(tan, axis=1, keepdims=True))
    nrm = np.stack([-tan[:, 1], tan[:, 0]], axis=1) / tlen
    radii = np.linspace(w_start * 0.5, w_end * 0.5, n, dtype=np.float32)[:, None]
    left_edge = pts + nrm * radii
    right_edge = (pts - nrm * radii)[::-1]
    poly = np.vstack([left_edge, right_edge])
    p_ss = np.round(poly * ss).astype(np.int32).reshape(-1, 1, 2)
    cv2.fillPoly(img, [p_ss], color, cv2.LINE_AA)
    cv2.circle(
        img,
        (int(round(pts[0, 0] * ss)), int(round(pts[0, 1] * ss))),
        max(1, int(round(w_start * 0.5 * ss))),
        color,
        -1,
        cv2.LINE_AA,
    )
    cv2.circle(
        img,
        (int(round(pts[-1, 0] * ss)), int(round(pts[-1, 1] * ss))),
        max(1, int(round(w_end * 0.5 * ss))),
        color,
        -1,
        cv2.LINE_AA,
    )
    return left_edge, right_edge[::-1]


def _draw_sketch_stroke(
    img: np.ndarray,
    pts: np.ndarray,
    rng: np.random.Generator,
    base_thick: float = 2.4,
    ss: int = 2,
    passes: int = 3,
    dark_col: Tuple[int, int, int] = PENCIL_DARK,
) -> None:
    for k in range(passes):
        jitter = rng.normal(0.0, 0.95 * (0.45 + 0.35 * k), size=pts.shape).astype(np.float32)
        col = dark_col if k == 0 else (PENCIL_MID if k == 1 else PENCIL_LIGHT)
        tw = base_thick * (1.0 if k == 0 else (0.62 if k == 1 else 0.45))
        arr = np.round((pts + jitter) * ss).astype(np.int32).reshape(-1, 1, 2)
        cv2.polylines(img, [arr], False, col, thickness=max(1, int(round(tw * ss))), lineType=cv2.LINE_AA)


def _draw_hatch_floor(img: np.ndarray, cx: float, fy: float, rx: float, color=INK, ss: int = 2, mode: str = "classic") -> None:
    if mode == "pencil":
        rng_f = np.random.default_rng(77)
        for row in range(12):
            off_y = (row - 5.0) * 1.9
            span = rx * (0.98 - 0.045 * abs(row - 5.0))
            x0 = cx - span + rng_f.uniform(-14, 14)
            x1 = cx + span + rng_f.uniform(-14, 14)
            col = PENCIL_DARK if abs(row - 5) <= 2 else (PENCIL_MID if abs(row - 5) <= 4 else PENCIL_LIGHT)
            th = max(1, int(round((2.4 if abs(row - 5) <= 2 else 1.4) * ss)))
            cv2.line(
                img,
                (int(round(x0 * ss)), int(round((fy + off_y) * ss))),
                (int(round(x1 * ss)), int(round((fy + off_y + rng_f.uniform(-1.5, 1.5)) * ss))),
                col,
                th,
                cv2.LINE_AA,
            )
    else:
        xs = np.linspace(cx - rx, cx + rx, 7)
        for x0 in xs:
            p0 = (int(round((x0 - 11) * ss)), int(round((fy + 7) * ss)))
            p1 = (int(round((x0 + 13) * ss)), int(round((fy - 4) * ss)))
            cv2.line(img, p0, p1, color, max(2, int(round(2.9 * ss))), cv2.LINE_AA)


def _draw_cartoon_hand(
    img: np.ndarray,
    wrist: np.ndarray,
    hand_dir: np.ndarray,
    thumb_side: float,
    scale_r: float,
    color: Tuple[int, int, int],
    pad: float = 0.0,
    ss: int = 2,
) -> None:
    ln = max(1.0, float(np.linalg.norm(hand_dir)))
    u = np.asarray(hand_dir, np.float32) / ln
    n = np.array([-u[1], u[0]], dtype=np.float32) * float(thumb_side)
    ang = math.degrees(math.atan2(float(u[1]), float(u[0])))

    palm_c = wrist + u * (scale_r * 0.56)
    cv2.ellipse(
        img,
        (int(round(palm_c[0] * ss)), int(round(palm_c[1] * ss))),
        (int(round((scale_r * 0.68 + pad * 0.5) * ss)), int(round((scale_r * 0.48 + pad * 0.5) * ss))),
        ang,
        0,
        360,
        color,
        -1,
        cv2.LINE_AA,
    )
    thumb_base = wrist + u * (scale_r * 0.30) + n * (scale_r * 0.30)
    thumb_tip = wrist + u * (scale_r * 0.66) + n * (scale_r * 0.80)
    cv2.line(
        img,
        (int(round(thumb_base[0] * ss)), int(round(thumb_base[1] * ss))),
        (int(round(thumb_tip[0] * ss)), int(round(thumb_tip[1] * ss))),
        color,
        max(2, int(round((scale_r * 0.38 + pad * 0.6) * ss))),
        cv2.LINE_AA,
    )
    cv2.circle(
        img,
        (int(round(thumb_tip[0] * ss)), int(round(thumb_tip[1] * ss))),
        max(2, int(round((scale_r * 0.19 + pad * 0.3) * ss))),
        color,
        -1,
        cv2.LINE_AA,
    )
    for f_off, f_len in ((-0.26, 0.98), (0.02, 1.12), (0.28, 0.94)):
        f_base = palm_c + n * (scale_r * f_off) + u * (scale_r * 0.25)
        f_tip = wrist + n * (scale_r * f_off * 1.05) + u * (scale_r * f_len)
        cv2.line(
            img,
            (int(round(f_base[0] * ss)), int(round(f_base[1] * ss))),
            (int(round(f_tip[0] * ss)), int(round(f_tip[1] * ss))),
            color,
            max(2, int(round((scale_r * 0.24 + pad * 0.45) * ss))),
            cv2.LINE_AA,
        )
        cv2.circle(
            img,
            (int(round(f_tip[0] * ss)), int(round(f_tip[1] * ss))),
            max(1, int(round((scale_r * 0.12 + pad * 0.22) * ss))),
            color,
            -1,
            cv2.LINE_AA,
        )


def _draw_teardrop_shoe(img: np.ndarray, ankle: np.ndarray, toe: np.ndarray, shoe_len: float, shoe_w: float, color, ss: int = 2) -> None:
    vec = toe - ankle
    ln = max(1.0, float(np.linalg.norm(vec)))
    u = vec / ln
    c_heel = ankle + u * (shoe_len * 0.08)
    c_toe = ankle + u * (shoe_len * 0.72)
    ang = math.degrees(math.atan2(float(u[1]), float(u[0])))
    cv2.ellipse(
        img,
        (int(round(c_toe[0] * ss)), int(round(c_toe[1] * ss))),
        (int(round(shoe_len * 0.42 * ss)), int(round(shoe_w * 0.55 * ss))),
        ang,
        0,
        360,
        color,
        -1,
        cv2.LINE_AA,
    )
    cv2.line(
        img,
        (int(round(c_heel[0] * ss)), int(round(c_heel[1] * ss))),
        (int(round(c_toe[0] * ss)), int(round(c_toe[1] * ss))),
        color,
        max(2, int(round(shoe_w * 0.90 * ss))),
        cv2.LINE_AA,
    )


def _enforce_min_seg(p_start: np.ndarray, p_end: np.ndarray, min_len: float, fallback_dir: np.ndarray) -> np.ndarray:
    vec = p_end - p_start
    ln = float(np.linalg.norm(vec))
    if ln >= min_len:
        return p_end
    if ln < 2.0:
        d = np.asarray(fallback_dir, np.float32)
        d = d / max(1e-4, float(np.linalg.norm(d)))
    else:
        d = vec / ln
    return p_start + d * min_len


def _build_bean_torso(sh_l, sh_r, hip_l, hip_r, waist_pinch: float = 0.76, round_top: float = 0.14) -> np.ndarray:
    sh_mid = (sh_l + sh_r) * 0.5
    hip_mid = (hip_l + hip_r) * 0.5
    axis = hip_mid - sh_mid
    w_mid = sh_mid * 0.44 + hip_mid * 0.56
    wl = w_mid + ((sh_l * 0.44 + hip_l * 0.56) - w_mid) * waist_pinch
    wr = w_mid + ((sh_r * 0.44 + hip_r * 0.56) - w_mid) * waist_pinch
    left_c = _quad_curve_pts(sh_l, wl, hip_l, n=10)
    right_c = _quad_curve_pts(hip_r, wr, sh_r, n=10)
    top_c = _quad_curve_pts(sh_r, sh_mid - axis * round_top, sh_l, n=8)
    bot_c = _quad_curve_pts(hip_l, hip_mid + axis * 0.12, hip_r, n=8)
    return np.vstack([left_c[:-1], bot_c[:-1], right_c[:-1], top_c[:-1]])


def _extract_hero_poses(frames: List[np.ndarray], shot_starts: Optional[List[int]] = None, pose_model_path: str = DEFAULT_POSE_MODEL) -> List[np.ndarray]:
    if not os.path.exists(pose_model_path):
        raise FileNotFoundError(f"Missing MediaPipe Pose model: {pose_model_path}")
    n = len(frames)
    raw_poses: List[Optional[np.ndarray]] = [None] * n
    opts = mp_vision.PoseLandmarkerOptions(
        base_options=mp_python.BaseOptions(model_asset_path=pose_model_path),
        running_mode=mp_vision.RunningMode.IMAGE,
        num_poses=1,
        min_pose_detection_confidence=0.32,
        min_pose_presence_confidence=0.32,
    )
    with mp_vision.PoseLandmarker.create_from_options(opts) as det:
        for i, fr in enumerate(frames):
            h_i, w_i = fr.shape[:2]
            res = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(fr)))
            if res and res.pose_landmarks:
                lm = res.pose_landmarks[0]
                raw_poses[i] = np.array(
                    [[p.x * w_i, p.y * h_i, float(getattr(p, "visibility", 1.0))] for p in lm],
                    dtype=np.float32,
                )

    valid_idxs = [i for i, p in enumerate(raw_poses) if p is not None]
    if not valid_idxs:
        raise RuntimeError("No dancer/person poses detected in this video clip for Stickman animation.")

    filled: List[np.ndarray] = []
    for i in range(n):
        if raw_poses[i] is not None:
            filled.append(raw_poses[i].copy())
        else:
            left = max((j for j in valid_idxs if j < i), default=valid_idxs[0])
            right = min((j for j in valid_idxs if j > i), default=valid_idxs[-1])
            if left == right:
                filled.append(raw_poses[left].copy())
            else:
                t = (i - left) / float(right - left)
                filled.append(raw_poses[left] * (1.0 - t) + raw_poses[right] * t)

    cuts = sorted({0, n, *(int(s) for s in (shot_starts or []) if 0 < int(s) < n)})
    smoothed = [p.copy() for p in filled]
    for a, b in zip(cuts[:-1], cuts[1:]):
        for i in range(a, b):
            if a < i < b - 1:
                xy = 0.22 * filled[i - 1][:, :2] + 0.56 * filled[i][:, :2] + 0.22 * filled[i + 1][:, :2]
                smoothed[i][:, :2] = xy
    return smoothed


def _fit_pose_points(
    pose: np.ndarray,
    out_w: int,
    out_h: int,
    scale_box_h: float,
    floor_y_frac: float,
    ref_torso_px: float,
) -> Tuple[dict, float, float]:
    l_sh, r_sh = pose[11, :2], pose[12, :2]
    l_hip, r_hip = pose[23, :2], pose[24, :2]
    sh_mid = (l_sh + r_sh) * 0.5
    hip_mid = (l_hip + r_hip) * 0.5
    torso_len = max(30.0, float(math.hypot(sh_mid[0] - hip_mid[0], sh_mid[1] - hip_mid[1])))
    use_torso = max(30.0, float(ref_torso_px))
    scale = (out_h * scale_box_h * 0.30) / use_torso

    cx_src = float(hip_mid[0])
    foot_ys = [float(pose[k, 1]) for k in (27, 28, 29, 30, 31, 32) if pose[k, 2] > 0.25]
    floor_src = max(foot_ys) if foot_ys else float(max(pose[27, 1], pose[28, 1]))
    cx_dst = out_w * 0.50
    floor_y = out_h * floor_y_frac

    pts = {}
    for k in (0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28):
        px = cx_dst + (float(pose[k, 0]) - cx_src) * scale
        py = floor_y + (float(pose[k, 1]) - floor_src) * scale
        pts[k] = np.array([px, py], dtype=np.float32)

    torso_m = max(48.0, float(torso_len * scale))
    return pts, torso_m, floor_y


def _stylize_dance_pose(pts: dict, torso_m: float) -> Tuple[dict, np.ndarray, np.ndarray]:
    p = {k: v.copy().astype(np.float32) for k, v in pts.items()}
    sh_mid = (p[11] + p[12]) * 0.5
    hip_mid = (p[23] + p[24]) * 0.5
    axis_up = sh_mid - hip_mid
    alen = max(1.0, float(np.linalg.norm(axis_up)))
    u_up = axis_up / alen
    u_right = np.array([-u_up[1], u_up[0]], dtype=np.float32)
    if float(np.dot(p[12] - p[11], u_right)) < 0:
        u_right = -u_right

    lean = float(np.dot(sh_mid - hip_mid, u_right))
    p[11] += u_right * (lean * 0.24)
    p[12] += u_right * (lean * 0.24)
    sh_mid = (p[11] + p[12]) * 0.5

    min_upper = torso_m * 0.42
    min_fore = torso_m * 0.44
    min_el_x = torso_m * 0.48
    for sh_k, el_k, wr_k in ((11, 13, 15), (12, 14, 16)):
        cur_side = -1.0 if float(np.dot(p[sh_k] - sh_mid, u_right)) < 0 else 1.0
        el_dx = float(np.dot(p[el_k] - hip_mid, u_right)) * cur_side
        if el_dx < min_el_x:
            p[el_k] += u_right * (cur_side * (min_el_x - el_dx) * 0.92)
        p[el_k] = _enforce_min_seg(p[sh_k], p[el_k], min_upper, u_right * cur_side - u_up * 0.45)
        p[wr_k] = _enforce_min_seg(p[el_k], p[wr_k], min_fore, u_right * cur_side * 0.85 - u_up * 0.52)

        wr_dx = float(np.dot(p[wr_k] - hip_mid, u_right)) * cur_side
        if wr_dx < torso_m * 0.40 and p[wr_k][1] > sh_mid[1] + torso_m * 0.20:
            p[wr_k] += u_right * (cur_side * (torso_m * 0.40 - wr_dx) * 0.95)
            p[wr_k] = _enforce_min_seg(p[el_k], p[wr_k], min_fore, u_right * cur_side - u_up * 0.25)

    ank_dist = abs(float(np.dot(p[28] - p[27], u_right)))
    min_ank = torso_m * 0.56
    if ank_dist < min_ank:
        push = (min_ank - ank_dist) * 0.5
        s_l = -1.0 if float(np.dot(p[27] - p[28], u_right)) <= 0 else 1.0
        p[27] += u_right * (s_l * push)
        p[28] -= u_right * (s_l * push)
        p[25] += u_right * (s_l * push * 0.70)
        p[26] -= u_right * (s_l * push * 0.70)

    return p, u_up, u_right


def render_stickman_frame(
    pose: np.ndarray,
    stickman_type: str,
    out_w: int,
    out_h: int,
    ref_torso_px: float,
    show_face: bool = True,
    seed: int = 0,
    floor_y_frac: float = 0.82,
    scale_box_h: float = 0.59,
    paper_rgb: Tuple[int, int, int] = PAPER_WHITE,
) -> np.ndarray:
    design = stickman_type if stickman_type in VALID_STICKMAN_TYPES else "classic_hollow"
    ss = 2
    bg = STICKER_BG if design == "cap_mascot" else paper_rgb
    canvas = np.full((out_h * ss, out_w * ss, 3), bg, dtype=np.uint8)
    rng = np.random.default_rng(seed * 41 + 19)

    raw_pts, torso_m, floor_y = _fit_pose_points(pose, out_w, out_h, scale_box_h, floor_y_frac, ref_torso_px)
    pts, u_up, u_right = _stylize_dance_pose(raw_pts, torso_m)

    min_ank_y = max(float(pts[27][1]), float(pts[28][1]))
    shift_y = float(floor_y - min_ank_y) if abs(floor_y - min_ank_y) < torso_m * 0.60 else 0.0
    if abs(shift_y) > 0.5:
        for k in pts:
            pts[k][1] += shift_y

    sh_l, sh_r = pts[11], pts[12]
    hip_l, hip_r = pts[23], pts[24]
    sh_mid = (sh_l + sh_r) * 0.5
    hip_mid = (hip_l + hip_r) * 0.5
    nose = pts[0]

    sh_half = max(torso_m * 0.21, min(torso_m * 0.26, abs(float(np.dot(sh_r - sh_l, u_right))) * 0.5))
    hip_half = max(torso_m * 0.17, min(torso_m * 0.22, abs(float(np.dot(hip_r - hip_l, u_right))) * 0.5))
    t_sh_l = sh_mid - u_right * sh_half
    t_sh_r = sh_mid + u_right * sh_half
    t_hip_l = hip_mid - u_right * hip_half
    t_hip_r = hip_mid + u_right * hip_half

    neck_vec = nose - sh_mid
    nlen = max(1.0, float(np.linalg.norm(neck_vec)))
    neck_u = neck_vec / nlen
    head_tilt_deg = math.degrees(math.atan2(float(neck_u[0]), float(-neck_u[1]))) * 0.55
    face_turn = float(np.clip((nose[0] - sh_mid[0]) / max(18.0, torso_m * 0.58), -0.55, 0.55))

    arm_l = _soft_bend_curve(t_sh_l, pts[13], pts[15], bend_push=-0.16)
    arm_r = _soft_bend_curve(t_sh_r, pts[14], pts[16], bend_push=0.16)
    leg_l = _soft_bend_curve(t_hip_l * 0.72 + hip_mid * 0.28, pts[25], pts[27], bend_push=-0.10)
    leg_r = _soft_bend_curve(t_hip_r * 0.72 + hip_mid * 0.28, pts[26], pts[28], bend_push=0.10)
    spine_sway = float(np.clip(np.dot(nose - sh_mid, u_right) * 0.28, -torso_m * 0.11, torso_m * 0.11))
    spine_mid = (sh_mid + hip_mid) * 0.5 + u_right * spine_sway
    spine_c = _quad_curve_pts(hip_mid, spine_mid, sh_mid, n=16)

    def _rot_pt(center, lx, ly):
        rad_t = math.radians(head_tilt_deg)
        ct, st = math.cos(rad_t), math.sin(rad_t)
        return np.array([center[0] + lx * ct - ly * st, center[1] + lx * st + ly * ct], dtype=np.float32)

    left_ank_is_27 = float(pts[27][0]) <= float(pts[28][0])
    toe_l = np.array([pts[27][0] + (-1.0 if left_ank_is_27 else 1.0) * torso_m * 0.22, pts[27][1] + 2.0], dtype=np.float32)
    toe_r = np.array([pts[28][0] + (1.0 if left_ank_is_27 else -1.0) * torso_m * 0.22, pts[28][1] + 2.0], dtype=np.float32)

    if design == "classic_hollow":
        head_r = max(22.0, torso_m * 0.36)
        head_c = sh_mid + neck_u * (head_r * 1.12)
        stroke = max(4.5, torso_m * 0.048)
        limb_out = torso_m * 0.195
        in_limb = max(4.0, limb_out - stroke * 2.0)

        torso_poly = _build_bean_torso(t_sh_l, t_sh_r, t_hip_l, t_hip_r, waist_pinch=0.80, round_top=0.16)
        tp_ss = np.round(torso_poly * ss).astype(np.int32).reshape(-1, 1, 2)
        _draw_hatch_floor(canvas, float(hip_mid[0]), floor_y + 14, head_r * 1.85, color=INK, ss=ss, mode="classic")

        arms_info = [
            (arm_l, abs(float(np.dot(pts[15] - hip_mid, u_right))) < torso_m * 0.26),
            (arm_r, abs(float(np.dot(pts[16] - hip_mid, u_right))) < torso_m * 0.26),
        ]
        cv2.fillPoly(canvas, [tp_ss], INK, cv2.LINE_AA)
        cv2.polylines(canvas, [tp_ss], True, INK, max(2, int(round(stroke * 2.15 * ss))), cv2.LINE_AA)
        _draw_poly_thick(canvas, np.vstack([sh_mid, head_c]), INK, torso_m * 0.24, ss=ss)
        for lc in (leg_l, leg_r):
            _draw_poly_thick(canvas, lc, INK, limb_out, ss=ss)
        for lc, crosses in arms_info:
            if not crosses:
                _draw_poly_thick(canvas, lc, INK, limb_out, ss=ss)
        _draw_poly_thick(canvas, np.vstack([pts[27], toe_l]), INK, limb_out * 0.90, ss=ss)
        _draw_poly_thick(canvas, np.vstack([pts[28], toe_r]), INK, limb_out * 0.90, ss=ss)

        cv2.fillPoly(canvas, [tp_ss], paper_rgb, cv2.LINE_AA)
        _draw_poly_thick(canvas, np.vstack([sh_mid, head_c]), paper_rgb, max(3.0, torso_m * 0.24 - stroke * 2.0), ss=ss)
        for lc in (leg_l, leg_r):
            _draw_poly_thick(canvas, lc, paper_rgb, in_limb, ss=ss)
        for lc, crosses in arms_info:
            if not crosses:
                _draw_poly_thick(canvas, lc, paper_rgb, in_limb, ss=ss)
        _draw_poly_thick(canvas, np.vstack([pts[27], toe_l]), paper_rgb, in_limb * 0.86, ss=ss)
        _draw_poly_thick(canvas, np.vstack([pts[28], toe_r]), paper_rgb, in_limb * 0.86, ss=ss)

        for lc, crosses in arms_info:
            if crosses:
                _draw_poly_thick(canvas, lc, INK, limb_out, ss=ss)
                _draw_poly_thick(canvas, lc, paper_rgb, in_limb, ss=ss)

        hc_ss = (int(round(head_c[0] * ss)), int(round(head_c[1] * ss)))
        hr_ss = int(round(head_r * ss))
        cv2.circle(canvas, hc_ss, hr_ss, paper_rgb, -1, cv2.LINE_AA)
        cv2.circle(canvas, hc_ss, hr_ss, INK, max(3, int(round(stroke * 1.02 * ss))), cv2.LINE_AA)

        if show_face:
            fx = face_turn * head_r * 0.30
            eye_l = _rot_pt(head_c, -head_r * 0.28 + fx, -head_r * 0.08)
            eye_r = _rot_pt(head_c, head_r * 0.28 + fx, -head_r * 0.08)
            smile_c = _rot_pt(head_c, fx, head_r * 0.16)
            cv2.ellipse(canvas, (int(round(eye_l[0] * ss)), int(round(eye_l[1] * ss))),
                        (max(2, int(round(head_r * 0.10 * ss))), max(3, int(round(head_r * 0.14 * ss)))),
                        head_tilt_deg, 0, 360, INK, -1, cv2.LINE_AA)
            cv2.ellipse(canvas, (int(round(eye_r[0] * ss)), int(round(eye_r[1] * ss))),
                        (max(2, int(round(head_r * 0.10 * ss))), max(3, int(round(head_r * 0.14 * ss)))),
                        head_tilt_deg, 0, 360, INK, -1, cv2.LINE_AA)
            cv2.ellipse(canvas, (int(round(smile_c[0] * ss)), int(round(smile_c[1] * ss))),
                        (max(4, int(round(head_r * 0.34 * ss))), max(3, int(round(head_r * 0.22 * ss)))),
                        head_tilt_deg, 22, 158, INK, max(2, int(round(stroke * 0.85 * ss))), cv2.LINE_AA)

    elif design == "cap_mascot":
        head_r = max(26.0, torso_m * 0.44)
        lt = max(4.6, torso_m * 0.056)
        neck_base = sh_mid + u_up * (torso_m * 0.04)
        head_c = neck_base + neck_u * (head_r * 1.16)

        tri_half = max(torso_m * 0.31, min(torso_m * 0.38, abs(float(np.dot(hip_r - hip_l, u_right))) * 0.85))
        bot_l = hip_mid - u_right * tri_half
        bot_r = hip_mid + u_right * tri_half
        side_l = _quad_curve_pts(neck_base, (neck_base + bot_l) * 0.5 - u_right * (torso_m * 0.04), bot_l, n=12)
        bot_c = _quad_curve_pts(bot_l, hip_mid - u_up * (torso_m * 0.04), bot_r, n=12)
        side_r = _quad_curve_pts(bot_r, (neck_base + bot_r) * 0.5 + u_right * (torso_m * 0.04), neck_base, n=12)
        torso_loop = np.vstack([side_l[:-1], bot_c[:-1], side_r[:-1]])

        arm_l_2 = _soft_bend_curve(neck_base, pts[13], pts[15], bend_push=-0.16)
        arm_r_2 = _soft_bend_curve(neck_base, pts[14], pts[16], bend_push=0.16)
        leg_l_2 = _soft_bend_curve(hip_mid - u_right * (tri_half * 0.58), pts[25], pts[27], bend_push=-0.08)
        leg_r_2 = _soft_bend_curve(hip_mid + u_right * (tri_half * 0.58), pts[26], pts[28], bend_push=0.08)

        cv2.ellipse(
            canvas,
            (int(round(hip_mid[0] * ss)), int(round((floor_y + 10) * ss))),
            (int(round(tri_half * 1.55 * ss)), int(round(torso_m * 0.085 * ss))),
            0,
            0,
            360,
            (224, 226, 230),
            -1,
            cv2.LINE_AA,
        )

        def draw_sticker_layer(is_halo: bool) -> None:
            col = (255, 255, 255) if is_halo else INK
            pad = torso_m * 0.24 if is_halo else 0.0
            lw = lt + pad

            _draw_poly_thick(canvas, np.vstack([neck_base, head_c - neck_u * (head_r * 0.90)]), col, lw, ss=ss)
            for lc in (leg_l_2, leg_r_2):
                _draw_poly_thick(canvas, lc, col, lw, ss=ss)
            _draw_teardrop_shoe(canvas, pts[27], toe_l, torso_m * 0.28, torso_m * 0.145 + pad * 0.65, col, ss=ss)
            _draw_teardrop_shoe(canvas, pts[28], toe_r, torso_m * 0.28, torso_m * 0.145 + pad * 0.65, col, ss=ss)

            t_ss = np.round(torso_loop * ss).astype(np.int32).reshape(-1, 1, 2)
            cv2.fillPoly(canvas, [t_ss], (255, 255, 255), cv2.LINE_AA)
            cv2.polylines(canvas, [t_ss], True, col, max(2, int(round(lw * ss))), cv2.LINE_AA)

            for lc, side_s in ((arm_l_2, 1.0), (arm_r_2, -1.0)):
                _draw_poly_thick(canvas, lc, col, lw, ss=ss)
                _draw_cartoon_hand(canvas, lc[-1], lc[-1] - lc[-4], side_s, head_r * 0.34, col, pad=pad * 0.55, ss=ss)

            hc_ss = (int(round(head_c[0] * ss)), int(round(head_c[1] * ss)))
            hr_ss = int(round(head_r * ss))
            if is_halo:
                cv2.circle(canvas, hc_ss, int(round((head_r + pad * 0.62) * ss)), (255, 255, 255), -1, cv2.LINE_AA)
            else:
                cv2.circle(canvas, hc_ss, hr_ss, (255, 255, 255), -1, cv2.LINE_AA)
                cv2.circle(canvas, hc_ss, hr_ss, INK, max(3, int(round(lt * 1.15 * ss))), cv2.LINE_AA)

            cap_base = _rot_pt(head_c, 0.0, -head_r * 0.50)
            cap_rx = int(round(head_r * 0.90 * ss))
            cap_ry = int(round(head_r * 0.72 * ss))
            cb_ss = (int(round(cap_base[0] * ss)), int(round(cap_base[1] * ss)))
            visor_c = _rot_pt(head_c, head_r * (0.48 + face_turn * 0.25), -head_r * 0.54)
            vc_ss = (int(round(visor_c[0] * ss)), int(round(visor_c[1] * ss)))
            if is_halo:
                cv2.ellipse(canvas, cb_ss, (int(round(cap_rx + pad * 0.52 * ss)), int(round(cap_ry + pad * 0.52 * ss))),
                            head_tilt_deg, 172, 368, (255, 255, 255), -1, cv2.LINE_AA)
                cv2.ellipse(canvas, vc_ss, (int(round((head_r * 0.56 + pad * 0.48) * ss)), int(round((head_r * 0.22 + pad * 0.48) * ss))),
                            head_tilt_deg + 10, 0, 360, (255, 255, 255), -1, cv2.LINE_AA)
            else:
                cv2.ellipse(canvas, cb_ss, (cap_rx, cap_ry), head_tilt_deg, 180, 360, (255, 255, 255), -1, cv2.LINE_AA)
                cv2.ellipse(canvas, cb_ss, (cap_rx, cap_ry), head_tilt_deg, 180, 360, INK, max(2, int(round(lt * 0.98 * ss))), cv2.LINE_AA)
                brim_band = _quad_curve_pts(_rot_pt(head_c, -head_r * 0.90, -head_r * 0.50),
                                            _rot_pt(head_c, 0.0, -head_r * 0.68),
                                            _rot_pt(head_c, head_r * 0.90, -head_r * 0.50), n=14)
                _draw_poly_thick(canvas, brim_band, INK, lt * 0.92, ss=ss)
                cv2.ellipse(canvas, cb_ss, (int(round(head_r * 0.44 * ss)), cap_ry), head_tilt_deg, 180, 360, INK, max(2, int(round(lt * 0.62 * ss))), cv2.LINE_AA)
                btn = _rot_pt(head_c, 0.0, -head_r * 1.24)
                cv2.line(canvas, (int(round(btn[0] * ss)), int(round(btn[1] * ss))),
                         (int(round(_rot_pt(head_c, 0.0, -head_r * 0.60)[0] * ss)), int(round(_rot_pt(head_c, 0.0, -head_r * 0.60)[1] * ss))),
                         INK, max(2, int(round(lt * 0.56 * ss))), cv2.LINE_AA)
                cv2.circle(canvas, (int(round(btn[0] * ss)), int(round(btn[1] * ss))), max(2, int(round(head_r * 0.095 * ss))), INK, -1, cv2.LINE_AA)
                cv2.ellipse(canvas, vc_ss, (int(round(head_r * 0.54 * ss)), int(round(head_r * 0.16 * ss))),
                            head_tilt_deg + 10, 0, 360, (255, 255, 255), -1, cv2.LINE_AA)
                cv2.ellipse(canvas, vc_ss, (int(round(head_r * 0.54 * ss)), int(round(head_r * 0.16 * ss))),
                            head_tilt_deg + 10, 0, 360, INK, max(2, int(round(lt * 0.92 * ss))), cv2.LINE_AA)
                if show_face:
                    fx = face_turn * head_r * 0.34
                    brow_l = _rot_pt(head_c, -head_r * 0.32 + fx, -head_r * 0.18)
                    brow_r = _rot_pt(head_c, head_r * 0.32 + fx, -head_r * 0.18)
                    eye_l = _rot_pt(head_c, -head_r * 0.28 + fx, head_r * 0.04)
                    eye_r = _rot_pt(head_c, head_r * 0.28 + fx, head_r * 0.04)
                    smile_c = _rot_pt(head_c, fx, head_r * 0.26)
                    cv2.ellipse(canvas, (int(round(brow_l[0] * ss)), int(round(brow_l[1] * ss))),
                                (max(3, int(round(head_r * 0.15 * ss))), max(2, int(round(head_r * 0.09 * ss)))),
                                head_tilt_deg - 10, 195, 345, INK, max(2, int(round(lt * 0.62 * ss))), cv2.LINE_AA)
                    cv2.ellipse(canvas, (int(round(brow_r[0] * ss)), int(round(brow_r[1] * ss))),
                                (max(3, int(round(head_r * 0.15 * ss))), max(2, int(round(head_r * 0.09 * ss)))),
                                head_tilt_deg + 10, 195, 345, INK, max(2, int(round(lt * 0.62 * ss))), cv2.LINE_AA)
                    cv2.ellipse(canvas, (int(round(eye_l[0] * ss)), int(round(eye_l[1] * ss))),
                                (max(2, int(round(head_r * 0.095 * ss))), max(3, int(round(head_r * 0.13 * ss)))),
                                head_tilt_deg, 0, 360, INK, -1, cv2.LINE_AA)
                    cv2.ellipse(canvas, (int(round(eye_r[0] * ss)), int(round(eye_r[1] * ss))),
                                (max(2, int(round(head_r * 0.095 * ss))), max(3, int(round(head_r * 0.13 * ss)))),
                                head_tilt_deg, 0, 360, INK, -1, cv2.LINE_AA)
                    cv2.ellipse(canvas, (int(round(smile_c[0] * ss)), int(round(smile_c[1] * ss))),
                                (max(4, int(round(head_r * 0.34 * ss))), max(3, int(round(head_r * 0.22 * ss)))),
                                head_tilt_deg, 22, 158, INK, max(2, int(round(lt * 0.85 * ss))), cv2.LINE_AA)

        draw_sticker_layer(is_halo=True)
        draw_sticker_layer(is_halo=False)

    elif design == "hiphop_thin":
        head_r = max(22.0, torso_m * 0.36)
        lt = max(3.2, torso_m * 0.036)
        neck = sh_mid + u_up * (torso_m * 0.05)
        head_c = neck + neck_u * (head_r * 1.02)
        sh_j = hip_mid + (neck - hip_mid) * 0.90

        spine_3 = _quad_curve_pts(hip_mid, spine_mid, neck, n=16)
        arm_l_3 = _soft_bend_curve(sh_j, pts[13], pts[15], bend_push=-0.16)
        arm_r_3 = _soft_bend_curve(sh_j, pts[14], pts[16], bend_push=0.16)
        leg_l_3 = _soft_bend_curve(hip_mid, pts[25], pts[27], bend_push=-0.12)
        leg_r_3 = _soft_bend_curve(hip_mid, pts[26], pts[28], bend_push=0.12)

        _draw_poly_thick(canvas, spine_3, INK, lt, ss=ss)
        for lc in (arm_l_3, arm_r_3, leg_l_3, leg_r_3):
            _draw_poly_thick(canvas, lc, INK, lt, ss=ss)
        _draw_poly_thick(canvas, np.vstack([pts[27], toe_l]), INK, lt, ss=ss)
        _draw_poly_thick(canvas, np.vstack([pts[28], toe_r]), INK, lt, ss=ss)

        hc_ss = (int(round(head_c[0] * ss)), int(round(head_c[1] * ss)))
        hr_ss = int(round(head_r * ss))
        cv2.circle(canvas, hc_ss, hr_ss, paper_rgb, -1, cv2.LINE_AA)
        cv2.circle(canvas, hc_ss, hr_ss, INK, max(2, int(round(lt * 1.08 * ss))), cv2.LINE_AA)

    elif design == "sketch_mannequin":
        head_r = max(26.0, torso_m * 0.48)
        pt = max(2.2, torso_m * 0.025)
        neck_base = sh_mid + u_up * (torso_m * 0.06)
        head_c = neck_base + neck_u * (head_r * 1.12)

        _draw_hatch_floor(canvas, float(hip_mid[0]), floor_y + 14, head_r * 1.95, color=PENCIL_DARK, ss=ss, mode="pencil")
        _draw_tapered_limb_fill(canvas, np.vstack([sh_mid, neck_base]), torso_m * 0.16, torso_m * 0.14, paper_rgb, ss=ss)
        _draw_sketch_stroke(canvas, np.vstack([t_sh_l * 0.25 + sh_mid * 0.75, neck_base - u_right * (torso_m * 0.07)]), rng, pt * 0.9, ss=ss, passes=2)
        _draw_sketch_stroke(canvas, np.vstack([t_sh_r * 0.25 + sh_mid * 0.75, neck_base + u_right * (torso_m * 0.07)]), rng, pt * 0.9, ss=ss, passes=2)

        for lc in (leg_l, leg_r):
            le, re = _draw_tapered_limb_fill(canvas, lc, torso_m * 0.175, torso_m * 0.105, paper_rgb, ss=ss)
            for k_h in range(2, len(le) - 2, 2):
                pa = le[k_h]
                pb = pa * 0.65 + re[k_h] * 0.35 + np.array([0, 4.0], dtype=np.float32)
                cv2.line(canvas, (int(pa[0] * ss), int(pa[1] * ss)), (int(pb[0] * ss), int(pb[1] * ss)), PENCIL_LIGHT, max(1, int(1.4 * ss)), cv2.LINE_AA)
            _draw_sketch_stroke(canvas, le, rng, base_thick=pt * 1.15, ss=ss, passes=3)
            _draw_sketch_stroke(canvas, re, rng, base_thick=pt * 1.05, ss=ss, passes=3)

        for ank, toe in ((pts[27], toe_l), (pts[28], toe_r)):
            sc = ((ank[0] + toe[0]) * 0.5, (ank[1] + toe[1]) * 0.5 + 4)
            ang = math.degrees(math.atan2(toe[1] - ank[1], toe[0] - ank[0]))
            cv2.ellipse(canvas, (int(round(sc[0] * ss)), int(round(sc[1] * ss))),
                        (int(round(head_r * 0.36 * ss)), int(round(head_r * 0.17 * ss))), ang, 0, 360, paper_rgb, -1, cv2.LINE_AA)
            for kp in range(2):
                ox, oy = rng.uniform(-1.5, 1.5), rng.uniform(-1.5, 1.5)
                cv2.ellipse(canvas, (int(round((sc[0] + ox) * ss)), int(round((sc[1] + oy) * ss))),
                            (int(round(head_r * 0.36 * ss)), int(round(head_r * 0.17 * ss))), ang, 0, 360,
                            PENCIL_DARK if kp == 0 else PENCIL_MID, max(1, int(round(pt * (1.25 if kp == 0 else 0.55) * ss))), cv2.LINE_AA)

        torso_poly = _build_bean_torso(t_sh_l, t_sh_r, t_hip_l, t_hip_r, waist_pinch=0.72, round_top=0.14)
        tp_ss = np.round(torso_poly * ss).astype(np.int32).reshape(-1, 1, 2)
        cv2.fillPoly(canvas, [tp_ss], paper_rgb, cv2.LINE_AA)
        for k_sh in range(9):
            u_sh = k_sh / 8.0
            p_a = t_sh_l * (1 - u_sh) + t_hip_l * u_sh + u_right * 2.0
            p_b = p_a + u_right * (torso_m * 0.14) + u_up * (torso_m * 0.04)
            cv2.line(canvas, (int(p_a[0] * ss), int(p_a[1] * ss)), (int(p_b[0] * ss), int(p_b[1] * ss)), PENCIL_LIGHT, max(1, int(1.6 * ss)), cv2.LINE_AA)
        _draw_sketch_stroke(canvas, spine_c, rng, base_thick=pt * 0.55, ss=ss, passes=1)
        wc_l = t_sh_l * 0.45 + t_hip_l * 0.55
        wc_r = t_sh_r * 0.45 + t_hip_r * 0.55
        _draw_sketch_stroke(canvas, _quad_curve_pts(wc_l, (wc_l + wc_r) * 0.5 - u_up * (torso_m * 0.04), wc_r, n=10), rng, base_thick=pt * 0.50, ss=ss, passes=1)
        _draw_sketch_stroke(canvas, np.vstack([torso_poly, torso_poly[0:1]]), rng, base_thick=pt * 1.25, ss=ss, passes=3)

        for lc, wr_k, el_k in ((arm_l, 15, 13), (arm_r, 16, 14)):
            le, re = _draw_tapered_limb_fill(canvas, lc, torso_m * 0.145, torso_m * 0.088, paper_rgb, ss=ss)
            for k_h in range(2, len(le) - 2, 2):
                pa = le[k_h]
                pb = pa * 0.60 + re[k_h] * 0.40 + np.array([2.0, 3.0], dtype=np.float32)
                cv2.line(canvas, (int(pa[0] * ss), int(pa[1] * ss)), (int(pb[0] * ss), int(pb[1] * ss)), PENCIL_LIGHT, max(1, int(1.3 * ss)), cv2.LINE_AA)
            _draw_sketch_stroke(canvas, le, rng, base_thick=pt * 1.15, ss=ss, passes=3)
            _draw_sketch_stroke(canvas, re, rng, base_thick=pt * 1.05, ss=ss, passes=3)
            hand_dir = pts[wr_k] - pts[el_k]
            hang = math.degrees(math.atan2(hand_dir[1], hand_dir[0]))
            hc_m = pts[wr_k] + (hand_dir / max(1.0, float(np.linalg.norm(hand_dir)))) * (head_r * 0.10)
            cv2.ellipse(canvas, (int(round(hc_m[0] * ss)), int(round(hc_m[1] * ss))),
                        (int(round(head_r * 0.22 * ss)), int(round(head_r * 0.16 * ss))), hang, 0, 360, paper_rgb, -1, cv2.LINE_AA)
            for kp in range(2):
                ox, oy = rng.uniform(-1.5, 1.5), rng.uniform(-1.5, 1.5)
                cv2.ellipse(canvas, (int(round((hc_m[0] + ox) * ss)), int(round((hc_m[1] + oy) * ss))),
                            (int(round(head_r * 0.22 * ss)), int(round(head_r * 0.16 * ss))), hang, 0, 360,
                            PENCIL_DARK if kp == 0 else PENCIL_MID, max(1, int(round(pt * (1.2 if kp == 0 else 0.55) * ss))), cv2.LINE_AA)

        hc_ss = (int(round(head_c[0] * ss)), int(round(head_c[1] * ss)))
        hr_ss = int(round(head_r * ss))
        cv2.circle(canvas, hc_ss, hr_ss, paper_rgb, -1, cv2.LINE_AA)
        head_mask = np.zeros((canvas.shape[0], canvas.shape[1]), dtype=np.uint8)
        cv2.circle(head_mask, hc_ss, max(2, hr_ss - int(3 * ss)), 255, -1)
        shadow_cut = (int(round((head_c[0] + head_r * 0.28) * ss)), int(round((head_c[1] - head_r * 0.24) * ss)))
        cv2.circle(head_mask, shadow_cut, int(round(hr_ss * 0.96)), 0, -1)
        shade_layer = canvas.copy()
        for off in range(-int(head_r * 1.4), int(head_r * 1.4), 7):
            p0s = (int(round((head_c[0] - head_r * 1.15) * ss)), int(round((head_c[1] + off) * ss)))
            p1s = (int(round((head_c[0] + head_r * 0.35) * ss)), int(round((head_c[1] + off - head_r * 0.78) * ss)))
            cv2.line(shade_layer, p0s, p1s, PENCIL_LIGHT, max(1, int(1.6 * ss)), cv2.LINE_AA)
        canvas[head_mask > 0] = shade_layer[head_mask > 0]

        gx = face_turn * head_r * 0.58
        v_ch = _quad_curve_pts(head_c - np.array([0, head_r * 0.98]), head_c + np.array([gx, 0]), head_c + np.array([0, head_r * 0.98]), n=12)
        h_ch = _quad_curve_pts(head_c - np.array([head_r * 0.98, 0]), head_c + np.array([gx * 0.35, head_r * 0.14]), head_c + np.array([head_r * 0.98, 0]), n=12)
        ch_col = PENCIL_FAINT if show_face else PENCIL_DARK
        _draw_sketch_stroke(canvas, v_ch, rng, base_thick=pt * (0.42 if show_face else 0.65), ss=ss, passes=1, dark_col=ch_col)
        _draw_sketch_stroke(canvas, h_ch, rng, base_thick=pt * (0.42 if show_face else 0.65), ss=ss, passes=1, dark_col=ch_col)
        if show_face:
            fx = face_turn * head_r * 0.36
            eye_l = _rot_pt(head_c, -head_r * 0.28 + fx, head_r * 0.02)
            eye_r = _rot_pt(head_c, head_r * 0.28 + fx, head_r * 0.02)
            smile_c = _rot_pt(head_c, fx, head_r * 0.24)
            cv2.ellipse(canvas, (int(round(eye_l[0] * ss)), int(round(eye_l[1] * ss))),
                        (max(2, int(round(head_r * 0.08 * ss))), max(3, int(round(head_r * 0.11 * ss)))),
                        head_tilt_deg, 0, 360, PENCIL_DARK, -1, cv2.LINE_AA)
            cv2.ellipse(canvas, (int(round(eye_r[0] * ss)), int(round(eye_r[1] * ss))),
                        (max(2, int(round(head_r * 0.08 * ss))), max(3, int(round(head_r * 0.11 * ss)))),
                        head_tilt_deg, 0, 360, PENCIL_DARK, -1, cv2.LINE_AA)
            cv2.ellipse(canvas, (int(round(smile_c[0] * ss)), int(round(smile_c[1] * ss))),
                        (max(4, int(round(head_r * 0.28 * ss))), max(3, int(round(head_r * 0.18 * ss)))),
                        head_tilt_deg, 22, 158, PENCIL_DARK, max(2, int(round(pt * 1.05 * ss))), cv2.LINE_AA)
        for kp in range(4):
            ox_c = int(round(rng.uniform(-2.6, 2.6) * ss))
            oy_c = int(round(rng.uniform(-2.6, 2.6) * ss))
            col_c = PENCIL_DARK if kp == 0 else (PENCIL_MID if kp < 3 else PENCIL_LIGHT)
            cv2.circle(canvas, (hc_ss[0] + ox_c, hc_ss[1] + oy_c), hr_ss + (kp - 1), col_c,
                       max(1, int(round(pt * (1.35 if kp == 0 else 0.52) * ss))), cv2.LINE_AA)

    else:
        head_r = max(26.0, torso_m * 0.44)
        lt = max(10.0, torso_m * 0.125)
        neck = sh_mid + u_up * (torso_m * 0.04)
        head_c = neck + neck_u * (head_r * 0.96)
        sh_j = hip_mid + (neck - hip_mid) * 0.88

        spine_5 = _quad_curve_pts(hip_mid, spine_mid, neck, n=16)
        arm_l_5 = _soft_bend_curve(sh_j, pts[13], pts[15], bend_push=-0.16)
        arm_r_5 = _soft_bend_curve(sh_j, pts[14], pts[16], bend_push=0.16)
        leg_l_5 = _soft_bend_curve(hip_mid, pts[25], pts[27], bend_push=-0.12)
        leg_r_5 = _soft_bend_curve(hip_mid, pts[26], pts[28], bend_push=0.12)

        _draw_poly_thick(canvas, spine_5, SOLID_BLK, lt * 1.05, ss=ss)
        for lc in (arm_l_5, arm_r_5, leg_l_5, leg_r_5):
            _draw_poly_thick(canvas, lc, SOLID_BLK, lt, ss=ss)
        for wr_k, el_k in ((15, 13), (16, 14)):
            hd = pts[wr_k] - pts[el_k]
            hang = math.degrees(math.atan2(float(hd[1]), float(hd[0])))
            hc_m = pts[wr_k] + (hd / max(1.0, float(np.linalg.norm(hd)))) * (lt * 0.35)
            cv2.ellipse(canvas, (int(round(hc_m[0] * ss)), int(round(hc_m[1] * ss))),
                        (int(round(lt * 0.92 * ss)), int(round(lt * 0.72 * ss))), hang, 0, 360, SOLID_BLK, -1, cv2.LINE_AA)
        _draw_teardrop_shoe(canvas, pts[27], toe_l, torso_m * 0.30, lt * 1.05, SOLID_BLK, ss=ss)
        _draw_teardrop_shoe(canvas, pts[28], toe_r, torso_m * 0.30, lt * 1.05, SOLID_BLK, ss=ss)
        hc_ss = (int(round(head_c[0] * ss)), int(round(head_c[1] * ss)))
        cv2.circle(canvas, hc_ss, int(round(head_r * ss)), SOLID_BLK, -1, cv2.LINE_AA)

    return cv2.resize(canvas, (out_w, out_h), interpolation=cv2.INTER_AREA)


def render_stickman_cards(
    frames: List[np.ndarray],
    stickman_type: str = "classic_hollow",
    show_face: bool = True,
    shot_starts: Optional[List[int]] = None,
    card_w: Optional[int] = None,
    card_h: Optional[int] = None,
    progress_cb=None,
    pose_model_path: str = DEFAULT_POSE_MODEL,
) -> List[np.ndarray]:
    """Extracts smoothed poses across video frames and returns crisp 2D stickman RGB cards."""
    if not frames:
        return []
    fh, fw = frames[0].shape[:2]
    out_w = int(card_w or fw)
    out_h = int(card_h or fh)
    design = stickman_type if stickman_type in VALID_STICKMAN_TYPES else "classic_hollow"

    poses = _extract_hero_poses(frames, shot_starts=shot_starts, pose_model_path=pose_model_path)
    n = len(poses)
    cuts = sorted({0, n, *(int(s) for s in (shot_starts or []) if 0 < int(s) < n)})
    ref_torsos: List[float] = [60.0] * n
    for a, b in zip(cuts[:-1], cuts[1:]):
        seg = poses[a:b]
        ts = [
            math.hypot(
                (p[11, 0] + p[12, 0]) * 0.5 - (p[23, 0] + p[24, 0]) * 0.5,
                (p[11, 1] + p[12, 1]) * 0.5 - (p[23, 1] + p[24, 1]) * 0.5,
            )
            for p in seg
        ]
        med = float(np.median(ts)) if ts else 60.0
        for idx in range(a, b):
            ref_torsos[idx] = med

    cards: List[np.ndarray] = []
    for idx in range(n):
        card = render_stickman_frame(
            poses[idx],
            stickman_type=design,
            out_w=out_w,
            out_h=out_h,
            ref_torso_px=ref_torsos[idx],
            show_face=show_face,
            seed=idx,
            floor_y_frac=0.84,
            scale_box_h=0.59,
            paper_rgb=PAPER_WHITE,
        )
        cards.append(card)
        if progress_cb and (((idx + 1) % 5 == 0) or (idx + 1 == n)):
            progress_cb(idx + 1, n)
    return cards
