"""Field truth from DataBC's WFS for the test area: stream sample sites (crew channel widths),
fish observations, and PSCIS assessments (measured fields only: no road, stream, crew or funding names)."""
from common import BBOX, save, get_json

WFS = 'https://openmaps.gov.bc.ca/geo/pub/wfs'
LAYERS = {
    'fiss_sites': ('WHSE_FISH.FISS_STREAM_SAMPLE_SITES_SP', 'STREAM_SAMPLE_SITE_ID,SURVEY_DATE,CHANNEL_WIDTH,'
                   'WETTED_WIDTH,GRADIENT,VISIBLE_CHANNEL_IND,INTERMITTENT_IND,NEW_WATERSHED_CODE,OBJECTID'),
    'fish_obs': ('WHSE_FISH.FISS_FISH_OBSRVTN_PNT_SP', 'FISH_OBSERVATION_POINT_ID,SPECIES_CODE,POINT_TYPE_CODE,'
                 'OBSERVATION_DATE,WATERBODY_TYPE,NEW_WATERSHED_CODE,OBJECTID'),
    'pscis': ('WHSE_FISH.PSCIS_ASSESSMENT_SVW', 'STREAM_CROSSING_ID,ASSESSMENT_DATE,LOCATION_CONFIDENCE_IND,'
              'DOWNSTREAM_CHANNEL_WIDTH,STREAM_SLOPE,FISH_OBSERVED_IND,OBJECTID'),
}
for name, (layer, props) in LAYERS.items():
    feats, start = [], 0
    while True:
        d = get_json(WFS, {
            'service': 'WFS', 'version': '2.0.0', 'request': 'GetFeature', 'typeName': layer,
            'outputFormat': 'application/json', 'srsName': 'EPSG:4326', 'count': 5000, 'startIndex': start,
            'sortBy': 'OBJECTID', 'propertyName': 'GEOMETRY,' + props,
            'CQL_FILTER': "BBOX(GEOMETRY,%s,%s,%s,%s,'EPSG:4326')" % BBOX}, timeout=300)
        feats += d['features']
        if len(d['features']) < 5000:
            break
        start += 5000
    save({'type': 'FeatureCollection', 'features': feats}, 'data', name + '.json')
    print(name, len(feats))
