/**
 * A creek study: its reaches, daily flows, drillholes, mapped rock and surveys, read from CSV and JSON files named as
 * goldflow names them (docs/goldflow.md lists them). Only `network.csv` is needed. Free of DOM access and network.
 */
import proj4 from 'proj4'
import { epsgCode, LOCAL_PLANE_DEFINITION, projectedCrsDefinition } from '@/lib/geo/projectedCrs'
import { median } from '@/lib/median'
import { parseCsvRecords } from '@/lib/parseCsv'
import type { HoleData, Interval, Site } from '@/lib/drillholes/sites'
import { valueAt } from '@/lib/drillholes/spread'
import type { StoneClass } from './storage'
import { madeUpDays, madeUpEvidence, madeUpHoles, madeUpReaches, madeUpSurvey, madeUpTemperatures } from './creek'
import { EVIDENCE_FILES, readEvidence, type Evidence } from './evidence'
import { buildNetwork, CreekError, type Network, type Reach } from './network'
import type { TemperatureRecord } from './temperature'
import type { Flow } from './water'

export interface DailyFlow {
  /** YYYY-MM-DD. */
  date: string
  /** Daily mean, m³/s. */
  discharge: number
  /** The agency's own estimate, not a measurement. */
  estimated: boolean
}

export interface StudyHole extends HoleData {
  site: Site
  x: number
  y: number
  elevation: number
  /** Metres down the hole to rock, where the record says. */
  rock: number | null
  /** Drilled nearly level from a tunnel, so it says nothing of what lies under the creek. */
  level: boolean
}

export interface SurveyPoint {
  x: number
  y: number
  value: number
}
export interface Survey {
  id: string
  label: string
  unit: string
  points: SurveyPoint[]
}

/** An assessment report filed for ground near the creek. */
export interface FiledReport {
  id: string
  year: number | null
  property: string
  work: string
  title: string
  x: number
  y: number
}

/** A place someone stood and looked at rock. */
export interface FieldStation {
  id: string
  exposure: string
  metasediment: boolean
  veining: boolean
  x: number
  y: number
}

/** Days to run, taken from the record. */
export interface Season {
  id: string
  label: string
  days: DailyFlow[]
  /** For several years one after another: the day (from 0) each begins. What lies between them is left out. */
  starts?: number[]
}

/** A choice of stone sizes: a median for each reach and, where it was described, the mix. */
export interface StoneProfile {
  id: string
  label: string
  stone: number[]
  mix?: StoneClass[][]
}

/** Water worked out elsewhere, in files of its own that are read when it is chosen. */
export interface WaterTable {
  id: string
  label: string
  files: string[]
  /** True to work out the flows it lacks from those it has (`flowBetween`). */
  fills?: true
}

export interface Study {
  id: StudyId
  name: string
  /** False for a creek drawn on a plain sheet: it is nowhere in particular. */
  located: boolean
  /** Its map projection's EPSG code, or null for that plain sheet. */
  epsg: number | null
  network: Network
  /** Study metres to longitude and latitude. */
  toLonLat: (x: number, y: number) => [number, number]
  fromLonLat: (lon: number, lat: number) => [number, number]
  scenarios: { id: string; label: string; discharge: number }[]
  /** Reaches the steady runs let grains go from, or null for every headwater. */
  sources: number[] | null
  /** Grains in a run. */
  count: number
  duration: number
  releaseWindow: number
  seasons: Season[]
  waters: WaterTable[]
  /** How warm the water was by the day of the year, where someone measured it. */
  temperatures: TemperatureRecord | null
  stones: StoneProfile[]
  holes: StudyHole[]
  formations: GeoJSON.FeatureCollection | null
  faults: GeoJSON.FeatureCollection | null
  surveys: Survey[]
  reports: FiledReport[]
  stations: FieldStation[]
  evidence: Evidence[]
  gauge: { name: string; x: number; y: number } | null
}
export type StudyId = 'example' | 'wingdam' | 'own' | 'terrain'

