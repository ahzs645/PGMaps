import { area, intersection, toAlbers, toLngLat, union, type Shape } from '@/lib/geo/albersOverlay'
import { boundsOf, combineExtents, extentsIntersect, queryCityPolygons, type CityFeature } from './cityLayers'
import { parcelLineage } from './parcelLineage'
import { CITY_CADASTRE, ZONING_SOURCE, type BylawLink } from './sources'
import { ZONING_EXHIBITS } from './zoningExhibits'

const archive = 'https://raw.githubusercontent.com/ahzs645/PGMaps/prince-george-parcel-history'
const hashPattern = /^[0-9a-f]{64}$/
const comparisonDate = new Intl.DateTimeFormat('en-CA', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Vancouver',
})
export const captureLabel = (date: string) => comparisonDate.format(new Date(date))

interface ArchivedLayer {
  hash: string
  count: number
  source: { url: string; observedAt: string; historicMoment?: number; retrievedAt?: string }
}
export interface ParcelObservation {
  observedAt: string
  parcels: ArchivedLayer
  zoning: ArchivedLayer
}
export interface ComparisonLayer {
  label: string
  date: string
  kind: 'observation' | 'exhibit'
  sources: BylawLink[]
  parcels: CityFeature[]
  zoning: CityFeature[]
}
interface Footprint {
  id: string
  label: string
  geometry: Shape
  area: number
}
export interface ParcelOverlap {
  earlier: string
  later: string
  earlierLabel: string
  laterLabel: string
  area: number
  earlierShare: number
  laterShare: number
  basis: 'same PID' | 'inferred overlap' | 'exhibit overlap'
}
export interface ComparisonSide {
  label: string
  date: string
  kind: ComparisonLayer['kind']
  sources: BylawLink[]
  parcels: Footprint[]
  zoning: { code: string; geometry: Shape; area: number }[]
}
export interface ParcelComparison {
  earlier: ComparisonSide
  later: ComparisonSide
  overlaps: ParcelOverlap[]
  hasSplit: boolean
  hasConsolidation: boolean
}

/** Supply the platform's gzip-capable JSON reader. The phone discards city-wide
 * rows after each comparison; the browser can retain recent immutable layers. */
export function parcelArchive(fetchJson: <T>(url: string, signal: AbortSignal) => Promise<T>, cacheLimit: number) {
  const loadingCache = new Map<string, CityFeature[]>()
  async function readParcelObservations(signal: AbortSignal) {
    const index = await fetchJson<{ version: number; snapshots: ParcelObservation[] }>(`${archive}/index.json`, signal)
    if (index.version !== 1 || !Array.isArray(index.snapshots))
      throw new Error('Unknown City observation index format.')
    return index.snapshots
      .filter(
        ({ observedAt, parcels, zoning }) =>
          Number.isFinite(Date.parse(observedAt)) && hashPattern.test(parcels?.hash) && hashPattern.test(zoning?.hash),
      )
      .sort((a, b) => a.observedAt.localeCompare(b.observedAt))
  }

  async function readLayer({ hash, count }: ArchivedLayer, signal: AbortSignal) {
    const cached = loadingCache.get(hash)
    if (cached) return cached
    if (!hashPattern.test(hash)) throw new Error('Invalid City observation fingerprint.')
    const data = await fetchJson<GeoJSON.FeatureCollection<Shape, CityFeature['properties']>>(
      `${archive}/layers/${hash}.geojson.gz`,
      signal,
    )
    if (data.type !== 'FeatureCollection' || data.features?.length !== count) {
      throw new Error('Incomplete City observation.')
    }
    // Keep recent immutable layer reads in memory for repeated comparisons during this visit.
    if (!cacheLimit) return data.features
    if (loadingCache.size >= cacheLimit) loadingCache.delete(loadingCache.keys().next().value!)
    loadingCache.set(hash, data.features)
    return data.features
  }

  async function readObservation(entry: ParcelObservation, signal: AbortSignal): Promise<ComparisonLayer> {
    const [parcels, zoning] = await Promise.all([readLayer(entry.parcels, signal), readLayer(entry.zoning, signal)])
    const sourceLink = (label: string, { source }: ArchivedLayer): BylawLink => {
      if (source.historicMoment === undefined) {
        return { label: `${label} · captured ${captureLabel(source.observedAt)}`, url: source.url }
      }
      const params = new URLSearchParams({
        f: 'pjson',
        where: '1=1',
        returnCountOnly: 'true',
        historicMoment: String(source.historicMoment),
      })
      return {
        label: `${label} · as of ${captureLabel(source.observedAt)}${source.retrievedAt ? ` · retrieved ${captureLabel(source.retrievedAt)}` : ''}`,
        url: `${source.url}/query?${params}`,
      }
    }
    return {
      label: entry.parcels.source.historicMoment === undefined ? 'Archived City layers' : 'City GIS historical view',
      date: captureLabel(entry.observedAt),
      kind: 'observation',
      sources: [sourceLink('City cadastre', entry.parcels), sourceLink('City Schedule A GIS', entry.zoning)],
      parcels,
      zoning,
    }
  }

  return { readParcelObservations, readObservation }
}

