import type { TripDecision } from './model'

/**
 * Whether the decision matters for these choices and this many people: an extra that needs one hotel is idle at another,
 * and which areas two pods are in is no question for a room.
 */
export const decisionApplies = (
  { appliesWhen, onlyForParty }: TripDecision,
  chosen: Record<string, string>,
  people: number,
) =>
  (!appliesWhen || [appliesWhen].flat().some(({ decision, options }) => options.includes(chosen[decision]))) &&
  (!onlyForParty || onlyForParty.includes(people))
