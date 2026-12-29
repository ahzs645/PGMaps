/** Repeatable public walks for testing an access edit against the same map and departure time. */
import type { CampusRules } from './campusRules'
import { otherWay, planTrip, type PlannedTrip, type TripRequest } from './planTrip'
import { destination } from './routeLink'
import { tripGuide, type GuideStep } from './tripGuide'
import { distanceText } from './walking'

export const checkWalks = [
  { name: 'Bus shelter to clinic reception', from: 'P01', to: '05-161', profile: 'walk', outside: true },
  { name: 'Reception to bus shelter', from: '05-161', to: 'P01', profile: 'walk', outside: true },
  { name: 'Conference Centre to bookstore', from: '06-201', to: '07-240', profile: 'walk', outside: false },
  { name: 'Building 10 lift', from: '10-2014', to: '10-3012', profile: 'walk', outside: false },
  { name: 'Sport Centre · Avoid steps', from: '14-142', to: '14-302', profile: 'nosteps', outside: false },
  { name: 'Building 10 lift · Avoid steps', from: '10-2014', to: '10-3012', profile: 'nosteps', outside: false },
  { name: 'Sport Centre · Walking', from: '14-142', to: '14-302', profile: 'walk', outside: false },
] as const

type Context = Pick<TripRequest, 'campus' | 'view' | 'stepMap'> & Required<Pick<TripRequest, 'worker' | 'at'>>
export type WalkChange = {
  name: string
  label: string
  review: boolean
  change?: number
  instruction?: number
  before?: string
  after?: string
  reason?: string
}

const cue = (step?: GuideStep) => step && [step.title, step.lift, step.transition].filter(Boolean).join(' · ')
const doors = (trip: PlannedTrip) => trip.steps.flatMap((step) => step.crossing?.room ?? []).join(', ')
const warnings = (trip: PlannedTrip) =>
  trip.notices
    .filter((n) => n.tone === 'warning')
    .map((n) => n.text)
    .join(' ')

async function tryWalk(request: TripRequest, signal: AbortSignal) {
  signal.throwIfAborted()
  try {
    return { trip: await planTrip(request, signal) }
  } catch (error) {
    signal.throwIfAborted()
    return { error: error instanceof Error ? error.message : 'Could not check this route.' }
  }
}

async function compare(
  context: Context,
  walk: (typeof checkWalks)[number],
  saved: CampusRules,
  draft: CampusRules,
  signal: AbortSignal,
): Promise<WalkChange> {
  const { name, outside, profile } = walk
  const from = destination(context.campus, walk.from)
  const to = destination(context.campus, walk.to)
  if (!from || !to) return { name, review: true, label: 'Check the public endpoints.' }
  const request = { ...context, trace: true, from, to, outside, profile, lift: profile === 'nosteps' }
  const old = await tryWalk({ ...request, rules: saved }, signal)
  const next = await tryWalk({ ...request, rules: draft }, signal)
  if (!next.trip)
    return { name, review: true, label: old.trip ? 'Route lost' : 'No route in either version', reason: next.error }
  if (!old.trip)
    return { name, review: !!warnings(next.trip), label: 'Route restored', reason: warnings(next.trip) || old.error }
  const a = tripGuide(old.trip.steps, old.trip.floors)
  const b = tripGuide(next.trip.steps, next.trip.floors)
  // Prioritize the first different action over an earlier change in wording for the same turn.
  const positions = Array.from({ length: Math.max(a.length, b.length) }, (_, i) => i)
  const index =
    positions.find(
      (i) =>
        a[i]?.move !== b[i]?.move || a[i]?.door !== b[i]?.door || a[i]?.lift !== b[i]?.lift || a[i]?.to !== b[i]?.to,
    ) ?? positions.findIndex((i) => cue(a[i]) !== cue(b[i]))
  const change = Math.round((next.trip.metres - old.trip.metres) * 10) / 10
  const before = doors(old.trip)
  const after = doors(next.trip)
  const warning = warnings(next.trip)
  const changed = change !== 0 || index !== -1 || before !== after || warning !== warnings(old.trip)
  if (!changed) return { name, label: 'No change', review: !!warning, reason: warning || undefined }
  const comparison = await otherWay({ ...request, rules: draft }, next.trip, signal).catch(() => undefined)
  signal.throwIfAborted()
  const reason = warning || comparison?.because.map((item) => item.text).join(' ')
  const label = [
    change ? distanceText(Math.abs(change)) + (change > 0 ? ' farther' : ' shorter') : 'Same distance',
    before !== after && 'Door ' + (before || '—') + ' → ' + (after || '—'),
  ]
    .filter(Boolean)
    .join(' · ')
  return {
    name,
    label,
    change,
    reason,
    review: !!warning || (!reason && change > 0),
    ...(index >= 0 && { instruction: index + 1, before: cue(a[index]), after: cue(b[index]) }),
  }
}

/** Run in sequence. A live visitor can own only one pending request for directions at a time. */
export async function journeyChecks(context: Context, saved: CampusRules, draft: CampusRules, signal: AbortSignal) {
  const rows: WalkChange[] = []
  for (const walk of checkWalks) rows.push(await compare(context, walk, saved, draft, signal))
  signal.throwIfAborted()
  return rows
}
