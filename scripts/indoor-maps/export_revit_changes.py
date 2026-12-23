"""Write the map's corrections in the Revit model's own coordinates.

`revit-changes.json` lists what was corrected on the map after the model was exported. This writes
a DXF to link into the model, and a CSV of the offices to match on room number. It needs neither
the model nor a DXF library. See docs/indoor-maps-revit.md:
python3 scripts/indoor-maps/export_revit_changes.py <output folder>
"""
import csv
import json
import math
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
CHANGES = HERE / 'revit-changes.json'
DIRECTORY = HERE.parents[1] / 'src/pages/dev-indoor-maps/campus-directory.json'
# The placement in revit-reference.mjs, which this undoes. A test keeps the two the same.
TURN, EAST, NORTH = 0.2832500807584849, 1.5131448815317867, -287.29482336869
FOOT = 304.8
STOREYS = {'2': 4400, '3': 7400, '4': 10400}


def to_revit(x, height, z):
    """Page millimetres to feet from the model's internal origin, Z up."""
    c, s = math.cos(TURN), math.sin(TURN)
    x, z = x / FOOT, z / FOOT
    return x * c - z * s - EAST, -x * s - z * c - NORTH, height / FOOT


def dxf(changes):
    """An R12 drawing: the panes as faces, and outlines to check it by."""
    layers = {'PG-ADD-GLASS': 4, 'PG-CHECK-ROOF-1848155': 3, 'PG-MAP-ONLY-PIERS': 8}
    out = [(0, 'SECTION'), (2, 'HEADER'), (9, '$ACADVER'), (1, 'AC1009'), (0, 'ENDSEC'),
           (0, 'SECTION'), (2, 'TABLES'), (0, 'TABLE'), (2, 'LAYER'), (70, len(layers))]
    for name, colour in layers.items():
        out += [(0, 'LAYER'), (2, name), (70, 0), (62, colour), (6, 'CONTINUOUS')]
    out += [(0, 'ENDTAB'), (0, 'ENDSEC'), (0, 'SECTION'), (2, 'ENTITIES')]

    def corner(point, k=0):
        return [(10 * (axis + 1) + k, f'{v:.6f}') for axis, v in enumerate(to_revit(*point))]

    def outline(points, layer):
        for a, b in zip(points, points[1:] + points[:1]):
            out.extend([(0, 'LINE'), (8, layer), *corner(a), *corner(b, 1)])

    for pane in changes['panes']:
        out += [(0, '3DFACE'), (8, 'PG-ADD-GLASS')]
        for k, point in enumerate(pane['corners']):
            out += corner(point, k)
        outline(pane['corners'], 'PG-ADD-GLASS')
    outline(changes['alignment']['corners'], 'PG-CHECK-ROOF-1848155')
    for pier in changes['mapOnlyPiers']:
        ring = pier['ring']
        outline([(x, STOREYS[pier['floor']], z) for x, z in zip(ring[::2], ring[1::2])], 'PG-MAP-ONLY-PIERS')
    out += [(0, 'ENDSEC'), (0, 'EOF')]
    return ''.join(f'{code:>3}\n{value}\n' for code, value in out)


def rooms(directory):
    """{room: (offices and groups, people)}, from UNBC's public pages."""
    found = {}
    for group in directory['groups']:
        for room in group.get('rooms', ()):
            found.setdefault(room['room'], ([], []))[0].append(group['name'])
    for person in directory['people']:
        for room in person['rooms']:
            found.setdefault(room, ([], []))[1].append(person['name'])
    return dict(sorted(found.items()))


def main(folder):
    folder.mkdir(parents=True, exist_ok=True)
    changes = json.loads(CHANGES.read_text())
    (folder / 'indoor-map-changes.dxf').write_text(dxf(changes), encoding='ascii')
    found = rooms(json.loads(DIRECTORY.read_text()))
    with open(folder / 'indoor-map-rooms.csv', 'w', newline='', encoding='utf-8-sig') as file:
        writer = csv.writer(file)
        writer.writerow(['Room number', 'Offices and groups', 'People'])
        writer.writerows([room, '; '.join(groups), '; '.join(people)] for room, (groups, people) in found.items())
    print(len(changes['panes']), 'panes,', len(changes['mapOnlyPiers']), 'piers and', len(found), 'rooms in', folder)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]))
