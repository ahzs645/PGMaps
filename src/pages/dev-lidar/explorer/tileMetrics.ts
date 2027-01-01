// The same structural schema is used by Revelstoke (3Dtrees 3792 and 3793, 4 × 4)
// and Nazko (3794, 5 × 5). See zero-based HAR entries 444, 2169 (FM) and 2170 (SAT).
// The separate point-count grid in entry 480 has its own resolution.
export const TILE_SIZE_M = 20
const POSITION_TOLERANCE_M = 1e-5

function group(group: string, modelDependent = false) {
  return <K extends string>(key: K, label: string, unit: string, precision: number, description: string) => ({
    key,
    label,
    unit,
    precision,
    description,
    group,
    modelDependent,
  })
}

const height = group('Vegetation height')
const volume = group('Vegetation volume')
const complexity = group('Structural complexity')
const canopy = group('Canopy surface')
const tree = group('Trees', true)

export const TILE_METRICS = [
  height(
    'zq90',
    '90th percentile height',
    'm',
    2,
    '90% of occupied vegetation voxels lie at or below this height above terrain.',
  ),
  height(
    'height_mean',
    'Mean vegetation height',
    'm',
    2,
    'Average height of occupied vegetation voxels above terrain.',
  ),
  height(
    'height_max',
    'Maximum vegetation height',
    'm',
    2,
    'Height of the highest occupied vegetation voxel above terrain.',
  ),
  height('zsd', 'Height spread (SD)', 'm', 2, 'Standard deviation of occupied vegetation voxel heights.'),
  height(
    'zskew',
    'Height skewness',
    '',
    3,
    'Positive values indicate a longer tail toward tall vegetation. Negative values indicate a longer tail toward low vegetation.',
  ),
  height('zkurt', 'Height kurtosis', '', 3, 'Describes the weight of the tails of the vegetation height distribution.'),
  volume(
    'veg_density',
    'Occupied share',
    '%',
    2,
    'Percentage of available voxels occupied by vegetation within the measured height range.',
  ),
  volume('vox_filled', 'Occupied voxels', '', 0, 'Number of voxels containing vegetation in this tile.'),
  volume(
    'vox_total',
    'Available voxels',
    '',
    0,
    'Total voxel positions between the lower vegetation threshold and the shared height limit.',
  ),
  volume(
    'metric_height_upper_m',
    'Height limit',
    'm',
    2,
    'Common upper bound above terrain for occupancy and vertical complexity across this plot.',
  ),
  complexity(
    'vci',
    'Vertical complexity',
    '',
    3,
    'Normalized entropy across 1 m height layers. Values near 1 indicate a more even distribution of vegetation across layers.',
  ),
  complexity(
    'box_dim_fixed',
    'Box dimension',
    '',
    3,
    'A box-counting measure of how vegetation fills space across scales.',
  ),
  canopy(
    'rumple',
    'Rumple index',
    '',
    3,
    'Canopy surface area divided by horizontal area. A flat canopy has a value of 1.',
  ),
  canopy(
    'gap_fraction',
    'Canopy gaps',
    '%',
    2,
    'Percentage of canopy height cells below the source processing threshold for gaps.',
  ),
  canopy(
    'chm_sd',
    'Canopy height spread (SD)',
    'm',
    2,
    'Standard deviation of the canopy height model cells in the tile.',
  ),
  canopy(
    'chm_cv',
    'Canopy height variation (CV)',
    '',
    3,
    'Canopy height standard deviation divided by mean canopy height.',
  ),
  tree('n_seg_total', 'Segments', '', 0, 'Segments assigned to this tile by the position of their highest point.'),
  tree(
    'n_trees',
    'Accepted trees',
    '',
    0,
    'Segments that passed model screening for occupied voxels, height, thickness and vertical layers. These counts need field verification.',
  ),
  tree('tree_height_mean', 'Mean tree height', 'm', 2, 'Average apex height above terrain for accepted trees.'),
  tree('tree_height_max', 'Tallest tree', 'm', 2, 'Greatest apex height above terrain among accepted trees.'),
  tree('tree_height_gini', 'Tree height Gini', '', 3, 'Inequality of accepted tree heights. Zero means equal heights.'),
  tree(
    'tree_crownarea_mean',
    'Mean crown area',
    'm²',
    2,
    'Mean horizontal area of occupied voxel columns per accepted tree.',
  ),
  tree(
    'tree_crownarea_max',
    'Largest crown area',
    'm²',
    2,
    'Largest horizontal area of occupied voxel columns for one accepted tree.',
  ),
  tree(
    'tree_crownarea_gini',
    'Crown area Gini',
    '',
    3,
    'Inequality of crown areas among accepted trees. Zero means equal areas.',
  ),
  tree(
    'tree_volume_mean',
    'Mean tree voxel volume',
    'm³',
    3,
    'Mean space occupied by the voxels of each accepted tree. Estimating wood volume requires a separate model.',
  ),
  tree(
    'tree_volume_max',
    'Largest tree voxel volume',
    'm³',
    3,
    'Largest volume of occupied voxels for one accepted tree. Estimating wood volume requires a separate model.',
  ),
  tree(
    'tree_volume_gini',
    'Voxel volume Gini',
    '',
    3,
    'Inequality in occupied voxel volume among accepted trees. Zero means equal volumes.',
  ),
] as const

export type TileMetric = (typeof TILE_METRICS)[number]['key']
export interface PlotTile extends Record<TileMetric, number | null> {
  tile_id: number
  tile_xmin: number
  tile_ymin: number
  edge_tile: boolean
}
export type TilePair = { fm: PlotTile; sat: PlotTile }
type Side = 4 | 5
type Mode = 'fm' | 'sat' | 'delta'

