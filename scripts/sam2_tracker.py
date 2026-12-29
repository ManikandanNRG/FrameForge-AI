"""SAM 2 GPU Shot-by-Shot Video Tracker with Long-Shot Chunking & Mask Carry-Over.

Runs inside `.venv_sam2` (PyTorch + CUDA + SAM 2) and is invoked by
`scripts/sketch_flipbook.py` when `--isolation-backend sam2` is selected.
"""

import argparse
import gc
import json
import os
import shutil
import tempfile
import time
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np
from PIL import Image

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_CHECKPOINT = os.path.join(REPO_ROOT, ".venv_sam2", "checkpoints", "sam2.1_hiera_tiny.pt")
DEFAULT_CONFIG = "configs/sam2.1/sam2.1_hiera_t.yaml"


def split_shot_into_chunks(
    start_frame: int,
    end_frame: int,
    chunk_frames: int = 60,
    overlap: int = 1,
) -> List[Tuple[int, int, int]]:
    """Splits `[start_frame, end_frame)` into overlapping chunks for bounded VRAM usage.

    Returns a list of `(chunk_start, chunk_end, emit_offset)` tuples where:
    - `chunk_start .. chunk_end` are global frame indices fed into SAM 2 for that chunk.
    - `emit_offset` is the local index within the chunk from which frames are written
      (`0` on chunk 0, `overlap` on chunks >= 1 so boundary frames act purely as mask
      carry-over bridges without duplicate emission).
    """
    if end_frame <= start_frame:
        return []

    max_len = max(2, int(chunk_frames))
    ov = max(1, min(int(overlap), max_len - 1))
    total = end_frame - start_frame
    if total <= max_len:
        return [(start_frame, end_frame, 0)]

    chunks: List[Tuple[int, int, int]] = []
    cur = start_frame
    idx = 0
    while cur < end_frame:
        c_end = min(end_frame, cur + max_len)
        emit_offset = 0 if idx == 0 else ov
        chunks.append((cur, c_end, emit_offset))
        if c_end >= end_frame:
            break
        cur = c_end - ov
        idx += 1
    return chunks


def _mask_centroid(mask_bool: np.ndarray) -> Optional[Tuple[float, float]]:
    """Returns `(cx, cy)` centroid of a boolean mask, or `None` if empty."""
    ys, xs = np.where(mask_bool)
    if len(xs) == 0:
        return None
    return (float(xs.mean()), float(ys.mean()))


def _prepare_chunk_jpeg_dir(
    frame_paths: List[str],
    chunk_start: int,
    chunk_end: int,
    chunk_dir: str,
) -> None:
    """Stages sequential `00000.jpg ..` files for SAM 2 `init_state` (hardlinks JPEGs when possible)."""
    for local_i, global_i in enumerate(range(chunk_start, chunk_end)):
        src = frame_paths[global_i]
        dst = os.path.join(chunk_dir, f"{local_i:05d}.jpg")
        ext = os.path.splitext(src)[1].lower()
        if ext in (".jpg", ".jpeg"):
            try:
                os.link(src, dst)
            except OSError:
                shutil.copyfile(src, dst)
        else:
            Image.open(src).convert("RGB").save(dst, quality=95)


def _resolve_shot_points(
    shot: Dict[str, Any],
    width: int,
    height: int,
) -> Tuple[np.ndarray, np.ndarray]:
    """Resolves positive/negative click prompt arrays for frame 0 of a shot."""
    clicks = shot.get("clicks") or []
    pts: List[List[float]] = []
    lbls: List[int] = []
    for ck in clicks:
        if "xNorm" in ck and "yNorm" in ck:
            px = float(np.clip(float(ck["xNorm"]), 0.0, 1.0)) * max(1, width - 1)
            py = float(np.clip(float(ck["yNorm"]), 0.0, 1.0)) * max(1, height - 1)
        else:
            px = float(np.clip(float(ck.get("x", width * 0.5)), 0.0, max(1, width - 1)))
            py = float(np.clip(float(ck.get("y", height * 0.45)), 0.0, max(1, height - 1)))
        pts.append([px, py])
        lbls.append(1 if int(ck.get("label", 1)) >= 1 else 0)

    if not pts:
        pts.append([width * 0.5, height * 0.45])
        lbls.append(1)

    return np.array(pts, dtype=np.float32), np.array(lbls, dtype=np.int32)


