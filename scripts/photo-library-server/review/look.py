# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy>=2", "pillow>=11"]
# ///
"""Holds photos against the campus model and measures in them, without a browser.

  uv run scripts/photo-library-server/review/look.py <folder of model.mjs> <what> …

  sheet out.jpg id …            photo | photo with the model's edges | model.  --high 420 --cols 2 --before <older folder>
  view out.jpg x,h,z:x,h,z …    the model alone, from one place towards another. --floor says which
  grid out.jpg id …             photos with a grid in shares of the picture, to read u and v from
  pick id u,v …                 what the model has there: part, material, distance and place
  at id height u,v …            places on a level plane, metres over Floor 1
  wall id x0,z0 x1,z1 u,v …     places on an upright wall: metres along it from the first point, and height
  point id:u,v id:u,v …         one place seen in two or more photos, with how far each photo misses it
  where x,height,z [metres]     the photos that have a place in their frame, nearest first
  flat out.jpg floor@h | wall@x0,z0,x1,z1  a0,a1,b0,b1  pixels-per-metre id …    photos laid flat on a plane, the mean of them

u and v are shares of the picture from its top left corner. Places are in the drawing's metres: x east, z south, height over Floor 1.
`--floor` says which floor the model has open, where that is not the photo's own. `--cameras cameras.json` puts cameras of another
`model.mjs` run in place of the stored ones. It takes the camera from the page itself, the shift of the lens included.
"""

import argparse
import functools
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image, ImageDraw

NEAR = 0.05
# Metres: how far the model is drawn, indoors, in the halls of the Sport Centre and out.
FAR, FAR_HALL, FAR_OUT = 45, 140, 250


class Camera:
    """One photo as the page sees it: `M` from metres to the camera, `K` from there to shares of the picture."""

    def __init__(self, id, facts):
        self.id, self.facts = id, facts
        self.M, self.K = np.array(facts['M'], float), facts['K']
        self.eye = -np.linalg.solve(self.M[:, :3], self.M[:, 3])

    def seen(self, places):
        return np.asarray(places, float) @ self.M[:, :3].T + self.M[:, 3]

    def share(self, places):
        """u, v and the distance ahead. A place behind the camera has no share."""
        p = self.seen(places)
        z = np.where(p[..., 2] > NEAR, p[..., 2], np.nan)
        cx, fx, cy, fy = self.K
        return cx + fx * p[..., 0] / z, cy + fy * p[..., 1] / z, p[..., 2]

    def ray(self, u, v):
        cx, fx, cy, fy = self.K
        way = np.linalg.solve(self.M[:, :3], [(u - cx) / fx, (v - cy) / fy, 1])
        return way / np.linalg.norm(way)

    def on_level(self, u, v, height):
        way = self.ray(u, v)
        far = (height - self.eye[1]) / way[1] if way[1] else -1
        return self.eye + far * way if far > 0 else None

    def on_wall(self, u, v, a, b):
        """Metres along the wall from a, and the height."""
        a, b = np.array(a, float), np.array(b, float)
        along = (b - a) / np.linalg.norm(b - a)
        out = np.array([-along[1], along[0]])
        way = self.ray(u, v)
        towards = way[[0, 2]] @ out
        far = (a - self.eye[[0, 2]]) @ out / towards if towards else -1
        if far <= 0:
            return None
        place = self.eye + far * way
        return float((place[[0, 2]] - a) @ along), float(place[1])


def meeting(rays):
    """The place nearest to all rays (eye, way), and how far each passes it. Rays that run side by side tell nothing."""
    whole, right, seen = np.zeros((3, 3)), np.zeros(3), []
    for eye, way in rays:
        across = np.eye(3) - np.outer(way, way)
        whole += across
        right += across @ eye
        seen.append((eye, across))
    if np.linalg.cond(whole) > 1e4:
        raise ValueError('These photos look along the same line: take one from another side.')
    place = np.linalg.solve(whole, right)
    return place, [float(np.linalg.norm(across @ (place - eye))) for eye, across in seen]


