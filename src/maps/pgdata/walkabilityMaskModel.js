// Shared 30 m Mobility Index calculation. Both renderers consume the same packed masks and factor order.
export const NODATA = 0
const CELLS_BETWEEN_CHECKPOINTS = 32768
const PROX = [
  [400, 1],
  [250, 2],
  [100, 2],
]

const f = (ref, description, layerKey, mode, field = '', values = [], scores = [], score = 0, where = '') => ({
  ref,
  description,
  layerKey,
  mode,
  field,
  values,
  scores,
  score,
  where,
})

export const FACTORS = [
  f('A2', 'Park - Park Site', 'parks', 'proximity', '', [], PROX, 0, "LifeCycleStatus = 'Active'"),
  f('A3', 'Park - Activity Area', 'playing_area', 'proximity', '', [], PROX, 0, "LifeCycleStatus = 'Active'"),
  f('A4', 'Park - Playground Area', 'playground', 'proximity', '', [], PROX, 0, "LifeCycleStatus = 'Active'"),
  f(
    'B0',
    'Community Centre or Club - OCP',
    'community_facility_ocp',
    'proximity',
    'FacilityClass',
    ['1', 'Community Centre or Club'],
    PROX,
  ),
  f(
    'B1',
    'Community Facility - Future Land Use',
    'future_landuse_ocp',
    'proximity',
    'FutureLanduse',
    ['Community Facility'],
    PROX,
  ),
  f(
    'B2',
    'Religious Space - OCP',
    'community_facility_ocp',
    'proximity',
    'FacilityClass',
    ['6', 'Religious Assembly'],
    PROX,
  ),
  f('B3', 'Schools - Elementary', 'schools', 'proximity', 'SchoolType', ['1', 'Elementary'], PROX),
  f('B3', 'Schools - Secondary', 'schools', 'proximity', 'SchoolType', ['3', 'Secondary'], PROX),
  f('B3', 'Schools - Post Secondary', 'schools', 'proximity', 'SchoolType', ['4', '5', 'Post Secondary'], PROX),
  f('C2', 'Health Centre - OCP', 'community_facility_ocp', 'proximity', 'FacilityClass', ['5', 'Health'], PROX),
  f('C3', 'Land Use - Commercial', 'zoning_class', 'area_association', 'USECODE', ['11', 'Commercial'], [], 5),
  f(
    'C4',
    'Land Use - Recreation Institutional',
    'zoning_class',
    'area_association',
    'USECODE',
    ['13', 'Recreation_Institutional', 'Recreation Institutional'],
    [],
    5,
  ),
  f(
    'C5',
    'Land Use - Business Industrial',
    'zoning_class',
    'area_association',
    'USECODE',
    ['12', 'Business Industrial'],
    [],
    3,
  ),
  f('C6', 'Land Use - Residential', 'zoning_class', 'area_association', 'USECODE', ['10', 'Residential'], [], 2),
  f('D0', 'Commercial - Downtown', 'future_landuse_ocp', 'proximity', 'FutureLanduse', ['Downtown'], PROX),
  f('D1', 'Commercial - Service', 'future_landuse_ocp', 'proximity', 'FutureLanduse', ['Service Commercial'], PROX),
  f('D2', 'Commercial - Corridor', 'future_landuse_ocp', 'proximity', 'FutureLanduse', ['Corridor'], PROX),
  f(
    'D3',
    'Commercial - Recreational',
    'future_landuse_ocp',
    'proximity',
    'FutureLanduse',
    ['Commercial Recreation'],
    PROX,
  ),
  f('D4', 'Commercial - Regional', 'future_landuse_ocp', 'proximity', 'FutureLanduse', ['Regional Commercial'], PROX),
  f('E6', 'Intensive Residential', 'intensive_residential_ocp', 'area_association', '', [], [], 5),
  f('F1', 'Traffic Signals', 'traffic_signals', 'proximity', '', [], PROX, 0, "LifeCycleStatus = 'Active'"),
  f(
    'F9',
    'Transit - Bus Stops (GTFS, all)',
    'gtfs_stops',
    'proximity',
    '',
    [],
    [
      [400, 1],
      [250, 1],
      [100, 1],
    ],
  ),
  f(
    'F9',
    'Transit - Bus Stops (GTFS, high frequency, band >= 4)',
    'gtfs_stops',
    'proximity',
    'frequency_band',
    ['4', '5'],
    [
      [400, 0],
      [250, 1],
      [100, 1],
    ],
  ),
  f('G0', 'Transit Corridors', 'transit_routes', 'proximity', '', [], PROX),
  f('G1', 'Active Corridors', 'cycle_network', 'line_association', '', [], [], 5),
  f(
    'G2',
    'Road Classification - Arterial/Freeway/Highway/Ramp',
    'roads',
    'line_association',
    'RoadClass',
    ['2', '3', '9', 'Arterial', 'Freeway', 'Highway', 'Ramp'],
    [],
    5,
    "LifeCycleStatus = 'Active'",
  ),
  f(
    'G3',
    'Road Classification - Major Collector',
    'roads',
    'line_association',
    'RoadClass',
    ['4', 'Major Collector'],
    [],
    4,
    "LifeCycleStatus = 'Active'",
  ),
  f(
    'G4',
    'Road Classification - Minor Collector',
    'roads',
    'line_association',
    'RoadClass',
    ['5', 'Minor Collector'],
    [],
    3,
    "LifeCycleStatus = 'Active'",
  ),
  f(
    'G5',
    'Road Classification - Local',
    'roads',
    'line_association',
    'RoadClass',
    ['6', 'Local'],
    [],
    1,
    "LifeCycleStatus = 'Active'",
  ),
  f('A1', 'Entertainment - POI Supplement', 'poi_supplement', 'proximity', 'poi_class', ['Entertainment'], PROX),
  f('E0', 'Affordable Housing - Low Income', 'poi_supplement', 'proximity', 'poi_class', ['Low Income Housing'], PROX),
  f('E1', 'Affordable Housing - Apartments', 'poi_supplement', 'proximity', 'poi_class', ['Apartment Building'], PROX),
  f('E2', 'Assisted Housing', 'poi_supplement', 'proximity', 'poi_class', ['Assisted Housing'], PROX),
  f('E3', 'Senior Housing', 'poi_supplement', 'proximity', 'poi_class', ['Senior Housing'], PROX),
  f('C0', 'Daycares (BC Child Care Locations)', 'bc_childcare', 'proximity', '', [], PROX),
  f('F0', 'Crosswalks - OSM Marked Crossings', 'osm_crossings', 'proximity', '', [], PROX),
  f('F0', 'Crosswalks - Report Class 3 List (Geocoded)', 'report_crosswalks', 'proximity', '', [], PROX),
  f('F8', 'Intercity Bus Depot', 'intercity_bus', 'proximity', '', [], PROX),
  f(
    'F2',
    'Population Density - High (Census Block 2021, top quintile)',
    'census_blocks_2021',
    'area_association',
    'PopDensQuintile',
    ['5'],
    [],
    5,
  ),
  f(
    'F3',
    'Population Density - Medium (Census Block 2021, mid quintiles)',
    'census_blocks_2021',
    'area_association',
    'PopDensQuintile',
    ['3', '4'],
    [],
    3,
  ),
  f(
    'F4',
    'Population Density - Low (Census Block 2021, bottom quintiles)',
    'census_blocks_2021',
    'area_association',
    'PopDensQuintile',
    ['1', '2'],
    [],
    1,
  ),
  f(
    'F6',
    'Seniors Density - High (DA 2021, top quintile)',
    'census_da_age',
    'area_association',
    'SeniorQuintile',
    ['5'],
    [],
    5,
  ),
  f(
    'F6',
    'Seniors Density - Medium (DA 2021, mid quintiles)',
    'census_da_age',
    'area_association',
    'SeniorQuintile',
    ['3', '4'],
    [],
    3,
  ),
  f(
    'F6',
    'Seniors Density - Low (DA 2021, bottom quintiles)',
    'census_da_age',
    'area_association',
    'SeniorQuintile',
    ['1', '2'],
    [],
    1,
  ),
  f(
    'F7',
    'Youth Density - High (DA 2021, top quintile)',
    'census_da_age',
    'area_association',
    'YouthQuintile',
    ['5'],
    [],
    5,
  ),
  f(
    'F7',
    'Youth Density - Medium (DA 2021, mid quintiles)',
    'census_da_age',
    'area_association',
    'YouthQuintile',
    ['3', '4'],
    [],
    3,
  ),
  f(
    'F7',
    'Youth Density - Low (DA 2021, bottom quintiles)',
    'census_da_age',
    'area_association',
    'YouthQuintile',
    ['1', '2'],
    [],
    1,
  ),
  f(
    'A0',
    'Community Space - Cultural / Leased',
    'civic_facility_buildings',
    'proximity',
    'SubType_TEXT',
    ['Cultural', 'Leased'],
    PROX,
  ),
  f(
    'A5',
    'Recreation - Aquatic / Arena / Stadium',
    'civic_facility_buildings',
    'proximity',
    'SubType_TEXT',
    ['Aquatic', 'Arena', 'Stadium'],
    PROX,
  ),
  f(
    'C1',
    'Government Services - Administration / Fire / Police',
    'civic_facility_buildings',
    'proximity',
    'SubType_TEXT',
    ['Administration', 'Fire Hall', 'Police'],
    PROX,
  ),
  f('E4', 'Growth Area - Priority / Infill', 'growth_management', 'area_association', 'GrowthPhase', ['1', '2'], [], 5),
  f(
    'E5',
    'Growth Area - Future / Phased',
    'growth_management',
    'area_association',
    'GrowthPhase',
    ['3', '4', '5'],
    [],
    3,
  ),
]

