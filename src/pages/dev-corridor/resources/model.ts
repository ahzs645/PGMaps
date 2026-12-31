/** Each register has a separate vintage. In particular the two wind registers overlap. */
export const themes = {
  mining: {
    title: 'Minerals & mining',
    modes: ['mines', 'geology'],
    layers: ['major-mine-permits', 'minfile', 'mineral-tenures'],
  },
  forests: {
    title: 'Forests & wildfire',
    modes: ['harvest', 'fires', 'loss'],
    layers: ['results-openings', 'consolidated-cutblocks', 'historical-fires', 'burn-severity', 'current-fires'],
  },
  energy: {
    title: 'Energy & infrastructure',
    modes: ['stations', 'turbines', 'dams', 'run-of-river', 'solar', 'future'],
    layers: ['transmission-lines', 'parks', 'national-parks'],
  },
} as const
export type FireView = 'incidents' | 'perimeters' | 'season' | 'current'
export const fireSeason = 2026
const firstPerimeter = 1917
const firstIncident = 1950
const baseline = 2000
const lastLoss = 2025
export const fireSizes = { '100': '≥100 ha', '10': '≥10 ha', over10: '>10 ha' } as const
export type FireSize = keyof typeof fireSizes
export type Theme = keyof typeof themes
export type Mode = (typeof themes)[Theme]['modes'][number]
export const topics: Record<Mode, { label: string; date: string; note: string; measure: string; zoom: number }> = {
  mines: {
    label: 'Sites',
    date: 'NRCan · 2025',
    note: 'Select a site for its products. Diamonds mark exploration projects and squares mark smelters. Use the 3D links below the map for terrain models.',
    measure: 'Product',
    zoom: 12,
  },
  geology: {
    label: 'Bedrock',
    date: 'BC Geological Survey · 2025 mine locations',
    note: 'The bedrock unit at each mine marker can differ from the ore body or the wider property.',
    measure: 'Rock class',
    zoom: 12,
  },
  harvest: {
    label: 'Harvest',
    date: 'RESULTS · 1900–2026',
    note: 'Each square represents a mapsheet. Height shows cumulative gross opening area. Colour shows the share of openings with a first planting on record.',
    measure: 'Gross to year (ha)',
    zoom: 10,
  },
  fires: {
    label: 'Wildfire',
    date: 'BC Wildfire Service · 1950–2025',
    note: 'Explore historical incidents, mapped perimeters, the 2026 season or current status from BC Wildfire Service.',
    measure: 'Reported area (ha)',
    zoom: 9,
  },
  loss: {
    label: 'Satellite',
    date: 'Hansen v1.13 · 2000–2025',
    note: 'Explore tree cover in 2000, annual losses through 2025 and individual loss pixels at zoom 11+.',
    measure: 'Loss year',
    zoom: 12,
  },
  stations: {
    label: 'Plants',
    date: 'NACEI · August 2017 archive',
    note: 'Size shows installed capacity. Each region button visits one plant. The archive includes retired plants, renewables from 1 MW and other plants from 100 MW.',
    measure: 'Capacity (MW)',
    zoom: 12,
  },
  turbines: {
    label: 'Wind',
    date: 'NRCan · 2025 edition',
    note: 'Select a turbine for hub height, rotor diameter and rated power. Wind farms may also appear in the older plant register.',
    measure: 'Rated power (kW)',
    zoom: 13,
  },
  dams: {
    label: 'Dams',
    date: 'BC Dams · December 2026',
    note: 'Structures marked active, 15 m or taller. Many dams generate no power. Each point marks the middle of a mapped crest.',
    measure: 'Height (m)',
    zoom: 12,
  },
  'run-of-river': {
    label: 'Run of river',
    date: 'BC Hydro · 1 April 2026',
    note: 'Non-storage hydro agreements for at least 30 MW. Select a plant to highlight nearby streams. A community marker gives only the listed locality.',
    measure: 'Agreement (MW)',
    zoom: 10.25,
  },
  future: {
    label: 'Future',
    date: 'BC Hydro · 2024 and 2025 calls',
    note: 'Markers show nearby communities. Select again to cycle projects sharing one marker. The timeline explores possible service dates if all projects proceed.',
    measure: 'Awarded size (MW)',
    zoom: 8,
  },
  solar: {
    label: 'Solar',
    date: 'NRCan · annual estimates',
    note: 'Screen community points by solar yield and distance to a mapped line. Land, slope and grid capacity need separate checks.',
    measure: 'Annual yield (kWh/kWp)',
    zoom: 10,
  },
}
export function route(params: URLSearchParams) {
  const raw = params.get('view')
  const theme: Theme = raw === 'energy' || raw === 'forests' ? raw : 'mining'
  const modes = themes[theme].modes
  const requested = params.get('mode')
  const mode: Mode = modes.find((id) => id === (requested === 'river' ? 'run-of-river' : requested)) ?? modes[0]
  const register = params.get('fire')
  const fireView: FireView =
    mode === 'fires' && (register === 'perimeters' || register === 'current' || register === 'season')
      ? register
      : 'incidents'
  const min = params.get('minHa')
  const fireSize: FireSize =
    mode === 'fires' && (fireView === 'incidents' || fireView === 'perimeters') && (min === '10' || min === 'over10')
      ? min
      : '100'
  const from =
    fireView === 'season'
      ? fireSeason
      : fireView === 'perimeters'
        ? firstPerimeter
        : mode === 'future'
          ? 2025
          : mode === 'harvest'
            ? 1900
            : mode === 'loss'
              ? baseline
              : firstIncident
  const to =
    fireView === 'season'
      ? fireSeason
      : mode === 'future'
        ? 2034
        : mode === 'harvest'
          ? 2026
          : mode === 'loss'
            ? lastLoss
            : 2025
  const within = (key: string, min: number, max: number, fallback: number) => {
    const value = Number(params.get(key))
    return params.has(key) && Number.isInteger(value) && value >= min && value <= max ? value : fallback
  }
  const year = within(
    'year',
    from,
    to,
    mode === 'future' ? 2027 : mode === 'fires' && fireView !== 'season' ? 2023 : to,
  )
  return {
    theme,
    mode,
    fireView,
    fireSize,
    from,
    to,
    year,
    // Only carry a deliberate choice across topics. Current and each topic's
    // initial date are independent, even when the URL contains an invalid year.
    forestYear:
      theme === 'forests' && fireView !== 'current' && (fireView === 'season' || Number(params.get('year')) === year)
        ? year
        : null,
    yieldMin: within('yield', 750, 1250, 1100),
    distance: within('distance', 0, 150, 25),
    passing: params.get('passing') === '1',
    selected: params.get('feature'),
  }
}

