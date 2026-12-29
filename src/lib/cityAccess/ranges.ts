import { shortfall, type Modes } from './measures'
import { needOf, type Need } from './need'
import type { CityAccess, Season, ServiceTimes, ShareRange } from './types'

/** The ways of getting about a range is kept for. Walking always counts. */
export const MODES: Modes[] = [false, true].flatMap((cycle) => [false, true].map((bus) => ({ walk: true, bus, cycle })))

export const withinShare = (need: Need, limit: number) =>
  1 - shortfall(need.minutes, need.people, need.standard, limit).rate

/** The least and most of the share within a standard over runs with other assumptions, for each of `MODES`. */
export function rangesOver(city: CityAccess, needs: string[], season: Season, runs: ServiceTimes[][]) {
  const shares = runs.map((run) => {
    const other = {
      ...city,
      services: city.services.map((service, i) => ({ ...service, times: { ...service.times, [season]: run[i] } })),
    }
    return needs.map((id) =>
      MODES.map((modes) => withinShare(needOf(other, id, modes, season), city.built.limitMinutes)),
    )
  })
  return Object.fromEntries(
    needs.map((id, n) => [
      id,
      MODES.map((modes, m): ShareRange => {
        // The published figure is one of the runs, so it is never outside its own range.
        const all = [
          withinShare(needOf(city, id, modes, season), city.built.limitMinutes),
          ...shares.map((run) => run[n][m]),
        ]
        return [Math.min(...all), Math.max(...all)].map((share) => Math.round(share * 1000) / 1000) as ShareRange
      }),
    ]),
  )
}

export const rangeOf = ({ ranges }: CityAccess, need: string, { bus, cycle }: Modes, season: Season) =>
  ranges[season][need][MODES.findIndex((modes) => modes.bus === bus && modes.cycle === cycle)]
