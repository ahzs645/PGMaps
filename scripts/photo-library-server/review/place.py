# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy>=2", "pillow>=11", "scipy>=1.14", "opencv-python-headless>=4.10"]
# ///
"""Finds where a photo was taken by pairing points in it with the campus model: for views from far off or from the air, that the
matcher does not find.

  node scripts/photo-library-server/review/model.mjs <folder> --floor outdoors --full id,…      once: the model, and these photos in full
  uv run scripts/photo-library-server/review/place.py <folder> <what> …

  look id x,h,z:x,h,z [--lens 50]   the photo over the model as it would look from a first guess, each with a grid. --solved: from the last answer.
                                    --part u,v,u,v shows that part only, larger: of both with --solved
                                    --keep takes the guess as the answer, for a photo in which nothing can be paired: a guess, and told as one
  fit id u,v:u,v …                  each pair is a point in the photo and the same point in the model's picture of the last `look`. --more: besides
                                    the pairs it was solved from, so look again from the answer and add the next ones
  near id id,id,…                   from photos beside it whose places are right (solved here, or as `model.mjs` read them; fetch them with --full too)
  snap id                           pulls the answer onto the lines of the photo, and says what share of them it meets
  node …/model.mjs <folder> --solved    then writes solved-moves.json, for `photo-corrections move`

`id` is the start of one. u and v are shares of the picture, x and z the drawing's metres, h metres over Floor 1 (`look.py`).
Needs six pairs, better ten to eighteen, over the whole width and both near and far: depth is what tells a near wide lens from a far long one.
`fit` works out the place, the way it looks and the lens together. It says how far off each could be, whether the lens bends straight lines, and
whether the picture is printed mirrored. Nothing is sent anywhere.
"""

import argparse
import json
from pathlib import Path
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageOps
from scipy.ndimage import map_coordinates
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation

from look import Camera, Folder, coloured, draw, edges, pair

WIDE = 1600
# What a lens is likely to be, as its length in picture widths (43 degrees), and how loosely that is held.
LIKELY, LOOSE = np.log(1.27), 0.7
# Pixels of a picture 1600 wide: how well a person reads a corner off the grid.
READ = 3.0


def camera(pose, aspect, turn):
    """`pose` is the eye (3), a small turn from `turn` (3) and the logarithm of the lens in picture widths."""
    R = Rotation.from_rotvec(pose[3:6]).as_matrix() @ turn
    f = float(np.exp(pose[6]))
    return Camera('solved', {'M': np.c_[R, -R @ pose[:3]].tolist(), 'K': [0.5, f, 0.5, f * aspect]})


def towards(eye, target):
    ahead = (target - eye) / np.linalg.norm(target - eye)
    right = np.cross(ahead, [0, 1, 0])
    right /= np.linalg.norm(right)
    return np.array([right, np.cross(ahead, right), ahead])


def degrees(f):
    return float(2 * np.degrees(np.arctan(0.5 / f)))


def seen(pose, aspect, turn, places, bend=0.0):
    """Shares of the picture. `bend` moves a point at the corner of the picture out by that share of its way from the middle."""
    c = camera(pose, aspect, turn)
    at = c.seen(places)
    ahead = np.maximum(at[:, 2], 0.1)
    off = np.c_[at[:, 0] / ahead * c.K[1], at[:, 1] / ahead * c.K[3]]
    out = (off[:, 0] ** 2 + (off[:, 1] / aspect) ** 2) / (0.25 + 0.25 / aspect**2)
    return 0.5 + off * (1 + bend * np.minimum(out, 4))[:, None]


