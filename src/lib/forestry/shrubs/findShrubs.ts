/**
 * Where the shrubs stand on ground the inventory only gives a percentage for (`docs/forestry-shrub-finder.md`).
 *
 * Three steps, each optional: laser heights say what is shrub-high; infrared (NDVI) can add green ground the laser saw
 * as too low; and the recorded percentage can say how much is still missing, which is then put on the likeliest cells.
 * The first is what BC's inventory backs up; the page shows how each one scores against it.
 *
 * Pure: no DOM, no network.
 */

/** What one cell was found to be. */
export const SHRUB_CELL = {
  /** Outside the polygon, or no laser height there. */
  none: 0,
  low: 1,
  tree: 2,
  /** Shrub-high by the laser. */
  laser: 3,
  /** Too low for the laser's step, but green. */
  green: 4,
  /** Placed so the total reaches the recorded percentage. */
  filled: 5,
} as const

/** Square cells in rows from the north. */
export type ShrubGrid = {
  width: number
  height: number
  /** Height above ground, metres; NaN where there is no reading. */
  heights: Float32Array
  /** Sentinel-2 NDVI, 0–1. */
  ndvi: Float32Array
  inside: Uint8Array
}

export type ShrubRule = {
  /** The laser's band: at least this high, and below `ceilingMeters`. */
  floorMeters: number
  ceilingMeters: number
  /** Also take lower ground at least this green; null leaves the step out. */
  greenNdvi: number | null
}

/** The rule in the TerraTrace video (Day 54), tuned there on Californian chaparral. */
export const VIDEO_RULE: ShrubRule = { floorMeters: 0.5, ceilingMeters: 5, greenNdvi: 0.6 }

export const BC_FLOOR_METERS = 1
/** The ceiling never drops below this, and rises to three times the recorded height: BC's slide alder passes 5 m. */
export const BC_LEAST_CEILING_METERS = 5
export const BC_CEILING_PER_RECORDED_HEIGHT = 3

/**
 * The rule fitted to BC's inventory: half the measured polygons chose these numbers and the other half scored them. No
 * green step, because at 10 m a herb meadow is as green as a thicket.
 */
export function bcShrubRule(recordedHeightMeters: number | null): ShrubRule {
  return {
    floorMeters: BC_FLOOR_METERS,
    ceilingMeters: Math.max(BC_LEAST_CEILING_METERS, BC_CEILING_PER_RECORDED_HEIGHT * (recordedHeightMeters ?? 0)),
    greenNdvi: null,
  }
}

export type FoundShrubs = {
  /** `SHRUB_CELL` values, one per cell. */
  cells: Uint8Array
  /** Cells inside the polygon with a laser height: what every share is of. */
  readCells: number
  /** Percent of the read cells, by how each was found. */
  laserPercent: number
  greenPercent: number
  filledPercent: number
  treePercent: number
  /** All the shrub together. */
  shrubPercent: number
}

function counted(cells: Uint8Array): FoundShrubs {
  const counts = new Array<number>(6).fill(0)
  for (const cell of cells) counts[cell] += 1
  const readCells = cells.length - counts[SHRUB_CELL.none]
  const percent = (count: number) => (readCells ? (100 * count) / readCells : 0)
  return {
    cells,
    readCells,
    laserPercent: percent(counts[SHRUB_CELL.laser]),
    greenPercent: percent(counts[SHRUB_CELL.green]),
    filledPercent: percent(counts[SHRUB_CELL.filled]),
    treePercent: percent(counts[SHRUB_CELL.tree]),
    shrubPercent: percent(counts[SHRUB_CELL.laser] + counts[SHRUB_CELL.green] + counts[SHRUB_CELL.filled]),
  }
}

/** Every cell of the polygon sorted into tree, shrub and low ground by `rule`. */
export function findShrubs(grid: ShrubGrid, rule: ShrubRule): FoundShrubs {
  const cells = new Uint8Array(grid.heights.length)
  for (let index = 0; index < cells.length; index += 1) {
    const height = grid.heights[index]
    if (!grid.inside[index] || !Number.isFinite(height)) continue
    if (height >= rule.ceilingMeters) cells[index] = SHRUB_CELL.tree
    else if (height >= rule.floorMeters) cells[index] = SHRUB_CELL.laser
    else if (rule.greenNdvi !== null && grid.ndvi[index] >= rule.greenNdvi) cells[index] = SHRUB_CELL.green
    else cells[index] = SHRUB_CELL.low
  }
  return counted(cells)
}

/** Below this the laser's reading is its own noise over bare ground, so no shrub is put there. */
export const LEAST_FILL_METERS = 0.25

/**
 * Adds cells until the shrub reaches `recordedPercent`, tallest low cells first and the greener of two as tall. Never
 * takes any away, and stops when no low cell stands `LEAST_FILL_METERS` high: what is still short is reported by
 * `shrubPercent`, not made up. The amount is the inventory's here, so a filled map says nothing about whether it is
 * right.
 */
