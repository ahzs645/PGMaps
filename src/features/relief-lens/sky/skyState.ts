/**
 * What the sky pieces show, worked out from a chosen moment: no DOM, no React, no clock of its own, so the
 * phone app can use it as it is. The astronomy is the toolkit's `ancient-sky`.
 */
import {
  bodyPlace,
  brightLimbAngle,
  calendarDate,
  calendarDateLabel,
  daysInYear,
  julianDay,
  lunarPhase,
  lunarStandstill,
  riseSetAgainst,
  seasons,
  skyDate,
  starPlacer,
  yearArcs,
  type BodyPlace,
  type DiscLimb,
  type LunarPhase,
  type RiseSet,
  type SkyArc,
  type SkyArcId,
  type SkyObserver,
  type SkylineContact,
} from '@pgmaps/geo-toolkit/calculations/ancient-sky'
import { brightStars, type BrightStar } from '@pgmaps/geo-toolkit/calculations/bright-stars'

/** The skyline's altitude in degrees at a bearing, as the eye sees it. */
export type Skyline = (bearing: number) => number

/** The earliest and latest years offered: the star motions and the Moon's theory hold between them. */
export const FIRST_YEAR = -4499
export const LAST_YEAR = 2100

/** The clock times are read on, as minutes ahead of Universal Time. */
export interface SkyClock {
  offsetMinutes: number
  /** What the clock keeps: "sun time", "PST". */
  label: string
}

/** The day a place's own noon falls in the middle of: the only clock that means anything in 2500 BC. */
export const sunClock = (longitude: number): SkyClock => ({ offsetMinutes: longitude * 4, label: 'sun time' })

/** A day and time on a `SkyClock`, in the modern calendar run backwards. */
export interface SkyMoment {
  /** Astronomical year: 0 is 1 BC. */
  year: number
  /** 1 is 1 January. */
  dayOfYear: number
  /** Minutes from the clock's midnight, 0-1440. */
  minutes: number
}

export function momentJulianDay({ year, dayOfYear, minutes }: SkyMoment, clock: SkyClock): number {
  return julianDay({ year, dayOfYear, minutesUt: minutes - clock.offsetMinutes })
}

export function momentAt(jd: number, clock: SkyClock): SkyMoment {
  const { year, dayOfYear, minutesUt } = skyDate(jd + clock.offsetMinutes / 1440)
  return { year, dayOfYear, minutes: minutesUt }
}

/** A change of year, day or time that stays on the calendar: a 366th day becomes the year's last, years stop at the ends. */
export function changeMoment(moment: SkyMoment, change: Partial<SkyMoment>): SkyMoment {
  const next = { ...moment, ...change }
  const year = Math.min(LAST_YEAR, Math.max(FIRST_YEAR, Math.round(next.year)))
  return {
    year,
    dayOfYear: Math.min(daysInYear(year), Math.max(1, Math.round(next.dayOfYear))),
    minutes: Math.min(1439.999, Math.max(0, next.minutes)),
  }
}

