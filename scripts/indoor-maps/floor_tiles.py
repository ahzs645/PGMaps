"""Reconcile public triangle order before binding cutaways to a visitor tile."""

from difflib import SequenceMatcher
import gzip
from hashlib import sha256
import json
from pathlib import Path
import struct
import subprocess
from zipfile import ZipFile

import numpy as np

from room_master import FLOORS

HERE = Path(__file__).resolve().parent
PAGE = HERE.parents[1] / 'src/pages/dev-indoor-maps'
TILES = (*FLOORS, 'campus')
HEADER = struct.Struct('<5I')
# Only public horizontal floor finishes and room tops can be retained.
FINISHES = (0xdcebf2, 0xf7f7f5, 0xf1f2f4, 0xffce7c, 0xbba9e6, 0xc9b9ed,
            0xdfb6bd, 0xffdb95, 0xdcd7ed, 0xbce7f1, 0xeab9d4, 0xa1d9bf)


def digest(data):
    return sha256(data).hexdigest()


def public_tiles(pin):
    path = HERE / 'visitor.zip'
    if digest(path.read_bytes()) != pin['sha256']:
        raise ValueError('The visitor package does not match its pin.')
    with ZipFile(path) as archive:
        tiles = {}
        for floor in TILES:
            name, = (n for n in archive.namelist() if n.startswith(f'assets/{floor}-') and n.endswith('.bin'))
            tiles[floor] = archive.read(name)
    if digest(tiles['campus']) != json.loads((PAGE / 'entrances.json').read_text())['outline']:
        raise ValueError('Check the new visitor shell against the City controls and entrances first.')
    return tiles


def decode(raw):
    version, n, size, common, plain = HEADER.unpack_from(raw)
    if version != 1 or not 0 < common <= plain <= size or any(i % 3 for i in (size, common, plain)):
        raise ValueError('Unknown visitor drawing format.')
    data = np.frombuffer(raw, '<i4', n * 4, HEADER.size).reshape(4, n).T
    order = np.frombuffer(raw, '<i4', size, HEADER.size + n * 16).cumsum()
    if order.min() < 0 or order.max() >= n:
        raise ValueError('Invalid vertex reference.')
    return data[order].reshape(-1, 3, 4), raw[HEADER.size + 16 * n + 4 * size:]


def reconcile(floor, source, published, finishes):
    """Retain just the changed paint runs, never a whole fallback floor.

    Face offsets are used by both theatre variants, room picking and overhead
    omissions. Never transfer an offset between different triangulations.
    """
    faces, labels = decode(source)
    restored = removed = 0
    if source != published:
        if digest(source) != finishes.get(floor):
            raise ValueError(f'{floor}: unreviewed floor export. Compare it before adding a patch.')
        original, old_labels = decode(published)
        if labels != old_labels:
            raise ValueError(f'{floor}: public labels changed.')

        def ranges(raw):
            _, _, size, common, plain = HEADER.unpack_from(raw)
            return [0, common // 3, plain // 3, size // 3]

        def keys(triangles):
            return np.ascontiguousarray(triangles).reshape(-1, 12).view('V48').ravel().tolist()

        def check(run):
            if len(run) and (np.ptp(run[:, :, 1], axis=1).any() or not np.isin(run[:, :, 3], FINISHES).all()):
                raise ValueError(f'{floor}: a finish patch touches a protected face.')

        a, b = ranges(source), ranges(published)
        pieces = []
        for i in range(3):
            fresh, old = faces[a[i]:a[i + 1]], original[b[i]:b[i + 1]]
            diff = SequenceMatcher(None, keys(fresh), keys(old), autojunk=False)
            for tag, start, end, left, right in diff.get_opcodes():
                if tag == 'equal':
                    pieces.append(fresh[start:end])
                else:
                    check(fresh[start:end])
                    check(old[left:right])
                    pieces.append(old[left:right])
                    removed += end - start
                    restored += right - left
        faces = np.concatenate(pieces)
        if not np.array_equal(faces, original):
            raise ValueError(f'{floor}: unresolved differences after applying the finish patch.')
    return faces, labels, dict(source=digest(source), approved=digest(published),
                               faces=len(faces), labels=len(json.loads(labels)),
                               removed=removed, restored=restored)


def encode(faces, labels, shared, plain):
    """Index by first occurrence, exactly as the web decoder expects."""
    rows = np.ascontiguousarray(faces, dtype='<i4').reshape(-1, 4).view('V16').ravel()
    points, first, inverse = np.unique(rows, return_index=True, return_inverse=True)
    order = first.argsort()
    vertices = points[order].view('<i4').reshape(-1, 4)
    indices = order.argsort()[inverse]
    header = HEADER.pack(1, len(vertices), len(indices), shared, plain)
    return header + vertices.T.tobytes() + np.diff(indices, prepend=0).astype('<i4').tobytes() + labels


def compile_tile(level, raw, tile, finishes):
    published = gzip.decompress(tile)
    faces, labels, report = reconcile(level, raw, published, finishes)
    _, _, _, common, plain = HEADER.unpack_from(published)
    result = encode(faces, labels, common, plain)
    if result != published:
        raise ValueError(f'{level}: indexing or labels changed during rebuild.')
    # Hash pins include gzip headers. macOS records a different OS byte and
    # some Node distributions use a different zlib. Only reuse the compressed
    # envelope after comparing every byte of the regenerated drawing above.
    compressed = subprocess.check_output([
        'node', '-e', 'process.stdout.write(require("node:zlib").gzipSync(require("node:fs").readFileSync(0),{level:9}))'
    ], input=result)
    normalized = compressed[:9] + tile[9:10] + compressed[10:]
    report['reusedCompression'] = normalized != tile
    return (tile if report['reusedCompression'] else normalized), report


def build_tiles(scene, tiles):
    drawings = {}
    for level, original in tiles.items():
        data = (scene / f'{level}.bin').read_bytes() if scene else original
        if data != original:
            raise ValueError(f'{level}: re-export and review this tile before binding face offsets.')
        raw = gzip.decompress(data)
        faces, labels = decode(raw)
        _, _, _, shared, plain = HEADER.unpack_from(raw)
        drawings[level] = (faces, json.loads(labels), shared, plain, digest(data))
    return drawings
