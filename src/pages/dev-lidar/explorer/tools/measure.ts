import type { MeasureKind } from '@/components/ui/map-measure'
import type { SketchController } from '@/components/ui/use-sketch'
import type { SceneSketchShape } from '@/lib/geo/mapSketch'
import type { Cloud, Coordinates } from '../cloud'
import { num } from '../viewState'

/** What a few points of the scene measure, all in metres, square metres and degrees. */
export interface SceneStats {
  /** Along the line, or round the polygon. */
  length: number
  /** The same seen from above. */
  plan: number
  /** From the first point to the last, up positive. */
  rise: number
  /** Area seen from above, and of the flattest surface through the points. */
  planArea: number
  area: number
  /** At the second of three points. */
  angle: number | null
}
export type SceneMeasure = SketchController<Coordinates, SceneSketchShape, SceneStats>

const from = (a: Coordinates, b: Coordinates): Coordinates => [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
const cross = (a: Coordinates, b: Coordinates): Coordinates => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]

export function sceneStats(shape: SceneSketchShape, points: readonly Coordinates[]): SceneStats | null {
  if (!points.length) return null
  const ring = shape === 'polygon' && points.length > 2
  let length = 0,
    plan = 0
  for (let i = ring ? 0 : 1; i < points.length; i++) {
    const [x, y, z] = from(points.at(i - 1)!, points[i])
    length += Math.hypot(x, y, z)
    plan += Math.hypot(x, y)
  }
  // Newell's normal. Its length is twice the area of the flattest surface, its height twice the area from above.
  const normal: Coordinates = [0, 0, 0]
  if (ring)
    for (let i = 1; i + 1 < points.length; i++) {
      const n = cross(from(points[0], points[i]), from(points[0], points[i + 1]))
      for (const k of [0, 1, 2]) normal[k] += n[k] / 2
    }
  let angle: number | null = null
  if (shape === 'angle' && points.length === 3) {
    const a = from(points[1], points[0]),
      b = from(points[1], points[2])
    const sine = Math.hypot(...cross(a, b)),
      cosine = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    if (sine || cosine) angle = (Math.atan2(sine, cosine) * 180) / Math.PI
  }
  return {
    length,
    plan,
    rise: points.at(-1)![2] - points[0][2],
    planArea: Math.abs(normal[2]),
    area: Math.hypot(...normal),
    angle,
  }
}

const metres = (v: number) => num(v, 2) + ' m'
const square = (v: number) => (v >= 10000 ? num(v / 10000, 3) + ' ha' : num(v, 2) + ' m²')

export const sceneMeasure = (cloud: Cloud): MeasureKind<SceneSketchShape, SceneStats> => ({
  shapes: [
    { value: 'line', label: 'Distance' },
    { value: 'polygon', label: 'Area' },
    { value: 'height', label: 'Height' },
    { value: 'angle', label: 'Angle' },
  ],
  hint(shape, drawing, points) {
    if (!drawing) return 'Measurement shown for this session only.'
    if (shape === 'height') return points ? 'Click the other end.' : 'Click a return at one end.'
    if (shape === 'angle')
      return ['Click a return on one side.', 'Click the corner.', 'Click a return on the other side.'][points] ?? ''
    if (points < (shape === 'line' ? 2 : 3)) return 'Click returns to add points.'
    return shape === 'line'
      ? 'Click to add points; double-click or Finish to end.'
      : 'Click the first point or double-click to close.'
  },
  readout(shape, stats) {
    const show = (ready: boolean | undefined, value: () => string) => (ready ? value() : '—')
    const line = !!stats && stats.length > 0
    if (shape === 'line')
      return [
        { label: 'Length', value: show(line, () => metres(stats!.length)) },
        { label: 'Horizontal', value: show(line, () => metres(stats!.plan)) },
        { label: 'Δ height', value: show(line, () => metres(stats!.rise)), title: 'From the first point to the last' },
      ]
    if (shape === 'height')
      return [
        { label: 'Δ height', value: show(line, () => metres(Math.abs(stats!.rise))) },
        { label: 'Horizontal', value: show(line, () => metres(stats!.plan)) },
        {
          label: 'Slope',
          value: show(line, () => num((Math.atan2(Math.abs(stats!.rise), stats!.plan) * 180) / Math.PI, 1) + '°'),
        },
      ]
    if (shape === 'angle')
      return [
        {
          label: 'Angle',
          value: show(stats?.angle !== null && stats?.angle !== undefined, () => num(stats!.angle!, 1) + '°'),
        },
      ]
    const area = !!stats && stats.area > 0
    return [
      { label: 'Plan area', value: show(area, () => square(stats!.planArea)), title: 'Seen from straight above' },
      { label: 'Surface', value: show(area, () => square(stats!.area)), title: 'The flat surface nearest the points' },
      { label: 'Perimeter', value: show(line, () => metres(stats!.length)) },
    ]
  },
  columnWidth: '10rem',
  help:
    'Measures between the returns you click, in the plot’s own metres. ' +
    (cloud.local && !cloud.local.normalized
      ? 'Heights are the recorded elevations.'
      : 'Heights are above the ground, so the slope of the ground is left out.') +
    ' From the keyboard, move the scene with the arrow keys and press Enter for the return in the middle. Backspace takes a point back and Shift + Enter finishes. The measurement is not saved.',
  finish: (shape) => (shape === 'polygon' ? 'Close polygon' : 'Finish line'),
})

/** The values in one sentence, for a screen reader. */
export function measureNotice(cloud: Cloud, { state, stats }: Pick<SceneMeasure, 'state' | 'stats'>) {
  const kind = sceneMeasure(cloud)
  const values = kind
    .readout(state.shape, stats)
    .filter(({ value }) => value !== '—')
    .map(({ label, value }) => label + ' ' + value)
  return [kind.hint(state.shape, state.mode === 'drawing', state.points.length), ...values].filter(Boolean).join(' ')
}
