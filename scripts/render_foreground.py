"""Paint a desk that belongs on the loft plates.

The desk is a foreground layer: opaque in front of the person, so the real
desk and the lower body disappear behind furniture that shares the plate's
floor colour and the window's light. Run from the repo root:

    python3 scripts/render_foreground.py
"""

from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
SETS = ("loft-window", "loft-wall", "loft-evening")

# Far edge is where the arms are meant to meet the desk. Near edge is the
# camera side, with a short lip so the surface has thickness.
FAR_Y = 0.76
FAR_X0 = 0.07
FAR_X1 = 0.93
NEAR_Y = 0.962


def median_patch(im: np.ndarray, y0: float, y1: float, x0: float, x1: float) -> np.ndarray:
    h, w = im.shape[:2]
    patch = im[int(h * y0) : int(h * y1), int(w * x0) : int(w * x1)]
    return np.median(patch.reshape(-1, 3), axis=0)


def inside_tri(px, py, a, b, c) -> np.ndarray:
    # Positive orientation. a, b, c are (x, y) in pixels.
    cross = lambda p, q, r: (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    c1 = cross(a, b, (px, py))
    c2 = cross(b, c, (px, py))
    c3 = cross(c, a, (px, py))
    return (c1 >= 0) & (c2 >= 0) & (c3 >= 0) | (c1 <= 0) & (c2 <= 0) & (c3 <= 0)


def render(plate_path: Path, out_path: Path) -> None:
    im = np.asarray(Image.open(plate_path).convert("RGB")).astype(np.float32)
    h, w = im.shape[:2]
    floor = median_patch(im, 0.84, 0.88, 0.40, 0.60)
    wall = median_patch(im, 0.30, 0.55, 0.03, 0.10)
    # A horizontal top facing the window sits between the wall and the floor,
    # a little warm so it reads as a surface rather than more floor.
    base = floor * 0.35 + wall * 0.65
    base = base * np.array([1.02, 0.99, 0.96], dtype=np.float32)
    print(f"{plate_path.name} floor {floor.round(1).tolist()} wall {wall.round(1).tolist()} desk {base.round(1).tolist()}")

    ys, xs = np.mgrid[0:h, 0:w]
    far_l = (FAR_X0 * w, FAR_Y * h)
    far_r = (FAR_X1 * w, FAR_Y * h)
    near_r = (w - 1.0, NEAR_Y * h)
    near_l = (0.0, NEAR_Y * h)
    top = inside_tri(xs, ys, far_l, far_r, near_r) | inside_tri(xs, ys, far_l, near_r, near_l)
    lip = ys >= NEAR_Y * h

    # 0 at the far edge (toward the window), 1 at the lip.
    span = max(1.0, NEAR_Y * h - FAR_Y * h)
    along = np.clip((ys - FAR_Y * h) / span, 0.0, 1.0)
    across = (xs / w - 0.5)
    # Soft falloff only. No repeating grain: a sine reads as a sticker.
    light = 1.08 - 0.12 * along - 0.04 * np.abs(across)
    light += 0.05 * (1.0 - np.clip(np.abs(across) * 2.0, 0.0, 1.0)) * (1.0 - along)
    rng = np.random.default_rng(7)
    grain = rng.normal(0.0, 0.6, size=(h, w))
    # The floor's own fine variation, so the top is not a flat fill.
    floor_crop = im[int(h * 0.86) : int(h * 0.98), int(w * 0.2) : int(w * 0.8)]
    floor_small = np.asarray(Image.fromarray(floor_crop.astype(np.uint8)).resize((w // 4, h // 4), Image.BILINEAR)).astype(np.float32)
    floor_blur = np.asarray(Image.fromarray(floor_small.astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius=6))).astype(np.float32)
    detail = floor_small - floor_blur
    detail_img = Image.fromarray(np.clip(detail + 128, 0, 255).astype(np.uint8)).resize((w, h), Image.BILINEAR)
    detail = np.asarray(detail_img).astype(np.float32) - 128
    rgb = base.reshape(1, 1, 3) * light[..., None] + grain[..., None] + detail * 0.22
    # A soft shade just inside the far edge, where a body would block the window.
    dist_far_early = ys - FAR_Y * h
    ao = np.clip(1.0 - dist_far_early / 48.0, 0.0, 1.0)
    rgb *= (1.0 - ao[..., None] * 0.10)
    # Bevel on the far edge: a dark line, then a thin highlight on the top.
    dist_far = ys - FAR_Y * h
    rgb *= np.where((dist_far >= 0) & (dist_far < 2.0), 0.78, 1.0)[..., None]
    rgb *= np.where((dist_far >= 2.0) & (dist_far < 5.0), 1.05, 1.0)[..., None]
    lip_shade = np.where(lip, 0.74, 1.0)
    rgb *= lip_shade[..., None]
    rgb = np.clip(rgb, 0, 255)

    alpha = np.zeros((h, w), dtype=np.float32)
    alpha[top | lip] = 255
    # Feather only the side edges, not the far edge the arms rest on.
    side = (xs < 3) | (xs > w - 4)
    alpha[side & (top | lip)] *= 0.0

    rgba = np.dstack([rgb, alpha]).astype(np.uint8)
    image = Image.fromarray(rgba, "RGBA").filter(ImageFilter.GaussianBlur(radius=0.6))
    image.save(out_path, "PNG", optimize=True)
    print(f"  wrote {out_path.name} {image.size}")


def main() -> None:
    for name in SETS:
        render(ROOT / "public" / "sets" / f"{name}.jpg", ROOT / "public" / "sets" / f"{name}-desk.png")


if __name__ == "__main__":
    main()
