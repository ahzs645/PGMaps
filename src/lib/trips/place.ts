/**
 * What someone types or pastes to place a stop: a Google Maps link or a coordinate anywhere on
 * Earth, and otherwise whatever the *Go to* box reads (a BC UTM point, or a name to look up in BC).
 * DOM-free. The box's own reader refuses a longitude east of Greenwich, because a BC tool sees a
 * dropped minus sign far more often than Asia; a trip can be anywhere.
 */
import { readTypedPlace, type TypedPlace } from '../geo/placeSearch'

const NUMBER = String.raw`(-?\d{1,3}(?:\.\d+)?)`
const PLAIN = new RegExp(`^${NUMBER}\\s*[,\\s]\\s*${NUMBER}$`)
// The pin of a place link, a searched point, then the middle of the view, the least exact.
const IN_LINK = [
  new RegExp(`!3d${NUMBER}!4d${NUMBER}`),
  new RegExp(`[?&](?:q|query|ll|destination)=(?:loc:)?${NUMBER},${NUMBER}`),
  new RegExp(`/@${NUMBER},${NUMBER}`),
]

function point(match: RegExpExecArray, name?: string): TypedPlace {
  const lat = Number(match[1])
  const lng = Number(match[2])
  if (Math.abs(lat) > 85) return { kind: 'wrong', reason: `Latitude ${lat} is off the map: give the latitude first.` }
  if (Math.abs(lng) > 180) return { kind: 'wrong', reason: `Longitude ${lng} is past 180°.` }
  const label = name || `${lat.toFixed(5)}, ${lng.toFixed(5)}`
  return { kind: 'point', place: { id: 'typed', name: label, lng, lat, precision: 'COORDINATE' } }
}

function linkText(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '))
  } catch {
    return text
  }
}

export function readTripPlace(input: string): TypedPlace {
  const text = input.trim().replace(/−/g, '-')
  if (/^https?:\/\//i.test(text)) {
    const link = linkText(text)
    const name = /\/place\/([^/@]+)/.exec(link)?.[1]?.trim()
    for (const pattern of IN_LINK) {
      const match = pattern.exec(link)
      if (match) return point(match, name && !PLAIN.test(name) ? name : undefined)
    }
    return {
      kind: 'wrong',
      reason: 'This link does not carry a position. Open it, then copy the long address from the browser.',
    }
  }
  const plain = PLAIN.exec(text)
  return plain ? point(plain) : readTypedPlace(text)
}