/** Reads a file of the study by its name, or null where the study has none. */
export type ReadFile = (name: string) => Promise<string | null>

const numberOf = (text: string | undefined) => (text === undefined || text.trim() === '' ? NaN : Number(text))
const orNull = (value: number) => (Number.isFinite(value) ? value : null)

/** Between a study's metres and the map. Without a projection the creek is laid on a plain sheet. */
export function lonLatFrom(crs: string | null): Pick<Study, 'located' | 'epsg' | 'toLonLat' | 'fromLonLat'> {
  const code = crs === null ? null : epsgCode(crs)
  const definition = code === null ? null : projectedCrsDefinition(code)
  if (crs !== null && !definition)
    throw new CreekError(`The study's coordinate system, ${crs}, is not one this page knows.`)
  const convert = proj4(definition ?? LOCAL_PLANE_DEFINITION, 'EPSG:4326')
  return {
    located: definition !== null,
    epsg: definition === null ? null : code,
    toLonLat: (x, y) => convert.forward([x, y]) as [number, number],
    fromLonLat: (lon, lat) => convert.inverse([lon, lat]) as [number, number],
  }
}

export function readReaches(text: string): Reach[] {
  const rows = parseCsvRecords(text)
  if (rows.length && !('x0' in rows[0] && 'downstream' in rows[0]))
    throw new CreekError('network.csv has no x0 or downstream column.')
  return rows.map((row) => {
    const [x0, y0, x1, y1] = [row.x0, row.y0, row.x1, row.y1].map(numberOf)
    return {
      x0,
      y0,
      x1,
      y1,
      length: Math.hypot(x1 - x0, y1 - y0),
      downstream: numberOf(row.downstream),
      slope: numberOf(row.slope),
      width: numberOf(row.width_m),
      manning: numberOf(row.manning_n),
      share: numberOf(row.discharge_fraction),
      trap: numberOf(row.trap) || 0,
      z0: orNull(numberOf(row.smoothed_z0_m)),
      z1: orNull(numberOf(row.smoothed_z1_m)),
    }
  })
}

export function readDays(text: string): DailyFlow[] {
  return parseCsvRecords(text)
    .map((row) => ({ date: row.date, discharge: numberOf(row.q_m3_s), estimated: !!row.flag?.trim() }))
    .filter(({ date, discharge }) => /^\d{4}-\d\d-\d\d$/.test(date) && discharge >= 0)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
}

/** A logger's daily means, from a file with `observed_date` (or `date`) and `mean_c`. Null for any other file. */
export function readTemperatures(text: string | null, label?: string): TemperatureRecord | null {
  const days = (text ? parseCsvRecords(text) : [])
    .map((row) => ({ date: row.observed_date ?? row.date ?? '', celsius: numberOf(row.mean_c) }))
    .filter(({ date, celsius }) => /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(celsius))
  if (!days.length) return null
  return {
    label: label ?? `measured ${days[0].date} to ${days.at(-1)!.date}`,
    byDay: new Map(days.map(({ date, celsius }) => [date.slice(5), celsius])),
  }
}

const DAY_MS = 86400000
const LEAST_DAYS = 10
const MOST_DAYS = 60

/** Unbroken runs of days in a record, the one with the highest flow first. A long one is cut to the days round its peak. */
export function seasonsOf(days: readonly DailyFlow[]): Season[] {
  const runs: DailyFlow[][] = []
  for (const day of days) {
    const last = runs.at(-1)?.at(-1)
    if (last && Date.parse(day.date) - Date.parse(last.date) === DAY_MS) runs.at(-1)!.push(day)
    else runs.push([day])
  }
  const peakOf = (run: readonly DailyFlow[]) => run.reduce((most, { discharge }) => Math.max(most, discharge), 0)
  return runs
    .filter((run) => run.length >= LEAST_DAYS)
    .sort((a, b) => peakOf(b) - peakOf(a))
    .slice(0, MOST_YEARS)
    .map((run) => {
      const peak = run.findIndex(({ discharge }) => discharge === peakOf(run))
      const from = Math.max(0, Math.min(peak - MOST_DAYS / 2, run.length - MOST_DAYS))
      const cut = run.slice(from, from + MOST_DAYS)
      return { id: cut[0].date, label: `${cut[0].date} to ${cut.at(-1)!.date}`, days: cut }
    })
}