/** `04:12` on the clock. */
export function clockLabel(minutes: number): string {
  const whole = Math.min(1439, Math.floor(minutes + 0.5))
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`
}

/** `UT −8:11`, `UT +0:00`. */
export function offsetLabel(minutes: number): string {
  const whole = Math.round(Math.abs(minutes))
  return `UT ${minutes < 0 && whole > 0 ? '−' : '+'}${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** The day in the modern calendar, and what the Julian calendar called it while that was in use or before it. */
export function dayLabels(moment: SkyMoment): { modern: string; julian: string | null } {
  // Noon of the clock's own day: which day it is does not depend on the clock.
  const noon = julianDay({ year: moment.year, dayOfYear: moment.dayOfYear, minutesUt: 720 })
  return {
    modern: calendarDateLabel(calendarDate(noon, 'gregorian'), { withYear: false }),
    // The Gregorian calendar began on 15 October 1582.
    julian: noon < 2299160.5 ? calendarDateLabel(calendarDate(noon, 'julian'), { withYear: false }) : null,
  }
}

/** Before clocks could be tied to the Sun by eclipse records, an hour on the clock is only a label. */
export const clockIsNominal = (year: number): boolean => year < 1600

export interface SkyState {
  moment: SkyMoment
  clock: SkyClock
  observer: SkyObserver
  julianDay: number
  /** Julian day of the clock's midnight that began this day. */
  dayStart: number
  sun: BodyPlace
  moon: BodyPlace
  phase: LunarPhase
  /** Which way the Moon's bright edge faces, degrees clockwise from straight up. */
  moonTilt: number
  /** 0 in daylight to 1 once the Sun is well down: how strongly the stars show. */
  darkness: number
}

/** Everything the overlay, the dome and the controls read about one moment at one place. */
export function skyAt(
  moment: SkyMoment,
  observer: SkyObserver,
  clock: SkyClock = sunClock(observer.longitude),
): SkyState {
  const jd = momentJulianDay(moment, clock)
  const sun = bodyPlace('sun', jd, observer)
  const moon = bodyPlace('moon', jd, observer)
  return {
    moment,
    clock,
    observer,
    julianDay: jd,
    dayStart: momentJulianDay({ ...moment, minutes: 0 }, clock),
    sun,
    moon,
    phase: lunarPhase(jd),
    moonTilt: brightLimbAngle(moon, sun),
    // The brightest stars come out at about 4° below the horizon, the rest by 12°.
    darkness: Math.min(1, Math.max(0, (-4 - sun.altitude) / 8)),
  }
}

export interface PlacedStar {
  star: BrightStar
  bearing: number
  /** As seen, lifted by refraction. */
  altitude: number
}

/** The stars above the level horizon, brightest first. */
export function starsUp({ julianDay: jd, observer }: SkyState, faintest = 5): PlacedStar[] {
  const place = starPlacer(jd, observer)
  const placed: PlacedStar[] = []
  for (const star of brightStars()) {
    if (star.magnitude > faintest) break
    const { bearing, apparentAltitude } = place(star)
    if (apparentAltitude > -2) placed.push({ star, bearing, altitude: apparentAltitude })
  }
  return placed
}

/** Which layers of the sky are drawn. */
export interface SkyShow {
  /** The Sun's and Moon's paths through the chosen day. */
  dayPaths: boolean
  /** The Sun at the solstices and equinoxes of the chosen year. */
  sunArcs: boolean
  /** The Moon at the major and minor standstills nearest the chosen year. */
  moonArcs: boolean
  stars: boolean
}

export const DEFAULT_SKY_SHOW: SkyShow = { dayPaths: true, sunArcs: true, moonArcs: false, stars: true }

export const ARC_LABEL: Record<SkyArcId, string> = {
  'june-solstice': 'June solstice',
  equinox: 'Equinox',
  'december-solstice': 'December solstice',
  'major-north': 'Major standstill north',
  'major-south': 'Major standstill south',
  'minor-north': 'Minor standstill north',
  'minor-south': 'Minor standstill south',
}

/** The same on a drawing too narrow for the whole name. */
export const ARC_SHORT_LABEL: Record<SkyArcId, string> = {
  'june-solstice': 'June',
  equinox: 'Equinox',
  'december-solstice': 'December',
  'major-north': 'Major north',
  'major-south': 'Major south',
  'minor-north': 'Minor north',
  'minor-south': 'Minor south',
}

/** The arcs switched on, for the year chosen. */
export const shownArcs = (year: number, show: Pick<SkyShow, 'sunArcs' | 'moonArcs'>): SkyArc[] =>
  yearArcs(year).filter(({ body }) => (body === 'sun' ? show.sunArcs : show.moonArcs))

/** Secondary arcs are dashed: the equinox beside the solstices, the minor standstill beside the major. */
export const arcIsDashed = (id: SkyArcId): boolean => id === 'equinox' || id.startsWith('minor')

export type SkyEventId = 'sunrise' | 'sunset' | 'moonrise' | 'moonset'

export interface SkyEvent {
  id: SkyEventId
  label: string
  body: 'sun' | 'moon'
  rising: boolean
  contact: SkylineContact
  moment: SkyMoment
}

export interface DayEvents {
  /** In the order they happen. */
  events: SkyEvent[]
  /** What does not happen this day, in words. */
  missing: string[]
}

export const LEVEL_SKYLINE: Skyline = () => 0

const EVENT_LABEL: Record<SkyEventId, string> = {
  sunrise: 'Sunrise',
  sunset: 'Sunset',
  moonrise: 'Moonrise',
  moonset: 'Moonset',
}

/** What the chosen part of the disc is called at rising and at setting. */
export function limbLabel(limb: DiscLimb, rising: boolean): string {
  if (limb === 'half') return 'half orb'
  if (limb === 'full') return 'full orb'
  return rising ? 'first gleam' : 'last gleam'
}

/** The day's risings and settings of the Sun and Moon against a skyline. */
export function dayEvents(
  { dayStart, observer, clock }: Pick<SkyState, 'dayStart' | 'observer' | 'clock'>,
  skyline: Skyline = LEVEL_SKYLINE,
  limb: DiscLimb = 'gleam',
): DayEvents {
  const events: SkyEvent[] = []
  const missing: string[] = []
  for (const body of ['sun', 'moon'] as const) {
    const found: RiseSet = riseSetAgainst(skyline, body, { observer, start: dayStart })
    const name = body === 'sun' ? 'Sun' : 'Moon'
    if (found.always) {
      missing.push(`The ${name} stays ${found.always === 'up' ? 'above' : 'behind'} the skyline all day.`)
      continue
    }
    for (const rising of [true, false]) {
      const id: SkyEventId = `${body}${rising ? 'rise' : 'set'}`
      const contacts = rising ? found.rise : found.set
      const contact = contacts?.[limb]
      if (contact)
        events.push({ id, label: EVENT_LABEL[id], body, rising, contact, moment: momentAt(contact.julianDay, clock) })
      else if (contacts) missing.push(`${EVENT_LABEL[id]}: only part of the disc clears the skyline.`)
      else missing.push(`No ${EVENT_LABEL[id].toLowerCase()} this day.`)
    }
  }
  events.sort((a, b) => a.contact.julianDay - b.contact.julianDay)
  return { events, missing }
}

export type SkyJump =
  | 'march-equinox'
  | 'june-solstice'
  | 'september-equinox'
  | 'december-solstice'
  | 'major-standstill'
  | 'minor-standstill'

/**
 * The moment a quick button goes to: the solstice's or equinox's sunrise in the chosen year, or the rising of
 * the Moon at its furthest north in the standstill nearest to it, with the chosen part of the disc on the skyline.
 */
export function jumpTo(
  jump: SkyJump,
  { moment, clock, observer }: Pick<SkyState, 'moment' | 'clock' | 'observer'>,
  skyline: Skyline = LEVEL_SKYLINE,
  limb: DiscLimb = 'gleam',
): SkyMoment {
  const lunar = jump === 'major-standstill' || jump === 'minor-standstill'
  let jd: number
  if (lunar) jd = lunarStandstill(moment.year, jump === 'major-standstill' ? 'major' : 'minor').north.julianDay
  else {
    const { marchEquinox, juneSolstice, septemberEquinox, decemberSolstice } = seasons(moment.year)
    jd = {
      'march-equinox': marchEquinox,
      'june-solstice': juneSolstice,
      'september-equinox': septemberEquinox,
      'december-solstice': decemberSolstice,
    }[jump]
  }
  // The rising nearest the instant itself: the Moon moves on by degrees in a day.
  const { rise } = riseSetAgainst(skyline, lunar ? 'moon' : 'sun', { observer, start: jd - 0.52, hours: 25 })
  const contact = rise?.[limb] ?? rise?.gleam
  if (contact) return changeMoment(momentAt(contact.julianDay, clock), {})
  return changeMoment(momentAt(jd, clock), { minutes: moment.minutes })
}

/** What can be seen of the Sun or Moon now. */
export function discView(
  place: Pick<BodyPlace, 'bearing' | 'apparentAltitude' | 'semidiameter'>,
  skyline: Skyline = LEVEL_SKYLINE,
): 'clear' | 'part' | 'hidden' {
  const above = place.apparentAltitude - skyline(place.bearing)
  return above >= place.semidiameter ? 'clear' : above > -place.semidiameter ? 'part' : 'hidden'
}
