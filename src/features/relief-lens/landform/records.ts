/**
 * Open public records near a point, for someone wondering what a bump or hollow in the ground is:
 * mapped roads, mine permits, mineral occurrences and logging from the BC Geographic Warehouse.
 * They say what else is on file nearby, never what the feature is.
 *
 * Archaeological sites are left out on purpose and must stay out: in British Columbia their
 * locations are restricted by law. No field naming a person or company is asked for either.
 *
 * Each source is read on its own with its own time limit, so one that is down or slow leaves the
 * others standing. `fetch` is passed in: no DOM access, so the phone app can use it.
 */
import {
  albers,
  compassSide,
  distanceToSubject,
  gridBearing,
  planarBounds,
  prepareSubject,
  type CompassSide,
  type Planar,
} from '@/lib/forestry/routeCard/geometry'
import { runRead, type RouteCardRead } from '@/lib/forestry/routeCard/query'

export type LandformRecordSourceId = 'roads' | 'mine-permits' | 'minfile' | 'cutblocks'

export interface LandformRecordSource {
  id: LandformRecordSourceId
  label: string
  /** How far from the point it is searched, metres. */
  reachMeters: number
  /** What the records are and are not, in a sentence. */
  note: string
  credit: string
  page: string
}

export interface LandformRecord {
  title: string
  detail: string | null
  /** When the record is from, worded for reading ("Issued 2019-05-02"); null when the source gives none. */
  dated: string | null
  /** Metres from the point; 0 when it lies on the record. */
  distanceMeters: number
  /** Which way it lies; only for records that are a single place. */
  side: CompassSide | null
  url: string | null
}

export type LandformRecordRead =
  | {
      status: 'ready'
      source: LandformRecordSource
      records: LandformRecord[]
      /** Nearby records not listed: the list is the nearest few. */
      more: number
    }
  | { status: 'failed'; source: LandformRecordSource; reason: 'timeout' | 'error' }

type Props = Record<string, unknown>
type Words = Pick<LandformRecord, 'title' | 'detail' | 'dated'> & { url?: string | null; sortDate?: string }

interface SourceRead extends LandformRecordSource {
  typeName: string
  geometryField: string
  fields: string[]
  maxFeatures: number
  /** A record's words; null for one with nothing to say. */
  words: (props: Props) => Words | null
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '')
/** "2015-03-01Z" is 2015-03-01. */
const day = (value: unknown) => /^\d{4}-\d{2}-\d{2}/.exec(text(value))?.[0] ?? ''
const joined = (...parts: string[]) => parts.filter(Boolean).join(' · ') || null
/** Names come in capitals; words of the layer's own do too. */
const sentence = (value: string) => (value ? value[0].toUpperCase() + value.slice(1).toLowerCase() : '')

