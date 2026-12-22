/**
 * What a grid of heights can honestly show. Every relief view compares a point with the ground
 * round it, so a view means something only when "round it" covers a few cells: banks 10 m wide are
 * in a 1 m grid and are simply not in a 16 m one. The picker offers only the views, sizes and
 * presets the grid's own cells can carry, and `groundNote` says what is out of reach.
 */
import {
  DEFAULT_RELIEF_SETTINGS,
  RELIEF_PRESETS,
  RELIEF_VIEWS,
  type ReliefPreset,
  type ReliefSettings,
  type ReliefView,
} from '@pgmaps/geo-toolkit/terrain/relief'
import { applyPreset, DEFAULT_RELIEF_LENS, type ReliefLensState } from '@/features/relief-lens/reliefLensState'

/** Fewest cells between a point and the edge of the ground it is compared with. */
const LEAST_CELLS = 4
/** `light` quality looks at most 128 cells away; a smoothed surface needs three times its radius. */
const MOST_CELLS = 42
/** A phone's choice of sizes, metres: each doubles the last. */
const SIZES = [5, 10, 20, 40, 80, 160, 320, 640]

/** The coarsest cells whose neighbours are still within 5 m, the smallest scale of the coloured view. */
const COLOURS_CELL = 2.5

/** The views that compare a point with ground a chosen distance away. */
const SIZED = new Set<ReliefView>([
  'local-relief',
  'red-relief',
  'shaded-relief',
  'sky-view',
  'positive-openness',
  'negative-openness',
  'openness-difference',
  'local-dominance',
  'multi-scale-relief',
])
export const isSized = (view: ReliefView) => SIZED.has(view)

export const reliefSizes = (cell: number) => SIZES.filter((m) => m >= LEAST_CELLS * cell && m <= MOST_CELLS * cell)

/** One size in metres, given to whichever setting the view reads. */
export const withSize = (metres: number): Partial<ReliefSettings> => ({
  radius: metres,
  featureMin: 0,
  featureMax: metres,
  dominanceInner: metres / 2,
  dominanceOuter: metres,
})

export interface ReliefChoice {
  view: ReliefView
  label: string
  summary: string
  /** What the two ends of the colours mean, low then high. */
  ends: readonly [low: string, high: string]
}

/** Over 5 m a cell no ditch or bank is in the grid, so the words for them go too. */
const COARSE_WORDS: Partial<Record<ReliefView, Partial<ReliefChoice>>> = {
  slope: { summary: 'Steeper is darker, whichever way it faces: benches, valley sides and gully edges.' },
  'local-relief': { label: 'Raised and sunk ground' },
  'shaded-relief': {
    label: 'Raised and sunk ground, shaded',
    summary: 'Raised and sunk ground with an eight-direction hillshade over it for the shape of the land.',
  },
  'sky-view': { summary: 'How much sky each point sees: valleys and gullies go dark.' },
  'negative-openness': { summary: 'The same looking down: brings out valley floors and gullies.' },
  'openness-difference': {
    summary: 'Openness above less openness below: ridges light, valleys and gullies dark.',
    ends: ['Valleys and gullies', 'Ridges'],
  },
  'multi-scale-relief': { summary: 'Raised and sunk ground of a chosen size, from gullies to hills.' },
  'topographic-position': {
    label: 'Standing out, 50–500 m',
    summary: 'Hills, spurs and basins unlike the 50 to 500 m round them.',
  },
}

/** The views a grid of `cell` metres can carry, in the toolkit's order. */
export function reliefChoices(cell: number): ReliefChoice[] {
  return RELIEF_VIEWS.filter(({ id }) => {
    // The published blend looks 10 and 20 m, and local dominance looks for spread mounds from eye height.
    if (id === 'combined' || id === 'local-dominance') return cell * LEAST_CELLS <= 20
    if (id === 'topographic-position') return cell * LEAST_CELLS <= 100
    return !isSized(id) || reliefSizes(cell).length > 0
  }).map(({ id, label, summary, ends }) => ({
    view: id,
    label,
    summary,
    ends,
    // Standing out reads three scales, the smallest 1 to 5 m; past that only its broad one is real.
    ...(cell > (id === 'topographic-position' ? COLOURS_CELL : 5) ? COARSE_WORDS[id] : undefined),
  }))
}

export const reliefChoice = (view: ReliefView, cell: number) => reliefChoices(cell).find((c) => c.view === view)

export function reliefPresets(cell: number): readonly ReliefPreset[] {
  const views = new Set(reliefChoices(cell).map((c) => c.view))
  const sizes = reliefSizes(cell)
  return RELIEF_PRESETS.filter(
    ({ settings }) =>
      views.has(settings.view) &&
      (!isSized(settings.view) || sizes.includes(settings.radius ?? DEFAULT_RELIEF_SETTINGS.radius)),
  )
}

/** The state as this grid can draw it: a view it can carry, at a size and scale it can carry. */
export function fitRelief(state: ReliefLensState, cell: number): ReliefLensState {
  const choices = reliefChoices(cell)
  if (!choices.some((c) => c.view === state.settings.view)) return startRelief(cell)
  const sizes = reliefSizes(cell)
  const { settings } = state
  const size = sizes.reduce(
    (best, m) => (Math.abs(m - settings.radius) < Math.abs(best - settings.radius) ? m : best),
    sizes[0] ?? settings.radius,
  )
  const positionScale = cell <= COLOURS_CELL ? 'colours' : 'broad'
  const sized = withSize(size)
  if (
    settings.positionScale === positionScale &&
    Object.entries(sized).every(([name, value]) => settings[name as keyof ReliefSettings] === value)
  )
    return state
  return { ...state, settings: { ...settings, ...sized, positionScale } }
}

/** The clearest first picture: the combined view on fine ground, all-round light on coarse. */
export const startRelief = (cell: number): ReliefLensState =>
  fitRelief(applyPreset(DEFAULT_RELIEF_LENS, reliefPresets(cell)[0]), cell)

/** Cell sizes come out of a map projection, so 1.03 reads as 1. */
export const metresText = (metres: number) =>
  (metres < 10 ? Math.round(metres * 10) / 10 : Math.round(metres)).toLocaleString().replace(/\.0$/, '') + ' m'

/** What the ground's cells leave out, for the foot of the controls. */
export function groundNote(cell: number): string {
  const every = 'One height every ' + metresText(cell > 20 ? Math.round(cell / 5) * 5 : Math.round(cell)) + '.'
  const least = metresText(Math.round((cell * LEAST_CELLS) / 5) * 5)
  if (cell <= COLOURS_CELL) return every + ' Banks, ditches, old roads and terraces can show.'
  if (cell <= 5) return every + ' Banks and roads narrower than about ' + least + ' are missing.'
  return (
    every +
    ' This is coarse ground: ridges, gullies and benches show, but nothing narrower than about ' +
    least +
    '. Banks, ditches and old roads are not in it.'
  )
}

/** A water level's slider: whole steps over the ground on show, starting a tenth of the way up. */
export function waterRange(lowest: number, highest: number) {
  const span = Math.max(1, highest - lowest)
  const step = [0.5, 1, 2, 5, 10].find((n) => span / n <= 200) ?? 20
  const min = Math.floor(lowest / step) * step,
    max = Math.max(min + step, Math.ceil(highest / step) * step)
  return { min, max, step, start: Math.min(max, min + Math.ceil(span / 10 / step) * step) }
}
