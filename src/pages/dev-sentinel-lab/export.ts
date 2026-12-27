import { csvRows, zipBlob } from '@pgmaps/geo-toolkit/export'
import { writeGeoTiff } from '@/lib/geotiff/writeGeoTiff'
import { codes, coordinates, EPSG, methods, type Result } from './analysis'

export function filename(r: Result) {
  return 'lytton-' + r.side + '-' + r.metric + '-' + r.method + '.zip'
}

export function archive(r: Result) {
  const { grid, metric, method, m } = r
  const bytes = writeGeoTiff(
    {
      width: grid.width,
      height: grid.height,
      west: grid.left,
      north: grid.top,
      cellX: grid.cellM,
      cellY: grid.cellM,
      epsg: EPSG,
      description: 'Agreement',
      values: grid.values,
      nodata: codes.missing,
    },
    { codec: 'deflate' },
  )
  const csv = csvRows([
    [
      'site',
      'index',
      'cutoff',
      'comparison',
      'exclude_water_both_dates',
      'usable_ha',
      'original_ha',
      'comparison_ha',
      'only_original_ha',
      'only_comparison_ha',
      'both_ha',
      'neither_ha',
      'disagreement_ha',
      'excluded_ha',
      'missing_ha',
      'grid_m',
      'original_on_water_both_dates_ha',
    ],
    [
      r.side,
      metric,
      r.threshold,
      method,
      r.exclude,
      ...[
        r.usable,
        r.original,
        r.model,
        m.referenceOnly,
        m.candidateOnly,
        m.both,
        m.neither,
        r.different,
        m.excluded,
        m.missing,
      ].map((v) => v / 1e4),
      grid.cellM,
      metric === 'dNBR' ? r.wet / 1e4 : '',
    ],
  ])
  const ring = coordinates(r.side, r.area)
  const geo = {
    type: 'Feature',
    properties: {
      index: metric,
      cutoff: r.threshold,
      reference: '10 m grid, native SWIR 20 m',
      comparison: methods[method],
      waterExcluded: r.exclude,
      dates: metric === 'dNBR' ? ['2020-09-12', '2021-09-07'] : ['2021-09-07'],
      credit: 'Contains modified Copernicus Sentinel data 2020, 2021.',
    },
    geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]].reverse()] },
  }
  const text =
    'Contains modified Copernicus Sentinel data 2020, 2021.\nResearch comparison only. Inferred cells are estimates.\nInclusive threshold. 0 neither, 1 original only, 2 comparison only, 3 both, 254 excluded water. Missing pairs use GeoTIFF NoData.\nlite25 and lite10 refer to SEN2SRLite at 2.5 m and its 10 m intermediate stage. interp is bilinear resampling to 2.5 m.\nWater exclusion uses Sentinel scene class 6 at both dates. Original water overlap is measured before exclusions.\nProjected areas use WGS 84 UTM zone 10N. The 10 m decision repeats over all corresponding finer cells.\nS2B_10UEA_20200912_1_L2A and S2B_10UEA_20210907_1_L2A. MNDWI uses the later date.\n'

  return zipBlob([
    { name: 'comparison.tif', data: bytes },
    { name: 'summary.csv', data: csv },
    { name: 'area.geojson', data: JSON.stringify(geo) },
    { name: 'README.txt', data: text },
  ])
}