/** A comparison starts at BC scale. The 2000 canopy and the all-size 2026
 * season each have their own display outside the annual archive. */
export function forestComparison(next: Mode | undefined, year: number | null): Record<string, string> {
  if (year === null) return {}
  if (next === 'loss') return { scale: 'bc', year: String(Math.max(baseline, Math.min(lastLoss, year))) }
  if (next === 'fires') {
    if (year === fireSeason) return { fire: 'season', year: String(fireSeason) }
    if (year < firstIncident) return { fire: 'perimeters', year: String(Math.max(firstPerimeter, year)) }
    return { year: String(year) }
  }
  return next === 'harvest' ? { year: String(year) } : {}
}
export type Point = [number, number]
type Project = { name: string; town: string; at: Point; mw: number; gwh: number }
export type River = Project & {
  program: string
  plants: { name: string; at: Point }[]
  streams: { name: string; key: number; lines: Point[][] }[]
}
export type Award = Project & { kind: 'Solar' | 'Wind'; awardedAs?: string } & (
    | { call: 2024 }
    | { call: 2025; fiscal: 2033 | 2034 }
  )
export type Mine = {
  name: string
  at: Point
  kind: string
  product: string
  owner?: string
  facility?: string
  town?: string
  rock?: string
  geology?: string
}
export type Energy = {
  stations: {
    name: string
    at: Point
    town: string | null
    kind: string
    mw: number
    operator: string | null
    period: number
  }[]
  turbines: {
    name: string
    project: string
    at: Point
    kw: number
    rotor: number
    hub: number
    model: string
    year: number
  }[]
  dams: {
    name: string
    id: number
    at: Point
    height: number
    crest: number | null
    kind: string
    year: number | null
  }[]
}
export type Solar = { name: string; at: Point; metres: number; monthly: number[]; annual: number }
export type Grid = { km: number; count: number; paths: Point[][] }
export type Fire = [
  year: number,
  code: string,
  lon: number,
  lat: number,
  title: string | null,
  cause: string,
  hectares: number,
  ignition: string,
  out: string,
]
export type Season = [
  year: number,
  count: number,
  grossTenthHa: number,
  plantings: number,
  treatmentTenthHa: number,
  knownAgeTenthHa: number,
  olderTenthHa: number,
]
export type Cell = [sheet: string, zone: string | null, years: Season[]]
export type Harvest = { cells: Cell[]; missing: { sheet: number; area: number; planting: number } }
export type Data = {
  rivers?: River[] | null
  future?: Award[] | null
  mines: Mine[] | null
  energy: Energy | null
  solar: Solar[] | null
  fires: Fire[] | null
  harvest: Harvest | null
}
export type Fact = [string, string | number | null | undefined]
export type Site = {
  id: string
  name: string
  at: Point
  group: string
  tint: string
  reading: string
  value: number | string
  details: Fact[]
  radius: number
  monthly?: number[]
  award?: Award
  mine?: Mine
  river?: River
  /** Supplemental inventory in the Plants view. Its units stay separate from plant MW. */
  structure?: 'turbines' | 'dams'
}
export const models: Record<string, string> = {
  'mount-milligan': 'milligan',
  'willow-creek': 'willow',
  'highland-valley-copper': 'highland',
  gibraltar: 'gibraltar',
  'fording-river': 'fording',
}
const contextLayers: Record<string, string> = {
  milligan: 'water,service',
  willow: 'water,road,rail',
  gibraltar: 'road,belt,building',
  highland: 'road,belt,building',
  fording: 'road,rail,line',
}
export const mineSiteLink = (model: string, geology: boolean) =>
  '?view=tabletop&model=' +
  model +
  '&site=1' +
  (geology ? '&surface=bedrock' : contextLayers[model] ? '&layers=' + contextLayers[model] : '')
