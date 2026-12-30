"""Build BCWS overview perimeters and a separately dated season snapshot for PGMaps.

Run /usr/bin/python3 scripts/corridor/fire_history.py /tmp/pgmaps-fire-cache
with GDAL (osgeo 3.10+). By default this builds both datasets. A fresh
cache reads the rolling BCWS service. Use --history-only to preserve the
dated season when BCWS has moved on to the next fire year.

Contains information licensed under the Open Government Licence – British
Columbia. The independent BC Wildfire Service historical incident points in
fires.json stay in resources.py. No areas are derived from simplified outlines.
Source records and credits are listed in resources/Sources.tsx.
"""

import argparse
import json
import math
import urllib.parse
import urllib.request
from pathlib import Path
from zipfile import ZipFile

from osgeo import ogr, osr

ogr.UseExceptions()
osr.UseExceptions()
ROOT = Path(__file__).resolve().parents[2]
DEST = ROOT / 'vendor/bcdatamapper/datascrapers/corridor/output/resources/fire'
# The page bundles the short list of fires still burning; the rest loads from the data host.
BUNDLED = ROOT / 'src/pages/dev-corridor/resources/fire'
WFS = ('https://openmaps.gov.bc.ca/geo/pub/ows?service=WFS&version=2.0.0&request=GetFeature'
       '&outputFormat=json&srsName=EPSG:3005&typeNames=pub:WHSE_LAND_AND_NATURAL_RESOURCE.')
HISTORY = WFS + 'PROT_HISTORICAL_FIRE_POLYS_SP'
SEASON = 2026
PAGE = 600
MIB = 1024**2


class Cache:
    """Each history page is a zipped Shapefile. Never download the entire unfiltered service."""

    def __init__(self, path):
        self.root = path.resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self.remaining = 64 * MIB

    def read(self, file, url, limit):
        path = self.root / file
        maximum = min(self.remaining, limit * MIB)
        if not path.exists():
            print('Reading', file, flush=True)
            with urllib.request.urlopen(url, timeout=120) as response:
                data = response.read(maximum + 1)
            if len(data) > maximum or not data.startswith(b'PK' if file.endswith('.zip') else b'{'):
                raise ValueError(f'Unexpected or oversized response for {file}')
            tmp = path.with_suffix('.partial')
            tmp.write_bytes(data)
            tmp.replace(path)
        if path.stat().st_size > maximum:
            raise ValueError(f'Cache exceeds the transfer budget at {file}')
        self.remaining -= path.stat().st_size
        return path


def rows(path):
    data = json.loads(path.read_bytes())
    if not data['features'] or len(data['features']) != int(data['numberMatched']):
        raise ValueError(f'Empty or truncated BCWS register in {path}')
    return data['features'], data['timeStamp']


def write(name, data, max_bytes, folder=DEST):
    payload = (json.dumps(data, separators=(',', ':'), allow_nan=False, ensure_ascii=False) + '\n').encode()
    if len(payload) > max_bytes:
        raise ValueError(f'Review asset size before replacing {name}')
    path = folder / name
    if not path.exists() or path.read_bytes() != payload:
        pending = path.with_suffix('.partial')
        pending.write_bytes(payload)
        pending.replace(path)
    print(name, len(payload), 'bytes', flush=True)


def season(cache):
    url = (WFS.replace('3005', '4326') + 'PROT_CURRENT_FIRE_PNTS_SP&count=4000'
           '&propertyName=FIRE_YEAR,FIRE_NUMBER,FIRE_TYPE,FIRE_STATUS,IGNITION_DATE,FIRE_CAUSE,'
           'CURRENT_SIZE,GEOGRAPHIC_DESCRIPTION,INCIDENT_NAME,SHAPE'
           '&cql_filter=' + urllib.parse.quote(f"FIRE_YEAR={SEASON} AND FIRE_TYPE='Fire'"))
    items, timestamp = rows(cache.read(f'reports-{SEASON}.json', url, 3))
    active = []
    reports = []
    keys = set()
    for feature in items:
        p = feature['properties']
        if p['FIRE_TYPE'] != 'Fire' or p['FIRE_YEAR'] != SEASON:
            raise ValueError('Expected only fires from the requested season')
        key = (p['FIRE_YEAR'], p['FIRE_NUMBER'])
        if key in keys or not p['FIRE_STATUS'] or not key[1] or not key[0]:
            raise ValueError('Missing or duplicate BCWS status')
        keys.add(key)
        title = p['INCIDENT_NAME'] or p['GEOGRAPHIC_DESCRIPTION'] or key[1]
        if title == key[1] and p['GEOGRAPHIC_DESCRIPTION']:
            title = p['GEOGRAPHIC_DESCRIPTION']
        point = feature['geometry']
        at = point['coordinates'] if point and point['type'] == 'Point' else None
        if at and not (-141 <= at[0] <= -110 and 47 <= at[1] <= 61):
            at = None
        area = p['CURRENT_SIZE']
        if area is not None and (not math.isfinite(area) or area < 0):
            raise ValueError('Invalid reported area')
        reports.append([key[1], at, p['FIRE_STATUS'], p['FIRE_CAUSE'], area, title, (p['IGNITION_DATE'] or '')[:10]])
        if p['FIRE_STATUS'] != 'Out':
            active.append(dict(year=key[0], code=key[1], status=p['FIRE_STATUS'], title=title,
                               cause=p['FIRE_CAUSE'], area=area, at=at))
    # Never overwrite a saved season with a partial feed after the April 1 rollover.
    if len(reports) < 1482 or not timestamp:
        raise ValueError('Fewer reports than the 29 December 2026 snapshot, check the BCWS edition')
    write(f'reports-{SEASON}.json', dict(year=SEASON, asOf=timestamp, reports=sorted(reports)), 512 * 1024)
    write('season.json', dict(count=len(keys), year=SEASON, asOf=timestamp,
                              active=sorted(active, key=lambda f: f['code'])), 512 * 1024, BUNDLED)