const SOURCES: readonly SourceRead[] = [
  {
    id: 'roads',
    label: 'Mapped roads',
    reachMeters: 100,
    note: 'Old and overgrown roads are often not mapped.',
    credit: 'Digital Road Atlas, Province of British Columbia (Access Only)',
    page: 'https://catalogue.data.gov.bc.ca/dataset/digital-road-atlas-dra-master-partially-attributed-roads',
    typeName: 'WHSE_BASEMAPPING.DRA_DGTL_ROAD_ATLAS_MPAR_SP',
    geometryField: 'GEOMETRY',
    fields: ['ROAD_NAME_FULL', 'ROAD_CLASS', 'ROAD_SURFACE', 'DATA_CAPTURE_DATE'],
    maxFeatures: 60,
    words: (props) => {
      const kind = text(props.ROAD_CLASS).toLowerCase(),
        surface = text(props.ROAD_SURFACE).toLowerCase()
      const unnamed = kind === 'trail' ? 'Unnamed trail' : `Unnamed ${/^(|un.*)$/.test(kind) ? '' : `${kind} `}road`
      return {
        title: text(props.ROAD_NAME_FULL) || unnamed,
        detail: joined(sentence(kind), surface === 'unknown' ? '' : surface),
        dated: day(props.DATA_CAPTURE_DATE) && `Mapped ${day(props.DATA_CAPTURE_DATE)}`,
      }
    },
  },
  {
    id: 'mine-permits',
    label: 'Mine, pit and quarry permits',
    reachMeters: 250,
    note: 'A permit’s area, not the ground disturbed: work may not have started or may be reclaimed.',
    credit:
      'Notice of Work permitted mine areas (regional mines), Province of British Columbia. Contains information licensed under the Open Government Licence – British Columbia',
    page: 'https://catalogue.data.gov.bc.ca/dataset/notice-of-work-now-permitted-mine-areas-regional-mine-public',
    typeName: 'WHSE_MINERAL_TENURE.HSP_NOTICE_OF_WORK_PA_POLY_SV',
    geometryField: 'SHAPE',
    fields: [
      'MINE_NUMBER',
      'PERMIT_NO',
      'PERMIT_STATUS_CODE_DESC',
      'NOW_APPLICATION_TYPE_DESC',
      'AMENDMENT_ISSUE_DATE',
    ],
    maxFeatures: 40,
    words: (props) => {
      const kind = text(props.NOW_APPLICATION_TYPE_DESC),
        permit = text(props.PERMIT_NO),
        issued = day(props.AMENDMENT_ISSUE_DATE),
        status = text(props.PERMIT_STATUS_CODE_DESC)
      if (!permit && !kind) return null
      return {
        title: joined(kind || 'Mine permit', permit)!,
        detail: joined(status && `Permit ${status.toLowerCase()}`),
        dated: issued && `Issued ${issued}`,
        sortDate: issued,
      }
    },
  },
  {
    id: 'minfile',
    label: 'Mines and minerals (MINFILE)',
    reachMeters: 1500,
    note: 'Some positions are only good to a few hundred metres.',
    credit: 'MINFILE mineral occurrences, BC Geological Survey, Province of British Columbia (Access Only)',
    page: 'https://catalogue.data.gov.bc.ca/dataset/minfile-mineral-occurrence-database',
    typeName: 'WHSE_MINERAL_TENURE.MINFIL_MINERAL_FILE',
    geometryField: 'SHAPE',
    fields: [
      'MINFILE_NUMBER',
      'MINFILE_NAME1',
      'STATUS_DESCRIPTION',
      'COMMODITY_DESCRIPTION1',
      'DEPOSIT_TYPE_DESCRIPTION1',
      'MINFILE_SUMMARY_URL',
    ],
    maxFeatures: 40,
    words: (props) => {
      const url = text(props.MINFILE_SUMMARY_URL)
      return {
        title: joined(text(props.MINFILE_NAME1) || 'Unnamed occurrence', text(props.MINFILE_NUMBER))!,
        detail: joined(
          text(props.STATUS_DESCRIPTION),
          text(props.COMMODITY_DESCRIPTION1).toLowerCase(),
          text(props.DEPOSIT_TYPE_DESCRIPTION1),
        ),
        dated: null,
        // Only a web address goes in a link.
        url: /^https?:\/\//.test(url) ? url.replace(/^http:/, 'https:') : null,
      }
    },
  },
  {
    id: 'cutblocks',
    label: 'Logging (cutblocks)',
    reachMeters: 50,
    note: 'Harvested areas from forest records and satellite change; older logging is often missing.',
    credit: 'Harvested areas (consolidated cutblocks), Province of British Columbia (Access Only)',
    page: 'https://catalogue.data.gov.bc.ca/dataset/harvested-areas-of-bc-consolidated-cutblocks-',
    typeName: 'WHSE_FOREST_VEGETATION.VEG_CONSOLIDATED_CUT_BLOCKS_SP',
    geometryField: 'SHAPE',
    fields: ['HARVEST_START_YEAR_CALENDAR', 'DATA_SOURCE', 'DATA_SOURCE_DATE', 'AREA_HA', 'PERCENT_CLEARCUT'],
    maxFeatures: 40,
    words: (props) => {
      const year = Number(props.HARVEST_START_YEAR_CALENDAR),
        area = Number(props.AREA_HA),
        from = text(props.DATA_SOURCE)
      return {
        title: year ? `Cutblock harvested from ${year}` : 'Cutblock, harvest year not given',
        detail: joined(area > 0 ? `${area.toFixed(area < 10 ? 1 : 0)} ha` : '', from && `from ${from}`),
        dated: day(props.DATA_SOURCE_DATE) && `Source dated ${day(props.DATA_SOURCE_DATE)}`,
        sortDate: year ? String(year) : '',
      }
    },
  },
]

const described = ({ id, label, reachMeters, note, credit, page }: SourceRead): LandformRecordSource => ({
  id,
  label,
  reachMeters,
  note,
  credit,
  page,
})

/** The sources, in the order they are listed. */
export const LANDFORM_RECORD_SOURCES: readonly LandformRecordSource[] = SOURCES.map(described)

