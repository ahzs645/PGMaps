"""Generate only the public exterior from two verified LiDAR rasters and the City polygon.

Run in a staging folder with raw.tif (LidarBC DSM), dtm-1m.tif (PGMaps DTM).
Requires numpy, pyproj, scipy, shapely >=2.1, tifffile and imagecodecs.
"""
from hashlib import sha256
from pathlib import Path
import json
import numpy as np
from pyproj import Transformer
from scipy.ndimage import median_filter
from scipy.spatial import Delaunay
import shapely
from shapely.geometry import shape
import tifffile

out = Path(__file__).resolve().parents[2] / 'src/pages/dev-indoor-maps'
footprint = out / 'unbc-187677.geojson'
for file, digest in [
    (footprint, '822f99ca9267a26baf17f60ad6d721824e2afa3e49692fee61ec9f328668d0c4'),
    (Path('raw.tif'), 'f31e098c5a9afd386b523562a9892c26175a03ce7833244cee507a9051cbd1a1'),
    (Path('dtm-1m.tif'), 'b1259f310ceed97a11f25883d7df609390b977a293b622f9e4946a7853ad00e2'),
]:
    if sha256(file.read_bytes()).hexdigest() != digest:
        raise ValueError(f'Recheck tile origin, CRS and footprint for {file}')

city = json.loads(footprint.read_text())
utm = Transformer.from_crs(4326, 3157, always_xy=True)
web = Transformer.from_crs(3157, 3857, always_xy=True)
geo = Transformer.from_crs(3157, 4326, always_xy=True)
poly = shapely.transform(shape(city['geometry']), utm.transform, interleaved=False)
origin = np.array(poly.centroid.coords[0])
center = geo.transform(*origin)
terrain = tifffile.imread('dtm-1m.tif')
surface = median_filter(tifffile.imread('raw.tif'), size=3)

# Preserve narrow returns in the surveyed outline. Sample just inside roof edges
# so the 1 m cells outside the footprint do not drag the eaves down to ground.
ring = np.array(poly.segmentize(2).exterior.coords[:-1])
x, y, right, top = poly.bounds
grid = np.mgrid[x:right:2, y:top:2].reshape(2, -1).T
xy = np.vstack((ring, grid[shapely.contains_xy(poly.buffer(-0.8), *grid.T)]))
inner = poly.buffer(-1.5)
inside = shapely.get_point(shapely.shortest_line(shapely.points(ring), inner), 1)
rx, ry = np.vstack((shapely.get_coordinates(inside), xy[len(ring):])).T
z = surface[(5972429-ry).astype(int), (rx-511484).astype(int)] - city['properties']['GroundElevation']
assert np.all((z > -2) & (z < 25))
z = np.maximum(z, 0.5)
faces = Delaunay(xy).simplices
faces = faces[shapely.contains_xy(poly, *xy[faces].mean(1).T)]
area = shapely.area(shapely.polygons(xy[faces])).sum()
assert abs(area-poly.area) < 1
# Web Mercator offsets in local centimetres. The client applies a single scale.
delta = (np.array(web.transform(*xy.T)).T - web.transform(*origin)) * np.cos(np.deg2rad(center[1]))
vertices = np.column_stack((delta, z))
mesh = dict(center=center, rim=len(ring), vertices=np.rint(vertices*100).astype(int).ravel().tolist(),
            triangles=faces.ravel().tolist())
(out/'sport-roof.json').write_text(json.dumps(mesh, separators=(',', ':'))+'\n')

trails = json.loads((out/'trails.json').read_text())
bus = [-122.81372868157538, 53.891912388582]
nodes = ['n0009', 'n0010', 'n0313', 'n0079', 'n0304', 'e0236']
ground = {}
for node in nodes:
    px, py = utm.transform(*(bus if node == 'e0236' else trails['nodes'][node]['coordinate']))
    h = float(terrain[int(5972415-py), int(px-511498)])
    assert 700 < h < 800
    ground[node] = round(h, 1)
(out/'trail-terrain.json').write_text(json.dumps(dict(trails=trails['sourceSha256'], ground=ground), indent=2)+'\n')
print(len(xy), len(faces), area, np.percentile(z,[0,10,50,90,100]), ground)
