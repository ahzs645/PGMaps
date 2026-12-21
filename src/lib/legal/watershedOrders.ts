// Reading references shared by the block plan, its exports and the ECA scenario.
// A unit number always belongs to a particular FSW. Never infer a unit from a stream name.
import { horseflyReference } from './horsefly'
import catalogue from '../../../packages/legal-rules/catalogue/sources.json'

export const bivouacGazette = 'https://www.bclaws.gov.bc.ca/civix/document/id/bcgaz1/bcgaz1/285033319'
export const bivouacPlan =
  'https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/bc-timber-sales/environmental-stewardship-sustainability/forest-stewardship-plans/fort-st-james/2022_bcts_replacement_fsp_fsj_review.pdf#page=16'
export const fswRegister = 'https://www.env.gov.bc.ca/wld/frpa/fsw/approved.html'

export interface Order {
  id: string
  name: string
  sourceId: string
  provision: string
  /** Zero for an unpartitioned polygon. Otherwise the number of mapped FRPA units. */
  count: number
  strict: boolean
  whole?: number
  units: Record<number, number>
  group?: [number[], number]
  sensitive?: number[]
  unitOne?: boolean
  conflict?: string
  checks: string
}
const crossings =
  'Check active fish-stream crossings for channel width and bed roughness. Keep fine sediment below moderate at active crossings of fish streams and their direct tributaries.'
const riparian = 'Keep at least 90% of the order-defined riparian area undisturbed.'
const sensitive = 'Apply the 90% undisturbed riparian requirement in each listed sensitive site.'
const terrain = 'Check fans, floodplains, unstable slopes, road density and gentle-over-steep terrain.'
const access =
  'Avoid new access on connected lacustrine soils unless no practicable option exists to reach timber beyond.'
const later = riparian + ' Verify the permitted disturbance type, sediment and fish passage at crossings.'
const rivers = later + ' ' + terrain
const seebach = 'bc.fsw.seebach-chehischic.2013'
const milk = 'bc.fsw.milk-goat.2013'
const four = 'bc.fsw.four-rivers.2018'
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => i + a)
const below25 = (ids: number[]) => Object.fromEntries(ids.map((n) => [n, 25]))