/** The id of the years in order, and of the water that covers them. */
const YEARS = 'years'
const MOST_YEARS = 6

/** Several seasons one after another, oldest first. */
function inOrder(seasons: readonly Season[], label: string): Season[] {
  if (seasons.length < 2) return []
  const sorted = [...seasons].sort((a, b) => (a.days[0].date < b.days[0].date ? -1 : 1))
  const starts: number[] = []
  const days: DailyFlow[] = []
  for (const season of sorted) {
    starts.push(days.length)
    days.push(...season.days)
  }
  return [{ id: YEARS, label, days, starts }]
}

/** Rock groups of the drillhole explorer, from the words of a log. The first that fits. */
const WORDS: [RegExp, number][] = [
  [/vein/, 7],
  [/gouge|fracture|fault|breccia|deformed|shear|contact/, 6],
  [/phyllite|quartzite|pelite|schist|slate|gneiss|marble/, 5],
  [/granit|diorit|gabbro|intrusi|porphyr/, 4],
  [/basalt|andesit|rhyolit|greenstone|volcanic|tuff/, 3],
  [/argillite|arkose|sandstone|siltstone|mudstone|shale|limestone|conglomerate/, 2],
  [/clay|silt|mud|sand|gravel|till|diamict|fill|soil|boulder|cobble|overburden|casing|organic/, 0],
]
export const rockGroupOf = (unit: string) => WORDS.find(([words]) => words.test(unit.toLowerCase()))?.[1] ?? 1

/** What a logged stretch is to someone looking for an old channel. */
export const MATERIALS = [
  { id: 'fines', label: 'Clay, silt or fill', color: '#b08968' },
  { id: 'sand', label: 'Sand', color: '#e9c46a' },
  { id: 'gravel', label: 'Gravel or boulders', color: '#2a9d8f' },
  { id: 'rock', label: 'Rock', color: '#6d597a' },
  { id: 'unclear', label: 'Not clear', color: '#94a3b8' },
] as const
export function materialOf(unit: string): (typeof MATERIALS)[number]['id'] {
  const group = rockGroupOf(unit)
  if (group >= 2 || /bedrock/i.test(unit)) return 'rock'
  if (/gravel|cobble|boulder/i.test(unit)) return 'gravel'
  if (/sand/i.test(unit)) return 'sand'
  return group === 0 ? 'fines' : 'unclear'
}

const NO_SITE = { view: 'holes', localAzimuth: false, bends: false, files: 0, hasAssay: false } as const
const LEVEL_DIP = -30

