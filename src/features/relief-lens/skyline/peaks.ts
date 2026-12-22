/**
 * Named summits round a place from the Canadian Geographical Names Database (Natural Resources
 * Canada), whose web service covers BC and Alberta alike, so a view from the Rockies names both
 * sides. It gives names and points but no heights: `peakVisibility` finds each top on the ground.
 * There are none outside Canada.
 *
 * No DOM access; `fetch` is passed in.
 */
import { localSphere, type SkylinePeak } from '@pgmaps/geo-toolkit/terrain/skyline'
import { parseCsvRows } from '@/lib/parseCsv'
import { SharedRequestCache } from '@/lib/sharedRequestCache'

export const PEAKS_URL = 'https://geogratis.gc.ca/services/geoname/en/geonames.csv'

export const PEAKS_CREDIT = {
  text: 'Summit names: Canadian Geographical Names Database, Natural Resources Canada (Open Government Licence – Canada)',
  sourceHref: 'https://natural-resources.canada.ca/maps-tools-publications/maps/geographical-names-canada',
  licenceHref: 'https://open.canada.ca/en/open-government-licence-canada',
} as const

/**
 * The feature terms that name one top. The service's mountain class also holds ranges, foothills,
 * highlands and ridges, whose single point is nowhere in particular.
 */
const SUMMIT_TERMS = new Set([
  '2701', // Mountain
  '2703', // Peak
  '2704', // Peaks
  '2705', // Hill
  '2716', // Butte
  '2739', // Knoll
  '2743', // Mount
  '2752', // Rock
  '2758', // Dome
  '2759', // Spire
  '2777', // Cone
  '2823', // Spires
])

/** Summits in the service's CSV answer: official names only, one of each at a point. */
export function parsePeaks(csv: string): SkylinePeak[] {
  const [header, ...rows] = parseCsvRows(csv.replace(/^\uFEFF/, ''))
  if (!header) return []
  const column = (name: string) => header.indexOf(name)
  const name = column('name'),
    term = column('generic.code'),
    status = column('status.code'),
    lat = column('latitude'),
    lng = column('longitude')
  if ([name, term, status, lat, lng].includes(-1)) throw new Error('The geographical names answer has changed shape.')
  const seen = new Set<string>()
  return rows.flatMap((row) => {
    const peak = { name: row[name], lng: Number(row[lng] || NaN), lat: Number(row[lat] || NaN) }
    const key = `${peak.name}|${row[lat]}|${row[lng]}`
    if (row[status] !== 'official' || !SUMMIT_TERMS.has(row[term]) || seen.has(key)) return []
    if (!peak.name || !Number.isFinite(peak.lng) || !Number.isFinite(peak.lat)) return []
    seen.add(key)
    return [peak]
  })
}

/** The box asked for, widened to quarter degrees so a small move of the observer asks for the same one. */
export function peaksBox(center: readonly [lng: number, lat: number], radiusMeters: number) {
  const sphere = localSphere(center[0], center[1])
  const north = sphere.from(0, radiusMeters)[1],
    south = sphere.from(180, radiusMeters)[1]
  // Meridians close up towards the pole, so the box is widest on its poleward side.
  const reach = radiusMeters / (111_320 * Math.cos(Math.max(Math.abs(north), Math.abs(south)) * (Math.PI / 180)))
  const down = (value: number) => Math.floor(value * 4) / 4,
    up = (value: number) => Math.ceil(value * 4) / 4
  return [down(center[0] - reach), down(south), up(center[0] + reach), up(north)] as const
}

const kept = new SharedRequestCache<SkylinePeak[]>({ maxEntries: 8 })

/**
 * Named summits within a distance of a place. Answers are kept for the visit and shared while in
 * flight; the service is given `timeoutMs` (default 12 s), because a skyline is worth showing
 * without names.
 */
export async function readPeaks({
  center,
  radiusMeters,
  fetch,
  signal,
  timeoutMs = 12_000,
  cache = kept,
}: {
  center: readonly [lng: number, lat: number]
  radiusMeters: number
  fetch: (
    url: string,
    init: { signal: AbortSignal },
  ) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>
  signal?: AbortSignal
  timeoutMs?: number
  cache?: SharedRequestCache<SkylinePeak[]>
}): Promise<SkylinePeak[]> {
  const box = peaksBox(center, radiusMeters).join(',')
  const all = await cache.load(
    box,
    async (shared) => {
      const controller = new AbortController()
      const stop = () => controller.abort()
      shared.addEventListener('abort', stop, { once: true })
      let late = false
      const timer = setTimeout(() => {
        late = true
        stop()
      }, timeoutMs)
      try {
        const response = await fetch(`${PEAKS_URL}?bbox=${box}&concise=MTN&num=5000`, { signal: controller.signal })
        if (!response.ok) throw new Error(`The geographical names service answered ${response.status}.`)
        return parsePeaks(await response.text())
      } catch (error) {
        throw late ? new Error('The geographical names service took too long to answer.') : error
      } finally {
        clearTimeout(timer)
        shared.removeEventListener('abort', stop)
      }
    },
    signal,
  )
  const sphere = localSphere(center[0], center[1])
  return all.filter((peak) => sphere.to(peak.lng, peak.lat).distanceMeters <= radiusMeters)
}
