"""One small file for each floor of the main campus from the floor plan drawing, to lay beside the map.

It reads the private pack (each building and floor of the drawing in the map's metres) and writes private files too. Neither may
enter the repository. The sorting and packing are in `drawing_lines.py`. Run with numpy 1.26 and shapely 2.1:
python3 scripts/indoor-maps/compact_drawing.py PACK_FOLDER OUTPUT_FOLDER [--floors B,1,2,3,4,5]
"""
import argparse
import gzip
import json
from pathlib import Path

import numpy as np
import shapely as sh

import drawing_lines as dl
import wall_posts as wp
from floor_tiles import HEADER, decode, public_tiles

FLOORS = 'B12345'
TOLERANCE = 0.2
GLASS = 0x557e8c
SCRAP = dict(fixtures=22, columns=15)  # cm: the taps of a sink, and the stones drawn on the piers of the Agora
OWN_FRAME = ('02', '11', '12', '14', '19')  # buildings with a plan of their own, not on the main campus


def drawn(level, folder=wp.PAGE):
    """The floor as the map draws it, in millimetres over its own zero: the visitor's drawing, the cutaway and its patch."""
    tile = public_tiles(json.loads((wp.PAGE / 'visitor.json').read_bytes()))[level]
    raw = gzip.decompress((Path(folder) / f'floor-details-{level}.bin').read_bytes())
    posts = json.loads(raw[4 + int.from_bytes(raw[:4], 'little'):])['posts']
    _, _, faces, origin, panels, _ = wp.read(level, tile, Path(folder))
    omit, hide = (set(np.cumsum(posts[k]).tolist()) for k in ('omit', 'hide'))
    keep = [(o // 3 not in omit) if o >= 0 else ((-1 - o) // 3 not in hide) for o in origin.tolist()]
    points = np.stack([np.cumsum(c) for c in posts['points']], 1)
    every = np.concatenate([faces[np.array(keep)], points[np.cumsum(posts['indices'])].reshape(-1, 3, 4), panels]).astype(int)
    every[:, :, 1] -= wp.BASES[level]
    return every


def area(faces):
    whole = sh.union_all(sh.polygons(faces[:, :, [0, 2]] / 1000), grid_size=0.001)
    return whole.buffer(0.003, join_style='mitre').buffer(-0.003, join_style='mitre')


def walls_of(faces):
    """What the cut walls cover, and what glass, door panels and sills cover."""
    flat = np.ptp(faces[:, :, 1], axis=1) == 0
    colour, y = faces[:, 0, 3], faces[:, 0, 1]
    return (area(faces[flat & (colour == wp.WALL) & (y % 100 == wp.CUT % 100) & (y > 300)]),
            area(faces[flat & np.isin(colour, (GLASS, wp.DOOR, wp.SILL))]))


def upright(faces, low=0, high=5000, least=100):
    """The upright faces between two heights as lines on the plan."""
    y = faces[:, :, 1]
    some = faces[(np.ptp(y, axis=1) >= least) & (y.min(axis=1) < high) & (y.max(axis=1) > low)][:, :, [0, 2]] / 1000
    ends = np.array([[*min(map(tuple, f)), *max(map(tuple, f))] for f in some.tolist()])
    return np.unique(ends, axis=0) if len(ends) else np.zeros((0, 4))


def shell(level):
    """The outside walls and glass of the closed buildings at one storey."""
    faces = decode(gzip.decompress((wp.PAGE / 'campus-exterior.bin').read_bytes()))[0].astype(int)
    return upright(faces, wp.BASES[level] + 200, wp.BASES[level] + 2500, 500)


def outline(shape):
    return dl.pieces([np.array(r.coords) for r in sh.get_rings(sh.get_parts(shape))])


def differences(layers, doors, walls, others, stands):
    """What only the drawing has and what only the map has. A wall counts when a second line runs beside it.
    `stands` is whatever else the map has upright: rails, steps, the outside of the building."""
    ours, theirs = outline(walls), np.concatenate([layers[k] for k in dl.LAYERS])
    mine = np.concatenate([ours, outline(others), stands])
    wall = layers['walls']
    pairs, _ = dl.beside(wall, 0.3, 0.06, 0.45, 0.5)
    wall = wall[np.unique(pairs)] if len(pairs) else wall[:0]
    shut = [q for q in doors if sh.LineString([q[:2], q[2:4]]).buffer(0.03).intersection(walls).length > 1.2 * sh.Point(q[:2]).distance(sh.Point(q[2:4]))]
    only = [dl.apart(wall, mine, TOLERANCE)] + [np.array([[*q[:4]], [*q[:2], *q[4:]]]) for q in shut]
    return np.concatenate(only), dl.apart(ours, theirs, TOLERANCE)


def small(lines, least=10):
    """Lines as packed rows of whole centimetres. Drops doubles, what lies on a longer line, and scraps under `least` cm."""
    lines = dl.uncovered(dl.one_of_each(lines))
    paths = [p for p in dl.strung(lines) if np.ptp(p, axis=0).max() >= least]
    return sorted(dl.packed(paths))


def compact(level, sheets, walls=None, others=None, stands=None):
    """The file of one floor, and how far (cm) a wall moved at most."""
    layers = {k: np.concatenate([np.reshape(s['lines'][k], (-1, 4)) for s in sheets]) for k in dl.LAYERS}
    doors = [[*q['hinge'], *q['latch'], *q['tip']] for s in sheets for q in s['doors']]
    seen, numbers = set(), []
    for number, x, z, _ in sorted(r for s in sheets for r in ([*q[:3], ''] for q in s['rooms'])):
        if number not in seen:
            seen.add(number)
            numbers.append([round(x * 100), round(z * 100), number])
    out = dict(version=1, floor=level, unit='cm', toleranceCm=round(TOLERANCE * 100),
               buildings=[s['fit'] for s in sheets], layers={k: small(v, SCRAP.get(k, 10)) for k, v in layers.items()}, rooms=numbers)
    if walls is not None:
        drawing, model = differences(layers, doors, walls, others, stands)
        out['differences'] = dict(drawing=small(drawing), model=small(model))
    else:
        out['differences'] = dict(drawing=[], model=[])
    back = dl.pieces(dl.unpacked(out['layers']['walls'])) / 100
    big = layers['walls'][dl.length(layers['walls']) > 0.15]
    return out, 100 * max(dl.farthest(big, back), dl.farthest(back, layers['walls']))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('pack', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--floors', default=','.join(FLOORS))
    parser.add_argument('--cutaways', type=Path, default=wp.PAGE, help='a folder with other floor-details files, for a preview')
    args = parser.parse_args()
    if any((d / '.git').exists() for d in (args.output.resolve(), *args.output.resolve().parents)):
        parser.error('The drawing is private. Write outside every Git checkout.')
    args.output.mkdir(parents=True, exist_ok=True)
    fits = json.loads((args.pack / 'index.json').read_text())['floors']
    for level in args.floors.split(','):
        sheets = []
        for path in sorted(args.pack.glob(f'*-{level}.json')):
            if path.name[:2] in OWN_FRAME:
                continue
            fit = fits[path.stem]
            sheets.append(dict(json.loads(path.read_text()), fit=dict(id=path.stem[:2], part=path.stem.rsplit('-', 1)[0], rmsCm=fit['rmsCm'], matched=fit['matched'])))
        ours = ()
        if level in wp.BASES:
            faces = drawn(level, args.cutaways)
            ours = *walls_of(faces), np.concatenate([upright(faces), shell(level)])
        out, moved = compact(level, sheets, *ours)
        text = json.dumps(out, separators=(',', ':'))
        (args.output / f'{level}.json').write_text(text)
        print(f"{level}: {len(text) / 1000:.0f} KB, {len(gzip.compress(text.encode())) / 1000:.0f} KB zipped, walls moved at most {moved:.2f} cm,",
              ', '.join(f'{k} {len(v)}' for k, v in out['layers'].items()), f"| only drawing {len(out['differences']['drawing'])}, only map {len(out['differences']['model'])}")


if __name__ == '__main__':
    main()