export function readHoles(
  logs: string,
  collars: string | null,
  toLonLat: Study['toLonLat'],
  property: string,
): StudyHole[] {
  const about = new Map((collars ? parseCsvRecords(collars) : []).map((row) => [row.id, row]))
  const holes = new Map<string, StudyHole>()
  for (const row of parseCsvRecords(logs)) {
    const [x, y, elevation, depth, dip, azimuth, from, to] = [
      row.x,
      row.y,
      row.elevation_m,
      row.depth_m,
      row.dip_deg,
      row.azimuth_deg,
      row.top_m,
      row.bottom_m,
    ].map(numberOf)
    if (!row.id || !Number.isFinite(x) || !Number.isFinite(y)) continue
    let hole = holes.get(row.id)
    if (!hole) {
      const [lon, lat] = toLonLat(x, y)
      const collar = about.get(row.id)
      const level = dip > LEVEL_DIP
      hole = {
        x,
        y,
        elevation,
        level,
        rock: collar ? orNull(numberOf(collar.reported_contact_m)) : null,
        log: [],
        assays: [],
        site: {
          ...NO_SITE,
          id: row.id,
          name: row.id,
          property,
          lon,
          lat,
          year: null,
          length: orNull(depth),
          report: collar?.source ?? '',
          hasLog: true,
          azimuth: orNull(azimuth),
          dip: orNull(dip),
          elevation: orNull(elevation),
          underground: level,
        },
      }
      holes.set(row.id, hole)
    }
    if (from >= 0 && to > from) hole.log.push({ from, to, group: rockGroupOf(row.lithology), unit: row.lithology })
  }
  const found = [...holes.values()]
  for (const hole of found) {
    hole.log.sort((a, b) => a.from - b.from)
    // Without a reported contact, the first rock in the log is one.
    if (!about.size) hole.rock = hole.log.find(({ unit }) => materialOf(unit) === 'rock')?.from ?? null
  }
  return found
}

export function readSurvey(text: string): SurveyPoint[] {
  return parseCsvRecords(text)
    .map((row) => ({ x: numberOf(row.x), y: numberOf(row.y), value: numberOf(row.value) }))
    .filter(({ x, y, value }) => [x, y, value].every(Number.isFinite))
}

const hasPlace = ({ x, y }: { x: number; y: number }) => Number.isFinite(x) && Number.isFinite(y)

export function readReports(text: string): FiledReport[] {
  return parseCsvRecords(text)
    .map((row) => ({
      id: row.ARIS_NUMBER,
      year: orNull(numberOf(row.REPORT_YEAR)),
      property: row.PROPERTY_NAME ?? '',
      work: row.GENERAL_WORK_TYPES ?? '',
      title: row.ASSESSMENT_REPORT_TITLE ?? '',
      x: numberOf(row.UTM_EASTING_NAD83),
      y: numberOf(row.UTM_NORTHING_NAD83),
    }))
    .filter((report) => report.id && hasPlace(report))
}

export function readStations(text: string): FieldStation[] {
  const yes = (value: string | undefined) => value?.toLowerCase() === 'true'
  return parseCsvRecords(text)
    .map((row) => ({
      id: row.stat_num,
      exposure: row.exposure ?? '',
      metasediment: yes(row.metasediments_reported),
      veining: yes(row.quartz_veining_reported),
      x: numberOf(row.x),
      y: numberOf(row.y),
    }))
    .filter((station) => station.id && hasPlace(station))
}

/** Water for each discharge in a solver's table, by reach. Null where a reach is missing from one. */
export function readWaterTable(text: string, reaches: number): Map<number, Flow> {
  const flows = new Map<number, Flow>()
  const found = new Map<number, Set<number>>()
  for (const row of parseCsvRecords(text)) {
    const discharge = numberOf(row.discharge_m3_s)
    const reach = numberOf(row.reach)
    if (!(discharge >= 0) || !(reach >= 0 && reach < reaches)) continue
    let flow = flows.get(discharge)
    if (!flow) {
      flow = {
        discharge,
        depth: new Float64Array(reaches),
        speed: new Float64Array(reaches),
        shear: new Float64Array(reaches),
      }
      flows.set(discharge, flow)
      found.set(discharge, new Set())
    }
    found.get(discharge)!.add(reach)
    flow.depth[reach] = numberOf(row.depth_m) || 0
    flow.speed[reach] = numberOf(row.velocity_m_s) || 0
    flow.shear[reach] = numberOf(row.shear_pa) || 0
  }
  for (const [discharge, seen] of found)
    if (seen.size !== reaches)
      throw new CreekError(`The water table covers ${seen.size} of ${reaches} reaches at ${discharge} m³/s.`)
  return flows
}