export function activeModel(options) {
  const config = {
    drop_gtfs_hf: Boolean(options.dropGtfsHf),
    narrow_civic: Boolean(options.narrowCivic),
    narrow_growth: Boolean(options.narrowGrowth),
    drop_pop_age: Boolean(options.dropPopAge),
    drop_f0: Boolean(options.dropF0),
    drop_c0: Boolean(options.dropC0),
    drop_f8: Boolean(options.dropF8),
    drop_supp_poi: Boolean(options.dropSuppPoi),
  }
  const areaBufferM = options.tightBuffer ? 10 : 20
  const factorWeights = normalizeFactorWeights(options.factorWeights)
  const activeFactors = applyVariant(FACTORS, config)
    .map((factor) => ({ ...factor, multiplier: factorWeights[factor.ref] ?? 1 }))
    .filter((factor) => factor.multiplier > 0)

  return { activeFactors, areaBufferM }
}

export async function combineMasks(requestKey, activeFactors, areaBufferM, prebuilt, progress = () => {}, checkpoint) {
  progress(requestKey, 'Combining prebuilt factor masks')
  const cellCount = prebuilt.rows * prebuilt.cols
  const grid = new Float32Array(cellCount)

  for (let index = 0; index < activeFactors.length; index += 1) {
    const factor = activeFactors[index]
    progress(requestKey, `Scoring ${index + 1}/${activeFactors.length}: ${factor.ref}`)
    if (factor.mode === 'proximity') {
      for (const [distance, score] of factor.scores) {
        if (!score) continue
        if (checkpoint) await checkpoint()
        const mask = prebuilt.masks[componentMaskKey(factor, distance)]
        if (!mask) throw new Error(`Missing prebuilt walkability mask for ${factor.ref} at ${distance}m`)
        addPackedMaskScoreToGrid(grid, mask.bytes, score * factor.multiplier)
      }
    } else {
      if (checkpoint) await checkpoint()
      const mask = prebuilt.masks[componentMaskKey(factor, areaBufferM)]
      if (!mask) throw new Error(`Missing prebuilt walkability mask for ${factor.ref} at ${areaBufferM}m`)
      addPackedMaskScoreToGrid(grid, mask.bytes, factor.score * factor.multiplier)
    }
  }

  // Banded and run-length encoded in one pass, in pieces: Field runs this on the thread its screen waits for.
  const bandCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  const rle = []
  let last = -1
  let count = 0
  for (let start = 0; start < cellCount; start += CELLS_BETWEEN_CHECKPOINTS) {
    if (checkpoint) await checkpoint()
    const end = Math.min(cellCount, start + CELLS_BETWEEN_CHECKPOINTS)
    for (let index = start; index < end; index += 1) {
      let band = NODATA
      if (packedMaskHas(prebuilt.insideMask.bytes, index)) {
        band = scoreBand(grid[index])
        bandCounts[band] += 1
      }
      if (band === last) count += 1
      else {
        if (count) rle.push([last, count])
        last = band
        count = 1
      }
    }
  }
  if (count) rle.push([last, count])

  return {
    key: `live-${requestKey}`,
    label: 'Live browser recalculation',
    generatedAt: new Date().toISOString(),
    cellSizeM: prebuilt.cellSizeM,
    rows: prebuilt.rows,
    cols: prebuilt.cols,
    noData: prebuilt.noData ?? NODATA,
    imageCoordinates: prebuilt.imageCoordinates,
    bandCounts,
    rle,
  }
}

