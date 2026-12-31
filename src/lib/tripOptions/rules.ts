/**
 * Prices and needs that follow the trip. A rule says "so much each, for every 30 days", and the days, the nights in
 * each area and the people come from the trip itself, so nothing is typed twice and nothing goes stale. Pure.
 */
import { decisionApplies } from './applies'
import { asFound, rateOf, shownCurrency } from './currency'
import { money } from './format'
import {
  MAX_PARTY,
  type CostItem,
  type CostRule,
  type DecisionNeed,
  type Given,
  type Quantity,
  type TripDecision,
  type TripOption,
  type TripOptions,
} from './model'
import { groupsOf, partyOf, peopleIn, unitsFor, type Sharing } from './party'
import { roundMoney } from './round'

export interface TripFact {
  id: string
  label: string
  value: number
}

/** What a rule can count by. `nights:<area>` is the nights slept there. */
export function tripFacts(trip: TripOptions, chosen: Record<string, string> = trip.work.chosen): TripFact[] {
  const nights = new Map<string, number>()
  for (const decision of [...trip.decisions, ...trip.work.decisions])
    if (decision.kind === 'stay' && decision.area && decisionApplies(trip, decision, chosen, partyOf(trip)))
      nights.set(decision.area, (nights.get(decision.area) ?? 0) + (decision.nights ?? 1))
  return [
    { id: 'days', label: 'days', value: trip.dayCount },
    { id: 'nights', label: 'nights', value: Math.max(0, trip.dayCount - 1) },
    { id: 'people', label: 'people', value: partyOf(trip) },
    ...[...nights].map(([area, value]) => ({ id: `nights:${area}`, label: `nights in ${area}`, value })),
  ]
}

const timesOf = ({ per, every = 1 }: Pick<Quantity, 'per' | 'every'>, facts: TripFact[]) => {
  if (!per) return 1
  const fact = facts.find(({ id }) => id === per)
  // A little under, so 0.1 + 0.2 over 0.3 is one and not two.
  return fact && Math.ceil(fact.value / every - 1e-9)
}

export interface RuleWorking {
  rule: CostRule
  count: number
  amount: number
  /** "2 people × CA$20.18, for 12 days". */
  words: string
  /** The trip no longer says what the rule counts by, so it is counted once. */
  unknown?: true
}

/** A rule for these people: how many of it, and what that comes to in the trip's currency. */
export function workRule(
  trip: TripOptions,
  rule: CostRule,
  sharing: Sharing = groupsOf(trip),
  chosen?: Record<string, string>,
): RuleWorking {
  const facts = tripFacts(trip, chosen)
  const people = peopleIn(sharing)
  const covers = Math.max(1, rule.covers ?? 1)
  const each =
    rule.who === 'party'
      ? 1
      : rule.who === 'others'
        ? people - 1
        : typeof rule.who === 'number'
          ? Math.ceil(rule.who / covers)
          : unitsFor(sharing, covers)
  const [times, rate] = [timesOf(rule, facts), rateOf(trip, rule)]
  const count = each * (times ?? 1)
  const fact = facts.find(({ id }) => id === rule.per)
  const currency = rule.currency ?? trip.currency
  return {
    rule,
    count,
    amount: roundMoney(count * rule.amount * (rate ?? 1), trip.currency),
    words: `${rule.amount ? `${count} × ${currency === trip.currency ? '' : `${currency} `}${money(rule.amount, currency)}` : 'Free'}${fact ? `, for ${fact.value} ${fact.label}` : ''}`,
    ...(times === undefined || rate === undefined ? { unknown: true } : {}),
  }
}

/** What an option's rules come to in the currencies they were found in, for those not being read already: "USD $58.00". */
export function foundPrice(trip: TripOptions, option: TripOption): string {
  const sums = new Map<string, number>()
  for (const rule of option.rules ?? []) {
    const amount = workRule(trip, rule).count * rule.amount
    if (rule.currency && amount) sums.set(rule.currency, (sums.get(rule.currency) ?? 0) + amount)
  }
  return [...sums]
    .filter(([currency]) => currency !== shownCurrency(trip))
    .flatMap(([currency, amount]) => asFound(trip, amount, { currency }) || [])
    .join(' + ')
}

