import type { Sample } from './analysis'

const API = 'https://planetarycomputer.microsoft.com/api'
const COLLECTION = 'sentinel-2-l2a'
const ASSETS = ['B04', 'B08', 'B11', 'B12', 'SCL']

type Scene = { id: string; date: string; cloud: number; baseline: number }
type SearchResult = {
  links?: { rel: string }[]
  features: {
    id: string
    properties: { datetime: string; 's2:processing_baseline': string; 'eo:cloud_cover': number }
  }[]
}

class Throttled extends Error {}

async function request(url: string, signal: AbortSignal) {
  signal.throwIfAborted()
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]) })
  if (response.status === 429 || response.status === 503) {
    throw new Throttled('Planetary Computer is busy or limiting requests. Try again later.')
  }
  if (!response.ok) throw new Error(`Planetary Computer returned HTTP ${response.status}.`)
  return response.json()
}

// One catalogue call. Prefer the least cloudy *tile* per month, then check SCL
// at the point itself. Reject truncated results to avoid losing earlier months.
async function monthlyScenes(point: number[], year: number, signal: AbortSignal) {
  const params = new URLSearchParams({
    collections: COLLECTION,
    intersects: JSON.stringify({ type: 'Point', coordinates: point }),
    datetime: `${year}-01-01T00:00:00Z/${year}-12-31T23:59:59Z`,
    limit: '1000',
    fields:
      'id,properties.datetime,properties.s2:processing_baseline,properties.eo:cloud_cover,-links,-assets,-geometry',
  })
  const result: SearchResult = await request(`${API}/stac/v1/search?${params}`, signal)
  if (!Array.isArray(result.features) || result.links?.some((link) => link.rel === 'next')) {
    throw new Error('Planetary Computer returned an incomplete scene list.')
  }
  const months = new Map<string, Scene>()
  for (const { id, properties } of result.features) {
    const date = properties.datetime.slice(0, 10)
    const cloud = properties['eo:cloud_cover']
    const baseline = Number(properties['s2:processing_baseline'])
    if (
      !id ||
      !date.startsWith(`${year}-`) ||
      !/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(date) ||
      !Number.isFinite(cloud) ||
      !Number.isFinite(baseline) ||
      baseline <= 0
    ) {
      throw new Error('Missing or invalid Sentinel-2 scene metadata.')
    }
    const month = date.slice(0, 7)
    const previous = months.get(month)
    if (!previous || cloud < previous.cloud) months.set(month, { id, date, cloud, baseline })
  }
  return Array.from(months.values()).sort((a, b) => a.date.localeCompare(b.date))
}

async function samplePoint(point: number[], { id, date, baseline }: Scene, signal: AbortSignal): Promise<Sample> {
  const params = new URLSearchParams({ collection: COLLECTION, item: id })
  for (const band of ASSETS) params.append('assets', band)
  const data: { band_names: string[]; values: (number | null)[] } = await request(
    `${API}/data/v1/item/point/${point.join(',')}?${params}`,
    signal,
  )
  const [red, nir, swir1, swir2, scl] = ASSETS.map((band) => {
    const value = data.values[data.band_names.indexOf(`${band}_b1`)]
    if (value === null) return 0 // masked pixel
    if (!Number.isFinite(value)) throw new Error('Missing Sentinel-2 band.')
    return value
  })
  // The point endpoint returns raw L2A DNs. Correct the processing baseline
  // 04.00+ shift once. The common 1/10000 factor cancels in each ratio.
  const offset = baseline >= 4 ? 1000 : 0
  const clear = (scl === 4 || scl === 5) && Math.min(red, nir, swir1, swir2) > offset
  const ratio = (a: number, b: number) => (clear ? (a - b) / (a + b - 2 * offset) : null)
  return {
    id,
    date,
    clear: clear ? 1 : 0,
    total: 1,
    ndvi: ratio(nir, red),
    nbr: ratio(nir, swir2),
    nbr2: ratio(swir1, swir2),
  }
}

/** At most 13 GETs per year. No retries or requests for unobserved months. */
export async function loadYear(
  lng: number,
  lat: number,
  year: number,
  signal: AbortSignal,
  onProgress: (completed: number, total: number) => void,
): Promise<{ samples: Sample[]; failed: number }> {
  if (
    !Number.isFinite(lng) ||
    !Number.isFinite(lat) ||
    Math.abs(lng) > 180 ||
    Math.abs(lat) > 90 ||
    !Number.isInteger(year)
  ) {
    throw new Error('Select a valid location and year.')
  }
  const point = [lng, lat]
  const scenes = await monthlyScenes(point, year, signal)
  signal.throwIfAborted()
  const samples: Sample[] = []
  let failed = 0
  onProgress(0, scenes.length)
  for (let i = 0; i < scenes.length; i += 2) {
    const batch = await Promise.allSettled(scenes.slice(i, i + 2).map((scene) => samplePoint(point, scene, signal)))
    signal.throwIfAborted()
    for (const result of batch) {
      if (result.status === 'fulfilled') samples.push(result.value)
      else if (result.reason instanceof Throttled) throw result.reason
      else failed++
    }
    onProgress(samples.length + failed, scenes.length)
  }
  return { samples, failed }
}
