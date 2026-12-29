export const markingRules = {
  all: 'All stems',
  below30: 'Smallest first · 30% basal area',
  prop30: 'Seeded random · 30% basal area',
  dbh40: 'Diameter ≥ 40 cm',
}
export const landingNames = { NW: 'Northwest', MID: 'Middle', SE: 'Southeast' }
export type TreeRule = keyof typeof markingRules
export type Landing = keyof typeof landingNames
export type View = 'overhead' | 'west' | 'east'
export type Routes = 'skidder' | 'both' | 'none'

type Point = { x: number; y: number }
export type Stem = Point & {
  tree_id: string
  dbh_cm: number
  height_m: number
  species_code: string
  volume_m3: number
}
export interface EventRecord {
  machine: string
  type: string
  start_s: number
  end_s: number
  x0: number
  y0: number
  x1: number
  y1: number
}
export interface TreeRun {
  key: TreeRule
  site: Landing
  landing: Point
  cut: number
  retained: number
  ba_removed_pct: number
  retained_ba_m2: number
  volume_m3: number
  makespan_s: number
  skidder_distance_m: number
  loads: number
  dispatched_m3: number
  residual_m3: number
  trees: { tree_id: string; processed_s: number; logs: number }[]
  events: EventRecord[]
  truck_events: EventRecord[]
}
export interface TreeCase {
  source: string
  crs: string
  seed: number
  trees: Stem[]
  cells?: { id: string; shape: [number, number][][][] }[]
  runs: TreeRun[]
}

export const decimal = (n: number, places = 1) =>
  n.toLocaleString('en-CA', { minimumFractionDigits: places, maximumFractionDigits: places })
export function elapsed(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}

// Work from timestamps on every seek, including if the user moves backwards.
// Only the travel events have a route. Positions interpolate between recorded
// endpoints in these flat runs. Terrain paths are in a separate experiment.
export function machineAt(events: EventRecord[], machine: string, seconds: number) {
  let position: Point | undefined
  const travel: { start: Point; end: Point; empty: boolean }[] = []
  for (const e of events) {
    if (e.machine !== machine || seconds < e.start_s) continue
    const ratio = seconds >= e.end_s ? 1 : (seconds - e.start_s) / (e.end_s - e.start_s)
    position = { x: e.x0 + ratio * (e.x1 - e.x0), y: e.y0 + ratio * (e.y1 - e.y0) }
    if (e.type.startsWith('travel')) {
      travel.push({ start: { x: e.x0, y: e.y0 }, end: position, empty: e.type === 'travel_empty' })
    }
  }
  return { position, travel }
}

// Orthographic projection of the same flat stand in all 12 treatments.
// The vertical and horizontal axes have the same scale in projected metres.
// Include every landing, cell outline and treetop when fitting the diagram.
export function standProjection(data: TreeCase, view: View) {
  const overhead = view === 'overhead'
  const angle = overhead ? 0 : view === 'west' ? -Math.PI / 6 : Math.PI / 4
  const tilt = overhead ? 0 : Math.PI / 3
  const rotate = ({ x, y }: Point, z = 0) => ({
    x: x * Math.cos(angle) - y * Math.sin(angle),
    y: -(y * Math.cos(angle) + x * Math.sin(angle)) * Math.cos(tilt) - z * Math.sin(tilt),
  })
  const points = [
    ...data.trees.flatMap((t) => [rotate(t), rotate(t, t.height_m)]),
    ...data.runs.map((run) => rotate(run.landing)),
    ...(data.cells ?? []).flatMap((cell) => cell.shape.flat(2).map(([x, y]) => rotate({ x, y }))),
  ]
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const xMin = Math.min(...xs)
  const yMin = Math.min(...ys)
  const width = Math.max(1, Math.max(...xs) - xMin)
  const height = Math.max(1, Math.max(...ys) - yMin)
  const scale = Math.min(494 / width, 338 / height)
  const project = (p: Point) => {
    const { x, y } = rotate(p)
    return { x: 280 + (x - xMin - width / 2) * scale, y: 192 + (y - yMin - height / 2) * scale }
  }
  const stems = data.trees
    .map((stem) => ({
      ...project(stem),
      stem,
      height: stem.height_m * scale * Math.sin(tilt),
      // Diagram widths are symbolic. The input has diameters, but no measured crown shapes.
      radius: overhead ? Math.max(3, stem.dbh_cm / 6) : Math.max(3, (0.65 + stem.dbh_cm * 0.039) * scale),
    }))
    .sort((a, b) => a.y - b.y)
  return { project, stems, scale }
}
