"""What the province's access-model GeoPackage holds, column by column and place by place.
Writes $SCLASS_WORK/model/contents.json and model/rows.npz (one entry per stream piece: centre, vertices, bytes)."""
import collections, json, sqlite3, struct
import numpy as np
from common import path, save

db = sqlite3.connect(f"file:{path('gpkg', 'freshwater_fish_habitat_accessibility_MODEL.gpkg')}?mode=ro", uri=True)
out = {}
for table in ('model_access', 'crossings', 'barriers_salmon', 'barriers_steelhead', 'observations'):
    cols = [r[1] for r in db.execute(f"pragma table_info('{table}')")]
    q = ', '.join(f'sum(length("{c}")), count("{c}"), count(distinct "{c}")' if c in (
        'model_access_salmon', 'model_access_steelhead', 'edge_type', 'feature_code', 'watershed_group_code',
        'barrier_type', 'crossing_source', 'species_code') else f'sum(length("{c}")), count("{c}"), null' for c in cols)
    v = db.execute(f'select count(*), {q} from "{table}"').fetchone()
    n, rest = v[0], v[1:]
    out[table] = {'rows': n, 'columns': {c: {'bytes': rest[3 * i] or 0, 'non_null': rest[3 * i + 1],
                                             'distinct': rest[3 * i + 2]} for i, c in enumerate(cols)}}
    print(table, n, 'rows')

# Per stream piece: where it is, how many vertices, its bytes. GeoPackage blob: 'GP', version, flags, srs id,
# envelope (flags bits 1-3), then ISO WKB.
ENV = {0: 0, 1: 4, 2: 6, 3: 6, 4: 8}
cx, cy, nv, gb, ab, grp = [], [], [], [], [], []
groups = {}
cols = [r[1] for r in db.execute("pragma table_info('model_access')") if r[1] not in ('fid', 'geom')]
alen = ' + '.join(f'coalesce(length("{c}"), 0)' for c in cols)
for geom, attr, g in db.execute(f'select geom, {alen}, watershed_group_code from model_access'):
    flags = geom[3]
    ne = ENV[(flags >> 1) & 7]
    env = struct.unpack_from('<%dd' % ne, geom, 8) if ne else None
    o = 8 + 8 * ne
    bo = '<' if geom[o] == 1 else '>'
    wkb_type, n = struct.unpack_from(bo + 'II', geom, o + 1)
    cx.append((env[0] + env[1]) / 2)
    cy.append((env[2] + env[3]) / 2)
    nv.append(n)
    gb.append(len(geom))
    ab.append(attr)
    grp.append(groups.setdefault(g, len(groups)))
np.savez_compressed(path('model', 'rows.npz'), x=np.array(cx, 'f4'), y=np.array(cy, 'f4'), vertices=np.array(nv, 'i4'),
                    geom_bytes=np.array(gb, 'i4'), attr_bytes=np.array(ab, 'i4'), group=np.array(grp, 'i2'),
                    group_names=np.array(list(groups)))
out['wkb_type'] = wkb_type
save(out, 'model', 'contents.json')
print('stream pieces', len(gb), 'vertices', sum(nv), 'geometry bytes', sum(gb), 'attribute bytes', sum(ab))