def solve(shares, places, aspect, start, lens=None, bends=False):
    """The pose that the pairs agree on best. `lens` holds it, in picture widths. Starts from several lenses, each from where it would stand."""
    eye, turn = start
    size = np.array([WIDE, WIDE / aspect])
    middle = places.mean(0)
    far = np.linalg.norm(eye - middle)
    scale = np.array([far / 5, far / 5, far / 5, 0.1, 0.1, 0.1, 0.3, 0.05])[: 8 if bends else 7]

    def off(x):
        x = x * scale
        pose = x[:7] if lens is None else np.r_[x[:6], np.log(lens)]
        miss = (seen(pose, aspect, turn, places, x[7] if bends else 0) - shares) * size / READ
        return np.r_[miss.ravel(), (x[6] - LIKELY) / LOOSE, *([x[7] / 0.1] if bends else [])]

    best = None
    for f in (lens,) if lens else (0.6, 0.9, 1.3, 2.0, 3.0):
        for s in (0.6, 1, 1.6):
            x = np.r_[middle + (eye - middle) * s, 0, 0, 0, np.log(f), *([0] if bends else [])] / scale
            one = least_squares(off, x, loss='soft_l1', max_nfev=300)
            if best is None or one.cost < best.cost:
                best = one
    x = best.x * scale
    # How far each could be off: from how much the misses change with it, and how large they are.
    spread = np.linalg.pinv(best.jac.T @ best.jac) * np.outer(scale, scale)
    if lens is not None:
        x[6] = np.log(lens)
    miss = np.linalg.norm((seen(x[:7], aspect, turn, places, x[7] if bends else 0) - shares) * size, axis=1)
    return x, miss, spread * max(1, float(np.median(miss)) / (1.18 * READ)) ** 2


def lenses(shares, places, aspect, start, f):
    """The same pairs with other lenses: those that fit nearly as well say how little is known of the distance."""
    rows = []
    for by in (0.5, 0.63, 0.79, 1, 1.26, 1.59, 2):
        x, miss, _ = solve(shares, places, aspect, start, lens=f * by)
        rows.append((degrees(f * by), float(np.linalg.norm(x[:3] - places.mean(0))), float(np.median(miss))))
    return rows


def judge(shares, places, aspect, start):
    """Everything `fit` tells, as numbers."""
    x, miss, spread = solve(shares, places, aspect, start)
    flipped = solve(np.c_[1 - shares[:, 0], shares[:, 1]], places, aspect, start)[1]
    # A mirrored picture turns the right way round when it is flipped back; a wrong pair or two does not.
    mirrored = len(shares) >= 6 and np.median(flipped) < 0.4 * np.median(miss) and np.median(miss) > 2 * READ
    bent, bent_miss, bent_spread = solve(shares, places, aspect, start, bends=True)
    sight = places.mean(0) - x[:3]
    far = float(np.linalg.norm(sight))
    along = sight / far
    sideways = np.cross(along, [0, 1, 0])
    sideways /= np.linalg.norm(sideways)
    sure = lambda way: float(np.sqrt(way @ spread[:3, :3] @ way))
    f = float(np.exp(x[6]))
    return {
        'pose': x, 'miss': miss, 'mirrored': bool(mirrored), 'far': far, 'along': sure(along), 'sideways': sure(sideways), 'up': sure(np.array([0, 1.0, 0])),
        'lens': degrees(f), 'lens_off': abs(degrees(f * np.exp(float(np.sqrt(spread[6, 6])))) - degrees(f)), 'lenses': lenses(shares, places, aspect, start, f),
        'bend': float(bent[7]), 'bend_off': float(np.sqrt(bent_spread[7, 7])), 'bent_miss': float(np.median(bent_miss)), 'bent_moves': float(np.linalg.norm(bent[:3] - x[:3])),
    }  # fmt: skip


# ---------------------------------------------------------------------------------------------- pictures


