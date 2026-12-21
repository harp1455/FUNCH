#!/usr/bin/env python3
"""Character art for the game (docs/handoff/02-character-art-nai.md §4, §6).

Two steps, so a person can check the cut-outs before anything is fitted:

  python3 tools/art/prepare.py cut <in_dir> <out_dir>
      Cuts the background out of every PNG in <in_dir> (rembg, model isnet-anime: made for anime
      art) and writes transparent PNGs of the same names to <out_dir>. Needs `pip install rembg
      onnxruntime` (SciPy comes with it); the model downloads once (about 170 MB).
      A picture on a white background is then cleaned against that white (clean_white): white
      left over at the figure's edge goes, white parts of the figure that the model took for
      background (a bandage, a highlight) come back, and the edge loses its white fringe.

  python3 tools/art/prepare.py fit <cut_dir> <spec.json> <out_dir>
      Places each cut-out on its canvas as tools/art/characters.json says (scale, then where its
      top-left goes, optionally mirrored) and writes `<key>.webp` to <out_dir> (assets/characters/).
      Where the figure runs into an edge (the source's own edge or the canvas's) its alpha fades
      out over a short band, so a cut never shows as a hard line. No metadata is written: NAI's
      prompt chunks never reach the repository.

Pillow and NumPy apart from `cut`. Observations only: it does not judge the art.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

# Fade bands, as a fraction of the dimension across the edge: the bottom fades longer, like a
# standing portrait running off the screen.
FADE = {'left': 0.06, 'right': 0.06, 'top': 0.04, 'bottom': 0.10}
# A side is "touched" when this much alpha reaches its outermost 2 px.
TOUCH_ALPHA = 24
# clean_white: a channel at or above WHITE counts as background white; the picture is on white when
# at least WHITE_BORDER of the outermost pixels the model cut away are white; an enclosed see-through patch is part of the
# figure when less than PATCH_WHITE of it is pure white (all channels >= 250); alpha at or above
# SOLID is made fully opaque. A pocket of white the line art closes off at the figure's edge (between
# hair spikes) is background when it lies within POCKET_REACH px of the outside, is at most
# POCKET_MAX px, and the 2 px around it are dark (mean brightness under POCKET_RING: the hair and
# its outline, where a white part of the figure such as reflective tape sits among light colours).
# White reached from the picture's edge that the model kept is still part of the figure when it does
# not touch white the model cut away and less than EDGE_PAPER of it is pure white (>= 254): painted
# white at the edge (reflective tape running off the picture) is never as flat as the paper. Pixels
# within FRINGE px of background the cleanup cut away lose the white they were blended with.
WHITE = 245
POCKET_REACH = 8
POCKET_MAX = 1500
POCKET_RING = 125
WHITE_BORDER = 0.9
PATCH_WHITE = 0.2
SOLID = 235
EDGE_PAPER = 0.5
FRINGE = 2


def touched(a: Image.Image) -> dict:
    """Which sides of an alpha band the figure reaches."""
    w, h = a.size
    def hit(box):
        return a.crop(box).getextrema()[1] >= TOUCH_ALPHA
    return {
        'left': hit((0, 0, 2, h)), 'right': hit((w - 2, 0, w, h)),
        'top': hit((0, 0, w, 2)), 'bottom': hit((0, h - 2, w, h)),
    }


def fade(im: Image.Image, sides: dict) -> Image.Image:
    """Multiplies alpha by a linear ramp on each touched side."""
    w, h = im.size
    k = np.ones((h, w), dtype=np.float32)
    xs, ys = np.arange(w, dtype=np.float32) + 0.5, np.arange(h, dtype=np.float32) + 0.5
    ramps = {
        'left': (xs / max(1, round(FADE['left'] * w)))[None, :],
        'right': (xs[::-1] / max(1, round(FADE['right'] * w)))[None, :],
        'top': (ys / max(1, round(FADE['top'] * h)))[:, None],
        'bottom': (ys[::-1] / max(1, round(FADE['bottom'] * h)))[:, None],
    }
    for side, r in ramps.items():
        if sides[side]:
            k = np.minimum(k, np.clip(r, 0, 1))
    rgba = np.array(im, dtype=np.uint8)
    rgba[..., 3] = (rgba[..., 3].astype(np.float32) * k).round().astype(np.uint8)
    return Image.fromarray(rgba, 'RGBA')


def fit(cut_dir: Path, spec_path: Path, out_dir: Path) -> None:
    spec = json.loads(spec_path.read_text(encoding='utf-8'))
    out_dir.mkdir(parents=True, exist_ok=True)
    for o in spec['outputs']:
        src = Image.open(cut_dir / o['src']).convert('RGBA')
        src = fade(src, touched(src.getchannel('A')))
        if o.get('flip'):
            src = src.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        s = o.get('scale', 1)
        if s != 1:
            src = src.resize((round(src.width * s), round(src.height * s)), Image.Resampling.LANCZOS)
        cw, ch = o['canvas']
        canvas = Image.new('RGBA', (cw, ch), (0, 0, 0, 0))
        x, y = o.get('at', [0, 0])
        # alpha_composite needs a non-negative destination: crop the source instead.
        sx, sy = max(0, -x), max(0, -y)
        canvas.alpha_composite(src.crop((sx, sy, src.width, src.height)), dest=(max(0, x), max(0, y)))
        canvas = fade(canvas, touched(canvas.getchannel('A')))
        path = out_dir / f"{o['key']}.webp"
        canvas.save(path, 'WEBP', quality=o.get('quality', 88), method=6, exact=False)
        print(f"{path}  {cw}x{ch}  {path.stat().st_size // 1024} KB  from {o['src']}")


def edge_labels(lab: np.ndarray) -> np.ndarray:
    """The labels of the components that reach the picture's outermost pixels."""
    e = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    return e[e > 0]