function creek(id: string, name: string, count: number, limit: number): Order {
  const unitOne = count > 0
  const conflict =
    id === '010'
      ? 'The Gazette and Schedule 1 identify Bivouac as F-7-010. Table 1 prints F-7-009. The BCTS review copy corroborates 30% for Units 1 and 2 combined. Confirm the discrepancy with the district before operational use.'
      : undefined
  return {
    id,
    name: name + ' Creek',
    count,
    strict: false,
    sourceId: 'bc.fsw.fort-st-james.2018',
    provision: unitOne ? 'Schedule 2, Table 1' : 'Schedule 2, Table 2',
    units: {},
    unitOne,
    conflict,
    ...(unitOne ? { group: [range(1, count), limit] as [number[], number] } : { whole: limit }),
    checks:
      later +
      ' ' +
      (unitOne
        ? 'Check road density and stability of connected slopes.'
        : terrain + ' Minimize disturbance on connected lacustrine or glacio-fluvial deposits.'),
  }
}
export const orders: Order[] = [
  {
    id: '001',
    name: 'Seebach Creek',
    sourceId: seebach,
    provision: 'Schedule B, Seebach',
    count: 3,
    strict: true,
    whole: 25,
    units: { 2: 30, 3: 30 },
    checks: riparian + ' ' + crossings + ' Avoid destabilizing gentle-over-steep terrain.',
  },
  {
    id: '002',
    name: 'Framstead Creek',
    sourceId: 'bc.fsw.framstead.2013',
    provision: 'Schedule B',
    count: 44,
    strict: true,
    units: below25(range(2, 11)),
    sensitive: range(12, 44),
    checks: crossings,
  },
  {
    id: '003',
    name: 'Milk River',
    sourceId: milk,
    provision: 'Schedule B, Milk',
    count: 25,
    strict: true,
    units: below25([8, 9, 11, 13, 14, 16, 18, 20, 22, 24]),
    sensitive: [2, 3, 4, 5, 6, 7, 10, 12, 15, 17, 19, 21, 23, 25],
    checks: 'Verify the mapped sensitive sites separately from the ECA units.',
  },
  {
    id: '004',
    name: 'Goat River',
    sourceId: milk,
    provision: 'Schedule B, Goat',
    count: 27,
    strict: true,
    units: below25([5, 7, 14, 16, 18, 20, 22, 24, 26]),
    sensitive: [2, 3, 4, 6, 8, 9, 10, 12, 13, 15, 17, 19, 21, 23, 25, 27],
    checks: 'Verify the mapped sensitive sites separately from the ECA units.',
  },
  {
    id: '005',
    name: 'Chehischic Creek',
    sourceId: seebach,
    provision: 'Schedule B, Chehischic',
    count: 3,
    strict: true,
    whole: 25,
    units: {},
    checks:
      'Check clause 5 before using the ECA limit. Objective 4 excludes primary forest activities on woodlot licences W1724, W1725 and W617 here. ' +
      riparian +
      ' ' +
      crossings,
  },
  creek('006', 'Gluskie', 2, 25),
  creek('007', 'Forfar', 2, 25),
  creek('008', 'Kynoch / O’Ne-ell', 2, 25),
  creek('010', 'Bivouac', 2, 30),
  creek('011', 'Van Decar', 2, 19),
  creek('012', 'Sidney', 3, 17),
  creek('013', 'Paula', 3, 17),
  creek('014', 'Sandpoint', 2, 21),
  creek('015', 'Narrows', 2, 20),
  creek('016', 'Frypan', 0, 19),
  creek('017', 'Lovell', 0, 19),
  creek('018', 'Ankwill', 0, 20),
  {
    id: '019',
    name: 'Walker Creek',
    sourceId: 'bc.fsw.walker.2018',
    provision: 'Schedule 2',
    count: 0,
    whole: 13,
    strict: false,
    units: {},
    checks: rivers + ' ' + access,
  },
  {
    id: '020',
    sourceId: four,
    provision: 'Schedule 2, Table 1',
    count: 10,
    checks: rivers + ' ' + access,
    name: 'Missinka River',
    strict: false,
    whole: 40,
    units: { 2: 27, 3: 31, 4: 18, 5: 24, 6: 21, 7: 22, 9: 33, 10: 23 },
    group: [[8, 9, 10], 41],
  },
  {
    id: '021',
    sourceId: four,
    provision: 'Schedule 2, Table 2',
    count: 8,
    checks: rivers + ' ' + access,
    name: 'Hominka River',
    strict: false,
    whole: 49,
    units: { 2: 21, 3: 21, 4: 21, 5: 27, 7: 23, 8: 32 },
    group: [[6, 7, 8], 25],
  },
  {
    id: '022',
    sourceId: four,
    provision: 'Schedule 2, Table 3',
    count: 8,
    checks: rivers + ' ' + access,
    name: 'Table River',
    strict: false,
    whole: 30,
    units: { 2: 20, 3: 21, 4: 24, 5: 18, 6: 23, 7: 20, 8: 27 },
  },
  {
    id: '023',
    sourceId: four,
    provision: 'Schedule 2, Table 4',
    count: 9,
    checks:
      rivers +
      ' ' +
      'Avoid new access on lacustrine soils unless no practicable option exists to reach timber beyond. Check even where connectivity is uncertain.',
    name: 'Anzac River',
    strict: false,
    whole: 27,
    units: { 2: 27, 3: 30, 4: 21, 5: 28, 7: 19, 8: 25, 9: 26 },
    group: [[6, 7, 8], 23],
  },
]
export function sourceOf(o: Order) {
  return catalogue.sources.find((s) => s.id === o.sourceId)!
}
export const orderLink = (o: Order) => sourceOf(o).url
export function reference(ref?: string) {
  const study = horseflyReference(ref)
  if (study?.[1] != null) return { limit: study[1], strict: false }
  const match = /^(\d{3})(?:-([1-9]\d*|group))?$/.exec(ref ?? '')
  const order = orders.find((o) => o.id === match?.[1])
  if (!order) return
  const unit = match?.[2]
  const limit = unit === 'group' ? order.group?.[1] : unit ? order.units[Number(unit)] : order.whole
  if (limit != null) return { limit, strict: order.strict }
}

/** Without a unit, list the whole schedule. For a block hit, show only the affected scopes. */
export function watershedChecks(o: Order, unit?: number) {
  const op = o.strict ? ' < ' : ' ≤ '
  const limits: string[] = []
  const reminders: string[] = []
  if (o.conflict) reminders.push(o.conflict)
  if (o.unitOne && (unit === undefined || unit === 1))
    reminders.push(
      'Unit 1 prohibits timber harvesting. For new access document necessity and the lack of a practicable alternative to reach timber beyond Unit 1 (objectives 5–6).',
    )
  if (o.whole) limits.push('Entire watershed' + op + o.whole + '%')
  if (o.group && (unit === undefined || o.group[0].includes(unit)))
    limits.push('Units ' + o.group[0].join(', ') + ' combined' + op + o.group[1] + '%')
  for (const [n, value] of Object.entries(o.units))
    if (unit === undefined || unit === Number(n)) limits.push('Unit ' + n + op + value + '%')
  if (o.sensitive && (unit === undefined || o.sensitive.includes(unit))) {
    const sites = unit !== undefined ? String(unit) : o.id === '002' ? '12–44' : o.sensitive.join(', ')
    reminders.push(
      'Sensitive ' +
        (unit === undefined ? 'sites ' : 'site ') +
        sites +
        '. ' +
        sensitive +
        (o.id === '002' ? '' : ' ' + crossings),
    )
  }
  reminders.push(o.checks)
  return { limits, reminders }
}
