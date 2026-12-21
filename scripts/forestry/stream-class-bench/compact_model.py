"""How small the access model gets without losing what it says. Builds each variant in $SCLASS_WORK/compact/,
checks it reads back, and writes results/compact.json.

Variants: all attributes without line shapes (Parquet), only the access answer keyed to the FWA (Parquet), the line
shapes as x/y only at 0.1 m and 1 m (delta integers, zstd), each for B.C. and for the Prince George test area."""
import json, os, sqlite3, struct
import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import zstandard
from common import path, save

GPKG = path('gpkg', 'freshwater_fish_habitat_accessibility_MODEL.gpkg')
db = sqlite3.connect(f'file:{GPKG}?mode=ro', uri=True)
os.makedirs(path('compact'), exist_ok=True)
test = [float(v) for v in open(path('data', 'bbox3005.txt')).read().replace(',', ' ').split()[:4]]
rows = np.load(path('model', 'rows.npz'))
in_test = (rows['x'] >= test[0]) & (rows['x'] <= test[2]) & (rows['y'] >= test[1]) & (rows['y'] <= test[3])
ACCESS = {None: 0, 'NATURAL_BARRIER': 1, 'INFERRED': 2, 'OBSERVED': 3}
LIST_COLUMNS = {'barriers_ch_cm_co_pk_sk_dnstr', 'barriers_st_dnstr', 'barriers_anthropogenic_dnstr',
                'barriers_pscis_dnstr', 'barriers_dams_dnstr'}
result = {'gpkg_bytes': os.path.getsize(GPKG), 'pieces': int(len(in_test)), 'test_pieces': int(in_test.sum())}


def size(p):
    return os.path.getsize(p)


# 1. Attributes, no line shapes.
cols = [r[1] for r in db.execute("pragma table_info('model_access')") if r[1] not in ('fid', 'geom')]
data = list(zip(*db.execute('select ' + ', '.join(f'"{c}"' for c in cols) + ' from model_access')))
table = pa.table({c: pa.array(v) for c, v in zip(cols, data)})
del data
for name, t in (('attributes', table), ('attributes_no_id_lists', table.drop_columns(list(LIST_COLUMNS)))):
    for where, sub in (('bc', t), ('test', t.filter(pa.array(in_test)))):
        p = path('compact', f'{name}_{where}.parquet')
        pq.write_table(sub, p, compression='zstd', compression_level=9)
        result[f'{name}_{where}'] = size(p)

# 2. Only the answer: the piece's blue line and start measure (DataBC's stream layer has both), salmon and steelhead
# access as one byte each.
needed = pa.table({
    'blue_line_key': pa.array(table['blue_line_key'].to_numpy(), pa.int64()),
    'downstream_route_measure': pa.array(table['downstream_route_measure'].to_numpy(), pa.float32()),
    'salmon': pa.array([ACCESS[v] for v in table['model_access_salmon'].to_pylist()], pa.uint8()),
    'steelhead': pa.array([ACCESS[v] for v in table['model_access_steelhead'].to_pylist()], pa.uint8()),
})
modelled = (needed['salmon'].to_numpy() > 0) | (needed['steelhead'].to_numpy() > 0)
for where, mask in (('bc', np.ones(len(in_test), bool)), ('test', in_test),
                    ('bc_modelled_only', modelled)):
    p = path('compact', f'access_{where}.parquet')
    pq.write_table(needed.filter(pa.array(mask)).sort_by([('blue_line_key', 'ascending'),
                                                          ('downstream_route_measure', 'ascending')]),
                   p, compression='zstd', compression_level=19)
    result[f'access_{where}'] = size(p)
back = pq.read_table(path('compact', 'access_bc.parquet'))
assert back.num_rows == needed.num_rows and back['salmon'].to_numpy().sum() == needed['salmon'].to_numpy().sum()

