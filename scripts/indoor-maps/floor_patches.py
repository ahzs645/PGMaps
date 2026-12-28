"""Small, named display corrections against one registered Revit release."""
import gzip
import json
import struct

from floor_tiles import HERE, digest
from room_master import FLOORS, MODEL

DEFAULT = HERE / 'floor-patches.json'


def read_patches(path, visitor, master):
    data = json.loads(path.read_bytes())
    if (set(data) != {'version', 'model', 'visitor', 'finishes', 'walls'} or data['version'] != 1
            or data['model'] != MODEL or data['visitor'] != visitor
            or data['finishes'] != json.loads(DEFAULT.read_bytes())['finishes']):
        raise ValueError('Unreviewed floor patch set or source revision.')
    owners = {lid: floor for floor, group in zip(FLOORS, master['floors'], strict=True)
              for lid in group['levelIds']}
    ids = set()
    targets = set()
    special = set()
    for patch in data['walls']:
        if set(patch) != {'id', 'kind', 'floor', 'level', 'elements', 'enabled'}:
            raise ValueError('Unknown or missing wall patch fields.')
        name, kind, elements = patch['id'], patch['kind'], patch['elements']
        lid = patch['level']
        if (not isinstance(name, str) or not name or name in ids or type(patch['enabled']) is not bool
                or lid not in owners or owners[lid] != patch['floor']
                or not isinstance(elements, list) or not all(type(e) is int and e > 0 for e in elements)
                or len(elements) != {'glazed-sill': 3, 'stair-front': 1, 'wall-section': 1}.get(kind)
                or len(set(elements)) != len(elements) or any((lid, e) in targets for e in elements)
                or (kind == 'stair-front' and lid != 311)
                or (kind != 'wall-section' and lid in special)):
            raise ValueError(f'Invalid or duplicate wall patch {name}.')
        if kind != 'wall-section':
            special.add(lid)
        ids.add(name)
        targets.update((lid, e) for e in elements)
    return data


def payload(data):
    size, = struct.unpack_from('<I', data)
    return json.loads(data[4 + size:])


def compare(page, candidate, changes, drawings):
    """Only a named wall change may alter a detail packet on its own floor."""
    comparison = {}
    for level in FLOORS:
        name = f'floor-details-{level}.bin'
        previous, current = (gzip.decompress((directory / name).read_bytes()) for directory in (page, candidate))
        before, after = payload(previous), payload(current)
        if any(before.get(k) != after.get(k) for k in ('tile', 'rooms', 'cells', 'coveredCells', 'depth')):
            raise ValueError(f'{level}: changed base drawing, room picking or deck mask.')
        # Patch omissions are index offsets in the base drawing. Existing
        # return-flight and theatre omissions must remain on both variants.
        faces = drawings[level][0]
        for index in set(before['overhead']) ^ set(after['overhead']):
            if (index % 3 or not 0 <= index // 3 < len(faces)
                    or faces[index // 3, 0, 3] not in (0xdeded9, 0xa3a3a0)):
                raise ValueError(f'{level}: wall patch would mask or uncover a non-wall face.')
        if previous != current and level not in changes:
            raise ValueError(f'{level}: unexpected geometry change outside a wall patch.')
        comparison[level] = dict(before=digest(previous), after=digest(current), rooms=len(after['rooms']),
                                 cells=len(after['cells']), changed=previous != current)
    for name in ('campus-exterior.bin', 'facility-cells.json'):
        a, b = ((directory / name).read_bytes() for directory in (page, candidate))
        if name.endswith('.bin'):
            a, b = gzip.decompress(a), gzip.decompress(b)
        if a != b:
            raise ValueError(f'{name} changed outside a floor patch.')
    return comparison


def changed_floors(current, candidate):
    def by_id(data):
        return {patch['id']: patch for patch in data['walls'] if patch['enabled']}
    old, new = by_id(current), by_id(candidate)
    return {p['floor'] for name in old.keys() | new.keys() if old.get(name) != new.get(name)
            for p in (old.get(name), new.get(name)) if p}


WALL_FILES = ('wall-posts.json', 'exterior-walls.json')


def apply_changes(page, candidate, comparison, config=DEFAULT):
    """Keep the previous config and exact packets for reverting a local patch."""
    edits = [(config, candidate / config.name)]
    for level, row in comparison.items():
        if row['changed']:
            name = f'floor-details-{level}.bin'
            for folder, key in ((page, 'before'), (candidate, 'after')):
                if digest(gzip.decompress((folder / name).read_bytes())) != row[key]:
                    raise ValueError('Floor changed during the build. Re-run against the current map.')
            edits.append((page / name, candidate / name))
    # The plain walls and the exterior beneath them follow the floors.
    edits += [(page / name, candidate / name) for name in WALL_FILES if (candidate / name).exists()]
    previous = candidate / 'previous'
    previous.mkdir()
    for target, _ in edits:
        (previous / target.name).write_bytes(target.read_bytes())
    try:
        for target, source in edits:
            target.write_bytes(source.read_bytes())
    except BaseException:
        for target, _ in edits:
            target.write_bytes((previous / target.name).read_bytes())
        raise
