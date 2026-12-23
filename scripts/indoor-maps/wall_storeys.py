"""Where the outside walls change colour: at the floors the windows stand on.

The wall bands keep the model's 3 m storeys, because the cutaways are built on those. The windows of the
blocks in `photo_roofs.py` moved with their measured roofs, so a row of them could straddle two bands.
This writes each block's outline and its real floors for the map to colour by. Run it after the exterior changes:
python3 scripts/indoor-maps/wall_storeys.py
"""
import gzip
import json

import shapely as sh

from floor_tiles import PAGE, decode
from photo_roofs import FLOORS, RAISED

OUT = PAGE / 'wall-storeys.json'
# 06 is not a raised block. The model itself has its upper floor here, below the 12.3 m roof.
OWN = {'06': ((-40, 118), {12300: 12300}, (4400, 9100))}


def storeys(faces):
    """Block outlines (metres) with their floors (millimetres), the highest roof of each block first."""
    for name, (point, roofs, *own) in {**RAISED, **OWN}.items():
        top = max(roofs)
        scale = (roofs[top] - FLOORS[0]) / (top - FLOORS[0])
        floors = own[0] if own else [round(FLOORS[0] + (f - FLOORS[0]) * scale) for f in FLOORS]
        near = None
        for roof in sorted(roofs.values(), reverse=True):
            flat = faces[(faces[:, :, 1] == roof).all(axis=1)][:, :, [0, 2]] / 1000
            area = sh.union_all(sh.buffer(sh.polygons(flat), 0.01))
            # The highest roof holds the point. The lower ones of the block touch it.
            near = near or sh.Point(point)
            found = [sh.Polygon(p.exterior) for p in sh.get_parts(area) if p.area > 40 and p.distance(near) < 0.5]
            if not found:
                raise ValueError(f'No roof of {name} at {roof} mm.')
            outline = max(found, key=lambda p: p.area)
            near = sh.union_all([near, outline])
            # A strip under a metre is the edge of the roof, not another storey.
            shown = [f for f in floors if f < roof - 1000]
            ring = sh.get_coordinates(outline.buffer(0.6, join_style='mitre').simplify(0.1)).round(2)
            yield dict(building=name, floors=shown, ring=ring[:-1].tolist())


def main():
    faces = decode(gzip.decompress((PAGE / 'campus-exterior.bin').read_bytes()))[0].astype(int)
    blocks = list(storeys(faces))
    OUT.write_text(json.dumps(blocks, separators=(',', ':')) + '\n')
    for block in blocks:
        print(block['building'], block['floors'], len(block['ring']), 'corners')


if __name__ == '__main__':
    main()
