// Opening views for a fresh map. URL parameters and saved selections take priority.
export const openingViews = {
  census: { level: 'da', metric: 'populationDensity' },
  canue: { level: 'chsa', family: 'air-quality', cadence: 'annual', year: 2023, field: 'aqfpm_avf__aqfpm_avf23_01' },
  air: { level: 'lha', source: 'bcHealth', boundaryMetric: 'sensorCount' },
  labs: {
    level: 'communityPolygon',
    recipe: 'greenestNeighbourhoods',
    index: 'Greenest Neighbourhoods',
    density: 'overallDensity',
    // Never two metrics per km²: they share a divisor, so they correlate whatever the counts do.
    x: 'populationDensity',
    y: 'parkWalk10Access',
  },
} as const
export const CANUE_V2_AGGREGATES_BASE_URL = 'https://data.map.ahmad.sh/canue/aggregates-v2'
export const BIVARIATE_3X3_PALETTE: string[][] = [
  ['#e8e8e8', '#b5d3e7', '#6c83b5'],
  ['#e4acac', '#ad9ea5', '#7d6892'],
  ['#c85a5a', '#985356', '#574249'],
]