type Collection = GeoJSON.FeatureCollection & { crs?: unknown }
function readFeatures(text: string | null, toLonLat: Study['toLonLat']): GeoJSON.FeatureCollection | null {
  if (!text) return null
  const read = JSON.parse(text) as Collection
  if (!Array.isArray(read.features)) return null
  const move = (at: unknown): unknown =>
    Array.isArray(at) && typeof at[0] === 'number' ? toLonLat(at[0], at[1] as number) : (at as unknown[]).map(move)
  return {
    type: 'FeatureCollection',
    features: read.features.flatMap(({ geometry, properties }, id) =>
      geometry && 'coordinates' in geometry
        ? [
            {
              type: 'Feature' as const,
              id,
              properties: { ...properties, id },
              geometry: { ...geometry, coordinates: move(geometry.coordinates) } as GeoJSON.Geometry,
            },
          ]
        : [],
    ),
  }
}

const quantile = (sorted: readonly number[], share: number) => {
  const at = share * (sorted.length - 1)
  const low = Math.floor(at)
  return sorted[low] + ((sorted[low + 1] ?? sorted[low]) - sorted[low]) * (at - low)
}

/** Low, usual, high and highest flows of a record, or four round ones without it. */
export function scenariosOf(days: readonly DailyFlow[]): Study['scenarios'] {
  const sorted = days.map(({ discharge }) => discharge).sort((a, b) => a - b)
  const of = (id: string, label: string, discharge: number) => ({ id, label, discharge: Number(discharge.toFixed(2)) })
  if (!sorted.length)
    return [of('low', 'Low', 0.5), of('usual', 'Usual', 3), of('high', 'High', 10), of('flood', 'Flood', 30)]
  return [
    of('low', 'Low (10th percentile)', quantile(sorted, 0.1)),
    of('usual', 'Usual (median)', quantile(sorted, 0.5)),
    of('high', 'High (90th percentile)', quantile(sorted, 0.9)),
    of('flood', 'Highest day', sorted.at(-1)!),
  ]
}

const EVEN_STONE = 0.064
const PEBBLES = [0.002, 0.064] as const
const COBBLES = [0.064, 0.256] as const

function stonesFrom(profile: string | null, mix: string | null, reaches: number): StoneProfile[] {
  const even = { id: 'even', label: '64 mm everywhere', stone: new Array<number>(reaches).fill(EVEN_STONE) }
  if (!profile) return [even]
  const rows = parseCsvRecords(profile)
  const column = (id: string, label: string, name: string): StoneProfile[] => {
    const stone = rows.map((row) => numberOf(row[name]))
    return stone.length === reaches && stone.every((size) => size > 0) ? [{ id, label, stone }] : []
  }
  const profiles: StoneProfile[] = [
    ...column('coarse', 'Pebbles and cobbles', 'host_d50_m'),
    ...column('fines', 'With sand and silt', 'mineral_m'),
  ]
  const cards = mix ? parseCsvRecords(mix) : []
  const shareOf = (row: Record<string, string>, name: string) => numberOf(row[name]) || 0
  if (profiles.length && cards.length === reaches && 'coarse_pebble' in cards[0] && 'coarse_cobble' in cards[0]) {
    const coarse = cards.map((row, reach) => numberOf(row.host_d50_m) || profiles[0].stone[reach])
    profiles.push({
      id: 'mixed',
      label: 'Mixed stones at each stop',
      stone: coarse,
      mix: cards.map((row) => [
        { share: shareOf(row, 'coarse_pebble'), sizes: PEBBLES },
        { share: shareOf(row, 'coarse_cobble'), sizes: COBBLES },
      ]),
    })
    if ('mineral_fines' in cards[0] && 'mineral_pebble' in cards[0] && 'mineral_cobble' in cards[0]) {
      const blocked = cards.map((row): StoneClass[] => [
        { share: shareOf(row, 'mineral_fines'), sizes: null },
        { share: shareOf(row, 'mineral_pebble'), sizes: PEBBLES },
        { share: shareOf(row, 'mineral_cobble'), sizes: COBBLES },
      ])
      const all = cards.map((row, reach) => numberOf(row.mineral_m) || coarse[reach])
      profiles.push(
        { id: 'blocked', label: 'Mixed, sand and silt block gaps', stone: coarse, mix: blocked },
        { id: 'loose', label: 'Mixed, sand and silt also loosen it', stone: all, mix: blocked },
      )
    }
  }
  return profiles.length ? profiles : [even]
}

