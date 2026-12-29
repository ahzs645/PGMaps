import { bestMinutes, mainReason, type Modes, type Reason } from './measures'
import type { CityAccess, Season, Service } from './types'

/** The three services an everyday round needs at once. */
export const EVERYDAY = 'everyday'

/** What is being asked of every block: one service, or all the everyday ones. */
export type Need = {
  id: string
  label: string
  /** Reads after "can reach". */
  noun: string
  standard: number
  /** People counted at each block. */
  people: number[]
  /** Whom `people` counts. */
  counted: string
  /** Minutes to the last of the services, `Infinity` where one is out of reach. */
  minutes: number[]
  reason: Reason[]
}

const COUNTED = { everyone: 'people', elementary: 'children aged 5–12', secondary: 'teenagers aged 13–17' } as const

export const walkSpeed = ({ built }: CityAccess, season: Season) =>
  season === 'winter' ? built.winterWalkKmh : built.walkKmh

export function needOf(city: CityAccess, id: string, modes: Modes, season: Season): Need {
  const everyday = city.services.filter((service) => service.everyday)
  const one = city.services.find((service) => service.id === id)
  const services: Service[] = one ? [one] : everyday
  const { who } = services[0]
  const walkKmh = walkSpeed(city, season)
  const worst = city.blocks.people.map((_, block) => {
    let last = { over: -Infinity, minutes: 0, reason: 'met' as Reason }
    for (const service of services) {
      const minutes = bestMinutes(service.times[season], block, modes)
      const over = minutes - service.standard
      if (over > last.over)
        last = { over, minutes, reason: mainReason(service.times[season], block, service.standard, modes, walkKmh) }
    }
    return last
  })
  return {
    id: one?.id ?? EVERYDAY,
    label: one?.label ?? 'All three everyday services',
    noun: one?.noun ?? 'a supermarket, a clinic and a pharmacy',
    standard: services[0].standard,
    people: { everyone: city.blocks.people, elementary: city.blocks.elementary, secondary: city.blocks.secondary }[who],
    counted: COUNTED[who],
    minutes: worst.map((row) => row.minutes),
    reason: worst.map((row) => row.reason),
  }
}

/** Counted people by reason, the most common first. */
export function peopleByReason(need: Need): { reason: Reason; people: number }[] {
  const totals = new Map<Reason, number>()
  need.reason.forEach((reason, i) => totals.set(reason, (totals.get(reason) ?? 0) + need.people[i]))
  return [...totals]
    .map(([reason, people]) => ({ reason, people }))
    .filter((row) => row.people > 0)
    .sort((a, b) => b.people - a.people)
}

/** Neighbourhoods by counted people beyond the standard, the most first. */
export function peopleByArea(need: Need, areas: string[]): { area: string; missing: number; people: number }[] {
  const totals = new Map<string, { area: string; missing: number; people: number }>()
  areas.forEach((area, i) => {
    if (!area) return
    const row = totals.get(area) ?? { area, missing: 0, people: 0 }
    row.people += need.people[i]
    if (need.reason[i] !== 'met') row.missing += need.people[i]
    totals.set(area, row)
  })
  return [...totals.values()].sort((a, b) => b.missing - a.missing)
}
