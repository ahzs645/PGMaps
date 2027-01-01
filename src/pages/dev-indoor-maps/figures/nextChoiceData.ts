import { figureTime, placeName, roomId, type Reached } from '../campusStatsView'

const limits = [5, 15, 30, 60]
const labels = ['Up to 5 s', '>5 to 15 s', '>15 to 30 s', '>30 to 60 s', 'Over 1 min', 'One listed route']

function extraText(extra: number | undefined, group: number) {
  if (extra === undefined) return 'One listed route'
  if (!extra) return 'Same walking time'
  if (extra < 1) return 'Under 1 s longer'
  // A time just above a cutoff must not read as if it belonged to the preceding band.
  const over = group > 0 && Math.round(extra) === limits[group - 1]
  return (over ? 'Just over ' : '') + figureTime(extra) + ' longer'
}

/** One square per room with a result. The second result is a different listed place. */
export function nextChoiceData(rooms: readonly Reached[]) {
  const groups = labels.map((label) => ({ label, count: 0 }))
  const entries = rooms.map((walk) => {
    // Compare before rounding to display seconds. Remove sub-microsecond noise at exact cutoffs.
    const extra = walk.next ? Math.max(0, Math.round((walk.next.seconds - walk.seconds) * 1e6) / 1e6) : undefined
    const group = extra === undefined ? limits.length + 1 : limits.filter((end) => extra > end).length
    groups[group].count++
    return {
      id: roomId(walk.room),
      label: placeName(walk.room),
      walk,
      extra,
      group,
      extraText: extraText(extra, group),
    }
  })
  entries.sort((a, b) => a.label.localeCompare(b.label))
  const options = entries.map(({ id, label }) => ({ value: id, label }))
  entries.sort((a, b) => a.group - b.group || (a.extra ?? 0) - (b.extra ?? 0))
  const paired = entries.length - groups[limits.length + 1].count
  const largest = entries[paired - 1]?.extra
  const initial = entries.findIndex((entry) => entry.extra === largest)
  return { entries, options, groups, initial }
}

export type ChoiceEntry = ReturnType<typeof nextChoiceData>['entries'][number]