const WATERS: WaterTable[] = [
  { id: 'main', label: '2D water, main grid', files: ['hydro2d/fields.csv'] },
  { id: 'coarse', label: '2D water, coarser grid', files: ['hydro2d/coarse.csv'] },
  { id: 'fine', label: '2D water, finer grid', files: ['hydro2d/fine.csv'] },
  { id: 'cut', label: '2D water, bed cut 0.3 m', files: ['hydro2d/cut.csv'] },
  { id: '1938', label: '2D water, 1938 days', files: ['hydro2d/control1938.csv'] },
  {
    id: YEARS,
    label: '2D water, other days filled in',
    files: ['hydro2d/fields.csv', 'hydro2d/control1938.csv'],
    fills: true,
  },
]

const WINGDAM = {
  name: 'Lightning Creek at Wingdam',
  temperatures: 'logged in 2018, 7.8 km downstream',
  crs: 'EPSG:3157',
  scenarios: [
    { id: 'low', label: 'Low (10th percentile)', discharge: 0.51 },
    { id: 'usual', label: 'Usual (median)', discharge: 3.37 },
    { id: 'high', label: 'High (90th percentile)', discharge: 13.68 },
    { id: 'flood', label: 'Highest day on record', discharge: 49.3 },
  ],
  seasons: [
    { id: '1939', label: 'Spring 1939', from: '1939-04-27', to: '1939-05-31' },
    { id: '1938', label: 'Spring 1938', from: '1938-05-18', to: '1938-06-14' },
  ],
  /** Each with its year's highest day as the twentieth of thirty-five. */
  years: [
    { from: '1938-05-04', to: '1938-06-07' },
    { from: '1939-04-27', to: '1939-05-31' },
    { from: '1940-06-24', to: '1940-07-28' },
  ],
}

const TEMPERATURES = 'survey_update/temperature/daily.csv'

const SURVEYS = [
  { id: 'ground', label: 'Ground magnetics', unit: 'nT', file: 'derived/magnetic_profile.csv' },
  { id: 'air', label: 'Airborne magnetics', unit: 'nT', file: 'derived/aeromagnetic_2020.csv' },
  { id: 'drone', label: 'Drone magnetics', unit: 'nT', file: 'derived/uav_south.csv' },
]

