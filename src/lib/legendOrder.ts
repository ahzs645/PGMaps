/** What a legend row's sample is: a point, a line (solid or dashed) or an area. */
export type LegendKind = 'point' | 'line' | 'area'

/**
 * A legend's rows with each kind together, points with points and lines with lines. The kind that comes
 * first stays first, and rows of one kind keep their order, so the classes of a scale never move.
 * `order` names rows to put first, in that order; `'given'` keeps every row where it was written.
 */
export function legendOrder<T>(
  rows: readonly T[],
  kindOf: (row: T) => LegendKind | undefined,
  order?: 'given' | readonly string[],
  nameOf?: (row: T) => string | undefined,
): T[] {
  if (order === 'given') return [...rows]
  const first = (order ?? []).flatMap((name) => rows.filter((row) => nameOf?.(row) === name))
  const groups = new Map<LegendKind | undefined, T[]>()
  for (const row of rows) {
    if (first.includes(row)) continue
    const kind = kindOf(row)
    groups.set(kind, [...(groups.get(kind) ?? []), row])
  }
  // Notes, ramps and sections have no kind: they follow the rows.
  const rest = groups.get(undefined) ?? []
  groups.delete(undefined)
  return [...first, ...[...groups.values()].flat(), ...rest]
}