export function historicalExhibit(pid: string | null): ComparisonLayer | undefined {
  const lineage = parcelLineage(pid)
  const number = lineage?.amendment ?? (pid === '005235847' ? '9591' : null)
  const hits = ZONING_EXHIBITS.filter((entry) => entry.number === number)
  if (!hits.length) return undefined
  const first = hits[0]
  return {
    label: `Bylaw ${first.number} adopted exhibit`,
    date: first.adopted,
    kind: 'exhibit',
    sources: [
      {
        label: `Published exhibit · ${first.method === 'cadastre' ? 'outline reconstructed from City parcels' : first.method === 'trace' ? 'registered trace' : 'original geometry'}`,
        url: first.source,
      },
      ...(first.adoptionSource ? [{ label: 'Council adoption record', url: first.adoptionSource }] : []),
    ],
    parcels: hits.map(({ geometry, expected }, i) => ({
      type: 'Feature',
      geometry,
      properties: { Label: lineage?.earlier ?? `Exhibit area · ${expected}`, ExhibitId: i },
    })),
    zoning: hits.map(({ geometry, expected }) => ({ type: 'Feature', geometry, properties: { ZONECODE: expected } })),
  }
}

/** The earlier side a comparison opens on: the city's first dated copy, or the exhibit when it has none. */
export const defaultComparisonFrom = (
  index: readonly { observedAt: string }[] | null | undefined,
  exhibit: ComparisonLayer | undefined,
): string => index?.[0]?.observedAt ?? (index && exhibit ? 'exhibit' : '')

export async function readLiveComparison(
  extent: ReturnType<typeof boundsOf>,
  signal: AbortSignal,
): Promise<ComparisonLayer> {
  const [parcels, zoning] = await Promise.all([
    queryCityPolygons(CITY_CADASTRE, ['ParcelID', 'LegalPlanID'], signal, { extent }),
    queryCityPolygons(ZONING_SOURCE.service, [ZONING_SOURCE.field], signal, { extent }),
  ])
  return {
    label: 'Live City layers',
    date: captureLabel(new Date().toISOString()),
    kind: 'observation',
    sources: [
      { label: 'Live City cadastre', url: CITY_CADASTRE },
      { label: 'Live City Schedule A GIS', url: ZONING_SOURCE.service },
    ],
    parcels,
    zoning,
  }
}

function nearby(features: CityFeature[], extent: ReturnType<typeof boundsOf>) {
  return features.filter(({ geometry }) => geometry && extentsIntersect(boundsOf(geometry), extent))
}

function cityFootprints(layer: ComparisonLayer, extent: ReturnType<typeof boundsOf>) {
  return nearby(layer.parcels, extent).map(({ geometry, properties }, index) => {
    const pid = typeof properties.ParcelID === 'string' ? properties.ParcelID : null
    const id = pid ?? `${layer.kind}-${index}`
    const plan = typeof properties.LegalPlanID === 'string' ? properties.LegalPlanID : null
    const name = pid ? `PID ${pid.replace(/^(\d{3})(\d{3})(\d{3})$/, '$1-$2-$3')}` : 'City feature without PID'
    const label = typeof properties.Label === 'string' ? properties.Label : plan ? `${name} · Plan ${plan}` : name
    const projected = toAlbers(geometry)
    return { id, label, geometry, area: area(projected), projected, pid }
  })
}

