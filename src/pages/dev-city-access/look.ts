import type { Reason } from '@/lib/cityAccess/measures'
import type { Firmness } from '@/lib/cityAccess/testRuns'

/** Minutes against the standard: blue within it, warm beyond it, darker the further either way. */
export const TIME_CLASSES = [
  { color: '#2166ac', upTo: 0.5 },
  { color: '#92c5de', upTo: 1 },
  { color: '#fddbc7', upTo: 1.5 },
  { color: '#ef8a62', upTo: 2 },
  { color: '#b2182b', upTo: Infinity },
] as const

export const timeColor = (minutes: number, standard: number) =>
  TIME_CLASSES.find(({ upTo }) => minutes <= upTo * standard)!.color

export function timeLabels(standard: number) {
  return TIME_CLASSES.map(({ upTo }, i) => {
    const from = i ? TIME_CLASSES[i - 1].upTo * standard : 0
    return upTo === Infinity
      ? `Over ${from} min`
      : i
        ? `${from} to ${upTo * standard} min`
        : `Up to ${upTo * standard} min`
  })
}

export const REASON_LOOK: Record<Reason, { label: string; help: string; color: string }> = {
  met: { label: 'Within the standard', help: 'Nothing needed.', color: '#cbd5e1' },
  'walk-link': {
    label: 'A more direct walk',
    help: 'Close enough in a straight line, but the streets go round.',
    color: '#e69f00',
  },
  'calm-route': {
    label: 'A calm cycling route',
    help: 'Close enough to ride, but only along busy streets.',
    color: '#009e73',
  },
  'bus-wait': {
    label: 'A more frequent bus',
    help: 'The bus is quick enough for whoever leaves at the right minute, and the usual wait is too long.',
    color: '#56b4e9',
  },
  'bus-route': {
    label: 'A more direct bus',
    help: 'Close enough for a direct bus, and today’s trip is slower than that even without the wait.',
    color: '#0072b2',
  },
  far: {
    label: 'Something nearer',
    help: 'Too far for any of these within the standard.',
    color: '#cc79a7',
  },
  'no-street': {
    label: 'No route found',
    help: 'The street data does not join this block to the rest of the city.',
    color: '#6b7280',
  },
}

/** How far a link's place holds up in the test runs. */
export const FIRMNESS_LABEL: Record<Firmness, string> = {
  firm: 'Firm',
  likely: 'Likely',
  depends: 'Depends on assumptions',
}

export const LINK_COLORS = { built: '#c2410c', next: '#0f766e', rest: '#64748b' }
