/**
 * What people wrote down at the creek itself: the stones seen at each sample, a fisheries crew's card, and flows read
 * with a meter. Files are named and laid out as goldflow's Wingdam study has them (docs/goldflow.md). Free of DOM
 * access.
 */
import { parseCsvRecords } from '@/lib/parseCsv'

export interface Evidence {
  /** One of a kind on the map; an observation with two possible places is there twice. */
  id: string
  kind: 'stones' | 'flow'
  title: string
  /** YYYY-MM-DD, or empty. */
  date: string
  x: number
  y: number
  /** How well the place is known, in words. */
  place: string
  /** False where the place is a guess between several, or read off a sketch. */
  sure: boolean
  rows: [label: string, value: string][]
  source: string
}

/** The files, and who made what is in them. */
export const EVIDENCE_FILES = [
  'survey_update/gravel/observations.csv',
  'survey_update/gravel/cards.csv',
  'survey_update/gravel/placements.csv',
  'survey_update/gauging/field.csv',
  'survey_update/gauging/positions.csv',
] as const

type Row = Record<string, string>
const rowsOf = (text: string | null | undefined): Row[] => (text ? parseCsvRecords(text) : [])
const given = (value: string | undefined) => (value ?? '').trim()
const numberOf = (value: string | undefined) => (given(value) === '' ? NaN : Number(value))
const words = (value: string | undefined) => given(value).replace(/_/g, ' ').toLowerCase()

/** "40% cobbles, 30% pebbles", leaving out what was not given. */
function shares(row: Row, parts: readonly (readonly [column: string, name: string])[]): string {
  return parts
    .flatMap(([column, name]) => (numberOf(row[column]) >= 0 ? [`${numberOf(row[column])}% ${name}`] : []))
    .join(', ')
}
const known = (rows: [string, string][]) => rows.filter(([, value]) => value !== '')

function samples(text: string | null | undefined): Evidence[] {
  return rowsOf(text).flatMap((row) => {
    const [x, y] = [numberOf(row.x), numberOf(row.y)]
    if (!row.sample_id || !Number.isFinite(x) || !Number.isFinite(y)) return []
    return {
      id: `sample-${row.sample_id}`,
      kind: 'stones' as const,
      title: `Stream sample ${row.sample_id}`,
      date: given(row.date_time).slice(0, 10),
      x,
      y,
      place: 'As the report gives it',
      sure: true,
      rows: known([
        ['Where', words(row.site_type)],
        [
          'Seen',
          shares(row, [
            ['cobble_pct', 'cobbles'],
            ['pebble_pct', 'pebbles'],
            ['sand_pct', 'sand'],
            ['silt_clay_pct', 'silt and clay'],
            ['organics_pct', 'organics'],
          ]),
        ],
        ['Boulders', words(row.boulders_present)],
        ['Bare rock', words(row.bedrock_exposed)],
      ]),
      source: 'Assessment report 40787',
    }
  })
}

/** Where a card's place comes from. Others in the file are checks on the map projection, not places of their own. */
const CARD_PLACES: Record<string, string> = {
  card: 'From the card’s own latitude and longitude',
  fiss: 'From the fisheries database',
}

function cards(text: string | null | undefined, placed: string | null | undefined): Evidence[] {
  const places = rowsOf(placed).filter(
    (row) => row.placement in CARD_PLACES && given(row.external_endpoint).toLowerCase() !== 'true',
  )
  return rowsOf(text).flatMap((row) => {
    const mine = places.filter(({ site }) => site === row.site)
    return mine.map(({ placement, e_3157: x, n_3157: y }) => ({
      id: `card-${row.site}-${placement}`,
      kind: 'stones' as const,
      title: `Fisheries card, site ${row.site}`,
      date: given(row.date),
      x: numberOf(x),
      y: numberOf(y),
      place: `${CARD_PLACES[placement]}${mine.length > 1 ? `; one of ${mine.length} possible places` : ''}`,
      sure: mine.length === 1,
      rows: known([
        [
          'Seen',
          shares(row, [
            ['large_64_256_pct', 'over 64 mm'],
            ['gravel_2_64_pct', '2 to 64 mm'],
            ['fines_below2_pct', 'under 2 mm'],
          ]),
        ],
        ['Water’s width', numberOf(row.wet_width_m) > 0 ? `${numberOf(row.wet_width_m)} m` : ''],
        [
          'Deepest',
          numberOf(row.avg_max_riffle_cm) >= 0 && numberOf(row.avg_max_pool_cm) >= 0
            ? `${numberOf(row.avg_max_riffle_cm)} cm in riffles, ${numberOf(row.avg_max_pool_cm)} cm in pools`
            : '',
        ],
        ['Water', numberOf(row.temperature_c) >= 0 ? `${numberOf(row.temperature_c)} °C` : ''],
      ]),
      source: 'Province’s fisheries inventory, EcoCat 7460',
    }))
  })
}

function readings(text: string | null | undefined, placed: string | null | undefined): Evidence[] {
  const positions = rowsOf(placed)
  // The first fit in the file is the one its authors went with.
  const fit = positions[0]?.registration
  return positions
    .filter(({ registration }) => registration === fit)
    .flatMap(({ site, map_east_3157_m: x, map_north_3157_m: y }) => {
      const rows = rowsOf(text).filter((row) => row.site === site)
      const flow = rows.map((row) => numberOf(row.q_m3_s)).find((value) => value >= 0)
      const heat = rows.map((row) => numberOf(row.temperature_c)).find((value) => value >= 0)
      if (flow === undefined || !(numberOf(x) && numberOf(y))) return []
      return {
        id: `reading-${site}`,
        kind: 'flow' as const,
        title: `Flow reading, site ${site}`,
        date: given(rows[0].date),
        x: numberOf(x),
        y: numberOf(y),
        place: 'Read off a sketch map: it may be a few hundred metres out',
        sure: false,
        rows: known([
          ['Creek', given(rows[0].watercourse)],
          ['Flow', `${flow} m³/s`],
          ['Water', heat === undefined ? '' : `${heat} °C`],
        ]),
        source: 'Environment Canada, 1988',
      }
    })
}

/** Reads `EVIDENCE_FILES`, in that order. Any may be missing. */
export function readEvidence([observed, card, places, field, positions]: readonly (string | null)[]): Evidence[] {
  return [...samples(observed), ...cards(card, places), ...readings(field, positions)].filter(
    ({ x, y }) => Number.isFinite(x) && Number.isFinite(y),
  )
}