def _resolve_shot_box(shot: Dict[str, Any], width: int, height: int) -> Optional[np.ndarray]:
    """Resolves optional `[x0, y0, x1, y1]` whole-person prompt box for frame 0 of a shot."""
    raw_box = shot.get("box")
    if not isinstance(raw_box, (list, tuple)) or len(raw_box) != 4:
        return None
    x0 = float(np.clip(float(raw_box[0]), 0.0, max(1, width - 1)))
    y0 = float(np.clip(float(raw_box[1]), 0.0, max(1, height - 1)))
    x1 = float(np.clip(float(raw_box[2]), 0.0, max(1, width - 1)))
    y1 = float(np.clip(float(raw_box[3]), 0.0, max(1, height - 1)))
    if x1 <= x0 + 8.0 or y1 <= y0 + 8.0:
        return None
    return np.array([x0, y0, x1, y1], dtype=np.float32)


def _select_whole_mask_for_click(
    image_predictor: Any,
    frame_path: str,
    pts_arr: np.ndarray,
    lbl_arr: np.ndarray,
) -> Optional[np.ndarray]:
    """When no skeleton box exists, evaluates 3 SAM 2 mask scales & picks the whole-object mask containing the click."""
    rgb = np.asarray(Image.open(frame_path).convert("RGB"))
    image_predictor.set_image(rgb)
    masks, scores, _ = image_predictor.predict(
        point_coords=pts_arr,
        point_labels=lbl_arr,
        multimask_output=True,
    )
    if len(masks) == 0:
        return None
    max_sc = float(np.max(scores))
    valid_cands: List[Tuple[float, float, int]] = []
    for idx, (mk, sc) in enumerate(zip(masks, scores)):
        area = float((mk > 0).mean())
        if float(sc) >= max(0.32, max_sc * 0.55) and 0.025 <= area <= 0.72:
            valid_cands.append((area, float(sc), idx))
    if valid_cands:
        # Prefer whole-body/garment scale (largest valid area) rather than tiny stripe/limb sub-part
        _, _, pick_idx = max(valid_cands, key=lambda t: (t[0], t[1]))
        return (masks[pick_idx] > 0).astype(bool)
    return (masks[int(np.argmax(scores))] > 0).astype(bool)


def _write_progress_json(
    progress_json: Optional[str],
    percent: int,
    stage: str,
    stage_label: str,
    detail: str,
    current_step: int = 0,
    total_steps: int = 0,
    shot_index: Optional[int] = None,
    total_shots: Optional[int] = None,
) -> None:
    """Atomically writes structured tracking progress JSON (never fails the render on transient read locks)."""
    if not progress_json:
        return
    try:
        parent = os.path.dirname(os.path.abspath(progress_json))
        os.makedirs(parent, exist_ok=True)
        payload: Dict[str, Any] = {
            "percent": max(0, min(100, int(percent))),
            "stage": stage,
            "stageLabel": stage_label,
            "detail": detail,
            "currentStep": int(current_step),
            "totalSteps": int(total_steps),
            "updatedAt": time.time(),
        }
        if shot_index is not None:
            payload["shotIndex"] = int(shot_index)
        if total_shots is not None:
            payload["totalShots"] = int(total_shots)
        tmp_p = f"{progress_json}.tmp.{os.getpid()}"
        with open(tmp_p, "w", encoding="utf-8") as pf:
            json.dump(payload, pf)
        os.replace(tmp_p, progress_json)
    except Exception:
        pass


def _prefer_fp16_autocast(device: str) -> bool:
    """Uses FP16 only on Tensor-Core GPUs; Turing GTX 16xx runs native FP32 ~3.4x faster than FP16 autocast."""
    if device != "cuda":
        return False
    try:
        import torch
        cap = torch.cuda.get_device_capability(0)
        name = torch.cuda.get_device_name(0).upper()
        if cap < (7, 0) or "GTX 16" in name or "GTX " in name:
            return False
        return True
    except Exception:
        return False