# 3. Line shapes. The blob's vertices are x, y, z, m doubles (ISO WKB 3002). Check what m and z hold on a sample.
ENV = {0: 0, 1: 4, 2: 6, 3: 6, 4: 8}


def vertices(geom):
    ne = ENV[(geom[3] >> 1) & 7]
    o = 8 + 8 * ne
    n = struct.unpack_from('<I', geom, o + 5)[0]
    return np.frombuffer(geom, '<f8', n * 4, o + 9).reshape(n, 4)


m_off, steps = [], []
for g, d, u in db.execute('select geom, downstream_route_measure, upstream_route_measure from model_access '
                          'where fid % 997 = 0'):
    v = vertices(g)
    seg = np.hypot(*np.diff(v[:, :2], axis=0).T)
    m_off.append(max(abs(v[0, 3] - d), abs(v[-1, 3] - u),
                     np.abs(v[1:, 3] - (d + np.cumsum(seg) * (u - d) / max(seg.sum(), 1e-9))).max(initial=0)))
    steps.append(np.abs(v[:, :2] * 1000 - np.round(v[:, :2] * 1000)).max())
result['m_vs_measure_p99_m'] = float(np.quantile(m_off, 0.99))
result['m_vs_measure_max_m'] = float(np.max(m_off))
result['xy_off_mm_grid_max'] = float(np.max(steps))

def write_chunk(w, chunk):
    # A chunk: its count of int32 values, then their four byte planes (low bytes together compress better).
    a = np.concatenate(chunk)
    w.write(struct.pack('<I', len(a)))
    w.write(a.view(np.uint8).reshape(-1, 4).T.copy().tobytes())


def read_lines(p, q):
    with open(p, 'rb') as f:
        raw = zstandard.ZstdDecompressor().stream_reader(f).read()
    o, out = 0, []
    while o < len(raw):
        n = struct.unpack_from('<I', raw, o)[0]
        a = np.frombuffer(raw, np.uint8, n * 4, o + 4).reshape(4, n).T.copy().view('<i4').ravel()
        o += 4 + n * 4
        i = 0
        while i < len(a):
            k = a[i]
            out.append(np.cumsum(a[i + 1:i + 1 + 2 * k].reshape(k, 2).astype('<i8'), axis=0) * q)
            i += 1 + 2 * k
    return out


for q in (0.1, 1.0):
    for where, mask in (('bc', np.ones(len(in_test), bool)), ('test', in_test)):
        p = path('compact', f'lines_xy_{q}m_{where}.bin.zst')
        cctx = zstandard.ZstdCompressor(level=12, threads=-1)
        worst = 0.0
        with open(p, 'wb') as f, cctx.stream_writer(f) as w:
            chunk = []
            for i, (g,) in enumerate(db.execute('select geom from model_access')):
                if not mask[i]:
                    continue
                v = vertices(g)[:, :2]
                k = np.round(v / q).astype('<i8')
                worst = max(worst, float(np.abs(k * q - v).max()))
                d = np.diff(k, axis=0, prepend=0).astype('<i4')  # first vertex absolute, then steps
                chunk.append(np.array([len(k)], '<i4'))
                chunk.append(d.ravel())
                if len(chunk) > 20000:
                    write_chunk(w, chunk)
                    chunk = []
            if chunk:
                write_chunk(w, chunk)
        result[f'lines_xy_{q}m_{where}'] = size(p)
        result[f'lines_xy_{q}m_worst_error_m'] = worst
        if where == 'test':  # read it back and compare with the GeoPackage's own vertices
            lines = read_lines(p, q)
            orig = [vertices(g)[:, :2] for i, (g,) in enumerate(db.execute('select geom from model_access'))
                    if in_test[i]]
            assert len(lines) == len(orig)
            result[f'lines_xy_{q}m_readback_worst_m'] = max(float(np.abs(a - b).max()) for a, b in zip(lines, orig))
        print(where, q, size(p), flush=True)
save(result, 'results', 'compact.json')
print(json.dumps(result, indent=1))
