import { useMemo, useState } from 'react'
import { Route } from 'lucide-react'
import { cssPictureColour } from '@/lib/theme/picture'
import { Button } from '@/components/ui/button'
import { useRead } from '@/lib/state/web/hooks'
import { isAmenity, type Place } from './amenities'
import { nextDepartures, type Departure, type DepartureBoard } from './departures'
import { timetable, noTimetable } from './state/timetable'
import { ROUTE_COLOUR } from './tripLine'
import { corridorData } from '../corridorData'

const scheduleUrl = corridorData('city-8km/departures/schedule.json')

function tripKey(id: string, ride: Departure) {
  return [id, ride.serviceDay, ride.time, ride.route, ride.headsign].join('|')
}

/** Use the live clock when the user is previewing a different hour of sunlight. */
export function useStopTimes(place: Place | undefined, now: number) {
  const id =
    place && isAmenity(place) && place.amenity === 'transit'
      ? place.facts.find(([name]) => name === 'Stop ID')?.[1]
      : undefined
  const read = useRead(id ? timetable(scheduleUrl) : noTimetable)
  const [chosen, choose] = useState<{ stop: string; key: string | null } | null>(null)
  const board = useMemo(() => (id && read.data ? nextDepartures(read.data, id, now) : null), [read.data, id, now])
  if (!id) return null
  const rides = board?.departures ?? []
  const key = chosen?.stop === id ? chosen.key : undefined
  // Drop an expired trip as soon as it leaves the board. A user can also hide the trace.
  const ride = key === null ? undefined : (rides.find((item) => tripKey(id, item) === key) ?? rides[0])
  const paths = ride?.paths.length ? ride.paths : null
  return {
    id,
    board,
    error: read.error,
    retry: read.retry,
    paths,
    active: paths ? ride : undefined,
    toggle: (item: Departure) => choose({ stop: id, key: item === ride ? null : tripKey(id, item) }),
  }
}
export type StopTimes = ReturnType<typeof useStopTimes>

function emptyBoard(board: DepartureBoard) {
  if (board.status === 'before') return 'This timetable starts on ' + board.first + '.'
  if (board.status === 'expired') return 'This timetable ended on ' + board.last + '.'
  if (board.status === 'unknown') return 'This stop is missing from the timetable.'
  return board.servesToday ? 'No more scheduled pickups today.' : 'No pickups scheduled today.'
}

export function Departures({ times, reveal }: { times: NonNullable<StopTimes>; reveal?: () => void }) {
  const { id, board, active, toggle, retry, error } = times
  return (
    <section className="city-trips" aria-label="Scheduled departures">
      <h3>
        Scheduled departures <span>PG time</span>
      </h3>
      {!board ? (
        error ? (
          <p role="alert">
            Timetable unavailable.{' '}
            <Button variant="link" size="xs" onClick={retry}>
              Retry timetable
            </Button>
          </p>
        ) : (
          <p role="status">Loading departures…</p>
        )
      ) : board.departures.length === 0 ? (
        <p>{emptyBoard(board)}</p>
      ) : (
        <>
          <p>BC Transit · {board.day} · Times may change.</p>
          {board.departures.map((item, index) => {
            const traced = active === item
            return (
              <Button
                key={tripKey(id, item) + '|' + index}
                variant="ghost"
                size="sm"
                disabled={!item.paths.length}
                aria-pressed={traced}
                className="city-trip"
                onClick={() => toggle(item)}
              >
                <time dateTime={board.day + 'T' + item.time}>
                  {item.approximate && <span aria-label="Approximate">≈</span>}
                  {item.time}
                </time>
                <span>
                  {item.route}
                  {item.headsign && ' · ' + item.headsign}
                </span>
                <Route
                  size={14}
                  aria-hidden="true"
                  style={{ color: traced ? cssPictureColour(ROUTE_COLOUR) : undefined }}
                />
              </Button>
            )
          })}
          <p>
            {active ? (
              <>
                <i style={{ background: cssPictureColour(ROUTE_COLOUR) }} /> Route {active.route} from this stop within
                the city view.
              </>
            ) : (
              'Choose a departure to see its route where mapped.'
            )}
            {board.departures.some((item) => item.approximate) && ' ≈ Estimated time.'}
          </p>
          <p>Published schedule only. Real-time arrivals and cancellations are unavailable.</p>
          {active && reveal && (
            <Button variant="secondary" size="xs" touchSize="sm" onClick={reveal}>
              View route on map
            </Button>
          )}
        </>
      )}
    </section>
  )
}
