/** Relative minutes only. A link never promises the same opening on a later visit. */
export const studyLengths = [0, 30, 45, 60, 90, 120] as const
export const studyArrival = [0, 5, 10, 15, 20, 30] as const

export function readStudyLink(query: URLSearchParams) {
  if (query.get('view') !== 'study' || query.has('from') || query.has('to') || query.has('room')) return
  const minutes = (key: string, choices: readonly number[]) =>
    choices.find((value) => String(value) === query.get(key)) ?? 0
  const duration = minutes('studyFor', studyLengths)
  return { duration, after: duration ? minutes('arriveIn', studyArrival) : 0 }
}

/** Keep seat preferences, actual booking data and all room identifiers out of a study link. */
export function studyParams(search: string, visit?: { duration: number; after: number }) {
  if (!visit) {
    // Leaving the study view must not discard a new room, route or editor.
    const query = new URLSearchParams(search)
    query.delete('studyFor')
    query.delete('arriveIn')
    if (query.get('view') === 'study') query.delete('view')
    return query
  }
  // Start fresh even if someone opened the browser with a longer query.
  const query = new URLSearchParams('view=study')
  if (visit.duration && studyLengths.some((value) => value === visit.duration)) {
    query.set('studyFor', String(visit.duration))
    if (visit.after && studyArrival.some((value) => value === visit.after)) query.set('arriveIn', String(visit.after))
  }
  return query
}

/** Public, bounded values understood by both the UNBC route reader and the Field link handoff. */
export function indoorOutages(params: URLSearchParams) {
  const values = params.getAll('out').slice(0, 12)
  return [...new Set(values)].flatMap((value) => {
    const [, kind, name] = /^(lift|stairs):([\p{L}\d][\p{L}\d .,()/-]{0,63})$/u.exec(value) ?? []
    return kind ? [{ value, kind, name }] : []
  })
}