class Folder:
    def __init__(self, folder, cameras=None):
        self.folder = Path(folder).expanduser()
        facts = json.loads((self.folder / 'cameras.json').read_text())
        if cameras:
            facts |= json.loads(Path(cameras).expanduser().read_text())
        self.cameras = {id: Camera(id, one) for id, one in facts.items()}

    def find(self, start):
        found = [id for id, c in self.cameras.items() if id.startswith(start) or c.facts['name'] == start]
        if len(found) != 1:
            raise SystemExit(f'{"More than one" if found else "No"} photo here is {start}.')
        return self.cameras[found[0]]

    def picture(self, camera):
        return Image.open(self.folder / 'pictures' / f'{camera.id}.webp').convert('RGB')

    @functools.cache
    def model(self, floor):
        at = np.fromfile(self.folder / f'floor-{floor}.f32', '<f4').reshape(-1, 3, 3).astype(float)
        tint = np.fromfile(self.folder / f'floor-{floor}.rgb', '<f4').reshape(-1, 3)
        facts = json.loads((self.folder / f'floor-{floor}.json').read_text())
        return at, tint, np.array(facts['part']), np.array(facts['material']), {**facts, 'far': FAR_OUT if floor == 'outdoors' else FAR_HALL if floor.startswith('14') else FAR}


def cut(corners):
    """A triangle without what lies behind the camera."""
    if corners[:, 2].min() >= NEAR:
        return [corners]
    kept = []
    for k in range(3):
        a, b = corners[k], corners[(k + 1) % 3]
        if a[2] >= NEAR:
            kept.append(a)
        if (a[2] >= NEAR) != (b[2] >= NEAR):
            kept.append(a + (b - a) * (NEAR - a[2]) / (b[2] - a[2]))
    return [np.array([kept[0], kept[k], kept[k + 1]]) for k in range(1, len(kept) - 1)]


def draw(camera, model, width, height):
    """Which triangle each pixel shows, how far away it is, and which way that faces. Glass is left out."""
    at, _, part, _, facts = model
    cx, fx, cy, fy = camera.K
    glass = np.array(['glass' in name for name in facts['names']], bool)[part]
    seen = camera.seen(at.reshape(-1, 3)).reshape(-1, 3, 3)
    x, y, z = seen[..., 0], seen[..., 1], seen[..., 2]
    # A triangle that lies past one edge of the picture with all its corners is not in it.
    out = [x * fx < -cx * z, x * fx > (1 - cx) * z, y * fy < -cy * z, y * fy > (1 - cy) * z, z < NEAR]
    far = facts.get('far', FAR)
    # From the air, or from across the valley, the whole campus is farther off than that.
    if far == FAR_OUT and z.size and (nearest := float(np.linalg.norm(seen.mean(1), axis=1).min())) > 100:
        far = nearest + 2000
    keep = np.nonzero(~glass & (z.min(1) < far) & ~np.any([side.all(1) for side in out], axis=0))[0]
    which = np.full((height, width), -1)
    depth = np.full((height, width), np.inf)
    for t in keep:
        for q in cut(seen[t]):
            u, v = (cx + fx * q[:, 0] / q[:, 2]) * width, (cy + fy * q[:, 1] / q[:, 2]) * height
            x0, x1 = max(0, int(np.ceil(u.min() - 0.5))), min(width - 1, int(np.floor(u.max() - 0.5)))
            y0, y1 = max(0, int(np.ceil(v.min() - 0.5))), min(height - 1, int(np.floor(v.max() - 0.5)))
            area = (u[1] - u[0]) * (v[2] - v[0]) - (u[2] - u[0]) * (v[1] - v[0])
            if x1 < x0 or y1 < y0 or abs(area) < 1e-6:
                continue
            X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
            b = ((X - u[0]) * (v[2] - v[0]) - (u[2] - u[0]) * (Y - v[0])) / area
            c = ((u[1] - u[0]) * (Y - v[0]) - (X - u[0]) * (v[1] - v[0])) / area
            far = 1 / np.maximum((1 - b - c) / q[0, 2] + b / q[1, 2] + c / q[2, 2], 1e-9)
            here = depth[y0 : y1 + 1, x0 : x1 + 1]
            nearer = (b >= -1e-9) & (c >= -1e-9) & (b + c <= 1 + 1e-9) & (far < here - 1e-4)
            here[nearer] = far[nearer]
            which[y0 : y1 + 1, x0 : x1 + 1][nearer] = t
    flat = np.cross(at[:, 1] - at[:, 0], at[:, 2] - at[:, 0])
    flat /= np.linalg.norm(flat, axis=1, keepdims=True) + 1e-12
    faces = np.where((which >= 0)[..., None], flat[which], 0)
    return which, depth, faces


def edges(which, depth, faces, material):
    """Where the model turns, steps back or changes its material: what a photo should show as a line."""
    look = np.where(which >= 0, material[which], -1)
    line = np.zeros(which.shape, bool)
    for a, b in (((slice(None, -1),), (slice(1, None),)), ((slice(None), slice(None, -1)), (slice(None), slice(1, None)))):
        with np.errstate(invalid='ignore'):
            step = np.abs(depth[a] - depth[b]) > 0.12 * np.minimum(depth[a], depth[b])
        turn = (np.abs((faces[a] * faces[b]).sum(-1)) < 0.95) & (look[a] >= 0) & (look[b] >= 0)
        line[a] |= (look[a] != look[b]) | turn | step
    return line