def ruled(picture, box):
    """The part `box` (shares) of a picture, as large as it will go, with a fine grid to read u and v from."""
    w, h = picture.size
    cut = picture.crop([round(n) for n in (box[0] * w, box[1] * h, box[2] * w, box[3] * h)])
    by = WIDE / cut.width
    cut = cut.resize((WIDE, max(1, round(cut.height * by))), Image.LANCZOS)
    pen = ImageDraw.Draw(cut)
    for axis, (a, b, long) in enumerate(((box[0], box[2], cut.width), (box[1], box[3], cut.height))):
        step = next((s for s in (0.005, 0.01, 0.02, 0.05) if s / (b - a) * long >= 45), 0.1)
        for n in range(int(np.ceil(a / step)), int(b / step) + 1):
            at, strong = (n * step - a) / (b - a) * long, n % 5 == 0
            line = [(at, 0), (at, cut.height)] if axis == 0 else [(0, at), (cut.width, at)]
            pen.line(line, fill=(255, 235, 0) if strong else (150, 150, 130))
            for along in range(0, cut.height if axis == 0 else cut.width, 260):
                pen.text((at + 2, along + 2) if axis == 0 else (along + 2 + 40, at + 1), f'{n * step:.3f}'.rstrip('0'), fill=(230, 0, 0))
    return cut


def stacked(pictures, out):
    sheet = Image.new('RGB', (max(p.width for p in pictures), sum(p.height + 6 for p in pictures)), 'white')
    y = 0
    for p in pictures:
        sheet.paste(p, (0, y))
        y += p.height + 6
    sheet.save(out, quality=88)
    print(out, sheet.size)


def shaded(which, faces, tint):
    """The model in a sun from the upper left, so that two walls of one colour can be told apart."""
    light = np.array([0.55, 0.7, -0.45])
    bright = 0.45 + 0.55 * np.abs(faces @ light)
    return Image.fromarray(np.where((which >= 0)[..., None], np.asarray(coloured(which, tint)) * bright[..., None], (120, 160, 220)).astype('uint8'))


def around(which, pad=0.03):
    ys, xs = np.nonzero(which >= 0)
    if not len(xs):
        raise SystemExit('Nothing of the model is in that view. Try another place to look from, or a wider --lens.')
    h, w = which.shape
    return (max(0, xs.min() / w - pad), max(0, ys.min() / h - pad), min(1, xs.max() / w + pad), min(1, ys.max() / h + pad))


def lined(photo, c, model):
    picture = photo.resize((WIDE, round(WIDE * photo.height / photo.width)), Image.LANCZOS)
    which, depth, faces = draw(c, model, *picture.size)
    marked = np.array(picture)
    marked[edges(which, depth, faces, model[3])] = (255, 0, 120)
    box = [n * s for n, s in zip(around(which), (*picture.size, *picture.size))]
    return [picture.crop(box), Image.fromarray(marked).crop(box)]


# ---------------------------------------------------------------------------------------------- pulling it onto the lines


