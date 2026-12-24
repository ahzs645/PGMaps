/**
 * What a trip has to say, sorted by who can use it. The packaged directions, our own joins and the outdoor paths
 * write one list, where doubts about the drawings stand beside advice for the walk. Only the notes listed here
 * reach a visitor, in the words given here. Every other note, a new one too, is for whoever keeps the map: the
 * campus editor shows it beside a trial walk. No DOM.
 */
import { withoutConfirmed } from './confirmedLifts'

/** Notes a visitor can act on: what they start with, and other words for those that need them. */
const useful: readonly (readonly [note: RegExp, words?: string])[] = [
  [/^Watch for vehicles /],
  // The review of an outdoor entrance comes with its room and what to check there; the vehicles are for the visitor.
  [/^\S+ · (?:.* )?((?:Watch for vehicles on|Stay clear of) the service drive\.).*$/, '$1'],
  [/^This route uses outdoor stairs/],
  [/^Both stops are at the same point\.$/],
  [/^Check in at reception\./],
  [/^Arrange lab access before visiting\.$/],
  [/^You may need permission to use the lower floors\.$/],
  [/^Check that the cafeteria shutter is open\.$/, 'This way goes through the cafeteria. Its shutter may be closed.'],
  [
    /^This trip starts and ends on the same side of a controlled approach\. .*$/,
    'You need permission to enter this area.',
  ],
  [/^(.+) is a point in a shared area\. .*$/, '$1 is part of an open area, with no door of its own.'],
]

/**
 * Asked for in the packaged directions and since checked against the drawings: each of these flights has six
 * steps of 167 mm for its 1 m rise, and joins a hallway at its top and at its foot.
 */
const settled = new Set([
  'Check both landings on the six curved steps into Building 08. The ramp is beside the stairs.',
  'Check that door 1948987 opens at the foot of the six side steps into 08-S101. Both landings are on Floor 1.',
  'Check the west steps and both landings in Building 09.',
])

export function sortNotes(notes: readonly string[]) {
  const warnings = new Set<string>()
  const checks = new Set<string>()
  for (const text of withoutConfirmed(notes)) {
    if (settled.has(text)) continue
    const [note, words] = useful.find(([start]) => start.test(text)) ?? []
    if (note) warnings.add(words ? text.replace(note, words) : text)
    else checks.add(text)
  }
  return { warnings: [...warnings], checks: [...checks] }
}