export const ruleCosts = (
  trip: TripOptions,
  rules: CostRule[],
  category: string,
  sharing: Sharing,
  chosen: Record<string, string>,
): CostItem[] =>
  rules.flatMap((rule): CostItem[] => {
    const { count, amount, unknown } = workRule(trip, rule, sharing, chosen)
    if (!count) return []
    return [
      {
        category: rule.category ?? category,
        label: rule.label + (count > 1 ? ` × ${count}` : ''),
        amount,
        covers: rule.who && rule.who !== 'each' ? MAX_PARTY : (rule.covers ?? 1),
        ...(rule.link ? { link: rule.link } : {}),
        ...(rule.basis || unknown ? { basis: 'estimate' } : {}),
      },
    ]
  })

// --- Needs ---------------------------------------------------------------------------------------

export interface NeedFit {
  need: DecisionNeed
  ok: boolean
  /** "20 GB of 12 GB", "Unlimited", "No". */
  words: string
}

/** An amount worked out for the trip. */
export const amountOf = (quantity: Quantity, facts: TripFact[]) => quantity.amount * (timesOf(quantity, facts) ?? 1)
const tidy = (value: number) => Number(value.toFixed(2)).toLocaleString('en-CA')

/** How much of a need the trip has, for one person: 1 GB a day is 12 GB on twelve days. */
export const needAmount = (trip: TripOptions, { amount, per, every }: DecisionNeed): number | undefined =>
  amount === undefined ? undefined : amountOf({ amount, per, every }, tripFacts(trip))

/** An option against each need of its decision. One it says nothing about is not met, and said to be unknown. */
export function optionFit(trip: TripOptions, decision: TripDecision, option: TripOption): NeedFit[] {
  const facts = tripFacts(trip)
  return (decision.needs ?? []).map((need): NeedFit => {
    const given: Given | undefined = option.gives?.[need.id]
    const wanted = needAmount(trip, need)
    const unit = need.unit ? ` ${need.unit}` : ''
    if (given === undefined) return { need, ok: false, words: 'Not said' }
    if (given === 'unlimited') return { need, ok: true, words: 'Unlimited' }
    if (typeof given === 'boolean') return { need, ok: given, words: given ? 'Yes' : 'No' }
    const has = amountOf(given, facts)
    return wanted === undefined
      ? { need, ok: has > 0, words: tidy(has) + unit }
      : { need, ok: has >= wanted - 1e-9, words: `${tidy(has)}${unit} of ${tidy(wanted)}${unit}` }
  })
}

/** The needs an option leaves unmet, wishes aside. */
export const unmetNeeds = (trip: TripOptions, decision: TripDecision, option: TripOption) =>
  optionFit(trip, decision, option).filter(({ ok, need }) => !ok && !need.wish)

/** What keeps rules from being worked out on this trip, each in a sentence that says how to put it right. */
export function ruleProblems(
  trip: TripOptions,
  rules: CostRule[] = [],
  quantities: Record<string, unknown> | Partial<Quantity>[] = [],
): string[] {
  const facts = tripFacts(trip)
  const counted = Object.values(quantities).flatMap((entry) =>
    entry && typeof entry === 'object' ? [entry as Partial<Quantity>] : [],
  )
  return [
    ...[...rules, ...counted].flatMap(({ per }) =>
      per && !facts.some(({ id }) => id === per)
        ? [`This trip has no "${per}". Count by ${facts.map(({ id }) => id).join(', ')}.`]
        : [],
    ),
    ...rules.flatMap((rule) =>
      rateOf(trip, rule) === undefined
        ? [`"${rule.label}" is in ${rule.currency}. Give rate: what 1 ${rule.currency} costs in ${trip.currency}.`]
        : [],
    ),
  ]
}