def coordinates(ring):
    """Longitude and latitude in 1/10,000 degrees, in pairs relative to the previous pair."""
    previous = (0, 0)
    pairs = []
    for x, y in ring.GetPoints()[:-1]:
        point = (round(x * 1e4), round(y * 1e4))
        if point != previous:
            pairs.extend([point[0] - previous[0], point[1] - previous[1]])
        previous = point
    if len(pairs) < 6:
        raise ValueError('Degenerate perimeter ring')
    return pairs


def polygons(geometry):
    if geometry.GetGeometryName() == 'POLYGON':
        yield geometry
    else:
        for part in geometry:
            if part.GetGeometryName() in ('POLYGON', 'MULTIPOLYGON', 'GEOMETRYCOLLECTION'):
                yield from polygons(part)


def simplify(geometry, transform):
    # A province-level outline. Generalise in BC Albers, then round to about ten metres.
    # Keep disjoint parts and unburned islands that survive the same simplification.
    for tolerance in (250, 125, 50):
        small = geometry.Simplify(tolerance)
        if small.IsEmpty():
            continue
        small.Transform(transform)
        try:
            parts = [[coordinates(ring) for ring in polygon] for polygon in polygons(small)]
        except ValueError:
            continue
        if parts and all(parts):
            return parts
    raise ValueError('A shape collapsed at overview scale')


def history(cache, small=False):
    # Independently bounded and cached bands. The original 100+ ha layer
    # never has to be reread when the smaller outlines are selected.
    name = 'small-outlines' if small else 'perimeters'
    band = 'FIRE_SIZE_HECTARES>=10 AND FIRE_SIZE_HECTARES<100' if small else 'FIRE_SIZE_HECTARES>=100'
    query = '&cql_filter=' + urllib.parse.quote('FIRE_YEAR BETWEEN 1917 AND 2025 AND ' + band)
    metadata, _ = rows(cache.read(name + '.json', HISTORY + '&count=10000&sortBy=OBJECTID'
                                  '&propertyName=OBJECTID,FIRE_YEAR,FIRE_NUMBER,FIRE_CAUSE,FIRE_SIZE_HECTARES'
                                  + query, 4))
    by_id = {r['properties']['OBJECTID']: r['properties'] for r in metadata}
    if len(by_id) != len(metadata) or len(metadata) > 10000:
        raise ValueError('Unexpected perimeter identifiers')
    wgs = osr.SpatialReference()
    wgs.ImportFromEPSG(4326)
    wgs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    seen = set()
    result = []
    for first in range(0, len(metadata), PAGE):
        url = (HISTORY.replace('outputFormat=json', 'outputFormat=SHAPE-ZIP') +
               f'&count={PAGE}&startIndex={first}&sortBy=OBJECTID&propertyName=OBJECTID,SHAPE' + query)
        path = cache.read(('small-' if small else '') + f'shapes-{first}.zip', url, 18)
        with ZipFile(path) as archive:
            if sum(i.file_size for i in archive.infolist()) > 60 * MIB:
                raise ValueError('Unexpected archive size')
        dataset = ogr.Open('/vsizip/' + str(path))
        if dataset.GetLayerCount() != 1:
            raise ValueError('Expected one perimeter layer')
        layer = dataset.GetLayer(0)
        ref = layer.GetSpatialRef()
        if ref.GetAuthorityCode(None) != '3005' or layer.GetFeatureCount() != min(PAGE, len(metadata) - first):
            raise ValueError('Unexpected source CRS or truncated geometry page')
        transform = osr.CoordinateTransformation(ref, wgs)
        for row in layer:
            key = int(row['OBJECTID'])
            if key in seen:
                raise ValueError('Repeated geometry page')
            seen.add(key)
            record = by_id[key]
            area = record['FIRE_SIZE_HECTARES']
            if not math.isfinite(area) or area < 10 or (area < 100) != small:
                raise ValueError('Outside the expected area range')
            geom = row.geometry()
            pin = geom.PointOnSurface()
            pin.Transform(transform)
            data = simplify(geom, transform)
            result.append([record['FIRE_YEAR'], key, record['FIRE_NUMBER'], record['FIRE_CAUSE'], area,
                           round(pin.GetX(), 4), round(pin.GetY(), 4), data])
    if seen != by_id.keys():
        raise ValueError('Perimeter metadata and geometry differ')
    print(len(result), 'polygons from', min(row[0] for row in result), 'to', max(row[0] for row in result))
    write(name + '.json', sorted(result), 1_300_000 if small else 2_400_000)
    return seen


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache_dir', type=Path)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument('--history-only', action='store_true',
                       help='Build both historical perimeter bands without reading or writing season records.')
    modes.add_argument('--season-only', action='store_true',
                       help=f'Build only the {SEASON} season reports and active-fire fallback.')
    args = parser.parse_args()
    source = Cache(args.cache_dir)
    if not args.season_only:
        large_ids = history(source)
        if large_ids.intersection(history(source, small=True)):
            raise ValueError('Overlapping perimeter bands')
    if not args.history_only:
        season(source)
    print('Source bytes including cached pages', 64 * MIB - source.remaining)


if __name__ == '__main__':
    main()
