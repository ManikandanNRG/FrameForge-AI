#!/usr/bin/env python3
"""Cinema Sketch Feature 1 — Flipbook, Playing-Card Desk & Paper-Cutout Stop-Motion Renderer.

Converts any uploaded video segment (or multi-pose sprite grid / frame list) into either:
  1. `desk_cards` (Chammak Challo / Playing-Card & L-Bracket Desk): physical cotton paper cards
     with independent lower deck corners, shifting paper lighting/angles, tabletop L-registration
     corner marks, optional Card #1 contour-draw + Random Playing-Card Scatter + 3D Perspective
     Wood Tabletop Close-Up intro, and fast stop-motion playback.
  2. `cutout_puppets` (Kalyani Dance Paper-Cutout Stop-Motion): hand-cut white-bordered silhouette
     puppets with bottom numbered paper tab strip, optional layered fanned stack intro, and
     studio bokeh tabletop bounce playback.
  3. `thumb_flip` (Classic Handheld Flipbook style): left binder-clipped stack with right thumb
     hold + realistic upward page-flip motion sweep.
"""

import argparse
import concurrent.futures
import json
import math
import os
import re
import shutil
import subprocess
import tempfile
import textwrap
import wave
from typing import Dict, List, Optional, Tuple

os.environ.setdefault("MPLCONFIGDIR", os.path.join(tempfile.gettempdir(), "mplconfig_cache"))
os.makedirs(os.environ["MPLCONFIGDIR"], exist_ok=True)

import cv2
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps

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
MULTICLASS_MODEL_PATH = os.path.join(SCRIPT_DIR, "assets", "models", "selfie_multiclass_256x256.tflite")
SEGFORMER_ONNX_PATH = os.path.join(SCRIPT_DIR, "assets", "models", "segformer_b2_clothes.onnx")
GFPGAN_MODEL_PATH = os.path.join(SCRIPT_DIR, "assets", "models", "GFPGANv1.4.onnx")
POSE_MODEL_PATH = os.path.join(SCRIPT_DIR, "assets", "models", "pose_landmarker_heavy.task")
FACE_MODEL_PATH = os.path.join(SCRIPT_DIR, "assets", "models", "blaze_face_short_range.tflite")
HANDS_DIR = os.path.join(SCRIPT_DIR, "assets", "hands")

BASE_PAPER_RGB = (249, 248, 244)
_HAAR_FACE_PATH = os.path.join(getattr(cv2.data, "haarcascades", ""), "haarcascade_frontalface_default.xml")
_HAAR_ALT2_PATH = os.path.join(getattr(cv2.data, "haarcascades", ""), "haarcascade_frontalface_alt2.xml")
_HAAR_PROF_PATH = os.path.join(getattr(cv2.data, "haarcascades", ""), "haarcascade_profileface.xml")
_FACE_CASCADE = cv2.CascadeClassifier(_HAAR_FACE_PATH) if os.path.exists(_HAAR_FACE_PATH) else None
_FACE_ALT2 = cv2.CascadeClassifier(_HAAR_ALT2_PATH) if os.path.exists(_HAAR_ALT2_PATH) else None
_FACE_PROF = cv2.CascadeClassifier(_HAAR_PROF_PATH) if os.path.exists(_HAAR_PROF_PATH) else None


def _draw_capsule(mask: np.ndarray, p0: Tuple[int, int], p1: Tuple[int, int], radius: float, val: int) -> None:
    r_px = max(1, int(round(radius)))
    cv2.line(mask, p0, p1, val, thickness=max(2, r_px * 2), lineType=cv2.LINE_AA)
    cv2.circle(mask, p0, r_px, val, -1)
    cv2.circle(mask, p1, r_px, val, -1)


class SubjectIsolator:
    """Multi-Pose Skeleton-Guided Subject Isolator (PoseLandmarker + BlazeFace + SelfieSegmenter + GrabCut)."""

    def __init__(self, enabled: bool = True) -> None:
        self.segmenter = None
        self.pose_landmarker = None
        self.face_detector = None
        self.face_cascade = _FACE_CASCADE
        self.last_pose_valid = True
        self.last_face_info: Optional[Tuple[Tuple[float, float], Tuple[float, float], float]] = None
        if enabled and HAS_MEDIAPIPE and os.path.exists(SEG_MODEL_PATH):
            try:
                options = mp_vision.ImageSegmenterOptions(
                    base_options=mp_python.BaseOptions(model_asset_path=SEG_MODEL_PATH),
                    output_confidence_masks=True,
                )
                self.segmenter = mp_vision.ImageSegmenter.create_from_options(options)
            except Exception:
                self.segmenter = None
        if enabled and HAS_MEDIAPIPE and os.path.exists(POSE_MODEL_PATH):
            try:
                pose_opts = mp_vision.PoseLandmarkerOptions(
                    base_options=mp_python.BaseOptions(model_asset_path=POSE_MODEL_PATH),
                    num_poses=6,
                    min_pose_detection_confidence=0.35,
                    min_pose_presence_confidence=0.35,
                    output_segmentation_masks=True,
                )
                self.pose_landmarker = mp_vision.PoseLandmarker.create_from_options(pose_opts)
            except Exception:
                self.pose_landmarker = None
        if enabled and HAS_MEDIAPIPE and os.path.exists(FACE_MODEL_PATH):
            try:
                face_opts = mp_vision.FaceDetectorOptions(
                    base_options=mp_python.BaseOptions(model_asset_path=FACE_MODEL_PATH),
                    min_detection_confidence=0.35,
                )
                self.face_detector = mp_vision.FaceDetector.create_from_options(face_opts)
            except Exception:
                self.face_detector = None

    def get_raw_conf(self, rgb_arr: np.ndarray) -> Optional[np.ndarray]:
        if self.segmenter is None:
            return None
        try:
            mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb_arr))
            result = self.segmenter.segment(mp_img)
            if not result.confidence_masks:
                return None
            conf = result.confidence_masks[-1].numpy_view()
            if conf.ndim == 3:
                conf = conf[:, :, 0]
            return np.clip(conf.astype(np.float32), 0.0, 1.0)
        except Exception:
            return None

    def _refine_with_pose_skeleton(
        self,
        rgb_arr: np.ndarray,
        selfie_mask: Optional[np.ndarray],
        hero_lab_ref: Optional[np.ndarray],
    ) -> Optional[np.ndarray]:
        """Separates overlapping dancers via per-pose masks + 33-joint Skeleton-Guided GrabCut at 480px."""
        self.last_face_info = None
        if self.pose_landmarker is None:
            return None
        try:
            h_m, w_m, _ = rgb_arr.shape
            mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb_arr))
            pr = self.pose_landmarker.detect(mp_img)
            if not pr.pose_landmarks or not pr.segmentation_masks:
                self.last_pose_valid = False
                return None

            fr = self.face_detector.detect(mp_img) if self.face_detector is not None else None

            scale = min(1.0, 480.0 / max(1, max(h_m, w_m)))
            rw, rh = max(64, int(round(w_m * scale))), max(64, int(round(h_m * scale)))
            small_bgr = cv2.resize(cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2BGR), (rw, rh), interpolation=cv2.INTER_AREA)
            small_lab = cv2.cvtColor(small_bgr, cv2.COLOR_BGR2LAB).astype(np.float32)

            masks_rw = [
                cv2.resize(
                    np.clip(np.squeeze(m_obj.numpy_view()), 0.0, 1.0).astype(np.float32),
                    (rw, rh),
                    interpolation=cv2.INTER_LINEAR,
                )
                for m_obj in pr.segmentation_masks
            ]

            scores: List[float] = []
            saree_matches: List[float] = []
            torso_brights: List[float] = []
            hero_is_bright = bool(hero_lab_ref is not None and float(hero_lab_ref[0]) > 135.0)
            for i, lm in enumerate(pr.pose_landmarks):
                vis_pts = [p for p in lm if p.visibility > 0.25]
                cx = float(np.mean([p.x for p in vis_pts])) if vis_pts else 0.5
                m_rw = masks_rw[i]
                fg_i = m_rw > 0.45
                area = float(fg_i.mean())
                sw = abs(lm[11].x - lm[12].x)
                smatch = 0.0
                if hero_lab_ref is not None and int(fg_i.sum()) > 20:
                    ld_i = np.linalg.norm(small_lab[fg_i] - hero_lab_ref[None, :], axis=1)
                    smatch = float((ld_i < 42.0).mean())
                # Measure bright chest/blouse fraction inside torso quad so dark-shirt backup dancers (`Card 44`) never steal Hero
                tp_pts = [(int(round(lm[k].x * rw)), int(round(lm[k].y * rh))) for k in (11, 12, 24, 23)]
                t_poly = np.zeros((rh, rw), dtype=np.uint8)
                cv2.fillConvexPoly(t_poly, np.array(tp_pts, dtype=np.int32), 255)
                t_bright = float((small_lab[t_poly > 0, 0] > 116.0).mean()) if (t_poly > 0).any() else 0.5
                saree_matches.append(smatch)
                torso_brights.append(t_bright)
                dark_pen = -5.0 if (hero_is_bright and t_bright < 0.28) else 0.0
                scores.append(area * 2.0 + sw * 1.0 - abs(cx - 0.5) * 1.4 + smatch * 3.5 + dark_pen)
            hero_i = int(np.argmax(scores))

            hero_m = masks_rw[hero_i].copy()
            hlm = pr.pose_landmarks[hero_i]
            hero_sw_norm = abs(hlm[11].x - hlm[12].x)
            hero_fg = hero_m > 0.45
            hero_fg_area = max(1, int(hero_fg.sum()))
            dup_poses = {hero_i}
            for j, m_j in enumerate(masks_rw):
                if j == hero_i:
                    continue
                jlm = pr.pose_landmarks[j]
                nose_dist = math.hypot(jlm[0].x - hlm[0].x, jlm[0].y - hlm[0].y)
                sh_mid_dist = math.hypot(
                    (jlm[11].x + jlm[12].x) * 0.5 - (hlm[11].x + hlm[12].x) * 0.5,
                    (jlm[11].y + jlm[12].y) * 0.5 - (hlm[11].y + hlm[12].y) * 0.5,
                )
                j_fg = m_j > 0.45
                j_area = max(1, int(j_fg.sum()))
                mask_overlap = float((hero_fg & j_fg).sum()) / float(min(hero_fg_area, j_area))
                same_brightness = (not hero_is_bright) or (torso_brights[j] >= 0.35 and saree_matches[j] >= saree_matches[hero_i] * 0.55)
                if (
                    nose_dist < max(0.055, hero_sw_norm * 0.45)
                    or (nose_dist < 0.085 and sh_mid_dist < 0.08)
                    or (mask_overlap >= 0.45 and same_brightness)
                ):
                    hero_m = np.maximum(hero_m, m_j)
                    dup_poses.add(j)

            other_max = np.zeros((rh, rw), dtype=np.float32)
            for j, m_j in enumerate(masks_rw):
                if j not in dup_poses:
                    other_max = np.maximum(other_max, m_j)

            selfie_rw = (
                cv2.resize(selfie_mask, (rw, rh), interpolation=cv2.INTER_LINEAR)
                if selfie_mask is not None
                else hero_m
            )

            def pt_xy(p) -> Tuple[int, int]:
                return (int(round(p.x * rw)), int(round(p.y * rh)))
            # Reject inverted/horizontal-whip blur or dark-shirted backup takeover (`Card 44`) when hero wears bright outfit
            hip_y_norm = (hlm[23].y + hlm[24].y) * 0.5
            if hlm[0].y > hip_y_norm - 0.04:
                self.last_pose_valid = False
            elif hero_is_bright and saree_matches[hero_i] < 0.14 and torso_brights[hero_i] < 0.24:
                # PoseLandmarker missed Hero and only detected dark backup dancers -> defer to Hybrid center-saree GrabCut
                self.last_pose_valid = False
                return None
            elif hero_is_bright and (
                torso_brights[hero_i] < 0.26
                or (saree_matches[hero_i] < 0.43 and (torso_brights[hero_i] < 0.45 or (hip_y_norm - hlm[0].y) < 0.16))
            ):
                self.last_pose_valid = False
            else:
                self.last_pose_valid = True

            sw_px = math.hypot((hlm[11].x - hlm[12].x) * rw, (hlm[11].y - hlm[12].y) * rh)
            torso_h = math.hypot(
                ((hlm[11].x + hlm[12].x) * 0.5 - (hlm[23].x + hlm[24].x) * 0.5) * rw,
                ((hlm[11].y + hlm[12].y) * 0.5 - (hlm[23].y + hlm[24].y) * 0.5) * rh,
            )
            body_scale = max(16.0, sw_px, torso_h * 0.52)

            nose = pt_xy(hlm[0])
            ear_dist = math.hypot((hlm[7].x - hlm[8].x) * rw, (hlm[7].y - hlm[8].y) * rh)
            hero_face_w = 0.0
            face_boxes: List[Tuple[int, int, int, int]] = []
            if fr is not None and fr.detections:
                for det in fr.detections:
                    bb = det.bounding_box
                    fx0 = int(bb.origin_x * rw / float(max(1, w_m)))
                    fy0 = int(bb.origin_y * rh / float(max(1, h_m)))
                    fw0 = int(bb.width * rw / float(max(1, w_m)))
                    fh0 = int(bb.height * rh / float(max(1, h_m)))
                    face_boxes.append((fx0, fy0, fw0, fh0))
                best_fb = min(
                    face_boxes,
                    key=lambda b: math.hypot((b[0] + b[2] * 0.5) - nose[0], (b[1] + b[3] * 0.5) - nose[1]),
                )
                if math.hypot((best_fb[0] + best_fb[2] * 0.5) - nose[0], (best_fb[1] + best_fb[3] * 0.5) - nose[1]) < max(
                    36.0, body_scale * 0.75
                ):
                    hero_face_w = float(best_fb[2])

            head_r = max(14, int(round(max(body_scale * 0.44, ear_dist * 0.85, hero_face_w * 0.68))))

            # Compute normalized inner-face oval for optional copyright-safe anonymization
            ec_x = (hlm[2].x + hlm[5].x) * 0.5
            ec_y = (hlm[2].y + hlm[5].y) * 0.5
            mc_x = (hlm[9].x + hlm[10].x) * 0.5
            mc_y = (hlm[9].y + hlm[10].y) * 0.5
            eye_to_mouth_px = math.hypot((mc_x - ec_x) * rw, (mc_y - ec_y) * rh)
            ear_px = math.hypot((hlm[7].x - hlm[8].x) * rw, (hlm[7].y - hlm[8].y) * rh)
            ry_px_p = max(14.0, head_r * 0.78, eye_to_mouth_px * 1.35)
            rx_px_p = max(11.0, min(ry_px_p * 0.90, max(head_r * 0.66, ear_px * 0.44, ry_px_p * 0.76)))
            f_cx = ec_x * 0.60 + mc_x * 0.40
            f_cy = ec_y * 0.60 + mc_y * 0.40
            f_rx = rx_px_p / float(max(1, rw))
            f_ry = ry_px_p / float(max(1, rh))
            p_el, p_er = sorted([(hlm[2].x, hlm[2].y), (hlm[5].x, hlm[5].y)], key=lambda pt: pt[0])
            f_ang = math.degrees(math.atan2((p_er[1] - p_el[1]) * rh, max(1e-4, (p_er[0] - p_el[0]) * rw)))
            f_ang = max(-34.0, min(34.0, f_ang))
            if hlm[0].visibility > 0.25 and self.last_pose_valid:
                self.last_face_info = ((float(f_cx), float(f_cy)), (float(f_rx), float(f_ry)), float(f_ang))

            # Protect upper arms (`Card 1`), wide-shot forearms (`Cards 11, 18, 25, 53, 81, 114`), & close-up wrists/elbows
            # while blocking off-screen edge phantom stretches onto backup hands (`C128 x=1.03`)
            hero_core = np.zeros((rh, rw), dtype=np.uint8)
            hero_skin_guard = np.zeros((rh, rw), dtype=np.uint8)
            is_closeup_arm_gate = body_scale > (rw * 0.22)
            arm_pairs = [
                (11, 13, 0.24 if is_closeup_arm_gate else 0.22, 0.10, 0.15),
                (13, 15, 0.28 if is_closeup_arm_gate else 0.20, 0.09, 0.14),
                (12, 14, 0.24 if is_closeup_arm_gate else 0.22, 0.10, 0.15),
                (14, 16, 0.28 if is_closeup_arm_gate else 0.20, 0.09, 0.14),
                (15, 19, 0.42 if is_closeup_arm_gate else 0.34, 0.10, 0.16),
                (16, 20, 0.42 if is_closeup_arm_gate else 0.34, 0.10, 0.16),
                (15, 17, 0.42 if is_closeup_arm_gate else 0.34, 0.09, 0.15),
                (16, 18, 0.42 if is_closeup_arm_gate else 0.34, 0.09, 0.15),
            ]
            hero_high_vis_arm = np.zeros((rh, rw), dtype=np.uint8)
            for a, b, vis_min, rad_f, g_f in arm_pairs:
                elbow_fg_ok = False
                if is_closeup_arm_gate and (a, b) in ((11, 13), (12, 14)) and hlm[a].visibility > 0.65 and hlm[b].visibility > 0.03:
                    pb0 = pt_xy(hlm[b])
                    if 0 <= pb0[0] < rw and 0 <= pb0[1] < rh:
                        elbow_fg_ok = (selfie_rw[pb0[1], pb0[0]] > 0.45) or (hero_m[pb0[1], pb0[0]] > 0.35)
                if is_closeup_arm_gate and b >= 15:
                    in_bounds = (0.02 <= hlm[b].x <= 0.96) and (-0.04 <= hlm[b].y <= 1.04)
                elif is_closeup_arm_gate:
                    in_bounds = (-0.06 <= hlm[b].x <= 0.97) and (-0.04 <= hlm[b].y <= 1.04)
                else:
                    in_bounds = True
                if (hlm[a].visibility > vis_min and hlm[b].visibility > vis_min or elbow_fg_ok) and in_bounds:
                    pa, pb = pt_xy(hlm[a]), pt_xy(hlm[b])
                    bx_px = min(rw - 1, max(0, pb[0]))
                    by_px = min(rh - 1, max(0, pb[1]))
                    in_other_pose = float(other_max[by_px, bx_px]) > max(0.45, float(hero_m[by_px, bx_px]) + 0.15)
                    max_seg = body_scale * (1.45 if elbow_fg_ok else (2.2 if is_closeup_arm_gate else 2.8))
                    if (not in_other_pose) and math.hypot(pa[0] - pb[0], pa[1] - pb[1]) < max_seg:
                        _draw_capsule(hero_core, pa, pb, body_scale * rad_f, 255)
                        _draw_capsule(hero_skin_guard, pa, pb, body_scale * g_f, 255)
                        if hlm[a].visibility > 0.65 and hlm[b].visibility > 0.65 and (not elbow_fg_ok):
                            _draw_capsule(hero_high_vis_arm, pa, pb, body_scale * (rad_f * 0.90), 255)

            hero_torso_poly = np.zeros((rh, rw), dtype=np.uint8)
            torso_raw = [pt_xy(hlm[k]) for k in (11, 12, 24, 23) if hlm[k].visibility > 0.20]
            if len(torso_raw) >= 3:
                t_arr = np.array(torso_raw, dtype=np.float32)
                tc = t_arr.mean(axis=0, keepdims=True)
                t_in = np.round(tc + (t_arr - tc) * 0.82).astype(np.int32)
                cv2.fillConvexPoly(hero_core, t_in, 255)
                cv2.fillConvexPoly(hero_torso_poly, np.array(torso_raw, dtype=np.int32), 255)
                cv2.fillConvexPoly(hero_skin_guard, np.array(torso_raw, dtype=np.int32), 255)

            # Neck spine bridge so head can NEVER detach from torso/skirt
            sh_mid = (
                int(round((hlm[11].x + hlm[12].x) * 0.5 * rw)),
                int(round((hlm[11].y + hlm[12].y) * 0.5 * rh)),
            )
            _draw_capsule(hero_core, nose, sh_mid, body_scale * 0.15, 255)
            _draw_capsule(hero_skin_guard, nose, sh_mid, body_scale * 0.20, 255)

            # Subtle leg/ankle protection (tight below knees so wooden floor planks under lifted feet aren't grabbed (`Card 22`))
            leg_foot_pairs = [
                (23, 25, 0.22, 0.24),
                (24, 26, 0.22, 0.24),
                (25, 27, 0.14, 0.16),
                (26, 28, 0.14, 0.16),
                (27, 29, 0.09, 0.12),
                (28, 30, 0.09, 0.12),
                (27, 31, 0.09, 0.12),
                (28, 32, 0.09, 0.12),
            ]
            for a, b, rad_f, g_f in leg_foot_pairs:
                if hlm[a].visibility > 0.22 and hlm[b].visibility > 0.22:
                    pa, pb = pt_xy(hlm[a]), pt_xy(hlm[b])
                    if math.hypot(pa[0] - pb[0], pa[1] - pb[1]) < body_scale * 3.6:
                        _draw_capsule(hero_core, pa, pb, body_scale * rad_f, 255)
                        _draw_capsule(hero_skin_guard, pa, pb, body_scale * g_f, 255)
            for fk in (27, 28):
                if hlm[fk].visibility > 0.25:
                    cv2.circle(hero_skin_guard, pt_xy(hlm[fk]), max(5, int(round(body_scale * 0.13))), 255, -1)

            head_dome = np.zeros((rh, rw), dtype=np.uint8)
            cv2.ellipse(
                head_dome,
                (nose[0], max(0, nose[1] - int(head_r * 0.34))),
                (int(head_r * 1.28), int(head_r * 1.62)),
                0,
                0,
                360,
                255,
                -1,
            )
            skull_cx = int(round(nose[0] * 0.62 + (hlm[7].x + hlm[8].x) * 0.5 * rw * 0.38))
            cv2.circle(hero_core, (skull_cx, max(0, nose[1] - int(head_r * 0.12))), max(8, int(head_r * 0.42)), 255, -1)
            cv2.circle(hero_skin_guard, (nose[0], max(0, nose[1] - int(head_r * 0.14))), int(head_r * 1.12), 255, -1)

            hip_y_px = int(round(hip_y_norm * rh))
            small_gray = cv2.cvtColor(small_bgr, cv2.COLOR_BGR2GRAY)
            for casc in (self.face_cascade, _FACE_ALT2):
                if casc is not None and not casc.empty():
                    for fc_box in casc.detectMultiScale(
                        small_gray,
                        scaleFactor=1.08,
                        minNeighbors=4,
                        minSize=(max(12, int(rw * 0.045)), max(12, int(rw * 0.045))),
                    ):
                        hx0, hy0, hw0, hh0 = int(fc_box[0]), int(fc_box[1]), int(fc_box[2]), int(fc_box[3])
                        hcx, hcy = hx0 + hw0 * 0.5, hy0 + hh0 * 0.5
                        # Flag peeking backup faces behind Hero's cheek/shoulder (`C54, C67-72, C128-132`)
                        if abs(hcx - nose[0]) > max(head_r * 1.22, hw0 * 1.15) and hcy < hip_y_px:
                            if not any(abs(hcx - (b[0] + b[2] * 0.5)) < max(hw0, b[2]) * 0.55 for b in face_boxes):
                                face_boxes.append((hx0, hy0, hw0, hh0))

            # Backup exclusion zones (other distinct detected skeletons + peeking backup faces behind Hero shoulders/edges)
            backup_zone = np.zeros((rh, rw), dtype=np.uint8)
            for (fx0, fy0, fw0, fh0) in face_boxes:
                fcx, fcy = fx0 + fw0 * 0.5, fy0 + fh0 * 0.5
                is_below_hero_chin = (fcy > nose[1] + int(head_r * 1.6)) and (abs(fcx - nose[0]) < max(head_r * 1.15, body_scale * 0.65))
                if is_below_hero_chin or fcy > hip_y_px:
                    continue
                if abs(fcx - nose[0]) > max(head_r * 1.18, fw0 * 1.10):
                    bx1 = rw if (fx0 + fw0 * 1.35 > rw * 0.85 and fcx > nose[0]) else min(rw, fx0 + int(fw0 * 1.55))
                    bx0 = 0 if (fx0 - fw0 * 0.35 < rw * 0.15 and fcx < nose[0]) else max(0, fx0 - int(fw0 * 0.45))
                    cv2.rectangle(
                        backup_zone,
                        (bx0, max(0, fy0 - int(fh0 * 0.45))),
                        (bx1, min(rh, fy0 + int(fh0 * 2.15))),
                        255,
                        -1,
                    )
            for j, blm in enumerate(pr.pose_landmarks):
                if j in dup_poses:
                    continue
                bsw = max(10.0, math.hypot((blm[11].x - blm[12].x) * rw, (blm[11].y - blm[12].y) * rh))
                for a, b in [(11, 13), (13, 15), (12, 14), (14, 16), (11, 23), (12, 24), (23, 25), (24, 26), (25, 27), (26, 28)]:
                    if blm[a].visibility > 0.25 and blm[b].visibility > 0.25:
                        _draw_capsule(backup_zone, pt_xy(blm[a]), pt_xy(blm[b]), bsw * 0.26, 255)
                cv2.circle(backup_zone, pt_xy(blm[0]), int(round(bsw * 0.48)), 255, -1)

            hero_face_safe = np.zeros((rh, rw), dtype=np.uint8)
            cv2.circle(hero_face_safe, (nose[0], max(0, nose[1] - int(head_r * 0.12))), max(8, int(head_r * 0.92)), 255, -1)
            backup_zone[(hero_face_safe > 0) | (hero_torso_poly > 0) | (hero_high_vis_arm > 0)] = 0

            all_pose_m = np.maximum(hero_m, other_max)
            bg_pts = (all_pose_m < 0.12) & (selfie_rw < 0.25)
            is_bg_color = np.zeros((rh, rw), dtype=bool)
            is_blue = np.zeros((rh, rw), dtype=bool)
            vivid_blue = np.zeros((rh, rw), dtype=bool)
            sb_b = small_bgr[:, :, 0].astype(np.int16)
            sb_r = small_bgr[:, :, 2].astype(np.int16)
            # Detect blue stage wall across BOTH dark shadows (`L*=26..74`: C1/2, C14, C38, C45, C55, C68, C73) and lit cyan pockets
            vivid_studio_blue = (small_lab[:, :, 2] < 121.0) & (small_lab[:, :, 0] > 26.0) & (small_lab[:, :, 1] < 132.0) & ((sb_b - sb_r) > 22)
            if int(bg_pts.sum()) > 50:
                bg_med = np.median(small_lab[bg_pts], axis=0)
                dist_bg = np.linalg.norm(small_lab - bg_med[None, None, :], axis=2)
                if float(bg_med[2]) < 125.0:
                    is_blue = ((small_lab[:, :, 2] < 124.0) & (small_lab[:, :, 0] < 205.0) & (small_lab[:, :, 0] > 24.0) & ((sb_b - sb_r) > 10)) | vivid_studio_blue
                    vivid_blue = (
                        (small_lab[:, :, 2] < 119.0)
                        & (small_lab[:, :, 0] < 190.0)
                        & (small_lab[:, :, 0] > 24.0)
                        & (small_lab[:, :, 1] < 130.0)
                        & ((sb_b - sb_r) > 20)
                    ) | vivid_studio_blue
                is_bg_color = (dist_bg < 24.0) | is_blue
            elif hero_is_bright and int((vivid_studio_blue & (all_pose_m < 0.25)).sum()) > 40:
                is_blue = vivid_studio_blue
                vivid_blue = vivid_studio_blue
                is_bg_color = vivid_studio_blue

            bright_saree = np.zeros((rh, rw), dtype=bool)
            if hero_lab_ref is not None:
                ld = np.linalg.norm(small_lab - hero_lab_ref[None, None, :], axis=2)
                # Keep bright cream saree intact even when a dark-clad backup dancer passes directly behind Hero (`Card 30`)
                bright_saree = (
                    (ld < 38.0)
                    & (small_lab[:, :, 0] > 142.0)
                    & (small_lab[:, :, 1] < 133.0)
                    & (hero_m > 0.28)
                    & (~is_blue)
                )

            backup_zone[bright_saree | (hero_face_safe > 0) | (hero_torso_poly > 0) | (hero_high_vis_arm > 0)] = 0

            # Crown protection for dark rim-lit hair (`L*<72, B-R<38`) strictly inside tight skull box & neutral top highlights
            # while keeping royal-blue fins/arm pockets outside tight skull box strictly removable
            xs_rw = np.arange(rw)[None, :]
            ys_rw_all = np.arange(rh)[:, None]
            tight_head_x = np.abs(xs_rw - nose[0]) <= max(10, int(head_r * 0.85))
            tight_crown_y = ys_rw_all <= nose[1] + int(head_r * 0.45)
            is_dark_hair = (small_lab[:, :, 0] < 72.0) & (small_lab[:, :, 1] < 142.0)
            hair_highlight = (
                (small_lab[:, :, 0] < 160.0)
                & (np.abs(small_lab[:, :, 1] - 128.0) < 12.0)
                & (np.abs(small_lab[:, :, 2] - 128.0) < 14.0)
                & (ys_rw_all <= nose[1] + int(head_r * 0.15))
                & (np.abs(xs_rw - nose[0]) <= max(12, int(head_r * 1.05)))
                & ((hero_m > 0.28) | (selfie_rw > 0.45))
            )
            not_signage_paint = (small_lab[:, :, 1] <= 150.0) & ~(
                (small_lab[:, :, 0] > 202.0) & (ys_rw_all < nose[1] - int(head_r * 0.25))
            )
            dark_rim_hair = is_dark_hair & tight_head_x & tight_crown_y & ((sb_b - sb_r) < 38) & (small_lab[:, :, 2] >= 112.0)
            non_blue_crown = (hair_highlight | (tight_head_x & (small_lab[:, :, 0] < 85.0))) & (~is_blue) & (~vivid_blue) & ((sb_b - sb_r) < 14)
            crown_lock = (
                (head_dome > 0)
                & (dark_rim_hair | non_blue_crown)
                & not_signage_paint
                & ((hero_m > 0.42) & (selfie_rw > 0.46))
                & (other_max < np.maximum(0.32, hero_m * 0.85))
            )
            # Dark non-hair backup garments outside Hero's torso in multi-person shots (`Card 44` navy shirt, `Card 30` black sleeve)
            # Guard hero_torso_poly & solo shots (`Card 2` waist/belt shadows, `C140` neck shadows) from self-carving!
            hair_corridor = (np.abs(xs_rw - nose[0]) <= max(14, int(head_r * 1.15))) & (ys_rw_all <= nose[1] + int(head_r * 2.2))
            has_backup_poses = float(other_max.max()) > 0.15
            dark_backup_garment = (
                hero_is_bright
                & has_backup_poses
                & (hero_torso_poly == 0)
                & (ys_rw_all > sh_mid[1] + max(4, int(head_r * 0.25)))
                & (small_lab[:, :, 0] < 72.0)
                & (~hair_corridor)
                & (~is_bg_color)
            )
            is_skin_thr = 128.0 if (body_scale > rw * 0.22) else 130.0
            is_skin = (small_lab[:, :, 1] > is_skin_thr) & (small_lab[:, :, 0] > 52.0) & (~bright_saree)
            is_closeup_shot = body_scale > (rw * 0.22)
            if is_closeup_shot:
                hero_limb_safe = (
                    ((hero_core > 0) & (backup_zone == 0))
                    | ((hero_skin_guard > 0) & (backup_zone == 0))
                    | ((hero_m > 0.56) & (selfie_rw > 0.52) & (other_max < 0.16) & (backup_zone == 0))
                )
                peeking_backup_skin = is_skin & (~hero_limb_safe) & (~crown_lock)
            else:
                guard_exp = cv2.dilate(hero_skin_guard, np.ones((9, 9), np.uint8))
                wide_arm_ok = (selfie_rw > 0.50) & (other_max < 0.25) & (backup_zone == 0)
                peeking_backup_skin = (is_skin & (backup_zone > 0)) | (
                    is_skin & (~wide_arm_ok) & (guard_exp == 0) & (hero_core == 0) & (~crown_lock)
                )

            gc_mask = np.full((rh, rw), cv2.GC_PR_BGD, dtype=np.uint8)
            gc_mask[hero_m > 0.45] = cv2.GC_PR_FGD
            gc_mask[((hero_core > 0) | bright_saree | crown_lock) & (~is_blue) & (~dark_backup_garment) & (backup_zone == 0) & ((other_max < hero_m + 0.12) | is_skin | bright_saree)] = cv2.GC_FGD
            gc_mask[(other_max > hero_m * 1.12) & (~bright_saree) & (hero_core == 0)] = cv2.GC_BGD
            gc_mask[(backup_zone > 0) & (~bright_saree) & (hero_face_safe == 0) & (hero_torso_poly == 0)] = cv2.GC_BGD
            gc_mask[(is_blue & (~crown_lock)) | (vivid_blue & (~crown_lock)) | dark_backup_garment] = cv2.GC_BGD
            gc_mask[is_bg_color & (~crown_lock) & (~bright_saree) & (hero_m < 0.72)] = cv2.GC_PR_BGD
            gc_mask[peeking_backup_skin] = cv2.GC_BGD
            gc_mask[(hero_m < 0.10) & (~crown_lock) & (hero_core == 0)] = cv2.GC_BGD

            if int((gc_mask == cv2.GC_FGD).sum()) >= 30 and int((gc_mask == cv2.GC_BGD).sum()) >= 30:
                bgd_m, fgd_m = np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64)
                cv2.grabCut(small_bgr, gc_mask, None, bgd_m, fgd_m, 3, cv2.GC_INIT_WITH_MASK)
                bin_s = np.where((gc_mask == cv2.GC_FGD) | (gc_mask == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
            else:
                bin_s = ((hero_m > 0.45).astype(np.uint8)) * 255

            bin_s[(is_blue & (~crown_lock) & (~bright_saree)) | (vivid_blue & (~bright_saree) & (~crown_lock))] = 0
            bin_s[dark_backup_garment] = 0
            bin_s[peeking_backup_skin] = 0
            bin_s[(backup_zone > 0) & (~bright_saree) & (hero_face_safe == 0) & (hero_torso_poly == 0)] = 0
            # Keep connected torso/arms/midriff & ankles intact ONLY on non-blue actual skin/saree outside backup faces
            arm_skin_keep = (
                ((hero_core > 0) | ((hero_m > 0.56) & (other_max < 0.15) & is_skin))
                & (backup_zone == 0)
                & (~is_blue)
                & (~vivid_blue)
                & (~dark_backup_garment)
                & (is_skin | bright_saree)
            )
            bin_s[arm_skin_keep] = 255
            # Force torso_in & neck spine solid where non-background so chest/waist/arms never split (`Card 1/20`)
            torso_solid = (hero_core > 0) & (backup_zone == 0) & (~is_blue) & (~vivid_blue) & (~is_bg_color) & (~dark_backup_garment) & (other_max < max(0.42, float(hero_m.max()) * 0.5))
            bin_s[torso_solid] = 255
            opened_s = cv2.morphologyEx(bin_s, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))
            keep_core = (bin_s > 0) & (backup_zone == 0) & (((hero_core > 0) & (~is_blue) & (~dark_backup_garment)) | crown_lock | bright_saree)
            bin_s = np.where(keep_core, 255, opened_s).astype(np.uint8)

            num_c, lbl_c, stats_c, _ = cv2.connectedComponentsWithStats(bin_s)
            if num_c <= 1:
                self.last_pose_valid = False
                return None
            hero_c = 1 + max(
                range(num_c - 1),
                key=lambda i: int(((lbl_c == (i + 1)) & (hero_core > 0)).sum()) * 10
                + int(stats_c[i + 1, cv2.CC_STAT_AREA]),
            )
            if int(stats_c[hero_c, cv2.CC_STAT_AREA]) < int(rw * rh * 0.015):
                self.last_pose_valid = False
                return None

            # Keep primary component PLUS any head/core component overlapping hero_core >= 22% so head never drops (`Card 20`)
            clean_bin = ((lbl_c == hero_c).astype(np.uint8)) * 255
            for ci in range(1, num_c):
                if ci == hero_c:
                    continue
                c_area = int(stats_c[ci, cv2.CC_STAT_AREA])
                if c_area >= int(rw * rh * 0.004):
                    core_hits = int(((lbl_c == ci) & (hero_core > 0)).sum())
                    if core_hits / float(max(1, c_area)) >= 0.22:
                        clean_bin[lbl_c == ci] = 255
            bin_s = clean_bin

            # Require intact tight-skull coverage AND eye/profile face skin (accepts clean tilted/side-profile steps)
            tight_skull = np.zeros((rh, rw), dtype=np.uint8)
            cv2.circle(tight_skull, (skull_cx, max(0, nose[1] - int(head_r * 0.16))), max(6, int(head_r * 0.65)), 255, -1)
            tight_skull_cov = float((bin_s[tight_skull > 0] > 0).mean()) if (tight_skull > 0).any() else 1.0
            head_cov = float((bin_s[head_dome > 0] > 0).mean()) if (head_dome > 0).any() else 1.0
            ys_rw_grid = np.arange(rh)[:, None]
            eye_cx_px = int(round((ec_x * 0.6 + hlm[0].x * 0.4) * rw))
            eye_cy_px = int(round((ec_y * 0.6 + hlm[0].y * 0.4) * rh))
            eye_core_m = np.zeros((rh, rw), dtype=np.uint8)
            cv2.circle(eye_core_m, (eye_cx_px, eye_cy_px), max(5, int(head_r * 0.45)), 255, -1)
            face_core_m = np.zeros((rh, rw), dtype=np.uint8)
            cv2.circle(face_core_m, (nose[0], nose[1]), max(7, int(head_r * 0.72)), 255, -1)
            strict_eye_skin = (small_lab[:, :, 1] > 130.5) & (small_lab[:, :, 0] > 98.0)
            eye_skin_frac = float(strict_eye_skin[eye_core_m > 0].mean()) if (eye_core_m > 0).any() else 0.0
            face_skin_frac = float(strict_eye_skin[face_core_m > 0].mean()) if (face_core_m > 0).any() else 0.0
            nose_dark_circle = np.zeros((rh, rw), dtype=np.uint8)
            cv2.circle(nose_dark_circle, (nose[0], nose[1]), max(4, int(head_r * 0.42)), 255, -1)
            nose_dark_hair = float((small_lab[:, :, 0] < 62.0)[nose_dark_circle > 0].mean()) if (nose_dark_circle > 0).any() else 0.0
            # Reject turned-back (`Card 41`, nDarkHair=0.72), hair-covered (`C134`), merged-backup blurs (`C54`), & extreme zero-face whip bends (`C140`)
            has_face_skin = (eye_skin_frac >= 0.16 and nose_dark_hair < 0.45) or (
                face_skin_frac >= 0.18 and nose_dark_hair < 0.42
            )
            is_zero_face_whip_bend = (len(face_boxes) == 0) and ((hip_y_norm - hlm[0].y) < 0.16)
            if tight_skull_cov < 0.42 or head_cov < 0.18 or float((bin_s > 0).mean()) < 0.035 or (not has_face_skin) or is_zero_face_whip_bend:
                self.last_pose_valid = False
                self.last_face_info = None

            # Fill interior body/saree holes cleanly while NEVER filling confirmed blue stage pockets (`C63, C65, C73, C104, C105`)
            cnts, hier = cv2.findContours(bin_s, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
            if hier is not None:
                for ci, cnt in enumerate(cnts):
                    if hier[0][ci][3] != -1:
                        hole_m = np.zeros_like(bin_s)
                        cv2.drawContours(hole_m, [cnt], -1, 255, -1)
                        area_h = cv2.contourArea(cnt)
                        blue_frac = float((is_blue | vivid_blue)[hole_m > 0].mean()) if (hole_m > 0).any() else 0.0
                        in_core = float((hero_core[hole_m > 0] > 0).mean()) if (hole_m > 0).any() else 0.0
                        if blue_frac < 0.16 and (in_core > 0.25 or area_h < rw * rh * 0.0028):
                            cv2.drawContours(bin_s, [cnt], -1, 255, -1)

            # Seal small specular hair-highlight V-notches inside upper head dome (`Cards 48, 123, 128`) without touching blue/signage
            crown_cap_zone = (head_dome > 0) & (ys_rw_grid <= nose[1] + int(head_r * 0.15)) & ((~is_blue) | is_dark_hair) & not_signage_paint
            if crown_cap_zone.any():
                crown_closed = cv2.morphologyEx(bin_s, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
                bin_s[crown_cap_zone] = np.maximum(bin_s[crown_cap_zone], crown_closed[crown_cap_zone])

            cleaned = cv2.resize(bin_s, (w_m, h_m), interpolation=cv2.INTER_LINEAR)
            return np.clip(cv2.GaussianBlur(cleaned.astype(np.float32) / 255.0, (5, 5), 1.0), 0.0, 1.0)
        except Exception:
            return None

    def refine_mask(
        self,
        rgb_arr: np.ndarray,
        mask: Optional[np.ndarray],
        hero_lab_ref: Optional[np.ndarray] = None,
    ) -> Optional[np.ndarray]:
        pose_refined = self._refine_with_pose_skeleton(rgb_arr, mask, hero_lab_ref)
        if pose_refined is not None:
            return pose_refined
        if mask is None:
            return None
        try:
            # Hybrid MediaPipe + Color GMM GrabCut refinement: isolates centered lead dancer & drops flanking backup dancers/wall gaps!
            h_m, w_m = mask.shape
            scale_g = min(1.0, 320.0 / max(1, max(h_m, w_m)))
            rw, rh = max(48, int(round(w_m * scale_g))), max(48, int(round(h_m * scale_g)))
            small_bgr = cv2.resize(cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2BGR), (rw, rh), interpolation=cv2.INTER_AREA)
            small_lab = cv2.cvtColor(small_bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
            small_conf = cv2.resize(mask, (rw, rh), interpolation=cv2.INTER_LINEAR)
            small_gray = cv2.cvtColor(small_bgr, cv2.COLOR_BGR2GRAY)

            fg_bin = (small_conf > 0.48).astype(np.float32)
            is_skin = (small_lab[:, :, 1] > 131.0) & (small_lab[:, :, 0] > 72.0) & (small_conf > 0.35)

            hero_x = rw // 2
            ys_all = np.where(small_conf > 0.50)[0]
            body_top = int(ys_all.min()) if len(ys_all) else int(rh * 0.15)
            body_bot = int(ys_all.max()) if len(ys_all) else int(rh * 0.90)
            body_h = max(24, body_bot - body_top)

            has_dark_group = False
            hero_is_bright = False
            lab_dist = np.zeros((rh, rw), dtype=np.float32)
            eff_conf = small_conf
            saree_rescue = np.zeros((rh, rw), dtype=bool)
            xs_grid = np.arange(rw)[None, :]
            ys_grid = np.arange(rh)[:, None]

            if hero_lab_ref is not None:
                lab_dist = np.linalg.norm(small_lab - hero_lab_ref[None, None, :], axis=2)
                hero_is_bright = float(hero_lab_ref[0]) > 125.0
                sb_b0 = small_bgr[:, :, 0].astype(np.int16)
                sb_r0 = small_bgr[:, :, 2].astype(np.int16)
                not_blue_wall = (small_lab[:, :, 2] >= 122.0) & ((sb_b0 - sb_r0) <= 10)
                bright_center_saree = (
                    hero_is_bright
                    & not_blue_wall
                    & (lab_dist < 42.0)
                    & (small_lab[:, :, 0] > 152.0)
                    & (ys_grid < int(rh * 0.84))
                    & (np.abs(xs_grid - rw * 0.50) < rw * 0.32)
                )
                fg_plus_saree = np.where((small_conf > 0.48) | bright_center_saree, 1.0, 0.0).astype(np.float32)
                hero_sim = np.maximum(np.exp(-0.5 * (lab_dist / 48.0) ** 2), is_skin.astype(np.float32) * 0.88) * fg_plus_saree
                col_h = fg_plus_saree.mean(axis=0)
                col_smooth = np.convolve(col_h, np.ones(7, dtype=np.float32) / 7.0, mode="same")
                col_hero = np.convolve(hero_sim.mean(axis=0), np.ones(7, dtype=np.float32) / 7.0, mode="same")

                center_bias = np.exp(-0.5 * ((np.arange(rw) - rw * 0.50) / (rw * 0.22)) ** 2)
                hero_score = (col_hero * 0.94 + col_smooth * 0.06) * center_bias
                hero_x = int(np.argmax(hero_score))

                # Rescue bright hero saree fabric connected to torso/blouse if MediaPipe confidence dropped on bright cloth
                if hero_is_bright:
                    cand_saree = (
                        not_blue_wall
                        & (lab_dist < 40.0)
                        & (small_lab[:, :, 0] > 152.0)
                        & (ys_grid < int(rh * 0.84))
                        & (np.abs(xs_grid - hero_x) <= int(rw * 0.24))
                    ) | (small_conf > 0.62)
                    num_sr, lbl_sr, _, _ = cv2.connectedComponentsWithStats(cand_saree.astype(np.uint8))
                    if num_sr > 1:
                        x0s, x1s = max(0, hero_x - 14), min(rw, hero_x + 14)
                        best_sr = 1 + max(
                            range(num_sr - 1),
                            key=lambda i: int(((lbl_sr[:, x0s:x1s] == (i + 1)) & (small_lab[:, x0s:x1s, 0] > 140.0)).sum()),
                        )
                        saree_rescue = (
                            (lbl_sr == best_sr)
                            & not_blue_wall
                            & (lab_dist < 42.0)
                            & (small_lab[:, :, 0] > 146.0)
                            & (np.abs(xs_grid - hero_x) <= int(rw * 0.26))
                        )
                        eff_conf = np.where(saree_rescue, np.maximum(small_conf, 0.88), small_conf)

                # Measure flanking dark clothes OUTSIDE center head/hair column so solo long-haired profiles stay intact
                fg_total = max(1, int((eff_conf > 0.45).sum()))
                flank_dark = int(
                    ((small_lab[:, :, 0] < 105.0) & (~is_skin) & (eff_conf > 0.45) & (np.abs(xs_grid - hero_x) > int(rw * 0.15))).sum()
                )
                has_dark_group = hero_is_bright and (flank_dark / float(fg_total) > 0.22)

            near_cols = eff_conf[:, max(0, hero_x - 18) : min(rw, hero_x + 18)] > 0.52
            ys_hero = np.where(near_cols)[0]
            if len(ys_hero) > 10:
                body_top = int(ys_hero.min())
                body_bot = int(ys_hero.max())
                body_h = max(24, body_bot - body_top)

            gc_mask = np.full((rh, rw), cv2.GC_PR_BGD, dtype=np.uint8)
            gc_mask[eff_conf > 0.52] = cv2.GC_PR_FGD
            gc_mask[: int(rh * 0.04), :] = cv2.GC_PR_BGD

            # Estimate frame background LAB across full frame (catches illuminated blue studio gaps trapped under raised arms too)
            bg_pts = eff_conf < 0.16
            is_bg_like = np.zeros((rh, rw), dtype=bool)
            bg_med: Optional[np.ndarray] = None
            is_blue_studio = np.zeros((rh, rw), dtype=bool)
            if int(bg_pts.sum()) > 40:
                bg_med = np.median(small_lab[bg_pts], axis=0)
                dist_bg = np.linalg.norm(small_lab - bg_med[None, None, :], axis=2)
                blue_room = bool(bg_med[2] < 123.0)
                if blue_room:
                    sb_b = small_bgr[:, :, 0].astype(np.int16)
                    sb_r = small_bgr[:, :, 2].astype(np.int16)
                    is_blue_studio = (small_lab[:, :, 2] < 123.0) & (small_lab[:, :, 0] < 210.0) & ((sb_b - sb_r) > 12) & (~saree_rescue)
                is_bg_like = (dist_bg < 26.0) | is_blue_studio

            # Track head center narrowly around white-saree hero_x so adjacent dancers never pull head_center_x off-center
            head_center_x = hero_x
            top_band_cols = eff_conf[body_top : min(rh, body_top + max(18, int(body_h * 0.28))), :] > 0.52
            if int(top_band_cols.sum()) > 15:
                xs_tb = np.where(top_band_cols)[1]
                in_c = xs_tb[np.abs(xs_tb - hero_x) <= int(rw * 0.12)]
                if len(in_c) > 10:
                    head_center_x = int(round(np.median(in_c)))

            # Detect off-center secondary faces across frontal + alt2 + left/right profile cascades at ~420px width
            backup_faces = np.zeros((rh, rw), dtype=bool)
            hero_head_dome = np.zeros((rh, rw), dtype=bool)
            hero_face_box_rw: Optional[Tuple[int, int, int, int]] = None
            if hero_lab_ref is not None and self.face_cascade is not None and not self.face_cascade.empty():
                mw = max(rw, min(420, w_m))
                mh = max(rh, int(round(h_m * (mw / float(max(1, w_m))))))
                hi_bgr = cv2.resize(cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2BGR), (mw, mh), interpolation=cv2.INTER_AREA)
                hi_gray = cv2.cvtColor(hi_bgr, cv2.COLOR_BGR2GRAY)
                hi_lab = cv2.cvtColor(hi_bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
                cand_boxes: List[Tuple[int, int, int, int]] = []
                det = self.face_cascade.detectMultiScale(hi_gray, scaleFactor=1.06, minNeighbors=4, minSize=(10, 10))
                if len(det):
                    cand_boxes.extend((int(fx), int(fy), int(fw), int(fh)) for (fx, fy, fw, fh) in det)
                if _FACE_ALT2 is not None and not _FACE_ALT2.empty():
                    det_a = _FACE_ALT2.detectMultiScale(hi_gray, scaleFactor=1.08, minNeighbors=4, minSize=(12, 12))
                    if len(det_a):
                        cand_boxes.extend((int(fx), int(fy), int(fw), int(fh)) for (fx, fy, fw, fh) in det_a)

                hx_mw = head_center_x * (mw / float(rw))
                y_waist_mw = (body_top + body_h * 0.58) * (mh / float(rh))
                # Identify primary hero face closest to head_center_x in upper body
                hero_cand = [
                    (fx, fy, fw, fh)
                    for (fx, fy, fw, fh) in cand_boxes
                    if (fy + fh * 0.5) < (body_top + body_h * 0.45) * (mh / float(rh))
                    and float(((hi_lab[max(0, fy):min(mh, fy+fh), max(0, fx):min(mw, fx+fw), 1] > 129.0)).mean()) >= 0.22
                ]
                if hero_cand:
                    hfx, hfy, hfw, hfh = min(hero_cand, key=lambda b: abs((b[0] + b[2] * 0.5) - hx_mw))
                    if abs((hfx + hfw * 0.5) - hx_mw) <= mw * 0.20:
                        head_center_x = int(round((hfx + hfw * 0.5) * rw / float(mw)))
                        hx_mw = head_center_x * (mw / float(rw))
                        hero_face_box_rw = (
                            int(round(hfx * rw / float(mw))),
                            int(round(hfy * rh / float(mh))),
                            max(8, int(round(hfw * rw / float(mw)))),
                            max(8, int(round(hfh * rh / float(mh)))),
                        )
                        dx0 = max(0, int((hfx - hfw * 0.22) * rw / float(mw)))
                        dx1 = min(rw, int((hfx + hfw * 1.22) * rw / float(mw)))
                        dy0 = max(0, int((hfy - hfh * 0.42) * rh / float(mh)))
                        dy1 = min(rh, int((hfy + hfh * 0.92) * rh / float(mh)))
                        hero_head_dome[dy0:dy1, dx0:dx1] = True

                # Only flag off-center secondary faces that have genuine dark hair + skin and ZERO bright hero saree overlap!
                bf_u8 = np.zeros((rh, rw), dtype=np.uint8)
                for (fx, fy, fw, fh) in cand_boxes:
                    fcx = fx + fw * 0.5
                    fcy = fy + fh * 0.5
                    min_sep = max(30.0, fw * 1.10)
                    if abs(fcx - hx_mw) > min_sep and fcy < y_waist_mw:
                        patch_lab = hi_lab[max(0, fy) : min(mh, fy + fh), max(0, fx) : min(mw, fx + fw)]
                        if not patch_lab.size:
                            continue
                        skin_frac = float(((patch_lab[:, :, 1] > 130.0) & (patch_lab[:, :, 0] > 64.0)).mean())
                        saree_overlap = float((np.linalg.norm(patch_lab - hero_lab_ref[None, None, :], axis=2) < 38.0).mean())
                        if skin_frac >= 0.22 and saree_overlap < 0.12:
                            cx_rw = int(round(fcx * rw / float(mw)))
                            cy_rw = int(round((fy + fh * 0.60) * rh / float(mh)))
                            rx_rw = max(6, int(round(fw * 0.72 * rw / float(mw))))
                            ry_rw = max(8, int(round(fh * 0.95 * rh / float(mh))))
                            cv2.ellipse(bf_u8, (cx_rw, cy_rw), (rx_rw, ry_rw), 0, 0, 360, 255, -1)
                backup_faces = bf_u8 > 127

            # Never erase spotlight rim-lit black hair inside the hero's own head dome as blue studio wall!
            is_blue_studio[hero_head_dome] = False

            deep_fgd = np.zeros((rh, rw), dtype=np.uint8)
            substantial_backup = np.zeros((rh, rw), dtype=bool)
            edge_dark_backup = np.zeros((rh, rw), dtype=bool)

            if has_dark_group:
                # Wide/medium shot with bright hero vs dark-clad backup dancers: use head_center_x for hair_zone (never slices tilted C114!)
                head_y_max = body_top + int(body_h * 0.30)
                hair_zone = (np.abs(xs_grid - head_center_x) <= int(rw * 0.195)) & (ys_grid >= max(0, body_top - 4)) & (ys_grid <= head_y_max)

                dark_backup = ((small_lab[:, :, 0] < 112.0) & (~is_skin) & (~hair_zone) & (eff_conf > 0.25)) | (is_bg_like & (~hair_zone))
                bright_core = ((small_lab[:, :, 0] > 128.0) & (eff_conf > 0.50)).astype(np.uint8) * 255
                bright_hull = cv2.morphologyEx(bright_core, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))) > 0
                num_db, lbl_db, stats_db, _ = cv2.connectedComponentsWithStats((dark_backup & (~bright_hull)).astype(np.uint8))
                for did in range(1, num_db):
                    if int(stats_db[did, cv2.CC_STAT_AREA]) >= 24:
                        substantial_backup[lbl_db == did] = True

                # Seed ALL bright-saree + center-skin parts overlapping hero column so waistbands/arms never split head from skirt
                hero_bright_px = (
                    ((lab_dist < 48.0) & (small_lab[:, :, 0] > 116.0) & (eff_conf > 0.60))
                    | saree_rescue
                    | (is_skin & (np.abs(xs_grid - hero_x) <= int(rw * 0.16)) & (eff_conf > 0.55))
                )
                num_hb, lbl_hb, stats_hb, _ = cv2.connectedComponentsWithStats(hero_bright_px.astype(np.uint8))
                hero_fg_core = np.zeros((rh, rw), dtype=np.uint8)
                x0h, x1h = max(0, hero_x - 16), min(rw, hero_x + 16)
                for hid in range(1, num_hb):
                    in_band = int((lbl_hb[:, x0h:x1h] == hid).sum())
                    if in_band >= 12 and int(stats_hb[hid, cv2.CC_STAT_AREA]) >= 24:
                        hero_fg_core[lbl_hb == hid] = 255
                hero_fg_erode = cv2.erode(hero_fg_core, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))
                head_save = (eff_conf > 0.68) & hair_zone & (~is_bg_like)
                head_core = cv2.erode((head_save.astype(np.uint8)) * 255, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))

                hero_reach = cv2.dilate(
                    cv2.bitwise_or(hero_fg_core, (head_save.astype(np.uint8)) * 255),
                    cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13)),
                ) > 0
                backup_skin = is_skin & (~hero_reach)
                far_backup = substantial_backup | backup_faces | backup_skin

                dark_erode = cv2.erode(substantial_backup.astype(np.uint8) * 255, np.ones((3, 3), np.uint8)) > 0
                gc_mask[far_backup] = cv2.GC_PR_BGD
                gc_mask[dark_erode | backup_faces] = cv2.GC_BGD
                gc_mask[hero_fg_erode > 0] = cv2.GC_FGD
                gc_mask[head_core > 0] = cv2.GC_FGD
                gc_mask[eff_conf < 0.16] = cv2.GC_BGD
            else:
                # Deep eroded interior core (>0.90) is definite FGD; keep top 3% rim probable & lock centered head against spotlight bites!
                deep_fgd = cv2.erode(((eff_conf > 0.90).astype(np.uint8)) * 255, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17)))
                deep_fgd[: int(rh * 0.03), :] = 0
                deep_fgd[:, : int(rw * 0.04)] = 0
                deep_fgd[:, -int(rw * 0.04) :] = 0
                center_head_lock = (
                    (
                        (eff_conf > 0.85)
                        & (np.abs(xs_grid - head_center_x) <= int(rw * 0.17))
                        & (ys_grid >= max(2, body_top))
                        & (ys_grid <= body_top + int(body_h * 0.28))
                    )
                    | (hero_head_dome & (eff_conf > 0.55))
                ) & (~is_blue_studio) & (~backup_faces)
                deep_fgd[center_head_lock] = 255

                if hero_is_bright:
                    # In close-ups, dark cool navy backup torsos below shoulder line near outer edges stay separable
                    below_shoulder = ys_grid > (body_top + int(body_h * 0.34))
                    far_edge = np.abs(xs_grid - hero_x) > int(rw * 0.25)
                    cool_dark = (small_lab[:, :, 0] < 84.0) & (small_lab[:, :, 2] <= 128.0) & (small_lab[:, :, 1] <= 133.0)
                    edge_dark_backup = cool_dark & below_shoulder & far_edge & (~is_skin) & (eff_conf > 0.30)
                    if hero_face_box_rw is not None and hero_face_box_rw[2] >= int(rw * 0.14):
                        hfx_r, hfy_r, hfw_r, hfh_r = hero_face_box_rw
                        # Seed far-corner faces (`outside 1.65x hero_face_w`, strictly near outer frame margins!) as PR_BGD only
                        far_face_band = (
                            (np.abs(xs_grid - head_center_x) > hfw_r * 1.65)
                            & (np.abs(xs_grid - rw * 0.50) > rw * 0.34)
                            & (ys_grid >= max(0, hfy_r - int(hfh_r * 0.25)))
                            & (ys_grid <= hfy_r + int(hfh_r * 1.25))
                            & (lab_dist > 36.0)
                        )
                        edge_dark_backup = edge_dark_backup | (far_face_band & (small_lab[:, :, 0] < 190.0) & (eff_conf > 0.30))
                    if int(edge_dark_backup.sum()) > 100 or bool(backup_faces.any()):
                        deep_fgd[edge_dark_backup | backup_faces] = 0

                gc_mask[is_bg_like & (deep_fgd == 0)] = cv2.GC_PR_BGD
                if bool(edge_dark_backup.any()) or bool(backup_faces.any()):
                    # Seed PR_BGD before GrabCut rather than stamping geometric rectangles!
                    gc_mask[edge_dark_backup | backup_faces] = cv2.GC_PR_BGD
                gc_mask[deep_fgd > 0] = cv2.GC_FGD
                gc_mask[eff_conf < 0.16] = cv2.GC_BGD

            # Seed upper-frame same-hue background shadow pixels (leaves above hair) without biting rim-lit hero skin/hair!
            if bg_med is not None:
                bg_chroma = bg_med[1:] - 128.0
                bg_cnorm = float(np.linalg.norm(bg_chroma))
                top_h = int(rh * 0.30)
                top_lock = gc_mask[:top_h, :] == cv2.GC_FGD
                if bg_cnorm > 5.0:
                    bg_dir = bg_chroma / bg_cnorm
                    proj = np.sum((small_lab[:top_h, :, 1:] - 128.0) * bg_dir[None, None, :], axis=2)
                    same_tint_shadow = (proj > 3.5) & (~top_lock) & (~is_skin[:top_h, :])
                    gc_mask[:top_h, :][same_tint_shadow] = cv2.GC_PR_BGD
                    strong_tint_edge = (proj > 5.6) & (eff_conf[:top_h, :] < 0.72) & (~top_lock) & (~is_skin[:top_h, :])
                    gc_mask[:top_h, :][strong_tint_edge] = cv2.GC_BGD
                else:
                    dist_ab = np.linalg.norm(small_lab[:top_h, :, 1:] - bg_med[1:], axis=2)
                    dist_l = np.abs(small_lab[:top_h, :, 0] - bg_med[0])
                    gc_mask[:top_h, :][(dist_ab < 12.0) & (dist_l < 45.0) & (~top_lock)] = cv2.GC_PR_BGD

            used_grabcut = False
            if int((gc_mask == cv2.GC_FGD).sum()) >= 30 and int((gc_mask == cv2.GC_BGD).sum()) >= 30:
                bgd_m = np.zeros((1, 65), np.float64)
                fgd_m = np.zeros((1, 65), np.float64)
                try:
                    cv2.grabCut(small_bgr, gc_mask, None, bgd_m, fgd_m, 4, cv2.GC_INIT_WITH_MASK)
                    bin_gc = np.where((gc_mask == cv2.GC_FGD) | (gc_mask == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
                    if has_dark_group:
                        bin_gc[substantial_backup | is_blue_studio] = 0
                        bin_gc = cv2.morphologyEx(bin_gc, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))
                    else:
                        if bool(is_blue_studio.any()):
                            bin_gc[is_blue_studio] = 0
                        bin_gc = cv2.morphologyEx(bin_gc, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
                    num_c, lbl_c, stats_c, _ = cv2.connectedComponentsWithStats(bin_gc)
                    if num_c > 1:
                        if hero_lab_ref is not None:
                            x_lo, x_hi = max(0, hero_x - 16), min(rw, hero_x + 16)
                            main_lbl = 1 + max(
                                range(num_c - 1),
                                key=lambda i: int((lbl_c[:, x_lo:x_hi] == (i + 1)).sum()) * 10 + int(stats_c[i + 1, cv2.CC_STAT_AREA]),
                            )
                        else:
                            main_lbl = 1 + max(range(num_c - 1), key=lambda i: int(stats_c[i + 1, cv2.CC_STAT_AREA]))
                        if int(stats_c[main_lbl, cv2.CC_STAT_AREA]) >= int(rw * rh * 0.018):
                            clean_s = ((lbl_c == main_lbl).astype(np.uint8)) * 255
                            if has_dark_group and num_c > 2:
                                # Only reattach disconnected hero upper head/arm fragments on narrow torso centerline (±8% rw)
                                x_c0, x_c1 = max(0, hero_x - int(rw * 0.08)), min(rw, hero_x + int(rw * 0.08))
                                for i in range(1, num_c):
                                    if i != main_lbl and int(stats_c[i, cv2.CC_STAT_AREA]) >= 22:
                                        if int((lbl_c[:body_bot, x_c0:x_c1] == i).sum()) >= 16:
                                            clean_s[lbl_c == i] = 255
                            clean_s = cv2.morphologyEx(clean_s, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))
                            if bool(is_blue_studio.any()):
                                clean_s[is_blue_studio] = 0
                            cleaned = cv2.resize(clean_s, (w_m, h_m), interpolation=cv2.INTER_LINEAR)
                            cleaned = ((cleaned > 127).astype(np.uint8)) * 255
                            used_grabcut = True
                except Exception:
                    used_grabcut = False

            if not used_grabcut:
                core_u8 = ((mask > 0.44).astype(np.uint8)) * 255
                soft_u8 = ((mask > 0.22).astype(np.uint8)) * 255
                core_sep = cv2.morphologyEx(core_u8, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
                if int((core_sep > 0).sum()) < int(mask.size * 0.04):
                    core_sep = core_u8
                num_c, lbl_c, stats_c, _ = cv2.connectedComponentsWithStats(core_sep)
                if num_c <= 1:
                    return None
                main_lbl = 1 + max(range(num_c - 1), key=lambda i: int(stats_c[i + 1, cv2.CC_STAT_AREA]))
                if int(stats_c[main_lbl, cv2.CC_STAT_AREA]) < int(mask.size * 0.018):
                    return None
                main_core = ((lbl_c == main_lbl).astype(np.uint8)) * 255
                near_core = cv2.dilate(main_core, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (21, 21)))
                bin_u8 = cv2.bitwise_or(main_core, cv2.bitwise_and(soft_u8, near_core))
                bin_u8 = cv2.morphologyEx(bin_u8, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11)))
                bin_u8 = cv2.morphologyEx(bin_u8, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
                num_c2, lbl_c2, stats_c2, _ = cv2.connectedComponentsWithStats(bin_u8)
                if num_c2 <= 1:
                    return None
                main_lbl2 = 1 + max(range(num_c2 - 1), key=lambda i: int(stats_c2[i + 1, cv2.CC_STAT_AREA]))
                cleaned = ((lbl_c2 == main_lbl2).astype(np.uint8)) * 255

            total_px = float(h_m * w_m)
            contours, hierarchy = cv2.findContours(cleaned, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
            if hierarchy is not None and len(hierarchy) > 0:
                h_arr = hierarchy[0]
                for c_idx, cnt in enumerate(contours):
                    if h_arr[c_idx][3] != -1 and cv2.contourArea(cnt) < total_px * 0.0022:
                        cv2.drawContours(cleaned, [cnt], -1, 255, thickness=-1)

            fg_frac = float((cleaned > 0).mean())
            if fg_frac < 0.018 or fg_frac > 0.94:
                return None

            # Protect upper-head hair crown (`conf > 0.50` around head_center_x) & close spotlight glare notches cleanly
            if hero_lab_ref is not None or float(mask[: int(h_m * 0.35), :].max()) > 0.62:
                ys_fg = np.where(cleaned > 0)[0]
                h_top = int(ys_fg.min()) if len(ys_fg) else int(h_m * 0.12)
                head_y_max = min(int(h_m * 0.45), int(h_top + max(int(h_m * 0.24), int((ys_fg.max() - h_top) * 0.34)))) if len(ys_fg) else int(h_m * 0.40)
                hx_full = int(round(head_center_x * (w_m / float(rw))))
                xs_f = np.arange(w_m)[None, :]
                ys_f = np.arange(h_m)[:, None]
                half_hw = int(w_m * (0.105 if has_dark_group else 0.165))
                if hero_face_box_rw is not None:
                    half_hw = max(half_hw, int(round(hero_face_box_rw[2] * 0.82 * (w_m / float(rw)))))
                near_head = (np.abs(xs_f - hx_full) <= half_hw) & (ys_f <= head_y_max)
                r_f, g_f, b_f = rgb_arr[:, :, 0].astype(np.int16), rgb_arr[:, :, 1].astype(np.int16), rgb_arr[:, :, 2].astype(np.int16)
                not_blue_or_green_bg = ((g_f - r_f) < 8) & ((b_f - r_f) < 12)
                # Never re-add pruned backup faces/blue walls back during hair-crown restoration!
                suppress_full = (
                    cv2.resize((backup_faces | is_blue_studio).astype(np.uint8) * 255, (w_m, h_m), interpolation=cv2.INTER_NEAREST) > 127
                ) if hero_lab_ref is not None else np.zeros((h_m, w_m), dtype=bool)
                hair_save = (mask > 0.56) & near_head & not_blue_or_green_bg & (~suppress_full)
                cand = np.where((cleaned > 0) | hair_save, 255, 0).astype(np.uint8)
                if bool(suppress_full.any()):
                    cand[suppress_full] = 0
                hb_y0, hb_y1 = max(0, h_top - 10), min(h_m, h_top + max(65, int((ys_fg.max() - h_top) * 0.26)) if len(ys_fg) else head_y_max)
                hb_x0, hb_x1 = max(0, hx_full - half_hw), min(w_m, hx_full + half_hw)
                if hb_y1 > hb_y0 and hb_x1 > hb_x0:
                    cand[hb_y0:hb_y1, hb_x0:hb_x1] = cv2.morphologyEx(
                        cand[hb_y0:hb_y1, hb_x0:hb_x1],
                        cv2.MORPH_CLOSE,
                        cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (19, 19)),
                    )
                num_hs, lbl_hs, stats_hs, _ = cv2.connectedComponentsWithStats(cand)
                if num_hs > 1:
                    ml_hs = 1 + max(range(num_hs - 1), key=lambda i: int(stats_hs[i + 1, cv2.CC_STAT_AREA]))
                    cleaned = ((lbl_hs == ml_hs).astype(np.uint8)) * 255

            soft = cv2.GaussianBlur(cleaned.astype(np.float32) / 255.0, (9, 9), 1.8)
            if not self.last_pose_valid and hero_lab_ref is not None:
                # Hybrid fallback recovered centered bright hero when PoseLandmarker saw only dark backup dancers (`C136/137`)
                if hero_face_box_rw is not None and fg_frac >= 0.035:
                    self.last_pose_valid = True
            return np.clip(soft, 0.0, 1.0)
        except Exception:
            return None

    def get_mask(self, rgb_arr: np.ndarray) -> Optional[np.ndarray]:
        return self.refine_mask(rgb_arr, self.get_raw_conf(rgb_arr), hero_lab_ref=None)


def _compute_hero_lab_ref(
    frames: List[np.ndarray],
    confs: List[Optional[np.ndarray]],
) -> Optional[np.ndarray]:
    """Learns the median Lab color signature of the centered lead subject across video frames."""
    hero_labs = []
    for rgb, conf in zip(frames, confs):
        if conf is None:
            continue
        _, w, _ = rgb.shape
        c_mid = conf[:, int(w * 0.40) : int(w * 0.60)] > 0.65
        if int(c_mid.sum()) > 180:
            lab = cv2.cvtColor(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), cv2.COLOR_BGR2LAB).astype(np.float32)
            hero_labs.append(np.median(lab[:, int(w * 0.40) : int(w * 0.60)][c_mid], axis=0))
    if len(hero_labs) < 2:
        return None
    return np.median(np.array(hero_labs, dtype=np.float32), axis=0)


def _smooth_video_masks(masks: List[Optional[np.ndarray]]) -> List[Optional[np.ndarray]]:
    """Temporally stabilizes adjacent video segmentation masks when poses overlap, preventing sudden limb/hem drops."""
    n = len(masks)
    if n < 3:
        return masks
    out: List[Optional[np.ndarray]] = list(masks)
    for i in range(n):
        cur = masks[i]
        if cur is None:
            continue
        acc = cur * 0.74
        w_sum = 0.74
        for j in (i - 1, i + 1):
            if 0 <= j < n and masks[j] is not None and masks[j].shape == cur.shape:
                nb = masks[j]
                inter = float(((cur > 0.4) & (nb > 0.4)).sum())
                union = float(((cur > 0.4) | (nb > 0.4)).sum())
                if union > 10 and (inter / union) >= 0.86:
                    acc = acc + nb * 0.13
                    w_sum += 0.13
        out[i] = np.clip(acc / w_sum, 0.0, 1.0)
    return out


def _detect_visual_shot_boundaries(
    frames: List[np.ndarray],
    min_shot_len: int = 4,
) -> List[int]:
    """Detects camera-cut boundaries `[0, ..., n]` purely from frame histograms & spatial changes."""
    n = len(frames)
    if n <= 1:
        return [0, n] if n == 1 else [0]

    shot_starts: List[int] = [0]
    prev_hsv: Optional[np.ndarray] = None
    prev_small: Optional[np.ndarray] = None
    min_gap = max(2, int(min_shot_len))
    for i, fr in enumerate(frames):
        sm = cv2.resize(cv2.GaussianBlur(fr, (5, 5), 0), (64, 64), interpolation=cv2.INTER_AREA)
        hsv = cv2.cvtColor(sm, cv2.COLOR_RGB2HSV)
        hist = cv2.calcHist([hsv], [0, 1], None, [16, 16], [0, 180, 0, 256])
        cv2.normalize(hist, hist, alpha=0, beta=1, norm_type=cv2.NORM_MINMAX)
        if prev_hsv is not None and prev_small is not None and (i - shot_starts[-1]) >= min_gap:
            bhat = float(cv2.compareHist(prev_hsv, hist, cv2.HISTCMP_BHATTACHARYYA))
            mae = float(np.abs(sm.astype(np.float32) - prev_small.astype(np.float32)).mean())
            if (bhat > 0.30 and mae > 18.0) or (bhat > 0.175 and mae > 35.0):
                shot_starts.append(i)
        prev_hsv = hist
        prev_small = sm
    shot_starts.append(n)
    return shot_starts


def _create_face_only_detector():
    """Creates a lightweight MediaPipe face detector (no segmentation/pose) for SAM 2 small-face clarity."""
    if HAS_MEDIAPIPE and os.path.exists(FACE_MODEL_PATH):
        try:
            opts = mp_vision.FaceDetectorOptions(
                base_options=mp_python.BaseOptions(model_asset_path=FACE_MODEL_PATH),
                min_detection_confidence=0.40,
            )
            return mp_vision.FaceDetector.create_from_options(opts)
        except Exception:
            return None
    return None


def _detect_face_box_in_mask(
    rgb_arr: np.ndarray,
    fg_mask: Optional[np.ndarray],
    face_detector,
) -> Optional[Tuple[Tuple[float, float], Tuple[float, float], float]]:
    """Finds the lead subject's normalized face oval `((cx_n, cy_n), (rx_n, ry_n), angle)` inside `fg_mask`.
    Searches a head-cropped ROI around the top of `fg_mask` first so BlazeFace scores >0.85 even on wide shots
    and ignores background patterns (windchimes/wall signs), then falls back to full frame & Haar.
    """
    h_m, w_m, _ = rgb_arr.shape
    cands: List[Tuple[float, float, float, float, Optional[Tuple[float, float, float, float, float]], float]] = []

    def _run_fd_on_roi(rx0: int, ry0: int, rx1: int, ry1: int) -> None:
        rw_r = max(1, rx1 - rx0)
        rh_r = max(1, ry1 - ry0)
        sub_rgb = np.ascontiguousarray(rgb_arr[ry0:ry1, rx0:rx1])
        if face_detector is not None:
            try:
                mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=sub_rgb)
                fr = face_detector.detect(mp_img)
                if fr and fr.detections:
                    for det in fr.detections:
                        bb = det.bounding_box
                        conf = float(det.categories[0].score) if det.categories else 0.5
                        fx = float(rx0 + bb.origin_x)
                        fy = float(ry0 + bb.origin_y)
                        fw = float(bb.width)
                        fh = float(bb.height)
                        kp_geom = None
                        kps = getattr(det, "keypoints", None)
                        if kps and len(kps) >= 4:
                            re_x = (rx0 + float(kps[0].x) * rw_r) / float(max(1, w_m))
                            re_y = (ry0 + float(kps[0].y) * rh_r) / float(max(1, h_m))
                            le_x = (rx0 + float(kps[1].x) * rw_r) / float(max(1, w_m))
                            le_y = (ry0 + float(kps[1].y) * rh_r) / float(max(1, h_m))
                            mc_x = (rx0 + float(kps[3].x) * rw_r) / float(max(1, w_m))
                            mc_y = (ry0 + float(kps[3].y) * rh_r) / float(max(1, h_m))
                            ec_x, ec_y = (re_x + le_x) * 0.5, (re_y + le_y) * 0.5
                            p_l, p_r = sorted([(re_x, re_y), (le_x, le_y)], key=lambda pt: pt[0])
                            ang = math.degrees(math.atan2((p_r[1] - p_l[1]) * h_m, max(1e-4, (p_r[0] - p_l[0]) * w_m)))
                            ang = max(-34.0, min(34.0, ang))
                            kp_geom = (ec_x, ec_y, mc_x, mc_y, ang)
                        cands.append((fx, fy, fw, fh, kp_geom, conf))
            except Exception:
                pass
        if not cands and _FACE_CASCADE is not None:
            gray = cv2.cvtColor(sub_rgb, cv2.COLOR_RGB2GRAY)
            for fx_l, fy_l, fw_l, fh_l in _FACE_CASCADE.detectMultiScale(gray, 1.08, 3, minSize=(22, 22)):
                cands.append((float(rx0 + fx_l), float(ry0 + fy_l), float(fw_l), float(fh_l), None, 0.55))

    if fg_mask is not None and (fg_mask > 0.35).any():
        ys_h, xs_h = np.where(fg_mask > 0.35)
        by0, by1 = int(ys_h.min()), int(ys_h.max())
        bx0, bx1 = int(xs_h.min()), int(xs_h.max())
        pad_x = max(24, int(round((bx1 - bx0) * 0.14)))
        hy0 = max(0, by0 - 24)
        hy1 = min(h_m, by0 + max(96, int(round((by1 - by0) * 0.38))))
        hx0 = max(0, bx0 - pad_x)
        hx1 = min(w_m, bx1 + pad_x)
        if (hx1 - hx0) >= 48 and (hy1 - hy0) >= 48:
            _run_fd_on_roi(hx0, hy0, hx1, hy1)

    if not cands:
        _run_fd_on_roi(0, 0, w_m, h_m)
    if not cands:
        return None

    best_box = None
    best_score = -1e9
    for fx, fy, fw, fh, kp_geom, conf in cands:
        cx_px = fx + fw * 0.5
        cy_px = fy + fh * 0.5
        ix = max(0, min(w_m - 1, int(round(cx_px))))
        iy = max(0, min(h_m - 1, int(round(cy_px))))
        if fg_mask is not None:
            x0, x1 = max(0, int(fx)), min(w_m, int(fx + fw))
            y0, y1 = max(0, int(fy)), min(h_m, int(fy + fh))
            fg_cov = float((fg_mask[y0:y1, x0:x1] > 0.30).mean()) if (x1 > x0 and y1 > y0) else 0.0
            if float(fg_mask[iy, ix]) < 0.25 and fg_cov < 0.45:
                continue
            if fg_cov < 0.38:
                continue
        else:
            fg_cov = 1.0
        sc = conf * 5000.0 + fg_cov * 1200.0 - abs((cx_px / max(1, w_m)) - 0.5) * 400.0
        if sc > best_score:
            best_score = sc
            ang_deg = 0.0
            cx_n = cx_px / max(1, w_m)
            cy_n = cy_px / max(1, h_m)
            rx_px = fw * 0.46
            ry_px = fh * 0.50
            if kp_geom is not None:
                ec_x, ec_y, mc_x, mc_y, ang_deg = kp_geom
                cx_n = ec_x * 0.60 + mc_x * 0.40
                cy_n = ec_y * 0.60 + mc_y * 0.40
                e2m_px = math.hypot((mc_x - ec_x) * w_m, (mc_y - ec_y) * h_m)
                ry_px = max(e2m_px * 1.38, fh * 0.48)
                rx_px = max(fw * 0.46, ry_px * 0.78)
            # Enforce natural human face oval proportions in PIXELS (aspect-ratio safe for 9:16 / 16:9!)
            if fg_mask is not None and (fg_mask > 0.35).any():
                ys_fg_b, _ = np.where(fg_mask > 0.35)
                body_h_px = float(ys_fg_b.max() - ys_fg_b.min() + 1)
                max_ry_px = min(h_m * 0.125, max(h_m * 0.042, body_h_px * 0.135))
                ry_px = min(ry_px, max_ry_px)
            rx_px = max(ry_px * 0.72, min(rx_px, ry_px * 0.90, w_m * 0.14))
            ry_px = max(ry_px, rx_px * 1.12)
            rx_raw = rx_px / float(max(1, w_m))
            ry_raw = ry_px / float(max(1, h_m))
            best_box = (cx_n, cy_n, rx_raw, ry_raw, ang_deg)
    if best_box is None:
        return None
    return ((best_box[0], best_box[1]), (best_box[2], best_box[3]), best_box[4])


def _resolve_sam2_python() -> str:
    """Resolves the Python interpreter that has CUDA PyTorch + SAM 2 installed (`.venv_sam2`)."""
    repo_root = os.path.dirname(SCRIPT_DIR)
    candidates = [
        os.environ.get("SAM2_PYTHON_PATH"),
        os.path.join(repo_root, ".venv_sam2", "Scripts", "python.exe"),
        os.path.join(repo_root, ".venv_sam2", "bin", "python"),
    ]
    for cand in candidates:
        if cand and os.path.exists(cand):
            return cand
    raise RuntimeError(
        "SAM 2 environment not found (.venv_sam2). Create `.venv_sam2` with PyTorch CUDA + SAM 2 or switch to Legacy Auto."
    )


def detect_shots_for_video(
    ffmpeg_bin: str,
    input_video: str,
    out_json_path: str,
    preview_dir: Optional[str] = None,
    start_sec: float = 0.0,
    end_sec: float = 12.0,
    flip_fps: float = 10.0,
    crop_bottom_pct: float = 0.08,
) -> Dict:
    """Extracts flipbook frames, splits camera cuts, writes per-shot frame-0 previews + manifest JSON."""
    cleanup_dirs: List[str] = []
    try:
        raw_frames, _ = extract_cards_from_video(
            ffmpeg_bin=ffmpeg_bin,
            video_path=input_video,
            start_sec=max(0.0, start_sec),
            end_sec=max(start_sec + 2.0, end_sec),
            flip_fps=max(3.0, min(15.0, flip_fps)),
            cleanup_dirs=cleanup_dirs,
        )
        if not raw_frames:
            raise ValueError("No usable frames found in selected video range.")
        cropped = [_crop_bottom_watermark(fr, crop_bottom_pct) for fr in raw_frames]
        shot_starts = _detect_visual_shot_boundaries(cropped, min_shot_len=max(3, int(round(flip_fps * 0.4))))
        ch, cw = cropped[0].shape[:2]

        out_dir = preview_dir or os.path.join(os.path.dirname(os.path.abspath(out_json_path)), "shot_previews")
        os.makedirs(out_dir, exist_ok=True)
        span = max(2.0, end_sec - start_sec)
        n_total = len(cropped)
        shots_meta = []
        for s_idx in range(len(shot_starts) - 1):
            i0, i1 = shot_starts[s_idx], shot_starts[s_idx + 1]
            prev_path = os.path.join(out_dir, f"shot_{s_idx:03d}_frame0.jpg")
            Image.fromarray(cropped[i0], mode="RGB").save(prev_path, quality=92)
            t0 = start_sec + (i0 / float(max(1, n_total))) * span
            t1 = start_sec + (i1 / float(max(1, n_total))) * span
            shots_meta.append({
                "shotIndex": s_idx,
                "startFrame": i0,
                "endFrame": i1,
                "frameCount": i1 - i0,
                "startSec": round(t0, 2),
                "endSec": round(t1, 2),
                "previewImagePath": prev_path,
                "width": cw,
                "height": ch,
            })

        payload = {
            "frameCount": n_total,
            "width": cw,
            "height": ch,
            "flipFps": flip_fps,
            "shots": shots_meta,
        }
        os.makedirs(os.path.dirname(os.path.abspath(out_json_path)), exist_ok=True)
        with open(out_json_path, "w", encoding="utf-8") as jf:
            json.dump(payload, jf, indent=2)
        return payload
    finally:
        for d in cleanup_dirs:
            if d and os.path.isdir(d):
                shutil.rmtree(d, ignore_errors=True)


def _create_pose_only_landmarker():
    """Creates a MediaPipe PoseLandmarker solely for expanding 1-click SAM 2 shot prompts to whole-person boxes."""
    if HAS_MEDIAPIPE and os.path.exists(POSE_MODEL_PATH):
        try:
            opts = mp_vision.PoseLandmarkerOptions(
                base_options=mp_python.BaseOptions(model_asset_path=POSE_MODEL_PATH),
                num_poses=6,
                min_pose_detection_confidence=0.30,
                min_pose_presence_confidence=0.30,
                output_segmentation_masks=True,
            )
            return mp_vision.PoseLandmarker.create_from_options(opts)
        except Exception:
            return None
    return None


def _expand_sam2_shot_prompts(
    frame0_rgb: np.ndarray,
    base_clicks: List[Dict],
    pose_landmarker,
) -> Tuple[List[Dict], Optional[List[float]], bool]:
    """Turns 1 user click into whole-person guidance (head+torso+hips+box & negative backup clicks).

    Prevents SAM 2 from selecting only an isolated arm, white saree, or gold stripe on close-ups.
    Never attaches a pose skeleton unless the user's click actually falls inside that person's body.
    """
    h, w = frame0_rgb.shape[:2]
    if not base_clicks:
        return [{"x": w * 0.5, "y": h * 0.45, "label": 1}], None, True

    if len(base_clicks) > 1 or pose_landmarker is None:
        return base_clicks, None, len(base_clicks) == 1

    ck0 = base_clicks[0]
    if "xNorm" in ck0 and "yNorm" in ck0:
        cx_px = float(np.clip(float(ck0["xNorm"]), 0.0, 1.0)) * max(1, w - 1)
        cy_px = float(np.clip(float(ck0["yNorm"]), 0.0, 1.0)) * max(1, h - 1)
    else:
        cx_px = float(np.clip(float(ck0.get("x", w * 0.5)), 0.0, max(1, w - 1)))
        cy_px = float(np.clip(float(ck0.get("y", h * 0.45)), 0.0, max(1, h - 1)))

    pts_out: List[Dict] = [{"x": cx_px, "y": cy_px, "label": 1}]
    box_out: Optional[List[float]] = None

    try:
        mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(frame0_rgb))
        pr = pose_landmarker.detect(mp_img)
    except Exception:
        return pts_out, None, True

    if not pr or not pr.pose_landmarks or not pr.segmentation_masks:
        return pts_out, None, True

    ix = max(0, min(w - 1, int(round(cx_px))))
    iy = max(0, min(h - 1, int(round(cy_px))))
    r_pad = 18
    y_lo, y_hi = max(0, iy - r_pad), min(h, iy + r_pad + 1)
    x_lo, x_hi = max(0, ix - r_pad), min(w, ix + r_pad + 1)

    matched_idx: Optional[int] = None
    best_score = 1e9
    segs_hw: List[np.ndarray] = []
    for pi, (lm, seg) in enumerate(zip(pr.pose_landmarks, pr.segmentation_masks)):
        seg_arr = cv2.resize(np.squeeze(seg.numpy_view()).astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR)
        segs_hw.append(seg_arr)
        click_inside = (seg_arr[iy, ix] > 0.35) or (float(seg_arr[y_lo:y_hi, x_lo:x_hi].max()) > 0.48)
        if not click_inside:
            continue
        tx = float(np.mean([lm[k].x * w for k in (0, 11, 12, 23, 24)]))
        ty = float(np.mean([lm[k].y * h for k in (0, 11, 12, 23, 24)]))
        d = math.hypot(tx - cx_px, ty - cy_px) - (500.0 if seg_arr[iy, ix] > 0.45 else 0.0)
        if d < best_score:
            best_score = d
            matched_idx = pi

    if matched_idx is None:
        # Fast crouch/spin where Pose missed hero: keep user's 1 click cleanly, push away distinct backup dancers
        for lm_o, seg_o in zip(pr.pose_landmarks, segs_hw):
            ox = float(np.mean([lm_o[k].x * w for k in (11, 12, 23, 24)]))
            oy = float(np.mean([lm_o[k].y * h for k in (11, 12, 23, 24)]))
            if 0 <= ox < w and 0 <= oy < h and math.hypot(ox - cx_px, oy - cy_px) > max(70.0, w * 0.14):
                if seg_o[int(round(oy)), int(round(ox))] > 0.45:
                    pts_out.append({"x": ox, "y": oy, "label": 0})
        return pts_out, None, True

    hlm = pr.pose_landmarks[matched_idx]
    hseg = segs_hw[matched_idx] > 0.38

    other_poses: List[Tuple[float, float]] = []
    for pj, (lm_o, seg_o) in enumerate(zip(pr.pose_landmarks, segs_hw)):
        if pj == matched_idx:
            continue
        if math.hypot((lm_o[0].x - hlm[0].x) * w, (lm_o[0].y - hlm[0].y) * h) < 42.0:
            continue
        ox = float(np.mean([lm_o[k].x * w for k in (11, 12, 23, 24)]))
        oy = float(np.mean([lm_o[k].y * h for k in (11, 12, 23, 24)]))
        oix, oiy = max(0, min(w - 1, int(round(ox)))), max(0, min(h - 1, int(round(oy))))
        if 0.0 <= ox < w and 0.0 <= oy < h and (not hseg[oiy, oix]) and seg_o[oiy, oix] > 0.40:
            other_poses.append((ox, oy))

    ys, xs = np.where(hseg)
    if len(xs) > 50 and len(ys) > 50:
        px_pad = max(12, int((xs.max() - xs.min()) * 0.05))
        py_pad = max(16, int((ys.max() - ys.min()) * 0.07))
        cand_x0 = float(max(0, int(xs.min()) - px_pad))
        cand_y0 = float(max(0, int(ys.min()) - py_pad))
        cand_x1 = float(min(w - 1, int(xs.max()) + px_pad))
        cand_y1 = float(min(h - 1, int(ys.max()) + py_pad))
        # Avoid wide boxes only when flanking dancers exist; on solo shots always keep full-body box
        if (not other_poses) or (cand_x1 - cand_x0) < w * 0.88:
            box_out = [cand_x0, cand_y0, cand_x1, cand_y1]

    # Add head/nose, chest midpoint, hip midpoint + visible elbows/wrists + interior lower-body/skirt anchors
    for k_group, min_vis in (([0], 0.25), ([11, 12], 0.20), ([23, 24], 0.20)):
        gx = float(np.mean([hlm[k].x * w for k in k_group]))
        gy = float(np.mean([hlm[k].y * h for k in k_group]))
        gvis = float(np.mean([hlm[k].visibility for k in k_group]))
        if gvis >= min_vis and 0.0 <= gx < w and 0.0 <= gy < h:
            if math.hypot(gx - cx_px, gy - cy_px) > 14.0:
                pts_out.append({"x": gx, "y": gy, "label": 1})

    hseg_u8 = hseg.astype(np.uint8) * 255
    dist_map = cv2.distanceTransform(hseg_u8, cv2.DIST_L2, 5)
    for j_idx in (13, 14, 15, 16, 25, 26, 27, 28):
        jx, jy = float(hlm[j_idx].x * w), float(hlm[j_idx].y * h)
        min_v = 0.50 if j_idx <= 16 else 0.22
        if hlm[j_idx].visibility > min_v and 4.0 <= jx < w - 4 and 4.0 <= jy < h - 4:
            r_ix, r_iy = int(round(jx)), int(round(jy))
            if hseg[r_iy, r_ix] and float(dist_map[r_iy, r_ix]) >= (2.0 if j_idx <= 16 else 5.0):
                if all(math.hypot(jx - float(p["x"]), jy - float(p["y"])) > 22.0 for p in pts_out):
                    pts_out.append({"x": jx, "y": jy, "label": 1})

    # Sample interior lower-torso / skirt / leg points from `hseg` so contrasting waist borders never split the outfit
    if len(ys) > 80:
        y_top_b, y_bot_b = int(ys.min()), int(ys.max())
        body_span = max(1, y_bot_b - y_top_b)
        for frac in (0.72, 0.87):
            yb = int(round(y_top_b + body_span * frac))
            r0, r1 = max(0, yb - 12), min(h, yb + 13)
            band = dist_map[r0:r1, :]
            if band.size > 0 and float(band.max()) >= 5.0:
                ly_rel, lx = np.unravel_index(int(np.argmax(band)), band.shape)
                px_l = float(lx)
                py_l = float(r0 + ly_rel)
                if all(math.hypot(px_l - float(p["x"]), py_l - float(p["y"])) > 28.0 for p in pts_out):
                    pts_out.append({"x": px_l, "y": py_l, "label": 1})

    for ox, oy in other_poses:
        pts_out.append({"x": ox, "y": oy, "label": 0})

    return pts_out, box_out, False


def _write_flipbook_progress(
    progress_json: Optional[str],
    percent: int,
    stage: str,
    stage_label: str,
    detail: str,
    current_step: int = 0,
    total_steps: int = 0,
) -> None:
    """Atomically writes live Flipbook progress JSON so UI/API polling shows exact active stage & step."""
    if not progress_json:
        return
    try:
        import time
        os.makedirs(os.path.dirname(os.path.abspath(progress_json)), exist_ok=True)
        payload = {
            "percent": max(0, min(100, int(percent))),
            "stage": stage,
            "stageLabel": stage_label,
            "detail": detail,
            "currentStep": int(current_step),
            "totalSteps": int(total_steps),
            "updatedAt": time.time(),
        }
        tmp_p = f"{progress_json}.tmp.{os.getpid()}"
        with open(tmp_p, "w", encoding="utf-8") as pf:
            json.dump(payload, pf)
        os.replace(tmp_p, progress_json)
    except Exception:
        pass


def _run_sam2_isolation(
    cropped_frames: List[np.ndarray],
    clicks_spec: Optional[str],
    chunk_frames: int = 60,
    min_shot_len: int = 4,
    progress_json: Optional[str] = None,
) -> Tuple[List[Optional[np.ndarray]], List[int]]:
    """Tracks the user-clicked subject per shot via `.venv_sam2/scripts/sam2_tracker.py`."""
    sam2_py = _resolve_sam2_python()
    tracker_script = os.path.join(SCRIPT_DIR, "sam2_tracker.py")
    if not os.path.exists(tracker_script):
        raise RuntimeError(f"Missing SAM 2 tracker script: {tracker_script}")

    clicks_by_shot: Dict[int, Dict] = {}
    if clicks_spec:
        parsed = json.loads(clicks_spec)
        items = parsed.get("clicks", parsed) if isinstance(parsed, dict) else parsed
        if isinstance(items, list):
            for entry in items:
                if isinstance(entry, dict) and "shotIndex" in entry:
                    clicks_by_shot[int(entry["shotIndex"])] = entry

    shot_starts = _detect_visual_shot_boundaries(cropped_frames, min_shot_len=min_shot_len)
    pose_landmarker = _create_pose_only_landmarker()
    work_dir = tempfile.mkdtemp(prefix="flipbook_sam2_")
    frames_dir = os.path.join(work_dir, "frames")
    masks_dir = os.path.join(work_dir, "masks")
    shots_json = os.path.join(work_dir, "shots.json")
    os.makedirs(frames_dir, exist_ok=True)
    os.makedirs(masks_dir, exist_ok=True)

    try:
        max_io_workers = min(6, max(2, os.cpu_count() or 4))

        def _write_jpg(item: Tuple[int, np.ndarray]) -> None:
            idx_f, fr_rgb = item
            cv2.imwrite(
                os.path.join(frames_dir, f"{idx_f + 1:05d}.jpg"),
                cv2.cvtColor(fr_rgb, cv2.COLOR_RGB2BGR),
                [cv2.IMWRITE_JPEG_QUALITY, 94],
            )

        with concurrent.futures.ThreadPoolExecutor(max_workers=max_io_workers) as io_pool:
            list(io_pool.map(_write_jpg, enumerate(cropped_frames)))

        shots_payload = []
        for s_idx in range(len(shot_starts) - 1):
            i0, i1 = shot_starts[s_idx], shot_starts[s_idx + 1]
            c_entry = clicks_by_shot.get(s_idx, {})
            clicks_list = []
            if isinstance(c_entry.get("clicks"), list):
                clicks_list = c_entry["clicks"]
            elif "xNorm" in c_entry and "yNorm" in c_entry:
                clicks_list = [{"xNorm": float(c_entry["xNorm"]), "yNorm": float(c_entry["yNorm"]), "label": 1}]
            elif "x" in c_entry and "y" in c_entry:
                clicks_list = [{"x": float(c_entry["x"]), "y": float(c_entry["y"]), "label": 1}]

            is_skip = bool(c_entry.get("skip", False))
            exp_clicks = clicks_list
            exp_box: Optional[List[float]] = None
            prefer_whole = False
            if (not is_skip) and i0 < len(cropped_frames):
                exp_clicks, exp_box, prefer_whole = _expand_sam2_shot_prompts(
                    cropped_frames[i0], clicks_list, pose_landmarker
                )

            shots_payload.append({
                "shotIndex": s_idx,
                "startFrame": i0,
                "endFrame": i1,
                "skip": is_skip,
                "clicks": exp_clicks,
                "box": exp_box,
                "preferWholeMask": prefer_whole,
            })

        with open(shots_json, "w", encoding="utf-8") as sf:
            json.dump({"shots": shots_payload}, sf)

        cmd = [
            sam2_py,
            tracker_script,
            "--frames-dir", frames_dir,
            "--shots-json", shots_json,
            "--out-masks-dir", masks_dir,
            "--chunk-frames", str(max(4, int(chunk_frames))),
        ]
        if progress_json:
            cmd.extend(["--progress-json", progress_json, "--progress-start-pct", "14", "--progress-end-pct", "56"])
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(f"SAM 2 tracker failed ({res.returncode}): {res.stderr[-600:]}")

        def _read_mask(idx_m: int) -> Optional[np.ndarray]:
            m_path = os.path.join(masks_dir, f"{idx_m + 1:05d}.png")
            raw_u8 = cv2.imread(m_path, cv2.IMREAD_GRAYSCALE) if os.path.exists(m_path) else None
            if raw_u8 is None:
                return None
            m_arr = raw_u8.astype(np.float32) / 255.0
            return np.clip(cv2.GaussianBlur(m_arr, (5, 5), 1.0), 0.0, 1.0)

        with concurrent.futures.ThreadPoolExecutor(max_workers=max_io_workers) as io_pool:
            masks = list(io_pool.map(_read_mask, range(len(cropped_frames))))
        return masks, shot_starts
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)


def _load_card_font(size: int) -> ImageFont.ImageFont:
    for fname in ("segoesc.ttf", "arialbd.ttf", "arial.ttf"):
        try:
            return ImageFont.truetype(fname, size)
        except Exception:
            continue
    return ImageFont.load_default()


def _load_handwriting_font(size: int) -> ImageFont.ImageFont:
    """Loads an expressive handwritten ink font for Thumb-Flip page lyrics (Flippist style)."""
    for fname in ("segoeprb.ttf", "Inkfree.ttf", "comicbd.ttf", "segoescb.ttf", "arialbd.ttf"):
        try:
            return ImageFont.truetype(fname, size)
        except Exception:
            continue
    return ImageFont.load_default()


def _parse_lyrics_spec(lyrics_spec: Optional[str], total_dur: float) -> List[Tuple[float, float, str]]:
    """Parses JSON or plain-text lyric lines (`0-3: line text` or untimed lines split evenly)."""
    if not lyrics_spec or not lyrics_spec.strip():
        return []
    raw = lyrics_spec.lstrip("\ufeff").strip()
    entries: List[Tuple[float, float, str]] = []
    if raw.startswith("["):
        try:
            arr = json.loads(raw)
            if isinstance(arr, list):
                for item in arr:
                    if isinstance(item, dict) and str(item.get("text", "")).strip():
                        s = max(0.0, float(item.get("startSec", 0.0)))
                        e = max(s + 0.4, float(item.get("endSec", s + 3.0)))
                        entries.append((s, e, str(item["text"]).strip()))
            if entries:
                return entries
        except Exception:
            pass

    lines = [ln.strip() for ln in raw.splitlines() if ln.strip()]
    timed_re = re.compile(r"^\s*(\d+(?:\.\d+)?)\s*(?:-|to|–|->)\s*(\d+(?:\.\d+)?)\s*[:|\]]\s*(.+)$", re.IGNORECASE)
    untimed: List[str] = []
    for ln in lines:
        ln_clean = ln.lstrip("\ufeff").strip()
        m = timed_re.match(ln_clean)
        if m:
            s = max(0.0, float(m.group(1)))
            e = max(s + 0.4, float(m.group(2)))
            txt = m.group(3).strip()
            if txt:
                entries.append((s, e, txt))
        else:
            untimed.append(ln_clean)

    if untimed:
        span = max(2.0, total_dur)
        slot = span / float(len(untimed))
        for idx, txt in enumerate(untimed):
            entries.append((idx * slot, (idx + 1) * slot, txt))
    entries.sort(key=lambda x: x[0])
    return entries


def _get_lyric_at_time(entries: List[Tuple[float, float, str]], t_sec: float) -> str:
    for s, e, txt in entries:
        if s <= t_sec < e:
            return txt
    return ""


def _is_dark_or_blank_frame(rgb_arr: np.ndarray) -> bool:
    """Detects black/blank frames AND washed-out white-flash fade-in frames so Card #1 always has full color."""
    gray = cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2GRAY)
    mean_v = float(gray.mean())
    std_v = float(gray.std())
    if mean_v < 22.0 or std_v < 9.0:
        return True
    p10_v = float(np.percentile(gray, 10))
    return (mean_v > 170.0 and std_v < 36.0) or (p10_v > 115.0 and std_v < 40.0)


def _crop_bottom_watermark(rgb_arr: np.ndarray, crop_bottom_pct: float) -> np.ndarray:
    if crop_bottom_pct <= 0.0:
        return rgb_arr
    h = rgb_arr.shape[0]
    keep_h = max(32, int(round(h * (1.0 - min(0.28, crop_bottom_pct)))))
    return rgb_arr[:keep_h, :, :]


def _is_clean_white_paper_card(rgb_arr: np.ndarray) -> bool:
    """Detects whether a card already sits on clean white/ivory studio paper (e.g. ChatGPT pose sheet)."""
    h, w, _ = rgb_arr.shape
    bw = max(4, int(min(w, h) * 0.05))
    border_px = np.concatenate(
        [
            rgb_arr[:bw, :, :].reshape(-1, 3),
            rgb_arr[h - bw :, :, :].reshape(-1, 3),
            rgb_arr[:, :bw, :].reshape(-1, 3),
            rgb_arr[:, w - bw :, :].reshape(-1, 3),
        ],
        axis=0,
    )
    white_frac = float((border_px.min(axis=1) >= 225).mean())
    return white_frac >= 0.72


def _extract_subject_alpha_for_cutout(
    rgb_arr: np.ndarray,
    fg_mask: Optional[np.ndarray],
    is_clean_sheet: bool,
) -> np.ndarray:
    """Builds clean [0..1] foreground mask for either raw video (MediaPipe) or white-paper illustration."""
    h, w, _ = rgb_arr.shape
    if fg_mask is not None and not is_clean_sheet:
        # Keep primary subject PLUS substantial attached parts (e.g., upper torso/head across a crease like Card 20)
        fg_a = np.clip((fg_mask - 0.25) / 0.55, 0.0, 1.0)
        fg_bin_a = ((fg_a > 0.22).astype(np.uint8)) * 255
        na, la, sa, ca = cv2.connectedComponentsWithStats(fg_bin_a)
        if na > 2:
            ml_a = 1 + max(range(na - 1), key=lambda i: int(sa[i + 1, cv2.CC_STAT_AREA]))
            max_area_a = int(sa[ml_a, cv2.CC_STAT_AREA])
            mx0 = int(sa[ml_a, cv2.CC_STAT_LEFT])
            mx1 = mx0 + int(sa[ml_a, cv2.CC_STAT_WIDTH])
            keep_comp = (la == ml_a)
            min_keep_area = max(int(h * w * 0.004), int(max_area_a * 0.04))
            for ci_a in range(1, na):
                if ci_a == ml_a:
                    continue
                if int(sa[ci_a, cv2.CC_STAT_AREA]) >= min_keep_area and (mx0 - int(w * 0.18)) <= float(ca[ci_a][0]) <= (mx1 + int(w * 0.18)):
                    keep_comp = keep_comp | (la == ci_a)
            keep_dil = cv2.dilate((keep_comp.astype(np.uint8)) * 255, np.ones((7, 7), np.uint8)) > 0
            fg_a = np.where(keep_dil, fg_a, 0.0)
        fg_solid = ((fg_a > 0.26).astype(np.uint8)) * 255
        fg_solid = cv2.morphologyEx(fg_solid, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
        rgb_lab = cv2.cvtColor(cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2BGR), cv2.COLOR_BGR2LAB).astype(np.float32)
        bg_ring = (fg_solid == 0)
        bg_border_med = np.median(rgb_lab[: max(8, h // 12), :][bg_ring[: max(8, h // 12), :]], axis=0) if bool(bg_ring[: max(8, h // 12), :].any()) else None
        cnt_f, hier_f = cv2.findContours(fg_solid, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
        if hier_f is not None:
            for ci_f, c_f in enumerate(cnt_f):
                area_c = cv2.contourArea(c_f)
                if hier_f[0][ci_f][3] != -1 and area_c < (h * w * 0.0014):
                    if area_c < (h * w * 0.00035) or bg_border_med is None:
                        cv2.drawContours(fg_solid, [c_f], -1, 255, thickness=-1)
                    else:
                        hm_f = np.zeros_like(fg_solid)
                        cv2.drawContours(hm_f, [c_f], -1, 255, -1)
                        hole_med = np.median(rgb_lab[hm_f > 0], axis=0)
                        if float(np.linalg.norm(hole_med[1:] - bg_border_med[1:])) > 16.0 or abs(float(hole_med[0] - bg_border_med[0])) > 32.0:
                            cv2.drawContours(fg_solid, [c_f], -1, 255, thickness=-1)
        fg_a = np.maximum(fg_a, cv2.GaussianBlur(fg_solid.astype(np.float32) / 255.0, (5, 5), 0.9) * 0.95)
        return np.clip(fg_a, 0.0, 1.0)
    # Clean white paper sheet: isolate drawn subject via non-white ink/color pixels + close gaps
    min_ch = rgb_arr.min(axis=2)
    fg = ((min_ch < 236).astype(np.uint8)) * 255
    fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15)))
    contours, hierarchy = cv2.findContours(fg, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    if hierarchy is not None and len(hierarchy) > 0:
        for idx_c, cnt in enumerate(contours):
            if hierarchy[0][idx_c][3] != -1 and cv2.contourArea(cnt) < (h * w * 0.06):
                cv2.drawContours(fg, [cnt], -1, 255, thickness=-1)
    if int((fg > 0).sum()) < int(h * w * 0.03):
        return np.ones((h, w), dtype=np.float32)
    return cv2.GaussianBlur(fg.astype(np.float32) / 255.0, (5, 5), 1.0)


def _anonymize_face_oval(
    rgb_arr: np.ndarray,
    face_info: Optional[Tuple[Tuple[float, float], Tuple[float, float], float]],
    fg_mask: Optional[np.ndarray] = None,
) -> Tuple[np.ndarray, Optional[np.ndarray]]:
    """Replaces photorealistic facial features (eyes/nose/mouth) inside the face oval with smooth
    natural-matched skin shading while keeping hairline, earrings, jawline, and hair strands intact,
    preventing copyright-claimable likeness while preserving dance pose & costume flow.
    """
    if face_info is None:
        return rgb_arr, None
    h, w, _ = rgb_arr.shape
    (cx_n, cy_n), (rx_n, ry_n), ang_deg = face_info
    cx = int(round(cx_n * w))
    cy = int(round(cy_n * h))
    rx = max(6, int(round(rx_n * w)))
    ry = max(8, int(round(ry_n * h)))
    if cx < 0 or cx >= w or cy < 0 or cy >= h:
        return rgb_arr, None

    # Sample warm skin tone from cheek/jaw ring inside head mask (avoiding dark eyes/hair shadows)
    sample_ring = np.zeros((h, w), dtype=np.uint8)
    cv2.ellipse(sample_ring, (cx, cy), (int(rx * 1.45), int(ry * 1.40)), ang_deg, 0, 360, 255, -1)
    bgr = cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2BGR)
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    skin_pts = (sample_ring > 0) & (lab[:, :, 0] > 95.0) & (lab[:, :, 0] < 242.0) & (lab[:, :, 1] > 125.0)
    if fg_mask is not None:
        skin_pts = skin_pts & (fg_mask > 0.38)
    if int(skin_pts.sum()) >= 20:
        sp = lab[skin_pts]
        # Use 68th percentile luminance & median chroma so face oval blends seamlessly with lit forehead/cheeks
        skin_lab = np.array(
            [
                float(np.percentile(sp[:, 0], 68)),
                float(np.median(sp[:, 1])),
                float(np.median(sp[:, 2])),
            ],
            dtype=np.float32,
        )
    else:
        skin_lab = np.array([186.0, 137.0, 145.0], dtype=np.float32)

    oval_u8 = np.zeros((h, w), dtype=np.uint8)
    cv2.ellipse(oval_u8, (cx, cy), (rx, ry), ang_deg, 0, 360, 255, -1)
    if fg_mask is not None:
        oval_u8 = cv2.bitwise_and(oval_u8, ((fg_mask > 0.35).astype(np.uint8)) * 255)
    # Replace dark eyes, eyelashes, AND real eyebrows inside central brow-to-chin oval, while protecting top hairline & side hair
    yy_rel, xx_rel = np.mgrid[0:h, 0:w].astype(np.float32)
    rad_ang = math.radians(ang_deg)
    ca_r, sa_r = math.cos(rad_ang), math.sin(rad_ang)
    dx_r = ((xx_rel - cx) * ca_r + (yy_rel - cy) * sa_r) / max(1.0, float(rx))
    dy_r = (-(xx_rel - cx) * sa_r + (yy_rel - cy) * ca_r) / max(1.0, float(ry))
    chroma_lab = np.hypot(lab[:, :, 1] - 128.0, lab[:, :, 2] - 128.0)
    is_dark_hair_or_eye = (lab[:, :, 0] < 78.0) & (chroma_lab < 16.0)
    # Central facial feature mask covers eyebrows (dy in [-0.72, -0.20]) down to mouth (dy <= 0.78)
    central_face_zone = (np.abs(dx_r) < 0.74) & (dy_r >= -0.74) & (dy_r <= 0.80)
    top_hair_guard = (dy_r < -0.72) & (lab[:, :, 0] < 92.0)
    keep_skin_mask = (~is_dark_hair_or_eye) | central_face_zone
    oval_u8 = np.where(keep_skin_mask & (~top_hair_guard), oval_u8, 0).astype(np.uint8)

    k_blur = max(5, (int(min(rx, ry) * 0.48)) | 1)
    alpha_f = cv2.GaussianBlur(oval_u8.astype(np.float32) / 255.0, (k_blur, k_blur), max(1.8, rx * 0.22))
    alpha_f = np.where(
        top_hair_guard | ((lab[:, :, 0] < 65.0) & (chroma_lab < 14.0) & (~central_face_zone)),
        0.0,
        alpha_f,
    )

    # Build gentle 3D lighting gradient across the clean skin oval (brighter center-brow, softer warm jaw shadow)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    dx = (xx - cx) / max(1.0, float(rx))
    dy = (yy - cy) / max(1.0, float(ry))
    radial = np.clip(1.0 - (dx * dx * 0.72 + dy * dy * 0.85), 0.0, 1.0)
    fill_lab = np.empty_like(lab)
    fill_lab[:, :, 0] = np.clip(skin_lab[0] + (radial - 0.45) * 10.0 - np.clip(dy, 0.0, 1.0) * 5.0, 78.0, 242.0)
    fill_lab[:, :, 1] = np.clip(skin_lab[1], 126.0, 158.0)
    fill_lab[:, :, 2] = np.clip(skin_lab[2], 126.0, 168.0)
    fill_rgb = cv2.cvtColor(cv2.cvtColor(fill_lab.astype(np.uint8), cv2.COLOR_LAB2BGR), cv2.COLOR_BGR2RGB).astype(np.float32)

    out_rgb = rgb_arr.astype(np.float32) * (1.0 - alpha_f[:, :, None]) + fill_rgb * alpha_f[:, :, None]
    suppress_mask = cv2.dilate(oval_u8, np.ones((15, 15), np.uint8)) > 0
    return np.clip(out_rgb, 0, 255).astype(np.uint8), suppress_mask


COSTUME_PALETTES: Dict[str, Dict] = {
    "emerald_gold": {"hue": 76.0, "accent_hue": 22.0, "tint_s": 108.0, "sat_mult": 1.12, "silk_rgb": (20.0, 122.0, 74.0), "keep_gold": True},
    "crimson_rose": {"hue": 173.0, "accent_hue": 23.0, "tint_s": 115.0, "sat_mult": 1.14, "silk_rgb": (162.0, 26.0, 50.0), "keep_gold": True},
    "royal_violet": {"hue": 140.0, "accent_hue": 12.0, "tint_s": 104.0, "sat_mult": 1.12, "silk_rgb": (98.0, 42.0, 152.0), "keep_gold": True},
    "warm_saffron": {"hue": 15.0, "accent_hue": 170.0, "tint_s": 118.0, "sat_mult": 1.15, "silk_rgb": (208.0, 98.0, 22.0), "keep_gold": False},
    "peacock_teal": {"hue": 89.0, "accent_hue": 10.0, "tint_s": 110.0, "sat_mult": 1.12, "silk_rgb": (16.0, 118.0, 126.0), "keep_gold": True},
}

# Minimal 2-tone flat alcohol-marker saree/outfit pairs for `paper_sketch_blank` (hi_rgb, lo_rgb)
PAPER_SKETCH_PALETTES: Dict[str, Tuple[Tuple[float, float, float], Tuple[float, float, float]]] = {
    "emerald_gold": ((26.0, 174.0, 86.0), (15.0, 132.0, 63.0)),
    "crimson_rose": ((214.0, 48.0, 68.0), (156.0, 26.0, 44.0)),
    "royal_violet": ((126.0, 62.0, 198.0), (84.0, 34.0, 146.0)),
    "warm_saffron": ((238.0, 128.0, 28.0), (190.0, 84.0, 16.0)),
    "peacock_teal": ((20.0, 164.0, 168.0), (12.0, 118.0, 126.0)),
}

_SF_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
_SF_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def _ps_run_mp_box(segmenter, rgb_arr: np.ndarray, sx0: int, sy0: int, side: int) -> Tuple[np.ndarray, np.ndarray]:
    h, w, _ = rgb_arr.shape
    sq_rgb = np.full((side, side, 3), 128, dtype=np.uint8)
    ix0, iy0 = max(0, sx0), max(0, sy0)
    ix1, iy1 = min(w, sx0 + side), min(h, sy0 + side)
    dx0, dy0 = ix0 - sx0, iy0 - sy0
    dx1, dy1 = dx0 + (ix1 - ix0), dy0 + (iy1 - iy0)
    if ix1 <= ix0 or iy1 <= iy0:
        return np.zeros((h, w, 6), dtype=np.float32), np.zeros((h, w), dtype=np.float32)
    sq_rgb[dy0:dy1, dx0:dx1] = rgb_arr[iy0:iy1, ix0:ix1]
    sq_in = cv2.resize(sq_rgb, (256, 256), interpolation=cv2.INTER_AREA if side > 256 else cv2.INTER_CUBIC)
    res = segmenter.segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(sq_in)))
    probs_sq = np.stack([m.numpy_view().squeeze() for m in res.confidence_masks], axis=-1).astype(np.float32)
    probs_side = cv2.resize(probs_sq, (side, side), interpolation=cv2.INTER_CUBIC)
    out_p = np.zeros((h, w, 6), dtype=np.float32)
    out_w = np.zeros((h, w), dtype=np.float32)
    out_p[iy0:iy1, ix0:ix1] = np.clip(probs_side[dy0:dy1, dx0:dx1], 0.0, 1.0)
    w_box = np.ones((iy1 - iy0, ix1 - ix0), dtype=np.float32)
    pad_f = max(8, int(min(w_box.shape) * 0.12))
    if sy0 + side < h:
        w_box[-pad_f:, :] *= np.linspace(1.0, 0.0, pad_f, dtype=np.float32)[:, None]
    out_w[iy0:iy1, ix0:ix1] = w_box
    return out_p, out_w


def _ps_run_mp_dual(segmenter, rgb_arr: np.ndarray, fg_mask: Optional[np.ndarray]) -> np.ndarray:
    h, w, _ = rgb_arr.shape
    mask = fg_mask if fg_mask is not None else np.ones((h, w), dtype=np.float32)
    ys, xs = np.where(mask > 0.30)
    if len(xs) < 20:
        side = max(h, w)
        p, _ = _ps_run_mp_box(segmenter, rgb_arr, (w - side) // 2, (h - side) // 2, side)
        return p
    x0, x1, y0, y1 = int(xs.min()), int(xs.max()), int(ys.min()), int(ys.max())
    bw, bh = max(1, x1 - x0 + 1), max(1, y1 - y0 + 1)
    s1 = int(max(64, round(max(bw, bh) * 1.16)))
    p1, w1 = _ps_run_mp_box(segmenter, rgb_arr, int(round((x0 + x1) * 0.5 - s1 * 0.5)), int(round((y0 + y1) * 0.5 - s1 * 0.5)), s1)
    uh = int(round(bh * 0.56))
    ys_u, xs_u = np.where(mask[y0:min(h, y0 + uh), :] > 0.30)
    if len(xs_u) >= 20:
        ux0, ux1 = int(xs_u.min()), int(xs_u.max())
        s2 = int(max(64, round(max(max(1, ux1 - ux0 + 1), max(1, uh)) * 1.18)))
        p2, w2 = _ps_run_mp_box(segmenter, rgb_arr, int(round((ux0 + ux1) * 0.5 - s2 * 0.5)), int(round((y0 + min(h, y0 + uh)) * 0.5 - s2 * 0.5)), s2)
        w2b = w2 * 1.5
        d = np.maximum(1e-4, w1 + w2b)
        fused = (p1 * w1[:, :, None] + p2 * w2b[:, :, None]) / d[:, :, None]
        fused[(w1 + w2) < 1e-3, 0] = 1.0
        return fused
    return p1


def _ps_run_segformer_cloth(net, rgb_arr: np.ndarray, fg_mask: Optional[np.ndarray]) -> np.ndarray:
    """Returns float32 clothes probability map (H, W) from SegFormer-B2-Clothes ONNX (classes 4,5,6,7,8,17)."""
    h, w, _ = rgb_arr.shape
    mask = fg_mask if fg_mask is not None else np.ones((h, w), dtype=np.float32)
    ys, xs = np.where(mask > 0.30)
    if len(xs) >= 20:
        x0, x1, y0, y1 = int(xs.min()), int(xs.max()), int(ys.min()), int(ys.max())
        bw, bh = max(1, x1 - x0 + 1), max(1, y1 - y0 + 1)
        side = int(max(128, round(max(bw, bh) * 1.14)))
        sx0 = int(round((x0 + x1) * 0.5 - side * 0.5))
        sy0 = int(round((y0 + y1) * 0.5 - side * 0.5))
    else:
        side = max(h, w)
        sx0, sy0 = (w - side) // 2, (h - side) // 2

    sq = np.full((side, side, 3), 128, dtype=np.uint8)
    ix0, iy0 = max(0, sx0), max(0, sy0)
    ix1, iy1 = min(w, sx0 + side), min(h, sy0 + side)
    dx0, dy0 = ix0 - sx0, iy0 - sy0
    dx1, dy1 = dx0 + (ix1 - ix0), dy0 + (iy1 - iy0)
    sq[dy0:dy1, dx0:dx1] = rgb_arr[iy0:iy1, ix0:ix1]

    in_rgb = cv2.resize(sq, (512, 512), interpolation=cv2.INTER_AREA if side > 512 else cv2.INTER_CUBIC)
    inp = (in_rgb.astype(np.float32) / 255.0 - _SF_MEAN) / _SF_STD
    net.setInput(np.transpose(inp, (2, 0, 1))[None, ...])
    logits = net.forward()[0]
    logits = logits - logits.max(axis=0, keepdims=True)
    ex = np.exp(logits)
    probs = ex / np.maximum(1e-8, ex.sum(axis=0, keepdims=True))
    cloth_hw = probs[4] + probs[5] + probs[6] + probs[7] + probs[8] + probs[17]
    cloth_side = cv2.resize(cloth_hw, (side, side), interpolation=cv2.INTER_CUBIC)
    out = np.zeros((h, w), dtype=np.float32)
    out[iy0:iy1, ix0:ix1] = np.clip(cloth_side[dy0:dy1, dx0:dx1], 0.0, 1.0)
    return out


def _ps_fill_holes(mask: np.ndarray, max_area: int = 1200) -> np.ndarray:
    inv = (~mask).astype(np.uint8)
    n, lbl, stats, _ = cv2.connectedComponentsWithStats(inv)
    out = mask.copy()
    for i in range(1, n):
        x, y, bw, bh, area = stats[i]
        if x == 0 or y == 0 or x + bw >= inv.shape[1] or y + bh >= inv.shape[0]:
            continue
        if area <= max_area:
            out[lbl == i] = True
    return out


def _ps_smooth_contour(cnt: np.ndarray, eps_ratio: float = 0.0036) -> np.ndarray:
    peri = cv2.arcLength(cnt, True)
    return cv2.approxPolyDP(cnt, max(1.0, eps_ratio * peri), True)


def _ps_resolve_cloth_pair(rgb_arr: np.ndarray, clo_m: np.ndarray, costume_palette: str) -> Tuple[np.ndarray, np.ndarray]:
    if costume_palette in PAPER_SKETCH_PALETTES:
        hi, lo = PAPER_SKETCH_PALETTES[costume_palette]
        return np.array(hi, dtype=np.float32), np.array(lo, dtype=np.float32)
    # "original": derive clean vibrant 2-tone marker pair from source clothing's dominant hue
    if int(clo_m.sum()) >= 120:
        hsv = cv2.cvtColor(cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2BGR), cv2.COLOR_BGR2HSV).astype(np.float32)
        sat_ok = clo_m & (hsv[:, :, 1] >= 40.0) & (hsv[:, :, 2] >= 35.0)
        if int(sat_ok.sum()) >= 80:
            hist_h = np.bincount(np.clip(hsv[:, :, 0][sat_ok].astype(np.int32), 0, 179), minlength=180)
            dom_h = float(np.argmax(hist_h))
            dom_s = float(np.clip(np.percentile(hsv[:, :, 1][sat_ok], 70), 145.0, 225.0))
        else:
            dom_h, dom_s = 108.0, 175.0
        hi_hsv = np.uint8([[[int(round(dom_h)), int(round(dom_s)), 198]]])
        lo_hsv = np.uint8([[[int(round(dom_h)), int(round(min(240.0, dom_s * 1.06))), 142]]])
        hi_rgb = cv2.cvtColor(cv2.cvtColor(hi_hsv, cv2.COLOR_HSV2BGR), cv2.COLOR_BGR2RGB)[0, 0].astype(np.float32)
        lo_rgb = cv2.cvtColor(cv2.cvtColor(lo_hsv, cv2.COLOR_HSV2BGR), cv2.COLOR_BGR2RGB)[0, 0].astype(np.float32)
        return hi_rgb, lo_rgb
    hi, lo = PAPER_SKETCH_PALETTES["emerald_gold"]
    return np.array(hi, dtype=np.float32), np.array(lo, dtype=np.float32)


def _render_single_paper_sketch_blank(
    rgb_arr: np.ndarray,
    fg_mask: Optional[np.ndarray],
    mp_probs: np.ndarray,
    sf_cloth: Optional[np.ndarray],
    pose_pts: Optional[np.ndarray],
    costume_palette: str = "original",
    paper_rgb: Tuple[int, int, int] = BASE_PAPER_RGB,
) -> Tuple[np.ndarray, np.ndarray]:
    """Minimal 5-color hand-drawn alcohol-marker paper sketch with blank face (zero likeness),
    identical flat cream-peach skin across face/neck/arms/hands, solid ink-black hair,
    Pose-healed shoulders, spotless arms, real neural jawline, and 2x supersampled black fineliner ink.
    """
    h, w, _ = rgb_arr.shape
    base_fg = fg_mask.astype(np.float32) if fg_mask is not None else np.ones((h, w), dtype=np.float32)
    fg_sm = cv2.GaussianBlur(base_fg, (11, 11), 2.5)
    fg_bin = fg_sm > 0.42

    p_hair = cv2.GaussianBlur(mp_probs[:, :, 1], (9, 9), 2.0)
    p_bskin = cv2.GaussianBlur(mp_probs[:, :, 2], (9, 9), 2.0)
    p_face = cv2.GaussianBlur(mp_probs[:, :, 3], (9, 9), 2.0)
    p_cloth = cv2.GaussianBlur(mp_probs[:, :, 4], (9, 9), 2.0)
    sf_c = cv2.GaussianBlur(sf_cloth, (9, 9), 2.0) if sf_cloth is not None else None

    cls_map = np.where(fg_bin, np.argmax(np.stack([p_hair, p_bskin, p_face, p_cloth], axis=-1), axis=-1) + 1, 0).astype(np.uint8)

    for cid in (4, 3, 2, 1):
        m = (cls_map == cid).astype(np.uint8)
        n, cl, st, _ = cv2.connectedComponentsWithStats(m)
        for lid in range(1, n):
            if int(st[lid, cv2.CC_STAT_AREA]) < 220:
                comp = (cl == lid)
                ring = (cv2.dilate(comp.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0) & (~comp) & fg_bin & (cls_map != 0)
                vals = cls_map[ring]
                if len(vals) > 0:
                    cls_map[comp] = int(np.bincount(vals).argmax())

    hair_m = (cls_map == 1)
    face_m = (cls_map == 3)

    # Exact-pixel Pose shoulder cap healing + optional SegFormer upper-shoulder union
    if pose_pts is not None:
        sh_l, sh_r, el_l, el_r = pose_pts[11], pose_pts[12], pose_pts[13], pose_pts[14]
        sh_dist = float(np.hypot(sh_l[0] - sh_r[0], sh_l[1] - sh_r[1]))
        cap_r = max(22, int(round(sh_dist * 0.31)))
        for sh, el in ((sh_l, el_l), (sh_r, el_r)):
            if sh[2] < 0.35 or el[2] < 0.25:
                continue
            sx, sy, ex, ey = sh[0], sh[1], el[0], el[1]
            mx, my = sx + (ex - sx) * 0.34, sy + (ey - sy) * 0.34
            zone = np.zeros((h, w), dtype=np.uint8)
            cv2.circle(zone, (int(round(sx)), int(round(sy - cap_r * 0.26))), cap_r, 255, -1)
            cv2.line(zone, (int(round(sx)), int(round(sy - cap_r * 0.16))), (int(round(mx)), int(round(my))), 255, thickness=max(26, int(round(cap_r * 2.0))))
            zone_b = (zone > 0) & fg_bin & (~hair_m) & (~face_m)

            if sf_c is not None:
                cls_map[(sf_c > 0.30) & zone_b & (cls_map == 2)] = 4

            cloth_z = ((cls_map == 4) & zone_b).astype(np.uint8)
            if float(cloth_z.sum()) >= max(140.0, float(zone_b.sum()) * 0.22):
                ys_z, xs_z = np.where(cloth_z > 0)
                hull = cv2.convexHull(np.stack([xs_z, ys_z], axis=1).astype(np.int32))
                hm = np.zeros((h, w), dtype=np.uint8)
                cv2.fillConvexPoly(hm, hull, 255)
                cls_map[(hm > 0) & zone_b & (cls_map == 2)] = 4

    # Fill enclosed hip/skirt holes (prevents saree zari trim from showing as peach holes)
    ys_fg = np.where(fg_bin)[0]
    if len(ys_fg) > 0:
        fg_y0, fg_y1 = int(ys_fg.min()), int(ys_fg.max())
        fg_h = max(1, fg_y1 - fg_y0)
        f_ys = np.where(cls_map == 3)[0]
        face_bot = int(f_ys.max()) if len(f_ys) > 0 else (fg_y0 + int(fg_h * 0.25))
        hip_y = max(face_bot + int(fg_h * 0.14), fg_y0 + int(fg_h * 0.38))
        bg_side = cv2.dilate((~fg_bin).astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
        bg_side[max(0, h - 14):, :] = False
        bs = (cls_map == 2).astype(np.uint8)
        nb, lb, sb, _ = cv2.connectedComponentsWithStats(bs)
        for bid in range(1, nb):
            bx, by, bbw, bbh, barea = sb[bid]
            if by < hip_y:
                continue
            comp = (lb == bid)
            ring = (cv2.dilate(comp.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0) & (~comp)
            tc = float((cls_map[ring] == 4).sum())
            tb = float((bg_side & ring).sum())
            if tc > 0 and barea < int(fg_h * fg_h * 0.055) and (tc / max(1.0, tc + tb)) > 0.78:
                cls_map[comp] = 4

    hair_f = _ps_fill_holes((cls_map == 1) & fg_bin, 600) & fg_bin
    face_f = _ps_fill_holes((cls_map == 3) & fg_bin & (~hair_f), 600) & fg_bin & (~hair_f)
    clo_f = _ps_fill_holes((cls_map == 4) & fg_bin & (~hair_f) & (~face_f), 2800) & fg_bin & (~hair_f) & (~face_f)
    out = np.zeros_like(cls_map)
    out[fg_bin] = 2
    out[clo_f] = 4
    out[face_f] = 3
    out[hair_f] = 1

    # Remove disconnected clothes blobs on bare arms/elbows/wrists (< 12% of main garment area)
    clo_u8 = (out == 4).astype(np.uint8)
    nc, lc, sc, _ = cv2.connectedComponentsWithStats(clo_u8)
    if nc > 1:
        mc = 1 + int(np.argmax(sc[1:, cv2.CC_STAT_AREA]))
        ma = float(sc[mc, cv2.CC_STAT_AREA])
        for cid in range(1, nc):
            if cid != mc and float(sc[cid, cv2.CC_STAT_AREA]) < ma * 0.12:
                out[lc == cid] = 2

    hair_m = (cv2.GaussianBlur((out == 1).astype(np.float32), (9, 9), 2.0) > 0.5) & fg_bin
    face_m = (out == 3) & fg_bin & (~hair_m)
    clo_m = (cv2.GaussianBlur((out == 4).astype(np.float32), (11, 11), 2.4) > 0.5) & fg_bin & (~hair_m) & (~face_m)
    skin_m = fg_bin & (~hair_m) & (~clo_m)
    body_skin_m = skin_m & (~face_m)

    col_paper = np.array(paper_rgb, dtype=np.float32)
    col_hair = np.array([22.0, 18.0, 24.0], dtype=np.float32)
    col_skin = np.array([244.0, 207.0, 175.0], dtype=np.float32)
    col_cloth_hi, col_cloth_lo = _ps_resolve_cloth_pair(rgb_arr, clo_m, costume_palette)

    bgr = cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2BGR)
    bgr_sm = cv2.bilateralFilter(cv2.edgePreservingFilter(bgr, flags=1, sigma_s=40, sigma_r=0.25), 9, 45, 45)
    lab_s = cv2.cvtColor(bgr_sm, cv2.COLOR_BGR2LAB).astype(np.float32)[:, :, 0]
    clo_l = lab_s[clo_m]
    if len(clo_l) > 200:
        l_split = float(np.percentile(clo_l, 42))
        cloth_hi_sm = cv2.GaussianBlur((clo_m & (lab_s >= l_split)).astype(np.float32), (13, 13), 3.0)
        w_hi = np.clip((cloth_hi_sm - 0.35) / 0.30, 0.0, 1.0)
        cloth_rgb = col_cloth_lo[None, None, :] * (1.0 - w_hi[:, :, None]) + col_cloth_hi[None, None, :] * w_hi[:, :, None]
    else:
        cloth_rgb = np.full((h, w, 3), col_cloth_hi, dtype=np.float32)

    wh = cv2.GaussianBlur(hair_m.astype(np.float32), (5, 5), 1.0)
    ws = cv2.GaussianBlur(skin_m.astype(np.float32), (5, 5), 1.0)
    wc = cv2.GaussianBlur(clo_m.astype(np.float32), (5, 5), 1.0)
    wsum = np.maximum(1e-4, wh + ws + wc)
    fg_soft = np.clip((fg_sm - 0.25) / 0.40, 0.0, 1.0)
    flat_rgb = col_hair * (wh / wsum)[:, :, None] + col_skin * (ws / wsum)[:, :, None] + cloth_rgb * (wc / wsum)[:, :, None]
    canvas = col_paper * (1.0 - fg_soft[:, :, None]) + flat_rgb * fg_soft[:, :, None]

    ss = 2
    ink_ss = np.zeros((h * ss, w * ss), dtype=np.uint8)
    pen_outer = max(3, int(round(w * 0.0038 * ss)))
    pen_inner = max(3, int(round(w * 0.0029 * ss)))

    def _draw(mask_bool, thickness, eps_r=0.0038, min_peri=32.0, ext=False):
        mode = cv2.RETR_EXTERNAL if ext else cv2.RETR_LIST
        cnts, _ = cv2.findContours(mask_bool.astype(np.uint8) * 255, mode, cv2.CHAIN_APPROX_NONE)
        if ext and cnts:
            cnts = [max(cnts, key=cv2.contourArea)]
        scaled = [(_ps_smooth_contour(c, eps_r) * ss).astype(np.int32) for c in cnts if cv2.arcLength(c, True) >= min_peri]
        if scaled:
            cv2.polylines(ink_ss, scaled, True, 255, thickness=thickness, lineType=cv2.LINE_AA)

    _draw(fg_sm > 0.44, pen_outer, eps_r=0.0030, min_peri=40.0, ext=True)
    _draw(hair_m, pen_inner, eps_r=0.0036, min_peri=32.0)
    _draw(skin_m, pen_inner, eps_r=0.0036, min_peri=32.0)

    if face_m.any() and body_skin_m.any():
        nf, lf, sf_st, _ = cv2.connectedComponentsWithStats(face_m.astype(np.uint8))
        if nf > 1:
            best_f = 1 + int(np.argmax(sf_st[1:, cv2.CC_STAT_AREA]))
            f_main = (lf == best_f).astype(np.uint8)
            b_dil = cv2.dilate(body_skin_m.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))) > 0
            fy_top, fy_h = int(sf_st[best_f, cv2.CC_STAT_TOP]), int(sf_st[best_f, cv2.CC_STAT_HEIGHT])
            ys_j, xs_j = np.where((f_main > 0) & b_dil & (np.arange(h)[:, None] >= fy_top + int(fy_h * 0.45)))
            if len(xs_j) >= 12:
                ux = np.unique(xs_j).astype(np.float32)
                uy = np.array([float(ys_j[xs_j == int(x)].max()) for x in ux], dtype=np.float32)
                if len(ux) >= 8:
                    xm, xs_s = float(ux.mean()), max(1.0, float(ux.std()))
                    coef = np.polyfit((ux - xm) / xs_s, uy, deg=2)
                    xs_p = np.linspace(float(ux.min()), float(ux.max()), 36)
                    ys_p = np.polyval(coef, (xs_p - xm) / xs_s)
                    cv2.polylines(ink_ss, [np.stack([xs_p * ss, ys_p * ss], axis=1).astype(np.int32).reshape(-1, 1, 2)], False, 255, thickness=pen_inner, lineType=cv2.LINE_AA)

    gray_c = cv2.cvtColor(bgr_sm, cv2.COLOR_BGR2GRAY).astype(np.float32)
    raw_fold = ((cv2.GaussianBlur(gray_c, (15, 15), 3.4) - cv2.GaussianBlur(gray_c, (3, 3), 1.0)) > 6.2) & (cv2.erode(clo_m.astype(np.uint8), np.ones((11, 11), np.uint8)) > 0)
    nf2, lf2, sf2, _ = cv2.connectedComponentsWithStats(raw_fold.astype(np.uint8))
    folds = np.zeros((h, w), dtype=np.uint8)
    for fid in range(1, nf2):
        if max(int(sf2[fid, cv2.CC_STAT_WIDTH]), int(sf2[fid, cv2.CC_STAT_HEIGHT])) >= 48 and int(sf2[fid, cv2.CC_STAT_AREA]) >= 80:
            folds[lf2 == fid] = 255
    folds_ss = cv2.resize(folds, (w * ss, h * ss), interpolation=cv2.INTER_LINEAR)
    _, folds_ss = cv2.threshold(cv2.GaussianBlur(folds_ss, (3, 3), 0.7), 105, 255, cv2.THRESH_BINARY)
    folds_ss = cv2.dilate(folds_ss, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (max(2, pen_inner - 1), max(2, pen_inner - 1))))
    ink_ss = np.maximum(ink_ss, folds_ss)

    ink_alpha = cv2.resize(ink_ss, (w, h), interpolation=cv2.INTER_AREA).astype(np.float32) / 255.0
    out_rgb = canvas * (1.0 - ink_alpha[:, :, None] * 0.94) + np.array([22.0, 18.0, 24.0], dtype=np.float32) * (ink_alpha[:, :, None] * 0.94)
    return np.clip(out_rgb, 0, 255).astype(np.uint8), fg_sm


def _render_paper_sketch_blank_cards(
    cropped_frames: List[np.ndarray],
    masks: List[Optional[np.ndarray]],
    clean_flags: List[bool],
    costume_palette: str = "original",
    forced_shot_starts: Optional[List[int]] = None,
    progress_json: Optional[str] = None,
) -> Tuple[List[np.ndarray], List[Optional[np.ndarray]]]:
    """Streaming 3-frame sliding-window processor for `paper_sketch_blank`.
    Uses O(1) memory (~35 MB instead of ~3.5+ GB for 300-card videos) while preserving
    exact in-shot temporal probability smoothing, Pose shoulder healing, and SegFormer assist.
    """
    n = len(cropped_frames)
    if not (HAS_MEDIAPIPE and os.path.exists(MULTICLASS_MODEL_PATH)):
        fallback = [
            _stylize_to_card_art(cropped_frames[i], "flat_comic", masks[i], BASE_PAPER_RGB, is_clean_sheet=clean_flags[i], draw_silhouette_rim=False)
            for i in range(n)
        ]
        return fallback, masks

    shot_set = set(forced_shot_starts or [])
    out_cards: List[Optional[np.ndarray]] = [None] * n

    pose_ctx = None
    if os.path.exists(POSE_MODEL_PATH):
        pose_opts = mp_vision.PoseLandmarkerOptions(
            base_options=mp_python.BaseOptions(model_asset_path=POSE_MODEL_PATH),
            running_mode=mp_vision.RunningMode.IMAGE,
            num_poses=1,
            min_pose_detection_confidence=0.35,
            min_pose_presence_confidence=0.35,
        )
        pose_ctx = mp_vision.PoseLandmarker.create_from_options(pose_opts)

    seg_opts = mp_vision.ImageSegmenterOptions(
        base_options=mp_python.BaseOptions(model_asset_path=MULTICLASS_MODEL_PATH),
        running_mode=mp_vision.RunningMode.IMAGE,
        output_confidence_masks=True,
        output_category_mask=False,
    )
    seg_ctx = mp_vision.ImageSegmenter.create_from_options(seg_opts)

    sf_net = None
    if os.path.exists(SEGFORMER_ONNX_PATH):
        try:
            sf_net = cv2.dnn.readNetFromONNX(SEGFORMER_ONNX_PATH)
        except Exception:
            sf_net = None

    def _parse_one(idx: int) -> Tuple[Optional[np.ndarray], Optional[np.ndarray], Optional[np.ndarray]]:
        if idx < 0 or idx >= n or clean_flags[idx]:
            return None, None, None
        fr = cropped_frames[idx]
        mk = masks[idx]
        fh, fw = fr.shape[:2]
        pose_arr: Optional[np.ndarray] = None
        if pose_ctx is not None:
            res = pose_ctx.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(fr)))
            if res and res.pose_landmarks:
                pose_arr = np.array(
                    [[lm.x * fw, lm.y * fh, float(getattr(lm, "visibility", 1.0))] for lm in res.pose_landmarks[0]],
                    dtype=np.float32,
                )
        mp_p = _ps_run_mp_dual(seg_ctx, fr, mk).astype(np.float16)
        sf_p: Optional[np.ndarray] = None
        if sf_net is not None:
            try:
                sf_p = _ps_run_segformer_cloth(sf_net, fr, mk).astype(np.float16)
            except Exception:
                sf_p = None
        return mp_p, sf_p, pose_arr

    try:
        prev_mp: Optional[np.ndarray] = None
        prev_sf: Optional[np.ndarray] = None
        cur_mp, cur_sf, cur_pose = _parse_one(0)

        for i in range(n):
            nxt_mp, nxt_sf, nxt_pose = _parse_one(i + 1) if (i + 1) < n else (None, None, None)

            if clean_flags[i] or cur_mp is None:
                out_cards[i] = _stylize_to_card_art(
                    cropped_frames[i], "flat_comic", masks[i], BASE_PAPER_RGB, is_clean_sheet=clean_flags[i], draw_silhouette_rim=False
                )
            else:
                prev_ok = (i - 1) >= 0 and (i not in shot_set) and prev_mp is not None
                next_ok = (i + 1) < n and ((i + 1) not in shot_set) and nxt_mp is not None
                if prev_ok and next_ok:
                    mp_i = 0.18 * prev_mp.astype(np.float32) + 0.64 * cur_mp.astype(np.float32) + 0.18 * nxt_mp.astype(np.float32)
                    sf_i = (
                        0.18 * prev_sf.astype(np.float32) + 0.64 * cur_sf.astype(np.float32) + 0.18 * nxt_sf.astype(np.float32)
                        if (cur_sf is not None and prev_sf is not None and nxt_sf is not None)
                        else (cur_sf.astype(np.float32) if cur_sf is not None else None)
                    )
                elif prev_ok:
                    mp_i = 0.22 * prev_mp.astype(np.float32) + 0.78 * cur_mp.astype(np.float32)
                    sf_i = (
                        0.22 * prev_sf.astype(np.float32) + 0.78 * cur_sf.astype(np.float32)
                        if (cur_sf is not None and prev_sf is not None)
                        else (cur_sf.astype(np.float32) if cur_sf is not None else None)
                    )
                else:
                    mp_i = cur_mp.astype(np.float32)
                    sf_i = cur_sf.astype(np.float32) if cur_sf is not None else None

                card_rgb, fg_sm = _render_single_paper_sketch_blank(
                    cropped_frames[i],
                    masks[i],
                    mp_i,
                    sf_i,
                    cur_pose,
                    costume_palette=costume_palette,
                    paper_rgb=BASE_PAPER_RGB,
                )
                out_cards[i] = card_rgb
                # Safe to replace in-place: frame i+1 has already been parsed above, so masks[i] won't be read again
                masks[i] = fg_sm

            # Slide 3-frame probability window forward so old arrays are immediately freed
            prev_mp, prev_sf = cur_mp, cur_sf
            cur_mp, cur_sf, cur_pose = nxt_mp, nxt_sf, nxt_pose

            if ((i + 1) % 5 == 0) or (i == n - 1):
                _write_flipbook_progress(
                    progress_json,
                    57 + int(round(16 * ((i + 1) / float(max(1, n))))),
                    "styling_cards",
                    "Painting Artwork (5-Color Paper Sketch)",
                    f"Parsing & inking card {i + 1}/{n}",
                    i + 1,
                    n,
                )
    finally:
        try:
            seg_ctx.close()
        except Exception:
            pass
        if pose_ctx is not None:
            try:
                pose_ctx.close()
            except Exception:
                pass

    return [c for c in out_cards if c is not None], masks


def _recolor_costume_frame(
    rgb_arr: np.ndarray,
    fg_mask: Optional[np.ndarray],
    face_info: Optional[Tuple[Tuple[float, float], Tuple[float, float], float]],
    costume_palette: str = "original",
) -> np.ndarray:
    """Deterministic, flicker-free garment recolor inside `fg_mask` protecting skin tones, hair, and eyes."""
    if not costume_palette or costume_palette == "original" or fg_mask is None:
        return rgb_arr
    spec = COSTUME_PALETTES.get(costume_palette)
    if spec is None:
        return rgb_arr

    h, w, _ = rgb_arr.shape
    bgr = cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2BGR)
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    ycrcb = cv2.cvtColor(bgr, cv2.COLOR_BGR2YCrCb).astype(np.float32)
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV).astype(np.float32)

    # Sample hero skin reference directly inside face oval if present so arms/neck match per-frame lighting
    face_protect = np.zeros((h, w), dtype=bool)
    skin_ref_lab = np.array([175.0, 140.0, 146.0], dtype=np.float32)
    if face_info is not None:
        (fcx_n, fcy_n), (frx_n, fry_n), fang = face_info
        fcx, fcy = int(round(fcx_n * w)), int(round(fcy_n * h))
        frx, fry = max(6, int(round(frx_n * w * 1.45))), max(8, int(round(fry_n * h * 1.55)))
        f_u8 = np.zeros((h, w), dtype=np.uint8)
        cv2.ellipse(f_u8, (fcx, fcy), (frx, fry), fang, 0, 360, 255, -1)
        face_protect = f_u8 > 0
        sk_cand = face_protect & (fg_mask > 0.35) & (lab[:, :, 0] > 85.0) & (lab[:, :, 1] > 128.0)
        if int(sk_cand.sum()) >= 20:
            skin_ref_lab = np.median(lab[sk_cand], axis=0)

    delta_ab = np.linalg.norm(lab[:, :, 1:] - skin_ref_lab[1:], axis=2)
    delta_l = np.abs(lab[:, :, 0] - skin_ref_lab[0])
    is_skin = (
        face_protect
        | ((delta_ab < 17.5) & (delta_l < 52.0) & (ycrcb[:, :, 1] >= 131.0) & (ycrcb[:, :, 2] <= 132.0))
        | ((ycrcb[:, :, 1] >= 135.0) & (ycrcb[:, :, 1] <= 174.0) & (ycrcb[:, :, 2] >= 80.0) & (ycrcb[:, :, 2] <= 126.0) & (lab[:, :, 1] > 132.0) & (lab[:, :, 2] > 132.0))
    )
    chroma = np.hypot(lab[:, :, 1] - 128.0, lab[:, :, 2] - 128.0)
    # Protect earrings/hairline & only truly neutral dark ink/hair
    head_y_limit = int(round((face_info[0][1] + face_info[1][1] * 2.1) * h)) if face_info is not None else int(h * 0.38)
    in_head_band = np.arange(h)[:, None] <= head_y_limit
    is_hair_or_ink = ((lab[:, :, 0] < 40.0) & (chroma < 14.0)) | (in_head_band & (lab[:, :, 0] < 92.0) & (chroma < 20.0))
    # Protect bright dangling earrings beside the face oval without clipping the collarbone saree pallu
    earring_protect = np.zeros((h, w), dtype=bool)
    if face_info is not None:
        (fcx_n, fcy_n), (frx_n, fry_n), fang = face_info
        e_u8 = np.zeros((h, w), dtype=np.uint8)
        cv2.ellipse(e_u8, (int(round(fcx_n * w)), int(round((fcy_n - fry_n * 0.05) * h))),
                    (max(12, int(round(frx_n * w * 2.15))), max(12, int(round(fry_n * h * 1.25)))), fang, 0, 360, 255, -1)
        earring_protect = e_u8 > 0

    raw_cloth = ((fg_mask > 0.28) & (~is_skin) & (~is_hair_or_ink) & (~earring_protect)).astype(np.float32)
    cloth_alpha = np.clip(cv2.GaussianBlur(raw_cloth, (7, 7), 1.4), 0.0, 1.0) * np.clip((fg_mask - 0.18) / 0.45, 0.0, 1.0)
    if float(cloth_alpha.max()) < 0.05:
        return rgb_arr

    # Detect whether the original garment is predominantly WHITE / CREAM (e.g. Kerala Kasavu / Onam saree)
    h_orig = hsv[:, :, 0]
    s_orig = hsv[:, :, 1]
    v_orig = hsv[:, :, 2]
    fg_cloth_px = (cloth_alpha > 0.35) & (v_orig >= 60.0)
    is_white_garment = False
    if int(fg_cloth_px.sum()) > 120:
        med_s = float(np.median(s_orig[fg_cloth_px]))
        med_v = float(np.median(v_orig[fg_cloth_px]))
        is_white_garment = (med_s < 48.0 and med_v > 145.0)

    if is_white_garment:
        # Rich silk-dye multiplicative model (prevents neon pink & keeps sculpted pleats + golden zari border!)
        silk_rgb = np.array(spec.get("silk_rgb", (162.0, 26.0, 50.0)), dtype=np.float32)
        # Preserve warm golden zari border naturally (yellow/gold hue 16..38 with real saturation)
        keep_gold = bool(spec.get("keep_gold", True))
        if keep_gold:
            # Smoothly feather gold-zari border by true saturation so pale warm-white shadow folds dye seamlessly!
            in_gold_hue = (h_orig >= 16.0) & (h_orig <= 36.0) & (v_orig >= 108.0)
            gold_soft = np.clip((s_orig - 62.0) / 48.0, 0.0, 1.0) * in_gold_hue.astype(np.float32)
            gold_w = np.clip(cv2.GaussianBlur(gold_soft, (15, 15), 3.6), 0.0, 1.0)
        else:
            gold_w = np.zeros((h, w), dtype=np.float32)

        l_norm = np.clip(lab[:, :, 0] / 225.0, 0.08, 1.15)[..., None]
        # Subtle sheen lift on bright folds + rich deep shadow contrast (real dyed silk feel!)
        dyed_base = np.clip((l_norm ** 1.06) * silk_rgb * 1.18, 0.0, 255.0)
        spec_lift = np.clip((l_norm - 0.90) * 3.2, 0.0, 0.32)
        dyed_silk = dyed_base * (1.0 - spec_lift) + np.array([252.0, 240.0, 240.0], dtype=np.float32) * spec_lift
        # Keep gold zari warm & luminous instead of muddy brown/pink
        gold_boost = np.clip(rgb_arr.astype(np.float32) * np.array([1.05, 1.00, 0.85], dtype=np.float32), 0.0, 255.0)
        rgb_matched = dyed_silk * (1.0 - gold_w[..., None]) + gold_boost * gold_w[..., None]
    else:
        # Colored garment path: preserve original hue shifts cleanly while recoloring primary & accent hues
        sat_cloth = (cloth_alpha > 0.35) & (s_orig >= 46.0) & (v_orig >= 45.0)
        dom_hue = None
        if int(sat_cloth.sum()) > 120:
            hist_h = np.bincount(np.clip(h_orig[sat_cloth].astype(np.int32), 0, 179), minlength=180)
            dom_hue = float(np.argmax(hist_h))

        target_h = float(spec["hue"])
        accent_h = float(spec["accent_hue"])
        if dom_hue is not None:
            dh = np.abs(h_orig - dom_hue)
            dh = np.minimum(dh, 180.0 - dh)
            accent_w = np.clip((dh - 20.0) / 18.0, 0.0, 1.0) * np.clip((s_orig - 38.0) / 40.0, 0.0, 1.0)
            ang_p = target_h * (math.pi / 90.0)
            ang_a = accent_h * (math.pi / 90.0)
            vx_h = (1.0 - accent_w) * math.cos(ang_p) + accent_w * math.cos(ang_a)
            vy_h = (1.0 - accent_w) * math.sin(ang_p) + accent_w * math.sin(ang_a)
            new_h = (np.degrees(np.arctan2(vy_h, vx_h)) % 360.0) * 0.5
        else:
            new_h = np.full_like(h_orig, target_h)

        neutral_w = np.clip((36.0 - s_orig) / 20.0, 0.0, 1.0)
        colored_s = np.clip(np.maximum(s_orig * float(spec["sat_mult"]), 105.0), 0.0, 236.0)
        new_s = colored_s * (1.0 - neutral_w) + float(spec["tint_s"]) * neutral_w
        new_v = v_orig

        hsv_re = np.stack([np.clip(new_h, 0.0, 179.0), new_s, new_v], axis=2).astype(np.uint8)
        rgb_re = cv2.cvtColor(cv2.cvtColor(hsv_re, cv2.COLOR_HSV2BGR), cv2.COLOR_BGR2RGB).astype(np.float32)

        lab_re = cv2.cvtColor(cv2.cvtColor(rgb_re.astype(np.uint8), cv2.COLOR_RGB2BGR), cv2.COLOR_BGR2LAB).astype(np.float32)
        lab_re[:, :, 0] = np.clip(lab[:, :, 0] * 0.72 + lab_re[:, :, 0] * 0.28, 12.0, 246.0)
        rgb_matched = cv2.cvtColor(cv2.cvtColor(lab_re.astype(np.uint8), cv2.COLOR_LAB2BGR), cv2.COLOR_BGR2RGB).astype(np.float32)

    out = rgb_arr.astype(np.float32) * (1.0 - cloth_alpha[:, :, None]) + rgb_matched * cloth_alpha[:, :, None]
    return np.clip(out, 0, 255).astype(np.uint8)


def _fill_missing_face_infos(
    frames: List[np.ndarray],
    masks: List[Optional[np.ndarray]],
    face_infos: List[Optional[Tuple[Tuple[float, float], Tuple[float, float], float]]],
) -> List[Optional[Tuple[Tuple[float, float], Tuple[float, float], float]]]:
    """Interpolates or infers head ovals for spin/blur frames so stylized safe faces never leak raw frames."""
    n = len(frames)
    out = list(face_infos)
    valid_idxs = [i for i, fi in enumerate(out) if fi is not None]
    for i in range(n):
        if out[i] is not None:
            continue
        mk = masks[i] if i < len(masks) else None
        h, w = frames[i].shape[:2]
        # Default proportions from nearest valid face detection
        if valid_idxs:
            nb = min(valid_idxs, key=lambda vi: abs(vi - i))
            (nb_cx, nb_cy), (nb_rx, nb_ry), nb_ang = out[nb]  # type: ignore[misc]
        else:
            nb_cx, nb_cy, nb_rx, nb_ry, nb_ang = 0.5, 0.25, 0.055, 0.075, 0.0

        if mk is not None and (mk > 0.38).any():
            ys, xs = np.where(mk > 0.38)
            y_top = int(ys.min())
            y_bot = int(ys.max())
            body_h = max(30, y_bot - y_top)
            head_y1 = min(h - 1, y_top + max(24, int(body_h * 0.22)))
            ys_h, xs_h = np.where(mk[y_top:head_y1, :] > 0.42)
            if len(xs_h) > 16:
                cx_est = float(np.median(xs_h)) / float(max(1, w))
                cy_est = (float(y_top) + float(body_h) * 0.115) / float(max(1, h))
                rx_est = max(0.032, min(0.11, nb_rx))
                ry_est = max(0.042, min(0.14, nb_ry))
                out[i] = ((cx_est, cy_est), (rx_est, ry_est), 0.0)
                continue
        if valid_idxs:
            out[i] = ((nb_cx, nb_cy), (nb_rx, nb_ry), nb_ang)
    return out


def _draw_ghibli_face_overlay(
    art_rgb: np.ndarray,
    face_info: Optional[Tuple[Tuple[float, float], Tuple[float, float], float]],
    art_style: str = "oil_paint",
) -> np.ndarray:
    """Draws gentle painterly Studio-Ghibli-style storybook features (warm watercolor blush,
    soft curved upper-lid eyes with chestnut iris resting smoothly against the lash, subtle nose
    bridge shadow & warm serene smile), rotated to match the dancer's head tilt.
    """
    if face_info is None:
        return art_rgb
    h, w, _ = art_rgb.shape
    (cx_n, cy_n), (rx_n, ry_n), ang_deg = face_info
    cx = float(cx_n * w)
    cy = float(cy_n * h)
    rx = max(7.0, float(rx_n * w))
    ry = max(9.0, float(ry_n * h))
    if cx < 0 or cx >= w or cy < 0 or cy >= h or rx < 10.0:
        return art_rgb

    # Render crisp vector facial strokes at 2x supersampling inside a local ROI crop for smooth anti-aliasing
    pad = int(round(max(rx, ry) * 1.55)) + 10
    x0 = max(0, int(round(cx)) - pad)
    y0 = max(0, int(round(cy)) - pad)
    x1 = min(w, int(round(cx)) + pad)
    y1 = min(h, int(round(cy)) + pad)
    rw, rh = x1 - x0, y1 - y0
    if rw < 16 or rh < 16:
        return art_rgb

    ss = 2
    ov = Image.new("RGBA", (rw * ss, rh * ss), (0, 0, 0, 0))
    dr = ImageDraw.Draw(ov)
    lcx = (cx - x0) * ss
    lcy = (cy - y0) * ss
    srx = rx * ss
    sry = ry * ss

    is_bw = art_style == "pencil_ink"
    ink_col = (38, 36, 40, 228) if is_bw else (52, 32, 26, 230)
    brow_col = (52, 50, 56, 200) if is_bw else (68, 42, 34, 198)
    blush_col = (182, 182, 186, 36) if is_bw else (235, 132, 122, 56)
    lip_col = (90, 88, 94, 195) if is_bw else (188, 92, 86, 205)
    iris_col = (44, 42, 46, 240) if is_bw else (64, 38, 28, 242)
    iris_warm = (92, 90, 96, 210) if is_bw else (128, 78, 48, 215)
    nose_col = (72, 70, 74, 145) if is_bw else (128, 78, 62, 145)

    # Soft watercolor cheek blush + warm chin/nose ambient shading
    blush = Image.new("RGBA", (rw * ss, rh * ss), (0, 0, 0, 0))
    bdr = ImageDraw.Draw(blush)
    cheek_y = lcy + sry * 0.14
    brx = max(5, int(round(srx * 0.21)))
    bry = max(4, int(round(sry * 0.10)))
    for sx in (-1.0, 1.0):
        bx = int(round(lcx + sx * srx * 0.40))
        bdr.ellipse((bx - brx, int(round(cheek_y)) - bry, bx + brx, int(round(cheek_y)) + bry), fill=blush_col)
    blush = blush.filter(ImageFilter.GaussianBlur(radius=max(3.0, srx * 0.12)))

    eye_y = lcy - sry * 0.09
    eye_dx = srx * 0.38
    eye_w = max(4.5, srx * 0.215)
    eye_h = max(3.5, sry * 0.128)
    brow_y = eye_y - sry * 0.24
    sw_line = max(2, int(round(srx * 0.048)))

    for sx in (-1.0, 1.0):
        ex = lcx + sx * eye_dx
        # Gentle high-arched painted brow
        dr.arc(
            (ex - eye_w * 1.15, brow_y - eye_h * 0.35, ex + eye_w * 1.15, brow_y + eye_h * 0.90),
            start=204 if sx < 0 else 198,
            end=340 if sx < 0 else 334,
            fill=brow_col,
            width=max(2, sw_line),
        )
        # Soft warm sclera confined strictly inside almond height
        dr.ellipse((ex - eye_w, eye_y - eye_h * 0.62, ex + eye_w, eye_y + eye_h * 0.68), fill=(246, 242, 236, 230))
        # Dark chestnut iris anchored directly under upper lash line (eliminates staring white rim at top!)
        ir_r = min(eye_w * 0.56, eye_h * 0.72)
        ir_y = eye_y + eye_h * 0.06
        dr.ellipse((ex - ir_r, eye_y - eye_h * 0.56, ex + ir_r, ir_y + ir_r * 0.85), fill=iris_col)
        # Warm amber lower-iris light bounce
        dr.arc(
            (ex - ir_r * 0.74, ir_y - ir_r * 0.50, ex + ir_r * 0.74, ir_y + ir_r * 0.74),
            start=28,
            end=152,
            fill=iris_warm,
            width=max(2, sw_line),
        )
        # Graceful curved Ghibli upper eyelid lash
        dr.arc(
            (ex - eye_w * 1.08, eye_y - eye_h * 0.88, ex + eye_w * 1.08, eye_y + eye_h * 0.52),
            start=192,
            end=348,
            fill=ink_col,
            width=max(3, sw_line + 1),
        )
        # Subtle lower lid shadow curve
        dr.arc(
            (ex - eye_w * 0.58, eye_y - eye_h * 0.25, ex + eye_w * 0.58, eye_y + eye_h * 0.76),
            start=38,
            end=142,
            fill=(brow_col[0], brow_col[1], brow_col[2], 105),
            width=max(1, sw_line - 1),
        )
        # Single tiny painterly specular dot on upper-left of iris
        sp_r = max(1.4, ir_r * 0.25)
        sp_x = ex - ir_r * 0.30
        sp_y = eye_y - eye_h * 0.14
        dr.ellipse((sp_x - sp_r, sp_y - sp_r, sp_x + sp_r, sp_y + sp_r), fill=(254, 252, 248, 242))

    # Minimal Ghibli nose bridge tick + gentle warm smile
    nose_y = lcy + sry * 0.12
    dr.line([(lcx - srx * 0.02, nose_y), (lcx + srx * 0.03, nose_y + sry * 0.035)], fill=nose_col, width=max(2, sw_line))

    smile_y = lcy + sry * 0.35
    sm_rx = max(4.5, srx * 0.22)
    sm_ry = max(2.8, sry * 0.085)
    dr.arc((lcx - sm_rx, smile_y - sm_ry, lcx + sm_rx, smile_y + sm_ry), start=22, end=158, fill=lip_col, width=max(2, sw_line))

    blush.alpha_composite(ov)
    if abs(ang_deg) > 1.2:
        blush = blush.rotate(-ang_deg, resample=Image.Resampling.BICUBIC, center=(lcx, lcy))
    ov_roi = blush.resize((rw, rh), Image.Resampling.LANCZOS)
    canvas = Image.fromarray(art_rgb, mode="RGB").convert("RGBA")
    canvas.alpha_composite(ov_roi, dest=(x0, y0))
    return np.asarray(canvas.convert("RGB"), dtype=np.uint8)


def _extract_cinema_sketch_dog_lines(
    rgb_arr: np.ndarray,
    fg_mask: Optional[np.ndarray],
    is_clean_sheet: bool,
    face_suppress_mask: Optional[np.ndarray] = None,
    dog_thresh: float = 4.2,
    local_diff: float = 7.5,
    min_component_area: int = 22,
    face_box_mask: Optional[np.ndarray] = None,
    small_face_mode: bool = False,
) -> np.ndarray:
    """Clean Difference-of-Gaussians + component filter preserving face/hair/main folds while suppressing noisy fabric dashes."""
    h, w, _ = rgb_arr.shape
    pil_g = ImageOps.grayscale(Image.fromarray(rgb_arr, mode="RGB"))
    clean_g = pil_g.filter(ImageFilter.MedianFilter(size=3)).filter(ImageFilter.GaussianBlur(radius=0.55))
    g_arr = np.asarray(clean_g, dtype=np.float32)
    g_fine = np.asarray(clean_g.filter(ImageFilter.GaussianBlur(radius=0.65)), dtype=np.float32)
    g_broad = np.asarray(clean_g.filter(ImageFilter.GaussianBlur(radius=2.0)), dtype=np.float32)
    local_mean = cv2.blur(g_arr, (9, 9))

    dog_diff = g_broad - g_fine
    loc_diff = local_mean - g_arr
    ink = (dog_diff > dog_thresh) | (loc_diff > local_diff) | (g_arr < 22.0)

    # Suppress scattered short dashes inside high-luminance fabric (`L* > 145` outside face/hair) while preserving strong main folds
    if (not is_clean_sheet) and dog_thresh >= 3.8:
        bright_cloth = (g_arr > 152.0)
        if face_box_mask is not None:
            bright_cloth = bright_cloth & (face_box_mask < 0.25)
        strong_fold = (dog_diff > max(dog_thresh * 1.65, 8.2)) | (loc_diff > max(local_diff * 1.55, 13.5))
        ink = np.where(bright_cloth, ink & strong_fold, ink)

    if face_suppress_mask is not None:
        ink = ink & (~face_suppress_mask)

    u8 = ink.astype(np.uint8)
    nbr = np.zeros_like(u8)
    nbr[1:-1, 1:-1] = (
        u8[:-2, :-2] + u8[:-2, 1:-1] + u8[:-2, 2:]
        + u8[1:-1, :-2] + u8[1:-1, 2:]
        + u8[2:, :-2] + u8[2:, 1:-1] + u8[2:, 2:]
    )
    ink_u8 = ((u8 > 0) & (nbr >= 2)).astype(np.uint8) * 255
    num_l, lbl_l, stats_l, _ = cv2.connectedComponentsWithStats(ink_u8)
    clean = np.zeros_like(ink_u8)
    min_dim = 14 if dog_thresh >= 4.5 else 10
    for lid in range(1, num_l):
        area = int(stats_l[lid, cv2.CC_STAT_AREA])
        lw, lh = int(stats_l[lid, cv2.CC_STAT_WIDTH]), int(stats_l[lid, cv2.CC_STAT_HEIGHT])
        if area >= min_component_area or max(lw, lh) >= min_dim:
            clean[lbl_l == lid] = 255

    # Extract crisp un-blurred ink features directly inside small/wide-shot faces without MedianFilter(3) smearing
    if face_box_mask is not None and float(face_box_mask.max()) > 0.25 and face_suppress_mask is None:
        raw_g = np.asarray(pil_g.filter(ImageFilter.GaussianBlur(radius=0.30 if small_face_mode else 0.45)), dtype=np.float32)
        f_fine = cv2.GaussianBlur(raw_g, (3, 3), 0.55)
        f_broad = cv2.GaussianBlur(raw_g, (7, 7), 1.6)
        f_loc = cv2.blur(raw_g, (7, 7))
        f_ink = (((f_broad - f_fine) > 3.6) | ((f_loc - raw_g) > 6.8) | (raw_g < 24.0)) & (face_box_mask > 0.30)
        clean[f_ink] = 255

    if fg_mask is not None and not is_clean_sheet:
        halo = cv2.dilate((fg_mask > 0.34).astype(np.uint8), np.ones((7, 7), np.uint8)) * 255
        clean = cv2.bitwise_and(clean, halo)
    return cv2.GaussianBlur(clean.astype(np.float32) / 255.0, (3, 3), 0.50)


def _stylize_to_card_art(
    rgb_arr: np.ndarray,
    art_style: str,
    fg_mask: Optional[np.ndarray],
    paper_rgb: Tuple[int, int, int] = BASE_PAPER_RGB,
    is_clean_sheet: bool = False,
    draw_silhouette_rim: bool = True,
    face_suppress_mask: Optional[np.ndarray] = None,
    face_info: Optional[Tuple[Tuple[float, float], Tuple[float, float], float]] = None,
) -> np.ndarray:
    """Converts a video frame or grid cell into crisp Cinema-Sketch artwork (Oil Paint, Color Pencil, Pencil, Comic)."""
    h, w, _ = rgb_arr.shape

    if is_clean_sheet and art_style == "flat_comic":
        pil_clean = Image.fromarray(rgb_arr, mode="RGB")
        pil_clean = ImageEnhance.Color(pil_clean).enhance(1.12)
        pil_clean = ImageEnhance.Brightness(pil_clean).enhance(1.03)
        arr_c = np.asarray(pil_clean, dtype=np.float32)
        paper_f = np.full((h, w, 3), np.array(paper_rgb, dtype=np.float32), dtype=np.float32)
        min_ch = arr_c.min(axis=2)
        bg_blend = np.clip((min_ch - 238.0) / 14.0, 0.0, 1.0)[:, :, None]
        out = arr_c * (1.0 - bg_blend) + paper_f * bg_blend
        return np.clip(out, 0, 255).astype(np.uint8)

    # Build normalized face/hair protection region & detect small faces (`face_px_w < 85px`) so fine facial details aren't smeared
    face_box_mask: Optional[np.ndarray] = None
    small_face_blend = np.zeros((h, w), dtype=np.float32)
    is_small_face = False
    if face_info is not None and face_suppress_mask is None:
        (fcx_n, fcy_n), (frx_n, fry_n), f_ang_deg = face_info
        face_px_w = max(8.0, frx_n * 2.0 * w)
        fb_u8 = np.zeros((h, w), dtype=np.uint8)
        cv2.ellipse(
            fb_u8,
            (int(round(fcx_n * w)), int(round(fcy_n * h))),
            (max(8, int(round(frx_n * w * 1.45))), max(10, int(round(fry_n * h * 1.50)))),
            f_ang_deg,
            0,
            360,
            255,
            -1,
        )
        face_box_mask = cv2.GaussianBlur(fb_u8.astype(np.float32) / 255.0, (9, 9), 2.5)
        if face_px_w < 88.0:
            is_small_face = True
            small_strength = float(np.clip((92.0 - face_px_w) / 48.0, 0.35, 0.88))
            small_face_blend = face_box_mask * small_strength

    bgr0 = cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2BGR)
    lab = cv2.cvtColor(bgr0, cv2.COLOR_BGR2LAB)
    l_ch, a_ch, b_ch = cv2.split(lab)
    clahe = cv2.createCLAHE(clipLimit=1.5, tileGridSize=(6, 6))
    l_eq = clahe.apply(l_ch)
    if is_clean_sheet:
        rgb_lit = rgb_arr
    else:
        # Judge exposure on foreground subject pixels (not dark stage wall) so already-bright subjects aren't over-brightened
        if fg_mask is not None and (fg_mask > 0.40).any():
            subject_lum = float(l_ch[fg_mask > 0.40].mean())
        else:
            subject_lum = float(l_ch.mean())
        if subject_lum >= 125.0:
            # Already bright subject: keep natural highlights/folds without washing out light costumes
            rgb_lit = rgb_arr
            l_blend = l_ch
        elif subject_lum >= 92.0:
            l_blend = np.clip(
                l_eq.astype(np.float32) * 0.16 + np.power(l_ch.astype(np.float32) / 255.0, 0.90) * 255.0 * 0.84,
                0,
                255,
            ).astype(np.uint8)
            rgb_lit = cv2.cvtColor(cv2.cvtColor(cv2.merge([l_blend, a_ch, b_ch]), cv2.COLOR_LAB2BGR), cv2.COLOR_BGR2RGB)
        else:
            l_blend = np.clip(
                l_eq.astype(np.float32) * 0.38 + np.power(l_ch.astype(np.float32) / 255.0, 0.72) * 255.0 * 0.62,
                0,
                255,
            ).astype(np.uint8)
            rgb_lit = cv2.cvtColor(cv2.cvtColor(cv2.merge([l_blend, a_ch, b_ch]), cv2.COLOR_LAB2BGR), cv2.COLOR_BGR2RGB)

    paper_arr = np.full((h, w, 3), np.array(paper_rgb, dtype=np.float32), dtype=np.float32)
    rim_alpha = np.zeros((h, w), dtype=np.float32)
    if fg_mask is not None and not is_clean_sheet and draw_silhouette_rim:
        fg_u8 = (fg_mask > 0.42).astype(np.uint8) * 255
        cnts_r, _ = cv2.findContours(fg_u8, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if cnts_r:
            rc = np.zeros((h, w), dtype=np.uint8)
            cv2.drawContours(rc, [max(cnts_r, key=cv2.contourArea)], -1, 255, thickness=max(2, int(round(w * 0.0036))), lineType=cv2.LINE_AA)
            rim_alpha = cv2.GaussianBlur(rc.astype(np.float32) / 255.0, (3, 3), 0.55)

    if art_style == "pencil_ink":
        l_src = (
            np.clip(l_eq.astype(np.float32) * 0.25 + l_ch.astype(np.float32) * 0.75, 0, 255).astype(np.uint8)
            if (not is_clean_sheet and float(l_ch.mean()) >= 75.0)
            else l_blend if not is_clean_sheet else l_ch
        )
        sm_p = cv2.bilateralFilter(l_src, d=7, sigmaColor=36, sigmaSpace=36)
        sm_pf = sm_p.astype(np.float32)
        inv_blur = cv2.GaussianBlur(255.0 - sm_pf, (25, 25), 0)
        dodge = np.clip(cv2.divide(sm_pf, np.maximum(1.0, 255.0 - inv_blur), scale=242.0), 0, 255) / 255.0
        dark_weight = np.clip((105.0 - sm_pf) / 75.0, 0.0, 1.0)
        raw_dark_tone = np.clip(sm_pf / 145.0, 0.14, 0.85)
        base_val = dodge * (1.0 - dark_weight * 0.72) + raw_dark_tone * (dark_weight * 0.72)
        dog_lines = _extract_cinema_sketch_dog_lines(
            rgb_lit, fg_mask, is_clean_sheet, face_suppress_mask,
            dog_thresh=3.6, local_diff=7.0, min_component_area=20,
            face_box_mask=face_box_mask, small_face_mode=is_small_face,
        )
        rng_i = np.random.default_rng(19)
        n_grid = rng_i.normal(1.0, 0.18, size=(h, w)).astype(np.float32)
        pencil_stroke = np.clip(cv2.filter2D(n_grid, -1, np.eye(7, dtype=np.float32) / 7.0), 0.72, 1.18)
        mid_shade = np.clip((195.0 - sm_pf) / 195.0, 0.0, 0.48) * (1.15 - pencil_stroke * 0.35)
        if face_suppress_mask is not None:
            mid_shade = np.where(face_suppress_mask, 0.06, mid_shade)
            base_val = np.where(face_suppress_mask, np.clip(sm_pf / 245.0, 0.72, 0.94), base_val)
        ink_val = np.clip(base_val * (1.0 - mid_shade * 0.42) - np.maximum(dog_lines * 0.78, rim_alpha * 0.72), 0.08, 1.0)
        ink_col = np.array([28.0, 28.0, 32.0], dtype=np.float32)
        out = ink_col[None, None, :] * (1.0 - ink_val[:, :, None]) + paper_arr * ink_val[:, :, None]
        if fg_mask is not None and not is_clean_sheet:
            fg_b = np.clip((fg_mask - 0.18) / 0.52, 0.0, 1.0)[:, :, None]
            out = paper_arr * (1.0 - fg_b) + out * fg_b
        return np.clip(out, 0, 255).astype(np.uint8)

    if art_style == "oil_paint":
        # Painterly oil washes preserving bright-costume tone, small-face clarity, & clean face/hair/main-fold ink
        bgr_lit = cv2.cvtColor(rgb_lit, cv2.COLOR_RGB2BGR)
        ep_oil = cv2.edgePreservingFilter(bgr_lit, flags=1, sigma_s=34, sigma_r=0.22)
        ms = cv2.pyrMeanShiftFiltering(bgr_lit, sp=14, sr=28)
        ep_rgb = cv2.cvtColor(ep_oil, cv2.COLOR_BGR2RGB).astype(np.float32)
        ms_rgb = np.asarray(
            Image.fromarray(cv2.cvtColor(ms, cv2.COLOR_BGR2RGB), mode="RGB").filter(ImageFilter.MedianFilter(size=3)),
            dtype=np.float32,
        )
        paint_f = ep_rgb * 0.58 + ms_rgb * 0.42
        if is_small_face and float(small_face_blend.max()) > 0.05:
            # Less smoothing inside small wide-shot faces so eyes, brows, and mouth stay sharp
            fine_bgr = cv2.bilateralFilter(bgr_lit, d=5, sigmaColor=20, sigmaSpace=20)
            fine_rgb = cv2.cvtColor(fine_bgr, cv2.COLOR_BGR2RGB).astype(np.float32)
            sb = small_face_blend[:, :, None]
            paint_f = paint_f * (1.0 - sb) + fine_rgb * sb
        p_pil = Image.fromarray(np.clip(paint_f, 0, 255).astype(np.uint8), mode="RGB")
        p_pil = ImageEnhance.Color(p_pil).enhance(1.20)
        p_pil = ImageEnhance.Contrast(p_pil).enhance(1.04)
        col_f = np.asarray(p_pil, dtype=np.float32)
        dog_lines = _extract_cinema_sketch_dog_lines(
            rgb_lit, fg_mask, is_clean_sheet, face_suppress_mask,
            dog_thresh=5.2, local_diff=9.8, min_component_area=32,
            face_box_mask=face_box_mask, small_face_mode=is_small_face,
        )
        line_alpha = np.maximum(dog_lines * 0.56, rim_alpha * 0.68)
        ink_col = np.array([34.0, 26.0, 24.0], dtype=np.float32)
        lined = col_f * (1.0 - line_alpha[:, :, None]) + ink_col * line_alpha[:, :, None]
        if fg_mask is not None and not is_clean_sheet:
            fg_b = np.clip((fg_mask - 0.18) / 0.50, 0.0, 1.0)[:, :, None]
            lined = paper_arr * (1.0 - fg_b) + lined * fg_b
        return np.clip(lined, 0, 255).astype(np.uint8)

    if art_style == "color_pencil":
        # Textured Colored Pencil: smooth pigment + subtle grain + clean main folds + crisp small-face protection
        if is_clean_sheet:
            pil = Image.fromarray(rgb_lit, mode="RGB").filter(ImageFilter.MedianFilter(size=3))
            pil = ImageEnhance.Color(pil).enhance(1.26)
            col_shaded = np.asarray(pil, dtype=np.float32)
            non_white = np.clip((246.0 - rgb_arr.min(axis=2).astype(np.float32)) / 20.0, 0.0, 1.0)[:, :, None]
            sketched_col = paper_arr * (1.0 - non_white) + col_shaded * non_white
            dog_lines = _extract_cinema_sketch_dog_lines(
                rgb_lit, fg_mask, True, face_suppress_mask,
                face_box_mask=face_box_mask, small_face_mode=is_small_face,
            )
            ink_col = np.array([32.0, 26.0, 24.0], dtype=np.float32)
            out = sketched_col * (1.0 - dog_lines[:, :, None] * 0.75) + ink_col * (dog_lines[:, :, None] * 0.75)
            return np.clip(out, 0, 255).astype(np.uint8)

        bgr_lit = cv2.cvtColor(rgb_lit, cv2.COLOR_RGB2BGR)
        ep = cv2.edgePreservingFilter(bgr_lit, flags=1, sigma_s=38, sigma_r=0.22)
        ep_med = Image.fromarray(cv2.cvtColor(ep, cv2.COLOR_BGR2RGB), mode="RGB").filter(ImageFilter.MedianFilter(size=5))
        mix_rgb = np.asarray(ep_med, dtype=np.float32) * 0.68 + cv2.cvtColor(ep, cv2.COLOR_BGR2RGB).astype(np.float32) * 0.32
        if is_small_face and float(small_face_blend.max()) > 0.05:
            fine_rgb = cv2.cvtColor(cv2.bilateralFilter(bgr_lit, d=5, sigmaColor=20, sigmaSpace=20), cv2.COLOR_BGR2RGB).astype(np.float32)
            sb = small_face_blend[:, :, None]
            mix_rgb = mix_rgb * (1.0 - sb) + fine_rgb * sb
        lab0 = cv2.cvtColor(cv2.cvtColor(np.clip(mix_rgb, 0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR), cv2.COLOR_BGR2LAB).astype(np.float32)
        l_f, a_f, b_f = lab0[:, :, 0], lab0[:, :, 1], lab0[:, :, 2]
        bright_sub = float(l_f[fg_mask > 0.40].mean()) if (fg_mask is not None and (fg_mask > 0.40).any()) else float(l_f.mean())
        l_scurve = l_f if bright_sub >= 128.0 else np.clip(np.power(l_f / 255.0, 0.88) * 255.0 + 4.0, 18.0, 248.0)
        a_warm = np.clip(128.0 + (a_f - 128.0) * 1.24 + 1.0, 20.0, 235.0)
        b_warm = np.clip(128.0 + (b_f - 128.0) * 1.28 + 2.0, 20.0, 235.0)
        crisp_rgb = cv2.cvtColor(
            cv2.cvtColor(np.stack([l_scurve, a_warm, b_warm], axis=2).astype(np.uint8), cv2.COLOR_LAB2BGR),
            cv2.COLOR_BGR2RGB,
        ).astype(np.float32)

        rng_cp = np.random.default_rng(71)
        n1 = rng_cp.normal(1.0, 0.25, size=(h, w)).astype(np.float32)
        grain = np.clip(cv2.filter2D(n1, -1, np.eye(11, dtype=np.float32) / 11.0) * 0.65 + cv2.filter2D(n1, -1, np.fliplr(np.eye(9, dtype=np.float32)) / 9.0) * 0.35, 0.70, 1.22)
        mid_w = np.clip(1.0 - np.abs(l_scurve - 150.0) / 140.0, 0.26, 1.0)
        if face_suppress_mask is not None:
            mid_w = np.where(face_suppress_mask, 0.14, mid_w)
        valley = np.clip((1.0 - grain) * 0.44 * mid_w, 0.0, 0.34)[:, :, None]
        shaded = np.clip(crisp_rgb * (1.0 - valley) + paper_arr * valley, 0, 255)

        dog_lines = _extract_cinema_sketch_dog_lines(
            rgb_lit, fg_mask, is_clean_sheet, face_suppress_mask,
            dog_thresh=5.2, local_diff=9.8, min_component_area=32,
            face_box_mask=face_box_mask, small_face_mode=is_small_face,
        )
        line_alpha = np.maximum(dog_lines * 0.64, rim_alpha * 0.65)
        ink_col = np.array([38.0, 30.0, 28.0], dtype=np.float32)
        lined = shaded * (1.0 - line_alpha[:, :, None]) + ink_col * line_alpha[:, :, None]
        if fg_mask is not None:
            fg_blend = np.clip((fg_mask - 0.18) / 0.50, 0.0, 1.0)[:, :, None]
            lined = paper_arr * (1.0 - fg_blend) + lined * fg_blend
        return np.clip(lined, 0, 255).astype(np.uint8)

    # Bold Cartoon / Doodle (`flat_comic`): clean solid costume/skin regions + crisp DoG ink lines
    bgr_lit = cv2.cvtColor(rgb_lit, cv2.COLOR_RGB2BGR)
    ms = cv2.pyrMeanShiftFiltering(bgr_lit, sp=20, sr=38)
    ms = cv2.bilateralFilter(ms, d=9, sigmaColor=55, sigmaSpace=55)
    hsv_c = cv2.cvtColor(ms, cv2.COLOR_BGR2HSV).astype(np.float32)
    hsv_c[:, :, 1] = np.clip(hsv_c[:, :, 1] * 1.35, 0, 255)
    hsv_c[:, :, 2] = np.clip(hsv_c[:, :, 2] * 1.06 + 4.0, 0, 255)
    cel_bgr = cv2.cvtColor(hsv_c.astype(np.uint8), cv2.COLOR_HSV2BGR)
    cel_lab = cv2.cvtColor(cel_bgr, cv2.COLOR_BGR2LAB)
    cel_bgr[cel_lab[:, :, 0] < 46] = np.array([24, 20, 22], dtype=np.uint8)
    cel_pil = Image.fromarray(cv2.cvtColor(cel_bgr, cv2.COLOR_BGR2RGB), mode="RGB").filter(ImageFilter.MedianFilter(size=3))
    small_cel = cel_pil.resize((max(64, w // 2), max(64, h // 2)), Image.Resampling.BILINEAR)
    flat_rgb = small_cel.quantize(colors=16, method=Image.Quantize.FASTOCTREE).convert("RGB").resize((w, h), Image.Resampling.BILINEAR)
    col_f = np.asarray(flat_rgb, dtype=np.float32) * 0.65 + np.asarray(cel_pil, dtype=np.float32) * 0.35
    if is_small_face and float(small_face_blend.max()) > 0.05:
        fine_rgb = cv2.cvtColor(cv2.bilateralFilter(bgr_lit, d=5, sigmaColor=20, sigmaSpace=20), cv2.COLOR_BGR2RGB).astype(np.float32)
        sb = small_face_blend[:, :, None]
        col_f = col_f * (1.0 - sb) + fine_rgb * sb

    dog_lines = _extract_cinema_sketch_dog_lines(
        rgb_lit, fg_mask, is_clean_sheet, face_suppress_mask,
        dog_thresh=5.2, local_diff=9.6, min_component_area=32,
        face_box_mask=face_box_mask, small_face_mode=is_small_face,
    )
    if fg_mask is not None and not is_clean_sheet:
        fg_hard = np.clip((fg_mask - 0.18) / 0.50, 0.0, 1.0)
        col_f = paper_arr * (1.0 - fg_hard[:, :, None]) + col_f * fg_hard[:, :, None]

    line_alpha = np.maximum(dog_lines * 0.85, rim_alpha * 0.88)
    ink_col = np.array([22.0, 20.0, 22.0], dtype=np.float32)
    out = col_f * (1.0 - line_alpha[:, :, None]) + ink_col * line_alpha[:, :, None]
    return np.clip(out, 0, 255).astype(np.uint8)


def _render_desk_backdrop(width: int, height: int, warm_wood: bool = False) -> np.ndarray:
    """Renders either a matte artist drawing table or warm oak studio desk surface."""
    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
    nx = (xx / max(1.0, width)) - 0.5
    ny = (yy / max(1.0, height)) - 0.5
    dist = np.hypot(nx * 0.92, ny * 0.72)
    spot = np.clip(1.02 - dist * 0.42, 0.68, 1.04)
    rng = np.random.default_rng(17)
    fine_noise = rng.integers(-3, 4, size=(height, width), dtype=np.int16).astype(np.float32)
    sweep = (nx * 0.5 + ny * 0.35) * -10.0

    if warm_wood:
        # Smooth organic warm oak studio tabletop (gentle plank tone + fine soft grain, zero wavy stripes)
        plank = np.sin(xx * 0.012) * 3.0 + np.cos(xx * 0.028) * 1.8
        plank_line = np.where((xx.astype(np.int32) % 240) < 2, -6.0, 0.0)
        r = np.clip(212.0 * spot + sweep + plank + plank_line + fine_noise, 122, 228)
        g = np.clip(168.0 * spot + sweep * 0.8 + plank * 0.8 + plank_line * 0.7 + fine_noise, 94, 188)
        b = np.clip(124.0 * spot + sweep * 0.6 + plank * 0.5 + plank_line * 0.5 + fine_noise, 68, 146)
        return np.stack([r, g, b], axis=2).astype(np.uint8)

    r = np.clip(220.0 * spot + sweep + fine_noise, 134, 234)
    g = np.clip(210.0 * spot + sweep + fine_noise, 126, 224)
    b = np.clip(195.0 * spot + sweep + fine_noise, 116, 210)
    return np.stack([r, g, b], axis=2).astype(np.uint8)


def _render_bokeh_shelf_backdrop(width: int, height: int, studio_bg: str = "warm_spotlight") -> Image.Image:
    """Loads selected photorealistic DSLR studio tabletop photograph (warm spotlight or indigo studio, with fallback)."""
    bg_dir = os.path.join(os.path.dirname(HANDS_DIR), "backgrounds")
    photo_name = "studio_cutout_stage.jpg" if studio_bg == "indigo_studio" else "studio_warm_spotlight.jpg"
    stage_photo = os.path.join(bg_dir, photo_name)
    if not os.path.exists(stage_photo):
        stage_photo = os.path.join(bg_dir, "studio_cutout_stage.jpg")
    if os.path.exists(stage_photo):
        try:
            with Image.open(stage_photo) as raw_im:
                fitted = ImageOps.fit(raw_im.convert("RGB"), (width, height), method=Image.Resampling.LANCZOS, centering=(0.5, 0.5))
                return fitted.filter(ImageFilter.GaussianBlur(radius=0.85))
        except Exception:
            pass

    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
    table_back_y = height * 0.705
    table_edge_y = height * 0.822

    # 1. Matte slate-indigo / periwinkle studio wall (`y < table_back_y`) with studio key-light falloff
    nx = (xx / max(1.0, width)) - 0.46
    ny = (yy / max(1.0, table_back_y)) - 0.48
    key_light = np.clip(1.08 - np.hypot(nx * 0.92, ny * 0.86) * 0.72, 0.35, 1.08)
    wall_base = np.array([48.0, 52.0, 92.0], dtype=np.float32)
    wall_peak = np.array([58.0, 62.0, 84.0], dtype=np.float32)
    wall_col = wall_base[None, None, :] + wall_peak[None, None, :] * key_light[:, :, None]

    # Ambient occlusion shadow right where studio wall meets back edge of table
    wall_crease = np.exp(-((np.maximum(0.0, table_back_y - yy)) / 18.0) ** 2) * 0.24
    wall_col = wall_col * (1.0 - wall_crease[:, :, None])

    # 2. Perspective white studio tabletop (`table_back_y <= y < table_edge_y`)
    t_depth = np.clip((yy - table_back_y) / max(1.0, table_edge_y - table_back_y), 0.0, 1.0)
    horiz_vign = np.clip(1.0 - (np.abs((xx / max(1.0, width)) - 0.5) ** 1.6) * 0.22, 0.82, 1.0)
    top_luma = (208.0 + t_depth * 26.0) * horiz_vign
    back_ao = np.exp(-((np.maximum(0.0, yy - table_back_y)) / 14.0) ** 2) * 16.0
    table_top_col = np.stack([top_luma - back_ao + 1.0, top_luma - back_ao, top_luma - back_ao - 2.0], axis=2)

    # 3. Vertical front pedestal wall (`y >= table_edge_y`) with crisp beveled corner + downward studio falloff
    f_depth = np.clip((yy - table_edge_y) / max(1.0, height - table_edge_y), 0.0, 1.0)
    front_luma = (208.0 - f_depth * 30.0) * horiz_vign
    edge_lip = np.exp(-(((yy - table_edge_y) / 3.2) ** 2)) * 22.0
    under_lip_sh = np.exp(-((np.maximum(0.0, yy - table_edge_y - 4.0)) / 9.0) ** 2) * 14.0
    front_val = front_luma + edge_lip - under_lip_sh
    front_col = np.stack([front_val + 1.0, front_val, front_val + 2.0], axis=2)

    # Smooth anti-aliased blending across wall -> tabletop -> vertical pedestal front
    b_top = np.clip((yy - table_back_y + 1.5) / 3.0, 0.0, 1.0)[:, :, None]
    b_front = np.clip((yy - table_edge_y + 1.5) / 3.0, 0.0, 1.0)[:, :, None]
    comp = wall_col * (1.0 - b_top) + table_top_col * b_top * (1.0 - b_front) + front_col * b_front

    # Fine tactile cardstock/tabletop surface texture
    rng_s = np.random.default_rng(108)
    grain = rng_s.normal(0.0, 1.6, size=(height, width, 1)).astype(np.float32)
    comp = np.clip(comp + grain, 0, 255).astype(np.uint8)

    img = Image.fromarray(comp, mode="RGB").convert("RGBA")

    # 4. Out-of-focus studio greenery resting ON back-right corner of the tabletop (Image 2 aesthetic)
    plant_layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    p_dr = ImageDraw.Draw(plant_layer)
    px = int(width * 0.87)
    pot_bot = int(table_back_y + (table_edge_y - table_back_y) * 0.34)
    # Soft table contact shadow under pot
    p_dr.ellipse((px - 58, pot_bot - 12, px + 52, pot_bot + 14), fill=(42, 44, 56, 110))
    # Ceramic pot sitting cleanly on rear tabletop
    p_dr.polygon(
        [(px - 34, pot_bot), (px + 34, pot_bot), (px + 44, pot_bot - 78), (px - 44, pot_bot - 78)],
        fill=(228, 226, 222, 235),
    )
    # Lush layered green foliage leaves
    leaf_clusters = [
        (-52, -108, 34, (36, 112, 44, 225)),
        (-16, -138, 38, (44, 134, 52, 230)),
        (26, -130, 36, (38, 120, 46, 225)),
        (56, -98, 30, (32, 102, 40, 215)),
        (-36, -158, 28, (54, 148, 60, 220)),
        (12, -166, 30, (50, 142, 58, 225)),
        (46, -142, 26, (42, 126, 48, 215)),
    ]
    for lx, ly, rad, col_l in leaf_clusters:
        p_dr.ellipse((px + lx - rad, pot_bot + ly - int(rad * 0.65), px + lx + rad, pot_bot + ly + int(rad * 0.65)), fill=col_l)
    plant_layer = plant_layer.filter(ImageFilter.GaussianBlur(radius=6.5))
    img.alpha_composite(plant_layer)
    return img.convert("RGB")


def _cutout_stand_geometry(total_w: int, total_h: int) -> Tuple[int, int, int]:
    """Single source of truth keeping the cardstock holder squarely ON the studio tabletop above the front lip."""
    tab_h = max(44, int(round(total_h * 0.044)))
    stand_top_y = int(round(total_h * 0.712))
    fixed_tab_w = int(round(total_w * 0.68))
    return stand_top_y, tab_h, fixed_tab_w


def _skirt_bottom_span_in_puppet(pup_rgba: Image.Image) -> Tuple[int, int]:
    """Returns horizontal (left, right) alpha bounds of the puppet's bottom strip entering the holder slot."""
    a_arr = np.asarray(pup_rgba.split()[-1])
    ph, pw = a_arr.shape[:2]
    y0 = max(0, ph - max(18, int(round(ph * 0.14))))
    xs = np.where(a_arr[y0:, :] > 90)[1]
    if len(xs) >= 4:
        return int(xs.min()), int(xs.max())
    return int(round(pw * 0.2)), int(round(pw * 0.8))


def _render_cutout_shelf_with_deck(
    bokeh_bg: Image.Image,
    cards_art: List[np.ndarray],
    cards_alpha: List[np.ndarray],
    font_num: ImageFont.ImageFont,
    total_w: int,
    total_h: int,
    uniform_canvas: bool,
    soften_for_dance: bool = False,
    shot_layouts: Optional[List[Optional[Tuple[float, float, float]]]] = None,
) -> Image.Image:
    """Renders the thick 160-card-feel cutout cardstock base stack & crisp multi-pose fan (Image 3 style, no front hands)
    receding cleanly on the 3D white studio tabletop behind the active vertical holder.
    """
    n = len(cards_art)
    base_canvas = bokeh_bg.copy().convert("RGBA")
    stand_top_y, tab_h, fixed_tab_w = _cutout_stand_geometry(total_w, total_h)
    bx0 = (total_w - fixed_tab_w) // 2
    bx1 = bx0 + fixed_tab_w

    # 1. Ground contact shadow & 42-layer thick stacked white cardstock deck receding into the tabletop
    deck_sh = Image.new("RGBA", (total_w, total_h), (0, 0, 0, 0))
    ImageDraw.Draw(deck_sh).rounded_rectangle(
        (bx0 - 16, stand_top_y + tab_h - 14, bx1 + 16, stand_top_y + tab_h + 10),
        radius=10,
        fill=(32, 30, 28, 72),
    )
    deck_sh = deck_sh.filter(ImageFilter.GaussianBlur(radius=9))
    base_canvas.alpha_composite(deck_sh)

    bdr = ImageDraw.Draw(base_canvas)
    n_stack = 42
    for layer_k in range(n_stack, 0, -1):
        t_k = layer_k / float(n_stack)
        ly_top = stand_top_y - int(round(layer_k * 1.15))
        shrink = int(round(t_k * 26))
        lx_jit = int(round(math.sin(layer_k * 0.55) * 3.0))
        shade = max(186, min(244, int(238 - t_k * 36 + (layer_k % 3) * 4)))
        bdr.rectangle(
            (bx0 + shrink + lx_jit, ly_top, bx1 - shrink + lx_jit, ly_top + tab_h - 6),
            fill=(shade, shade - 1, shade - 2, 245),
            outline=(152, 150, 154, 210),
            width=1,
        )

    # 2. Multi-pose fanned cutout silhouettes behind front card (Image 3 stacked-arms look without fingers!)
    rear_layer = Image.new("RGBA", (total_w, total_h), (0, 0, 0, 0))
    fan_count = min(22, max(8, n))
    for step_f in range(fan_count - 1, 0, -1):
        c_i = int(round((step_f / float(max(1, fan_count - 1))) * (n - 1)))
        depth_t = step_f / float(max(1, fan_count - 1))
        depth_scale = 0.96 - 0.08 * depth_t
        base_lay = shot_layouts[c_i] if (shot_layouts and c_i < len(shot_layouts)) else None
        scaled_lay = (base_lay[0] * depth_scale, base_lay[1], base_lay[2]) if base_lay is not None else None
        pup_s, _, _ = _build_cutout_puppet_positioned(
            cards_art[c_i],
            cards_alpha[c_i],
            c_i,
            target_w=int(total_w * 0.68 * (depth_scale if scaled_lay is None else 1.0)),
            target_h=int(total_h * 0.70 * (depth_scale if scaled_lay is None else 1.0)),
            font_num=font_num,
            uniform_canvas=uniform_canvas,
            shot_layout=scaled_lay,
            include_stand_tab=False,
        )
        ang = math.sin(step_f * 1.18) * (7.5 * (0.35 + 0.65 * depth_t))
        rot_s = pup_s.rotate(ang, expand=True, resample=Image.Resampling.BICUBIC)
        dx = int(round(math.sin(step_f * 1.52) * (total_w * 0.105 * (0.30 + 0.70 * depth_t))))
        dy = -int(round(step_f * 1.6))
        px_r = (total_w - rot_s.width) // 2 + dx
        py_r = stand_top_y + 16 - rot_s.height + dy
        if not soften_for_dance:
            r_sh = Image.new("RGBA", rot_s.size, (18, 20, 32, 85))
            r_sh.putalpha(rot_s.split()[-1].point(lambda p: int(p * 0.28)))
            r_sh = r_sh.filter(ImageFilter.GaussianBlur(radius=4))
            rear_layer.alpha_composite(r_sh, dest=(px_r + 5, py_r + 6))
        rear_layer.alpha_composite(rot_s, dest=(px_r, py_r))

    if soften_for_dance:
        rear_layer = rear_layer.filter(ImageFilter.GaussianBlur(radius=3.8))
        r_a = rear_layer.split()[-1].point(lambda p: int(p * 0.26))
        rear_layer.putalpha(r_a)
    base_canvas.alpha_composite(rear_layer)
    return base_canvas.convert("RGB")


def _draw_table_registration_brackets(
    canvas: Image.Image,
    card_w: int,
    card_h: int,
    total_w: int,
    total_h: int,
) -> None:
    """Draws fixed L-shaped pencil/tape registration corner marks right on the desk mat (Kalyani/flipbook style)."""
    dr = ImageDraw.Draw(canvas)
    pad = 12
    x0 = (total_w - card_w) // 2 - pad
    y0 = (total_h - card_h) // 2 - pad
    x1 = x0 + card_w + pad * 2
    y1 = y0 + card_h + pad * 2
    arm = 32
    col = (54, 52, 48, 200)
    w_px = 4
    # Top-left ┌
    dr.line([(x0, y0 + arm), (x0, y0), (x0 + arm, y0)], fill=col, width=w_px)
    # Top-right ┐
    dr.line([(x1 - arm, y0), (x1, y0), (x1, y0 + arm)], fill=col, width=w_px)
    # Bottom-left └
    dr.line([(x0, y1 - arm), (x0, y1), (x0 + arm, y1)], fill=col, width=w_px)
    # Bottom-right ┘
    dr.line([(x1 - arm, y1), (x1, y1), (x1, y1 - arm)], fill=col, width=w_px)


def _render_card_template(
    card_w: int,
    card_h: int,
    paper_rgb: Tuple[int, int, int] = BASE_PAPER_RGB,
    seed: int = 7,
) -> Image.Image:
    """Creates a physical cotton paper card with per-card grain, subtle paper tone variation & directional shading."""
    rng = np.random.default_rng(seed)
    grain = rng.integers(-4, 5, size=(card_h, card_w, 1), dtype=np.int16).astype(np.float32)
    yy, xx = np.mgrid[0:card_h, 0:card_w].astype(np.float32)
    # Slight overhead desk directional lighting angle that varies subtly per physical card drop
    lx = rng.uniform(-0.8, 0.8)
    ly = rng.uniform(-0.6, 0.6)
    nx = (xx / max(1.0, card_w)) - 0.5
    ny = (yy / max(1.0, card_h)) - 0.5
    light_grad = (nx * lx + ny * ly) * 7.5
    tint_shift = np.array([rng.uniform(-3.0, 3.0), rng.uniform(-3.0, 3.0), rng.uniform(-4.0, 3.0)], dtype=np.float32)

    base = np.array(paper_rgb, dtype=np.float32) + tint_shift
    arr = np.clip(base[None, None, :] + grain + light_grad[:, :, None], 232, 255).astype(np.uint8)
    return Image.fromarray(arr, mode="RGB")


def _crop_paper_art_margin(art_rgb: np.ndarray) -> Image.Image:
    """Trims excess outer paper border around a stylized pose so cards and knife contours align 1:1."""
    raw_pil = Image.fromarray(art_rgb, mode="RGB")
    non_paper = art_rgb.min(axis=2) < 236
    ys, xs = np.where(non_paper)
    if len(xs) > 40 and len(ys) > 40:
        sh, sw = art_rgb.shape[:2]
        x0, x1 = max(0, int(xs.min()) - 8), min(sw, int(xs.max()) + 9)
        y0, y1 = max(0, int(ys.min()) - 8), min(sh, int(ys.max()) + 9)
        if (x1 - x0) * (y1 - y0) < sw * sh * 0.88:
            return raw_pil.crop((x0, y0, x1, y1))
    return raw_pil


def _compose_single_paper_card(
    art_rgb: np.ndarray,
    card_idx: int,
    card_w: int,
    card_h: int,
    font_num: ImageFont.ImageFont,
    seed: int,
    num_pos: str = "top_right",
    center_short: bool = False,
) -> Image.Image:
    """Builds a physical paper card with exact color-matched cotton texture, zero seam, & crisp card number."""
    card = _render_card_template(card_w, card_h, BASE_PAPER_RGB, seed=seed)
    raw_pil = _crop_paper_art_margin(art_rgb)
    art_pil = ImageOps.contain(raw_pil, (card_w - 44, card_h - 86), method=Image.Resampling.LANCZOS)
    ax = (card_w - art_pil.width) // 2
    if center_short and art_pil.height < int(card_h * 0.62):
        ay = max(46, (card_h - art_pil.height) // 2 + 8)
    else:
        # Anchor near bottom inner edge above small registration margin so dancer stands naturally tall on paper
        ay = max(46, card_h - art_pil.height - 26)

    # Smooth wide edge feather on top/sides so pasted region melts into cotton grain invisibly
    aw, ah = art_pil.size
    a_mask = Image.new("L", (aw, ah), 255)
    mdr = ImageDraw.Draw(a_mask)
    for b in range(14):
        alpha_v = int(255 * ((b + 1) / 15.0))
        mdr.rectangle((b, b, aw - 1 - b, ah - 1 - b), outline=alpha_v)
    card.paste(art_pil, (ax, ay), a_mask)

    # Crisp edge highlight/border + aligned handwritten card number (never clips 3-digit 100..300)
    dr = ImageDraw.Draw(card)
    dr.rectangle((0, 0, card_w - 1, card_h - 1), outline=(216, 212, 204), width=2)
    label = str(card_idx + 1)
    bbox = dr.textbbox((0, 0), label, font=font_num)
    tw = bbox[2] - bbox[0]
    tx = 20 if num_pos == "top_left" else max(18, card_w - tw - 22)
    dr.text((tx, 18), label, fill=(68, 70, 78), font=font_num)
    return card


def _compose_desk_card_frame(
    backdrop_with_brackets: Image.Image,
    art_rgb: np.ndarray,
    card_idx: int,
    total_w: int,
    total_h: int,
    font_num: ImageFont.ImageFont,
    seed: int,
) -> Image.Image:
    """Places changing physical paper card inside fixed tabletop L-brackets over independent shifted lower deck."""
    rng = np.random.default_rng(seed)
    canvas = backdrop_with_brackets.copy().convert("RGBA")

    card_w = int(round(total_w * 0.72))
    card_h = int(round(total_h * 0.76))

    # Independent lower deck cards peeking out differently on EVERY frame (organic unevenly stacked pile)
    pad_s = 46
    for k in range(4, 0, -1):
        sub_rng = np.random.default_rng(seed * 13 + k * 97)
        sub_angle = float(sub_rng.uniform(-1.9, 1.9))
        sub_ox = int(round(sub_rng.uniform(-10.0, 10.0))) + k * 2
        sub_oy = int(round(sub_rng.uniform(-8.0, 8.0))) + k * 3
        tone = 236 - k * 6
        edge_col = 186 - k * 6
        under_card = Image.new("RGBA", (card_w, card_h), (tone, tone - 3, tone - 7, 255))
        ImageDraw.Draw(under_card).rectangle((0, 0, card_w - 1, card_h - 1), outline=(edge_col, edge_col - 4, edge_col - 8, 255), width=2)
        rot_under = under_card.rotate(sub_angle, expand=True, resample=Image.Resampling.BICUBIC)
        ux = (total_w - rot_under.width) // 2 + sub_ox
        uy = (total_h - rot_under.height) // 2 + sub_oy
        canvas.alpha_composite(rot_under, dest=(ux, uy))

    # Drop shadow for the active top card + per-card natural placement & rotation
    card = _compose_single_paper_card(art_rgb, card_idx, card_w, card_h, font_num, seed=seed)
    angle = float(rng.uniform(-1.55, 1.55))
    jx = int(round(rng.uniform(-8.0, 8.0)))
    jy = int(round(rng.uniform(-6.0, 6.0)))

    sh = Image.new("RGBA", (card_w + pad_s * 2, card_h + pad_s * 2), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle(
        (pad_s + 10, pad_s + 14, pad_s + card_w + 10, pad_s + card_h + 14),
        radius=5,
        fill=(28, 22, 16, 108),
    )
    sh = sh.filter(ImageFilter.GaussianBlur(radius=9)).rotate(angle, expand=True, resample=Image.Resampling.BILINEAR)
    rot_card = card.convert("RGBA").rotate(angle, expand=True, resample=Image.Resampling.BICUBIC)

    canvas.alpha_composite(sh, dest=((total_w - sh.width) // 2 + jx, (total_h - sh.height) // 2 + jy))
    canvas.alpha_composite(rot_card, dest=((total_w - rot_card.width) // 2 + jx, (total_h - rot_card.height) // 2 + jy))
    return canvas.convert("RGB")


def _compute_cutout_shot_layouts(
    cropped_frames: List[np.ndarray],
    cards_alpha: List[np.ndarray],
    target_w: int,
    target_h: int,
    uniform_canvas: bool = False,
    forced_shot_starts: Optional[List[int]] = None,
) -> List[Optional[Tuple[float, float, float]]]:
    """Detects camera cuts and computes one constant scale + reference anchor (scale, ref_cx, floor_y) per shot."""
    n = len(cropped_frames)
    if uniform_canvas or n == 0 or len(cards_alpha) != n:
        return [None] * n

    if forced_shot_starts is not None and len(forced_shot_starts) >= 2 and forced_shot_starts[-1] == n:
        shot_starts = forced_shot_starts
    else:
        # Detect camera shot boundaries via global HSV histogram jump + blurred downsampled pixel diff
        shot_starts = [0]
        prev_hsv: Optional[np.ndarray] = None
        prev_small: Optional[np.ndarray] = None
        prev_h_frac: Optional[float] = None
        for i, (fr, al) in enumerate(zip(cropped_frames, cards_alpha)):
            sm = cv2.resize(cv2.GaussianBlur(fr, (5, 5), 0), (64, 64), interpolation=cv2.INTER_AREA)
            hsv = cv2.cvtColor(sm, cv2.COLOR_RGB2HSV)
            hist = cv2.calcHist([hsv], [0, 1], None, [16, 16], [0, 180, 0, 256])
            cv2.normalize(hist, hist, alpha=0, beta=1, norm_type=cv2.NORM_MINMAX)
            ys_fg = np.where(al > 0.36)[0]
            h_frac_i = float(ys_fg.max() - ys_fg.min() + 1) / float(max(1, fr.shape[0])) if len(ys_fg) > 10 else 0.5
            if prev_hsv is not None and prev_small is not None and prev_h_frac is not None:
                bhat = float(cv2.compareHist(prev_hsv, hist, cv2.HISTCMP_BHATTACHARYYA))
                mae = float(np.abs(sm.astype(np.float32) - prev_small.astype(np.float32)).mean())
                ratio = max(h_frac_i, prev_h_frac) / max(0.05, min(h_frac_i, prev_h_frac))
                if (bhat > 0.30 and mae > 20.0) or (bhat > 0.22 and ratio > 1.55) or (bhat > 0.175 and mae > 35.0):
                    shot_starts.append(i)
            prev_hsv = hist
            prev_small = sm
            prev_h_frac = h_frac_i
        shot_starts.append(n)

    avail_h = max(80.0, float(target_h - 90))
    layouts: List[Optional[Tuple[float, float, float]]] = [None] * n
    for s_idx in range(len(shot_starts) - 1):
        i0, i1 = shot_starts[s_idx], shot_starts[s_idx + 1]
        widths: List[float] = []
        heights: List[float] = []
        by1s: List[float] = []
        touches: List[bool] = []
        min_x0 = 1e9
        max_x1 = -1e9
        raw_w0 = float(cropped_frames[i0].shape[1])
        raw_h0 = float(cropped_frames[i0].shape[0])
        for k in range(i0, i1):
            al = cards_alpha[k]
            rh_k, rw_k = al.shape[:2]
            pad_k = max(16, int(min(rw_k, rh_k) * 0.03)) + 7
            ys_k, xs_k = np.where(al > 0.36)
            if len(xs_k) > 10 and len(ys_k) > 10:
                bx0 = float(xs_k.min()) - pad_k
                bx1 = float(xs_k.max()) + 1.0 + pad_k
                by0 = float(ys_k.min()) - pad_k
                by1 = float(ys_k.max()) + 1.0 + pad_k
                widths.append(bx1 - bx0)
                heights.append(by1 - by0)
                by1s.append(float(ys_k.max()) + 1.0)
                touches.append(int(ys_k.max()) >= rh_k - 10)
                min_x0 = min(min_x0, bx0)
                max_x1 = max(max_x1, bx1)
        if not heights:
            continue
        is_closeup = (sum(1 for t in touches if t) >= max(1, len(touches) // 2)) and (float(np.median(heights)) / max(1.0, raw_h0) > 0.62)
        des_fac = 0.72 if is_closeup else 0.90
        base_h = float(np.percentile(heights, 75))
        shot_max_h = float(max(heights))
        shot_max_w = float(max(widths))
        shot_scale = min(
            (avail_h * des_fac) / max(1.0, base_h),
            (avail_h * 0.96) / max(1.0, shot_max_h),
            (float(target_w) * 1.12) / max(1.0, shot_max_w),
        )
        # Keep true source-frame horizontal center; nudge only if extreme shot swing would exceed stage width
        ref_cx = raw_w0 * 0.5
        if max_x1 > min_x0:
            shot_span = (max_x1 - min_x0) * shot_scale
            if shot_span <= float(target_w) * 1.28:
                mid_x = (min_x0 + max_x1) * 0.5
                if abs(mid_x - ref_cx) * shot_scale > float(target_w) * 0.16:
                    ref_cx = ref_cx * 0.4 + mid_x * 0.6
        floor_y = raw_h0 if is_closeup else float(np.percentile(by1s, 85))
        lay = (float(shot_scale), float(ref_cx), float(floor_y))
        for k in range(i0, i1):
            layouts[k] = lay
    return layouts


def _build_cutout_puppet_positioned(
    art_rgb: np.ndarray,
    alpha_fg: np.ndarray,
    card_idx: int,
    target_w: int,
    target_h: int,
    font_num: ImageFont.ImageFont,
    uniform_canvas: bool = True,
    shot_layout: Optional[Tuple[float, float, float]] = None,
    include_stand_tab: bool = True,
    fixed_tab_w: Optional[int] = None,
) -> Tuple[Image.Image, int, int]:
    """Carves a smooth white-bordered die-cut puppet plus its source-aligned (dx, lift) stage offsets."""
    raw_h, raw_w, _ = art_rgb.shape
    mask_u8 = ((alpha_fg > 0.36).astype(np.uint8)) * 255

    # Only close tiny saree/foot pinholes (< 0.0012 of frame), keeping genuine bent-elbow gaps open (`Card 1`)
    mask_u8 = cv2.morphologyEx(mask_u8, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    cnt_m, hier_m = cv2.findContours(mask_u8, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    if hier_m is not None:
        for ci_m, c_m in enumerate(cnt_m):
            if hier_m[0][ci_m][3] != -1 and cv2.contourArea(c_m) < (raw_w * raw_h * 0.0012):
                cv2.drawContours(mask_u8, [c_m], -1, 255, thickness=-1)

    pad = max(16, int(min(raw_w, raw_h) * 0.03))
    padded_art = np.pad(art_rgb, ((pad, pad), (pad, pad), (0, 0)), mode="constant", constant_values=252)
    padded_mask = np.pad(mask_u8, ((pad, pad), (pad, pad)), mode="constant", constant_values=0)

    # Smooth low-pass scissor border: expands cleanly by ~6px and irons out zig-zag skirt ripples (`Card 21` arrow fix)
    dilated_border = cv2.dilate(padded_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13)))
    smoothed_f = cv2.GaussianBlur(dilated_border.astype(np.float32), (0, 0), sigmaX=4.8, sigmaY=4.8)
    paper_bin = ((smoothed_f > 116.0).astype(np.uint8)) * 255
    paper_bin = cv2.morphologyEx(paper_bin, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    paper_bin = cv2.bitwise_or(paper_bin, cv2.dilate(padded_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))))
    cnt_p, hier_p = cv2.findContours(paper_bin, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    if hier_p is not None:
        for ci_p, c_p in enumerate(cnt_p):
            if hier_p[0][ci_p][3] != -1 and cv2.contourArea(c_p) < (raw_w * raw_h * 0.0035):
                cv2.drawContours(paper_bin, [c_p], -1, 255, thickness=-1)
    # Soft anti-aliased cut paper edge (zero staircase pixelation)
    paper_cut = np.clip(cv2.GaussianBlur(paper_bin.astype(np.float32), (3, 3), 0.65), 0, 255).astype(np.uint8)

    x0, x1 = 0, raw_w + pad * 2
    y0, y1 = 0, raw_h + pad * 2
    ys_m, xs_m = np.where(padded_mask > 0)
    fg_y1_src = float(ys_m.max() - pad + 1) if len(ys_m) > 0 else float(raw_h)
    if uniform_canvas:
        ys, xs = np.where(paper_cut > 0)
        if len(xs) > 10:
            x0, x1 = int(xs.min()), int(xs.max()) + 1
            y0, y1 = pad, pad + raw_h
            padded_art = padded_art[y0:y1, x0:x1]
            padded_mask = padded_mask[y0:y1, x0:x1]
            paper_cut = paper_cut[y0:y1, x0:x1]
    else:
        ys, xs = np.where(paper_cut > 0)
        if len(xs) > 10 and len(ys) > 10:
            x0, x1 = int(xs.min()), int(xs.max()) + 1
            y0, y1 = int(ys.min()), int(ys.max()) + 1
            padded_art = padded_art[y0:y1, x0:x1]
            padded_mask = padded_mask[y0:y1, x0:x1]
            paper_cut = paper_cut[y0:y1, x0:x1]

    # Shrink foreground color mask by 1px before compositing onto cardstock so zero blue/floor fringe leaks onto the white paper rim
    inner_fg_m = cv2.erode(padded_mask, np.ones((3, 3), np.uint8), iterations=1)
    cut_rgb = np.full_like(padded_art, np.array([250, 249, 246], dtype=np.uint8), dtype=np.uint8)
    fg_f = cv2.GaussianBlur(inner_fg_m.astype(np.float32) / 255.0, (3, 3), 0.55)[:, :, None]
    comp_rgb = np.clip(cut_rgb.astype(np.float32) * (1.0 - fg_f) + padded_art.astype(np.float32) * fg_f, 0, 255).astype(np.uint8)

    rgba = np.dstack([comp_rgb, paper_cut]).astype(np.uint8)
    pup_raw = Image.fromarray(rgba, mode="RGBA")
    src_dx = 0
    src_lift = 0
    if uniform_canvas:
        fig_h = max(60, target_h - 90)
        fig_w = max(40, int(round(pup_raw.width * (fig_h / max(1, pup_raw.height)))))
        if fig_w > target_w + 140:
            scale_clamp = (target_w + 140) / fig_w
            fig_w = int(round(fig_w * scale_clamp))
            fig_h = int(round(fig_h * scale_clamp))
        puppet_pil = pup_raw.resize((fig_w, fig_h), Image.Resampling.LANCZOS)
    elif shot_layout is not None:
        shot_scale, ref_cx, floor_y = shot_layout
        fig_w = max(36, int(round(pup_raw.width * shot_scale)))
        fig_h = max(48, int(round(pup_raw.height * shot_scale)))
        puppet_pil = pup_raw.resize((fig_w, fig_h), Image.Resampling.LANCZOS)
        crop_cx_src = ((x0 - pad) + (x1 - x0) * 0.5)
        src_dx = int(round((crop_cx_src - ref_cx) * shot_scale))
        src_lift = int(round(max(-12.0, min(95.0, (floor_y - fg_y1_src) * shot_scale))))
    else:
        avail_h = max(80, target_h - 90)
        crop_aspect = pup_raw.width / float(max(1, pup_raw.height))
        h_frac = pup_raw.height / float(max(1, raw_h))
        touches_bottom = y1 >= raw_h + pad - 6
        if touches_bottom and h_frac > 0.65:
            des_h = int(round(avail_h * 0.66))
        elif h_frac < 0.45:
            des_h = int(round(avail_h * 0.78))
        else:
            des_h = int(round(avail_h * 0.92))
        fig_h = max(80, des_h)
        fig_w = max(48, int(round(fig_h * crop_aspect)))
        max_allow_w = int(round(target_w * 1.04))
        if fig_w > max_allow_w:
            sc_w = max_allow_w / float(fig_w)
            fig_w = max_allow_w
            fig_h = max(80, int(round(fig_h * sc_w)))
        puppet_pil = pup_raw.resize((fig_w, fig_h), Image.Resampling.LANCZOS)

    if not include_stand_tab:
        return puppet_pil, src_dx, src_lift

    pw, ph = puppet_pil.size
    tab_h = 54
    tab_w = fixed_tab_w if fixed_tab_w is not None else max(180, int(round(target_w * 0.61)))
    out = Image.new("RGBA", (max(pw, tab_w) + 20, ph + tab_h + 12), (0, 0, 0, 0))
    tx0 = (out.width - tab_w) // 2
    ty0 = ph - 8
    dr = ImageDraw.Draw(out)
    dr.rounded_rectangle((tx0, ty0, tx0 + tab_w, ty0 + tab_h), radius=4, fill=(246, 245, 240, 255), outline=(196, 192, 186, 255), width=2)
    out.alpha_composite(puppet_pil, dest=((out.width - pw) // 2, 0))

    label = str(card_idx + 1)
    dr2 = ImageDraw.Draw(out)
    dr2.text((tx0 + 16, ty0 + 11), label, fill=(44, 46, 54, 245), font=font_num)
    return out, src_dx, src_lift


def _build_cutout_puppet_rgba(
    art_rgb: np.ndarray,
    alpha_fg: np.ndarray,
    card_idx: int,
    target_w: int,
    target_h: int,
    font_num: ImageFont.ImageFont,
    uniform_canvas: bool = True,
    fixed_tab_w: Optional[int] = None,
) -> Image.Image:
    """Backward-compatible wrapper returning die-cut puppet RGBA without stage offsets."""
    out, _, _ = _build_cutout_puppet_positioned(
        art_rgb,
        alpha_fg,
        card_idx,
        target_w,
        target_h,
        font_num,
        uniform_canvas=uniform_canvas,
        shot_layout=None,
        include_stand_tab=True,
        fixed_tab_w=fixed_tab_w,
    )
    return out


def _make_cardstock_panel_rgba(w: int, h: int, top_rgb=(245, 243, 239), bot_rgb=(231, 228, 223), seed: int = 7) -> Image.Image:
    """Generates subtle vertically shaded matte cotton cardstock with light grain so the holder looks physical."""
    t = np.linspace(0.0, 1.0, max(1, h), dtype=np.float32)[:, None, None]
    top_arr = np.array(top_rgb, dtype=np.float32)[None, None, :]
    bot_arr = np.array(bot_rgb, dtype=np.float32)[None, None, :]
    grad = top_arr * (1.0 - t) + bot_arr * t
    xs = np.linspace(-1.0, 1.0, max(1, w), dtype=np.float32)[None, :, None]
    sheen = (1.0 - (xs * xs) * 0.45) * 3.5
    rng = np.random.default_rng(seed)
    grain = rng.normal(0.0, 1.15, size=(h, w, 1)).astype(np.float32)
    rgb = np.clip(grad + sheen + grain, 0, 255).astype(np.uint8)
    alpha = np.full((h, w, 1), 255, dtype=np.uint8)
    return Image.fromarray(np.concatenate([rgb, alpha], axis=2), mode="RGBA")


def _draw_fixed_cutout_stand_back(
    canvas: Image.Image,
    total_w: int,
    stand_top_y: int,
    tab_w: int,
    tab_h: int = 56,
    insert_span: Optional[Tuple[int, int]] = None,
    offset_x: int = 0,
    draw_table_shadow: bool = True,
) -> Tuple[int, int]:
    """Draws the grounded tabletop contact shadow, subtle rear folded bevel, and tight insertion slot crease."""
    tx0 = (total_w - tab_w) // 2 + offset_x
    tx1 = tx0 + tab_w
    ty0 = stand_top_y
    ty1 = ty0 + tab_h

    if draw_table_shadow:
        # Tight grounded table contact shadow sitting squarely ON the tabletop (never spilling past shelf lip)
        sh = Image.new("RGBA", (total_w, ty1 + 24), (0, 0, 0, 0))
        sh_dr = ImageDraw.Draw(sh)
        sh_dr.rounded_rectangle((tx0 - 12, ty1 - 10, tx1 + 12, ty1 + 9), radius=9, fill=(32, 28, 24, 72))
        sh_dr.rounded_rectangle((tx0 - 2, ty1 - 4, tx1 + 2, ty1 + 5), radius=4, fill=(24, 20, 18, 86))
        sh = sh.filter(ImageFilter.GaussianBlur(radius=6))
        canvas.alpha_composite(sh)

    dr = ImageDraw.Draw(canvas)
    rim_h = max(6, int(round(tab_h * 0.14)))
    dr.polygon(
        [(tx0 + 6, ty0 - rim_h), (tx1 - 6, ty0 - rim_h), (tx1, ty0 + 1), (tx0, ty0 + 1)],
        fill=(228, 224, 218, 255),
        outline=(192, 187, 180, 225),
    )
    # Subtle full-width paper seam, deepened ONLY directly behind where the dancer cutout enters the slot
    dr.line([(tx0 + 7, ty0 - 1), (tx1 - 7, ty0 - 1)], fill=(182, 177, 171, 165), width=2)
    if insert_span is not None:
        ix0 = max(tx0 + 8, insert_span[0] - 2)
        ix1 = min(tx1 - 8, insert_span[1] + 2)
        if ix1 > ix0 + 4:
            dr.line([(ix0, ty0 - 1), (ix1, ty0 - 1)], fill=(72, 68, 66, 205), width=3)
    return tx0, tx1


def _draw_fixed_cutout_stand_tab(
    canvas: Image.Image,
    total_w: int,
    stand_top_y: int,
    tab_w: int,
    card_idx: int,
    font_num: ImageFont.ImageFont,
    tab_h: int = 56,
    insert_span: Optional[Tuple[int, int]] = None,
    offset_x: int = 0,
    num_jitter: Tuple[int, int] = (0, 0),
) -> Tuple[int, int]:
    """Draws the realistic textured cardstock holder front + low-profile folded front easel brace resting ON the table."""
    tx0 = (total_w - tab_w) // 2 + offset_x
    tx1 = tx0 + tab_w
    ty0 = stand_top_y
    ty1 = ty0 + tab_h

    front_panel = _make_cardstock_panel_rgba(tab_w, tab_h, top_rgb=(246, 244, 240), bot_rgb=(229, 225, 220), seed=19)
    mask_p = Image.new("L", (tab_w, tab_h), 0)
    ImageDraw.Draw(mask_p).rounded_rectangle((0, 0, tab_w - 1, tab_h - 1), radius=3, fill=255)
    front_panel.putalpha(mask_p)
    canvas.alpha_composite(front_panel, dest=(tx0, ty0))

    dr = ImageDraw.Draw(canvas)
    dr.rounded_rectangle(
        (tx0, ty0, tx1, ty1),
        radius=3,
        outline=(192, 187, 180, 235),
        width=1,
    )
    dr.line([(tx0 + 2, ty0 + 1), (tx1 - 2, ty0 + 1)], fill=(254, 253, 250, 245), width=2)
    # Soft ambient contact crease right along the inserted dancer's bottom edge (feathered horizontally & vertically)
    if insert_span is not None:
        ix0 = max(tx0 + 4, insert_span[0] - 4)
        ix1 = min(tx1 - 4, insert_span[1] + 4)
        if ix1 > ix0 + 12:
            ao_w = ix1 - ix0
            ao = Image.new("RGBA", (ao_w, 12), (0, 0, 0, 0))
            ImageDraw.Draw(ao).rectangle((4, 0, ao_w - 5, 3), fill=(36, 32, 30, 56))
            ao = ao.filter(ImageFilter.GaussianBlur(radius=3.0))
            canvas.alpha_composite(ao, dest=(ix0, ty0))

    label = str(card_idx + 1)
    bbox = dr.textbbox((0, 0), label, font=font_num)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    nx_off, ny_off = num_jitter
    dr.text(
        (tx1 - tw - max(16, int(tab_w * 0.04)) + nx_off, ty1 - th - max(11, int(tab_h * 0.24)) + ny_off),
        label,
        fill=(48, 52, 68, 238),
        font=font_num,
    )

    # Low-profile folded white front easel brace seated squarely ON tabletop (never drops off shelf front lip)
    clip_w = max(124, int(round(tab_w * 0.30)))
    clip_h = max(26, int(round(tab_h * 0.56)))
    cx0 = (total_w - clip_w) // 2 + offset_x
    cx1 = cx0 + clip_w
    cy0 = ty1 - clip_h + 4
    cy1 = ty1 + 4

    clip_sh = Image.new("RGBA", (clip_w + 20, clip_h + 16), (0, 0, 0, 0))
    ImageDraw.Draw(clip_sh).rounded_rectangle((7, 8, 13 + clip_w, 12 + clip_h), radius=4, fill=(28, 24, 22, 82))
    clip_sh = clip_sh.filter(ImageFilter.GaussianBlur(radius=4))
    canvas.alpha_composite(clip_sh, dest=(cx0 - 10, cy0 - 4))

    brace_panel = _make_cardstock_panel_rgba(clip_w, max(8, cy1 - cy0), top_rgb=(238, 235, 230), bot_rgb=(220, 216, 210), seed=31)
    b_mask = Image.new("L", brace_panel.size, 0)
    ImageDraw.Draw(b_mask).rounded_rectangle((0, 0, clip_w - 1, brace_panel.height - 1), radius=3, fill=255)
    brace_panel.putalpha(b_mask)

    dr.polygon(
        [(cx0 + 4, cy0 - 4), (cx1 - 4, cy0 - 4), (cx1, cy0 + 1), (cx0, cy0 + 1)],
        fill=(248, 246, 242, 255),
        outline=(188, 183, 176, 230),
    )
    canvas.alpha_composite(brace_panel, dest=(cx0, cy0))
    dr.rounded_rectangle(
        (cx0, cy0, cx1, cy1),
        radius=3,
        outline=(182, 177, 170, 235),
        width=1,
    )
    dr.line([(cx0 + 2, cy0 + 1), (cx1 - 2, cy0 + 1)], fill=(252, 251, 248, 240), width=1)
    return tx0, tx1


def _compose_cutout_puppet_frame(
    bokeh_bg: Image.Image,
    art_rgb: np.ndarray,
    alpha_fg: np.ndarray,
    card_idx: int,
    total_w: int,
    total_h: int,
    font_num: ImageFont.ImageFont,
    seed: int,
    uniform_canvas: bool = True,
    shot_layout: Optional[Tuple[float, float, float]] = None,
) -> Image.Image:
    """Places white-bordered die-cut puppet vertically inside a grounded 3D cardstock holder on the studio tabletop."""
    canvas = bokeh_bg.copy() if bokeh_bg.mode == "RGBA" else bokeh_bg.copy().convert("RGBA")
    pup_body, src_dx, src_lift = _build_cutout_puppet_positioned(
        art_rgb,
        alpha_fg,
        card_idx,
        target_w=int(total_w * 0.68),
        target_h=int(total_h * 0.70),
        font_num=font_num,
        uniform_canvas=uniform_canvas,
        shot_layout=shot_layout,
        include_stand_tab=False,
    )

    stand_top_y, tab_h, fixed_tab_w = _cutout_stand_geometry(total_w, total_h)
    stand_cx = total_w // 2

    # Plan B: Heavy base mostly anchored on tabletop + lively hand-swapped cutout card slip inside the slot
    rng = np.random.default_rng(seed * 31 + card_idx * 17 + 7)
    res_s = total_w / 720.0
    stand_dx = int(round(float(rng.uniform(-2.0, 2.0)) * res_s))
    stand_dy = int(round(float(rng.uniform(-1.0, 1.0)) * res_s))
    stand_ang = float(rng.uniform(-0.15, 0.15))
    card_slip_x = int(round(float(rng.uniform(-5.5, 5.5)) * res_s))
    card_slip_y = int(round(float(rng.uniform(-6.0, 6.0)) * res_s))
    card_ang = float(rng.uniform(-0.95, 0.95))
    num_jitter = (
        int(round(float(rng.uniform(-1.5, 1.5)) * res_s)),
        int(round(float(rng.uniform(-1.0, 1.0)) * res_s)),
    )

    # Independent cutout insertion tilt inside the slot
    if abs(card_ang) > 0.05:
        pup_body = pup_body.rotate(card_ang, expand=True, resample=Image.Resampling.BICUBIC)

    eff_stand_y = stand_top_y + stand_dy
    max_dx = max(40, int(fixed_tab_w * 0.24))
    clamped_dx = int(max(-max_dx, min(max_dx, src_dx + card_slip_x)))

    px = stand_cx + stand_dx - (pup_body.width // 2) + clamped_dx
    px = max(4, min(total_w - pup_body.width - 4, px)) if pup_body.width <= total_w - 8 else (total_w - pup_body.width) // 2

    # Ensure the dancer's bottom skirt NEVER pokes outside the left or right edge of the stand holder
    sk_l, sk_r = _skirt_bottom_span_in_puppet(pup_body)
    margin = max(14, int(round(total_w * 0.022)))
    needed_w = (sk_r - sk_l) + margin * 2
    eff_tab_w = min(total_w - 24, max(fixed_tab_w, needed_w))
    stand_dx_clamped = max(12 - (total_w - eff_tab_w) // 2, min((total_w - 12 - eff_tab_w) - (total_w - eff_tab_w) // 2, stand_dx))
    tx0 = (total_w - eff_tab_w) // 2 + stand_dx_clamped
    tx1 = tx0 + eff_tab_w
    if px + sk_l < tx0 + margin:
        px += (tx0 + margin) - (px + sk_l)
    if px + sk_r > tx1 - margin:
        px -= (px + sk_r) - (tx1 - margin)
    insert_span = (max(tx0 + 6, px + sk_l), min(tx1 - 6, px + sk_r))

    # Seat dancer cutout firmly inside the numbered stand slot (prevents floating gap or double-box slab!)
    py = eff_stand_y + 14 + card_slip_y - pup_body.height

    # Tabletop ground contact shadow stays anchored directly under the shifted holder on the flat table
    ty1_sh = eff_stand_y + tab_h
    base_sh = Image.new("RGBA", (total_w, ty1_sh + 24), (0, 0, 0, 0))
    bsh_dr = ImageDraw.Draw(base_sh)
    bsh_dr.rounded_rectangle((tx0 - 12, ty1_sh - 10, tx1 + 12, ty1_sh + 9), radius=9, fill=(32, 28, 24, 72))
    bsh_dr.rounded_rectangle((tx0 - 2, ty1_sh - 4, tx1 + 2, ty1_sh + 5), radius=4, fill=(24, 20, 18, 86))
    base_sh = base_sh.filter(ImageFilter.GaussianBlur(radius=6))
    canvas.alpha_composite(base_sh)

    # Compose stand back + cutout + stand front onto a transparent layer so the whole piece tilts together organically
    assembly = Image.new("RGBA", (total_w, total_h), (0, 0, 0, 0))
    _draw_fixed_cutout_stand_back(
        assembly,
        total_w,
        eff_stand_y,
        eff_tab_w,
        tab_h=tab_h,
        insert_span=insert_span,
        offset_x=stand_dx_clamped,
        draw_table_shadow=False,
    )

    # Cast soft back-wall drop shadow (padded before blur so skirt edges never clip) faded cleanly above eff_stand_y
    sh_pad = 24
    alpha_ch = pup_body.split()[-1]
    sh_alpha = Image.new("L", (pup_body.width + sh_pad * 2, pup_body.height + sh_pad * 2), 0)
    sh_alpha.paste(alpha_ch.point(lambda p: int(p * 0.34)), (sh_pad, sh_pad))
    sh_alpha = sh_alpha.filter(ImageFilter.GaussianBlur(radius=9))
    sh = Image.new("RGBA", sh_alpha.size, (18, 16, 22, 255))
    sh.putalpha(sh_alpha)
    sh_y = py + 10 - sh_pad
    clip_rows = max(0, eff_stand_y - sh_y)
    if clip_rows > 0:
        sh_crop = sh.crop((0, 0, sh.width, min(sh.height, clip_rows)))
        fade_h = min(14, sh_crop.height)
        if fade_h > 1:
            sh_a = np.asarray(sh_crop.split()[-1], dtype=np.float32).copy()
            sh_a[-fade_h:, :] *= np.linspace(1.0, 0.0, fade_h, dtype=np.float32)[:, None]
            sh_crop.putalpha(Image.fromarray(np.clip(sh_a, 0, 255).astype(np.uint8), mode="L"))
        assembly.alpha_composite(sh_crop, dest=(px + 9 - sh_pad, sh_y))

    assembly.alpha_composite(pup_body, dest=(px, py))
    _draw_fixed_cutout_stand_tab(
        assembly,
        total_w,
        eff_stand_y,
        eff_tab_w,
        card_idx,
        font_num,
        tab_h=tab_h,
        insert_span=insert_span,
        offset_x=stand_dx_clamped,
        num_jitter=num_jitter,
    )
    if abs(stand_ang) > 0.05:
        assembly = assembly.rotate(
            stand_ang,
            resample=Image.Resampling.BICUBIC,
            center=(stand_cx + stand_dx_clamped, eff_stand_y + tab_h // 2),
        )
    canvas.alpha_composite(assembly)
    return canvas.convert("RGB")


def _render_thumb_wood_backdrop(width: int, height: int) -> Image.Image:
    """Photorealistic warm honey-pine plank tabletop with recessed plank joints, subtle knots & natural studio falloff."""
    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
    nx = (xx / max(1.0, width)) - 0.5
    ny = (yy / max(1.0, height)) - 0.5
    spot = np.clip(1.06 - np.hypot(nx * 0.78, ny * 0.68) * 0.48, 0.58, 1.05)

    plank_h = max(180.0, height * 0.24)
    plank_idx = np.floor(yy / plank_h)
    # Rich individual plank color shift per board + recessed groove + top highlight edge
    plank_tone = np.sin(plank_idx * 2.7 + 0.6) * 9.5 + np.cos(plank_idx * 1.4) * 5.0
    pos_in_plank = yy % plank_h
    seam_groove = np.where(pos_in_plank < 3.0, -24.0, 0.0) + np.where((pos_in_plank >= 3.0) & (pos_in_plank < 5.0), 6.0, 0.0)

    # Organic fine pine wood grain rings + subtle knots
    phase_shift = plank_idx * 47.0
    wave = np.sin((xx + phase_shift) * 0.008) * 6.5 + np.cos((xx - phase_shift) * 0.015) * 3.5
    fiber = np.sin((yy + wave) * 0.26) * 3.8 + np.cos((yy + wave * 0.7) * 0.68) * 2.0
    knot1 = np.exp(-(((xx - width * 0.26) / 62.0) ** 2 + ((yy - plank_h * 1.45) / 14.0) ** 2)) * -18.0
    knot2 = np.exp(-(((xx - width * 0.74) / 54.0) ** 2 + ((yy - plank_h * 2.62) / 12.0) ** 2)) * -15.0
    rng_w = np.random.default_rng(42)
    speck = rng_w.normal(0.0, 1.8, size=(height, width)).astype(np.float32)

    delta = plank_tone + seam_groove + fiber + knot1 + knot2 + speck
    r = np.clip(210.0 * spot + delta, 94, 232)
    g = np.clip(168.0 * spot + delta * 0.80, 74, 190)
    b = np.clip(121.0 * spot + delta * 0.58, 52, 146)
    wood_im = Image.fromarray(np.stack([r, g, b], axis=2).astype(np.uint8), mode="RGB")
    return wood_im.filter(ImageFilter.GaussianBlur(radius=2.1))


def _load_thumb_hands_pack(total_w: int) -> Dict[str, Optional[Image.Image]]:
    """Loads & scales real studio hand cutout layers at equal 1:1 human thumb width (~93px matching larger book)."""
    pack: Dict[str, Optional[Image.Image]] = {}
    specs = [
        ("left_back", "thumb_grip_left.png", int(round(total_w * 0.535))),
        ("left_front", "thumb_grip_left_front.png", int(round(total_w * 0.535))),
        ("right_back", "thumb_flick_right.png", int(round(total_w * 0.70))),
        ("right_front", "thumb_flick_right_front.png", int(round(total_w * 0.70))),
    ]
    for key, fname, tw in specs:
        fp = os.path.join(HANDS_DIR, fname)
        if not os.path.exists(fp):
            pack[key] = None
            continue
        im = Image.open(fp).convert("RGBA")
        th = max(48, int(round(tw * im.height / max(1, im.width))))
        pack[key] = im.resize((tw, th), Image.Resampling.LANCZOS)
    return pack


def _draw_binder_clip(canvas: Image.Image, spine_x: int, cy: int, scale: float = 1.0) -> None:
    """Draws a sleek matte-black foldback binder clip clamped flush onto the left spine (Daytona style)."""
    dr = ImageDraw.Draw(canvas)
    w_clip = int(round(38 * scale))
    h_clip = int(round(122 * scale))
    x0 = spine_x - int(round(10 * scale))
    y0 = cy - h_clip // 2
    x1 = x0 + w_clip
    y1 = y0 + h_clip

    # Folded silver wire handle tucked cleanly against left spine (no wide wire overlapping wrist)
    wire_x = x0 - int(round(10 * scale))
    lw = max(2, int(round(4 * scale)))
    dr.line(
        [(x0 + 3, cy - int(26 * scale)), (wire_x, cy - int(22 * scale)), (wire_x, cy + int(22 * scale)), (x0 + 3, cy + int(26 * scale))],
        fill=(198, 202, 210, 240),
        width=lw,
    )
    # Matte black metal triangular body + metallic edge highlight
    dr.rounded_rectangle((x0, y0, x1, y1), radius=max(3, int(6 * scale)), fill=(26, 28, 33, 255), outline=(64, 68, 76, 255), width=2)
    dr.line([(x0 + 6, y0 + 8), (x0 + 6, y1 - 8)], fill=(86, 92, 102, 210), width=max(2, int(3 * scale)))


def _sanitize_ink_text(text: str) -> str:
    """Strips unsupported color emojis/surrogates so handwriting fonts never draw hollow boxes."""
    cleaned = "".join(ch for ch in text if ord(ch) <= 0x2600 or (0x0B80 <= ord(ch) <= 0x0BFF))
    return re.sub(r"\s{2,}", " ", cleaned).strip()


def _prepare_card_page_rgb(
    art_rgb: np.ndarray,
    card_w: int,
    card_h: int,
    page_text: str,
    seed: int = 9,
) -> np.ndarray:
    """Composes one crisp paper card with big clean subject framing + handwritten ink lyrics header."""
    card = _render_card_template(card_w, card_h, BASE_PAPER_RGB, seed=seed)
    clean_txt = _sanitize_ink_text(page_text)
    is_wide_pad = card_w > card_h * 1.05
    y_cursor = int(round(card_h * (0.036 if is_wide_pad else 0.032)))

    if clean_txt:
        font_sz = max(22, int(round(card_w * (0.046 if is_wide_pad else 0.064))))
        font_hw = _load_handwriting_font(font_sz)
        wrapped = textwrap.wrap(clean_txt, width=28 if is_wide_pad else 21)[:2]
        dr_t = ImageDraw.Draw(card)
        for line in wrapped:
            bbox = dr_t.textbbox((0, 0), line, font=font_hw)
            tw = bbox[2] - bbox[0]
            th = bbox[3] - bbox[1]
            tx = max(28, (card_w - tw) // 2 + 6)
            dr_t.text((tx, y_cursor), line, fill=(24, 24, 28), font=font_hw)
            y_cursor += th + 8
        top_margin = max(int(round(card_h * (0.145 if is_wide_pad else 0.17))), y_cursor + 8)
    else:
        top_margin = int(round(card_h * 0.045))

    # Crop excess white studio margin if art_rgb sits on clean paper so character fills card boldly
    src_im = Image.fromarray(art_rgb, mode="RGB")
    non_white = art_rgb.min(axis=2) < 235
    ys, xs = np.where(non_white)
    if len(xs) > 40 and len(ys) > 40:
        sh, sw = art_rgb.shape[:2]
        x0, x1 = max(0, int(xs.min()) - 8), min(sw, int(xs.max()) + 9)
        y0, y1 = max(0, int(ys.min()) - 8), min(sh, int(ys.max()) + 9)
        if (x1 - x0) * (y1 - y0) < sw * sh * 0.90:
            src_im = src_im.crop((x0, y0, x1, y1))

    avail_w = max(80, card_w - (100 if is_wide_pad else 86))
    avail_h = max(120, card_h - top_margin - 20)
    art_pil = ImageOps.contain(src_im, (avail_w, avail_h), method=Image.Resampling.LANCZOS)
    px = max(36, (card_w - art_pil.width) // 2 - 4)
    py = top_margin + max(0, avail_h - art_pil.height) - 4

    # Feather vertical crop seams smoothly into paper if video cropped part of face/shoulder (no sharp scissor cut!)
    art_arr = np.asarray(art_pil, dtype=np.float32)
    ah, aw, _ = art_arr.shape
    mask_f = np.ones((ah, aw), dtype=np.float32)
    fw = max(6, min(18, int(aw * 0.08)))
    if aw > fw * 2 and float((art_arr[:, :3, :].min(axis=2) < 236).mean()) > 0.25:
        mask_f[:, :fw] = np.minimum(mask_f[:, :fw], np.linspace(0.0, 1.0, fw, dtype=np.float32)[None, :])
    if aw > fw * 2 and float((art_arr[:, -3:, :].min(axis=2) < 236).mean()) > 0.25:
        mask_f[:, -fw:] = np.minimum(mask_f[:, -fw:], np.linspace(1.0, 0.0, fw, dtype=np.float32)[None, :])
    if float((art_arr[:3, :, :].min(axis=2) < 236).mean()) > 0.25 and ah > fw * 2:
        mask_f[:fw, :] = np.minimum(mask_f[:fw, :], np.linspace(0.0, 1.0, fw, dtype=np.float32)[:, None])

    if float(mask_f.min()) < 0.99:
        bg_slice = np.asarray(card.crop((px, py, px + aw, py + ah)), dtype=np.float32)
        blended_slice = np.clip(bg_slice * (1.0 - mask_f[:, :, None]) + art_arr * mask_f[:, :, None], 0, 255).astype(np.uint8)
        card.paste(Image.fromarray(blended_slice, mode="RGB"), (px, py))
    else:
        card.paste(art_pil, (px, py))
    return np.asarray(card, dtype=np.uint8)


def _warp_page_cylindrical(
    card_rgb: np.ndarray,
    bend_amp: float = 16.0,
) -> Tuple[Image.Image, np.ndarray]:
    """Applies realistic 3D cylindrical arch + spine crease lighting to a paper card in < 2ms."""
    ch, cw, _ = card_rgb.shape
    pad_t = max(6, int(math.ceil(abs(bend_amp))) + 6)
    out_h = ch + pad_t * 2
    yy_o, xx_o = np.mgrid[0:out_h, 0:cw].astype(np.float32)
    u = np.clip(xx_o / max(1.0, cw - 1), 0.0, 1.0)
    # Asymmetric natural flipbook curve: deep bend near spine rising toward center-right, dipping cleanly to thumb
    arch_y = bend_amp * (np.sin(math.pi * (u ** 0.72)) - 0.16 * (u ** 2.2))
    map_x = xx_o.copy()
    map_y = (yy_o - pad_t) + arch_y

    warped = cv2.remap(
        card_rgb,
        map_x,
        map_y,
        interpolation=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=(255, 255, 255),
    )
    inside = ((map_y >= 0.0) & (map_y <= ch - 1.0)).astype(np.float32)
    alpha_mask = cv2.GaussianBlur(inside * 255.0, (3, 3), 0.5)

    # Cylindrical paper illumination: spine fold crease shadow + center crest sheen + subtle right thumb drop
    u1d = np.linspace(0.0, 1.0, cw, dtype=np.float32)[None, :, None]
    spine_sh = 1.0 - 0.28 * np.exp(-u1d * 20.0)
    crest = 1.0 + 0.035 * np.sin(math.pi * (u1d ** 0.75))
    right_drop = 1.0 - 0.07 * np.clip((u1d - 0.88) / 0.12, 0.0, 1.0)
    shade = np.clip(spine_sh * crest * right_drop, 0.68, 1.03)
    shaded = np.clip(warped.astype(np.float32) * shade, 0, 255).astype(np.uint8)

    rgba = np.dstack([shaded, np.clip(alpha_mask, 0, 255).astype(np.uint8)])
    return Image.fromarray(rgba, mode="RGBA"), arch_y[0, :]


def _draw_flipping_paper_wave(
    canvas: Image.Image,
    spine_x: int,
    py: int,
    pad_w: int,
    arch_curve: np.ndarray,
    flip_phase: float,
    b_amp: float,
) -> None:
    """Draws the signature upward-arching blurred paper wave above the top edge (`@realisticflipbook` style).
    Leaves the character/lyrics below 100% crisp & unobstructed while sheets whip upward-left over the spine.
    """
    if flip_phase <= 0.0 or b_amp < 2.0:
        return
    cw = max(80, pad_w)
    wave_h = max(68, int(round(pad_w * 0.16)))
    layer = Image.new("RGBA", (cw + 80, wave_h + 40), (0, 0, 0, 0))
    dr = ImageDraw.Draw(layer)
    # Render 4 translucent arched paper-edge waves rising upward above the top border of the open book
    n_sheets = 4
    base_y = wave_h + 24
    xs = np.linspace(0.0, 1.0, 28, dtype=np.float32)
    for si in range(n_sheets):
        sf = (si + 1) / float(n_sheets)
        lift_amp = (6.0 + 18.0 * sf) * (0.65 + 0.35 * math.sin(min(1.0, flip_phase) * math.pi))
        pts_top: List[Tuple[float, float]] = []
        pts_bot: List[Tuple[float, float]] = []
        for u in xs:
            idx = min(len(arch_curve) - 1, max(0, int(round(u * (len(arch_curve) - 1)))))
            top_edge_y = base_y - float(arch_curve[idx])
            wave_rise = lift_amp * math.sin(math.pi * (float(u) ** 0.65)) * (0.55 + 0.45 * sf)
            pts_top.append((28.0 + float(u) * cw, max(4.0, top_edge_y - wave_rise)))
            pts_bot.append((28.0 + float(u) * cw, top_edge_y + 4.0))
        poly = pts_top + list(reversed(pts_bot))
        alpha_s = int(round(36 + 24 * (1.0 - sf)))
        dr.polygon(poly, fill=(252, 250, 246, alpha_s))
        dr.line(pts_top, fill=(240, 236, 228, min(190, alpha_s + 50)), width=max(2, 5 - si))

    layer = layer.filter(ImageFilter.GaussianBlur(radius=9.5))
    # Soft fade-out along far-left & far-right margins so wave feathers seamlessly into tabletop
    lw, lh = layer.size
    fade_u = np.linspace(0.0, 1.0, lw, dtype=np.float32)
    horiz_env = np.clip(np.sin(math.pi * fade_u) * 1.25, 0.0, 1.0)[None, :]
    a_cur = np.asarray(layer.split()[-1], dtype=np.float32) * horiz_env
    layer.putalpha(Image.fromarray(np.clip(a_cur, 0, 255).astype(np.uint8), mode="L"))
    canvas.alpha_composite(layer, dest=(spine_x - 28, py - wave_h - 22))


def _compose_thumb_flip_frame(
    backdrop_pil: Image.Image,
    art_rgb: np.ndarray,
    next_art_rgb: Optional[np.ndarray],
    is_flipping: bool,
    total_w: int,
    total_h: int,
    progress: float = 0.35,
    page_text: str = "",
    hands_pack: Optional[Dict[str, Optional[Image.Image]]] = None,
    hand_enter: float = 1.0,
    bend_frac: float = 1.0,
    show_clip: bool = True,
    flip_phase: float = 0.0,
    card_seed: int = 9,
    transparent_bg: bool = False,
    pad_shape: str = "wide_horizontal",
    prev_art_rgb: Optional[np.ndarray] = None,
    cam_time_sec: float = 0.0,
    apply_handheld_motion: bool = True,
    skip_shadow: bool = False,
    canvas_pad: int = 0,
    left_hand_offset: Tuple[int, int] = (0, 0),
    right_hand_offset: Tuple[int, int] = (0, 0),
) -> Image.Image:
    """Handheld 3D Side-Flip Book (+6% larger hero framing, contact AO shadows, art-tinted left fan & passing sheet):
      - Warm photographed-look pine wood tabletop + subtle handheld breathing & 1.5 deg camera perspective
      - Equal 1:1 hands, 90% back-tucked fingers, soft dark contact shadow under thumb & inside left spine fold
      - Fanned left pages tinted faintly with turned drawing colors + 1-frame translucent passing whip sheet
    """
    ox = canvas_pad
    oy = canvas_pad
    canvas = (
        Image.new("RGBA", (total_w + ox * 2, total_h + oy * 2), (0, 0, 0, 0))
        if (transparent_bg or canvas_pad > 0)
        else backdrop_pil.copy().convert("RGBA")
    )
    is_portrait_canvas = total_h >= total_w * 1.1
    if pad_shape == "wide_horizontal":
        # +6% larger mobile hero pad (740x548 on 1080x1920)
        base_pad_w = int(round(total_w * (0.685 if is_portrait_canvas else 0.48)))
        pad_h = int(round(base_pad_w * 0.74))
        base_spine_x = int(round(total_w * (0.16 if is_portrait_canvas else 0.26)))
    else:
        base_pad_w = int(round(total_w * (0.575 if is_portrait_canvas else 0.39)))
        pad_h = int(round(total_h * (0.54 if is_portrait_canvas else 0.73)))
        base_spine_x = int(round(total_w * (0.25 if is_portrait_canvas else 0.32)))
    base_right_x = base_spine_x + base_pad_w
    py = int(round((total_h - pad_h) * (0.45 if is_portrait_canvas else 0.46)))

    p = float(np.clip(progress, 0.0, 1.0))
    # Light realistic book bend (~9px gentle curve, matching Daytona/Flippist natural paper flex)
    b_amp = 9.0 * float(np.clip(bend_frac, 0.0, 1.0))
    if is_flipping and flip_phase <= 0.0:
        flip_phase = 0.55

    right_thick = int(round((70.0 - p * 32.0) * (0.85 + 0.15 * bend_frac)))
    open_frac = float(np.clip(p, 0.0, 1.0)) * float(np.clip(bend_frac, 0.0, 1.0))
    # Spine crease moves naturally toward ~26% mark so the flared left wing has true tall 3D presence
    spine_x = ox + base_spine_x + int(round(open_frac * min(base_pad_w * 0.125, 92.0)))
    pad_w = max(240, (ox + base_right_x) - spine_x)
    py_c = oy + py

    # Tall 3D Flipped Left Wing (`Constellation Prize` / `Daytona` perspective):
    #   1) inner_wing_w: wide curved white turned inner page flaring tall UP-LEFT and DOWN-LEFT toward camera
    #   2) outer_stack_w: delicate soft-shaded paper edge thickness (zero harsh vertical bars!)
    has_left_wing = open_frac > 0.03
    inner_wing_w = int(round(36.0 + open_frac * min(base_pad_w * 0.168, 124.0))) if has_left_wing else 0
    outer_stack_w = int(round(6.0 + open_frac * 28.0)) if has_left_wing else 0
    left_wing_outer_x = spine_x - inner_wing_w - outer_stack_w

    # Multi-frame smooth curling page flip (`flip_phase` 0..1 sweeps page right -> left!)
    is_mid_turn = (0.04 < flip_phase < 0.96) and (next_art_rgb is not None)
    if is_mid_turn:
        curr_flat = _prepare_card_page_rgb(art_rgb, pad_w, pad_h, page_text=page_text, seed=card_seed)
        next_flat = _prepare_card_page_rgb(next_art_rgb, pad_w, pad_h, page_text=page_text, seed=card_seed + 1)
        turn_frac = float(np.clip(1.0 - flip_phase, 0.08, 0.92))
        split_x = max(12, min(pad_w - 12, int(round(pad_w * turn_frac))))
        combined_flat = next_flat.copy()
        combined_flat[:, :split_x, :] = curr_flat[:, :split_x, :]
        warped_card, arch_curve = _warp_page_cylindrical(combined_flat, bend_amp=b_amp)
    else:
        active_rgb = next_art_rgb if (flip_phase >= 0.96 and next_art_rgb is not None) else art_rgb
        card_flat = _prepare_card_page_rgb(active_rgb, pad_w, pad_h, page_text=page_text, seed=card_seed)
        warped_card, arch_curve = _warp_page_cylindrical(card_flat, bend_amp=b_amp)
    pad_top_off = (warped_card.height - pad_h) // 2

    rx_in = int(round((1.0 - hand_enter) * (total_w * 0.22)))
    min_left_anchor = ox + int(round(total_w * (0.085 if is_portrait_canvas else 0.16)))
    left_grip_anchor_x = (
        max(min_left_anchor, min(ox + base_spine_x, left_wing_outer_x + 26))
        if has_left_wing
        else (ox + base_spine_x)
    )

    l_dest: Optional[Tuple[int, int]] = None
    r_dest: Optional[Tuple[int, int]] = None
    if hands_pack:
        lb = hands_pack.get("left_back")
        if lb is not None:
            l_dest = (
                left_grip_anchor_x - int(lb.width * 0.86) + left_hand_offset[0],
                py_c + int(pad_h * 0.02) + left_hand_offset[1],
            )
            canvas.alpha_composite(lb, dest=l_dest)
        rb = hands_pack.get("right_back")
        if rb is not None and hand_enter > 0.02:
            r_dest = (
                ox + base_right_x - 16 + rx_in + right_hand_offset[0],
                py_c + int(pad_h * 0.28) + right_hand_offset[1],
            )
            canvas.alpha_composite(rb, dest=r_dest)

    # 2. Soft Directional Tabletop Drop Shadow Under Entire Book Deck (top-right studio light casts shadow bottom-left)
    if not skip_shadow:
        sh_left = left_wing_outer_x - 28
        sh_w = (ox + base_right_x - sh_left) + right_thick + 54
        sh_h = pad_h + 150
        sh = Image.new("RGBA", (sh_w, sh_h), (0, 0, 0, 0))
        ImageDraw.Draw(sh).rounded_rectangle((20, 44, sh_w - 22, sh_h - 18), radius=14, fill=(18, 12, 7, 130))
        sh = sh.filter(ImageFilter.GaussianBlur(radius=17))
        canvas.alpha_composite(sh, dest=(sh_left - 12, py_c - 48))

    # 2.5 Black Metal Binder Clip clamped cleanly behind flared left stack during flips
    if show_clip and has_left_wing:
        _draw_binder_clip(canvas, left_wing_outer_x + 12, py_c + int(pad_h * 0.72), scale=base_pad_w / 640.0)

    # 3. Tall 3D Flipped Left Wing (`Constellation Prize` / `Daytona` matched):
    #    - Meets active page seamlessly at spine_x (0px height step!)
    #    - White inner sheet opens wide (`36..160px`) and flares dramatically taller at top-left (`-88px`) & bottom-left (`+52px`)
    #    - Smooth soft paper gradient into deep spine crease + gentle outer edge stack (no harsh dark bars!)
    if has_left_wing:
        dr_f = ImageDraw.Draw(canvas)
        n_inner = max(14, inner_wing_w // 3)
        y_sp_top = py_c - (int(round(arch_curve[0])) if len(arch_curve) > 0 else 0)
        y_sp_bot = y_sp_top + pad_h
        max_top_flare = 88.0 * (0.45 + 0.55 * open_frac)
        max_bot_flare = 50.0 * (0.45 + 0.55 * open_frac)

        # 3a. Bright curved white inner sheet wing (x runs spine_x -> fold_x)
        fold_x = spine_x - inner_wing_w
        inner_top_pts = []
        inner_bot_pts = []
        for ii in range(n_inner + 1):
            tf = ii / float(n_inner)
            xi = spine_x - tf * inner_wing_w
            lift_t = max_top_flare * (tf ** 0.78)
            drop_b = max_bot_flare * (tf ** 0.78)
            inner_top_pts.append((xi, y_sp_top - lift_t))
            inner_bot_pts.append((xi, y_sp_bot + drop_b))

        for ii in range(n_inner):
            tf_mid = (ii + 0.5) / float(n_inner)
            # Soft cylindrical highlight peaking across middle/outer sheet, deepening softly toward spine crease
            shade = int(192 + 54 * (math.sin(tf_mid * math.pi * 0.65) ** 0.75))
            quad_strip = [
                inner_top_pts[ii],
                inner_top_pts[ii + 1],
                inner_bot_pts[ii + 1],
                inner_bot_pts[ii],
            ]
            dr_f.polygon(quad_strip, fill=(shade, shade - 1, shade - 3, 255))

        # Subtle faint paper show-through of turned drawing inside white inner wing
        if prev_art_rgb is not None and inner_wing_w > 34:
            ghost_h = max(48, int(round(pad_h * 0.64)))
            ghost_im = ImageOps.contain(
                ImageOps.mirror(Image.fromarray(prev_art_rgb, mode="RGB")),
                (max(16, int(inner_wing_w * 0.68)), ghost_h),
                method=Image.Resampling.BILINEAR,
            ).convert("RGBA")
            g_arr = np.asarray(ghost_im, dtype=np.float32)
            lum = g_arr[:, :, :3].min(axis=2)
            g_alpha = np.clip((232.0 - lum) * 0.16, 0, 26).astype(np.uint8)
            g_arr[:, :, 3] = g_alpha
            ghost_rgba = Image.fromarray(g_arr.astype(np.uint8), mode="RGBA").filter(ImageFilter.GaussianBlur(radius=1.2))
            gx_pos = fold_x + max(4, (inner_wing_w - ghost_rgba.width) // 2)
            gy_pos = y_sp_top + (pad_h - ghost_rgba.height) // 2
            canvas.alpha_composite(ghost_rgba, dest=(gx_pos, gy_pos))

        # Clean delicate edge highlight along top/bottom of flared white wing
        dr_f.line(inner_top_pts, fill=(182, 178, 172, 195), width=1)
        dr_f.line(inner_bot_pts, fill=(172, 168, 162, 195), width=1)

        # 3b. Thin soft outer left stacked paper bevel (fold_x -> left_wing_outer_x, delicate no-outline paper edge!)
        n_stack = min(14, max(4, outer_stack_w // 3))
        for si in range(n_stack):
            sf_0 = si / float(n_stack)
            sf_1 = (si + 1) / float(n_stack)
            x0_s = fold_x - sf_0 * outer_stack_w
            x1_s = fold_x - sf_1 * outer_stack_w
            yt_0 = y_sp_top - max_top_flare + sf_0 * 6.0
            yt_1 = y_sp_top - max_top_flare + sf_1 * 6.0
            yb_0 = y_sp_bot + max_bot_flare - sf_0 * 6.0
            yb_1 = y_sp_bot + max_bot_flare - sf_1 * 6.0
            tone = int(226 + (si % 3) * 5 - sf_0 * 16)
            dr_f.polygon(
                [(x0_s, yt_0), (x1_s, yt_1), (x1_s, yb_1), (x0_s, yb_0)],
                fill=(tone, tone - 2, tone - 5, 255),
                outline=(184, 180, 174, 120),
            )

    # 4. Right Stepped Unflipped 3D Perspective Bevel (flush with active top & bottom arch corners!)
    dr_r = ImageDraw.Draw(canvas)
    y_right_arch = int(round(arch_curve[-1])) if len(arch_curve) > 0 else 0
    n_bevel = min(26, max(6, right_thick // 3))
    rng_b = np.random.default_rng(card_seed + 19)
    for bi in range(n_bevel, 0, -1):
        bf = bi / float(n_bevel)
        bx0 = spine_x + pad_w - 4
        bx1 = spine_x + pad_w + int(round(bf * right_thick))
        top_edge_y = py_c - y_right_arch + int(round(bf * 5.0))
        bot_edge_y = py_c + pad_h - y_right_arch - int(round(bf * 5.0))
        tone = int(210 + (bi % 4) * 8 + (1.0 - bf) * 24)
        dr_r.rectangle(
            (bx0, top_edge_y, bx1, bot_edge_y),
            fill=(tone, tone - 3, tone - 9, 255),
            outline=(148, 142, 134, 215),
            width=1,
        )
        if bi % 2 == 0 and bot_edge_y - top_edge_y > 160:
            for _ in range(2):
                fy = int(rng_b.uniform(top_edge_y + 18, bot_edge_y - 18))
                fh = int(rng_b.uniform(4, 18))
                dr_r.line([(bx1 - 1, fy), (bx1 - 1, fy + fh)], fill=(58, 56, 62, 150), width=1)

    # 5. Upward Paper-Wave Blur Halo Above Top Border (matches @realisticflipbook Image 2!)
    if bend_frac > 0.45:
        subtle_wave = flip_phase if flip_phase > 0.0 else 0.18
        _draw_flipping_paper_wave(canvas, spine_x, py_c, pad_w, arch_curve, subtle_wave, b_amp)

    # 6. Curved Active Page (100% crisp & opaque!) + Left Spine V-Valley Occlusion
    canvas.alpha_composite(warped_card, dest=(spine_x, py_c - pad_top_off))
    if has_left_wing:
        v_sh = Image.new("RGBA", (22, pad_h), (0, 0, 0, 0))
        for dx_v in range(22):
            a_v = int(round(58 * math.exp(-dx_v / 6.5)))
            ImageDraw.Draw(v_sh).line([(dx_v, 0), (dx_v, pad_h - 1)], fill=(26, 22, 18, a_v))
        canvas.alpha_composite(v_sh, dest=(spine_x - 2, py_c))

    # 6.5 Multi-frame Subtle Turning-Page Sheet sweeping cleanly Right -> Left (soft motion-blurred paper edge, zero tube/stick!)
    if is_mid_turn:
        turn_frac = float(np.clip(1.0 - flip_phase, 0.08, 0.92))
        crease_x = spine_x + int(round(pad_w * turn_frac))
        top_x_lead = spine_x + int(round(pad_w * max(0.02, turn_frac - 0.035)))
        bot_x_hinge = spine_x + int(round(pad_w * min(0.97, turn_frac + 0.012)))
        leaf_w = max(20, min(48, int(round(pad_w * (0.052 + 0.020 * math.sin(math.pi * turn_frac))))))
        leaf_lift = int(round(5.0 * math.sin(math.pi * turn_frac) + 2.0 * (1.0 - turn_frac)))

        # Very soft wide shadow hint beneath the fast-moving sheet edge
        sh_x0 = max(spine_x, min(top_x_lead, crease_x) - leaf_w // 2 - 12)
        sh_x1 = min(ox + base_right_x, max(bot_x_hinge, crease_x) + leaf_w // 2 + 12)
        if sh_x1 > sh_x0 + 8:
            sh_l = Image.new("RGBA", (sh_x1 - sh_x0, pad_h + leaf_lift + 8), (0, 0, 0, 0))
            dr_sl = ImageDraw.Draw(sh_l)
            mid_sh_x = sh_l.width * 0.50
            for sxi in range(sh_l.width):
                dist_u = (sxi - mid_sh_x) / float(max(10, leaf_w * 0.85))
                a_sh = int(round(14 * math.exp(-(dist_u * dist_u))))
                dr_sl.line([(sxi, 3), (sxi, sh_l.height - 3)], fill=(22, 16, 10, a_sh))
            canvas.alpha_composite(sh_l, dest=(sh_x0, py_c - leaf_lift // 2 - 2))

        # Feathered translucent motion-blurred paper edge hiding the split_x seam cleanly (no hard roll/wand!)
        p_x0 = max(spine_x - 4, top_x_lead - leaf_w // 2 - 14)
        p_x1 = min(ox + base_right_x + 4, bot_x_hinge + leaf_w // 2 + 14)
        if p_x1 > p_x0 + 8:
            pw_box = p_x1 - p_x0
            ph_box = pad_h + leaf_lift + 10
            leaf_im = Image.new("RGBA", (pw_box, ph_box), (0, 0, 0, 0))
            dr_lf = ImageDraw.Draw(leaf_im)
            n_strip = 16
            for si in range(n_strip):
                u0 = si / float(n_strip)
                u1 = (si + 1) / float(n_strip)
                lx_top0 = (top_x_lead - p_x0) + (u0 - 0.5) * leaf_w
                lx_top1 = (top_x_lead - p_x0) + (u1 - 0.5) * leaf_w
                lx_bot0 = (bot_x_hinge - p_x0) + (u0 - 0.5) * (leaf_w * 0.92)
                lx_bot1 = (bot_x_hinge - p_x0) + (u1 - 0.5) * (leaf_w * 0.92)
                yt0 = 4.0 + leaf_lift * (1.0 - math.sin(u0 * math.pi)) * 0.25
                yt1 = 4.0 + leaf_lift * (1.0 - math.sin(u1 * math.pi)) * 0.25
                yb0 = yt0 + pad_h
                yb1 = yt1 + pad_h
                um = (u0 + u1) * 0.5
                # Smooth bell-curve feather peaking softly at 138 alpha — looks like natural fast paper motion blur
                edge_a = int(round(138.0 * (math.sin(math.pi * um) ** 1.15)))
                dr_lf.polygon(
                    [(lx_top0, yt0), (lx_top1, yt1), (lx_bot1, yb1), (lx_bot0, yb0)],
                    fill=(250, 249, 245, max(0, min(145, edge_a))),
                )
            leaf_im = leaf_im.filter(ImageFilter.GaussianBlur(radius=6.2))
            canvas.alpha_composite(leaf_im, dest=(p_x0, py_c - leaf_lift - 2))
    elif flip_phase > 0.15:
        whip_w = max(36, int(round(pad_w * 0.42)))
        whip_band = Image.new("RGBA", (whip_w, pad_h + 24), (0, 0, 0, 0))
        w_grad = np.linspace(12, 82, whip_w, dtype=np.float32)[None, :]
        v_env = np.sin(math.pi * np.linspace(0.0, 1.0, pad_h + 24, dtype=np.float32))[:, None]
        w_alpha = np.clip(w_grad * (0.45 + 0.55 * v_env), 0, 96).astype(np.uint8)
        whip_rgb_layer = np.full((pad_h + 24, whip_w, 3), np.array([253, 251, 247], dtype=np.uint8), dtype=np.uint8)
        whip_band = Image.fromarray(np.dstack([whip_rgb_layer, w_alpha]), mode="RGBA").filter(ImageFilter.GaussianBlur(radius=7.0))
        wx_dest = spine_x + int(round(pad_w * (1.0 - min(0.85, flip_phase * 1.15))))
        canvas.alpha_composite(whip_band, dest=(max(spine_x, min(ox + base_right_x - whip_w, wx_dest)), py_c - 12))

    # 7. Front Thumb Layer WITH Soft Skin-to-Paper Contact Shadow Underneath Right Thumb!
    if hands_pack:
        lf = hands_pack.get("left_front")
        if lf is not None and l_dest is not None and (not has_left_wing):
            canvas.alpha_composite(lf, dest=l_dest)
        rf = hands_pack.get("right_front")
        if rf is not None and r_dest is not None and hand_enter > 0.02:
            # Soft ambient occlusion shadow strictly under thumb tip pressing right bevel/margin
            rf_sh = Image.new("RGBA", rf.size, (20, 14, 8, 120))
            rf_sh.putalpha(rf.split()[-1].point(lambda p_a: int(p_a * 0.34)))
            rf_sh = rf_sh.filter(ImageFilter.GaussianBlur(radius=6))
            # Clip shadow cleanly inside book deck bounds so wood doesn't darken weirdly
            sh_clip = Image.new("RGBA", rf.size, (0, 0, 0, 0))
            clip_x_max = max(0, (ox + base_right_x + right_thick) - (r_dest[0] - 5))
            if clip_x_max > 4:
                sh_clip.paste(rf_sh.crop((0, 0, min(rf.width, clip_x_max), rf.height)), (0, 0))
                canvas.alpha_composite(sh_clip, dest=(r_dest[0] - 5, r_dest[1] + 7))
            canvas.alpha_composite(rf, dest=r_dest)

    if show_clip and (not has_left_wing):
        _draw_binder_clip(canvas, ox + base_spine_x, py_c + int(pad_h * 0.72), scale=base_pad_w / 640.0)

    if canvas_pad > 0 or transparent_bg or not apply_handheld_motion:
        return canvas if (transparent_bg or canvas_pad > 0) else canvas.convert("RGB")

    # 8. Subtle Unified Handheld Camera Breathing & Natural 1.5° Perspective Feel (book + hands move as ONE!)
    roll_scale = 1.0 if cam_time_sec <= 0.0 else float(np.clip(cam_time_sec / 1.15, 0.0, 1.0))
    roll_deg = (-1.15 + 0.55 * math.sin(cam_time_sec * 1.45) + (0.28 if is_flipping else 0.0)) * roll_scale
    dx_cam = 4.2 * math.sin(cam_time_sec * 1.15 + 0.4) * roll_scale
    dy_cam = 4.5 * math.cos(cam_time_sec * 1.65) * roll_scale
    # Smoothly crop slightly inside (~2.8%) and apply micro-rotation around canvas center using border-safe resize
    m_px = max(14, int(round(total_w * 0.026)))
    rotated = canvas.rotate(roll_deg, resample=Image.Resampling.BILINEAR)
    crop_box = (
        max(0, min(m_px * 2, int(round(m_px + dx_cam)))),
        max(0, min(m_px * 2, int(round(m_px + dy_cam)))),
    )
    final_im = rotated.crop((crop_box[0], crop_box[1], total_w - m_px * 2 + crop_box[0], total_h - m_px * 2 + crop_box[1])).resize(
        (total_w, total_h), Image.Resampling.BILINEAR
    )
    return final_im.convert("RGB")


def _stream_thumb_flip_intro(
    proc_stdin,
    cover_art_rgb: np.ndarray,
    first_flip_rgb: np.ndarray,
    backdrop_pil: Image.Image,
    hands_pack: Dict[str, Optional[Image.Image]],
    cover_text: str,
    total_w: int,
    total_h: int,
    fps: int,
    pad_shape: str = "wide_horizontal",
) -> float:
    """Streams a realistic 1.85s Desk Book (Alone) -> Left Hand Reach & Grip -> 3D Lift -> Right Grip + Human Pause:
      - Phase A (0.00 - 0.34s): Closed binder-clipped book rests ALONE on wood desk (ZERO hands on screen!).
      - Phase B (0.34 - 0.82s): Left hand enters cleanly from off-screen left, reaches spine, and settles grip (`0.08s` beat).
      - Phase C (0.82 - 1.36s): Left hand lifts book UP off wood (`+108px -> 0`), tilting `+5.8° -> -1.15°` as shadow softens below.
      - Phase D (1.22 - 1.54s): Right thumb sweeps in from bottom-right onto bevel and gently flexes the deck.
      - Phase E (1.54 - 1.85s): Natural ~0.31s human steady hold before page #1 flips.
    """
    intro_frames = max(24, int(round(1.85 * fps)))
    is_portrait_canvas = total_h >= total_w * 1.1
    if pad_shape == "wide_horizontal":
        base_pad_w = int(round(total_w * (0.685 if is_portrait_canvas else 0.48)))
        pad_h = int(round(base_pad_w * 0.74))
        base_spine_x = int(round(total_w * (0.16 if is_portrait_canvas else 0.26)))
    else:
        base_pad_w = int(round(total_w * (0.575 if is_portrait_canvas else 0.39)))
        pad_h = int(round(total_h * (0.54 if is_portrait_canvas else 0.73)))
        base_spine_x = int(round(total_w * (0.25 if is_portrait_canvas else 0.32)))
    base_right_x = base_spine_x + base_pad_w
    py = int(round((total_h - pad_h) * (0.45 if is_portrait_canvas else 0.46)))
    book_cx = (base_spine_x + base_right_x) * 0.5
    book_cy = py + pad_h * 0.5

    m_px = max(14, int(round(total_w * 0.026)))
    target_end_scale = total_w / float(max(1, total_w - 2 * m_px))
    intro_sec = intro_frames / float(fps)
    end_roll_deg = -1.15 + 0.55 * math.sin(intro_sec * 1.45)
    end_dx_cam = -4.2 * math.sin(intro_sec * 1.15 + 0.4) * target_end_scale
    end_dy_cam = -4.5 * math.cos(intro_sec * 1.65) * target_end_scale
    pad = 220

    # Extend left forearm downward-left along its natural angle so rotating +6.2° never reveals a chopped bottom wrist tip
    intro_hands = dict(hands_pack)
    lb_orig = hands_pack.get("left_back")
    if lb_orig is not None:
        lb_arr = np.asarray(lb_orig.convert("RGBA"))
        lh_h, lh_w, _ = lb_arr.shape
        extra_h = 280
        ext_arr = np.zeros((lh_h + extra_h, lh_w, 4), dtype=np.uint8)
        ext_arr[:lh_h] = lb_arr
        # Estimate forearm horizontal slope (dx per px down) from lower 120 rows
        row_a = np.where(lb_arr[max(0, lh_h - 120), :, 3] > 25)[0]
        row_b = np.where(lb_arr[lh_h - 6, :, 3] > 25)[0]
        slope_dx = ((float(row_b.mean()) - float(row_a.mean())) / 114.0) if (len(row_a) and len(row_b)) else -0.58
        base_row = np.median(lb_arr[max(0, lh_h - 14) : lh_h - 4], axis=0).astype(np.uint8)
        for ey in range(extra_h):
            src_row = base_row
            shift_x = int(round((ey + 4) * slope_dx))
            if shift_x < 0:
                valid = lh_w + shift_x
                if valid > 0:
                    ext_arr[lh_h + ey, :valid] = src_row[-shift_x:]
            elif shift_x > 0:
                valid = lh_w - shift_x
                if valid > 0:
                    ext_arr[lh_h + ey, shift_x:] = src_row[:valid]
            else:
                ext_arr[lh_h + ey] = src_row
        intro_hands["left_back"] = Image.fromarray(ext_arr, mode="RGBA")

    for f in range(intro_frames):
        u = f / float(max(1, intro_frames - 1))
        # Phase A (u < 0.18): NO hands on screen — book sits alone on wood planks
        # Phase B (0.18 <= u < 0.40): Left hand reaches smoothly from off-screen (-320, +165) to grip spine
        if u < 0.18:
            left_visible = False
            lh_off = (-320, 165)
        elif u < 0.40:
            left_visible = True
            lu_in = (u - 0.18) / 0.22
            hu = 1.0 - (1.0 - lu_in) ** 2.3
            lh_off = (int(round((1.0 - hu) * -320)), int(round((1.0 - hu) * 165)))
        else:
            left_visible = True
            lh_off = (0, 0)

        # Phase C (0.44 <= u <= 0.74): Left hand lifts book off desk after brief grip contact settle
        if u < 0.44:
            lz = 0.0
        else:
            lu = min(1.0, (u - 0.44) / 0.30)
            lz = 1.0 - (1.0 - lu) ** 2.4

        # Phase D (0.66 <= u <= 0.83): Right thumb enters from bottom-right onto bevel edge
        if u < 0.66:
            right_enter = 0.0
            rh_off = (260, 125)
        else:
            ru = min(1.0, (u - 0.66) / 0.17)
            rease = 1.0 - (1.0 - ru) ** 2.2
            right_enter = min(1.0, ru * 1.35)
            rh_off = (int(round((1.0 - rease) * 260)), int(round((1.0 - rease) * 125)))

        # Phase E (0.83 < u <= 1.00): ~0.31s calm human steady hold with flexed cover before Flip #1
        bend_frac = float(np.clip((u - 0.72) / 0.14, 0.0, 1.0)) ** 1.25

        # Pose parameters interpolating cleanly from lower desk rest -> continuous handoff to Frame 0 of flipping
        dx_pos = (1.0 - lz) * 16.0 + lz * end_dx_cam
        dy_pos = (1.0 - lz) * 108.0 + lz * end_dy_cam
        tilt_deg = (1.0 - lz) * 5.8 + lz * end_roll_deg
        top_pinch = 0.938 + 0.062 * lz  # Table perspective: top edge slightly narrower while flat on desk
        scale_now = 0.91 + (target_end_scale - 0.91) * lz

        # 1. Dynamic Tabletop Shadow directly on locked wood planks (tight when touching wood, soft/offset when lifted!)
        bg_frame = backdrop_pil.copy().convert("RGBA")
        sh_blur = int(round(4 + 13 * lz))
        sh_alpha = int(round(178 - 46 * lz))
        sh_dx = int(round(4 * (1.0 - lz) - 22 * lz))
        sh_dy = int(round(5 * (1.0 - lz) + 24 * lz))
        right_thick = int(round(68.0 * (0.85 + 0.15 * bend_frac)))
        sh_base_w = int(round((base_pad_w + right_thick) * (0.91 + 0.10 * lz))) + 64
        sh_base_h = int(round(pad_h * (0.91 + 0.10 * lz))) + 64
        sh_box = Image.new("RGBA", (sh_base_w, sh_base_h), (0, 0, 0, 0))
        ImageDraw.Draw(sh_box).rounded_rectangle(
            (32, 32, sh_base_w - 32, sh_base_h - 32), radius=12, fill=(18, 12, 7, sh_alpha)
        )
        sh_box = sh_box.filter(ImageFilter.GaussianBlur(radius=sh_blur))
        sh_rot = sh_box.rotate(tilt_deg, resample=Image.Resampling.BILINEAR, expand=True)
        sx_center = int(round(book_cx + dx_pos + sh_dx))
        sy_center = int(round(book_cy + dy_pos + sh_dy))
        bg_frame.alpha_composite(
            sh_rot,
            dest=(sx_center - sh_rot.width // 2, sy_center - sh_rot.height // 2),
        )

        # 2. Compose padded foreground unit (left hand + book + clip + right hand) with ZERO shadow baked inside
        fg_padded = _compose_thumb_flip_frame(
            backdrop_pil=backdrop_pil,
            art_rgb=cover_art_rgb,
            next_art_rgb=first_flip_rgb,
            is_flipping=False,
            total_w=total_w,
            total_h=total_h,
            progress=0.02,
            page_text=cover_text,
            hands_pack={
                "left_back": intro_hands.get("left_back") if left_visible else None,
                "left_front": intro_hands.get("left_front") if left_visible else None,
                "right_back": intro_hands.get("right_back") if right_enter > 0.02 else None,
                "right_front": intro_hands.get("right_front") if right_enter > 0.02 else None,
            },
            hand_enter=1.0 if right_enter > 0.02 else 0.0,
            bend_frac=bend_frac,
            show_clip=True,
            flip_phase=0.0,
            card_seed=5,
            transparent_bg=True,
            pad_shape=pad_shape,
            skip_shadow=True,
            canvas_pad=pad,
            left_hand_offset=lh_off,
            right_hand_offset=rh_off,
        )

        # 3. Rigid Planar Projective Transform around book center (tilt + table perspective pinch + upward lift)
        rad = math.radians(-tilt_deg)
        cos_a, sin_a = math.cos(rad), math.sin(rad)
        half_w = (base_pad_w + right_thick) * 0.5
        half_h = pad_h * 0.5
        src_cx = pad + book_cx
        src_cy = pad + book_cy
        src_quad = [
            (src_cx - half_w, src_cy - half_h),
            (src_cx + half_w, src_cy - half_h),
            (src_cx + half_w, src_cy + half_h),
            (src_cx - half_w, src_cy + half_h),
        ]
        # Top corners pinch inward slightly when resting flat on table; straighten at camera
        local_dst = [
            (-half_w * top_pinch * scale_now, -half_h * (0.94 + 0.06 * lz) * scale_now),
            (half_w * top_pinch * scale_now, -half_h * (0.94 + 0.06 * lz) * scale_now),
            (half_w * scale_now, half_h * scale_now),
            (-half_w * scale_now, half_h * scale_now),
        ]
        dst_quad = []
        for lx_p, ly_p in local_dst:
            rx_p = lx_p * cos_a - ly_p * sin_a + book_cx + dx_pos
            ry_p = lx_p * sin_a + ly_p * cos_a + book_cy + dy_pos
            dst_quad.append((rx_p, ry_p))

        coeffs = _perspective_coeffs(dst_quad, src_quad)
        lifted_fg = fg_padded.transform(
            (total_w, total_h),
            Image.Transform.PERSPECTIVE,
            coeffs,
            resample=Image.Resampling.BILINEAR,
        )
        bg_frame.alpha_composite(lifted_fg, dest=(0, 0))
        proc_stdin.write(bg_frame.convert("RGB").tobytes())

    return intro_sec


def _perspective_coeffs(
    dst_pts: List[Tuple[float, float]],
    src_pts: List[Tuple[float, float]],
) -> Tuple[float, ...]:
    """Computes PIL Image.Transform.PERSPECTIVE 8-tuple mapping dst quad -> src quad."""
    matrix = []
    for (x, y), (X, Y) in zip(dst_pts, src_pts):
        matrix.append([x, y, 1.0, 0.0, 0.0, 0.0, -X * x, -X * y])
        matrix.append([0.0, 0.0, 0.0, x, y, 1.0, -Y * x, -Y * y])
    a_mat = np.array(matrix, dtype=np.float64)
    b_vec = np.array([val for pair in src_pts for val in pair], dtype=np.float64)
    return tuple(float(v) for v in np.linalg.solve(a_mat, b_vec))


def _load_hand_sprite(filename: str, target_width: int) -> Tuple[Optional[Image.Image], float, float]:
    """Loads a transparent hand PNG sprite + its normalized (tip_x, tip_y) anchor."""
    hp = os.path.join(HANDS_DIR, filename)
    if not os.path.exists(hp):
        return None, 0.1, 0.85
    im = Image.open(hp).convert("RGBA")
    hh = max(40, int(round(target_width * im.height / max(1, im.width))))
    im = im.resize((target_width, hh), Image.Resampling.LANCZOS)
    ax, ay = 0.1, 0.85
    ap = os.path.join(HANDS_DIR, os.path.splitext(filename)[0] + ".anchor")
    if os.path.exists(ap):
        try:
            parts = open(ap).read().strip().split(",")
            ax, ay = float(parts[0]), float(parts[1])
        except Exception:
            pass
    return im, ax, ay


def _stream_scatter_cards(
    proc_stdin,
    cards_art: List[np.ndarray],
    font_sm: ImageFont.ImageFont,
    total_w: int,
    total_h: int,
    fps: int,
    dur_sec: float,
) -> float:
    """Streams dense messy/clumsy playing-card spread zoom-in (shared pre-scene)."""
    n_cards = len(cards_art)
    rng_sc = np.random.default_rng(77)
    sc_w, sc_h = int(total_w * 1.18), int(total_h * 1.18)
    scatter_bg = Image.fromarray(_render_desk_backdrop(sc_w, sc_h, warm_wood=False), mode="RGB").convert("RGBA")
    cw_s, ch_s = int(sc_w * 0.29), int(sc_h * 0.31)
    n_scatter = 48
    for k in range(n_scatter):
        # Cycle through ALL available dance poses so neighboring cards always differ (zero stuck pose #1!)
        s_idx = (k + (k // max(1, n_cards))) % n_cards
        card_s = _compose_single_paper_card(cards_art[s_idx], k, cw_s, ch_s, font_sm, seed=300 + k, num_pos="top_left", center_short=True)
        ang_s = float(rng_sc.uniform(-46.0, 46.0))
        if k >= n_scatter - 3:
            cx_s = sc_w // 2 + int(rng_sc.uniform(-55, 55))
            cy_s = sc_h // 2 + int(rng_sc.uniform(-65, 65))
            ang_s = float(rng_sc.uniform(-8.0, 8.0))
        else:
            cx_s = int(rng_sc.uniform(sc_w * 0.06, sc_w * 0.94))
            cy_s = int(rng_sc.uniform(sc_h * 0.06, sc_h * 0.94))
        sh_s = Image.new("RGBA", (cw_s + 28, ch_s + 28), (0, 0, 0, 0))
        ImageDraw.Draw(sh_s).rounded_rectangle((14, 14, 14 + cw_s, 14 + ch_s), radius=5, fill=(20, 16, 12, 118))
        sh_rot = sh_s.filter(ImageFilter.GaussianBlur(radius=8)).rotate(ang_s, expand=True, resample=Image.Resampling.BILINEAR)
        c_rot = card_s.convert("RGBA").rotate(ang_s, expand=True, resample=Image.Resampling.BICUBIC)
        scatter_bg.alpha_composite(sh_rot, dest=(cx_s - sh_rot.width // 2 + 6, cy_s - sh_rot.height // 2 + 8))
        scatter_bg.alpha_composite(c_rot, dest=(cx_s - c_rot.width // 2, cy_s - c_rot.height // 2))

    frames = max(8, int(round(dur_sec * fps)))
    sc_rgb = scatter_bg.convert("RGB")
    for f in range(frames):
        u = f / max(1.0, frames - 1.0)
        scale = 0.96 - 0.20 * u
        cw_c = int(total_w * scale)
        ch_c = int(total_h * scale)
        ox = int((sc_w - cw_c) * (0.42 + 0.16 * u))
        oy = int((sc_h - ch_c) * (0.44 + 0.12 * u))
        crop = sc_rgb.crop((ox, oy, ox + cw_c, oy + ch_c)).resize((total_w, total_h), Image.Resampling.BILINEAR)
        proc_stdin.write(crop.tobytes())
    return frames / float(fps)


def _warp_card_to_oblique_quad(
    card_rgba: Image.Image,
    out_w: int,
    out_h: int,
    center_xy: Tuple[float, float],
    half_u: Tuple[float, float],
    half_v: Tuple[float, float],
    persp_squash: float = 0.88,
) -> Image.Image:
    """Projects a flat card onto an oblique side-view tabletop plane using exact basis vectors."""
    cw, ch = card_rgba.size
    cx, cy = center_xy
    ux, uy = half_u
    vx, vy = half_v
    # Slight perspective convergence on far-edge corners (`persp_squash` < 1.0)
    dst_quad = [
        (cx - ux * persp_squash - vx, cy - uy * persp_squash - vy),  # Top-Left (far left)
        (cx + ux * persp_squash - vx, cy + uy * persp_squash - vy),  # Top-Right (far right)
        (cx + ux + vx, cy + uy + vy),                                # Bottom-Right (near right)
        (cx - ux + vx, cy - uy + vy),                                # Bottom-Left (near left)
    ]
    src_quad = [(0.0, 0.0), (float(cw), 0.0), (float(cw), float(ch)), (0.0, float(ch))]
    coeffs = _perspective_coeffs(dst_quad, src_quad)
    return card_rgba.transform((out_w, out_h), Image.Transform.PERSPECTIVE, coeffs, resample=Image.Resampling.BICUBIC)


def _stream_sideview_tabletop(
    proc_stdin,
    cards_art: List[np.ndarray],
    font_sm: ImageFont.ImageFont,
    total_w: int,
    total_h: int,
    fps: int,
    dur_sec: float,
    cards_alpha: Optional[List[np.ndarray]] = None,
    uniform_canvas: bool = True,
) -> float:
    """Low oblique side-view close-up matching user tabletop reference (`4-6` sets):
      - Supports both rectangular `desk_cards` AND die-cut `cutout_puppets` (`cards_alpha` provided)
      - 2 thick 50-card stacked rear decks + 4 diagonally laid foreground/midground sets on warm oak
      - Natural shallow DOF lens blur keeping center hero set razor-sharp
    """
    n_cards = len(cards_art)
    is_cutout_mode = cards_alpha is not None and len(cards_alpha) == n_cards
    pw_out, ph_out = int(total_w * 1.12), int(total_h * 1.12)

    table_arr = _render_desk_backdrop(pw_out, ph_out, warm_wood=True).astype(np.float32)
    yy_t = np.linspace(0.0, 1.0, ph_out, dtype=np.float32)[:, None]
    room_dark = np.clip((0.14 - yy_t) / 0.14, 0.0, 1.0)[:, :, None]
    table_arr = table_arr * (1.0 - room_dark * 0.72) + np.array([28.0, 22.0, 18.0], dtype=np.float32) * (room_dark * 0.72)
    canvas = Image.fromarray(np.clip(table_arr, 0, 255).astype(np.uint8), mode="RGB").convert("RGBA")

    p_cw, p_ch = 360, 520
    sets = [
        (0.28, 0.30, 34, 0.78, 1 % n_cards, -0.05),   # Set 1: Rear-Left thick 50-card deck
        (0.73, 0.31, 34, 0.78, 2 % n_cards, 0.04),    # Set 2: Rear-Right thick 50-card deck
        (0.16, 0.44, 5,  0.86, 3 % n_cards, -0.03),   # Set 3: Mid-Left set
        (0.51, 0.51, 6,  1.00, 0,           -0.02),   # Set 4: Center-Hero set (RAZOR SHARP focal point!)
        (0.84, 0.49, 5,  0.90, 4 % n_cards, 0.03),    # Set 5: Mid-Right set
        (0.57, 0.72, 6,  1.12, 5 % n_cards, -0.01),   # Set 6: Foreground-bottom bokeh set
    ]

    for idx_s, (cxf, cyf, stack_px, sc_s, pose_i, tilt) in enumerate(sets):
        cx = pw_out * cxf
        cy = ph_out * cyf
        u_len = pw_out * (0.205 if is_cutout_mode else 0.19) * sc_s
        v_len = pw_out * (0.145 if is_cutout_mode else 0.088) * sc_s
        hu = (u_len, u_len * (-0.06 + tilt))
        hv = (v_len * 0.36, v_len)

        if is_cutout_mode and cards_alpha is not None:
            card_p = _build_cutout_puppet_rgba(
                cards_art[pose_i],
                cards_alpha[pose_i],
                pose_i,
                target_w=p_cw,
                target_h=p_ch,
                font_num=font_sm,
                uniform_canvas=uniform_canvas,
            )
            # Keep cutouts naturally upright-angled on oak tabletop (NOT rotated 90° flat sideways!)
            ang_c = float((idx_s - 2.5) * 6.5)
            card_side = card_p.rotate(ang_c, expand=True, resample=Image.Resampling.BICUBIC)
            a_ch = card_side.split()[-1]
            sh_card = Image.new("RGBA", card_side.size, (26, 16, 8, 125))
            sh_card.putalpha(a_ch.point(lambda p: int(p * 0.48)))
            sh_warp = _warp_card_to_oblique_quad(
                sh_card, pw_out, ph_out, (cx + 8, cy + stack_px + 10), hu, hv, persp_squash=0.84
            ).filter(ImageFilter.GaussianBlur(radius=7))
            canvas.alpha_composite(sh_warp)

            n_layers = max(1, min(18, stack_px // 2))
            for ly in range(n_layers):
                t_frac = ly / float(max(1, n_layers))
                off_y = stack_px * (1.0 - t_frac)
                tone = max(165, min(244, int(178 + (ly % 3) * 14 + t_frac * 38)))
                slab = Image.new("RGBA", card_side.size, (tone, tone - 3, tone - 7, 255))
                slab.putalpha(a_ch)
                slab_w = _warp_card_to_oblique_quad(slab, pw_out, ph_out, (cx, cy + off_y), hu, hv, persp_squash=0.84)
                canvas.alpha_composite(slab_w)

            top_w = _warp_card_to_oblique_quad(card_side, pw_out, ph_out, (cx, cy), hu, hv, persp_squash=0.84)
            canvas.alpha_composite(top_w)
            continue

        card_p = _compose_single_paper_card(cards_art[pose_i], pose_i, p_cw, p_ch, font_sm, seed=520 + idx_s)
        card_side = card_p.convert("RGBA").rotate(90, expand=True)

        sh_card = Image.new("RGBA", card_side.size, (26, 16, 8, 125))
        sh_warp = _warp_card_to_oblique_quad(
            sh_card, pw_out, ph_out, (cx + 8, cy + stack_px + 10), hu, hv, persp_squash=0.86
        ).filter(ImageFilter.GaussianBlur(radius=9))
        canvas.alpha_composite(sh_warp)

        n_layers = max(1, min(18, stack_px // 2))
        for ly in range(n_layers):
            t_frac = ly / float(max(1, n_layers))
            off_y = stack_px * (1.0 - t_frac)
            tone = int(178 + (ly % 3) * 14 + t_frac * 38)
            tone = max(165, min(244, tone))
            slab = Image.new("RGBA", card_side.size, (tone, tone - 3, tone - 7, 255))
            ImageDraw.Draw(slab).rectangle((0, 0, card_side.width - 1, card_side.height - 1), outline=(138, 132, 124, 255), width=2)
            slab_w = _warp_card_to_oblique_quad(slab, pw_out, ph_out, (cx, cy + off_y), hu, hv, persp_squash=0.86)
            canvas.alpha_composite(slab_w)

        top_w = _warp_card_to_oblique_quad(card_side, pw_out, ph_out, (cx, cy), hu, hv, persp_squash=0.86)
        canvas.alpha_composite(top_w)

    sharp_rgb = canvas.convert("RGB")
    blur_mid = sharp_rgb.filter(ImageFilter.GaussianBlur(radius=3.8 if is_cutout_mode else 7.5))
    blur_far = sharp_rgb.filter(ImageFilter.GaussianBlur(radius=8.5 if is_cutout_mode else 17.0))

    # Realistic DSLR lens focal plane centered cleanly at Set 4 (`y ~ 0.51`)
    yp = np.linspace(0.0, 1.0, ph_out, dtype=np.float32)[:, None]
    dist_f = np.abs(yp - 0.51)
    w_mid = np.clip((dist_f - (0.14 if is_cutout_mode else 0.08)) / 0.16, 0.0, 1.0)[:, :, None]
    w_far = np.clip((dist_f - (0.30 if is_cutout_mode else 0.24)) / 0.22, 0.0, 1.0)[:, :, None]
    s_arr = np.asarray(sharp_rgb, dtype=np.float32)
    m_arr = np.asarray(blur_mid, dtype=np.float32)
    f_arr = np.asarray(blur_far, dtype=np.float32)
    blended = s_arr * (1.0 - w_mid) + m_arr * w_mid
    blended = blended * (1.0 - w_far) + f_arr * w_far
    dof_table = Image.fromarray(np.clip(blended, 0, 255).astype(np.uint8), mode="RGB")

    frames = max(10, int(round(dur_sec * fps)))
    for f in range(frames):
        u = f / max(1.0, frames - 1.0)
        # Subtle slow cinema lens push-in centered on the sharp oblique hero card
        scale = 0.94 - 0.10 * u
        cw_t = int(total_w * scale)
        ch_t = int(total_h * scale)
        ox = int((pw_out - cw_t) * (0.48 + 0.04 * u))
        oy = int((ph_out - ch_t) * (0.42 + 0.10 * u))
        crop = dof_table.crop((ox, oy, ox + cw_t, oy + ch_t)).resize((total_w, total_h), Image.Resampling.BILINEAR)
        proc_stdin.write(crop.tobytes())
    return frames / float(fps)


def _stream_desk_intro(
    proc_stdin,
    cards_art: List[np.ndarray],
    card1_raw: np.ndarray,
    card1_mask: Optional[np.ndarray],
    backdrop_with_brackets: Image.Image,
    font_num: ImageFont.ImageFont,
    total_w: int,
    total_h: int,
    fps: int,
    n_cards: int,
    is_clean_sheet: bool = False,
) -> float:
    """3-stage cinematic desk intro:
      A (1.5s): Card #1 contour-stroke ink draw -> marker color bloom inside fixed L-brackets
      B (1.2s): Clumsy scattered playing-card spread
      C (1.6s): Low oblique side-view 3D oak tabletop with 5 thick 50-card sets & shallow DOF
    """
    c1_art = cards_art[0]
    blank_paper = np.full(c1_art.shape, np.array(BASE_PAPER_RGB, dtype=np.uint8), dtype=np.uint8)
    ink_only_art = _stylize_to_card_art(card1_raw, "pencil_ink", card1_mask, is_clean_sheet=is_clean_sheet)

    blank_card = _compose_desk_card_frame(backdrop_with_brackets, blank_paper, 0, total_w, total_h, font_num, seed=1)
    ink_card = _compose_desk_card_frame(backdrop_with_brackets, ink_only_art, 0, total_w, total_h, font_num, seed=1)
    color_card = _compose_desk_card_frame(backdrop_with_brackets, c1_art, 0, total_w, total_h, font_num, seed=1)

    pencil_pil = None
    for p_name in ("feather_pen.png", "hand_tan.png"):
        hp = os.path.join(HANDS_DIR, p_name)
        if os.path.exists(hp):
            pencil_pil = Image.open(hp).convert("RGBA")
            pw = max(140, int(total_w * 0.32))
            pencil_pil = pencil_pil.resize((pw, int(pw * pencil_pil.height / max(1, pencil_pil.width))), Image.Resampling.LANCZOS)
            break

    b_arr = np.asarray(blank_card, dtype=np.float32)
    i_arr = np.asarray(ink_card, dtype=np.float32)
    c_arr = np.asarray(color_card, dtype=np.float32)
    ink_diff = np.clip(np.abs(b_arr - i_arr).max(axis=2) / 110.0, 0.0, 1.0)
    yy, xx = np.mgrid[0:total_h, 0:total_w]

    pill_font = _load_card_font(24)
    pill_text = f"CARD 1 / {n_cards}"
    tmp_dr = ImageDraw.Draw(blank_card)
    pb = tmp_dr.textbbox((0, 0), pill_text, font=pill_font)
    ptw, pth = pb[2] - pb[0], pb[3] - pb[1]
    pill_w = max(210, ptw + 52)
    pill_h = max(48, pth + 24)
    px0 = (total_w - pill_w) // 2
    py0 = 54

    intro_a_frames = int(round(1.5 * fps))
    for f in range(intro_a_frames):
        u = f / max(1.0, intro_a_frames - 1.0)
        if u < 0.58:
            lu = u / 0.58
            y_cut = total_h * (0.14 + 0.72 * lu)
            prog = np.clip((y_cut - yy) / 56.0, 0.0, 1.0)
            wave = np.sin(xx * 0.025 + lu * 8.0) * 0.14
            m = np.clip(prog * 1.15 - (1.0 - ink_diff) * 0.25 + wave * prog, 0.0, 1.0)[:, :, None]
            comp = np.clip(b_arr * (1.0 - m) + i_arr * m, 0, 255).astype(np.uint8)
            nx = int(total_w * 0.50 + math.sin(lu * 20.0) * total_w * 0.15)
            ny = int(y_cut)
        else:
            cu = (u - 0.58) / 0.42
            y_cut = total_h * (0.14 + 0.76 * min(1.0, cu * 1.12))
            m = np.clip((y_cut - yy) / 68.0, 0.0, 1.0)[:, :, None]
            comp = np.clip(i_arr * (1.0 - m) + c_arr * m, 0, 255).astype(np.uint8)
            nx = int(total_w * 0.50 + math.cos(cu * 15.0) * total_w * 0.13)
            ny = int(y_cut)

        frame = Image.fromarray(comp, mode="RGB").convert("RGBA")
        if pencil_pil is not None and u < 0.90:
            frame.alpha_composite(pencil_pil, dest=(nx - pencil_pil.width // 6, ny - pencil_pil.height + 24))
        dr = ImageDraw.Draw(frame)
        dr.rounded_rectangle((px0, py0, px0 + pill_w, py0 + pill_h), radius=24, fill=(15, 23, 42, 210))
        dr.text((px0 + (pill_w - ptw) // 2, py0 + (pill_h - pth) // 2 - 2), pill_text, fill=(255, 255, 255, 255), font=pill_font)
        proc_stdin.write(frame.convert("RGB").tobytes())

    dur_a = intro_a_frames / float(fps)
    font_sm = _load_card_font(20)
    dur_b = _stream_scatter_cards(proc_stdin, cards_art, font_sm, total_w, total_h, fps, dur_sec=1.2)
    dur_c = _stream_sideview_tabletop(proc_stdin, cards_art, font_sm, total_w, total_h, fps, dur_sec=1.6)
    return dur_a + dur_b + dur_c


def _stream_cutout_cascade_showcase(
    proc_stdin,
    cards_art: List[np.ndarray],
    cards_alpha: List[np.ndarray],
    font_sm: ImageFont.ImageFont,
    total_w: int,
    total_h: int,
    fps: int,
    dur_sec: float,
    uniform_canvas: bool = True,
) -> float:
    """Streams Image-4 style overlapping ribbon/cascade of ~56 real cut-out puppets on bright white studio paper
    (no giant front thumbs), panning smoothly down from Card #N -> Card #1 to prove every frame was cut out.
    """
    n_cards = len(cards_art)
    n_show = min(58, max(24, n_cards))
    pan_w = total_w
    step_y = 32
    pan_h = max(int(total_h * 1.45), 440 + n_show * step_y + 240)

    # Clean matte white studio paper table with gentle overhead softbox falloff & fine grain
    yy, xx = np.mgrid[0:pan_h, 0:pan_w].astype(np.float32)
    nx = (xx / max(1.0, pan_w)) - 0.5
    spot = np.clip(1.02 - (nx ** 2) * 0.24, 0.90, 1.02)
    rng_c = np.random.default_rng(143)
    grain = rng_c.normal(0.0, 1.4, size=(pan_h, pan_w, 1)).astype(np.float32)
    bg_arr = np.clip(np.full((pan_h, pan_w, 3), 241.0, dtype=np.float32) * spot[:, :, None] + grain, 215, 250).astype(np.uint8)
    cascade_canvas = Image.fromarray(bg_arr, mode="RGB").convert("RGBA")

    # Build small clean cutout puppets in parallel across CPU workers
    sample_indices = [int(round((1.0 - (k / float(max(1, n_show - 1)))) * (n_cards - 1))) for k in range(n_show)]
    cpu_workers = min(6, max(2, os.cpu_count() or 4))

    def _build_casc(item: Tuple[int, int]) -> Tuple[int, Image.Image]:
        k_pos, ci = item
        pup_c = _build_cutout_puppet_rgba(
            cards_art[ci],
            cards_alpha[ci],
            ci,
            target_w=int(total_w * 0.42),
            target_h=int(total_h * 0.34),
            font_num=font_sm,
            uniform_canvas=uniform_canvas,
            fixed_tab_w=int(total_w * 0.24),
        )
        ang = math.sin(k_pos * 1.12) * 14.0 + float((k_pos % 3) - 1) * 4.5
        rot_c = pup_c.rotate(ang, expand=True, resample=Image.Resampling.BICUBIC)
        return k_pos, rot_c

    with concurrent.futures.ThreadPoolExecutor(max_workers=cpu_workers) as pool:
        built = list(pool.map(_build_casc, enumerate(sample_indices)))

    for k_pos, rot_c in built:
        cx_k = int(pan_w * 0.50 + math.sin(k_pos * 0.92) * (pan_w * 0.085))
        cy_k = 210 + k_pos * step_y
        px_k = cx_k - (rot_c.width // 2)
        py_k = cy_k
        sh_c = Image.new("RGBA", rot_c.size, (18, 22, 34, 88))
        sh_c.putalpha(rot_c.split()[-1].point(lambda p: int(p * 0.30)))
        sh_c = sh_c.filter(ImageFilter.GaussianBlur(radius=5))
        cascade_canvas.alpha_composite(sh_c, dest=(px_k + 6, py_k + 8))
        cascade_canvas.alpha_composite(rot_c, dest=(px_k, py_k))

    cascade_rgb = cascade_canvas.convert("RGB")
    frames = max(12, int(round(dur_sec * fps)))
    max_y0 = max(0, pan_h - total_h)
    for f in range(frames):
        u = f / max(1.0, frames - 1.0)
        # Smooth ease-in-out pan top -> bottom across all stacked cutouts
        ease = 0.5 - 0.5 * math.cos(math.pi * u)
        y0 = int(round(ease * max_y0))
        crop = cascade_rgb.crop((0, y0, total_w, y0 + total_h))
        proc_stdin.write(crop.tobytes())
    return frames / float(fps)


def _stream_cutout_intro(
    proc_stdin,
    cards_art: List[np.ndarray],
    cards_alpha: List[np.ndarray],
    bokeh_bg: Image.Image,
    font_num: ImageFont.ImageFont,
    total_w: int,
    total_h: int,
    fps: int,
    uniform_canvas: bool = True,
    shot_layouts: Optional[List[Optional[Tuple[float, float, float]]]] = None,
) -> float:
    """Full studio cutout sequence (6.0s):
      1. (0.9s) Clumsy messy playing-card pile spread (all poses varied!)
      2. (1.6s) Human hand holds metallic X-Acto knife (`hand_knife_right.png`) & cuts out Card #1,
                then discarded outer white card frame SLIDES UPWARD revealing the cut puppet!
      3. (1.6s) Image-4 full-reel overlapping cascade showcase of ~58 real cut-out dancers on white tabletop
      4. (1.9s) Image-1/2/3 real 3D studio tabletop + thick multi-pose stacked deck where right hand slides Card #1
                vertically into the physical 3D slotted white holder!
    """
    n = len(cards_art)
    font_sm = _load_card_font(20)

    # Pre-Scene 1: Clumsy spread
    dur_1 = _stream_scatter_cards(proc_stdin, cards_art, font_sm, total_w, total_h, fps, dur_sec=0.9)

    # Pre-Scene 2 (1.7s): Craft Knife Cutting on Clean Oak Desk + Discarded Outer Paper Sliding Upward (Bottom -> Top!)
    oak_bg = Image.fromarray(_render_desk_backdrop(total_w, total_h, warm_wood=True), mode="RGB").convert("RGBA")

    card_w, card_h = int(total_w * 0.72), int(total_h * 0.72)
    cx_k = (total_w - card_w) // 2
    cy_k = int(total_h * 0.23)

    raw_card1 = _compose_single_paper_card(cards_art[0], 0, card_w, card_h, font_num, seed=21, num_pos="top_left")
    card_shadow = Image.new("RGBA", (card_w + 24, card_h + 24), (0, 0, 0, 0))
    ImageDraw.Draw(card_shadow).rounded_rectangle((12, 12, 12 + card_w, 12 + card_h), radius=4, fill=(24, 16, 10, 110))
    card_shadow = card_shadow.filter(ImageFilter.GaussianBlur(radius=8))

    # Match exact crop of cards_art[0] & cards_alpha[0] used by _compose_single_paper_card so knife contour fits 1:1
    c1_cropped = _crop_paper_art_margin(cards_art[0])
    art_pil = ImageOps.contain(c1_cropped, (card_w - 44, card_h - 86), method=Image.Resampling.LANCZOS)
    ax_k = cx_k + (card_w - art_pil.width) // 2
    ay_k = cy_k + max(46, card_h - art_pil.height - 26)
    sh_raw, sw_raw = cards_art[0].shape[:2]
    a_full_pil = Image.fromarray((np.clip(cards_alpha[0], 0.0, 1.0) * 255.0).astype(np.uint8), mode="L")
    non_paper0 = cards_art[0].min(axis=2) < 236
    ys0, xs0 = np.where(non_paper0)
    if len(xs0) > 40 and len(ys0) > 40:
        bx0, bx1 = max(0, int(xs0.min()) - 8), min(sw_raw, int(xs0.max()) + 9)
        by0, by1 = max(0, int(ys0.min()) - 8), min(sh_raw, int(ys0.max()) + 9)
        if (bx1 - bx0) * (by1 - by0) < sw_raw * sh_raw * 0.88:
            a_full_pil = a_full_pil.crop((bx0, by0, bx1, by1))
    alpha_resized = a_full_pil.resize(art_pil.size, Image.Resampling.BILINEAR)
    a_u8 = ((np.asarray(alpha_resized) > 100).astype(np.uint8)) * 255
    border_u8 = cv2.dilate(a_u8, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
    cnts, _ = cv2.findContours(border_u8, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if cnts:
        main_cnt = max(cnts, key=cv2.contourArea)
        smooth_cnt = cv2.approxPolyDP(main_cnt, 0.0025 * cv2.arcLength(main_cnt, True), True)
        pts_raw = smooth_cnt.reshape(-1, 2)
        contour_pts = [(ax_k + int(px), ay_k + int(py)) for px, py in pts_raw]
    else:
        contour_pts = [(total_w // 2, total_h // 2)]

    # Prepare separated cutout layer vs outer punched-hole scrap layer (matching full screen geometry)
    card_full_layer = Image.new("RGBA", (total_w, total_h), (0, 0, 0, 0))
    card_full_layer.alpha_composite(raw_card1.convert("RGBA"), dest=(cx_k, cy_k))

    pop_mask = Image.new("L", (total_w, total_h), 0)
    if len(contour_pts) >= 3:
        ImageDraw.Draw(pop_mask).polygon(contour_pts, fill=255)
    # Anti-mask = outer white card border with character-shaped hole cut right through it!
    scrap_mask = ImageOps.invert(pop_mask)

    freed_puppet = card_full_layer.copy()
    freed_puppet.putalpha(ImageChops.darker(card_full_layer.split()[-1], pop_mask))
    scrap_frame = card_full_layer.copy()
    scrap_frame.putalpha(ImageChops.darker(card_full_layer.split()[-1], scrap_mask))

    # Drop shadow right under freed puppet on wood desk once scrap slides away
    pup_shadow = Image.new("RGBA", (total_w, total_h), (24, 14, 8, 120))
    pup_shadow.putalpha(pop_mask.point(lambda p: int(p * 0.44)))
    pup_shadow = pup_shadow.filter(ImageFilter.GaussianBlur(radius=8))

    knife_pil, k_ax, k_ay = _load_hand_sprite("hand_knife_right.png", int(total_w * 0.72))
    cut_frames = max(14, int(round(1.7 * fps)))

    for f in range(cut_frames):
        u = f / max(1.0, cut_frames - 1.0)
        fr = oak_bg.copy()

        if u < 0.62:
            # Phase A: Knife cuts along white die-cut outline of uncut card on oak table
            fr.alpha_composite(card_shadow, dest=(cx_k - 12, cy_k - 10))
            fr.alpha_composite(card_full_layer)
            n_upto = max(2, int(round((u / 0.62) * len(contour_pts))))
            pts_sub = contour_pts[:n_upto]
            if len(pts_sub) >= 2:
                ImageDraw.Draw(fr).line(pts_sub, fill=(64, 58, 52, 220), width=4)
            if knife_pil is not None and contour_pts:
                tx, ty = contour_pts[min(len(contour_pts) - 1, n_upto - 1)]
                fr.alpha_composite(
                    knife_pil,
                    dest=(tx - int(round(k_ax * knife_pil.width)), ty - int(round(k_ay * knife_pil.height))),
                )
        else:
            # Phase B: Discarded outer white scrap frame (with hole cut out!) slides smoothly BOTTOM -> TOP off screen!
            su = (u - 0.62) / 0.38
            ease_s = 1.0 - (1.0 - su) ** 2.1
            slide_dy = -int(round(ease_s * total_h * 0.96))

            # Cutout stays anchored cleanly on the warm oak table!
            fr.alpha_composite(pup_shadow, dest=(6, 10))
            fr.alpha_composite(freed_puppet)

            # Leftover punched scrap slides up and out top of frame
            scrap_sh = Image.new("RGBA", (total_w, total_h), (24, 14, 8, 95))
            scrap_sh.putalpha(scrap_frame.split()[-1].point(lambda p: int(p * 0.38)))
            scrap_sh = scrap_sh.filter(ImageFilter.GaussianBlur(radius=7))
            fr.alpha_composite(scrap_sh, dest=(8, slide_dy + 10))
            fr.alpha_composite(scrap_frame, dest=(0, slide_dy))

            if knife_pil is not None and su < 0.55 and contour_pts:
                ru = su / 0.55
                tx = int(contour_pts[-1][0] + ru * total_w * 0.55)
                ty = int(contour_pts[-1][1] + ru * total_h * 0.25)
                fr.alpha_composite(
                    knife_pil,
                    dest=(tx - int(round(k_ax * knife_pil.width)), ty - int(round(k_ay * knife_pil.height))),
                )

        proc_stdin.write(fr.convert("RGB").tobytes())
    dur_2 = cut_frames / float(fps)

    # Pre-Scene 3 (1.6s): Image-4 Ribbon Cascade Pan Showing ~58 Real Cut-Out Poses End-to-End!
    dur_3 = _stream_cutout_cascade_showcase(
        proc_stdin,
        cards_art,
        cards_alpha,
        font_sm,
        total_w,
        total_h,
        fps,
        dur_sec=1.6,
        uniform_canvas=uniform_canvas,
    )

    # Pre-Scene 4 (1.9s): 3D Studio Tabletop + Crisp Multi-Pose 160-Cutout Stack + Insertion Into Grounded Holder
    stand_top_y, tab_h, fixed_stand_w = _cutout_stand_geometry(total_w, total_h)
    clean_stage_rgba = bokeh_bg.copy().convert("RGBA")
    base_canvas = _render_cutout_shelf_with_deck(
        bokeh_bg,
        cards_art,
        cards_alpha,
        font_num,
        total_w,
        total_h,
        uniform_canvas=uniform_canvas,
        soften_for_dance=False,
        shot_layouts=shot_layouts,
    ).convert("RGBA")

    hand_pil, tip_ax, tip_ay = _load_hand_sprite("hand_pinch_right.png", int(total_w * 0.56))
    front_indices = [min(n - 1, 2), min(n - 1, 1), 0]
    front_bodies = []
    for ci in front_indices:
        lay_ci = shot_layouts[ci] if (shot_layouts and ci < len(shot_layouts)) else None
        pb, dx_ci, lift_ci = _build_cutout_puppet_positioned(
            cards_art[ci],
            cards_alpha[ci],
            ci,
            target_w=int(total_w * 0.68),
            target_h=int(total_h * 0.70),
            font_num=font_num,
            uniform_canvas=uniform_canvas,
            shot_layout=lay_ci,
            include_stand_tab=False,
        )
        front_bodies.append((ci, pb, dx_ci, lift_ci))

    placed_canvas = base_canvas.copy()
    frames_per_drop = max(10, int(round(0.65 * fps)))
    total_stand_f = 0
    max_dx_st = max(40, int(fixed_stand_w * 0.30))

    for step_k, (ci, f_pup, dx_ci, lift_ci) in enumerate(front_bodies):
        clamped_dx = int(max(-max_dx_st, min(max_dx_st, dx_ci)))
        dest_x = (total_w - f_pup.width) // 2 + clamped_dx + (2 - step_k) * 4
        if f_pup.width <= total_w - 8:
            dest_x = max(4, min(total_w - f_pup.width - 4, dest_x))
        dest_y = stand_top_y + 16 - f_pup.height - max(0, lift_ci)

        # Find natural right-side outer paper edge on torso/waist rim (`y = 44%..64%`) so fingers pinch the border, not center belly
        alpha_p = np.asarray(f_pup.split()[-1]) > 140
        r_y0 = int(f_pup.height * 0.44)
        r_y1 = min(f_pup.height - 1, int(f_pup.height * 0.64))
        grip_rx = int(f_pup.width * 0.72)
        grip_ry = int(f_pup.height * 0.54)
        best_rx = -1
        for ry_scan in range(r_y0, r_y1, 4):
            xs_r = np.where(alpha_p[ry_scan, :])[0]
            if len(xs_r) > 8 and int(xs_r.max()) >= best_rx:
                best_rx = int(xs_r.max())
                grip_ry = ry_scan
        if best_rx > 0:
            grip_rx = max(int(f_pup.width * 0.55), best_rx - 10)

        grip_target_x = dest_x + grip_rx
        grip_target_y = dest_y + grip_ry

        for f in range(frames_per_drop):
            u = f / max(1.0, frames_per_drop - 1.0)
            is_final_lift = (step_k == len(front_bodies) - 1) and (u >= 0.76)
            if is_final_lift:
                fade_u = (u - 0.76) / 0.24
                fr = Image.blend(placed_canvas, clean_stage_rgba, float(np.clip(fade_u, 0.0, 1.0)))
            else:
                fr = placed_canvas.copy()

            if u < 0.58:
                # Stage 1: Hand carries puppet smoothly down from upper-right toward top of holder slot
                pu = u / 0.58
                ease = 1.0 - (1.0 - pu) ** 2.3
                cur_x = int(round(dest_x + (1.0 - ease) * total_w * 0.24))
                cur_y = int(round((dest_y - 34) - (1.0 - ease) * total_h * 0.30))
                tilt_deg = (1.0 - ease) * 5.0
                sh_a = int(58 + 18 * ease)
            elif u < 0.76:
                # Stage 2: Vertical slot push (`34px` cleanly downward into the holder slot)
                vu = (u - 0.58) / 0.18
                v_ease = 1.0 - (1.0 - vu) ** 2.0
                cur_x = dest_x
                cur_y = int(round((dest_y - 34) + v_ease * 34.0))
                tilt_deg = 0.0
                sh_a = 85
            else:
                cur_x, cur_y = dest_x, dest_y
                tilt_deg = 0.0
                sh_a = 85

            sk_l_st, sk_r_st = _skirt_bottom_span_in_puppet(f_pup)
            ins_st = (
                max((total_w - fixed_stand_w) // 2 + 6, cur_x + sk_l_st),
                min((total_w + fixed_stand_w) // 2 - 6, cur_x + sk_r_st),
            )
            _draw_fixed_cutout_stand_back(fr, total_w, stand_top_y, fixed_stand_w, tab_h=tab_h, insert_span=ins_st)

            pup_frame = f_pup.rotate(tilt_deg, expand=False, resample=Image.Resampling.BICUBIC) if abs(tilt_deg) > 0.25 else f_pup
            sh_p = Image.new("RGBA", pup_frame.size, (16, 16, 24, 118))
            sh_p.putalpha(pup_frame.split()[-1].point(lambda p: int(p * (sh_a / 255.0))))
            sh_p = sh_p.filter(ImageFilter.GaussianBlur(radius=7))
            clip_rows_st = max(0, stand_top_y - (cur_y + 10))
            if clip_rows_st > 0:
                fr.alpha_composite(sh_p.crop((0, 0, sh_p.width, min(sh_p.height, clip_rows_st))), dest=(cur_x + 8, cur_y + 10))
            fr.alpha_composite(pup_frame, dest=(cur_x, cur_y))
            _draw_fixed_cutout_stand_tab(fr, total_w, stand_top_y, fixed_stand_w, ci, font_num, tab_h=tab_h, insert_span=ins_st)

            if hand_pil is not None:
                if u < 0.76:
                    cur_gx = cur_x + grip_rx
                    cur_gy = cur_y + grip_ry
                else:
                    # Stage 3: Natural horizontal release off-screen to the right (never swinging back across the face)
                    ru = (u - 0.76) / 0.24
                    rel = ru ** 1.7
                    cur_gx = int(round(grip_target_x + rel * total_w * 0.56))
                    cur_gy = int(round(grip_target_y + rel * 24.0))

                hx = cur_gx - int(round(tip_ax * hand_pil.width))
                hy = cur_gy - int(round(tip_ay * hand_pil.height))
                # Soft fingertip contact shadow on the card rim while gripping
                if u < 0.80:
                    f_sh = Image.new("RGBA", (64, 52), (0, 0, 0, 0))
                    ImageDraw.Draw(f_sh).ellipse((6, 6, 56, 44), fill=(18, 16, 24, int(92 * (1.0 if u < 0.76 else 0.45))))
                    f_sh = f_sh.filter(ImageFilter.GaussianBlur(radius=8))
                    fr.alpha_composite(f_sh, dest=(max(0, cur_gx - 28), max(0, cur_gy - 32)))
                fr.alpha_composite(hand_pil, dest=(hx, hy))

            proc_stdin.write(fr.convert("RGB").tobytes())
            total_stand_f += 1

        # Keep settled puppet at natural physical scale matching the multi-pose fan
        settled_w = max(48, int(round(f_pup.width * 0.90)))
        settled_h = max(64, int(round(f_pup.height * 0.90)))
        faded_pup = f_pup.resize((settled_w, settled_h), Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(radius=2.0))
        faded_pup.putalpha(faded_pup.split()[-1].point(lambda p: int(p * 0.24)))
        sx_s = (total_w - settled_w) // 2 + (2 - step_k) * 14
        sy_s = stand_top_y + 14 - settled_h
        placed_canvas.alpha_composite(faded_pup, dest=(sx_s, sy_s))

    return dur_1 + dur_2 + dur_3 + (total_stand_f / float(fps))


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


def _score_frame_sharpness(rgb_arr: np.ndarray) -> float:
    """Weighted sharpness favoring the upper-center head/face so busy costumes never disguise a blurred face."""
    ch, cw = rgb_arr.shape[:2]
    gray = cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2GRAY)
    body_roi = gray[int(ch * 0.12) : int(ch * 0.78), int(cw * 0.15) : int(cw * 0.85)]
    head_roi = gray[int(ch * 0.08) : int(ch * 0.42), int(cw * 0.28) : int(cw * 0.72)]
    body_var = float(cv2.Laplacian(body_roi, cv2.CV_64F).var()) if body_roi.size else 0.0
    head_var = float(cv2.Laplacian(head_roi, cv2.CV_64F).var()) if head_roi.size else body_var
    return 0.65 * head_var + 0.35 * body_var


def _face_oval_mask_soft(
    h: int,
    w: int,
    finfo: Optional[Tuple[Tuple[float, float], Tuple[float, float], float]],
    scale_x: float = 1.24,
    scale_y: float = 1.28,
    blur_k: int = 19,
) -> np.ndarray:
    m = np.zeros((h, w), dtype=np.uint8)
    if finfo is None:
        return m.astype(np.float32)
    (cx_n, cy_n), (rx_n, ry_n), ang = finfo
    cv2.ellipse(
        m,
        (int(round(cx_n * w)), int(round(cy_n * h))),
        (max(8, int(round(rx_n * w * scale_x))), max(10, int(round(ry_n * h * scale_y)))),
        ang,
        0,
        360,
        255,
        -1,
    )
    k = max(5, blur_k | 1)
    return cv2.GaussianBlur(m.astype(np.float32) / 255.0, (k, k), k * 0.25)


def _warm_portrait_grade(rgb_arr: np.ndarray, sharp_amt: float = 0.45) -> np.ndarray:
    bgr = cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2BGR)
    sm = cv2.bilateralFilter(bgr, d=5, sigmaColor=24, sigmaSpace=24)
    blur = cv2.GaussianBlur(sm, (0, 0), 1.4)
    sharp = cv2.addWeighted(sm, 1.0 + sharp_amt, blur, -sharp_amt, 0)
    lab = cv2.cvtColor(sharp, cv2.COLOR_BGR2LAB).astype(np.float32)
    lab[:, :, 0] = np.clip(np.power(np.clip(lab[:, :, 0] / 255.0, 0.0, 1.0), 0.86) * 255.0 * 1.03 + 2.0, 0, 252)
    lab[:, :, 1] = np.clip((lab[:, :, 1] - 128.0) * 1.12 + 128.0 + 1.8, 0, 255)
    lab[:, :, 2] = np.clip((lab[:, :, 2] - 128.0) * 1.10 + 128.0 + 2.6, 0, 255)
    return cv2.cvtColor(cv2.cvtColor(lab.astype(np.uint8), cv2.COLOR_LAB2BGR), cv2.COLOR_BGR2RGB)


def _crop_face_square(
    rgb_arr: np.ndarray,
    finfo: Tuple[Tuple[float, float], Tuple[float, float], float],
    pad_scale: float = 2.25,
) -> Tuple[np.ndarray, Tuple[int, int, int, int, int, int, int, int, int]]:
    h, w, _ = rgb_arr.shape
    (cx_n, cy_n), (rx_n, ry_n), _ = finfo
    cx, cy = int(round(cx_n * w)), int(round(cy_n * h))
    side = int(max(96, round(max(rx_n * w, ry_n * h) * 2.0 * pad_scale)))
    sx0 = max(0, min(w - side, cx - side // 2)) if side <= w else cx - side // 2
    sy0 = max(0, min(h - side, cy - side // 2)) if side <= h else cy - side // 2
    sq = np.full((side, side, 3), 128, dtype=np.uint8)
    ix0, iy0, ix1, iy1 = max(0, sx0), max(0, sy0), min(w, sx0 + side), min(h, sy0 + side)
    dx0, dy0 = ix0 - sx0, iy0 - sy0
    sq[dy0 : dy0 + (iy1 - iy0), dx0 : dx0 + (ix1 - ix0)] = rgb_arr[iy0:iy1, ix0:ix1]
    return sq, (sx0, sy0, side, ix0, iy0, ix1, iy1, dx0, dy0)


def _paste_face_square(
    base_rgb: np.ndarray,
    patch_rgb: np.ndarray,
    coords: Tuple[int, int, int, int, int, int, int, int, int],
    face_alpha: np.ndarray,
) -> np.ndarray:
    sx0, sy0, side, ix0, iy0, ix1, iy1, dx0, dy0 = coords
    out = base_rgb.astype(np.float32).copy()
    p_res = cv2.resize(
        patch_rgb,
        (side, side),
        interpolation=cv2.INTER_AREA if patch_rgb.shape[0] > side else cv2.INTER_CUBIC,
    ).astype(np.float32)
    full_p = out.copy()
    full_p[iy0:iy1, ix0:ix1] = p_res[dy0 : dy0 + (iy1 - iy0), dx0 : dx0 + (ix1 - ix0)]
    return np.clip(out * (1.0 - face_alpha[:, :, None]) + full_p * face_alpha[:, :, None], 0, 255).astype(np.uint8)


def _create_gfpgan_session():
    if not os.path.exists(GFPGAN_MODEL_PATH):
        print(f"[sketch_flipbook] Warning: GFPGAN model missing at {GFPGAN_MODEL_PATH}; falling back to warm oil polish.")
        return None
    try:
        import onnxruntime as ort  # type: ignore

        return ort.InferenceSession(GFPGAN_MODEL_PATH, providers=["CPUExecutionProvider"])
    except Exception as exc:
        print(f"[sketch_flipbook] Warning: failed to load GFPGAN ONNX session ({exc}); falling back to warm oil polish.")
        return None


def _run_gfpgan_face(sess, sq_rgb: np.ndarray) -> np.ndarray:
    in_rgb = cv2.resize(sq_rgb, (512, 512), interpolation=cv2.INTER_CUBIC)
    inp = (in_rgb.astype(np.float32) / 255.0 - 0.5) / 0.5
    out = sess.run(None, {sess.get_inputs()[0].name: np.transpose(inp, (2, 0, 1))[None, ...]})[0][0]
    return np.clip((np.transpose(out, (1, 2, 0)) * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)


def _enhance_oil_paint_face(
    base_oil_rgb: np.ndarray,
    orig_rgb: np.ndarray,
    fg_mask: Optional[np.ndarray],
    finfo: Optional[Tuple[Tuple[float, float], Tuple[float, float], float]],
    art_style: str,
    gfpgan_sess=None,
) -> np.ndarray:
    """Applies either Option 1 (Warm Oil Polish) or Option 2A (GFPGAN v1.4 Face Restore + Warm Glow) on top of oil_paint."""
    if finfo is None:
        return base_oil_rgb
    h, w = orig_rgb.shape[:2]
    if art_style == "oil_paint_gfpgan" and gfpgan_sess is not None:
        sq, coords = _crop_face_square(orig_rgb, finfo, pad_scale=2.25)
        gp = _warm_portrait_grade(_run_gfpgan_face(gfpgan_sess, sq), sharp_amt=0.22)
        fa = _face_oval_mask_soft(h, w, finfo, scale_x=1.28, scale_y=1.32, blur_k=19)
        return _paste_face_square(base_oil_rgb, gp, coords, fa)

    warm_rgb = _warm_portrait_grade(orig_rgb, sharp_amt=0.55).astype(np.float32)
    face_m = _face_oval_mask_soft(h, w, finfo, scale_x=1.22, scale_y=1.26, blur_k=17)
    dog = _extract_cinema_sketch_dog_lines(
        warm_rgb.astype(np.uint8),
        fg_mask,
        False,
        None,
        dog_thresh=5.4,
        local_diff=9.8,
        min_component_area=20,
        face_box_mask=face_m,
        small_face_mode=True,
    )
    warm_inked = warm_rgb * (1.0 - dog[:, :, None] * 0.22) + np.array([44.0, 30.0, 26.0], dtype=np.float32) * (dog[:, :, None] * 0.22)
    out = base_oil_rgb.astype(np.float32) * (1.0 - face_m[:, :, None]) + warm_inked * face_m[:, :, None]
    if fg_mask is not None:
        fg_b = np.clip((fg_mask - 0.18) / 0.50, 0.0, 1.0)[:, :, None]
        out = np.array(BASE_PAPER_RGB, dtype=np.float32) * (1.0 - fg_b) + out * fg_b
    return np.clip(out, 0, 255).astype(np.uint8)


def extract_cards_from_video(
    ffmpeg_bin: str,
    video_path: str,
    start_sec: float,
    end_sec: float,
    flip_fps: float,
    max_cards: int = 300,
    cleanup_dirs: Optional[List[str]] = None,
) -> Tuple[List[np.ndarray], Optional[str]]:
    """Extracts sharpest bright hero frames per beat bin (4x oversample, face-weighted blur rejection) + WAV audio."""
    tmp_dir = tempfile.mkdtemp(prefix="flipbook_src_")
    if cleanup_dirs is not None:
        cleanup_dirs.append(tmp_dir)
    span = max(2.0, end_sec - start_sec)
    target_n = min(max_cards, max(8, int(round(span * flip_fps))))
    # Oversample 4x (safely capped) so fast motion-blur spikes & smeared Card #1 frames are skipped cleanly
    req_n = min(960, max_cards * 4, max(target_n + 12, target_n * 4))
    eff_fps = req_n / span

    subprocess.run(
        [
            ffmpeg_bin, "-y", "-v", "error",
            "-ss", f"{start_sec:.3f}",
            "-t", f"{span:.3f}",
            "-i", video_path,
            "-vf", f"fps={eff_fps:.4f},scale='min(1080,iw)':-2",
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
    all_frames: List[np.ndarray] = []
    for fn in files:
        im = Image.open(os.path.join(tmp_dir, fn)).convert("RGB")
        all_frames.append(np.asarray(im, dtype=np.uint8))

    bright_frames = [fr for fr in all_frames if not _is_dark_or_blank_frame(fr)]
    pool = bright_frames if bright_frames else all_frames
    if len(pool) <= target_n:
        frames = pool[:max_cards]
    else:
        scores = [_score_frame_sharpness(fr) for fr in pool]
        med_sharp = float(np.median(scores)) if scores else 0.0
        blur_floor = max(12.0, med_sharp * 0.45)
        n_pool = len(pool)
        frames = []
        used_idxs = set()
        for k in range(target_n):
            b0 = int(math.floor(k * n_pool / float(target_n)))
            b1 = max(b0 + 1, int(math.floor((k + 1) * n_pool / float(target_n))))
            best_i = max(range(b0, b1), key=lambda idx: scores[idx])
            if scores[best_i] < blur_floor:
                win_w = max(2, b1 - b0)
                search_lo = b0 if k == 0 else max(0, b0 - win_w * 2)
                search_hi = min(n_pool, b1 + win_w * (3 if k == 0 else 2))
                cands = [idx for idx in range(search_lo, search_hi) if scores[idx] >= blur_floor]
                if cands:
                    unused = [idx for idx in cands if idx not in used_idxs]
                    pick_pool = unused if unused else cands
                    mid_i = (b0 + b1 - 1) * 0.5
                    best_i = min(pick_pool, key=lambda idx: (abs(idx - mid_i), -scores[idx]))
            used_idxs.add(best_i)
            frames.append(pool[best_i])

    return frames, (audio_wav if has_audio else None)


def slice_grid_into_cards(grid_path: str, cols: int, rows: int) -> List[np.ndarray]:
    """Slices a ChatGPT/AI multi-pose sprite sheet and normalizes ALL characters to IDENTICAL standing height!
    Prevents outstretched-arm poses from shrinking tiny when placed inside vertical desk cards or cutouts.
    """
    im = ImageOps.exif_transpose(Image.open(grid_path)).convert("RGB")
    gw, gh = im.size
    cw = max(16, gw // max(1, cols))
    ch = max(16, gh // max(1, rows))
    raw_crops: List[Tuple[np.ndarray, Optional[Tuple[int, int, int, int]]]] = []
    for r in range(rows):
        for c in range(cols):
            mx, my = max(2, int(cw * 0.03)), max(2, int(ch * 0.03))
            box = (c * cw + mx, r * ch + my, (c + 1) * cw - mx, (r + 1) * ch - my)
            arr = np.asarray(im.crop(box), dtype=np.uint8)
            non_white = arr.min(axis=2) < 238
            ys, xs = np.where(non_white)
            if len(xs) > 30 and len(ys) > 30:
                raw_crops.append((arr, (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)))
            else:
                raw_crops.append((arr, None))

    # Build uniform vertical portrait card canvas (580x880) with constant character height (~560px)
    # Using 560px allows even wide outstretched-arm poses (width <= 564px) to match standing height 100%!
    target_cw, target_ch = 580, 880
    target_fig_h = 560
    cards: List[np.ndarray] = []
    for arr, bbox in raw_crops:
        canvas = np.full((target_ch, target_cw, 3), np.array([255, 255, 255], dtype=np.uint8), dtype=np.uint8)
        if bbox is None:
            cards.append(canvas)
            continue
        x0, y0, x1, y1 = bbox
        crop_im = Image.fromarray(arr[y0:y1, x0:x1], mode="RGB")
        fw, fh = crop_im.size
        scale = target_fig_h / float(max(1, fh))
        nw = max(16, int(round(fw * scale)))
        nh = target_fig_h
        if nw > target_cw - 12:
            clamp = (target_cw - 12) / float(nw)
            nw = target_cw - 12
            nh = max(32, int(round(nh * clamp)))
        scaled = crop_im.resize((nw, nh), Image.Resampling.LANCZOS)
        px = (target_cw - nw) // 2
        py = max(24, target_ch - nh - 85)
        c_pil = Image.fromarray(canvas, mode="RGB")
        c_pil.paste(scaled, (px, py))
        cards.append(np.asarray(c_pil, dtype=np.uint8))
    return cards


def render_flipbook_video(
    output_path: str,
    input_video: Optional[str] = None,
    input_grid: Optional[str] = None,
    grid_cols: int = 3,
    grid_rows: int = 2,
    start_sec: float = 0.0,
    end_sec: float = 12.0,
    flip_fps: float = 5.0,
    flip_style: str = "desk_cards",
    art_style: str = "flat_comic",
    aspect: str = "9:16",
    isolate_subject: bool = True,
    anonymize_face: bool = False,
    include_intro: bool = True,
    crop_bottom_pct: float = 0.08,
    audio_mode: str = "song_and_flip",
    custom_audio: Optional[str] = None,
    cover_photo_hook: bool = True,
    lyrics_spec: Optional[str] = None,
    pad_shape: str = "wide_horizontal",
    output_fps: int = 30,
    preview_only: bool = False,
    ffmpeg_bin: str = "ffmpeg",
    isolation_backend: str = "legacy",
    sam2_clicks_spec: Optional[str] = None,
    sam2_chunk_frames: int = 60,
    progress_json: Optional[str] = None,
    studio_bg: str = "warm_spotlight",
    face_style: Optional[str] = None,
    costume_palette: str = "original",
    stickman_type: str = "classic_hollow",
    stickman_show_face: bool = True,
    audio_sync: str = "from_start",
    audio_offset_sec: float = 0.0,
) -> None:
    if flip_style == "solo_stickman":
        art_style = "stickman"
    if art_style == "stickman" and flip_style == "cutout_puppets":
        flip_style = "solo_stickman"
    is_stickman = art_style == "stickman"
    eff_face_style = (
        "minimal_clean"
        if art_style == "paper_sketch_blank"
        else (face_style if face_style in ("drawn", "ghibli_painted", "minimal_clean") else ("minimal_clean" if anonymize_face else "drawn"))
    )
    anonymize_any = (eff_face_style != "drawn") or (art_style == "paper_sketch_blank")
    width, height = ASPECT_DIMS.get(aspect, ASPECT_DIMS["9:16"])
    cleanup_dirs: List[str] = []
    extracted_wav: Optional[str] = None
    _write_flipbook_progress(progress_json, 4, "extracting", "Extracting Dance Frames", "Sampling sharpest poses & audio...")
    try:
        if preview_only and input_video:
            # Sample evenly avoiding black leading fade frames
            tmp_prev = tempfile.mkdtemp(prefix="flipbook_prev_")
            cleanup_dirs.append(tmp_prev)
            span = max(2.0, end_sec - start_sec)
            raw_frames = []
            for k in range(6):
                ts = min(end_sec - 0.15, max(start_sec + 0.35, start_sec + (span - 0.4) * (k / 5.0)))
                p_png = os.path.join(tmp_prev, f"p_{k}.png")
                subprocess.run(
                    [ffmpeg_bin, "-y", "-v", "error", "-ss", f"{ts:.3f}", "-i", input_video, "-frames:v", "1", "-vf", "scale=720:-2", p_png],
                    check=True,
                )
                if os.path.exists(p_png):
                    arr_p = np.asarray(Image.open(p_png).convert("RGB"), dtype=np.uint8)
                    if not _is_dark_or_blank_frame(arr_p):
                        raw_frames.append(arr_p)
            if not raw_frames and os.path.exists(os.path.join(tmp_prev, "p_2.png")):
                raw_frames.append(np.asarray(Image.open(os.path.join(tmp_prev, "p_2.png")).convert("RGB"), dtype=np.uint8))
        elif input_video:
            raw_frames, extracted_wav = extract_cards_from_video(
                ffmpeg_bin=ffmpeg_bin,
                video_path=input_video,
                start_sec=max(0.0, start_sec),
                end_sec=max(start_sec + 2.0, end_sec),
                flip_fps=max(3.0, min(15.0, flip_fps)),
                cleanup_dirs=cleanup_dirs,
            )
        elif input_grid:
            raw_frames = slice_grid_into_cards(input_grid, grid_cols, grid_rows)
        else:
            raise ValueError("Provide either --input-video or --input-grid")
    except Exception as exc:
        _write_flipbook_progress(progress_json, 0, "failed", "Extraction Failed", str(exc))
        raise

    if not raw_frames:
        for d in cleanup_dirs:
            if d and os.path.isdir(d):
                shutil.rmtree(d, ignore_errors=True)
        _write_flipbook_progress(progress_json, 0, "failed", "Extraction Failed", "No source frames available to build flipbook")
        raise ValueError("No source frames available to build flipbook")

    cropped_frames: List[np.ndarray] = [_crop_bottom_watermark(r, crop_bottom_pct) for r in raw_frames]
    clean_flags: List[bool] = [
        (bool(input_grid) and _is_clean_white_paper_card(cr)) or _is_clean_white_paper_card(cr)
        for cr in cropped_frames
    ]
    need_isolator = (not is_stickman) and (isolate_subject or flip_style == "cutout_puppets") and not all(clean_flags)
    use_sam2 = (not is_stickman) and (isolation_backend == "sam2") and bool(input_video) and need_isolator and (not preview_only)
    forced_shot_starts: Optional[List[int]] = None

    if is_stickman:
        clean_flags = [True] * len(cropped_frames)
        raw_masks: List[Optional[np.ndarray]] = [None] * len(cropped_frames)
        masks: List[Optional[np.ndarray]] = raw_masks
        face_infos = [None] * len(cropped_frames)
    elif use_sam2:
        _write_flipbook_progress(
            progress_json,
            10,
            "sam2_preparing",
            "Preparing SAM 2 Whole-Body Prompts",
            f"Expanding clicks for {len(cropped_frames)} extracted frames...",
            0,
            len(cropped_frames),
        )
        raw_masks, forced_shot_starts = _run_sam2_isolation(
            cropped_frames,
            sam2_clicks_spec,
            chunk_frames=sam2_chunk_frames,
            min_shot_len=max(3, int(round(flip_fps * 0.4))),
            progress_json=progress_json,
        )
        # Drop any skipped-shot frames cleanly if user explicitly skipped them
        keep_indices = [idx for idx, m in enumerate(raw_masks) if m is None or (m > 0.36).sum() > 200]
        if keep_indices and len(keep_indices) < len(cropped_frames):
            cropped_frames = [cropped_frames[i] for i in keep_indices]
            raw_masks = [raw_masks[i] for i in keep_indices]
            clean_flags = [clean_flags[i] for i in keep_indices]
            forced_shot_starts = _detect_visual_shot_boundaries(
                cropped_frames, min_shot_len=max(3, int(round(flip_fps * 0.4)))
            )
        face_detector = _create_face_only_detector()
        face_infos: List[Optional[Tuple[Tuple[float, float], Tuple[float, float], float]]] = [
            _detect_face_box_in_mask(cr, mk, face_detector) for cr, mk in zip(cropped_frames, raw_masks)
        ]
        if face_detector is not None:
            try:
                face_detector.close()
            except Exception:
                pass
        masks = raw_masks
    else:
        isolator = SubjectIsolator(enabled=need_isolator)
        raw_confs: List[Optional[np.ndarray]] = [
            (isolator.get_raw_conf(cr) if ((isolate_subject or flip_style == "cutout_puppets") and not is_cln) else None)
            for cr, is_cln in zip(cropped_frames, clean_flags)
        ]
        hero_lab_ref = _compute_hero_lab_ref(cropped_frames, raw_confs) if (input_video and need_isolator) else None
        raw_masks = []
        valid_flags: List[bool] = []
        face_infos = []
        n_iso = max(1, len(cropped_frames))
        for iso_idx, (cr, rc) in enumerate(zip(cropped_frames, raw_confs)):
            if rc is not None:
                iso_m = isolator.refine_mask(cr, rc, hero_lab_ref=hero_lab_ref)
                raw_masks.append(iso_m)
                valid_flags.append(bool(iso_m is not None and isolator.last_pose_valid))
                face_infos.append(isolator.last_face_info)
            else:
                raw_masks.append(None)
                valid_flags.append(True)
                face_infos.append(None)
            if ((iso_idx + 1) % 5 == 0) or (iso_idx + 1 == n_iso):
                pct_l = 14 + int(round(42 * ((iso_idx + 1) / float(n_iso))))
                _write_flipbook_progress(
                    progress_json,
                    pct_l,
                    "isolating",
                    "Classic Auto Isolation",
                    f"Isolating pose {iso_idx + 1}/{n_iso}",
                    iso_idx + 1,
                    n_iso,
                )

        # Replace any broken/swapped/headless video frame with smooth nearby valid hero neighbors (avoids frozen multi-card statues)
        if input_video and need_isolator and any(valid_flags) and not all(valid_flags):
            valid_idxs = [vi for vi, ok_v in enumerate(valid_flags) if ok_v]
            replacements: List[int] = list(range(len(cropped_frames)))
            idx_k = 0
            while idx_k < len(valid_flags):
                if valid_flags[idx_k]:
                    idx_k += 1
                    continue
                g0 = idx_k
                while idx_k < len(valid_flags) and not valid_flags[idx_k]:
                    idx_k += 1
                g1 = idx_k - 1
                g_len = g1 - g0 + 1
                left_pos = max((p for p, vi in enumerate(valid_idxs) if vi < g0), default=-1)
                right_pos = min((p for p, vi in enumerate(valid_idxs) if vi > g1), default=-1)
                if g_len == 1 or left_pos == -1 or right_pos == -1:
                    for k_bad in range(g0, g1 + 1):
                        replacements[k_bad] = min(valid_idxs, key=lambda vi: abs(vi - k_bad))
                else:
                    # Bridge gap across distinct valid poses around L and R so multi-frame gaps keep dancing smoothly
                    cand_positions = [max(0, left_pos - 1), left_pos, right_pos, min(len(valid_idxs) - 1, right_pos + 1)]
                    for offset in range(g_len):
                        if g_len == 2:
                            pos = left_pos if offset == 0 else right_pos
                        else:
                            t_frac = offset / float(max(1, g_len - 1))
                            c_i = min(len(cand_positions) - 1, int(round(t_frac * (len(cand_positions) - 1))))
                            pos = cand_positions[c_i]
                        replacements[g0 + offset] = valid_idxs[pos]
            orig_cropped = list(cropped_frames)
            orig_masks = list(raw_masks)
            orig_clean = list(clean_flags)
            orig_faces = list(face_infos)
            for k_bad in range(len(cropped_frames)):
                if not valid_flags[k_bad]:
                    src_i = replacements[k_bad]
                    cropped_frames[k_bad] = orig_cropped[src_i]
                    raw_masks[k_bad] = orig_masks[src_i]
                    clean_flags[k_bad] = orig_clean[src_i]
                    face_infos[k_bad] = orig_faces[src_i]

        # Keep crisp non-ghosted silhouette masks for cutout_puppets; smooth only for desk_cards / thumb_flip
        masks = raw_masks if (not input_video or flip_style == "cutout_puppets") else _smooth_video_masks(raw_masks)

    if anonymize_any or (costume_palette and costume_palette != "original"):
        face_infos = _fill_missing_face_infos(cropped_frames, masks, face_infos)

    cpu_workers = min(6, max(2, os.cpu_count() or 4))
    n_art = max(1, len(cropped_frames))
    if is_stickman:
        from stickman_renderer import render_stickman_cards

        _write_flipbook_progress(
            progress_json,
            24,
            "stickman_poses",
            "Tracking Stickman Poses",
            f"Extracting MediaPipe poses for {n_art} frames...",
            0,
            n_art,
        )
        shot_cuts = _detect_visual_shot_boundaries(
            cropped_frames, min_shot_len=max(3, int(round(flip_fps * 0.4)))
        )
        if flip_style == "solo_stickman":
            stick_w, stick_h = width, height
        elif flip_style == "thumb_flip":
            stick_w, stick_h = (640, 820) if pad_shape == "tall_portrait" else (860, 560)
        else:
            stick_w, stick_h = 720, 1080
        cards_art = list(
            render_stickman_cards(
                cropped_frames,
                stickman_type=stickman_type,
                show_face=stickman_show_face,
                shot_starts=shot_cuts,
                card_w=stick_w,
                card_h=stick_h,
                progress_cb=lambda done_s, tot_s: _write_flipbook_progress(
                    progress_json,
                    28 + int(round(46 * (done_s / float(max(1, tot_s))))),
                    "styling_cards",
                    f"Drawing Stickman ({stickman_type.replace('_', ' ').title()})",
                    f"Rendering stickman card {done_s}/{tot_s}",
                    done_s,
                    tot_s,
                ),
            )
        )
    elif art_style == "paper_sketch_blank":
        cards_art_list, masks = _render_paper_sketch_blank_cards(
            cropped_frames,
            masks,
            clean_flags,
            costume_palette=costume_palette,
            forced_shot_starts=forced_shot_starts,
            progress_json=progress_json,
        )
        cards_art: List[Optional[np.ndarray]] = list(cards_art_list)
    else:
        cards_art = [None] * len(cropped_frames)

        base_art_style = "oil_paint" if art_style in ("oil_paint_warm", "oil_paint_gfpgan") else art_style

        def _stylize_one(art_idx: int) -> Tuple[int, np.ndarray]:
            cr = cropped_frames[art_idx]
            mk = masks[art_idx]
            is_cln = clean_flags[art_idx]
            finfo = face_infos[art_idx]
            src_for_art = _recolor_costume_frame(cr, mk, finfo, costume_palette=costume_palette) if (not is_cln and costume_palette != "original") else cr
            face_sup: Optional[np.ndarray] = None
            if anonymize_any and not is_cln and finfo is not None:
                src_for_art, face_sup = _anonymize_face_oval(src_for_art, finfo, mk)
            res_art = _stylize_to_card_art(
                src_for_art,
                base_art_style,
                mk,
                BASE_PAPER_RGB,
                is_clean_sheet=is_cln,
                draw_silhouette_rim=(flip_style != "cutout_puppets"),
                face_suppress_mask=face_sup,
                face_info=finfo,
            )
            if eff_face_style == "ghibli_painted" and not is_cln and finfo is not None:
                res_art = _draw_ghibli_face_overlay(res_art, finfo, art_style=base_art_style)
            return art_idx, res_art

        with concurrent.futures.ThreadPoolExecutor(max_workers=cpu_workers) as style_pool:
            futures = [style_pool.submit(_stylize_one, i) for i in range(len(cropped_frames))]
            done_art = 0
            for fut in concurrent.futures.as_completed(futures):
                art_idx, res_art = fut.result()
                cards_art[art_idx] = res_art
                done_art += 1
                if (done_art % 5 == 0) or (done_art == n_art):
                    pct_s = 57 + int(round(16 * (done_art / float(n_art))))
                    _write_flipbook_progress(
                        progress_json,
                        pct_s,
                        "styling_cards",
                        f"Painting Artwork ({art_style.replace('_', ' ').title()})",
                        f"Stylizing card {done_art}/{n_art}",
                        done_art,
                        n_art,
                    )

        # Optional face enhancement pass (Option 1 Warm Oil Polish / Option 2A GFPGAN v1.4) when real face is shown
        if art_style in ("oil_paint_warm", "oil_paint_gfpgan") and not anonymize_any:
            gfpgan_sess = _create_gfpgan_session() if art_style == "oil_paint_gfpgan" else None
            label_f = "GFPGAN v1.4 Face Restore" if gfpgan_sess is not None else "Warm Oil Face Polish"
            for fi_idx in range(len(cards_art)):
                if not clean_flags[fi_idx] and cards_art[fi_idx] is not None:
                    src_f = (
                        _recolor_costume_frame(cropped_frames[fi_idx], masks[fi_idx], face_infos[fi_idx], costume_palette=costume_palette)
                        if costume_palette != "original"
                        else cropped_frames[fi_idx]
                    )
                    cards_art[fi_idx] = _enhance_oil_paint_face(
                        cards_art[fi_idx],
                        src_f,
                        masks[fi_idx],
                        face_infos[fi_idx],
                        art_style=art_style,
                        gfpgan_sess=gfpgan_sess,
                    )
                if ((fi_idx + 1) % 5 == 0) or (fi_idx + 1 == n_art):
                    pct_f = 68 + int(round(6 * ((fi_idx + 1) / float(n_art))))
                    _write_flipbook_progress(
                        progress_json,
                        pct_f,
                        "enhancing_faces",
                        label_f,
                        f"Enhancing face {fi_idx + 1}/{n_art}",
                        fi_idx + 1,
                        n_art,
                    )

    font_num = _load_card_font(28)
    backdrop_pil = Image.fromarray(_render_desk_backdrop(width, height, warm_wood=False), mode="RGB")
    thumb_wood_bg = _render_thumb_wood_backdrop(width, height) if flip_style == "thumb_flip" else backdrop_pil
    thumb_hands = _load_thumb_hands_pack(width) if flip_style == "thumb_flip" else {}

    span_hint = (
        max(2.0, end_sec - start_sec)
        if input_video
        else max(3.0, (len(cards_art) * (3 if len(cards_art) <= 12 else 1)) / max(2.0, flip_fps))
    )
    lyric_entries = _parse_lyrics_spec(lyrics_spec, span_hint)
    cover_hook_active = bool(cover_photo_hook and input_video and not is_stickman and not clean_flags[0] and not anonymize_any)
    cover_card_rgb = cropped_frames[0] if cover_hook_active else cards_art[0]

    # Precompute fixed L-bracket backdrop for desk_cards so registration corners remain anchored on desk
    desk_with_brackets = backdrop_pil.copy().convert("RGBA")
    _draw_table_registration_brackets(
        desk_with_brackets,
        int(round(width * 0.72)),
        int(round(height * 0.76)),
        width,
        height,
    )
    desk_with_brackets_rgb = desk_with_brackets.convert("RGB")

    bokeh_bg = _render_bokeh_shelf_backdrop(width, height, studio_bg=studio_bg) if flip_style == "cutout_puppets" else backdrop_pil
    if flip_style == "cutout_puppets":
        with concurrent.futures.ThreadPoolExecutor(max_workers=cpu_workers) as alpha_pool:
            cards_alpha = list(
                alpha_pool.map(
                    lambda item: _extract_subject_alpha_for_cutout(item[0], item[1], item[2]),
                    zip(cropped_frames, masks, clean_flags),
                )
            )
    else:
        cards_alpha = []
    shot_layouts: List[Optional[Tuple[float, float, float]]] = (
        _compute_cutout_shot_layouts(
            cropped_frames,
            cards_alpha,
            target_w=int(width * 0.72),
            target_h=int(height * 0.74),
            uniform_canvas=bool(input_grid),
            forced_shot_starts=forced_shot_starts,
        )
        if flip_style == "cutout_puppets"
        else []
    )
    cutout_dance_bg = bokeh_bg
    cutout_dance_bg_rgba = cutout_dance_bg.convert("RGBA") if flip_style == "cutout_puppets" else cutout_dance_bg

    if preview_only:
        n = len(cards_art)
        idxs = [int(i * (n - 1) / 3) if n > 1 else 0 for i in range(4)]
        th = 460
        tw = max(200, int(round(th * (width / height))))
        sheet = Image.new("RGB", (tw * 4 + 30, th + 20), (241, 245, 249))
        for k, c_idx in enumerate(idxs):
            if flip_style == "thumb_flip":
                nxt = cards_art[min(n - 1, c_idx + 1)]
                t_sample = (k / 3.0) * span_hint
                txt_sample = _get_lyric_at_time(lyric_entries, t_sample)
                use_art = cover_card_rgb if (k == 0 and cover_hook_active) else cards_art[c_idx]
                fr = _compose_thumb_flip_frame(
                    thumb_wood_bg,
                    use_art,
                    nxt,
                    k == 1,
                    width,
                    height,
                    progress=0.05 + k * 0.28,
                    page_text=txt_sample,
                    hands_pack=thumb_hands,
                    hand_enter=1.0,
                    bend_frac=1.0,
                    show_clip=True,
                    flip_phase=0.45 if k == 1 else 0.0,
                    card_seed=50 + k,
                    pad_shape=pad_shape,
                )
            elif flip_style == "solo_stickman":
                fr = Image.fromarray(cards_art[c_idx], mode="RGB")
            elif flip_style == "cutout_puppets":
                fr = _compose_cutout_puppet_frame(
                    cutout_dance_bg,
                    cards_art[c_idx],
                    cards_alpha[c_idx],
                    c_idx,
                    width,
                    height,
                    font_num,
                    seed=50 + k,
                    uniform_canvas=bool(input_grid),
                    shot_layout=shot_layouts[c_idx] if c_idx < len(shot_layouts) else None,
                )
            else:
                fr = _compose_desk_card_frame(
                    desk_with_brackets_rgb, cards_art[c_idx], c_idx, width, height, font_num, seed=50 + k
                )
            sheet.paste(fr.resize((tw, th), Image.Resampling.LANCZOS), (6 + k * (tw + 6), 10))
        os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
        sheet.save(output_path, format="PNG")
        for d in cleanup_dirs:
            if d and os.path.isdir(d):
                shutil.rmtree(d, ignore_errors=True)
        return

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    tmp_vid = tempfile.NamedTemporaryFile(suffix=".mp4", delete=False).name
    tmp_flip_wav = tempfile.NamedTemporaryFile(suffix=".wav", delete=False).name

    try:
        encode_cmd = [
            ffmpeg_bin, "-y",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{width}x{height}", "-r", str(output_fps), "-i", "pipe:0",
            "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
            tmp_vid,
        ]
        proc = subprocess.Popen(encode_cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
        assert proc.stdin is not None

        intro_dur = 0.0
        if include_intro:
            _write_flipbook_progress(
                progress_json,
                74,
                "building_intro",
                "Rendering Opening Intro",
                "Building scattered cards, knife-cut & tabletop showcase...",
            )
        if include_intro and flip_style == "desk_cards":
            intro_dur = _stream_desk_intro(
                proc_stdin=proc.stdin,
                cards_art=cards_art,
                card1_raw=cropped_frames[0],
                card1_mask=masks[0],
                backdrop_with_brackets=desk_with_brackets_rgb,
                font_num=font_num,
                total_w=width,
                total_h=height,
                fps=output_fps,
                n_cards=len(cards_art),
                is_clean_sheet=clean_flags[0],
            )
        elif include_intro and flip_style == "cutout_puppets":
            intro_dur = _stream_cutout_intro(
                proc_stdin=proc.stdin,
                cards_art=cards_art,
                cards_alpha=cards_alpha,
                bokeh_bg=bokeh_bg,
                font_num=font_num,
                total_w=width,
                total_h=height,
                fps=output_fps,
                uniform_canvas=bool(input_grid),
                shot_layouts=shot_layouts,
            )

        elif include_intro and flip_style == "thumb_flip":
            intro_lyric = _get_lyric_at_time(lyric_entries, 0.0)
            intro_dur = _stream_thumb_flip_intro(
                proc_stdin=proc.stdin,
                cover_art_rgb=cover_card_rgb,
                first_flip_rgb=cards_art[0],
                backdrop_pil=thumb_wood_bg,
                hands_pack=thumb_hands,
                cover_text=intro_lyric,
                total_w=width,
                total_h=height,
                fps=output_fps,
                pad_shape=pad_shape,
            )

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

        step_ranges: List[Tuple[int, int]] = []
        for step_idx in range(total_steps):
            end_f = max(prev_end_f + 1, int(round(((step_idx + 1) * target_flip_frames) / total_steps)))
            step_ranges.append((step_idx, end_f - prev_end_f))
            flip_times.append(flip_frames / float(output_fps))
            flip_frames += (end_f - prev_end_f)
            prev_end_f = end_f

        if flip_style == "thumb_flip":
            cur_f = 0
            for step_idx, step_count in step_ranges:
                c_idx = step_idx % n_cards
                if ((step_idx + 1) % 5 == 0) or (step_idx + 1 == total_steps):
                    pct_c = 78 + int(round(16 * ((step_idx + 1) / float(max(1, total_steps)))))
                    _write_flipbook_progress(
                        progress_json,
                        pct_c,
                        "composing_frames",
                        "Assembling Cutout Cards",
                        f"Composing & encoding card {step_idx + 1}/{total_steps}",
                        step_idx + 1,
                        total_steps,
                    )
                art = cover_card_rgb if (step_idx == 0 and cover_hook_active and not include_intro) else cards_art[c_idx]
                prev_art = cards_art[(c_idx - 1) % n_cards] if step_idx > 0 else None
                nxt_art = cards_art[(c_idx + 1) % n_cards]
                prog_now = step_idx / float(max(1, total_steps - 1))
                cur_t_sec = intro_dur + (cur_f / float(output_fps))
                cur_lyric = _get_lyric_at_time(lyric_entries, cur_t_sec) or _get_lyric_at_time(lyric_entries, cur_f / float(output_fps))
                for step_f in range(step_count):
                    t_frame = intro_dur + (cur_f / float(output_fps))
                    # Smooth multi-frame flip wave (`step_count >= 3`: hold crisp art cleanly on first ~40%, then sweep curling sheet smoothly over 3+ frames!)
                    if step_count >= 4:
                        hold_f = max(1, int(round(step_count * 0.42)))
                        if step_f < hold_f:
                            phase_now = 0.0
                            is_turning = False
                        else:
                            rem = max(1, step_count - hold_f)
                            turn_idx = step_f - hold_f
                            phase_now = 0.16 + 0.72 * (turn_idx / float(max(1, rem - 1))) if rem > 1 else 0.52
                            is_turning = True
                    else:
                        is_turning = (step_f == step_count - 1 and step_count >= 2)
                        phase_now = 0.52 if is_turning else 0.0

                    fr_out = _compose_thumb_flip_frame(
                        thumb_wood_bg,
                        art,
                        nxt_art,
                        is_turning,
                        width,
                        height,
                        progress=prog_now,
                        page_text=cur_lyric,
                        hands_pack=thumb_hands,
                        hand_enter=1.0,
                        bend_frac=1.0,
                        show_clip=True,
                        flip_phase=phase_now,
                        card_seed=20 + (step_idx % 7),
                        pad_shape=pad_shape,
                        prev_art_rgb=prev_art,
                        cam_time_sec=t_frame,
                        apply_handheld_motion=True,
                    )
                    proc.stdin.write(fr_out.tobytes())
                    cur_f += 1
        else:
            def _render_step_bytes(item: Tuple[int, int]) -> Tuple[int, bytes]:
                s_idx, s_cnt = item
                c_idx = s_idx % n_cards
                art = cover_card_rgb if (s_idx == 0 and cover_hook_active and not include_intro) else cards_art[c_idx]
                if flip_style == "cutout_puppets":
                    fr_img = _compose_cutout_puppet_frame(
                        cutout_dance_bg_rgba,
                        art,
                        cards_alpha[c_idx],
                        c_idx,
                        width,
                        height,
                        font_num,
                        seed=400 + s_idx,
                        uniform_canvas=bool(input_grid),
                        shot_layout=shot_layouts[c_idx] if c_idx < len(shot_layouts) else None,
                    )
                elif flip_style == "solo_stickman":
                    fr_img = Image.fromarray(art, mode="RGB")
                    if fr_img.size != (width, height):
                        fr_img = fr_img.resize((width, height), Image.Resampling.LANCZOS)
                else:
                    fr_img = _compose_desk_card_frame(
                        desk_with_brackets_rgb, art, c_idx, width, height, font_num, seed=200 + s_idx
                    )
                return s_cnt, fr_img.tobytes()

            batch_sz = min(12, max(4, cpu_workers * 2))
            with concurrent.futures.ThreadPoolExecutor(max_workers=cpu_workers) as comp_pool:
                for b0 in range(0, len(step_ranges), batch_sz):
                    batch = step_ranges[b0 : b0 + batch_sz]
                    rendered = list(comp_pool.map(_render_step_bytes, batch))
                    for bi, (s_cnt, out_bytes) in enumerate(rendered):
                        for _ in range(s_cnt):
                            proc.stdin.write(out_bytes)
                        s_idx = b0 + bi
                        if ((s_idx + 1) % 5 == 0) or (s_idx + 1 == total_steps):
                            pct_c = 78 + int(round(16 * ((s_idx + 1) / float(max(1, total_steps)))))
                            _write_flipbook_progress(
                                progress_json,
                                pct_c,
                                "composing_frames",
                                "Assembling Cutout Cards",
                                f"Composing & encoding card {s_idx + 1}/{total_steps}",
                                s_idx + 1,
                                total_steps,
                            )

        if flip_style == "thumb_flip":
            end_t_sec = intro_dur + (flip_frames / float(output_fps))
            end_lyric = _get_lyric_at_time(lyric_entries, end_t_sec) or _get_lyric_at_time(lyric_entries, flip_frames / float(output_fps))
            last_fr = _compose_thumb_flip_frame(
                thumb_wood_bg,
                cards_art[-1],
                None,
                False,
                width,
                height,
                progress=1.0,
                page_text=end_lyric,
                hands_pack=thumb_hands,
                hand_enter=1.0,
                bend_frac=1.0,
                show_clip=True,
                flip_phase=0.0,
                card_seed=99,
                pad_shape=pad_shape,
                prev_art_rgb=cards_art[-2] if len(cards_art) >= 2 else None,
                cam_time_sec=end_t_sec,
                apply_handheld_motion=True,
            )
        elif flip_style == "solo_stickman":
            last_fr = Image.fromarray(cards_art[-1], mode="RGB")
            if last_fr.size != (width, height):
                last_fr = last_fr.resize((width, height), Image.Resampling.LANCZOS)
        elif flip_style == "cutout_puppets":
            last_fr = _compose_cutout_puppet_frame(
                cutout_dance_bg,
                cards_art[-1],
                cards_alpha[-1],
                n_cards - 1,
                width,
                height,
                font_num,
                seed=999,
                uniform_canvas=bool(input_grid),
                shot_layout=shot_layouts[-1] if shot_layouts else None,
            )
        else:
            last_fr = _compose_desk_card_frame(
                desk_with_brackets_rgb, cards_art[-1], n_cards - 1, width, height, font_num, seed=999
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

        _write_flipbook_progress(
            progress_json,
            95,
            "encoding_audio",
            "Finalizing Video & Audio",
            "Muxing soundtrack & paper-flip sound effects...",
        )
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
            net_shift = (intro_dur if audio_sync == "sync_to_dance" else 0.0) + float(audio_offset_sec)
            delay_ms = max(0, int(round(net_shift * 1000.0))) if net_shift > 0.02 else 0
            seek_sec = max(0.0, -net_shift) if net_shift < -0.02 else 0.0
            song_input_args = (["-stream_loop", "-1"] if audio_sync == "loop_full" else []) + (
                ["-ss", f"{seek_sec:.3f}"] if seek_sec > 0.0 else []
            ) + ["-i", song_source]
            delay_filter = f"adelay={delay_ms}|{delay_ms}," if delay_ms > 0 else ""
            if audio_mode == "song_and_flip":
                mux_cmd = [
                    ffmpeg_bin, "-y",
                    "-i", tmp_vid,
                    *song_input_args,
                    "-i", tmp_flip_wav,
                    "-filter_complex",
                    f"[1:a]{delay_filter}apad=whole_dur={total_dur:.3f},atrim=0:{total_dur:.3f},asetpts=PTS-STARTPTS,volume=0.88,afade=t=out:st={fade_st:.3f}:d=1.0[s];[2:a]volume=0.65[f];[s][f]amix=inputs=2:duration=first:normalize=0[aout]",
                    "-map", "0:v:0", "-map", "[aout]",
                    "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart",
                    output_path,
                ]
            else:
                mux_cmd = [
                    ffmpeg_bin, "-y",
                    "-i", tmp_vid,
                    *song_input_args,
                    "-map", "0:v:0", "-map", "1:a:0",
                    "-af", f"{delay_filter}apad=whole_dur={total_dur:.3f},atrim=0:{total_dur:.3f},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.25,afade=t=out:st={fade_st:.3f}:d=1.0",
                    "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart",
                    output_path,
                ]
            res = subprocess.run(mux_cmd, capture_output=True, text=True)
            if res.returncode != 0:
                raise RuntimeError(f"FFmpeg audio mux failed: {res.stderr[-500:]}")
        else:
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
        for d in cleanup_dirs:
            if d and os.path.isdir(d):
                shutil.rmtree(d, ignore_errors=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input-video", default=None)
    parser.add_argument("--input-grid", default=None)
    parser.add_argument("--output", required=False, default=None)
    parser.add_argument("--grid-cols", type=int, default=3)
    parser.add_argument("--grid-rows", type=int, default=2)
    parser.add_argument("--start-sec", type=float, default=0.0)
    parser.add_argument("--end-sec", type=float, default=12.0)
    parser.add_argument("--flip-fps", type=float, default=5.0)
    parser.add_argument("--flip-style", choices=["desk_cards", "thumb_flip", "cutout_puppets", "solo_stickman"], default="desk_cards")
    parser.add_argument("--art-style", choices=["flat_comic", "pencil_ink", "color_pencil", "oil_paint", "oil_paint_warm", "oil_paint_gfpgan", "paper_sketch_blank", "stickman"], default="flat_comic")
    parser.add_argument("--aspect", choices=["9:16", "16:9", "1:1"], default="9:16")
    parser.add_argument("--isolate-subject", choices=["0", "1"], default="1")
    parser.add_argument("--anonymize-face", choices=["0", "1"], default="0")
    parser.add_argument("--include-intro", choices=["0", "1"], default="1")
    parser.add_argument("--crop-bottom", type=float, default=0.08)
    parser.add_argument("--audio-mode", choices=["song_and_flip", "song_only", "paper_asmr", "custom_audio", "mute"], default="song_and_flip")
    parser.add_argument("--custom-audio", default=None)
    parser.add_argument("--cover-photo-hook", choices=["0", "1"], default="1")
    parser.add_argument("--lyrics-spec", default=None)
    parser.add_argument("--lyrics-file", default=None)
    parser.add_argument("--pad-shape", choices=["wide_horizontal", "tall_portrait"], default="wide_horizontal")
    parser.add_argument("--isolation-backend", choices=["legacy", "sam2"], default="legacy")
    parser.add_argument("--sam2-clicks-json", default=None)
    parser.add_argument("--sam2-chunk-frames", type=int, default=60)
    parser.add_argument("--detect-shots-json", default=None)
    parser.add_argument("--detect-shots-dir", default=None)
    parser.add_argument("--progress-json", default=None)
    parser.add_argument("--studio-bg", choices=["warm_spotlight", "indigo_studio"], default="warm_spotlight")
    parser.add_argument("--face-style", choices=["drawn", "ghibli_painted", "minimal_clean"], default=None)
    parser.add_argument("--costume-palette", choices=["original", "emerald_gold", "crimson_rose", "royal_violet", "warm_saffron", "peacock_teal"], default="original")
    parser.add_argument("--stickman-type", choices=["classic_hollow", "cap_mascot", "hiphop_thin", "sketch_mannequin", "solid_line"], default="classic_hollow")
    parser.add_argument("--stickman-show-face", choices=["0", "1"], default="1")
    parser.add_argument("--audio-sync", choices=["sync_to_dance", "from_start", "loop_full"], default="from_start")
    parser.add_argument("--audio-offset-sec", type=float, default=0.0)
    parser.add_argument("--preview-only", action="store_true")
    parser.add_argument("--ffmpeg", default="ffmpeg")
    args = parser.parse_args()

    if args.detect_shots_json:
        if not args.input_video:
            raise ValueError("--detect-shots-json requires --input-video")
        detect_shots_for_video(
            ffmpeg_bin=args.ffmpeg,
            input_video=args.input_video,
            out_json_path=args.detect_shots_json,
            preview_dir=args.detect_shots_dir,
            start_sec=args.start_sec,
            end_sec=args.end_sec,
            flip_fps=args.flip_fps,
            crop_bottom_pct=max(0.0, min(0.28, args.crop_bottom)),
        )
        return

    if not args.output:
        raise ValueError("--output is required unless --detect-shots-json is specified")

    resolved_lyrics = args.lyrics_spec
    if args.lyrics_file and os.path.exists(args.lyrics_file):
        with open(args.lyrics_file, "r", encoding="utf-8") as lf:
            resolved_lyrics = lf.read()

    resolved_sam2_clicks = args.sam2_clicks_json
    if args.sam2_clicks_json and os.path.exists(args.sam2_clicks_json):
        with open(args.sam2_clicks_json, "r", encoding="utf-8") as cf:
            resolved_sam2_clicks = cf.read()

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
        anonymize_face=(args.anonymize_face == "1"),
        include_intro=(args.include_intro == "1"),
        crop_bottom_pct=max(0.0, min(0.28, args.crop_bottom)),
        audio_mode=args.audio_mode,
        custom_audio=args.custom_audio,
        cover_photo_hook=(args.cover_photo_hook == "1"),
        lyrics_spec=resolved_lyrics,
        pad_shape=args.pad_shape,
        preview_only=args.preview_only,
        ffmpeg_bin=args.ffmpeg,
        isolation_backend=args.isolation_backend,
        sam2_clicks_spec=resolved_sam2_clicks,
        sam2_chunk_frames=max(4, args.sam2_chunk_frames),
        progress_json=args.progress_json,
        studio_bg=args.studio_bg,
        face_style=args.face_style,
        costume_palette=args.costume_palette,
        stickman_type=args.stickman_type,
        stickman_show_face=(args.stickman_show_face == "1"),
        audio_sync=args.audio_sync,
        audio_offset_sec=max(-30.0, min(30.0, args.audio_offset_sec)),
    )
    _write_flipbook_progress(args.progress_json, 100, "completed", "Render Complete", "Flipbook video ready!")


if __name__ == "__main__":
    main()
