import type { DisplayedColumns, ResultRow } from '@/lib/mapApps/resultTable'

/** Give each swipe a whole set of fields beside the pinned name. Column indices
 * still point at the original cells after hiding or reordering fields. */
export function resultGridLayout(columns: DisplayedColumns, viewport: number, fontScale: number) {
  const [name, ...fields] = columns
  const scale = Math.max(1, fontScale)
  // Reserve roughly half the phone for names, leaving room for a pair of
  // measurements at standard text sizes. Wider sheets can fit more fields.
  const nameWidth = fields.length
    ? Math.floor(Math.min(216 * scale, viewport * 0.5, Math.max(viewport * 0.42, viewport - 200 * scale)))
    : viewport
  const step = viewport - nameWidth
  const groups: DisplayedColumns[] = []
  let used = 0
  for (const field of fields) {
    const width = Math.min(step, Math.round(field.width * scale))
    if (!groups.length || used + width > step) {
      groups.push([])
      used = 0
    }
    groups[groups.length - 1].push({ ...field, width })
    used += width
  }
  const fitted = [{ ...name, width: nameWidth }]
  const ranges = groups.map((group) => {
    const start = fitted.length
    const free = step - group.reduce((sum, field) => sum + field.width, 0)
    const extra = Math.floor(free / group.length)
    group.forEach((field, i) => {
      const remainder = i === group.length - 1 ? free - group.length * extra : 0
      fitted.push({ ...field, width: field.width + extra + remainder })
    })
    return { start, end: fitted.length - 1 }
  })
  return { fitted, step, ranges, width: nameWidth + step * groups.length }
}

/** Merge neighbouring fields with the same missing-data reason within
 * one swipe, even when landscape also fits other columns in that group. */
export function rowFields(layout: ReturnType<typeof resultGridLayout>, missing?: ResultRow['missing']) {
  if (!missing) return layout.fitted
  const { fitted, ranges } = layout
  const cells = [fitted[0]]
  for (const { start, end } of ranges) {
    for (let i = start; i <= end; i++) {
      const field = fitted[i]
      const reason = missing[field.id]
      const previous = cells[cells.length - 1]
      if (i > start && reason && missing[previous.id] === reason)
        cells[cells.length - 1] = { ...previous, width: previous.width + field.width }
      else cells.push(field)
    }
  }
  return cells
}