def snapped(photo, model, pose, turn, aspect, pairs, rounds=(12, 8, 5)):
    """Moves the camera a little, so that the model's lines lie on lines of the photo that go the same way. The pairs hold it: trees and
    rows of windows have lines too. Answers the camera, the share of lines that it meets, and what it
    costs, lines and pairs together. A dark photo can pull it until nothing is in view: that costs infinitely much."""
    wide, high, ways = WIDE, round(WIDE / aspect), 6
    grey = cv2.GaussianBlur(np.asarray(photo.convert('L').resize((wide, high), Image.LANCZOS)), (0, 0), 1.6)
    right, down = cv2.Sobel(grey, cv2.CV_32F, 1, 0), cv2.Sobel(grey, cv2.CV_32F, 0, 1)
    line, angle = cv2.Canny(grey, 25, 60) > 0, np.arctan2(down, right) % np.pi
    off = lambda k: np.abs((angle - k * np.pi / ways + np.pi / 2) % np.pi - np.pi / 2)
    away = [cv2.distanceTransform(1 - (line & (off(k) < np.pi / ways * 0.9)).astype('uint8'), cv2.DIST_L2, 5) for k in range(ways)]

    def lines(pose):
        c = camera(pose, aspect, turn)
        which, depth, faces = draw(c, model, wide, high)
        edge = edges(which, depth, faces, model[3]) & np.isfinite(depth)
        soft = cv2.GaussianBlur((edge * 255).astype('uint8'), (0, 0), 1.2)
        a, b = cv2.Sobel(soft, cv2.CV_32F, 1, 0, ksize=5), cv2.Sobel(soft, cv2.CV_32F, 0, 1, ksize=5)
        aa, bb, ab = (cv2.GaussianBlur(z, (0, 0), 2.5) for z in (a * a, b * b, a * b))
        way = (0.5 * np.arctan2(2 * ab, aa - bb)) % np.pi
        ys, xs = np.nonzero(edge)
        if len(ys) < 50:
            return None
        # A window full of bars would count for more than a whole roof.
        rare = 1 / np.maximum(cv2.boxFilter(edge.astype('float64'), -1, (25, 25))[ys, xs], 0.02)
        some = np.random.default_rng(0).choice(len(ys), min(5000, len(ys)), replace=False, p=rare / rare.sum())
        ys, xs = ys[some], xs[some]
        z = depth[ys, xs]
        at = np.c_[((xs + 0.5) / wide - c.K[0]) / c.K[1] * z, ((ys + 0.5) / high - c.K[2]) / c.K[3] * z, z]
        return (at - c.M[:, 3]) @ c.M[:, :3], np.round(way[ys, xs] / (np.pi / ways)).astype(int) % ways

    def apart(pose, places, way):
        u, v = (seen(pose, aspect, turn, places) * (wide, high) - 0.5).T
        found = np.zeros(len(places))
        for k in range(ways):
            mine = way == k
            found[mine] = map_coordinates(away[k], [v[mine], u[mine]], order=1, mode='nearest')
        return found

    def held(pose):
        off = (seen(pose, aspect, turn, pairs[1]) - pairs[0]) * (wide, high)
        return np.sqrt(0.5 * (1 - np.exp(-(off**2).sum(1) / (3 * READ) ** 2)) / len(off))

    lost = pose, 0.0, np.inf
    for reach in rounds:
        found = lines(pose)
        if not found:
            return lost
        places, way = found
        far = float(np.linalg.norm(np.median(places, 0) - pose[:3]))
        scale = np.array([far * 0.02] * 3 + [0.01] * 3 + [0.02])
        cost = lambda y: np.r_[np.sqrt(1 - np.exp(-((apart(pose + y * scale, places, way) / reach) ** 2))), held(pose + y * scale) * np.sqrt(len(places)), y * 0.002 * np.sqrt(len(places))]
        pose = pose + least_squares(cost, np.zeros(7), diff_step=0.02).x * scale
    found = lines(pose)
    if not found:
        return lost
    places, way = found
    off = apart(pose, places, way)
    return pose, float((off < 3).mean()), float((1 - np.exp(-((off / 5) ** 2))).mean() + (held(pose) ** 2).sum())


# ---------------------------------------------------------------------------------------------- from photos beside it


def beside(photo, others, model, aspect):
    """The camera of `photo` from points that it shares with other photos, whose places in the model are known. `others` are pictures with
    their cameras. Answers the pose, its turn, how many points are shared and how many agree, or nothing. Halls that repeat fool it."""
    sift, even = cv2.SIFT_create(9000, contrastThreshold=0.015), cv2.createCLAHE(2, (8, 8))

    def points(picture):
        grey = picture.convert('L').resize((1400, round(1400 * picture.height / picture.width)))
        found, told = sift.detectAndCompute(even.apply(np.asarray(grey)), None)
        return np.array([one.pt for one in found]) / grey.size, told, grey.size

    mine, told, size = points(photo)
    shares, places = [], []
    for picture, c in others:
        theirs, known, (wide, high) = points(picture)
        two = cv2.BFMatcher().knnMatch(told, known, k=2)
        sure = np.array([(a.queryIdx, a.trainIdx) for a, b in two if a.distance < 0.8 * b.distance]).reshape(-1, 2)
        if len(sure) < 12:
            continue
        a, b = mine[sure[:, 0]], theirs[sure[:, 1]]
        fits = cv2.findFundamentalMat(a * size, b * (wide, high), cv2.USAC_MAGSAC, 2.5, 0.999, 20000)[1]
        if fits is None:
            continue
        a, b = a[fits.ravel() > 0], b[fits.ravel() > 0]
        depth = draw(c, model, wide, high)[1]
        z = depth[np.minimum((b[:, 1] * high).astype(int), high - 1), np.minimum((b[:, 0] * wide).astype(int), wide - 1)]
        a, b, z = (one[np.isfinite(z)] for one in (a, b, z))
        at = np.c_[(b[:, 0] - c.K[0]) / c.K[1] * z, (b[:, 1] - c.K[2]) / c.K[3] * z, z]
        shares.append(a)
        places.append((at - c.M[:, 3]) @ c.M[:, :3])
    shares, places = (np.concatenate(one) if one else np.empty((0, n)) for one, n in ((shares, 2), (places, 3)))
    return (*pose_of(shares, places, aspect), len(shares)) if len(shares) >= 12 else None