const paints: Record<string, [string, string]> = {
  copper: ['Copper', '#ffa871'],
  precious: ['Gold & silver', '#ffdc59'],
  coal: ['Coal', '#a8c1db'],
  industrial: ['Industrial minerals', '#64e1c4'],
  exploration: ['Exploration', '#b997ff'],
  smelter: ['Smelters', '#ff7890'],
  'sedimentary rocks': ['Sedimentary', '#ffcd75'],
  'intrusive rocks': ['Intrusive', '#f78f95'],
  'volcanic rocks': ['Volcanic', '#69d8bf'],
  Lightning: ['Lightning', '#ffbf54'],
  Person: ['Person', '#fd765a'],
  Unknown: ['Unknown', '#a8b9c9'],
  Hydroelectric: ['Hydroelectric', '#6fd0ff'],
  Wind: ['Wind', '#75ecd1'],
  Biomass: ['Biomass', '#b1d87e'],
  'Natural Gas': ['Natural gas', '#f2a970'],
  Solar: ['Solar', '#ffdf64'],
  Other: ['Other', '#cdb7fc'],
  Earthfill: ['Earthfill', '#f6ba7a'],
  Concrete: ['Concrete', '#7cddfe'],
  Rockfill: ['Rockfill', '#c1b1ff'],
  Embankment: ['Embankment', '#78deb4'],
  higher: ['≥ 75% planted', '#57cca0'],
  mixed: ['25–74% planted', '#c8bb83'],
  lower: ['< 25% planted', '#ffac50'],
  match: ['Meets both', '#ffe073'],
  far: ['Beyond distance', '#7abbdd'],
  low: ['Below yield', '#8293aa'],
  plant: ['Plant locations', '#78e1ed'],
  community: ['Community only', '#fac37a'],
  '2024': ['2024 call', '#70ded2'],
  '2025': ['2025 call', '#ffc16a'],
}
export function group(kind: string) {
  const [name, tint] = paints[kind] ?? [kind, '#aebbcf']
  return { group: name, tint }
}
const figures = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })
/** Every figure in these views: at most one decimal. One formatter is kept, because the forest years write tens of
 * thousands of figures a step and setting one up for each froze the page. */