/** Reads a study's own files. Its water tables wait until one is chosen. */
export async function readStudy(id: Exclude<StudyId, 'example'>, read: ReadFile): Promise<Study> {
  const [
    [reachText, dayText, logText, collarText, rockText],
    [faultText, gaugeText, stoneText, mixText, about],
    [reportText, stationText, loggerText, temperatureText],
    surveyTexts,
    evidenceTexts,
  ] = await Promise.all(
    [
      ['derived/network.csv', 'derived/daily.csv', 'derived/logs.csv', 'derived/collars.csv', 'derived/geology.json'],
      [
        'derived/faults.json',
        'derived/gauge.json',
        'bed_profiles.csv',
        'survey_update/gravel/site5_card.csv',
        'study.json',
      ],
      ['derived/assessment_index.csv', 'derived/field_stations_2023.csv', TEMPERATURES, 'temperature.csv'],
      SURVEYS.map(({ file }) => file),
      EVIDENCE_FILES,
    ].map((files) =>
      // Wingdam's name and map projection are known here, and where its temperatures are.
      Promise.all(
        files.map((file) =>
          id === 'wingdam' && (file === 'study.json' || file === 'temperature.csv') ? null : read(file),
        ),
      ),
    ),
  )
  if (!reachText) throw new CreekError('There is no network.csv: the creek’s reaches are the one file a study needs.')
  const known = id === 'wingdam' ? WINGDAM : null
  // Tables by reach belong to another creek's reaches, not to one drawn here.
  const drawn = id === 'terrain'
  const told = about ? (JSON.parse(about) as { name?: unknown; crs?: unknown }) : null
  const gauge = gaugeText
    ? (JSON.parse(gaugeText) as { name?: string; station?: string; crs?: string; x: number; y: number })
    : null
  const crs = known?.crs ?? (typeof told?.crs === 'string' ? told.crs : (gauge?.crs ?? null))
  const place = lonLatFrom(crs)
  const network = buildNetwork(readReaches(reachText))
  const days = dayText ? readDays(dayText) : []
  const name = known?.name ?? (typeof told?.name === 'string' && told.name ? told.name : 'Your creek')
  // A person's own files are already open, so looking for each table costs nothing.
  const waters = known
    ? WATERS
    : drawn
      ? []
      : (
          await Promise.all(
            WATERS.map(async (table) => ((await Promise.all(table.files.map(read))).some(Boolean) ? [table] : [])),
          )
        ).flat()
  const between = ({ from, to }: { from: string; to: string }) => days.filter(({ date }) => date >= from && date <= to)
  const seasons = (
    known
      ? known.seasons.map(({ id: key, label, ...dates }) => ({ id: key, label, days: between(dates) }))
      : seasonsOf(days)
  ).filter((season) => season.days.length > 1)
  const years = known
    ? known.years.map((dates) => ({ id: dates.from, label: dates.from, days: between(dates) }))
    : seasons
  return {
    id,
    name,
    ...place,
    network,
    scenarios: known?.scenarios ?? scenariosOf(days),
    sources: known ? [0] : null,
    count: known ? 5000 : 2000,
    duration: 3600,
    releaseWindow: 300,
    seasons: [
      ...seasons,
      ...inOrder(
        years.filter((year) => year.days.length > 1),
        known ? '1938, 1939 and 1940 in order' : 'All of them in order',
      ),
    ],
    waters,
    temperatures: readTemperatures(loggerText, known?.temperatures) ?? readTemperatures(temperatureText),
    stones: stonesFrom(drawn ? null : stoneText, drawn ? null : mixText, network.reaches.length),
    holes: logText ? readHoles(logText, collarText, place.toLonLat, name) : [],
    formations: readFeatures(rockText, place.toLonLat),
    faults: readFeatures(faultText, place.toLonLat),
    surveys: SURVEYS.flatMap(({ id: key, label, unit }, index) => {
      const points = readSurvey(surveyTexts[index] ?? '')
      return points.length ? [{ id: key, label, unit, points }] : []
    }),
    reports: reportText ? readReports(reportText) : [],
    stations: stationText ? readStations(stationText) : [],
    evidence: readEvidence(evidenceTexts),
    gauge: gauge && { name: `Gauge ${gauge.station ?? gauge.name ?? ''}`.trim(), x: gauge.x, y: gauge.y },
  }
}

/** The example's bed, and the same with a made-up third of it sand. */
function madeUpStones(reaches: number): StoneProfile[] {
  const stone = new Array<number>(reaches).fill(EVEN_STONE)
  const blocked = stone.map((): StoneClass[] => [
    { share: 0.3, sizes: null },
    { share: 0.7, sizes: [EVEN_STONE / 2, EVEN_STONE * 2] },
  ])
  return [
    ...stonesFrom(null, null, reaches),
    { id: 'blocked', label: 'Made-up sand blocks gaps', stone, mix: blocked },
    { id: 'loose', label: 'Made-up sand also loosens it', stone: stone.map((size) => size / 2), mix: blocked },
  ]
}