def pose_of(shares, places, aspect):
    """The pose that most of many pairs agree on, a good share of them wrong: pose, turn, how many agree."""
    size, best = np.array([1400, 1400 / aspect]), None
    for wide in range(20, 105, 5):
        f = 0.5 / np.tan(np.radians(wide / 2))
        K = np.array([[f * size[0], 0, size[0] / 2], [0, f * size[0], size[1] / 2], [0, 0, 1]])
        try:
            found, turn, move, agree = cv2.solvePnPRansac(places, shares * size, K, None, iterationsCount=3000, reprojectionError=9, flags=cv2.SOLVEPNP_SQPNP)
        except cv2.error:
            continue
        if found and agree is not None and (best is None or len(agree) > best[0]):
            best = len(agree), f, cv2.Rodrigues(turn)[0], move.ravel()
    if best is None:
        return None, None, 0
    _, f, turn, move = best
    start, scale = np.r_[-turn.T @ move, 0, 0, 0, np.log(f)], np.array([1, 1, 1, 0.05, 0.05, 0.05, 0.1])
    miss = lambda pose: (seen(pose, aspect, turn, places) - shares) * size
    off = lambda y: np.r_[miss(start + y * scale).ravel() / 4, ((start + y * scale)[6] - LIKELY) / (LOOSE / 2)]
    pose = start + least_squares(off, np.zeros(7), loss='cauchy').x * scale
    return pose, turn, int((np.linalg.norm(miss(pose), axis=1) < 10).sum())


# ---------------------------------------------------------------------------------------------- commands


