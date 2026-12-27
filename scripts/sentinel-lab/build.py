# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = [
#   "numpy==2.2.4", "pillow==12.3.0", "scipy==1.15.3", "rasterio==1.4.4",
#   "torch==2.8.0", "torchvision==0.23.0", "sen2sr==0.8.5", "timm==1.0.32",
#   "matplotlib>=3.9,<4", "safetensors>=0.6,<1",
# ]
# [tool.uv.sources]
# torch = [{ index = "cpu", marker = "sys_platform != 'darwin'" }]
# torchvision = [{ index = "cpu", marker = "sys_platform != 'darwin'" }]
# [[tool.uv.index]]
# name = "cpu"
# url = "https://download.pytorch.org/whl/cpu"
# explicit = true
# ///
"""Build PGMaps Sentinel-2 Lab data from two Earth Search items on CPU."""

import argparse
import base64
import csv
import gzip
import hashlib
import importlib.util
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates
import torch

from sources import BANDS, REVISION, TEN_METRE, model_files, save, scene, validate

ROOT = Path(__file__).resolve().parents[2]
CONFIG = ROOT / 'src/pages/dev-sentinel-lab/study.json'
PUBLIC = ROOT / 'public/data/sentinel-lab'
WORK = ROOT / 'tmp/sentinel-lab'


def model(directory):
    # model_files has checked the immutable upstream loader and all six weights.
    spec = importlib.util.spec_from_file_location('sen2sr_loader', directory / 'load.py')
    loader = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(loader)
    return loader.compiled_model(directory, device='cpu').eval()


def repeat(array, factor):
    return array.repeat(factor, axis=0).repeat(factor, axis=1)


