"""Read the pinned Reviter authoring archive outside the web root."""
from hashlib import sha256
import json
from zipfile import ZipFile

import numpy as np
import shapely as sh


MASTER = 'd4d36d188dd635cae7d4225abdb1a3707eed6427180e072f64fc59f4ea006dfc'
MODEL = '8c294549ee667ed7aba38f1f4f3a53514dae7544af97f0157ee8187dd8702178'
FLOORS = ('B', '1', '2', '3', '4')


def read_master(path):
    if sha256(path.read_bytes()).hexdigest() != MASTER:
        raise ValueError('Review the new master, storeys, registration and label decisions before repinning.')
    with ZipFile(path) as archive:
        manifest = json.loads(archive.read('manifest.json'))
        if sha256(archive.read(manifest['model']['path'])).hexdigest() != MODEL:
            raise ValueError('The room master and exterior need the same RVT.')
        annotations = json.loads(archive.read(manifest['floors']['path']))['annotations']
        data = json.loads(archive.read(manifest['indoor']['path']))
    if data['nativeExploreMapping']['sourceModelSha256'] != MODEL or len(data['floors']) != len(FLOORS):
        raise ValueError('Recheck native levels against the visitor.')
    if any(data[source]['sourceModelSha256'] != MODEL
           for source in ('nativeMaterialSections', 'nativeMaterialSectionSupplement')):
        raise ValueError('Recheck wall sections against the registered RVT.')
    return {r['key']: r for r in annotations if r['status'] == 'active'}, data


def projector(alignment):
    a = alignment['rotationRadians']
    c, s = np.cos(a), np.sin(a)
    transform = np.array([[c, -s], [-s, -c]]) * alignment['horizontalMetresPerFoot'] * 1000
    origin = alignment['originFeet'][:2]

    def polygon(record):
        outer, *holes = [(np.array(r) - origin) @ transform for r in record['ringsFeet']]
        return sh.Polygon(outer, holes).buffer(0)
    return polygon
