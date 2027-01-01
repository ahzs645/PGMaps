import { bisectRight } from 'd3'
import { ecdfSteps } from '../../../../vendor/graph-kit/src/ecdf'
import type { CampusStats, RoomStat, StatProfile } from '../campusStatsTypes'
import { reached, roomId, type Reached } from '../campusStatsView'

// Distances are measured to a millimetre. Remove sub-microsecond summation noise so
// e.g. 60 m at 1.2 m/s counts at 50 s, even if the edges add to 50.00000000000001 s.
const measured = (seconds: number) => Math.round(seconds * 1e6) / 1e6

/** The public network can leave a room out of one walk, or both. Keep it in the denominator. */
export function timeBudget(stats: Pick<CampusStats, 'rooms' | 'field'>, profile: StatProfile) {
  const total = stats.rooms.length
  const ordered = (rows: readonly RoomStat[]) =>
    rows
      .filter(reached)
      .filter((r) => Number.isFinite(r.seconds) && r.seconds >= 0)
      .sort((a, b) => a.seconds - b.seconds)
  const washrooms = ordered(stats.field('washroom', profile))
  const exits = ordered(stats.field('exit', profile))
  if (!total || (!washrooms.length && !exits.length)) return
  const longest = measured(Math.max(washrooms.at(-1)?.seconds ?? 0, exits.at(-1)?.seconds ?? 0))
  const end = Math.max(60, Math.ceil(longest / 30) * 30)
  const percent = (count: number) => (100 * count) / total

  // The ECDF is over known times. Scale by the share with a route so the plateau means
  // the same as the last count in the readout, including when a destination has no walks.
  function curve(rows: Reached[]) {
    const times = rows.map((r) => measured(r.seconds))
    const points = times.length
      ? ecdfSteps(times, 0, end).map(([x, p]) => ({ x, y: p * percent(times.length) }))
      : [
          { x: 0, y: 0 },
          { x: end, y: 0 },
        ]
    return {
      points,
      at(seconds: number) {
        const count = bisectRight(times, seconds)
        return { count, percent: percent(count) }
      },
    }
  }

  // These are separate trips from the same room. The later arrival sets its threshold.
  const byRoom = new Map(washrooms.map((r) => [roomId(r.room), r]))
  const pairs = exits
    .flatMap((exit) => {
      const washroom = byRoom.get(roomId(exit.room))
      return washroom ? [{ exit, washroom, time: measured(Math.max(exit.seconds, washroom.seconds)) }] : []
    })
    .sort((a, b) => a.time - b.time)
  const thresholds = pairs.map((pair) => pair.time)
  const washroom = curve(washrooms)
  const exit = curve(exits)
  return {
    total,
    end,
    washroom,
    exit,
    unconfirmed: washrooms.some((r) => r.unconfirmedLift) || exits.some((r) => r.unconfirmedLift),
    at(seconds: number) {
      const both = bisectRight(thresholds, seconds)
      return {
        washroom: washroom.at(seconds),
        exit: exit.at(seconds),
        both,
        example: both ? pairs[both - 1] : undefined,
      }
    },
  }
}
