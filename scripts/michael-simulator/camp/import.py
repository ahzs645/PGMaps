"""Bake only the CC0 parts used at camp. See README.md for the pinned originals."""

from base64 import b64encode
from collections import defaultdict
from math import dist
from hashlib import sha256
from json import loads
from pathlib import Path
from struct import iter_unpack, pack, unpack_from
from sys import argv
from zipfile import ZipFile

source = Path(argv[1])
scene = Path(__file__).resolve().parents[3] / 'src/pages/dev-michael-simulator/scene/camp'


def original(name, checksum):
    path = source / name
    if sha256(path.read_bytes()).hexdigest() != checksum:
        raise ValueError(f'Unexpected {name}. Check the source and licence before updating.')
    return path


def obj(archive, name):
    """All selected OBJ files have positive position indices and convex faces."""
    points = []
    for line in archive.read(name + '.obj').decode().splitlines():
        if not line.strip():
            continue
        key, *data = line.split()
        if key == 'v':
            points.append(tuple(map(float, data)))
        if key == 'usemtl':
            material = data[0]
        if key == 'f':
            face = [points[int(item.split('/')[0]) - 1] for item in data]
            for i in range(1, len(face) - 1):
                yield material, (face[0], face[i], face[i + 1])


def cleat():
    """The lower front right catch on the two crossing tent poles."""
    glb = original('horrd.glb', 'b9c1738c2261df9ac3f8ed38752135504f7d1b0d36b618244aa452d4a288057a').read_bytes()
    end = 20 + unpack_from('<I', glb, 12)[0]
    scene = loads(glb[20:end])

    def values(index, fmt, component):
        entry = scene['accessors'][index]
        view = scene['bufferViews'][entry['bufferView']]
        assert entry['componentType'] == component and 'byteStride' not in view
        offset = end + 8 + view['byteOffset'] + entry.get('byteOffset', 0)
        return list(iter_unpack(fmt, glb[offset:offset + view['byteLength']]))

    for part in scene['meshes'][6]['primitives']:
        points = values(part['attributes']['POSITION'], '<fff', 5126)
        for triangle in values(part['indices'], '<HHH', 5123):
            face = [points[i] for i in triangle]
            if all(x > 0 and z > 0 and y < .45 for x, y, z in face):
                yield scene['materials'][part['material']]['name'][:2], face


def blanket(triangles, target=150):
    """Reduce the draped blanket by collapsing edges, preserving the creases."""
    def normal(a, b, c):
        x, y, z = (i - j for i, j in zip(a, b))
        u, v, w = (i - j for i, j in zip(a, c))
        vector = (y * w - z * v, z * u - x * w, x * v - y * u)
        length = dist(vector, (0, 0, 0))
        return tuple(n / length for n in vector) if length else vector

    while True:
        neighbours = defaultdict(set)
        faces = defaultdict(list)
        for triangle in triangles:
            n = normal(*triangle)
            for p in triangle:
                neighbours[p].update(q for q in triangle if q != p)
                faces[p].append((n, triangle))
        if len(neighbours) <= target:
            return triangles

        def error(a, b):
            delta = tuple(i - j for i, j in zip(a, b))
            # Favour short edges that lie in the planes of the surrounding faces.
            return dist(a, b) * .025 + max(
                abs(sum(i * j for i, j in zip(n, delta))) for n, _ in faces[a])

        def flips(a, b):
            for old, triangle in faces[a]:
                if b not in triangle:
                    new = normal(*(b if p == a else p for p in triangle))
                    if sum(i * j for i, j in zip(old, new)) < .2:
                        return True
            return False

        # A collapse with other shared neighbours would seal the fold or
        # tear a hole. Only move one vertex per neighbourhood each pass.
        edges = sorted((error(p, q), p, q) for p, ring in neighbours.items()
                       for q in ring if len(ring & neighbours[q]) == 2)
        fixed = set()
        replace = {}
        for _, p, q in edges:
            if p in fixed or q in fixed or flips(p, q):
                continue
            replace[p] = q
            fixed.update(neighbours[p])
            fixed.update(neighbours[q])
            if len(neighbours) - len(replace) == target:
                break
        assert replace
        triangles = [tuple(replace.get(p, p) for p in t) for t in triangles]
        triangles = [t for t in triangles if len(set(t)) == 3]


def bedding(faces):
    cover = []
    for material, face in faces:
        if material == 'azulescuro':
            cover.append(face)
        else:
            yield material, face
    for face in blanket(cover):
        yield 'azulescuro', face


def bake(name, faces, colours, origin, scale):
    # Signed millimetres and a paint index per vertex. Split vertices across
    # material boundaries so the steel handles do not blend into the enamel.
    vertices = {}
    triangles = {}
    for material, face in faces:
        if material not in colours:
            continue
        tri = []
        for p in face:
            coords = tuple(round((a - b) * s * 1000) for a, b, s in zip(p, origin, scale))
            key = (*coords, colours[material])
            tri.append(vertices.setdefault(key, len(vertices)))
        if len(set(tri)) == 3:
            triangles.setdefault(tuple(sorted(tri)), tri)
    assert triangles and len(vertices) < 65536
    raw = pack('<H', len(vertices)) + b''.join(pack('<hhhB', *v) for v in vertices)
    raw += b''.join(pack('<BBB' if len(vertices) <= 256 else '<HHH', *t) for t in triangles.values())
    print(name, len(vertices), 'vertices', len(triangles), 'triangles')
    return f"  {name}: '{b64encode(raw).decode()}',\n"


kit = original('survival_pack_-_sept_2020.zip', '8c49adf65f6307f09b2bb41bb776224f597430a374486d99d810855e8e85dbfe')
tent = original('low_poly_camping_assets.zip', '34b4aa55868bceea366265bffc1f07baf2c503a2d7e27a1529ef9798ef712f12')
parts = []
with ZipFile(kit) as archive:
    base = 'Survival Pack - Sept 2020/OBJ/'
    parts.append(bake('pan', obj(archive, base + 'Pan'), {'Black': 0},
                      (0, -.273504, 1.4917855), (.226, .27, .226)))
    parts.append(bake('pot', obj(archive, base + 'Pot'), {'Black': 0, 'Grey': 1},
                      (0, -.00512, -.001104), (.178, .176, .178)))
    parts.append(bake('tin', obj(archive, base + 'Can_Open'), {'LightGrey': 0, 'Grey': 1},
                      (0, 0, 0), (.312, .312, .312)))
with ZipFile(tent) as archive:
    parts.append(bake('bed', bedding(obj(archive, 'obj/sleeping_bag')), {'verdeagua': 0, 'azulescuro': 1},
                      (2.87, .832186, -.847684), (.59, .59, .59)))
    parts.append(bake('pack', obj(archive, 'obj/backpack'), {
        'verde001': 0, 'marromclaro007': 1, 'marromalaranjando002': 1,
        'cinza005': 2, 'cinza.006': 2, 'marrom002': 3,
    }, (.028, .583, .333474), (.42, .45, .41)))
parts.append(bake('clip', cleat(), {'03': 0, '04': 1}, (1.016, .364, .773), (1, 1, 1)))
content = ('// CC0 gear from Quaternius, Saraskau and Horrd. Generated by scripts/michael-simulator/camp/import.py\n'
           'export const gear = {\n' + ''.join(parts) + '}\n')
(scene / 'gear.generated.ts').write_text(content)
