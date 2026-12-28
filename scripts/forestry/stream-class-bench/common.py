"""Shared paths and helpers for the stream-class bench. Work files go in $SCLASS_WORK, never in the repo."""
import json, math, os, time, urllib.parse, urllib.request

WORK = os.environ.get('SCLASS_WORK') or exit('Set SCLASS_WORK to a scratch folder outside the repo.')
# Prince George test area (WGS84): Fraser and Peace headwaters round the city.
BBOX = (-124.0, 53.3, -121.5, 54.6)
FWA_API = 'https://features.hillcrestgeo.ca/fwa/collections/whse_basemapping.fwa_streams_vw/items.json'
SEG_PROPS = ('linear_feature_id,blue_line_key,wscode,localcode,downstream_route_measure,edge_type,stream_order,'
             'stream_magnitude,gradient,upstream_area_ha,map_upstream,channel_width,channel_width_source,mad_m3s,'
             'watershed_group_code')
# Watershed groups on the Peace side: the provincial access model leaves them out (no salmon there).
NO_SALMON_MODEL = {'PARS', 'CRKD', 'MUSK'}


def path(*p):
    return os.path.join(WORK, *p)


def load(*p):
    with open(path(*p)) as f:
        return json.load(f)


def save(obj, *p):
    os.makedirs(os.path.dirname(path(*p)), exist_ok=True)
    with open(path(*p), 'w') as f:
        json.dump(obj, f)


def get_json(url, params, tries=4, timeout=90):
    q = url + '?' + urllib.parse.urlencode(params)
    for i in range(tries):
        try:
            with urllib.request.urlopen(q, timeout=timeout) as r:
                return json.load(r)
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(5 * (i + 1))


def xy_m(lon, lat, lat0=54.0):
    """Rough local metres, good enough for 200 m neighbourhoods."""
    return lon * 111320 * math.cos(math.radians(lat0)), lat * 110574


def ltree(s):
    return tuple(int(x) for x in s.split('.')) if s else ()