def coloured(which, tint):
    tint = np.where((which >= 0)[..., None], tint[which], 0.75)
    return Image.fromarray((np.clip(tint, 0, 1) * 255).astype('uint8'))


def floor_of(camera, asked):
    return asked or camera.facts.get('level') or 'outdoors'


def between(eye, target, high):
    """A camera of nobody's photo, upright, 74 degrees wide."""
    ahead = (target - eye) / np.linalg.norm(target - eye)
    right = np.cross(ahead, [0, 1, 0])
    if np.linalg.norm(right) < 1e-6:
        raise SystemExit('Look a little to one side: straight up or down has no upright.')
    right /= np.linalg.norm(right)
    turn = np.array([right, np.cross(ahead, right), ahead])
    M = np.c_[turn, -turn @ eye].tolist()
    return Camera('view', {'M': M, 'K': [0.5, 0.66, 0.5, 0.88], 'level': None}), (round(high * 4 / 3), high)


def beside(folders, camera, high, floor):
    photo = folders[0].picture(camera)
    wide = round(high * photo.width / photo.height)
    photo = photo.resize((wide, high))
    pictures = [photo]
    for folder in folders:
        model = folder.model(floor_of(camera, floor))
        which, depth, faces = draw(camera, model, wide, high)
        if folder is folders[0]:
            lined = np.array(photo)
            lined[edges(which, depth, faces, model[3])] = (0, 255, 140)
            pictures.append(Image.fromarray(lined))
        pictures.append(coloured(which, model[1]))
    return pictures


def label(camera):
    f = camera.facts
    return f'{camera.id[:8]} {f["name"]} floor {f.get("level") or "?"} {f.get("check") or "no check"}'


