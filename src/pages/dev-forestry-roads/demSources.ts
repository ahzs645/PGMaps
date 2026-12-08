/**
 * The terrain sources the Load DEM dialog offers, what each is, and which one suits an area best.
 * Availability is checked per area (`demAvailability.ts`); this module only describes the sources and
 * ranks what the checks found, so the rule can be tested without a network.
 *
 * The rule (guide `detail-dem.md`, **Which source**): 1 m airborne LiDAR for design and quantities
 * wherever it covers the area, NRCan's before LidarBC's because it loads directly; Google GEM-15
 * (15 m, experimental) to screen routes where no LiDAR does; BC CDED last, a download that cannot be
 * checked from the page. A source still being checked holds the choice until it answers, so a slow
 * check never lets a lesser source be called best. The shares are screens: loading reports the share
 * actually read.
 *
 * No DOM and no network.
 */
export type DemSourceId = 'hrdem' | 'lidarbc' | 'gem15' | 'cded'

export interface DemSourceInfo {
  id: DemSourceId
  name: string
  /** The cell, as printed. */
  cell: string
  /** What the heights were measured from. */
  data: string
  /** Whether the page reads it straight away or the reader downloads files first. */
  access: 'loads' | 'download'
  datum: string
  /** What its detail is good for. */
  use: 'design' | 'screening'
  /** Whether it takes several blocks and roads as separate boxes. */
  batch: boolean
  /** Its producer calls it experimental. */
  experimental?: boolean
}

/** In rank order. */
export const DEM_SOURCES: readonly DemSourceInfo[] = [
  {
    id: 'hrdem',
    name: 'NRCan HRDEM',
    cell: '1 m',
    data: 'Airborne LiDAR',
    access: 'loads',
    datum: 'CGVD2013',
    use: 'design',
    batch: true,
  },
  {
    id: 'lidarbc',
    name: 'LidarBC',
    cell: '1 m',
    data: 'Airborne LiDAR',
    access: 'download',
    datum: 'CGVD2013',
    use: 'design',
    batch: false,
  },
  {
    id: 'gem15',
    name: 'Google GEM-15',
    cell: '15 m',
    data: 'Satellite stereo and machine learning',
    access: 'loads',
    datum: 'EGM2008',
    use: 'screening',
    batch: false,
    experimental: true,
  },
  {
    id: 'cded',
    name: 'BC CDED',
    cell: 'about 14 × 23 m',
    data: 'TRIM air-photo survey',
    access: 'download',
    datum: 'CGVD28',
    use: 'screening',
    batch: false,
  },
]

export const demSource = (id: DemSourceId) => DEM_SOURCES.find((s) => s.id === id)!

export const ACCESS_LABEL: Record<DemSourceInfo['access'], string> = {
  loads: 'Loads directly',
  download: 'Download, then load',
}
export const USE_LABEL: Record<DemSourceInfo['use'], string> = {
  design: 'Design and quantities',
  screening: 'Route screening',
}

/** A share of the area at or above this counts as covering it. */
export const DEM_FULL_SHARE = 0.95
/** Below this a source is taken as having nothing here. */
export const DEM_MIN_SHARE = 0.02
/**
 * 1 m LiDAR over at least this share is still preferred to full 15 m terrain: the road usually runs
 * where the survey does, and its gaps stay missing rather than filled. A stated screen.
 */
export const DEM_PARTIAL_LIDAR_SHARE = 0.5

/** What a source's check found for the area. */
export type DemAvailability =
  | { state: 'checking' }
  /** Share of the area with elevations (`how` says what it was measured from). */
  | { state: 'measured'; share: number; how: string }
  /** LidarBC: tiles listed under the area (footprints, not coverage), and how many look empty here. */
  | { state: 'listed'; files: number; likelyEmpty: number }
  | { state: 'none'; reason: string }
  /** Cannot be checked from the page; may hold terrain here. */
  | { state: 'unchecked'; reason: string }
  | { state: 'failed'; reason: string }
  /** Does not take this kind of area (several blocks at once). */
  | { state: 'unavailable'; reason: string }
  /** The area is larger than this source reads at once. */
  | { state: 'too-large'; reason: string }

export type DemAvailabilities = Record<DemSourceId, DemAvailability>

/**
 * How much of the area a source holds: a share, `null` where it may hold terrain but the share is not
 * known, `undefined` while it is being checked.
 */
export function availableShare(a: DemAvailability): number | null | undefined {
  switch (a.state) {
    case 'checking':
      return undefined
    case 'measured':
      return a.share
    case 'listed':
      return a.files > a.likelyEmpty ? null : 0
    case 'unchecked':
      return null
    default:
      return 0
  }
}

export interface DemRecommendation {
  /** The best source for the area, or `null` when none has terrain here (or while checks run). */
  id: DemSourceId | null
  /** Still waiting for a check that could change the answer. */
  waiting: boolean
  /** One sentence on why, in the reader's terms. */
  reason: string
}

const percent = (share: number) => `${share >= 0.995 ? 100 : share < 0.01 ? '<1' : Math.round(share * 100)}%`

