/**
 * What one planner sets once and every forestry tool then starts from: the timber supply area or BC
 * Timber Sales operating area they work in, the stewardship plan they work under, and what PGMaps
 * assumes where a rule gives no number. Kept in the browser (`web.ts`), never in a project or its
 * backup, so an answer says which assumption it used.
 *
 * DOM- and network-free.
 */
import { validRoadWidth } from '../planRoad'
import type { Bounds } from './areas'

/** Where a rule gives no number, the number PGMaps uses. */
export interface Assumptions {
  /** Openings this close, in metres, count as beside each other. */
  beside: number
  /** Openings younger than this, in years, count as not yet grown up. */
  greenUp: number
  /** Years for cut or burned ground to recover in a watershed, in a straight line. */
  recovery: number
  /** Metres a road takes, top of cut to toe of fill, for a road saved with no width of its own. */
  roadWidth?: number
}
export const USUAL: Assumptions = { beside: 100, greenUp: 20, recovery: 40 }
/** Each assumption's range. Neighbouring openings are only read out to 500 m. */
export const RANGES: Record<'beside' | 'greenUp' | 'recovery', [min: number, max: number]> = {
  beside: [0, 500],
  greenUp: [1, 100],
  recovery: [1, 200],
}

/** The range a yearly offer target can take, in m³. */
export const OFFER_TARGET: [min: number, max: number] = [1, 50_000_000]

export interface HomeArea {
  kind: 'tsa' | 'bcts'
  /** The name as the province writes it. */
  name: string
  /** The timber sales office, because two offices can use one operating area name. */
  office?: string
  /** Read once, when the area is chosen, so maps can open there. */
  bounds?: Bounds
}

export interface MyDefaults {
  area?: HomeArea
  /** The stewardship plan's number, used where several plans cover a block. */
  fsp?: string
  assume: Assumptions
  /** Suggested cut years: how many to spread over, what to even out, and a watershed ceiling in percent. */
  spread: number
  even: 'area' | 'volume'
  ceiling?: number
  /** Timber to offer in timber sales each fiscal year, in m³. */
  offerTarget?: number
  /** Count what a planner knows from the office: the stewardship plan and the other orders on the unit. */
  showKnown?: boolean
  /** Count big-treed old growth proposed for deferral as something to settle. */
  bigTreed?: boolean
}
export const FACTORY: MyDefaults = { assume: USUAL, spread: 10, even: 'area' }

const within = (value: unknown, [min, max]: [number, number], usual: number) =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : usual
const words = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 200) : undefined)
function boundsOf(value: unknown): Bounds | undefined {
  if (!Array.isArray(value) || value.length !== 4 || !value.every((n) => Number.isFinite(n))) return
  const [w, s, e, n] = value as Bounds
  return w < e && s < n && w >= -180 && e <= 180 && s >= -90 && n <= 90 ? [w, s, e, n] : undefined
}
function areaOf(value: unknown): HomeArea | undefined {
  const { kind, name, office, bounds } = (value ?? {}) as Record<string, unknown>
  if ((kind !== 'tsa' && kind !== 'bcts') || !words(name)) return
  const box = boundsOf(bounds)
  return {
    kind,
    name: words(name)!,
    ...(kind === 'bcts' && words(office) ? { office: words(office) } : {}),
    ...(box ? { bounds: box } : {}),
  }
}

/** Reads what a browser kept. Anything missing or out of range takes PGMaps' own number. */
export function parseDefaults(value: unknown): MyDefaults {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const assume = (raw.assume ?? {}) as Record<string, unknown>
  const area = areaOf(raw.area)
  const fsp = typeof raw.fsp === 'string' && /^\d{1,6}$/.test(raw.fsp) ? raw.fsp : undefined
  const ceiling = within(raw.ceiling, [1, 100], 0)
  const offerTarget = within(raw.offerTarget, OFFER_TARGET, 0)
  return {
    ...(area ? { area } : {}),
    ...(fsp ? { fsp } : {}),
    assume: {
      beside: within(assume.beside, RANGES.beside, USUAL.beside),
      greenUp: within(assume.greenUp, RANGES.greenUp, USUAL.greenUp),
      recovery: within(assume.recovery, RANGES.recovery, USUAL.recovery),
      ...(validRoadWidth(assume.roadWidth) ? { roadWidth: assume.roadWidth } : {}),
    },
    spread: within(raw.spread, [1, 40], FACTORY.spread),
    even: raw.even === 'volume' ? 'volume' : 'area',
    ...(ceiling ? { ceiling } : {}),
    ...(offerTarget ? { offerTarget } : {}),
    ...(raw.showKnown === true ? { showKnown: true } : {}),
    ...(raw.bigTreed === true ? { bigTreed: true } : {}),
  }
}

/** One key for an area, the same whether a person chose it or a block was found in it. */
export const areaId = ({ kind, name, office }: Omit<HomeArea, 'bounds'>) =>
  kind === 'tsa' ? 'tsa:' + name : ['bcts', name, office ?? ''].join(':')
export const areaLabel = ({ kind, name }: Pick<HomeArea, 'kind' | 'name'>) =>
  kind === 'tsa' ? name : 'BCTS ' + name + ' operating area'

/** The middle of a person's area, for a map that reads its view and so cannot open on the whole of it. */
export const centreOf = ([w, s, e, n]: Bounds): [number, number] => [(w + e) / 2, (s + n) / 2]