/** Structural tables cover complete square plots, independently of the display sample. */
export function tileSide(rows: readonly TilePair[] | readonly PlotTile[]): Side {
  if (Array.isArray(rows)) {
    if (rows.length === 16) return 4
    if (rows.length === 25) return 5
  }
  throw Error('Expected a 4 × 4 or 5 × 5 plot grid')
}

const counts = new Set<TileMetric>(['vox_filled', 'vox_total', 'n_seg_total', 'n_trees'])
const fractions = new Set<TileMetric>([
  'veg_density',
  'gap_fraction',
  'vci',
  'tree_height_gini',
  'tree_crownarea_gini',
  'tree_volume_gini',
])

function validateMetrics(tile: PlotTile) {
  for (const { key } of TILE_METRICS) {
    const value = tile[key]
    if (value === null) continue
    if (
      !Number.isFinite(value) ||
      (key !== 'zskew' && key !== 'zkurt' && value < 0) ||
      (fractions.has(key) && value > 1) ||
      (counts.has(key) && !Number.isSafeInteger(value))
    )
      throw Error(`Invalid ${key} on tile ${tile.tile_id}`)
  }
  for (const [lower, upper] of [
    ['n_trees', 'n_seg_total'],
    ['vox_filled', 'vox_total'],
    ['height_mean', 'height_max'],
    ['zq90', 'height_max'],
    ['tree_height_mean', 'tree_height_max'],
    ['tree_crownarea_mean', 'tree_crownarea_max'],
    ['tree_volume_mean', 'tree_volume_max'],
  ] as const) {
    const a = tile[lower],
      b = tile[upper]
    if (a !== null && b !== null && a > b) throw Error(`${lower} exceeds ${upper} on tile ${tile.tile_id}`)
  }
}

// The source numbers cells eastward, starting in the southwest. Allow sub-millimetre
// roundoff in projected coordinates, while keeping boundary flags separate from coverage.
function grid(rows: PlotTile[], side: Side) {
  if (tileSide(rows) !== side) throw Error(`Expected a ${side} × ${side} plot grid`)
  const result: PlotTile[] = []
  for (const row of rows) {
    const id = row?.tile_id
    if (!Number.isInteger(id) || id < 1 || id > rows.length || result[id - 1])
      throw Error('Invalid or duplicate tile ID')
    if ('n_tiles_plot' in row && row.n_tiles_plot !== rows.length) throw Error('Incorrect tile count for plot grid')
    result[id - 1] = row
  }
  const origin = result[0]
  result.forEach((row, index) => {
    const x = index % side,
      y = Math.floor(index / side)
    const edge = x === 0 || y === 0 || x === side - 1 || y === side - 1
    if (
      !Number.isFinite(row.tile_xmin) ||
      !Number.isFinite(row.tile_ymin) ||
      Math.abs(row.tile_xmin - origin.tile_xmin - x * TILE_SIZE_M) > POSITION_TOLERANCE_M ||
      Math.abs(row.tile_ymin - origin.tile_ymin - y * TILE_SIZE_M) > POSITION_TOLERANCE_M ||
      row.edge_tile !== edge
    )
      throw Error(`Invalid plot geometry on tile ${row.tile_id}`)
    validateMetrics(row)
  })
  return result
}

export function pairTiles(
  tiles: { fm: PlotTile[]; sat: PlotTile[] },
  expectedSide: Side = tileSide(tiles.fm),
): TilePair[] {
  const fm = grid(tiles.fm, expectedSide),
    sat = grid(tiles.sat, expectedSide)
  return fm.map((a, index) => {
    const b = sat[index]
    if (
      Math.abs(a.tile_xmin - b.tile_xmin) > POSITION_TOLERANCE_M ||
      Math.abs(a.tile_ymin - b.tile_ymin) > POSITION_TOLERANCE_M
    )
      throw Error(`Model grids disagree at tile ${a.tile_id}`)
    for (const { key, modelDependent } of TILE_METRICS) {
      if (!modelDependent && a[key] !== null && b[key] !== null && a[key] !== b[key])
        throw Error(`Shared ${key} differs between models on tile ${a.tile_id}`)
    }
    return { fm: a, sat: b }
  })
}

/** Raw units throughout calculations. A missing observation on either side leaves the difference unknown. */
export function tileValue(pair: TilePair, key: TileMetric, mode: Mode): number | null {
  if (mode !== 'delta') return pair[mode][key]
  const a = pair.fm[key],
    b = pair.sat[key]
  return a === null || b === null ? null : a - b
}

const byKey = new Map(TILE_METRICS.map((metric) => [metric.key, metric]))
const numberFormats = new Map(
  [...new Set(TILE_METRICS.map(({ precision }) => precision))].map((digits) => [
    digits,
    new Intl.NumberFormat('en-CA', { minimumFractionDigits: digits, maximumFractionDigits: digits }),
  ]),
)
export function displayTileValue(key: TileMetric, value: number): number
export function displayTileValue(key: TileMetric, value: number | null): number | null
export function displayTileValue(key: TileMetric, value: number | null) {
  if (value === null) return null
  return byKey.get(key)!.unit === '%' ? value * 100 : value
}

export function formatTileValue(key: TileMetric, value: number | null, mode?: Mode): string {
  const n = displayTileValue(key, value)
  if (n === null || !Number.isFinite(n)) return 'No data'
  const { unit, precision } = byKey.get(key)!
  const rounded = Math.abs(n) < 0.5 * 10 ** -precision ? 0 : n
  const text = numberFormats.get(precision)!.format(rounded)
  if (unit === '%') return mode === 'delta' ? `${text} pp` : `${text}%`
  return unit ? `${text} ${unit}` : text
}