export const fmt = (n: number) => figures.format(n)
/** The service sometimes gives a start centuries away or after the fire was out.
 * A previous-season start alone is plausible for a holdover. Never reassign its fire year. */
export function ignition(start: string, year: number, out?: string) {
  if (!start) return null
  const began = Number(start.slice(0, 4))
  return began > year || began < year - 1 || (out && out < start) ? start + ' · check source date' : start
}
export const idFor = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-$/, '')
const byValue = (a: Site, b: Site) => Number(b.value) - Number(a.value)
const rank = (id: string) => (models[id] ? Object.keys(models).indexOf(id) : 5)
const month = (value: number) =>
  String(value).length === 6 ? String(value).slice(0, 4) + '-' + String(value).slice(4) : String(value)
export function solarClass(annual: number, metres: number, min: number, km: number) {
  return annual < min ? 'low' : metres > km * 1000 ? 'far' : 'match'
}
/** Inverse of bcgsMapsheet. Each 1:20,000 cell spans 0.2° longitude by 0.1° latitude. */
export function sheetCentre(sheet: string): Point {
  const series = Number(sheet.slice(0, 3))
  const letter = sheet.charCodeAt(3) - 65
  const row = Math.floor(letter / 4)
  const col = row % 2 === 0 ? 3 - (letter % 4) : letter % 4
  const part = Number(sheet.slice(4)) - 1
  return [
    -112 - 8 * (Math.floor(series / 10) - 7) + col * 2 + (part % 10) * 0.2 + 0.1,
    48 + 4 * ((series % 10) - 2) + row + Math.floor(part / 10) * 0.1 + 0.05,
  ]
}
export function through(years: Season[], end: number) {
  let openings = 0,
    gross = 0,
    planted = 0,
    treated = 0,
    known = 0,
    older = 0
  for (const [year, n, area, p, t, k, o] of years) {
    if (year > end) break
    openings += n
    gross += area
    planted += p
    treated += t
    known += k
    older += o
  }
  return { openings, gross: gross / 10, planted, treated: treated / 10, known: known / 10, older: older / 10 }
}
export function ageLabel({ known, older, gross }: ReturnType<typeof through>) {
  return gross > 0 && known >= gross * 0.6
    ? Math.round((100 * older) / known) + '% of known area'
    : 'Insufficient area with age'
}
function sheets(cells: Cell[], year: number): Site[] {
  const list: Site[] = []
  for (const [name, zone, history] of cells) {
    const totals = through(history, year)
    if (!totals.openings) continue
    const share = totals.planted / totals.openings
    let now: Season | undefined, peak: Season | undefined
    for (const season of history) {
      if (season[0] > year) break
      if (season[0] === year) now = season
      if (season[1] && (!peak || season[2] > peak[2])) peak = season
    }
    const kind = share >= 0.75 ? 'higher' : share >= 0.25 ? 'mixed' : 'lower'
    list.push({
      id: name,
      name,
      at: sheetCentre(name),
      ...group(kind),
      reading: fmt(totals.gross) + ' ha',
      value: totals.gross,
      details: [
        ['Through ' + year, fmt(totals.openings) + ' openings'],
        ['With first planting', fmt(totals.planted) + ' · ' + fmt(share * 100) + '%'],
        ['No planting recorded', fmt(totals.openings - totals.planted)],
        ['Peak gross to date', peak ? peak[0] + ' · ' + fmt(peak[2] / 10) + ' ha' : null],
        ['Gross in ' + year, now?.[1] ? fmt(now[2] / 10) + ' ha' : null],
        ['First planting in ' + year, now?.[3] ? fmt(now[4] / 10) + ' ha' : null],
        ['First logged year', history[0][0]],
        ['Frequent BEC zone', zone],
        ['Age classes 8–9', ageLabel(totals)],
      ],
      radius: 5,
    })
  }
  return list.sort(byValue)
}
/** BC Hydro's fiscal year ends in March. The 2024 call gives a permitted
 * range, October 2028 to October 2031. The 2025 filing gives a project FY. */
