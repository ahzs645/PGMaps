"""Prepare authorized provider ZIPs for local review, outside public/ and the app.

Accept only the existing PGMaps XYZ layout. Never extract paths from a ZIP
verbatim or include an archive's local machine paths in a served manifest.
"""
from pathlib import Path
import argparse
import json
import re
import tempfile
from zipfile import ZipFile

PROVIDERS = ('telus', 'bell', 'rogers')
TARGET = Path(__file__).resolve().parents[1] / '.vite' / 'pgmaps-network'
TILE = re.compile(r'tiles/([a-z0-9_-]{1,48})/(\d{1,2})/(\d{1,5})/(\d{1,5})\.(png|mvt)')


def stage_bell_polygons(archive, dest):
    # The web polygon toggle expects the same dated release as the Bell XYZ tiles.
    for member in archive.infolist():
        match = re.fullmatch(r'bell-output/polygons/([a-z0-9_-]{1,48}\.geojson\.gz)', member.filename)
        if not match:
            continue
        if member.file_size > 64 * 1024 * 1024:
            raise ValueError('Oversized Bell polygon product')
        data = archive.read(member)
        if not data.startswith(b'\x1f\x8b'):
            raise ValueError('Invalid Bell polygon product')
        folder = dest / 'polygons'
        folder.mkdir(parents=True, exist_ok=True)
        with (folder / match[1]).open('xb') as out:
            out.write(data)


def prepare(source, target, provider):
    prefix = provider + '-output/'
    dest = target / provider / 'output'
    manifest = 'tiles/sync-manifest.json' if provider == 'rogers' else 'manifest.json'
    count = 0
    with ZipFile(source / (provider + '-output.zip')) as archive:
        meta = json.loads(archive.read(prefix + manifest))
        if provider == 'bell':
            stage_bell_polygons(archive, dest)
        for member in archive.infolist():
            if not member.filename.startswith(prefix):
                continue
            name = member.filename[len(prefix):]
            match = TILE.fullmatch(name)
            if not match:
                continue
            _, z, x, y, ext = match.groups()
            if (ext == 'mvt') != (provider == 'telus') or int(z) > 12 or max(int(x), int(y)) >= 2**int(z):
                raise ValueError('Unexpected XYZ coordinate or format')
            if member.file_size > 16 * 1024 * 1024:
                raise ValueError('Oversized network tile')
            data = archive.read(member)
            if not data or (ext == 'png' and not data.startswith(b'\x89PNG\r\n\x1a\n')):
                raise ValueError('Invalid tile')
            path = dest / name
            path.parent.mkdir(exist_ok=True, parents=True)
            with path.open('xb') as out:
                out.write(data)
            count += 1
    if count == 0:
        raise ValueError('No tiles found in ' + provider)
    keys = ('generatedAt', 'bellTimestamp', 'coverageUpdated', 'requested')
    clean = {k: meta[k] for k in keys if k in meta}
    clean['layers'] = [{k: row[k] for k in ('id', 'layerId', 'label', 'style', 'configuredZoomRange', 'stats')
                        if k in row} for row in meta['layers']]
    (dest / manifest).write_text(json.dumps(clean))
    print(provider, count, 'verified tiles', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archives', type=Path)
    args = parser.parse_args()
    TARGET.parent.mkdir(exist_ok=True)
    if TARGET.exists():
        raise SystemExit('Move the previous .vite/pgmaps-network cache before replacing it.')
    with tempfile.TemporaryDirectory(dir=TARGET.parent) as scratch:
        stage = Path(scratch) / 'cache'
        for name in PROVIDERS:
            prepare(args.archives, stage, name)
        stage.rename(TARGET)
