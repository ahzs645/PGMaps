// Fit the current selection rather than rendering 16 maps and hiding unused ones.
export function layoutFor(total: number, max: number, first: number, focus: number | null, portrait: boolean) {
  const capacity = focus === null ? max * max : 1
  const page = Math.floor((focus ?? first) / capacity)
  const pages = Math.ceil(total / capacity)
  const start = capacity * page
  const count = Math.min(capacity, total - start)
  const wide = Math.ceil(Math.sqrt(count))
  const narrow = Math.ceil(count / wide)
  const [cols, rows] = portrait ? [narrow, wide] : [wide, narrow]
  return { cols, rows, start, count, page, pages, capacity }
}