def board(rows, out, cols=1):
    """Rows of pictures with their words, some rows side by side."""
    high = max(p.height for _, pictures in rows for p in pictures) + 16
    wide = max(sum(p.width + 4 for p in pictures) for _, pictures in rows)
    sheet = Image.new('RGB', (wide * cols, high * -(-len(rows) // cols)), 'white')
    pen = ImageDraw.Draw(sheet)
    for i, (words, pictures) in enumerate(rows):
        x, y = i % cols * wide, i // cols * high
        pen.text((x + 2, y + 2), words, fill='red')
        for p in pictures:
            sheet.paste(p, (x, y + 15))
            x += p.width + 4
    sheet.save(out, quality=86)
    print(out, sheet.size)


def ruled(picture, high):
    picture = picture.resize((round(high * picture.width / picture.height), high))
    pen = ImageDraw.Draw(picture)
    for k in range(1, 20):
        strong = k % 2 == 0
        x, y, tint = picture.width * k / 20, picture.height * k / 20, (255, 255, 0) if strong else (120, 120, 60)
        pen.line((x, 0, x, picture.height), fill=tint)
        pen.line((0, y, picture.width, y), fill=tint)
        if strong:
            pen.text((x + 2, 1), f'{k / 20:.1f}', fill=(255, 60, 60))
            pen.text((1, y + 1), f'{k / 20:.1f}', fill=(255, 60, 60))
    return picture


def laid(camera, picture, plane, box, scale):
    a0, a1, b0, b1 = box
    A, B = np.meshgrid(np.arange(a0, a1, 1 / scale), np.arange(b0, b1, 1 / scale))
    kind, _, rest = plane.partition('@')
    numbers = [float(n) for n in rest.split(',')]
    if kind == 'floor':
        places = np.stack([A, np.full_like(A, numbers[0]), B], -1)
    else:
        start, end = np.array(numbers[:2]), np.array(numbers[2:])
        along = (end - start) / np.linalg.norm(end - start)
        places = np.stack([start[0] + A * along[0], b0 + b1 - B, start[1] + A * along[1]], -1)
    u, v, _ = camera.share(places)
    inside = (u >= 0) & (u < 1) & (v >= 0) & (v < 1)
    x, y = (np.where(inside, s, 0) * n for s, n in ((u, picture.width), (v, picture.height)))
    return np.where(inside[..., None], np.asarray(picture)[y.astype(int), x.astype(int)], 0), inside


def pair(text):
    return tuple(float(n) for n in text.split(','))


def show(numbers):
    return ', '.join(f'{n:.2f}' for n in numbers)


def main(words):
    order = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    order.add_argument('folder')
    order.add_argument('what', choices=['sheet', 'view', 'grid', 'pick', 'at', 'wall', 'point', 'where', 'flat'])
    order.add_argument('rest', nargs='*')
    order.add_argument('--high', type=int, default=420)
    order.add_argument('--cols', type=int, default=1)
    order.add_argument('--floor')
    order.add_argument('--before')
    order.add_argument('--cameras')
    # A place west of zero starts with a minus, which would read as an option.
    asked = order.parse_intermixed_args([' ' + word if word[:1] == '-' and word[1:2].isdigit() else word for word in words])
    folder, rest = Folder(asked.folder, asked.cameras), asked.rest

    if asked.what == 'sheet':
        folders = [folder, *([Folder(asked.before)] if asked.before else [])]
        cameras = []
        for id in rest[1:]:
            camera = folder.find(id)
            if all((f.folder / f'floor-{floor_of(camera, asked.floor)}.f32').exists() for f in folders):
                cameras.append(camera)
            else:
                print(f'Left out: {label(camera)}. That floor was not written.')
        if not cameras:
            raise SystemExit('None of these photos is on a floor that was written.')
        board([(label(c), beside(folders, c, asked.high, asked.floor)) for c in cameras], rest[0], asked.cols)
    elif asked.what == 'view':
        rows, model = [], folder.model(asked.floor or '1')
        for words in rest[1:]:
            eye, target = (np.array(pair(place)) for place in words.split(':'))
            camera, size = between(eye, target, asked.high)
            rows.append((words, [coloured(draw(camera, model, *size)[0], model[1])]))
        board(rows, rest[0], asked.cols)
    elif asked.what == 'grid':
        cameras = [folder.find(id) for id in rest[1:]]
        board([(label(c), [ruled(folder.picture(c), asked.high)]) for c in cameras], rest[0], asked.cols)
    elif asked.what == 'pick':
        camera = folder.find(rest[0])
        model = folder.model(floor_of(camera, asked.floor))
        high = 600
        wide = round(high * camera.facts['width'] / camera.facts['height'])
        which, depth, _ = draw(camera, model, wide, high)
        for u, v in map(pair, rest[1:]):
            y, x = min(high - 1, int(v * high)), min(wide - 1, int(u * wide))
            t = which[y, x]
            if t < 0:
                print(f'{u},{v}: nothing')
                continue
            way = camera.ray(u, v)
            place = camera.eye + way * depth[y, x] / (camera.M[2, :3] @ way)
            names = model[4]
            print(f'{u},{v}: {names["names"][model[2][t]]}, {names["materials"][model[3][t]] or "no material"}, {depth[y, x]:.2f} m ahead, at {show(place)}')
    elif asked.what in ('at', 'wall'):
        camera = folder.find(rest[0])
        level = asked.what == 'at'
        for u, v in map(pair, rest[2 if level else 3 :]):
            found = camera.on_level(u, v, float(rest[1])) if level else camera.on_wall(u, v, pair(rest[1]), pair(rest[2]))
            print(f'{u},{v}: {"not in front of the camera" if found is None else show(found)}')
    elif asked.what == 'point':
        looks = [(folder.find(id), pair(share)) for id, share in (word.split(':') for word in rest)]
        place, off = meeting([(c.eye, c.ray(*share)) for c, share in looks])
        print(f'{show(place)}; missed by {", ".join(f"{c.id[:8]} {m * 100:.0f} cm" for (c, _), m in zip(looks, off))}')
    elif asked.what == 'where':
        place, most = np.array(pair(rest[0])), float(rest[1]) if len(rest) > 1 else 20
        seen = [(float(np.linalg.norm(c.eye - place)), c, c.share(place)) for c in folder.cameras.values()]
        for far, c, (u, v, z) in sorted(seen, key=lambda one: one[0]):
            if far <= most and z > NEAR and 0 <= u <= 1 and 0 <= v <= 1:
                print(f'{far:5.1f} m  {u:.2f},{v:.2f}  {label(c)}  taken {c.facts.get("taken") or "?"}')
    else:
        out, plane, box, scale, *ids = rest
        views = [laid(c, folder.picture(c), plane, pair(box), float(scale)) for c in map(folder.find, ids)]
        count = np.maximum(sum(inside.astype(int) for _, inside in views), 1)[..., None]
        Image.fromarray((sum(p.astype(float) for p, _ in views) / count).astype('uint8')).save(out, quality=88)
        print(out)


if __name__ == '__main__':
    main(sys.argv[1:])
