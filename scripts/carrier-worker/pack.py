"""Turn reviewed PGMaps XYZ inputs into private, byte-verified PMTiles releases.

Local by default. Never upload an original source manifest or a directory tree.
"""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

from pmtiles.reader import MmapSource, all_tiles
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import write

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / '.vite' / 'pgmaps-network'
RELEASES = ROOT / '.vite' / 'carrier-releases'


def catalogue():
    # The exact layer IDs, zoom bounds and formats both maps consume.
    script = """
    import {carrierGroups,carrierProviders,carrierStyles} from './src/maps/networks/carrierTiles'
    console.log(JSON.stringify(Object.fromEntries(carrierProviders.map(p=>[p,
      carrierStyles('',[p]).map(({vector,source},i)=>({
        ...carrierGroups[p].layers[i], vector, min:source.minzoom, max:source.maxzoom
      }))
    ]))))
    """
    return json.loads(subprocess.check_output(
        [ROOT / 'node_modules/.bin/tsx', '-e', script], cwd=ROOT, text=True))


def archive(folder, output, layer):
    vector = layer['vector']
    extension = '.mvt' if vector else '.png'
    entries = {}
    levels = set()
    for file in folder.glob('*/*/*' + extension):
        z, x, y = int(file.parent.parent.name), int(file.parent.name), int(file.stem)
        if not (layer['min'] <= z <= layer['max'] and 0 <= x < 2**z and 0 <= y < 2**z):
            raise ValueError(f'Out-of-range tile {file}')
        tile_id = zxy_to_tileid(z, x, y)
        if tile_id in entries:
            raise ValueError(f'Duplicate XYZ {file}')
        levels.add(z)
        entries[tile_id] = file
    if levels != set(range(layer['min'], layer['max'] + 1)):
        raise ValueError(f'Incomplete levels in {folder}: {levels}')
    total = 0
    expected = {}
    with write(output) as writer:
        for tile_id, file in sorted(entries.items()):
            data = file.read_bytes()
            if not 0 < len(data) <= 16 * 1024**2:
                raise ValueError(f'Invalid tile length {file}')
            if vector:
                if data[0] != 26 or b'default' not in data[:64]:
                    raise ValueError(f'Invalid TELUS layer {file}')
            elif not data.startswith(b'\x89PNG\r\n\x1a\n') or data[16:24] != (256).to_bytes(4, 'big') * 2:
                raise ValueError(f'Invalid coverage PNG {file}')
            expected[tile_id] = sha256(data).digest()
            total += len(data)
            writer.write_tile(tile_id, data)
        writer.finalize({'tile_type': TileType.MVT if vector else TileType.PNG,
                         'tile_compression': Compression.NONE},
                        {'name': layer['label'], **({'vector_layers': [{'id': 'default', 'fields': {}}]} if vector else {})})
    with output.open('rb') as f:
        for xyz, data in all_tiles(MmapSource(f)):
            if expected.pop(zxy_to_tileid(*xyz), None) != sha256(data).digest():
                raise ValueError(f'Tile round trip failed at {xyz} in {output}')
    if expected:
        raise ValueError(f'Missing tiles in {output}')
    return len(entries), total


def pack(target, providers, definitions):
    files = []
    counts = {}
    dates = {}
    for provider in providers:
        folder = SOURCE / provider / 'output'
        dest = target / provider / 'output'
        dest.mkdir(parents=True)
        name = 'tiles/sync-manifest.json' if provider == 'rogers' else 'manifest.json'
        date = json.loads((folder / name).read_text())['generatedAt']
        if not re.fullmatch(r'[0-9T:.Z-]{20,30}', date):
            raise ValueError('Invalid snapshot date')
        dates[provider] = date[:10]
        layers = []
        counts[provider] = 0
        for layer in definitions[provider]:
            key = layer['id']
            output = dest / (key + '.pmtiles')
            count, size = archive(folder / 'tiles' / key, output, layer)
            files.append(output)
            counts[provider] += count
            row = {'id': key, 'label': layer['label'], 'stats': {'saved': count, 'bytes': size}}
            if provider == 'rogers':
                row.update(layerId=key, stats={'downloaded': count, 'bytesSaved': size})
            elif provider == 'bell':
                path = Path('polygons') / (key + '.geojson.gz')
                data = (folder / path).read_bytes()
                if not data.startswith(b'\x1f\x8b') or len(data) > 64 * 1024**2:
                    raise ValueError(f'Invalid polygon file {path}')
                (dest / path).parent.mkdir(exist_ok=True)
                (dest / path).write_bytes(data)
                files.append(dest / path)
                row['polygonize'] = {'outputBytes': len(data)}
            layers.append(row)
            print(provider, key, count, 'verified', flush=True)
        (dest / name).parent.mkdir(exist_ok=True)
        (dest / name).write_text(json.dumps({'generatedAt': date, 'layers': layers}))
        files.append(dest / name)
    hashes = {str(f.relative_to(target)): sha256(f.read_bytes()).hexdigest() for f in files}
    info = json.dumps({'providers': counts, 'dates': dates, 'files': hashes}, sort_keys=True)
    release = sha256(info.encode()).hexdigest()[:24]
    (target / 'inventory.json').write_text(info)
    return release, hashes, counts


def upload(target, release, hashes):
    # This is a separate private bucket. Access still requires the Worker allowlist.
    import boto3
    client = boto3.client('s3', region_name='auto',
                          endpoint_url=f"https://{os.environ['CLOUDFLARE_ACCOUNT_ID']}.r2.cloudflarestorage.com")
    # Mark a release complete only once every object has been read back.
    for key in [*hashes, 'inventory.json']:
        obj = {'Bucket': 'pgmaps-carrier-tiles', 'Key': f'{release}/{key}'}
        content = (target / key).read_bytes()
        if key in hashes and sha256(content).hexdigest() != hashes[key]:
            raise ValueError(f'File changed after validation: {key}')
        client.put_object(**obj, Body=content)
        if client.get_object(**obj)['Body'].read() != content:
            raise ValueError(f'R2 round trip failed: {key}')


def main():
    definitions = catalogue()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('providers', nargs='+', choices=list(definitions))
    parser.add_argument('--publish-approved', metavar='REVIEWED_RELEASE_ID')
    args = parser.parse_args()
    RELEASES.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=RELEASES) as temp:
        target = Path(temp) / 'release'
        release, hashes, counts = pack(target, sorted(set(args.providers)), definitions)
        print('Release', release, counts, 'bytes', sum((target / f).stat().st_size for f in hashes))
        if args.publish_approved:
            if args.publish_approved != release:
                raise ValueError('Run locally first and review the release and redistribution rights')
            upload(target, release, hashes)
        if not (RELEASES / release).exists():
            target.rename(RELEASES / release)


if __name__ == '__main__':
    main()
