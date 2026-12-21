import type { Metric, Point, Tract } from '../../../standalone/atlas/src/model'

// Each project owns one cursor. Only its readouts and an open table need
// to subscribe. Crossing an area should not rebuild the entire workspace.
export function createAreaCursor(initial?: Tract) {
  let area = initial
  const listeners = new Set<() => void>()
  return {
    read: () => area,
    move(next?: Tract) {
      if (area === next) return
      area = next
      for (const listener of listeners) listener()
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

// A polygon's box centre can be in an adjacent DA or a hole. Intersect a scan
// line between vertex heights and choose the middle of the widest inside span.
export function areaPoint(area: Pick<Tract, 'rings'>): Point | undefined {
  const heights = new Set<number>()
  for (const ring of area.rings) {
    for (let i = 1; i < ring.length; i += 2) heights.add(ring[i])
  }
  const sorted = [...heights].sort((a, b) => a - b)
  let width = 0
  let result: Point | undefined
  for (let k = 1; k < sorted.length; k++) {
    const y = (sorted[k - 1] + sorted[k]) / 2
    const hits: number[] = []
    for (const path of area.rings) {
      for (let i = 0, j = path.length - 2; i < path.length; j = i, i += 2) {
        if (path[i + 1] > y === path[j + 1] > y) continue
        hits.push(path[i] + ((y - path[i + 1]) * (path[j] - path[i])) / (path[j + 1] - path[i + 1]))
      }
    }
    hits.sort((a, b) => a - b)
    for (let i = 1; i < hits.length; i += 2) {
      const length = hits[i] - hits[i - 1]
      if (length > width) {
        width = length
        result = { x: (hits[i] + hits[i - 1]) / 2, y }
      }
    }
  }
  return result
}

// Both tables use the selected order and raw values, including nulls. Only
// displayed values are formatted. The CSV header carries the unit instead.
export function linkedColumns(metrics: Metric[], selected: number[]) {
  return selected.map((index) => {
    const metric = metrics[index]
    const unit =
      metric.unit === 'percent'
        ? ' (%)'
        : metric.unit === 'money'
          ? ' ($)'
          : metric.unit === 'density'
            ? ' (per km²)'
            : ''
    return { metric, exportHeader: metric.title + unit, value: (row: Tract) => row.values[index] }
  })
}