export function fillToRecorded(grid: ShrubGrid, found: FoundShrubs, recordedPercent: number): FoundShrubs {
  const wanted = Math.round((Math.min(100, Math.max(0, recordedPercent)) / 100) * found.readCells)
  const have = Math.round((found.shrubPercent / 100) * found.readCells)
  if (have >= wanted) return found
  const candidates: number[] = []
  for (let index = 0; index < found.cells.length; index += 1)
    if (found.cells[index] === SHRUB_CELL.low && grid.heights[index] >= LEAST_FILL_METERS) candidates.push(index)
  candidates.sort((a, b) => grid.heights[b] - grid.heights[a] || grid.ndvi[b] - grid.ndvi[a] || a - b)
  const cells = found.cells.slice()
  for (const index of candidates.slice(0, wanted - have)) cells[index] = SHRUB_CELL.filled
  return counted(cells)
}

/** One inventory polygon as counts of cells by height, so any rule can be scored without its pictures. */
export type ShrubPlot = {
  id: number
  area: string
  /** The inventory's class: low or tall shrub. */
  cover: 'SL' | 'ST'
  lng: number
  lat: number
  recordedPercent: number
  recordedHeightMeters: number | null
  herbPercent: number | null
  treePercent: number | null
  referenceYear: number | null
  cells: number
  /** Below one step, then one step each, the last with everything taller. */
  heights: number[]
  /** The same counts among cells at least as green as each of the document's `greenSteps`. */
  green: number[][]
}

export type ShrubPlots = {
  heightStepMeters: number
  greenSteps: number[]
  examples: number[]
  scenes: Record<string, { id: string; date: string }>
  polygonsRead: number
  refused: Record<string, number>
  plots: ShrubPlot[]
}

/** The shrub a rule finds in a plot, percent. Heights and greenness are read to the document's own steps. */
export function plotShrubPercent(
  plot: ShrubPlot,
  rule: ShrubRule,
  steps: Pick<ShrubPlots, 'heightStepMeters' | 'greenSteps'>,
) {
  const bin = (meters: number) => Math.min(plot.heights.length - 1, Math.round(meters / steps.heightStepMeters))
  const sum = (counts: number[], from: number, to: number) =>
    counts.slice(from, to).reduce((total, count) => total + count, 0)
  const floor = bin(rule.floorMeters)
  let found = sum(plot.heights, floor, bin(rule.ceilingMeters))
  if (rule.greenNdvi !== null) {
    const least = rule.greenNdvi
    const step = steps.greenSteps.reduce(
      (best, value, index) => (Math.abs(value - least) < Math.abs(steps.greenSteps[best] - least) ? index : best),
      0,
    )
    found += sum(plot.green[step], 0, floor)
  }
  return plot.cells ? (100 * found) / plot.cells : 0
}

/** Even ids chose the BC rule's numbers; odd ones never did, so only they say how well it does. */
export const isHeldOut = (plot: Pick<ShrubPlot, 'id'>) => plot.id % 2 === 1

export type ShrubScore = {
  plots: number
  /** Mean distance from the recorded percentage, in points. */
  meanMiss: number
  /** Mean of found less recorded: below 0 finds too little. */
  bias: number
  correlation: number
  /** The mean miss of always answering the plots' median: a rule no better than this has found nothing. */
  guessMiss: number
}

export function scoreShrubRule(
  plots: readonly ShrubPlot[],
  ruleFor: (plot: ShrubPlot) => ShrubRule,
  steps: Pick<ShrubPlots, 'heightStepMeters' | 'greenSteps'>,
): ShrubScore | null {
  if (!plots.length) return null
  const mean = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length
  const found = plots.map((plot) => plotShrubPercent(plot, ruleFor(plot), steps))
  const recorded = plots.map((plot) => plot.recordedPercent)
  const ordered = [...recorded].sort((a, b) => a - b)
  const middle = ordered.length >> 1
  const median = ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2
  const [foundMean, recordedMean] = [mean(found), mean(recorded)]
  const spread = (values: number[], centre: number) => Math.sqrt(mean(values.map((value) => (value - centre) ** 2)))
  const spreads = spread(found, foundMean) * spread(recorded, recordedMean)
  return {
    plots: plots.length,
    meanMiss: mean(found.map((value, index) => Math.abs(value - recorded[index]))),
    bias: foundMean - recordedMean,
    correlation: spreads
      ? mean(found.map((value, index) => (value - foundMean) * (recorded[index] - recordedMean))) / spreads
      : 0,
    guessMiss: mean(recorded.map((value) => Math.abs(value - median))),
  }
}

/** The example pictures' bytes (RGBA) read back: red height, green NDVI, blue inside (`shrub-examples.py`). */
export function gridFromPicture(width: number, height: number, rgba: Uint8ClampedArray | Uint8Array): ShrubGrid {
  const cells = width * height
  const heights = new Float32Array(cells)
  const ndvi = new Float32Array(cells)
  const inside = new Uint8Array(cells)
  for (let index = 0; index < cells; index += 1) {
    const tall = rgba[index * 4]
    heights[index] = tall === 255 ? Number.NaN : tall / 10
    ndvi[index] = rgba[index * 4 + 1] / 250
    inside[index] = rgba[index * 4 + 2] > 127 ? 1 : 0
  }
  return { width, height, heights, ndvi, inside }
}