export function schedule(p: Award) {
  return p.call === 2024
    ? { awarded: 2025, first: 2029, last: 2032, period: 'Call window · Oct 2028 – Oct 2031' }
    : { awarded: 2027, first: p.fiscal, last: p.fiscal, period: 'Contract target · FY' + p.fiscal }
}

export function projectPhase(p: Award, year: number) {
  const { first, last } = schedule(p)
  if (year < first) return 'Before target'
  if (year > last) return 'Past target'
  return first === last ? 'Target year' : 'Within call window'
}

export function projectZoom(row: Site, mode: Mode) {
  if (row.river?.plants.length === 0) return 8
  return row.river && row.river.plants.length > 1 ? 9 : topics[mode].zoom
}

export function sitesFor(data: Data, mode: Mode, year: number, min: number, km: number): Site[] {
  switch (mode) {
    case 'run-of-river':
      return (data.rivers ?? [])
        .map<Site>((p) => ({
          id: idFor(p.name),
          name: p.name,
          at: p.at,
          river: p,
          ...group(p.plants.length ? 'plant' : 'community'),
          value: p.mw,
          reading: fmt(p.mw) + ' MW',
          radius: 3 + Math.sqrt(p.mw) / 2,
          details: [
            ['Annual supply', fmt(p.gwh) + ' GWh/yr'],
            ['Program', p.program],
            ['Listed locality', p.town],
            ['Map location', p.plants.map((s) => s.name).join(' + ') || 'Community only'],
            ['Nearby streams', p.streams.map((s) => s.name).join(' · ') || 'No plant match'],
            ['Register', 'In operation · 1 Apr 2026'],
          ],
        }))
        .sort(byValue)
    case 'future':
      return (data.future ?? [])
        .filter((p) => schedule(p).awarded <= year)
        .map<Site>((p) => ({
          id: idFor(p.name),
          name: p.name,
          at: p.at,
          award: p,
          ...group(String(p.call)),
          value: p.mw,
          reading: fmt(p.mw) + ' MW',
          radius: year < schedule(p).first ? 4 : 4 + Math.sqrt(p.mw) / 3,
          details: [
            ['Source', p.kind],
            ['Annual estimate', fmt(p.gwh) + ' GWh/yr'],
            ['Community only', p.town],
            ['Award', p.call === 2024 ? 'Dec 2024' : '13 May 2026'],
            ['Award list name', p.awardedAs],
            ['Service timing', schedule(p).period],
            ['FY' + year, projectPhase(p, year)],
          ],
        }))
        .sort(byValue)
    case 'mines':
    case 'geology':
      return (data.mines ?? [])
        .filter((m) => mode === 'mines' || m.rock)
        .map<Site>((m) => {
          const kind = mode === 'geology' ? (m.geology ?? 'Unknown') : m.kind
          const reading = mode === 'geology' ? group(kind).group : m.product
          return {
            id: idFor(m.name),
            mine: m,
            name: m.name,
            at: m.at,
            ...group(kind),
            reading,
            value: reading,
            details: [
              ['Product', m.product],
              ['Facility', m.facility ?? 'Top 100 exploration project'],
              ['Recorded owner', m.owner],
              ['Locality', m.town],
              ['Bedrock at marker', m.rock],
            ],
            radius: m.kind === 'exploration' ? 3.5 : m.kind === 'smelter' ? 5 : 6,
          }
        })
        .sort((a, b) => rank(a.id) - rank(b.id))
    case 'stations':
      return (data.energy?.stations ?? []).map<Site>((s) => ({
        id: idFor(s.name),
        name: s.name,
        at: s.at,
        ...group(s.kind),
        reading: fmt(s.mw) + ' MW',
        value: s.mw,
        radius: Math.min(12, 3 + Math.sqrt(s.mw) / 6),
        details: [
          ['Installed capacity', fmt(s.mw) + ' MW'],
          ['Operator', s.operator],
          ['Locality', s.town],
          ['Record period', month(s.period)],
        ],
      }))
    case 'turbines':
      return (data.energy?.turbines ?? []).map<Site>((t) => ({
        id: t.name,
        name: t.project + ' · ' + t.name,
        at: t.at,
        ...group('Wind'),
        reading: fmt(t.kw) + ' kW',
        value: t.kw,
        radius: 4,
        details: [
          ['Project', t.project],
          ['Turbine', t.model],
          ['Hub height', t.hub + ' m'],
          ['Rotor diameter', t.rotor + ' m'],
          ['Commissioned', t.year],
        ],
      }))
    case 'dams':
      return (data.energy?.dams ?? []).map<Site>((d) => ({
        id: String(d.id),
        name: d.name,
        at: d.at,
        ...group(paints[d.kind.split('–')[0]] ? d.kind.split('–')[0] : 'Other'),
        reading: fmt(d.height) + ' m high',
        value: d.height,
        radius: 3 + Math.sqrt(d.height) / 2,
        details: [
          ['Dam type', d.kind],
          ['Height', fmt(d.height) + ' m'],
          ['Crest length', d.crest ? fmt(d.crest) + ' m' : null],
          ['Commissioned', d.year],
        ],
      }))
    case 'solar':
      return (data.solar ?? [])
        .map<Site>((s) => ({
          id: idFor(s.name),
          name: s.name,
          at: s.at,
          ...group(solarClass(s.annual, s.metres, min, km)),
          reading: fmt(s.annual) + ' kWh/kWp',
          value: s.annual,
          radius: 4.5,
          monthly: s.monthly,
          details: [
            ['Annual yield', fmt(s.annual) + ' kWh/kWp'],
            ['To nearest line', fmt(s.metres) + ' m'],
            ['Yield threshold', s.annual >= min ? 'Meets' : 'Below'],
            ['Line distance', s.metres <= km * 1000 ? 'Within' : 'Beyond'],
            ['Orientation', 'South, tilted at latitude'],
          ],
        }))
        .sort(byValue)
    case 'fires':
      return (data.fires ?? [])
        .filter((f) => f[0] === year)
        .map<Site>(([season, code, x, y, title, cause, area, start, out]) => ({
          id: code,
          name: title?.trim() || code,
          at: [x, y],
          ...group(cause),
          reading: fmt(area) + ' ha',
          value: area,
          radius: Math.min(14, 2.5 + Math.sqrt(area) / 60),
          details: [
            ['Fire number', code],
            ['Fire year', season],
            ['Reported cause', cause],
            ['Ignition', ignition(start, season, out)],
            ['Reported out', out],
          ],
        }))
    case 'loss':
      return []
    case 'harvest':
      return sheets(data.harvest?.cells ?? [], year)
  }
}
export type Annual = { year: number; primary: number | null; secondary: number | null }
export function annual(
  data: Data,
  mode: Mode,
  from: number,
  to: number,
  selected?: Season[],
  excluded: string[] = [],
): Annual[] {
  if (mode === 'future') {
    const projects = (data.future ?? []).filter((p) => !excluded.includes(group(String(p.call)).group))
    if (!projects.length) return []
    return Array.from({ length: to - from + 1 }, (_, i) => {
      const year = from + i
      const sum = (bound: 'first' | 'last') =>
        projects.reduce((mw, p) => mw + (year >= schedule(p)[bound] ? p.mw : 0), 0)
      return { year, primary: sum('first'), secondary: sum('last') }
    })
  }
  if (mode !== 'harvest' && mode !== 'fires') return []
  const list: Annual[] = Array.from({ length: to - from + 1 }, (_, i) => ({
    year: from + i,
    primary: null,
    secondary: null,
  }))
  if (mode === 'fires') {
    for (const [year, , , , , cause, size] of data.fires ?? []) {
      const rec = list[year - from]
      if (rec && !excluded.includes(group(cause).group)) rec.primary = (rec.primary ?? 0) + size
    }
  } else {
    const histories = selected ? [selected] : (data.harvest?.cells ?? []).map((cell) => cell[2])
    for (const history of histories) {
      for (const [year, n, gross, p, treated] of history) {
        const rec = list[year - from]
        if (!rec) continue
        if (n) rec.primary = (rec.primary ?? 0) + gross / 10
        if (p) rec.secondary = (rec.secondary ?? 0) + treated / 10
      }
    }
  }
  return list
}
