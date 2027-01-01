"""Compile the registered Revit visitor project into public floor candidates.

Only the six drawings and a comparison report leave the private build folder.
The optional prepared ZIP caches the native floor preparation, never the public
mesh, triangulation, labels or cutaway. See docs/indoor-maps.md.
"""
import argparse
import gzip
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from floor_tiles import HERE, PAGE, TILES, compile_tile, digest, public_tiles
from floor_patches import DEFAULT
from room_master import MODEL


VIEWER = '7a14cc29fed8810d863f9446a7a19d06308fe05b861ea92b047acf66e26e2991'
PREPARED = '472cf96b4390abf5cfd3fc12f2453d0d64abfa57568fc917e7a557e14264346f'


def checked(path, expected):
    if digest(path.read_bytes()) != expected:
        raise ValueError(f'Review the source revision of {path.name} before rebuilding.')


def exporter(repo, revision, work):
    """Run the pinned build without modifying the developer's checkout."""
    directory = work / 'exporter'
    directory.mkdir()
    source = subprocess.check_output([
        'git', '-C', repo, 'archive', revision, 'app/indoor-project', 'app/campus-map',
        'scripts/indoor', 'package.json', 'package-lock.json', 'tsconfig.json',
    ])
    subprocess.run(['tar', '-xf', '-'], input=source, cwd=directory, check=True)
    subprocess.run(['npm', 'ci', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline'],
                   cwd=directory, check=True)

    def run(script, *args, capture=False):
        result = subprocess.run(['node', '--max-old-space-size=12288', '--expose-gc', '--import', 'tsx',
                                 f'scripts/indoor/{script}', *args], cwd=directory, check=True,
                                stdout=subprocess.PIPE if capture else None, text=True)
        if capture:
            return result.stdout.strip()
    return run


def compile_scene(run, viewer, prepared, work):
    data = work / 'private-site/data'
    project = data / 'unbc'
    drawings = data / 'visitor-3d'
    if prepared:
        checked(prepared, PREPARED)
        with ZipFile(prepared) as archive:
            for name in archive.namelist():
                if name.startswith('private-site/data/unbc/'):
                    archive.extract(name, work)
    else:
        run('export-progressive-viewer.ts', viewer, project, '--prepare', '--no-offline', '--gzip-only')

    provenance = json.loads((project / 'manifest.json').read_bytes())['provenance']
    with ZipFile(viewer) as archive:
        manifest = json.loads(archive.read('manifest.json'))
        dataset = archive.read(manifest['indoor']['path'])
    if (provenance['packageSha256'] != VIEWER or provenance['source']['modelSha256'] != MODEL
            or provenance['source']['roomsSha256'] != manifest['sourceRoomsSha256']
            or provenance['datasetSha256'] != digest(dataset)):
        raise ValueError('Revit, rooms and prepared floors must be from the same project.')
    indoor = work / 'indoor.json'
    indoor.write_bytes(dataset)
    details = run('visitor-3d-details.ts', indoor, project / 'manifest.json', drawings, capture=True)
    index = run('export-visitor-3d.ts', project, drawings / f'{details}.json', drawings,
                work / 'private-audit.json', capture=True)
    run('export-campus-scene.mjs', data, index, work / 'scene')
    return work / 'scene'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('viewer', type=Path, help='Matching private UNBC.campus-viewer.zip')
    parser.add_argument('--prepared', type=Path, help='Optional matching 02 - Floors.zip')
    parser.add_argument('--openindoormaps', type=Path, default=HERE.parents[2] / 'openindoormaps')
    parser.add_argument('--output', type=Path, required=True, help='New local folder outside PGMaps')
    args = parser.parse_args()
    if args.output.exists() or args.output.resolve().is_relative_to(HERE.parents[1]):
        parser.error('Use a new output directory outside PGMaps.')
    checked(args.viewer, VIEWER)
    pin = json.loads((PAGE / 'visitor.json').read_bytes())
    tiles = public_tiles(pin)
    patches = json.loads(DEFAULT.read_bytes())
    if patches['version'] != 1 or patches['model'] != MODEL or patches['visitor'] != pin['sha256']:
        raise ValueError('Review finish patches against this release.')
    with TemporaryDirectory(prefix='unbc-floors-') as folder:
        work = Path(folder).resolve()
        run = exporter(args.openindoormaps, pin['revision'], work)
        scene = compile_scene(run, args.viewer.resolve(), args.prepared, work)
        # The directory and public geometry are linked by the same graph.
        original = work / 'exporter/app/campus-map/scene'
        if (scene / 'places.json').read_bytes() != (original / 'places.json').read_bytes():
            raise ValueError('Public places changed. Review directory and routing before updating.')
        report, compiled = {}, {}
        for level in TILES:
            raw = gzip.decompress((scene / f'{level}.bin').read_bytes())
            compiled[level], report[level] = compile_tile(level, raw, tiles[level], patches['finishes'])
        args.output.mkdir(parents=True, mode=0o700)
        for level in TILES:
            (args.output / f'{level}.bin').write_bytes(compiled[level])
        receipt = dict(model=MODEL, viewer=VIEWER, visitor=pin['sha256'], cached=bool(args.prepared), tiles=report)
        (args.output / 'comparison.json').write_text(json.dumps(receipt, indent=2) + '\n')
        print(f'Checked {len(report)} drawings against the pinned visitor.')


if __name__ == '__main__':
    main()
