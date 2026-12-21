#!/usr/bin/env python3
"""Character art for the game (docs/handoff/02-character-art-nai.md §4, §6).

Two steps, so a person can check the cut-outs before anything is fitted:

  python3 tools/art/prepare.py cut <in_dir> <out_dir>
      Cuts the background out of every PNG in <in_dir> (rembg, model isnet-anime: made for anime
      art) and writes transparent PNGs of the same names to <out_dir>. Needs `pip install rembg
      onnxruntime`; the model downloads once (about 170 MB).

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


def cut(in_dir: Path, out_dir: Path) -> None:
    from rembg import new_session, remove  # optional dependency, only for this step
    session = new_session('isnet-anime')
    out_dir.mkdir(parents=True, exist_ok=True)
    for f in sorted(in_dir.glob('*.png')):
        remove(Image.open(f).convert('RGBA'), session=session).save(out_dir / f.name)
        print(out_dir / f.name)


if __name__ == '__main__':
    if len(sys.argv) == 4 and sys.argv[1] == 'cut':
        cut(Path(sys.argv[2]), Path(sys.argv[3]))
    elif len(sys.argv) == 5 and sys.argv[1] == 'fit':
        fit(Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4]))
    else:
        sys.exit(__doc__)