def on_white(rgb: np.ndarray, alpha: np.ndarray) -> bool:
    """Whether the background the model cut away at the picture's edge is (nearly all) white."""
    rim = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
    gone = np.concatenate([alpha[0], alpha[-1], alpha[:, 0], alpha[:, -1]]) < 128
    return bool(gone.any()) and float((rim[gone].min(axis=1) >= WHITE).mean()) >= WHITE_BORDER


def edge_white(rgb: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    """White reached from the picture's edge through white that is background (see EDGE_PAPER), as a mask."""
    from scipy import ndimage
    low = rgb.min(axis=2)
    white = low >= WHITE
    lab, _ = ndimage.label(white)
    out = np.isin(lab, edge_labels(lab))
    cut_away = white & (alpha < 128)
    kept, _ = ndimage.label(out & (alpha >= 128))
    for i, sl in enumerate(ndimage.find_objects(kept), 1):
        box = tuple(slice(max(0, d.start - 1), d.stop + 1) for d in sl)
        m = kept[box] == i
        ring = ndimage.binary_dilation(m) & ~m
        if not (cut_away[box] & ring).any() and (low[box][m] >= 254).mean() < EDGE_PAPER:
            out[box] &= ~m
    return out


def pockets(rgb: np.ndarray, a: np.ndarray) -> np.ndarray:
    """White pockets closed off by dark line art at the figure's edge (see POCKET_*), as a mask."""
    from scipy import ndimage
    lab0, _ = ndimage.label(a < 128)
    outside = np.isin(lab0, edge_labels(lab0))
    near = ndimage.binary_dilation(outside, iterations=POCKET_REACH)
    low, lum = rgb.min(axis=2), rgb.mean(axis=2)
    lab, _ = ndimage.label((low >= 235) & (a >= 128))
    out = np.zeros(a.shape, dtype=bool)
    for i, sl in enumerate(ndimage.find_objects(lab), 1):
        m = lab[sl] == i
        n = int(m.sum())
        if n < 6 or n > POCKET_MAX or not near[sl][m].any():
            continue
        if low[sl][m].mean() < WHITE or (low[sl][m] >= 250).mean() < 0.5:
            continue
        box = tuple(slice(max(0, d.start - 3), d.stop + 3) for d in sl)
        mm = lab[box] == i
        ring = ndimage.binary_dilation(mm, iterations=2) & ~mm & ~outside[box]
        if ring.any() and lum[box][ring].mean() < POCKET_RING:
            out[box] |= mm
    return out


def clean_white(rgb: np.ndarray, alpha: np.ndarray) -> tuple:
    """
    Corrects a cut-out of a picture drawn on white, given the original colours and the model's alpha:
    1. white reached from the picture's edge through white is background: alpha 0 (bits of
       background the model kept, such as white between an arm and the body that opens to the
       edge), unless it is painted white running off the picture (EDGE_PAPER); so are small white
       pockets the line art closes off at the edge (between hair spikes); the pixels around what
       was cut away keep only as much alpha as they are darker than white, so no pale halo is left;
    2. a see-through patch enclosed by the figure that is not mostly pure white is part of the
       figure (a bandage, an eye's white, a highlight): alpha 255; white patches stay out (background
       caught between the arms);
    3. alpha at or above SOLID becomes 255, so the figure is never faintly see-through;
    4. each part-transparent pixel's colour is un-blended from the white it was drawn over, so
       the edge carries no white fringe on a dark screen.
    """
    from scipy import ndimage  # comes with rembg
    a = alpha.astype(np.float32)
    a[edge_white(rgb, alpha)] = 0
    a[pockets(rgb, a)] = 0
    gone = (alpha >= 128) & (a == 0)
    near = ndimage.binary_dilation(gone, iterations=FRINGE) & ~gone & (a > 0)
    a[near] = np.minimum(a[near], 255.0 - rgb.min(axis=2)[near])
    see = a < 250
    lab, k = ndimage.label(see)
    if k:
        pure = ndimage.mean(rgb.min(axis=2) >= 250, lab, np.arange(1, k + 1))
        keep = np.zeros(k + 1, dtype=bool)
        keep[1:] = pure < PATCH_WHITE
        keep[edge_labels(lab)] = False
        a[keep[lab]] = 255
    a[a >= SOLID] = 255
    out = rgb.astype(np.float32)
    semi = (a > 0) & (a < 255)
    k_ = (a[semi] / 255.0)[:, None]
    out[semi] = np.clip((out[semi] - (1 - k_) * 255.0) / k_, 0, 255)
    return out.round().astype(np.uint8), a.round().astype(np.uint8)


def cut(in_dir: Path, out_dir: Path) -> None:
    from rembg import new_session, remove  # optional dependency, only for this step
    session = new_session('isnet-anime')
    out_dir.mkdir(parents=True, exist_ok=True)
    for f in sorted(in_dir.glob('*.png')):
        src = Image.open(f).convert('RGBA')
        model = np.array(remove(src, session=session), dtype=np.uint8)
        rgb = np.array(src, dtype=np.uint8)[..., :3]
        note = ''
        if on_white(rgb, model[..., 3]):
            rgb, a = clean_white(rgb, model[..., 3])
            model = np.dstack([rgb, a])
            note = '  (cleaned against white)'
        Image.fromarray(model, 'RGBA').save(out_dir / f.name)
        print(f'{out_dir / f.name}{note}')


if __name__ == '__main__':
    if len(sys.argv) == 4 and sys.argv[1] == 'cut':
        cut(Path(sys.argv[2]), Path(sys.argv[3]))
    elif len(sys.argv) == 5 and sys.argv[1] == 'fit':
        fit(Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4]))
    else:
        sys.exit(__doc__)
