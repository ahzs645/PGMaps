"""Rebuild the private, independent vestibule queue from the pinned campus planes.

Run with --master PATH after preparing the display floors. The ordinary review
packet and any decisions saved against its revision remain untouched.
"""
import argparse
import gzip
import json
from pathlib import Path
import tempfile

from building_plans import PRIVATE
from floor_patches import payload
from floor_tiles import PAGE
from review_map import as_polygon, campus_views, encode_views, place, rings
from room_master import read_master
from vestibules import DESTINATIONS, PASSAGES, verify_connections


# Each note describes the native doors or a discrepancy with the visitor
# drawing. A shared entrance is never assigned by room-number proximity.
# The first option is the accepted display decision. Retain alternatives for later corrections.
RESOLVED = {
    '09-281': ('Shared service entry',
               'Doors lead to Receiving 09-284, Server Room 09-282 and the Student Commons. The approach stays shared.',
               ['Keep shared', 'Join 09-284', 'Join 09-282']),
    '10-1300': ('Atrium entrance',
                'The opening faces the atrium. Neither model door identifies the room on its other side. The entrance stays distinct.',
                ['Keep entrance', 'Group with atrium']),
    '04-227': ('Delivery vestibule',
               'A door leads to 04-225, but the delivery area also opens to corridor 04-217. The delivery approach stays shared.',
               ['Keep shared', 'Join 04-225']),
    '06-207': ('Two washrooms',
               'Both 06-208 and 06-209 open here. Both doors use the same open approach.',
               ['Keep shared', 'Use washroom colour']),
    '06-220': ('Washrooms and storage',
               'The entrance serves 06-218, 06-219 and storage 06-212 by the stairs. The approach stays open.',
               ['Keep shared', 'Use washroom colour', 'Separate vestibule']),
    '06-308': ('Upper stair approach',
               'The two model openings have no confirmed destination. The stair approach stays open.',
               ['Keep open', 'Separate vestibule', 'Join room in notes']),
    '06-318': ('Upper stair approach',
               'The model opening has no confirmed room on the other side. The nearby washroom is separated by a wall. The stair approach stays open.',
               ['Keep open', 'Separate vestibule', 'Join room in notes']),
    '06-388': ('Stair and reception',
               'The model connects to stair 06-S306. The map also shows a threshold by reception 06-370. Access stays shared.',
               ['Keep shared', 'Group with reception', 'Separate vestibule']),
}

OPEN = {
    '04-122': 'Connects corridors 04-123 and 07-163.',
    '05-165': 'Opens to corridor 05-188.',
    '05-185': 'Opens to corridor 05-182.',
    '08-156': 'Keep the outdoor entrance and exit independent.',
    '09-270': 'Opens to reception 09-261, part of a larger continuous floor.',
    '10-1062': 'Connects atrium 10-1302 to corridor 10-1090.',
    '10-1314': 'Continues into atrium 10-1312.',
    '04-201': 'Serves corridor 04-204 and two further openings.',
    '04-202': 'Connects stair 04-S201 and corridor 04-204.',
    '05-200': 'Shared approach to the lobby, stair and corridor 05-201.',
    '10-2500': 'Links the atrium crossing and corridor 10-2502.',
    '10-2600': 'Links the atrium crossing and corridor 10-2502.',
    '04-301': 'Connects stair 04-S301 and corridor 04-302.',
    '04-401': 'Connects stair 04-S401 and corridor 04-402.',
    '04-431': 'Connects stair 04-S402 and corridor 04-430.',
    '10-4500': 'Serves common area 10-4504 and corridor 10-4304.',
    '10-4592': 'Links corridors 10-4300 and 10-4502.',
}
JOINED = {'09-290-1': DESTINATIONS['09-290-1'], **PASSAGES}


def add_entries(sheet, data):
    ids = set()
    for name, entry in sorted(data.get('vestibules', {}).items()):
        if name in RESOLVED:
            status = 'resolved'
            title, note, choices = RESOLVED[name]
        elif name in OPEN:
            status, title, note = 'matched', 'Open approach', OPEN[name]
            choices = ['Keep open', 'Revise']
        elif name in JOINED:
            parent = entry.get('passage') or entry.get('joined', {}).get('parent')
            if parent != JOINED[name]:
                raise ValueError(f'Check the rebuilt destination of {name}.')
            status, title = 'fixed', f'Grouped with {parent}'
            note = ('The model door and map threshold agree. The approach stays at floor height.'
                    if name in PASSAGES else 'The lab and Student Commons are on opposite sides. Both lab entrances now select the same group.')
            choices = ['Keep grouping', 'Separate']
        elif name in DESTINATIONS:
            continue  # Seven earlier decisions are outside this queue.
        else:
            raise ValueError(f'Unreviewed vestibule {name}.')
        if name in RESOLVED and ('passage' in entry or 'joined' in entry):
            raise ValueError(f'Keep the shared approach at {name} independent.')
        loops = data['rooms'][name][1]
        shape = as_polygon(loops)
        point = shape.centroid if shape.contains(shape.centroid) else shape.representative_point()
        place(sheet, 'entry-'+name, 'vestibule', status, name, (point.x/1000, point.y/1000),
              note, span=20, outline=rings(loops), use=title, choices=choices,
              **({'accepted': choices[0]} if name in RESOLVED else {}))
        ids.add(name)
    return ids


def build(master):
    pin = json.loads((PAGE/'visitor.json').read_bytes())
    report = dict(visitor=pin['sha256'], levels={level: dict(review=[]) for level in '1234'})
    views = {}
    seen = set()
    for key, sheet in campus_views(report, report, master, all_levels=True):
        level = key.split('-')[-1]
        data = payload(gzip.decompress((PAGE/f'floor-details-{level}.bin').read_bytes()))
        verify_connections(master, data.get('vestibules', {}))
        ids = add_entries(sheet, data)
        if ids & seen:
            raise ValueError('Vestibule found on multiple floor plans.')
        seen.update(ids)
        views[key] = sheet
    if seen != set(RESOLVED) | set(OPEN) | set(JOINED):
        raise ValueError('Recheck vestibule coverage.')
    return encode_views(views)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--master', type=Path, required=True)
    content = build(read_master(parser.parse_args().master)[1])
    PRIVATE.mkdir(exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=PRIVATE, delete=False) as tmp:
        tmp.write(gzip.compress(content, mtime=0))
    Path(tmp.name).replace(PRIVATE/'vestibule-review.bin')
    print(len(RESOLVED), 'need input,', len(JOINED), 'joined,', len(OPEN), 'open')