export function scoreBand(value) {
  if (value < 27.4) return 1
  if (value < 45.7) return 2
  if (value < 63.9) return 3
  if (value < 82.2) return 4
  return 5
}

export function applyVariant(factors, config) {
  const dropRefs = new Set()
  if (config.drop_pop_age) ['F2', 'F3', 'F4', 'F6', 'F7'].forEach((ref) => dropRefs.add(ref))
  if (config.drop_f0) dropRefs.add('F0')
  if (config.drop_c0) dropRefs.add('C0')
  if (config.drop_f8) dropRefs.add('F8')
  return factors.flatMap((factor) => {
    if (dropRefs.has(factor.ref)) return []
    if (config.drop_gtfs_hf && factor.description === 'Transit - Bus Stops (GTFS, high frequency, band >= 4)') return []
    if (config.drop_supp_poi && factor.layerKey === 'poi_supplement') return []
    if (config.narrow_civic || config.narrow_growth) {
      const narrow = { A0: ['Cultural'], A5: ['Aquatic'], C1: ['Administration'], E4: ['1'], E5: ['3'] }
      if (
        narrow[factor.ref] &&
        ((config.narrow_civic && ['A0', 'A5', 'C1'].includes(factor.ref)) ||
          (config.narrow_growth && ['E4', 'E5'].includes(factor.ref)))
      ) {
        const values = factor.values.filter((value) => narrow[factor.ref].includes(value))
        if (!values.length) return []
        return [{ ...factor, values }]
      }
    }
    return [factor]
  })
}