export function exampleStudy(): Study {
  const network = buildNetwork(madeUpReaches())
  const place = lonLatFrom(null)
  const name = 'Example creek'
  return {
    id: 'example',
    name,
    ...place,
    network,
    scenarios: scenariosOf([]),
    sources: null,
    count: 2000,
    duration: 900,
    releaseWindow: 20,
    seasons: [
      { id: 'spring', label: 'Made-up spring', days: madeUpDays() },
      ...inOrder(
        [1, 0.5, 1.4].map((size, year) => ({ id: String(year), label: '', days: madeUpDays(2001 + year, size) })),
        'Three made-up years in order',
      ),
    ],
    waters: [],
    temperatures: { label: 'made up', byDay: madeUpTemperatures() },
    stones: madeUpStones(network.reaches.length),
    holes: madeUpHoles().map(({ name: hole, x, y, elevation, depth, log }) => {
      const [lon, lat] = place.toLonLat(x, y)
      const intervals: Interval[] = log.map(([from, to, unit]) => ({ from, to, unit, group: rockGroupOf(unit) }))
      return {
        x,
        y,
        elevation,
        level: false,
        rock: log.find(([, , unit]) => materialOf(unit) === 'rock')?.[0] ?? null,
        log: intervals,
        assays: [],
        site: {
          ...NO_SITE,
          id: hole,
          name: hole,
          property: name,
          lon,
          lat,
          year: null,
          length: depth,
          report: '',
          hasLog: true,
          azimuth: 0,
          dip: -90,
          elevation,
          underground: false,
        },
      }
    }),
    formations: null,
    faults: null,
    surveys: [{ id: 'made-up', label: 'Made-up resistivity', unit: 'ohm m', points: madeUpSurvey() }],
    reports: [],
    stations: [],
    evidence: madeUpEvidence(),
    gauge: null,
  }
}

/** The daily water of a season: from a table, or made for each discharge where there is none or it may be filled in. */
export function waterFor(
  days: readonly DailyFlow[],
  table: Map<number, Flow> | null,
  make: ((discharge: number) => Flow) | null,
) {
  const made = new Map<number, Flow>()
  return days.map(({ discharge }) => {
    const known = table?.get(discharge) ?? made.get(discharge)
    if (known) return known
    if (!make) throw new CreekError(`This water table has no ${discharge} m³/s. Choose another for these days.`)
    const flow = make(discharge)
    made.set(discharge, flow)
    return flow
  })
}
/** Whether a table has every day of a season. */
export const covers = (days: readonly DailyFlow[], table: ReadonlyMap<number, Flow>) =>
  days.every(({ discharge }) => table.has(discharge))

/**
 * The rock surface at a point: how deep rock is below the ground, carried from the holes, taken off the ground there.
 * The depth to rock carries further than its level, which falls with the creek. `ground` is null where the bed's
 * level is unknown. Null without a hole that gives a depth.
 */
export function rockLevelAt(
  holes: readonly StudyHole[],
  x: number,
  y: number,
  ground: number | null = null,
): number | null {
  const known = holes.filter(({ rock, level, elevation }) => rock !== null && !level && Number.isFinite(elevation))
  if (!known.length) return null
  const from = (value: (hole: StudyHole) => number) =>
    valueAt(
      known.map((hole) => ({ x: hole.x, y: hole.y, value: value(hole) })),
      x,
      y,
    )
  return (ground ?? from(({ elevation }) => elevation)) - from(({ rock }) => rock!)
}

/** How far out that is at holes left out in turn: the middle miss in metres, and how many holes were tried. */
export function rockMiss(holes: readonly StudyHole[]): { holes: number; miss: number } | null {
  const known = holes.filter(({ rock, level, elevation }) => rock !== null && !level && Number.isFinite(elevation))
  if (known.length < 2) return null
  const misses = known.map((hole) => {
    const others = known.filter((other) => other !== hole)
    return Math.abs(rockLevelAt(others, hole.x, hole.y, hole.elevation)! - (hole.elevation - hole.rock!))
  })
  return { holes: known.length, miss: median(misses)! }
}
