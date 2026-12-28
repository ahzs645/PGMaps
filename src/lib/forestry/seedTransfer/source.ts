/**
 * The CBST Seedlot Selection Tool's published tables and BEC variant map, read where the tool itself
 * publishes them (GitHub Pages, `Access-Control-Allow-Origin: *`, byte ranges allowed; checked
 * 20 December 2026), a variant's rows at a time. Nothing is copied into PGMaps. DOM-free: `fetch` is
 * passed in.
 */
import {
  candidateSeedlots,
  acceptableSources,
  seedlotRow,
  transferRow,
  variantBox,
  type CbstSpecies,
  type SeedlotRow,
  type TransferRow,
} from './cbst'
import { queryFgb, type ReadRange } from './fgb'
import { pointInPolygons } from '@/lib/geo/pointInRing'

export const CBST_TOOL_URL = 'https://bcgov.github.io/nr-seedtransfer-map/index.html'
export const CBST_DATA_BASE = 'https://bcgov.github.io/nr-seedtransfer-map/Version_7_0/'
/** The date the tool gives for its seedlot data (its `data-seedlot-date`). */
export const CBST_SEEDLOT_DATE = '2025-08-18'

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

/** The file name stem the tool uses for a species (`Pli`, `Fdc`, `Sxs`). */
export const speciesStem = (species: CbstSpecies) => species.charAt(0) + species.slice(1).toLowerCase()

export const cbstFiles = (species: CbstSpecies) => ({
  transfers: `${CBST_DATA_BASE}${speciesStem(species)}_migrated_height_list_5_site.fgb`,
  seedlots: `${CBST_DATA_BASE}${speciesStem(species)}_Seedlots.fgb`,
})
export const CBST_VARIANT_MAP = `${CBST_DATA_BASE}BEC_Variants.fgb`

/**
 * Byte ranges of `url` through `fetch`. A server that ignores the range (200 with the whole file) is
 * refused rather than read whole: the seedlot tables run to 100 MB.
 */
export function httpRanges(fetch: FetchLike, url: string, signal?: AbortSignal): ReadRange {
  return async (start, end) => {
    if (end <= start) return new Uint8Array(0)
    const response = await fetch(url, { headers: { Range: `bytes=${start}-${end - 1}` }, signal })
    if (response.status !== 206) {
      throw new Error(
        response.ok
          ? `${url} does not answer byte ranges, so it can't be read a variant at a time.`
          : `${url} answered ${response.status}.`,
      )
    }
    return new Uint8Array(await response.arrayBuffer())
  }
}

/** Reads each byte range once: the header and the index's top levels are asked for again by every query. */
export function cachedRanges(read: ReadRange, limit = 256): ReadRange {
  const cache = new Map<string, Promise<Uint8Array>>()
  return (start, end) => {
    const key = `${start}-${end}`
    let hit = cache.get(key)
    if (!hit) {
      hit = read(start, end)
      hit.catch(() => cache.delete(key))
      cache.set(key, hit)
      if (cache.size > limit) cache.delete(cache.keys().next().value!)
    }
    return hit
  }
}

async function rowsFor<T>(read: ReadRange, site: string, parse: (raw: Record<string, unknown>) => T): Promise<T[]> {
  const box = variantBox(site)
  if (!box) return []
  const features = await queryFgb(read, box)
  return features.map((feature) => parse(feature.properties))
}

export interface CbstSelection {
  species: CbstSpecies
  sites: string[]
  /** Variants the tool has no table rows for (not in its BEC 10 list). */
  unknownSites: string[]
  sources: TransferRow[]
  seedlots: SeedlotRow[]
}

/** The tool's "I have a cutblock" answer for one to three site variants, read from its published files. */
export async function selectForCutblock(
  readers: { transfers: ReadRange; seedlots: ReadRange },
  species: CbstSpecies,
  sites: readonly string[],
): Promise<CbstSelection> {
  const known = sites.filter((site) => variantBox(site) !== null)
  const [transfers, seedlots] = await Promise.all([
    Promise.all(known.map(async (site) => [site, await rowsFor(readers.transfers, site, transferRow)] as const)),
    Promise.all(known.map(async (site) => [site, await rowsFor(readers.seedlots, site, seedlotRow)] as const)),
  ])
  return {
    species,
    sites: known,
    unknownSites: sites.filter((site) => !known.includes(site)),
    sources: known.length ? acceptableSources(species, known, new Map(transfers)) : [],
    seedlots: known.length ? candidateSeedlots(species, known, new Map(seedlots)) : [],
  }
}

/** Half the side, in degrees, of the box searched round a point for BEC polygons. */
const POINT_BOX = 1e-6

/** The BEC variant label (`map_label`) of the CBST map's polygon holding [longitude, latitude], if any. */
export async function variantAt(read: ReadRange, longitude: number, latitude: number): Promise<string | null> {
  const features = await queryFgb(read, {
    minX: longitude - POINT_BOX,
    minY: latitude - POINT_BOX,
    maxX: longitude + POINT_BOX,
    maxY: latitude + POINT_BOX,
  })
  const hit = features.find((feature) => pointInPolygons(longitude, latitude, feature.polygons))
  const label = hit?.properties.map_label
  return typeof label === 'string' && label ? label : null
}