def _write_mask_png(mask_bool: np.ndarray, out_path: str) -> None:
    """Cleans tiny motion-blur pinholes from SAM 2 masks without closing large arm-loop cutouts, then writes PNG."""
    h, w = mask_bool.shape[:2]
    u8 = mask_bool.astype(np.uint8) * 255
    u8 = cv2.morphologyEx(u8, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    contours, hierarchy = cv2.findContours(u8, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    if hierarchy is not None and len(hierarchy) > 0:
        max_hole_area = float(h * w) * 0.0012
        for c_idx, cnt in enumerate(contours):
            if hierarchy[0][c_idx][3] != -1 and cv2.contourArea(cnt) < max_hole_area:
                cv2.drawContours(u8, [cnt], -1, 255, thickness=-1)
    cv2.imwrite(out_path, u8, [cv2.IMWRITE_PNG_COMPRESSION, 1])


def track_shots_with_sam2(
    frames_dir: str,
    shots: List[Dict[str, Any]],
    out_masks_dir: str,
    checkpoint_path: str = DEFAULT_CHECKPOINT,
    model_cfg: str = DEFAULT_CONFIG,
    chunk_frames: int = 60,
    offload_to_cpu: bool = True,
    progress_json: Optional[str] = None,
    progress_start_pct: int = 15,
    progress_end_pct: int = 56,
) -> Dict[str, Any]:
    """Tracks every shot across all frames, splitting long shots into chunks with mask carry-over."""
    import torch
    from sam2.build_sam import build_sam2_video_predictor

    if not os.path.exists(checkpoint_path):
        raise FileNotFoundError(f"SAM 2 checkpoint not found: {checkpoint_path}")

    frame_files = sorted(
        f for f in os.listdir(frames_dir) if f.lower().endswith((".jpg", ".jpeg", ".png"))
    )
    if not frame_files:
        raise ValueError(f"No frames found in {frames_dir}")

    frame_paths = [os.path.join(frames_dir, f) for f in frame_files]
    with Image.open(frame_paths[0]) as im0:
        width, height = im0.size

    os.makedirs(out_masks_dir, exist_ok=True)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    use_fp16 = _prefer_fp16_autocast(device)
    if device == "cuda":
        torch.backends.cudnn.benchmark = True
        torch.cuda.reset_peak_memory_stats()

    active_shots = [s for s in shots if not s.get("skip")]
    total_active_shots = max(1, len(active_shots))
    total_target_frames = max(
        1,
        sum(
            max(0, min(len(frame_paths), int(s.get("endFrame", len(frame_paths)))) - max(0, min(len(frame_paths), int(s.get("startFrame", 0)))))
            for s in active_shots
        ),
    )

    _write_progress_json(
        progress_json,
        max(1, progress_start_pct - 2),
        "sam2_loading",
        "Loading SAM 2 Model (GPU)",
        f"Initializing {total_active_shots} shot(s) · {total_target_frames} frames",
        current_step=0,
        total_steps=total_target_frames,
        shot_index=1,
        total_shots=total_active_shots,
    )

    t_start = time.perf_counter()
    predictor = build_sam2_video_predictor(model_cfg, checkpoint_path, device=device)
    from sam2.sam2_image_predictor import SAM2ImagePredictor
    image_predictor = SAM2ImagePredictor(predictor)
    t_loaded = time.perf_counter()

    chunks_total = 0
    frames_tracked = 0
    shots_tracked = 0

    try:
        for shot in shots:
            s_idx = int(shot.get("shotIndex", 0))
            f_start = max(0, min(len(frame_paths), int(shot.get("startFrame", 0))))
            f_end = max(f_start, min(len(frame_paths), int(shot.get("endFrame", len(frame_paths)))))
            if f_end <= f_start:
                continue

            if shot.get("skip"):
                empty_mask = np.zeros((height, width), dtype=bool)
                for gi in range(f_start, f_end):
                    _write_mask_png(empty_mask, os.path.join(out_masks_dir, f"{gi + 1:05d}.png"))
                continue

            pts_arr, lbl_arr = _resolve_shot_points(shot, width, height)
            box_arr = _resolve_shot_box(shot, width, height)
            prefer_whole = bool(shot.get("preferWholeMask", False)) and box_arr is None
            init_whole_mask: Optional[np.ndarray] = None
            if prefer_whole:
                with torch.inference_mode():
                    ctx_im = (
                        torch.autocast("cuda", dtype=torch.float16)
                        if use_fp16
                        else torch.inference_mode()
                    )
                    with ctx_im:
                        init_whole_mask = _select_whole_mask_for_click(
                            image_predictor, frame_paths[f_start], pts_arr, lbl_arr
                        )

            chunks = split_shot_into_chunks(f_start, f_end, chunk_frames=chunk_frames, overlap=1)
            shots_tracked += 1

            carry_mask: Optional[np.ndarray] = None
            last_centroid: Optional[Tuple[float, float]] = None

            for c_idx, (c_start, c_end, emit_offset) in enumerate(chunks):
                chunks_total += 1
                tmp_chunk_dir = tempfile.mkdtemp(prefix=f"sam2_s{s_idx}_c{c_idx}_")
                state = None
                try:
                    _prepare_chunk_jpeg_dir(frame_paths, c_start, c_end, tmp_chunk_dir)
                    pct_now = progress_start_pct + int(
                        round((progress_end_pct - progress_start_pct) * (frames_tracked / float(total_target_frames)))
                    )
                    _write_progress_json(
                        progress_json,
                        pct_now,
                        "sam2_tracking",
                        "SAM 2 GPU Tracking",
                        f"Shot {shots_tracked}/{total_active_shots} · Part {c_idx + 1}/{len(chunks)} · Frame {frames_tracked}/{total_target_frames}",
                        current_step=frames_tracked,
                        total_steps=total_target_frames,
                        shot_index=shots_tracked,
                        total_shots=total_active_shots,
                    )
                    state_offload_modes = [False, True] if device == "cuda" else [offload_to_cpu]
                    chunk_masks_out: Optional[List[Tuple[int, np.ndarray]]] = None
                    last_chunk_mask: Optional[np.ndarray] = None
                    for attempt_state_offload in state_offload_modes:
                        state = None
                        try:
                            with torch.inference_mode():
                                ctx = (
                                    torch.autocast("cuda", dtype=torch.float16)
                                    if use_fp16
                                    else torch.inference_mode()
                                )
                                with ctx:
                                    state = predictor.init_state(
                                        video_path=tmp_chunk_dir,
                                        offload_video_to_cpu=offload_to_cpu,
                                        offload_state_to_cpu=attempt_state_offload,
                                    )
                                    if c_idx == 0:
                                        if init_whole_mask is not None and bool(init_whole_mask.any()):
                                            predictor.add_new_mask(
                                                inference_state=state,
                                                frame_idx=0,
                                                obj_id=1,
                                                mask=init_whole_mask.astype(bool),
                                            )
                                        else:
                                            predictor.add_new_points_or_box(
                                                inference_state=state,
                                                frame_idx=0,
                                                obj_id=1,
                                                points=pts_arr,
                                                labels=lbl_arr,
                                                box=box_arr,
                                            )
                                    elif carry_mask is not None and bool(carry_mask.any()):
                                        predictor.add_new_mask(
                                            inference_state=state,
                                            frame_idx=0,
                                            obj_id=1,
                                            mask=carry_mask.astype(bool),
                                        )
                                    else:
                                        # Fallback if boundary mask became completely empty
                                        fb_pt = (
                                            np.array([[last_centroid[0], last_centroid[1]]], dtype=np.float32)
                                            if last_centroid is not None
                                            else pts_arr
                                        )
                                        fb_lbl = (
                                            np.array([1], dtype=np.int32) if last_centroid is not None else lbl_arr
                                        )
                                        predictor.add_new_points_or_box(
                                            inference_state=state,
                                            frame_idx=0,
                                            obj_id=1,
                                            points=fb_pt,
                                            labels=fb_lbl,
                                        )

                                    chunk_masks_out = []
                                    last_chunk_mask = None
                                    for out_frame_idx, _obj_ids, out_mask_logits in predictor.propagate_in_video(state):
                                        mask_bool = (out_mask_logits[0] > 0.0).squeeze().detach().cpu().numpy().astype(bool)
                                        if mask_bool.shape != (height, width):
                                            mask_bool = cv2.resize(
                                                mask_bool.astype(np.uint8),
                                                (width, height),
                                                interpolation=cv2.INTER_NEAREST,
                                            ).astype(bool)
                                        last_chunk_mask = mask_bool
                                        c_pt = _mask_centroid(mask_bool)
                                        if c_pt is not None:
                                            last_centroid = c_pt
                                        if out_frame_idx >= emit_offset:
                                            chunk_masks_out.append((c_start + out_frame_idx, mask_bool))
                            break
                        except torch.cuda.OutOfMemoryError:
                            if state is not None:
                                try:
                                    predictor.reset_state(state)
                                except Exception:
                                    pass
                                state = None
                            gc.collect()
                            torch.cuda.empty_cache()
                            if attempt_state_offload:
                                raise

                    if chunk_masks_out:
                        for global_idx, mask_bool in chunk_masks_out:
                            _write_mask_png(
                                mask_bool,
                                os.path.join(out_masks_dir, f"{global_idx + 1:05d}.png"),
                            )
                            frames_tracked += 1
                            if (frames_tracked % 3 == 0) or (frames_tracked == total_target_frames):
                                pct_now = progress_start_pct + int(
                                    round((progress_end_pct - progress_start_pct) * (frames_tracked / float(total_target_frames)))
                                )
                                _write_progress_json(
                                    progress_json,
                                    pct_now,
                                    "sam2_tracking",
                                    "SAM 2 GPU Tracking",
                                    f"Shot {shots_tracked}/{total_active_shots} · Part {c_idx + 1}/{len(chunks)} · Frame {frames_tracked}/{total_target_frames}",
                                    current_step=frames_tracked,
                                    total_steps=total_target_frames,
                                    shot_index=shots_tracked,
                                    total_shots=total_active_shots,
                                )

                    carry_mask = last_chunk_mask
                finally:
                    if state is not None:
                        try:
                            predictor.reset_state(state)
                        except Exception:
                            pass
                        del state
                    shutil.rmtree(tmp_chunk_dir, ignore_errors=True)
                    gc.collect()
                    if device == "cuda":
                        torch.cuda.empty_cache()
    finally:
        del image_predictor
        del predictor
        gc.collect()
        if device == "cuda":
            torch.cuda.empty_cache()

    t_done = time.perf_counter()
    peak_alloc = round(torch.cuda.max_memory_allocated() / (1024.0 * 1024.0), 2) if device == "cuda" else 0.0
    peak_resv = round(torch.cuda.max_memory_reserved() / (1024.0 * 1024.0), 2) if device == "cuda" else 0.0

    return {
        "device": torch.cuda.get_device_name(0) if device == "cuda" else "cpu",
        "precision": "fp16" if use_fp16 else "fp32",
        "checkpoint": checkpoint_path,
        "chunkFrames": chunk_frames,
        "offloadToCpu": offload_to_cpu,
        "shotsTracked": shots_tracked,
        "chunksTotal": chunks_total,
        "framesTracked": frames_tracked,
        "loadSec": round(t_loaded - t_start, 3),
        "trackSec": round(t_done - t_loaded, 3),
        "totalSec": round(t_done - t_start, 3),
        "peakVramAllocatedMb": peak_alloc,
        "peakVramReservedMb": peak_resv,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--frames-dir", required=True)
    parser.add_argument("--shots-json", required=True)
    parser.add_argument("--out-masks-dir", required=True)
    parser.add_argument("--checkpoint", default=DEFAULT_CHECKPOINT)
    parser.add_argument("--model-cfg", default=DEFAULT_CONFIG)
    parser.add_argument("--chunk-frames", type=int, default=60)
    parser.add_argument("--no-offload", action="store_true")
    parser.add_argument("--stats-json", default=None)
    parser.add_argument("--progress-json", default=None)
    parser.add_argument("--progress-start-pct", type=int, default=15)
    parser.add_argument("--progress-end-pct", type=int, default=56)
    args = parser.parse_args()

    with open(args.shots_json, "r", encoding="utf-8") as sf:
        shots_payload = json.load(sf)
    shots = shots_payload.get("shots", shots_payload) if isinstance(shots_payload, dict) else shots_payload

    stats = track_shots_with_sam2(
        frames_dir=args.frames_dir,
        shots=shots,
        out_masks_dir=args.out_masks_dir,
        checkpoint_path=args.checkpoint,
        model_cfg=args.model_cfg,
        chunk_frames=max(4, args.chunk_frames),
        offload_to_cpu=not args.no_offload,
        progress_json=args.progress_json,
        progress_start_pct=args.progress_start_pct,
        progress_end_pct=args.progress_end_pct,
    )
    if args.stats_json:
        os.makedirs(os.path.dirname(os.path.abspath(args.stats_json)), exist_ok=True)
        with open(args.stats_json, "w", encoding="utf-8") as outf:
            json.dump(stats, outf, indent=2)
    print(json.dumps(stats))


if __name__ == "__main__":
    main()