def window(arrays, side):
    """Keep 14 real 10 m pixels on each side of each 200 × 200 square."""
    result = {}
    for name in (*BANDS, 'scl'):
        scale = 1 if name in TEN_METRE else 2
        start = (200 if side == 'east' else 0) // scale
        result[name] = arrays[name][:, start:start + 228 // scale]
    return result


@torch.inference_mode()
def predict(net, bands):
    image = np.stack([bands[b] if b in TEN_METRE else repeat(bands[b], 2)
                      for b in BANDS]).astype('float32') / 10000
    middle = np.empty((10, 200, 200), dtype='float32')
    fine = np.empty((10, 800, 800), dtype='float32')
    stages = []
    hook = net.f2_model.register_forward_hook(lambda _model, _args, out: stages.append(out))
    try:
        for row in (0, 100):
            for col in (0, 100):
                patch = image[None, :, row:row + 128, col:col + 128].copy()
                value = net(torch.from_numpy(patch)).numpy()[0]
                # Stitch patch interiors only. 14 native pixels correspond to 56 fine pixels.
                middle[:, row:row + 100, col:col + 100] = stages.pop().numpy()[0, :, 14:-14, 14:-14]
                y, x = row * 4, col * 4
                fine[:, y:y + 400, x:x + 400] = value[:, 56:-56, 56:-56]
    finally:
        hook.remove()
    if not np.isfinite(middle).all() or not np.isfinite(fine).all():
        raise ValueError('Non-finite SEN2SRLite output')
    return middle, fine


def bilinear(band):
    # Interpolate the reflectance at each 2.5 m cell centre, using the original band spacing.
    centres = ((np.arange(800) + 0.5) * 2.5 + 140) / (2280 / len(band)) - 0.5
    return map_coordinates(band * 0.0001, np.meshgrid(centres, centres, indexing='ij'), order=1)


def ratio(left, right):
    a, b = np.maximum(np.asarray([left, right], dtype=float), 0)
    return np.divide(a - b, a + b, out=np.full(a.shape, np.nan), where=a + b > 0)


def webp(chw, quality):
    buffer = io.BytesIO()
    Image.fromarray(chw.transpose(1, 2, 0)).save(buffer, 'WEBP', quality=quality)
    return buffer.getvalue()


def image(rgb):
    pixels = np.round(np.clip((rgb - 0.01) * 4.9, 0, 1) ** 0.8 * 255).astype('uint8')
    return 'data:image/webp;base64,' + base64.b64encode(webp(pixels, 96)).decode()


def observation(net, bands, key, later, data):
    def core(name):
        pad = 14 if name in TEN_METRE else 7
        return bands[name][pad:-pad, pad:-pad]

    for name in ['nir', 'swir22', 'scl'] + (['green', 'swir16'] if later else []):
        data[key + name] = base64.b64encode(core(name).astype('<u2').tobytes()).decode()
    mid, fine = predict(net, bands)
    data[key + 'native'] = image(np.stack([core(b) for b in ('red', 'green', 'blue')]) / 10000)
    data[key + 'model'] = image(fine[[2, 1, 0]])
    valid = repeat(np.isin(core('scl'), [4, 5, 6, 7]), 2)
    indices = {}
    for metric, a, b in [('dNBR', 'nir', 'swir22'), ('MNDWI', 'green', 'swir16')]:
        if metric == 'MNDWI' and not later:
            continue
        i, j = BANDS.index(a), BANDS.index(b)
        indices[metric] = {
            'original': ratio(core(a) * 0.0001, repeat(core(b), 2) * 0.0001),
            'lite10': ratio(mid[i], mid[j]),
            'lite25': ratio(fine[i], fine[j]),
            'interp': ratio(bilinear(bands[a]), bilinear(bands[b])),
        }
    return valid, indices


def build_square(net, side, arrays, keys, output, rows):
    data = {}
    valid0, before = observation(net, window(arrays[0], side), keys[0], False, data)
    valid1, after = observation(net, window(arrays[1], side), keys[1], True, data)
    encoded = json.dumps(data, separators=(',', ':')).encode()
    (output / f'{side}.json.gz').write_bytes(gzip.compress(encoded, compresslevel=9, mtime=0))

    for metric, threshold in [('dNBR', 0.27), ('MNDWI', 0.0)]:
        mask = valid0 & valid1 if metric == 'dNBR' else valid1
        if not mask.any():
            raise ValueError(f'No usable cells in {side} for {metric}')
        for method, later in after[metric].items():
            values = later
            if metric == 'dNBR':
                # PGMaps rounds each NBR to float32 before subtracting in double precision.
                values = before[metric][method].astype('float32').astype(float) - later.astype('float32')
            scale = len(values) // 200
            valid = repeat(mask, scale)
            if not np.isfinite(values[valid]).all():
                raise ValueError(f'Undefined {metric} in clear cells for {method}')
            if method == 'original':
                reference = values >= threshold
            else:
                grid = np.where(valid, values, np.nan).astype('<f4')
                name = f'{side}-{metric}{method}.f32.gz'
                with (output / name).open('wb') as file:
                    with gzip.GzipFile(filename='', fileobj=file, mode='wb', compresslevel=6, mtime=0) as gz:
                        gz.write(grid.tobytes())
                values = grid.astype(float)
            flagged = values >= threshold
            different = flagged ^ repeat(reference, scale)
            cells_per_ha = 100 * scale ** 2
            rows.append([side, metric, method, threshold, mask.sum() / 100,
                         (flagged & valid).sum() / cells_per_ha, (different & valid).sum() / cells_per_ha])


def verify(generated):
    """Ignore gzip header and encoder differences. Compare decoded data and default classifications."""
    for path in generated.iterdir():
        baseline = PUBLIC / path.name
        if path.name.endswith('.f32.gz'):
            actual, expected = [np.frombuffer(gzip.decompress(p.read_bytes()), '<f4') for p in (path, baseline)]
            np.testing.assert_allclose(actual, expected, atol=1e-5, rtol=0, equal_nan=True, err_msg=path.name)
            threshold = 0.27 if 'dNBR' in path.name else 0.0
            np.testing.assert_array_equal(actual.astype(float) >= threshold, expected.astype(float) >= threshold)
        elif path.name.endswith('.json.gz'):
            a, b = [json.loads(gzip.decompress(p.read_bytes())) for p in (path, baseline)]
            if a.keys() != b.keys():
                raise ValueError(f'Unexpected fields in {path.name}')
            for field in a:
                if field.endswith(('native', 'model')):
                    check_image(*(base64.b64decode(data[field].split(',')[1]) for data in (a, b)))
                elif a[field] != b[field]:
                    raise ValueError(f'Unexpected values in {path.name} {field}')
        else:
            check_image(path.read_bytes(), baseline.read_bytes())


def check_image(a, b):
    left, right = (np.asarray(Image.open(io.BytesIO(data)), dtype=float) for data in (a, b))
    if left.shape != right.shape or np.abs(left - right).mean() > 1:
        raise ValueError('Regenerated WebP differs from the reference image')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--study', type=Path, default=CONFIG, help='Study JSON, defaults to the active PGMaps study')
    parser.add_argument('--offline', action='store_true', help='Use only cached scenes and model files')
    parser.add_argument('--check', action='store_true', help='Compare the rebuild against the active PGMaps data')
    parser.add_argument('--install', action='store_true', help='Replace the PGMaps study configuration and data')
    parser.add_argument('--threads', type=int, default=4, help='CPU threads for inference')
    args = parser.parse_args()
    if args.threads < 1:
        parser.error('--threads must be positive')
    study_bytes = args.study.read_bytes()
    study = json.loads(study_bytes)
    dates = validate(study)
    if args.check and study != json.loads(CONFIG.read_text()):
        parser.error('--check requires the active study')
    fmt = '%Y' if dates[0].year != dates[1].year else '%Y%m%d'
    keys = [d.strftime(fmt) for d in dates]
    cache = WORK / 'cache'
    directory = model_files(cache, args.offline)
    arrays = [scene(study, study[k], cache, args.offline) for k in ('before', 'after')]
    torch.set_num_threads(args.threads)
    torch.set_num_interop_threads(1)
    network = model(directory)
    destination = WORK / 'output' / study['slug']
    with TemporaryDirectory(dir=WORK) as folder:
        stage = Path(folder)
        out = stage / 'data'
        out.mkdir()
        for key, source in zip(keys, arrays):
            (out / f'context{key}.webp').write_bytes(webp(source['visual'], 92))
        rows = [['side', 'metric', 'method', 'cutoff', 'usable_ha', 'flagged_ha', 'different_ha']]
        for side in ('east', 'west'):
            print('Processing', side, flush=True)
            build_square(network, side, arrays, keys, out, rows)
        if args.check:
            verify(out)
            print('Verified the scene bands, imagery and all comparison grids against PGMaps.')
        (stage / 'study.json').write_bytes(study_bytes)
        with (stage / 'areas.csv').open('w', newline='') as stream:
            csv.writer(stream).writerows(rows)
        info = {
            'model': 'SEN2SRLite', 'revision': REVISION, 'dates': list(map(str, dates)),
            'credit': 'Contains modified Copernicus Sentinel data ' + ', '.join(sorted({str(d.year) for d in dates})),
            'sha256': {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(out.iterdir())},
        }
        (stage / 'manifest.json').write_text(json.dumps(info, indent=2) + '\n')
        for path in stage.rglob('*'):
            if path.is_file():
                save(destination / path.relative_to(stage), path.read_bytes())
        if args.install:
            for path in out.iterdir():
                save(PUBLIC / path.name, path.read_bytes())
            save(CONFIG, (stage / 'study.json').read_bytes())
            print('Installed the study in PGMaps. Review git diff before committing.')
    print('Results:', destination)


if __name__ == '__main__':
    main()
