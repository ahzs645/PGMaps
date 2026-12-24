/**
 * Answers to plain questions about a trip, read from the plan by the words in them. No model and no
 * guessing: a question it does not know is answered with the ones it does.
 */
import { RATING_LABELS, type PlannedRoute } from './roads'
import { arrivalDates, dayOf, formatDrive, formatKm, tripNights, weekdayOf, type Trip } from './trip'

export const TRIP_QUESTIONS = [
  'How long is the trip?',
  'Which day is the longest?',
  'Where is it steepest?',
  'Are there ferries?',
] as const

export interface TripAnswer {
  text: string
  /** The leg it is about, by its place in the trip. */
  leg?: number
}

/** `routes` holds the route taken on each leg, or null where there is none yet. */
export function answerTrip(question: string, trip: Trip, routes: readonly (PlannedRoute | null)[]): TripAnswer {
  const asked = question.toLowerCase()
  const has = (words: RegExp) => words.test(asked)
  const { stops } = trip
  const legs = routes.flatMap((route, index) => (route ? [{ route, index }] : []))
  const missing = stops.length - 1 - legs.length
  const between = (index: number) => `${stops[index].name} to ${stops[index + 1].name}`
  const soFar = missing > 0 ? ` ${missing} ${missing === 1 ? 'leg is' : 'legs are'} not worked out yet.` : ''
  const dates = arrivalDates(trip)

  // A stop's name answers first: "when do we get to Monck Park" is about Monck Park.
  const named = stops.findIndex((stop, i) => {
    const word = stop.name.toLowerCase().replace(/\s+(provincial )?park$/, '')
    return i > 0 && word.length > 3 && asked.includes(word)
  })
  if (named > 0) {
    const stop = stops[named]
    const route = routes[named - 1]
    return {
      leg: named - 1,
      text: `You reach ${stop.name} on ${weekdayOf(dates[named])}, ${dayOf(dates[named])}${
        stop.nights ? `, for ${stop.nights} ${stop.nights === 1 ? 'night' : 'nights'}` : ''
      }.${route ? ` It is ${formatKm(route.metres)} and about ${formatDrive(route.seconds)} from ${stops[named - 1].name}.` : ''}`,
    }
  }
  if (!legs.length) return { text: 'No leg is worked out yet. Ask again in a moment.' }

  if (has(/steep|grade|hill|climb|brake|mountain|hard/)) {
    const { route, index } = legs.reduce((a, b) => (b.route.steepest > a.route.steepest ? b : a))
    return {
      leg: index,
      text: `The steepest road is on ${between(index)}: ${(route.steepest * 100).toFixed(1)}% over a kilometre, rated ${RATING_LABELS[route.rating].toLowerCase()}.${soFar}`,
    }
  }
  if (has(/ferr|boat|water crossing/)) {
    const ferries = legs.filter(({ route }) => route.ferry)
    return ferries.length
      ? {
          leg: ferries[0].index,
          text: `Yes: ${ferries.map(({ index }) => between(index)).join('; ')}. The time includes a wait; check the sailings.${soFar}`,
        }
      : { text: `None on the routes chosen.${soFar}` }
  }
  if (has(/longest|furthest|farthest|worst/)) {
    const { route, index } = legs.reduce((a, b) => (b.route.seconds > a.route.seconds ? b : a))
    return {
      leg: index,
      text: `${between(index)}: ${formatKm(route.metres)}, about ${formatDrive(route.seconds)} of driving.${soFar}`,
    }
  }
  if (has(/shortest|easiest/)) {
    const { route, index } = legs.reduce((a, b) => (b.route.seconds < a.route.seconds ? b : a))
    return {
      leg: index,
      text: `${between(index)}: ${formatKm(route.metres)}, about ${formatDrive(route.seconds)}.${soFar}`,
    }
  }
  if (has(/how (long|far|many)|total|distance|drive|driving|nights|end|finish|home/)) {
    const metres = legs.reduce((sum, { route }) => sum + route.metres, 0)
    const seconds = legs.reduce((sum, { route }) => sum + route.seconds, 0)
    const last = dates[dates.length - 1]
    return {
      text: `${formatKm(metres)} and about ${formatDrive(seconds)} of driving over ${tripNights(trip)} nights, ending ${weekdayOf(last)}, ${dayOf(last)}.${soFar}`,
    }
  }
  return {
    text: `That is not something the plan can answer. Try the distance, the longest day, steep roads, ferries, or a stop by name.`,
  }
}