const significant = (overlap: number, a: number, b: number) => overlap >= Math.max(5, 0.02 * Math.min(a, b))

export function observedParcelExtent(layer: ComparisonLayer, anchor: Shape, pid: string | null) {
  const extent = boundsOf(anchor)
  if (layer.kind === 'exhibit')
    return layer.parcels.reduce((bounds, f) => combineExtents(bounds, boundsOf(f.geometry)), extent)
  const projected = toAlbers(anchor)
  return cityFootprints(layer, extent)
    .filter(
      (p) =>
        (p.pid === pid && !!pid) || significant(area(intersection(p.projected, projected)), p.area, area(projected)),
    )
    .reduce((bounds, p) => combineExtents(bounds, boundsOf(p.geometry)), extent)
}

/** Links are local geometric evidence. Quantities are measured in BC Albers. */
export function compareParcelLayers(
  before: ComparisonLayer,
  after: ComparisonLayer,
  anchor: Shape,
  pid: string | null,
): ParcelComparison {
  const extent = observedParcelExtent(before, anchor, pid)
  const target = toAlbers(anchor)
  const coversAnchor = (p: ReturnType<typeof cityFootprints>[number]) =>
    (!!pid && p.pid === pid) || significant(area(intersection(target, p.projected)), area(target), p.area)
  const earlier = cityFootprints(before, extent).filter((p) => before.kind === 'exhibit' || coversAnchor(p))
  const later = cityFootprints(after, extent).filter(
    (b) =>
      coversAnchor(b) || earlier.some((a) => significant(area(intersection(a.projected, b.projected)), a.area, b.area)),
  )
  const overlaps = earlier
    .flatMap((a) =>
      later.flatMap((b): ParcelOverlap[] => {
        const sqm = area(intersection(a.projected, b.projected))
        const same = !!a.pid && a.pid === b.pid
        if (!same && !significant(sqm, a.area, b.area)) return []
        return [
          {
            earlier: a.id,
            later: b.id,
            earlierLabel: a.label,
            laterLabel: b.label,
            area: sqm,
            earlierShare: a.area ? Math.min(1, sqm / a.area) : 0,
            laterShare: b.area ? Math.min(1, sqm / b.area) : 0,
            basis: same ? 'same PID' : before.kind === 'exhibit' ? 'exhibit overlap' : 'inferred overlap',
          },
        ]
      }),
    )
    .sort((a, b) => b.area - a.area)

  function side(layer: ComparisonLayer, footprints: typeof earlier): ComparisonSide {
    const outline = union(footprints.map((p) => p.projected))
    const zoning = outline
      ? nearby(
          layer.zoning,
          footprints.reduce((bounds, p) => combineExtents(bounds, boundsOf(p.geometry)), extent),
        ).flatMap((feature) => {
          const shared = intersection(outline, toAlbers(feature.geometry))
          const geometry = shared ? toLngLat(shared) : null
          const areaM2 = area(shared)
          return geometry && areaM2 >= 1 ? [{ code: String(feature.properties.ZONECODE), geometry, area: areaM2 }] : []
        })
      : []
    return {
      label: layer.label,
      date: layer.date,
      kind: layer.kind,
      sources: layer.sources,
      parcels: footprints.map(({ id, label, geometry, area }) => ({ id, label, geometry, area })),
      zoning,
    }
  }
  return {
    earlier: side(before, earlier),
    later: side(after, later),
    overlaps,
    hasSplit:
      before.kind === 'observation' && earlier.some((a) => overlaps.filter((p) => p.earlier === a.id).length > 1),
    hasConsolidation:
      before.kind === 'observation' && later.some((b) => overlaps.filter((p) => p.later === b.id).length > 1),
  }
}
