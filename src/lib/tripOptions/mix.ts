/**
 * Different options for different people: two with one phone plan and two with another. What they pick becomes one option
 * of the decision, priced for just as many as took each. Pure.
 */
import { optionName } from './edits'
import type { Given, TripDecision, TripOption, TripOptions } from './model'
import { amountOf, needAmount, tripFacts } from './rules'

/** An option one person can take alone: every price of it is for each of them. */
export const mixable = ({ rules, costs }: TripOption) =>
  !!rules?.length && !costs?.length && rules.every(({ who, covers = 1 }) => (!who || who === 'each') && covers === 1)

export interface MixPart {
  option: TripOption
  people: number
}
/** Who picked what, each option once with how many took it, the most taken first. */
export function mixParts(decision: TripDecision, picks: string[]): MixPart[] {
  const taken = new Map<string, MixPart>()
  for (const pick of picks) {
    const option = decision.options.find(({ id }) => id === pick)
    if (option && mixable(option)) taken.set(pick, { option, people: (taken.get(pick)?.people ?? 0) + 1 })
  }
  return [...taken.values()].sort((a, b) => b.people - a.people)
}

const same = (values: (string | undefined)[]) => [...new Set(values.flatMap((value) => value ?? []))]

/** The mix as an option: what each need gets is the least that anyone gets, and a wish is met when somebody has it. */
export function mixOption(trip: TripOptions, decision: TripDecision, parts: MixPart[]): TripOption {
  const facts = tripFacts(trip)
  const gives: Record<string, Given> = {}
  for (const need of decision.needs ?? []) {
    const given = parts.map(({ option }) => option.gives?.[need.id])
    if (need.amount === undefined) {
      const yes = given.map((value) => value !== undefined && value !== false)
      gives[need.id] = need.wish ? yes.some(Boolean) : yes.every(Boolean)
    } else if (given.every((value) => value !== undefined && typeof value !== 'boolean')) {
      const worth = (value: Given) => (typeof value === 'object' ? amountOf(value, facts) : Infinity)
      gives[need.id] = given.reduce((least, value) => (worth(value) < worth(least) ? value : least))
    }
  }
  const have = same(parts.map(({ option }) => option.ifYouHave))
  const labels = same(parts.flatMap(({ option }) => option.facts?.map(([label]) => label) ?? []))
  return {
    id: 'mix',
    title: parts.map(({ option, people }) => `${people} × ${option.title}`).join(' + '),
    ...(have.length ? { ifYouHave: have.join(' and ') } : {}),
    detail: parts.map(({ option }) => option.detail ?? option.title).join(' + '),
    facts: labels.flatMap((label): [string, string][] => {
      const values = same(parts.map(({ option }) => option.facts?.find(([name]) => name === label)?.[1]))
      return [[label, values.join(' + ')]]
    }),
    rules: parts.flatMap(({ option, people }) =>
      option.rules!.map((rule) => ({ ...rule, who: people, label: rule.label || optionName(option) })),
    ),
    ...(Object.keys(gives).length ? { gives } : {}),
    links: parts.flatMap(({ option }) => option.links?.slice(0, 1) ?? []),
  }
}

export interface LeastFor {
  /** "20 GB" or "Unlimited". */
  label: string
  option: TripOption
}
/**
 * For each amount of a need worth asking for, the cheapest option with at least that much. Amounts are those the options
 * have, thinned to steps people think in, and one that costs no more than the amount below it is left out there. What only
 * some can get is not offered.
 */
export function leastFor(
  trip: TripOptions,
  decision: TripDecision,
  needId: string,
  priceOf: (option: TripOption) => number | undefined,
  options: TripOption[] = decision.options,
): LeastFor[] {
  const need = decision.needs?.find(({ id }) => id === needId)
  if (!need) return []
  const facts = tripFacts(trip)
  const held = options.flatMap((option) => {
    const [given, price] = [option.gives?.[needId], priceOf(option)]
    if (given === undefined || typeof given === 'boolean' || price === undefined || option.ifYouHave) return []
    return [{ option, price, has: given === 'unlimited' ? Infinity : amountOf(given, facts) }]
  })
  const wanted = needAmount(trip, need) ?? 0
  const steps = [wanted, 20, 50, 100, 200, 500, Infinity].filter((step, i) => i === 0 || step > wanted)
  const found = steps.flatMap((step) => {
    const enough = held.filter(({ has }) => has >= step - 1e-9)
    if (!enough.length) return []
    const best = enough.reduce((a, b) => (b.price < a.price || (b.price === a.price && b.has > a.has) ? b : a))
    return [
      { label: step === Infinity ? 'Unlimited' : `${step}${need.unit ? ` ${need.unit}` : ''}`, option: best.option },
    ]
  })
  // The same option for 20 and for 50: the higher amount says it all.
  return found.filter(({ option }, index) => found[index + 1]?.option !== option)
}
