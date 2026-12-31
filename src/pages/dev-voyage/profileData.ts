import { timelineLayout } from '../../../vendor/graph-kit/src/interactive/timelineLayout'
import type { SeriesStyle } from '../../../vendor/graph-kit/src/interactive/types'
import { clearance, DURATION, frameAt, type Frame } from './voyage'

function reading(frame: Frame, draught: number) {
  return { x: frame.time, clearance: clearance(frame, draught), depth: frame.depth, level: frame.level }
}

type Measurement = SeriesStyle & { id: Exclude<keyof ReturnType<typeof reading>, 'x'> }

const clearanceColor = 'hsl(var(--chart-2))'
export const series: Measurement[] = [
  {
    id: 'clearance',
    label: 'Clearance',
    color: clearanceColor,
    strokeWidth: 2.5,
    colorFor: (value) => (value <= 0 ? 'hsl(var(--danger))' : clearanceColor),
  },
  { id: 'depth', label: 'Depth', color: 'hsl(var(--chart-3))', strokeWidth: 1.6 },
  { id: 'level', label: 'Level', color: 'hsl(var(--chart-1))', strokeWidth: 1.6 },
]

export const contact = [
  { id: 'contact', label: '', value: 0, color: 'hsl(var(--muted-foreground))', dashed: false, extendScale: true },
]

// The controlled GraphKit cursor addresses a row. Sample the interpolated model
// once per video frame so it follows the film even between recorded soundings.
const fps = 30
const frames = Array.from({ length: Math.round(DURATION * fps) + 1 }, (_, i) => frameAt(i / fps))

export function voyageProfile(draught: number) {
  const rows = frames.map((frame) => reading(frame, draught))
  // Use the whole passage and all measurements even when a line is hidden.
  const { left, nearest } = timelineLayout({ rows, series, references: contact })
  return { rows, yDomain: left, nearest }
}