/** The best source for the area from what the checks found so far. */
export function recommendDemSource(found: DemAvailabilities): DemRecommendation {
  const hrdem = availableShare(found.hrdem),
    lidarbc = availableShare(found.lidarbc),
    gem = availableShare(found.gem15),
    cded = availableShare(found.cded)
  const waiting = (): DemRecommendation => ({
    id: null,
    waiting: true,
    reason: 'Checking which sources hold terrain under this area…',
  })
  if ((['lidarbc', 'gem15', 'cded'] as const).every((id) => found[id].state === 'unavailable'))
    return {
      id: 'hrdem',
      waiting: false,
      reason: 'NRCan is the one source that downloads separate boxes for several blocks and roads.',
    }
  if (hrdem === undefined) return waiting()
  if (hrdem !== null && hrdem >= DEM_FULL_SHARE)
    return {
      id: 'hrdem',
      waiting: false,
      reason: `1 m airborne LiDAR over about ${percent(hrdem)} of the area, read straight into the project.`,
    }
  if (lidarbc === undefined) return waiting()
  if (found.lidarbc.state === 'listed' && lidarbc === null)
    return {
      id: 'lidarbc',
      waiting: false,
      reason: `LidarBC lists ${found.lidarbc.files} bare-earth ${found.lidarbc.files === 1 ? 'tile' : 'tiles'} here${
        hrdem ? `, where NRCan's survey outlines hold about ${percent(hrdem)}` : ", where NRCan's mosaic has none"
      }. Download them, then load.`,
    }
  if (hrdem !== null && hrdem >= DEM_PARTIAL_LIDAR_SHARE)
    return {
      id: 'hrdem',
      waiting: false,
      reason: `1 m airborne LiDAR over about ${percent(hrdem)} of the area; the rest stays missing.`,
    }
  if (gem === undefined) return waiting()
  if (gem !== null && gem >= DEM_MIN_SHARE)
    return {
      id: 'gem15',
      waiting: false,
      reason: `No 1 m LiDAR covers this area${hrdem && hrdem >= DEM_MIN_SHARE ? ` (NRCan: about ${percent(hrdem)})` : ''}. GEM-15's 15 m terrain holds about ${percent(gem)}: good for screening routes, not for quantities.`,
    }
  if (hrdem !== null && hrdem >= DEM_MIN_SHARE)
    return {
      id: 'hrdem',
      waiting: false,
      reason: `1 m airborne LiDAR over about ${percent(hrdem)} of the area, the most any source holds here.`,
    }
  // GEM-15 covers nearly all land: where it was read and holds nothing, this is water, snow or ice,
  // and CDED, which cannot be checked, is not called best.
  if (cded === null && found.gem15.state !== 'none' && found.gem15.state !== 'measured')
    return {
      id: 'cded',
      waiting: false,
      reason: "Only BC's CDED may hold terrain here: download it, then load. Coarse, and checked only on loading.",
    }
  return {
    id: null,
    waiting: false,
    reason: 'No source publishes terrain under this area (water, or outside their coverage). Keep the current terrain.',
  }
}

export type AvailabilityTone = 'success' | 'warning' | 'neutral' | 'info'

/** The short word shown beside a source, and its tone. */
export function availabilityLabel(a: DemAvailability): { text: string; tone: AvailabilityTone } {
  switch (a.state) {
    case 'checking':
      return { text: 'Checking…', tone: 'neutral' }
    case 'measured':
      return a.share >= DEM_FULL_SHARE
        ? { text: `Covers ${percent(a.share)}`, tone: 'success' }
        : a.share >= DEM_MIN_SHARE
          ? { text: `Partial · ${percent(a.share)}`, tone: 'warning' }
          : { text: 'Not here', tone: 'neutral' }
    case 'listed':
      return a.files > a.likelyEmpty
        ? { text: `${a.files} ${a.files === 1 ? 'tile' : 'tiles'} listed`, tone: 'info' }
        : { text: 'Tiles look empty here', tone: 'warning' }
    case 'none':
      return { text: 'Not here', tone: 'neutral' }
    case 'unchecked':
      return { text: 'Not checked', tone: 'neutral' }
    case 'failed':
      return { text: 'Check failed', tone: 'warning' }
    case 'unavailable':
      return { text: 'One area at a time', tone: 'neutral' }
    case 'too-large':
      return { text: 'Area too large', tone: 'warning' }
  }
}

/** A rough box round British Columbia: LidarBC and CDED publish nothing outside it. */
export const BC_BOUNDS = { west: -139.1, south: 48.2, east: -114.0, north: 60.05 } as const

/** Whether any of `ring` (lon/lat) falls inside `BC_BOUNDS`. */
export function touchesBc(ring: readonly [number, number][]): boolean {
  const lons = ring.map((c) => c[0]),
    lats = ring.map((c) => c[1])
  return (
    Math.max(...lons) >= BC_BOUNDS.west &&
    Math.min(...lons) <= BC_BOUNDS.east &&
    Math.max(...lats) >= BC_BOUNDS.south &&
    Math.min(...lats) <= BC_BOUNDS.north
  )
}

/** CDED's answer, without a network: BC publishes it province-wide, but its files cannot be read to check. */
export function cdedAvailability(ring: readonly [number, number][] | null): DemAvailability {
  if (!ring) return { state: 'unavailable', reason: 'CDED loads one area at a time.' }
  return touchesBc(ring)
    ? {
        state: 'unchecked',
        reason: 'BC publishes CDED for the province; its files send no CORS headers, so the page cannot check them.',
      }
    : { state: 'none', reason: "BC's CDED covers British Columbia only." }
}
