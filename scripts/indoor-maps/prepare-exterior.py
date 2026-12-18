"""Cut open ground out of the public UNBC visitor shell for the web map.

Run after prepare-ground.py or when the visitor shell changes. Requires numpy,
pyproj and shapely >= 2.1. Only the roof footprints come from campus-buildings.json.
Heights, terrace boundaries and colours come from the pinned public visitor.
"""
import gzip
from hashlib import sha256
import json
from pathlib import Path
import struct
from zipfile import ZipFile

import numpy as np
from pyproj import Transformer
import shapely as sh


HERE = Path(__file__).resolve().parent
PAGE = HERE.parents[1] / 'src/pages/dev-indoor-maps'
GRID = 0.001  # visitor coordinates are integer millimetres


def shell():
    with ZipFile(HERE / 'visitor.zip') as archive:
        name, = (n for n in archive.namelist() if n.startswith('assets/campus-') and n.endswith('.bin'))
        data = archive.read(name)
    if sha256(data).hexdigest() != json.loads((PAGE / 'entrances.json').read_text())['outline']:
        raise ValueError('Check the new visitor shell against the City controls and entrances first.')
    raw = gzip.decompress(data)
    version, count, length, _, _ = struct.unpack_from('<5I', raw)
    if version != 1:
        raise ValueError('Unknown visitor drawing format')
    vertices = np.frombuffer(raw, '<i4', count * 4, 20).reshape(4, count).T
    indices = np.frombuffer(raw, '<i4', length, 20 + count * 16).cumsum()
    return vertices[indices].reshape(-1, 3, 4)


def measured_roofs():
    buildings = json.loads((PAGE / 'campus-buildings.json').read_text())
    campus = next(b for b in buildings if b['feature'] == 187676)
    # Invert alignment.ts's original six-point similarity in EPSG:3857 once.
    # Any later adjustment moves the cut edges and the drawing together.
    matrix = np.array([
        [0.33919074438927316, 0.005736962441702585, -13671766.823822519],
        [0.005736962441702585, -0.33919074438927316, 7150257.085958667],
    ])
    inverse = np.linalg.inv(matrix[:, :2]).T
    lng, lat = campus['center']
    centre = Transformer.from_crs(4326, 3857, always_xy=True).transform(lng, lat)
    unit = 0.01 / np.cos(np.radians(lat))
    polygons = []
    for part in campus['parts']:
        east_north = np.array(part['vertices']).reshape(-1, 3)[:, :2]
        pixels = (east_north * unit + centre - matrix[:, 2]) @ inverse
        local = (pixels - [500, 1040]) / 5
        outer, *holes = (local[ring] for ring in part['rings'])
        polygons.append(sh.Polygon(outer, holes))
    # Discard narrow spurs from individual 1 m returns and straighten stair steps
    # within the registration error. Keep the CAD edges away from the two voids.
    measured = sh.union_all(polygons, grid_size=0.04)
    inset = measured.buffer(-1.2, join_style='mitre')
    return inset.buffer(1.2, join_style='mitre', mitre_limit=1.5).simplify(0.8)


def footprint(roofs):
    whole = sh.union_all(list(roofs.values()), grid_size=GRID)
    gaps = sh.get_parts(whole - measured_roofs())
    # Agora and the lawn west of 08 are thousands of square metres. Small
    # disagreements along the facade are not evidence for cutting a terrace.
    outside = sh.union_all([p for p in gaps if p.area >= 300])
    parts = sh.get_parts(whole - outside)
    kept = sh.union_all([p for p in parts if p.area >= 60 and not p.buffer(-1).is_empty], grid_size=GRID)
    print(f'{whole.area:.0f} m² of visitor shell, {whole.area - kept.area:.0f} m² reopened')
    return kept


def exterior(faces):
    low = faces[:, :, 1].min(axis=1)
    high = faces[:, :, 1].max(axis=1)
    roofs = {}
    for height in np.unique(high):
        tops = faces[(low == height) & (high == height)]
        roofs[height] = sh.union_all(sh.polygons(tops[:, :, [0, 2]] * GRID), grid_size=GRID)
    keep = footprint(roofs)
    vertices = {}
    indices = []

    def point(xz, height, rgb):
        x, z = xz
        key = (round(x / GRID), height, round(z / GRID), rgb)
        return vertices.setdefault(key, len(vertices))

    # Build from the top down. Each lower band carries all the terraces above
    # it. This closes newly exposed walls all the way down to the terrain skirt.
    above = sh.Polygon()
    for height, roof in reversed(roofs.items()):
        top_colour, = np.unique(faces[(low == height) & (high == height), :, 3])
        sides = faces[(low < height) & (high == height)]
        side_colour, = np.unique(sides[:, :, 3])
        bottom = sides[:, :, 1].min()
        # A terrace touching the cut at just an edge contributes no surface.
        pieces = sh.get_parts(sh.intersection(roof, keep, grid_size=GRID))
        band = sh.union_all([above, *(p for p in pieces if p.area > 0)], grid_size=GRID)
        exposed = sh.difference(band, above, grid_size=GRID)
        for face in sh.get_parts(sh.constrained_delaunay_triangles(exposed)):
            indices.extend(point(p, height, top_colour) for p in face.exterior.coords[:-1])
        for ring in sh.get_rings(sh.get_parts(sh.orient_polygons(band))):
            for a, b in zip(ring.coords, ring.coords[1:]):
                i, j = (point(p, bottom, side_colour) for p in (a, b))
                k, m = (point(p, height, side_colour) for p in (a, b))
                indices.extend([i, k, j, j, k, m])
        above = band

    # Same indexed format as decodeOpenIndoorDrawing. Labels and picking still
    # use the original visitor drawing. No indoor geometry is included here.
    n = len(indices)
    header = struct.pack('<5I', 1, len(vertices), n, n, n)
    points = np.array(list(vertices), dtype='<i4').T.tobytes()
    deltas = np.diff(indices, prepend=0).astype('<i4').tobytes()
    print(f'{len(vertices)} vertices, {n // 3} faces')
    return gzip.compress(header + points + deltas + b'[]', mtime=0)


if __name__ == '__main__':
    (PAGE / 'campus-exterior.bin').write_bytes(exterior(shell()))
