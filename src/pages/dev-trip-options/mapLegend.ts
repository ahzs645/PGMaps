/** What the marks on the trip options map mean: only those that are drawn now, each once. Pure. */
import type { Line, OptionPin, PlacePin, SpotPin } from './mapContent'

/** How a pin looks. The map and its legend both draw it from this. */
export type MarkKind = SpotPin['kind'] | 'wanted' | 'visit' | 'price' | 'chosen'

export interface LegendRow {
  id: string
  label: string
  /** A line in its own colour, dotted for a walk. */
  line?: { colour: string; dotted?: boolean }
  pin?: MarkKind
  /** The day a visit is coloured by, and what its pin says. */
  day?: number
  text?: string
}

export interface MapContent {
  lines: Line[]
  places: PlacePin[]
  spots: SpotPin[]
  options: OptionPin[]
}

export const spotMark = ({ kind, wanted }: SpotPin): MarkKind => (kind === 'place' && wanted ? 'wanted' : kind)

const SPOTS: [MarkKind, string][] = [
  ['stop', 'Stop on the open journey'],
  ['station', 'Station'],
  ['end', 'Start or end'],
  ['wanted', 'Place you want to see'],
  ['place', 'Place'],
  ['sight', 'Seen on the way'],
  ['picked', 'New place'],
]

function lineRows(lines: Line[]): LegendRow[] {
  const days = lines.filter(({ day }) => day !== undefined)
  if (days.length) {
    // The colours come round again after some days, so one colour can stand for two of them.
    const colours = new Map<string, Set<number>>()
    for (const { colour, day } of days) colours.set(colour, (colours.get(colour) ?? new Set()).add(day! + 1))
    return [...colours].map(([colour, on]) => ({
      id: `day-${colour}`,
      label: `Day ${[...on].sort((a, b) => a - b).join(' and ')}`,
      line: { colour },
    }))
  }
  const rows = new Map<string, LegendRow>()
  for (const { walk, part, title, colour } of lines) {
    if (walk) continue
    const id = `${title} ${colour}`
    if (part !== undefined && !rows.has(id)) rows.set(id, { id, label: title, line: { colour } })
  }
  const walk = lines.find((line) => line.walk && line.part !== undefined)
  if (walk) rows.set('walk', { id: 'walk', label: 'Walk', line: { colour: walk.colour, dotted: true } })
  const straight = lines.find(({ part }) => part === undefined)
  if (straight)
    rows.set('straight', {
      id: 'straight',
      label: 'Way not drawn, shown straight',
      line: { colour: straight.colour, dotted: true },
    })
  return [...rows.values()]
}

/** `faint`: the lines are only a backdrop to the prices, and need no names. */
export function mapLegend({ lines, places, spots, options }: MapContent, faint = false): LegendRow[] {
  const kinds = new Set(spots.map(spotMark))
  const [visit] = places
  const chosen = options.some((pin) => pin.chosen)
  return [
    ...(faint ? [] : lineRows(lines)),
    ...(visit
      ? [
          {
            id: 'visit',
            label: visit.order ? 'Place, in the order of the day' : 'Place, in the colour of its day',
            pin: 'visit' as const,
            day: visit.day,
            text: visit.order ? '1' : undefined,
          },
        ]
      : []),
    ...SPOTS.filter(([kind]) => kinds.has(kind)).map(([pin, label]) => ({ id: pin, label, pin })),
    ...(chosen ? [{ id: 'chosen', label: 'In the plan', pin: 'chosen' as const }] : []),
    ...(options.some((pin) => !pin.chosen) ? [{ id: 'price', label: 'Another option', pin: 'price' as const }] : []),
  ]
}