def main(words):
    order = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    order.add_argument('folder')
    order.add_argument('what', choices=['look', 'fit', 'near', 'snap'])
    order.add_argument('id')
    order.add_argument('rest', nargs='*')
    order.add_argument('--lens', type=float, default=50, help='degrees across')
    order.add_argument('--solved', action='store_true')
    order.add_argument('--keep', action='store_true', help='`look`: take the guess as the answer, where nothing can be paired')
    order.add_argument('--more', action='store_true', help='`fit`: keep the pairs of the last answer as well')
    order.add_argument('--part', type=pair, default=(0, 0, 1, 1))
    order.add_argument('--floor', default='outdoors')
    asked = order.parse_intermixed_args([' ' + word if word[:1] == '-' and word[1:2].isdigit() else word for word in words])
    root = Path(asked.folder).expanduser()
    found = [f for f in (root / 'full').glob(f'{asked.id.strip()}*.json') if not f.name.endswith('.solved.json')]
    if len(found) != 1:
        raise SystemExit(f'{"More than one" if found else "No"} photo in {root / "full"} is {asked.id}. Fetch it with model.mjs --full.')
    id = found[0].stem
    photo = ImageOps.exif_transpose(Image.open(root / 'full' / id)).convert('RGB')
    aspect = photo.width / photo.height
    kept, answers = root / 'full' / f'{id}.view.npz', root / 'full' / f'{id}.solved.json'
    solved = json.loads(answers.read_text()) if answers.exists() else {}
    model = Folder(root).model(asked.floor)

    def answer():
        if not solved:
            raise SystemExit('No answer for it yet: `fit` first.')
        return np.array([*solved['eye'], 0, 0, 0, np.log(0.5 / np.tan(np.radians(solved['hfov'] / 2)))]), np.array(solved['turn'])

    def keep(pose, turn, **more):
        c = camera(pose, aspect, turn)
        now = {'eye': pose[:3].tolist(), 'turn': c.M[:, :3].tolist(), 'hfov': degrees(np.exp(pose[6])), 'level': asked.floor}
        answers.write_text(json.dumps({**solved, **now, **more}))
        stacked(lined(photo, c, model), root / 'full' / f'{id[:8]}-{asked.what}.jpg')

    if asked.what == 'look':
        if asked.solved:
            pose, turn = answer()
        else:
            eye, target = (np.array(pair(place)) for place in asked.rest[0].split(':'))
            pose, turn = np.r_[eye, 0, 0, 0, np.log(0.5 / np.tan(np.radians(asked.lens / 2)))], towards(eye, target)
        c = camera(pose, aspect, turn)
        which, depth, faces = draw(c, model, WIDE, round(WIDE / aspect))
        np.savez_compressed(kept, M=c.M, K=c.K, depth=depth.astype('float32'))
        if asked.keep:
            keep(pose, turn, guess=True)
        box = around(which)
        part = asked.part
        if asked.solved:
            part = box = box if part == (0, 0, 1, 1) else part
        stacked([ruled(photo, part), ruled(shaded(which, faces, model[1]), box)], root / 'full' / f'{id[:8]}-look.jpg')
    elif asked.what == 'fit':
        view = np.load(kept)
        c, depth = Camera('view', {'M': view['M'], 'K': view['K']}), view['depth']
        high, wide = depth.shape
        shares, places = [], []
        for word in asked.rest:
            mine, (u, v) = map(pair, word.split(':'))
            x, y = int(u * wide), int(v * high)
            ys, xs = np.nonzero(np.isfinite(depth[max(0, y - 12) : y + 13, max(0, x - 12) : x + 13]))
            if not len(xs):
                raise SystemExit(f'{word}: the model has nothing there. Read it off the last `look` again.')
            ys, xs = ys + max(0, y - 12), xs + max(0, x - 12)
            # The nearest pixel of the model; of those about as near, what stands in front: a corner is that of the nearer wall.
            near = np.hypot(ys - y, xs - x)
            close = near <= near.min() + 2
            k = np.flatnonzero(close)[np.argmin(depth[ys[close], xs[close]])]
            z = float(depth[ys[k], xs[k]])
            at = np.array([((xs[k] + 0.5) / wide - c.K[0]) / c.K[1] * z, ((ys[k] + 0.5) / high - c.K[2]) / c.K[3] * z, z])
            shares.append(mine)
            places.append(c.M[:, :3].T @ (at - c.M[:, 3]))
        if asked.more:
            answer()
            shares, places = [*solved['shares'], *shares], [*solved['places'], *places]
            asked.rest = [f'earlier {k + 1}' for k in range(len(solved['shares']))] + asked.rest
        if len(shares) < 6:
            raise SystemExit('Six pairs at least: four would fit almost any lens.')
        shares, places = np.array(shares), np.array(places)
        told = judge(shares, places, aspect, (c.eye, c.M[:, :3]))
        tell(told, asked.rest)
        keep(told['pose'], c.M[:, :3], shares=shares.tolist(), places=places.tolist(), miss=float(np.median(told['miss'])), mirrored=told['mirrored'], guess=False)
    elif asked.what == 'near':
        others = []
        for name in asked.rest[0].split(','):
            file = next((f for f in (root / 'full').glob(f'{name}*') if '.' not in f.name and '-look' not in f.name), None)
            if not file:
                raise SystemExit(f'{name} is not in {root / "full"}. Fetch it with model.mjs --full.')
            picture, own = ImageOps.exif_transpose(Image.open(file)).convert('RGB'), file.with_name(f'{file.name}.solved.json')
            if own.exists():
                own = json.loads(own.read_text())
                c = camera(np.r_[own['eye'], 0, 0, 0, np.log(0.5 / np.tan(np.radians(own['hfov'] / 2)))], picture.width / picture.height, np.array(own['turn']))
            else:
                c = Folder(root).find(file.name)
            others.append((picture, c))
        pose, turn, agree, shared = beside(photo, others, model, aspect) or (None, None, 0, 0)
        print(f'{shared} shared points that have a place in the model, {agree} agree.')
        if pose is None or agree < 20 or agree < 0.4 * shared:
            raise SystemExit('Not believed: too few agree. Nothing was written.')
        print(f'The eye is at {pose[0]:.1f},{pose[1]:.1f},{pose[2]:.1f}; lens {degrees(np.exp(pose[6])):.0f} degrees. Is that height one where somebody could stand?')
        keep(pose, turn)
    else:
        pose, turn = answer()
        if 'shares' not in solved:
            raise SystemExit('`snap` is for an answer of `fit`: its pairs hold the camera while the lines pull.')
        shares, places, size = np.array(solved['shares']), np.array(solved['places']), np.array([WIDE, WIDE / aspect])
        misses = lambda p: float(np.median(np.linalg.norm((seen(p, aspect, turn, places) - shares) * size, axis=1)))
        # The pairs leave the lens and the distance open along a line; the many lines of the picture know better. One start for each.
        f, tries = float(np.exp(pose[6])), []
        for by in (1, 0.8, 1.25):
            start = pose if by == 1 else solve(shares, places, aspect, (pose[:3], turn), lens=f * by)[0]
            tries.append(snapped(photo, model, start, turn, aspect, (shares, places)))
            print(f'  from a lens of {degrees(f * by):.0f}°: to {degrees(np.exp(tries[-1][0][6])):.1f}°, {np.linalg.norm(tries[-1][0][:3] - places.mean(0)):.0f} m from the points, {tries[-1][1]:.1%} of the lines, cost {tries[-1][2]:.3f}')
        _, was, before = snapped(photo, model, pose, turn, aspect, (shares, places), rounds=())
        after, now, cost = min(tries, key=lambda one: one[2])
        print(f'Lines of the model on a line of the photo: {was:.0%} before, {now:.0%} after. The pairs miss by {misses(pose):.1f} px, then {misses(after):.1f} px.')
        print(f'The eye moved {np.linalg.norm(after[:3] - pose[:3]):.1f} m.')
        if cost >= before:
            print('Not kept: no better than it was.')
        else:
            keep(after, turn, lines=now)


