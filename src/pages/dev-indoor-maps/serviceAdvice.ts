import type { Destination } from './campusJourney'
import { readableHours } from './hoursText'
import { hoursText, reviewDate, writeCampusTime } from './openHours'
import { placeNumber, type Offices } from './offices'

export type ServiceAdvice = {
  name: string
  /** The public service and the exact arrival sign, including in a folded phone panel. */
  destination: string
  details: string
  url: string
}

/** The public counter's posted schedule is independent of entrance rules, lift status and actual service. */
export function serviceAdvice(
  offices: Offices | undefined,
  to: Destination | undefined,
  departure?: number,
  minutes = 0,
): ServiceAdvice | undefined {
  if (!offices || !to) return
  const services = offices
    .at(to)
    .flatMap(({ group }) => (group && ['service', 'food', 'library', 'student'].includes(group.kind) ? [group] : []))
  if (services.length !== 1) return
  const [group] = services
  const number = placeNumber(to)
  const destination = group.name.includes(number) ? group.name : group.name + ' · ' + number
  const room = group.rooms?.find((r) => r.room === number)
  const desk =
    room?.what || ('description' in to && /^(reception|front desk)$/i.test(to.description) ? to.description : '')
  const name = [group.name, desk && !group.name.includes(desk) && desk].filter(Boolean).join(' · ')
  const schedule = readableHours(group.hours)
  const at = departure === undefined ? undefined : new Date(departure + minutes * 60_000)
  const checked = schedule?.checked
  const arrival = at && Number.isFinite(at.getTime()) ? writeCampusTime(at) : undefined
  const review = checked && arrival && reviewDate(checked, arrival.slice(0, 10))
  if (!at || !arrival || !schedule?.source || !checked || review) {
    const last = review === 'old' ? ' Last checked ' + checked + '.' : ''
    return {
      name,
      destination,
      details: 'Service hours unconfirmed.' + last + ' Check with the service before visiting.',
      url: group.url,
    }
  }
  return {
    name,
    destination,
    details: ['Listed service hours at ' + arrival.slice(11), hoursText(schedule, at), 'Checked ' + checked].join(
      ' · ',
    ),
    url: schedule.source.startsWith('https://') ? schedule.source : group.url,
  }
}
