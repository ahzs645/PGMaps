/**
 * Ways from one place to another by the timetable, from Transitous (transitous.org): a free router run by volunteers
 * on open timetables. The two points are sent there, so it is asked only when somebody presses for it. Pure and
 * DOM-free: the page does the asking.
 */
import { asRecord } from '../library/model'
import type { WayDraft } from './edits'
import type { LngLat, Vehicle } from './model'

export const TRANSITOUS_SOURCES = 'https://transitous.org/sources/'

export interface FoundLeg {
  ride: boolean
  minutes: number
  /** The line and where it is going, or a walk. */
  name: string
  vehicle?: Vehicle
  colour?: string
  from: string
  to: string
  /** By the clock there, as 09:05. */
  leaves: string
  arrives: string
}
export interface FoundWay {
  minutes: number
  leaves: string
  arrives: string
  legs: FoundLeg[]
}

/** How far the clock at a place is ahead of UTC on a day, in minutes. */
function ahead(zone: string, at: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(at)
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value)
  return Math.round(
    (Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute')) - Math.floor(at / 6e4) * 6e4) /
      6e4,
  )
}
const clock = (time: unknown, zone: string): string => {
  const at = Date.parse(String(time))
  return new Date(at + ahead(zone, at) * 6e4).toISOString().slice(11, 16)
}

/** The first guess at a clock nobody told us of: the sun's, which `zoneOf` an answer then puts right. */
const bySun = ([lng]: LngLat) => Math.round(lng / 15) * 60

export function doorToDoorUrl(from: LngLat, to: LngLat, date: string, time: string, zone?: string): string {
  const local = Date.parse(`${date}T${time}:00Z`)
  if (!Number.isFinite(local)) throw Error('Choose a day and a time.')
  const minutes = zone ? ahead(zone, local - ahead(zone, local) * 6e4) : bySun(from)
  const point = ([lng, lat]: LngLat) => `${lat.toFixed(5)},${lng.toFixed(5)}`
  return `https://api.transitous.org/api/v6/plan?${String(
    new URLSearchParams({
      fromPlace: point(from),
      toPlace: point(to),
      time: new Date(local - minutes * 6e4).toISOString(),
      numItineraries: '5',
      language: 'en',
    }),
  )}`
}

const list = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value)
    ? (value as unknown[]).flatMap((item) => {
        const record = asRecord(item)
        return record ? [record] : []
      })
    : []
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

const legsOf = (way: Record<string, unknown>) => list(way.legs)

/** The time zone the answer is in, and whether it is another one than was guessed for the question. */
export function zoneOf(answer: unknown, from: LngLat): { zone: string; guessedWrong: boolean } | undefined {
  const [way] = list(asRecord(answer)?.itineraries)
  const zone = way && text(asRecord(legsOf(way)[0]?.from)?.tz)
  if (!zone) return undefined
  try {
    return { zone, guessedWrong: ahead(zone, Date.parse(String(way.startTime))) !== bySun(from) }
  } catch {
    return undefined
  }
}

const VEHICLES: [RegExp, Vehicle][] = [
  [/BUS|COACH/, 'bus'],
  [/TRAM|FUNICULAR|AERIAL|CABLE/, 'tram'],
  [/FERRY/, 'boat'],
  [/AIRPLANE/, 'plane'],
]

/** "NIJOJOMAE", as some timetables have it, is Nijojomae on the signs. */
const stopName = (value: unknown) => {
  const name = text(value)
  return name.length > 3 && /[A-Z]/.test(name) && !/[a-z]/.test(name)
    ? name
        .toLowerCase()
        .replace(/(^|[\s(-])([a-z])/g, (_, before: string, letter: string) => before + letter.toUpperCase())
    : name
}

/** Some timetables have a number in place of a name: then whose train it is and where it goes say more. */
function lineName(leg: Record<string, unknown>): string {
  const name = text(leg.displayName) || text(leg.routeShortName) || text(leg.routeLongName)
  if (name && !/^\d{5,}$/.test(name)) return name.normalize('NFKC')
  const company = text(leg.agencyName)
  if (/^[\p{Script=Latin}\s\d.&-]+$/u.test(company)) return company
  const sign = stopName(leg.headsign)
  const what = text(leg.mode) === 'SUBWAY' ? 'Subway' : /BUS|COACH/.test(text(leg.mode)) ? 'Bus' : 'Train'
  return sign ? `${what} to ${sign}` : what
}

/** What was found, quickest first and each once: the same trains with another walk are not news. */
export function readDoorToDoor(answer: unknown, zone: string): FoundWay[] {
  const ways = list(asRecord(answer)?.itineraries).map((way): FoundWay => {
    const legs = legsOf(way).map((leg): FoundLeg => {
      const mode = text(leg.mode)
      const ride = !/^(WALK|BIKE|CAR|RENTAL|FLEX|ODM)/.test(mode)
      const colour = /^[\da-f]{6}$/i.test(text(leg.routeColor)) ? `#${text(leg.routeColor)}` : undefined
      return {
        ride,
        minutes: Math.max(1, Math.round(Number(leg.duration) / 60) || 1),
        name: ride ? lineName(leg) : 'Walk',
        vehicle: ride ? (VEHICLES.find(([known]) => known.test(mode))?.[1] ?? 'train') : undefined,
        colour,
        from: stopName(asRecord(leg.from)?.name),
        to: stopName(asRecord(leg.to)?.name),
        leaves: clock(leg.startTime, zone),
        arrives: clock(leg.endTime, zone),
      }
    })
    return {
      minutes: Math.round(Number(way.duration) / 60),
      leaves: clock(way.startTime, zone),
      arrives: clock(way.endTime, zone),
      legs,
    }
  })
  const seen = new Set<string>()
  return ways
    .filter(({ legs }) => legs.some(({ ride }) => ride))
    .sort((a, b) => a.minutes - b.minutes || (a.leaves < b.leaves ? -1 : 1))
    .filter(({ legs }) => {
      const key = legs.flatMap(({ ride, name, from, to }) => (ride ? [`${name}|${from}|${to}`] : [])).join('>')
      return !seen.has(key) && seen.add(key)
    })
}

export const rideNames = ({ legs }: FoundWay) => [...new Set(legs.flatMap(({ ride, name }) => (ride ? [name] : [])))]

/** One that was found as a way of the trip. The time between two rides is waiting. */
export function wayDraft(way: FoundWay, from: string, to: string, date: string): WayDraft {
  const by = (ride: boolean) => way.legs.reduce((sum, leg) => sum + (leg.ride === ride ? leg.minutes : 0), 0)
  const main = way.legs.filter(({ ride }) => ride).sort((a, b) => b.minutes - a.minutes)[0]
  const walk = Math.min(by(false), way.minutes)
  const stops = way.legs.flatMap(({ ride, name, from: a, to: b, leaves }) =>
    ride ? [`${leaves} ${name}, ${a} to ${b}`] : [],
  )
  return {
    from,
    to,
    title: rideNames(way).join(', ').slice(0, 120),
    minutes: way.minutes,
    walk,
    wait: Math.max(0, way.minutes - walk - by(true)),
    vehicle: main?.vehicle,
    note: `${stops.join('. ')}. Found on Transitous for ${date}.`,
  }
}