/** Whether the records reach a place at all: they are British Columbia's, so roughly inside its box. */
export const landformRecordsCover = ([lng, lat]: readonly [number, number]) =>
  lng > -139.1 && lng < -114 && lat > 48.2 && lat < 60.05

class Timeout extends Error {}

/** Runs a read that is dropped after a while, or when the caller gives up. */
async function limited<T>(run: (signal: AbortSignal) => Promise<T>, ms: number, outer?: AbortSignal): Promise<T> {
  const controller = new AbortController()
  const stop = () => controller.abort()
  if (outer?.aborted) stop()
  outer?.addEventListener('abort', stop)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    // Raced as well as aborted: a fetch that ignores its signal must not hold the list up.
    return await Promise.race([
      run(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Timeout('The service took too long.'))
          controller.abort()
        }, ms)
      }),
    ])
  } finally {
    clearTimeout(timer)
    outer?.removeEventListener('abort', stop)
  }
}

async function readSource(
  source: SourceRead,
  point: Planar,
  fetcher: typeof fetch,
  timeoutMs: number,
  listed: number,
  signal?: AbortSignal,
): Promise<LandformRecordRead> {
  const read: RouteCardRead = {
    key: source.id,
    source: {
      kind: 'wfs',
      typeName: source.typeName,
      geometryField: source.geometryField,
      fields: source.fields,
    },
    fields: source.fields,
    reachMeters: source.reachMeters,
    maxFeatures: source.maxFeatures,
    rows: [],
  }
  try {
    const { features } = await limited((inner) => runRead(read, planarBounds(point), fetcher, inner), timeoutMs, signal)
    const subject = prepareSubject(point)
    // One road comes in many pieces and one permit in many amendments: a title is listed once, at
    // its nearest, with its latest date.
    const byTitle = new Map<string, LandformRecord & { sortDate: string }>()
    for (const { props, shape } of features) {
      const distanceMeters = distanceToSubject(subject, shape, source.reachMeters)
      const words = Number.isFinite(distanceMeters) ? source.words(props) : null
      if (!words) continue
      const single = shape.kind === 'point' && shape.points.length === 1
      const record = {
        title: words.title,
        detail: words.detail,
        dated: words.dated || null,
        url: words.url ?? null,
        sortDate: words.sortDate ?? '',
        distanceMeters,
        side: single && distanceMeters > 0 ? compassSide(gridBearing(subject.centroid, shape.points[0])) : null,
      }
      const same = byTitle.get(record.title)
      if (!same) byTitle.set(record.title, record)
      else {
        const [latest, nearest] = [
          record.sortDate > same.sortDate ? record : same,
          record.distanceMeters < same.distanceMeters ? record : same,
        ]
        byTitle.set(record.title, { ...latest, distanceMeters: nearest.distanceMeters, side: nearest.side })
      }
    }
    const all = [...byTitle.values()].sort(
      (a, b) => a.distanceMeters - b.distanceMeters || b.sortDate.localeCompare(a.sortDate),
    )
    return {
      status: 'ready',
      source: described(source),
      records: all.slice(0, listed).map(({ sortDate: _, ...record }) => record),
      more: Math.max(0, all.length - listed),
    }
  } catch (error) {
    // The caller moving on is not a failure to show.
    if (signal?.aborted) throw error
    return { status: 'failed', source: described(source), reason: error instanceof Timeout ? 'timeout' : 'error' }
  }
}

export interface LandformRecordOptions {
  fetch: typeof fetch
  signal?: AbortSignal
  /** Longest wait for any one source (default 12 s). */
  timeoutMs?: number
  /** Most records listed per source (default 3). */
  listed?: number
  /** Called as each source answers, so the list can fill in. */
  onRead?: (read: LandformRecordRead) => void
}

/**
 * The records near a point, one entry per source in a fixed order. Rejects only when `signal` is
 * aborted. Empty outside British Columbia, where none of the sources reach (`landformRecordsCover`).
 */
export async function readLandformRecords(
  lngLat: readonly [lng: number, lat: number],
  options: LandformRecordOptions,
): Promise<LandformRecordRead[]> {
  if (!landformRecordsCover(lngLat)) return []
  const point: Planar = { kind: 'point', points: [albers(...lngLat)] }
  return Promise.all(
    SOURCES.map(async (source) => {
      const read = await readSource(
        source,
        point,
        options.fetch,
        options.timeoutMs ?? 12_000,
        options.listed ?? 3,
        options.signal,
      )
      if (!options.signal?.aborted) options.onRead?.(read)
      return read
    }),
  )
}
