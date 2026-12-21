"""FWA attributes for the PSCIS crossings' segments (as the access model indexed them), by linear_feature_id."""
from common import FWA_API, SEG_PROPS, load, save, get_json

pscis = {f['properties']['STREAM_CROSSING_ID'] for f in load('data', 'pscis.json')['features']}
xing = load('model', 'pscis_segment.json')
ids = sorted({v for k, v in xing.items() if int(k) in pscis})
out = {}
for i in range(0, len(ids), 80):
    b = ids[i:i + 80]
    d = get_json(FWA_API, {'filter': f"linear_feature_id IN ({','.join(map(str, b))})", 'properties': SEG_PROPS,
                           'limit': 200, 'skipgeometry': 'true'})
    out.update({f['properties']['linear_feature_id']: f['properties'] for f in d['features']})
save(out, 'snap', 'pscis_seg.json')
print(len(ids), 'segments,', len(out), 'found')