function normalizeFactorWeights(rawWeights) {
  const weights = {}
  if (!rawWeights || typeof rawWeights !== 'object') return weights
  for (const [ref, value] of Object.entries(rawWeights)) {
    const numericValue = Number(value)
    if (!Number.isFinite(numericValue)) continue
    weights[ref] = Math.max(0, Math.min(2, numericValue))
  }
  return weights
}

export function componentMaskKey(factor, distanceM) {
  return [
    factor.ref,
    factor.description,
    factor.layerKey,
    factor.mode,
    factor.field,
    factor.where,
    JSON.stringify(factor.values),
    distanceM,
  ].join('|')
}

function addPackedMaskScoreToGrid(grid, packedMask, score) {
  for (let byteIndex = 0; byteIndex < packedMask.length; byteIndex += 1) {
    const byte = packedMask[byteIndex]
    if (!byte) continue
    const baseIndex = byteIndex * 8
    for (let bit = 0; bit < 8; bit += 1) {
      const cellIndex = baseIndex + bit
      if (cellIndex >= grid.length) return
      if (byte & (1 << bit)) grid[cellIndex] += score
    }
  }
}

function packedMaskHas(packedMask, index) {
  return Boolean(packedMask[index >> 3] & (1 << (index & 7)))
}

export function rleEncode(values) {
  const encoded = []
  let last = values[0]
  let count = 1
  for (let index = 1; index < values.length; index += 1) {
    const value = values[index]
    if (value === last) count += 1
    else {
      encoded.push([last, count])
      last = value
      count = 1
    }
  }
  encoded.push([last, count])
  return encoded
}