def tell(told, words):
    for word, miss in zip(words, told['miss']):
        print(f'{miss:6.1f} px  {word}{"   <- look at this pair again" if miss > max(4 * np.median(told["miss"]), 4 * READ) else ""}')
    x = told['pose']
    print(f'The eye is at {x[0]:.1f},{x[1]:.1f},{x[2]:.1f}, {told["far"]:.0f} m from the points. Pairs miss by {np.median(told["miss"]):.1f} px of {WIDE}.')
    print(f'Could be off by {told["along"]:.0f} m along the view, {told["sideways"]:.0f} m sideways, {told["up"]:.0f} m in height; lens {told["lens"]:.1f} ± {told["lens_off"]:.1f} degrees.')
    print('With another lens:  ' + '   '.join(f'{lens:.0f}°: {far:.0f} m, {miss:.1f} px' for lens, far, miss in told['lenses']))
    if told['along'] > 0.15 * told['far']:
        print('The distance is hardly known. Add pairs that are much nearer or farther than these.')
    bent = abs(told['bend']) > 3 * told['bend_off'] and told['bent_miss'] < 0.8 * np.median(told['miss'])
    print(f'Bending of the lens: {told["bend"]:+.1%} ± {told["bend_off"]:.1%} at the corners' + (f'. It matters here: without it the eye would be {told["bent_moves"]:.0f} m off. The record cannot hold it, so expect the edges of the picture to miss.' if bent else ', nothing to speak of.'))
    if told['mirrored']:
        print('THE PICTURE IS MIRRORED: flipped left to right, the same pairs fit. Such a photo cannot be placed as it is.')


if __name__ == '__main__':
    main(sys.argv[1:])
