import { describe, expect, it } from 'vitest'
import { addOption, chooseOption } from './edits'
import { leastFor, mixOption, mixParts, mixable } from './mix'
import { withSharing } from './party'
import { addResearch } from './research'
import { compareOptions, tripDecisions } from './resolve'
import { sampleTrip } from './sample'
import { optionFit, workRule } from './rules'

const plan = (id: string, amount: number, data: unknown, number: boolean, network: string) => ({
  id,
  title: id,
  detail: `${id} plan`,
  facts: [['Networks', network]],
  gives: { data, number },
  rules: [{ label: id, amount, per: 'days', every: 30 }],
})
const { trip: made } = addResearch(
  withSharing(sampleTrip(), [2, 2]),
  {
    format: 'trip-research',
    version: 1,
    id: 'phones',
    title: 'Phones',
    needs: [
      { id: 'data', label: 'Data each', amount: 1, per: 'days', unit: 'GB' },
      { id: 'number', label: 'Number', wish: true },
    ],
    options: [
      plan('small', 10, { amount: 20, per: 'days', every: 30 }, false, 'North'),
      plan('daily', 25, { amount: 30, per: 'days' }, false, 'South'),
      plan('all', 50, 'unlimited', true, 'North'),
      { id: 'pool', title: 'Pool', gives: { data: 'unlimited' }, rules: [{ label: 'Pool', amount: 45, who: 'party' }] },
      { ...plan('perk', 0, 'unlimited', false, 'North'), ifYouHave: 'a card' },
      { id: 'tiny', title: 'Tiny', gives: { data: 1 }, rules: [{ label: 'Tiny', amount: 2 }] },
    ],
  },
  { by: 'Agent' },
)
const phones = () => tripDecisions(made).find(({ id }) => id === 'phones')!

describe('a mix of options', () => {
  it('leaves out what is bought for everybody', () => {
    expect(
      phones()
        .options.filter(mixable)
        .map(({ id }) => id),
    ).toEqual(['small', 'daily', 'all', 'perk', 'tiny'])
  })

  it('is priced for those who took each, and gives everyone the least that anyone gets', () => {
    const parts = mixParts(phones(), ['daily', 'small', 'small', 'pool', 'daily'])
    expect(parts.map(({ option, people }) => [option.id, people])).toEqual([
      ['daily', 2],
      ['small', 2],
    ])
    const mix = mixOption(made, phones(), parts)
    expect(mix).toMatchObject({ title: '2 × daily + 2 × small', facts: [['Networks', 'South + North']] })
    const { trip, option } = addOption(made, 'phones', mix, { by: 'You' })
    const taken = chooseOption(trip, 'phones', option.id, { by: 'You' })
    const decision = tripDecisions(taken).find(({ id }) => id === 'phones')!
    const row = compareOptions(taken, decision).find((item) => item.option.id === option.id)!
    expect(row.own).toBe(70)
    expect(optionFit(taken, decision, row.option).map(({ ok }) => ok)).toEqual([true, false])
    expect(row.option.gives?.data).toEqual({ amount: 20, per: 'days', every: 30 })
  })

  it('has a wish when somebody has it', () => {
    const { gives } = mixOption(made, phones(), mixParts(phones(), ['all', 'small']))
    expect(gives).toMatchObject({ number: true, data: { amount: 20 } })
  })

  it('needs what any of them needs', () => {
    expect(mixOption(made, phones(), mixParts(phones(), ['perk', 'small'])).ifYouHave).toBe('a card')
  })

  it('counts a rule for so many people, two to a room', () => {
    expect(workRule(made, { label: 'x', amount: 10, who: 3 }).count).toBe(3)
    expect(workRule(made, { label: 'x', amount: 10, who: 3, covers: 2 }).count).toBe(2)
  })
})

describe('the least for so much', () => {
  it('names the cheapest for each amount, once, and never a perk only some have', () => {
    const price = Object.fromEntries(compareOptions(made, phones()).map((row) => [row.option.id, row.own]))
    const least = leastFor(made, phones(), 'data', ({ id }) => price[id])
    expect(least.map(({ label, option }) => [label, option.id])).toEqual([
      ['20 GB', 'small'],
      ['Unlimited', 'pool'],
    ])
  })
})
