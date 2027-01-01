"""The province's Freshwater Fish Habitat Accessibility Model (salmon and steelhead; Open Government Licence - BC).
Downloads the 3.1 GB GeoPackage once, unzips it (7 GB) and exports its natural barriers and the PSCIS crossings'
stream positions. No GDAL: a GeoPackage is SQLite and only attribute columns are read."""
import os, sqlite3, subprocess, sys
from common import path, save

URL = 'https://nrs.objectstore.gov.bc.ca/bchamp/freshwater_fish_habitat_accessibility_MODEL.gpkg.zip'
gpkg = path('gpkg', 'freshwater_fish_habitat_accessibility_MODEL.gpkg')
if not os.path.exists(gpkg):
    os.makedirs(path('gpkg'), exist_ok=True)
    z = path('gpkg', 'model.zip')
    subprocess.run(['curl', '-sS', '--retry', '4', '-C', '-', '-o', z, URL], check=True)
    subprocess.run(['unzip', '-o', '-q', z, '-d', path('gpkg')], check=True)
    os.remove(z)
db = sqlite3.connect(f'file:{gpkg}?mode=ro', uri=True)
rows = db.execute('select barrier_type, blue_line_key, downstream_route_measure, wscode, localcode, '
                  'watershed_group_code from barriers_salmon').fetchall()
save(rows, 'model', 'barriers.json')
print('natural barriers', len(rows))
# Crossing id -> stream position, as the model indexed each PSCIS crossing to the FWA network.
rows = db.execute('select stream_crossing_id, linear_feature_id from crossings '
                  'where stream_crossing_id is not null').fetchall()
save({r[0]: r[1] for r in rows}, 'model', 'pscis_segment.json')
print('PSCIS crossings on the network', len(rows))
if len(sys.argv) > 1:
    print(db.execute('select model_access_salmon, count(*) from model_access group by 1').fetchall())
