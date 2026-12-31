import type { TripDecision, TripOptions } from './model'

const filed = new WeakMap<TripOptions['calendar'], Set<string>>()
/** The things to do that the file's own days have, whatever is chosen. */
export function filedThings({ calendar }: Pick<TripOptions, 'calendar'>): Set<string> {
  let ids = filed.get(calendar)
  if (!ids) {
    ids = new Set(
      calendar.flatMap(({ plan, costs }) =>
        [
          ...(plan?.values ?? []).flatMap(({ timeline }) => timeline.map(({ thing }) => thing)),
          ...Object.values(costs ?? {}).flatMap(({ values }) => values.flat().map(({ thing }) => thing)),
        ].flatMap((id) => id ?? []),
      ),
    )
    filed.set(calendar, ids)
  }
  return ids
}

/** Whether a thing to do is on some day: where somebody put it, or where the file has it. */
export const thingIsOn = (trip: TripOptions, id: string) =>
  trip.work.placed[id] === undefined ? filedThings(trip).has(id) : trip.work.placed[id] !== null

/**
 * Whether the decision matters for these choices and this many people: an extra that needs one hotel is idle at another,
 * which areas two pods are in is no question for a room, and a tour of a place is none when nobody goes there.
 */
export const decisionApplies = (
  trip: TripOptions,
  { appliesWhen, onlyForParty, thing }: TripDecision,
  chosen: Record<string, string>,
  people: number,
) =>
  (!appliesWhen || [appliesWhen].flat().some(({ decision, options }) => options.includes(chosen[decision]))) &&
  (!onlyForParty || onlyForParty.includes(people)) &&
  (!thing || thingIsOn(trip, thing))
