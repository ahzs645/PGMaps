import { describe, expect, it } from 'vitest'
import { buildTripOptions, carryWork, type EvaluatedDay } from './build'
import { cancelBooking, chooseOption, recordBooking, setDay, setParty } from './edits'
import { readTripOptions, type TripOptions } from './model'
import { compareOptions, resolveTrip, tripDecisions } from './resolve'
import { sampleTrip } from './sample'
import { describeComparison, describeThing, describeThings, tripMarkdown } from './summary'
import { checkDays, dayChoices, daysOfThings, hoursWords, thingPrice } from './thingChecks'
import { addThings, placeThings, planThing, removeThing, resetPlaced, thingsBrief, wantThing } from './thingEdits'
import { findThing, minutesOf } from './things'

const me = { by: 'Test' }
const sample = sampleTrip()
const dayOf = (trip: TripOptions, id: string) => daysOfThings(resolveTrip(trip)).get(id)
const steps = (trip: TripOptions, day: number) => resolveTrip(trip).days[day].plan?.timeline ?? []
const texts = (trip: TripOptions) => checkDays(trip).map(({ text }) => text)
/** Nothing on a day is in two places at once. */
const overlaps = (trip: TripOptions) =>
  resolveTrip(trip).days.some(({ plan }) =>
    (plan?.timeline ?? []).some((step, i, all) => i > 0 && minutesOf(step.from) < minutesOf(all[i - 1].to)),
  )

describe('things to do on days', () => {
  it('changes nothing until somebody moves something', () => {
    const now = resolveTrip(sample)
    expect(now.days.map(({ things }) => things.map(({ id }) => id))).toEqual([[], ['town'], []])
    expect(now.total).toBe(resolveTrip({ ...sample, things: [] }).total)
    expect(checkDays(sample)).toEqual([])
  })

  it('takes the hours, the way there and the ticket of a dropped thing with it', () => {
    const now = resolveTrip(sample)
    const without = placeThings(sample, { town: null }, me)
    const then = resolveTrip(without)
    expect(now.total - then.total).toBe(50)
    expect(then.days[1].plan).toMatchObject({ title: 'By the lakes', timeline: [] })
    expect(then.days[1].plan?.journeys).toBeUndefined()
    // Meals stay: people eat whatever they do.
    expect(then.days[1].costs.map(({ category }) => category)).toEqual(['Food'])
    expect(without.work.log.at(-1)?.text).toBe('Barkerville off the plan')
    expect(resolveTrip(resetPlaced(without, me)).total).toBe(now.total)
  })

  it('leaves a decision out while the thing it is about is not in the plan', () => {
    const show = chooseOption(sample, 'show', 'yes', me)
    const without = placeThings(show, { town: null }, me)
    expect(resolveTrip(show).total - resolveTrip(without).total).toBe(94)
    const { chosen } = without.work
    expect(resolveTrip(without, { ...chosen, show: 'no' }).total).toBe(resolveTrip(without).total)
    expect(resolveTrip(placeThings(chooseOption(sample, 'show', null, me), { town: null }, me)).undecided).toEqual([])
  })

  it('puts a new thing in the first gap that suits it, with its price and the way there', () => {
    const next = placeThings(sample, { sauna: 1 }, me)
    expect(steps(next, 1).slice(-3)).toMatchObject([
      { from: '19:20', to: '19:30', kind: 'travel' },
      { from: '19:30', to: '21:00', kind: 'visit', label: 'Lakeside sauna' },
      { from: '21:00', to: '21:10', kind: 'travel' },
    ])
    expect(overlaps(next)).toBe(false)
    const [cost] = resolveTrip(next).days[1].costs.filter(({ thing }) => thing === 'sauna')
    expect(cost).toMatchObject({ amount: 44, basis: 'estimate', label: 'Lakeside sauna · Entry × 2' })
    expect(resolveTrip(setParty(next, 3, me)).days[1].costs.find(({ thing }) => thing === 'sauna')?.amount).toBe(66)
    expect(checkDays(next)).toEqual([])
  })

  it('goes on the day of the trip into an area only after getting there', () => {
    const next = placeThings(sample, { sauna: 0 }, me)
    expect(steps(next, 0).at(-3)?.from).toBe('19:20')
    const early = { ...sample, things: sample.things.map((thing) => ({ ...thing, best: undefined })) }
    expect(steps(placeThings(early, { sauna: 0 }, me), 0).at(-3)?.from).toBe('18:00')
  })

  it('says what is wrong with a day: closed, wrong date, no room, too far, booked and dropped', () => {
    expect(texts(placeThings(sample, { sauna: 2 }, me))).toEqual(
      expect.arrayContaining([expect.stringMatching(/Lakeside sauna is closed on Mondays/)]),
    )
    expect(texts(placeThings(sample, { panning: 1 }, me))).toEqual(
      expect.arrayContaining([expect.stringMatching(/Gold panning contest is only on Mon/)]),
    )
    const full = placeThings(sample, { canoe: 1 }, me)
    expect(texts(full)).toEqual([expect.stringMatching(/^Canoe at Bowron Lake takes .* on Sun/)])
    const far = { ...sample, things: sample.things.map((thing) => ({ ...thing, areas: ['Quesnel'] })) }
    expect(texts(far)).toEqual([expect.stringMatching(/day out from Quesnel, and you are in Barkerville and Bowron/)])
    const booked = recordBooking(placeThings(sample, { canoe: 0 }, me), 'buy/canoe', { paid: 20 }, me)
    const dropped = placeThings(booked, { canoe: null }, me)
    expect(texts(dropped)).toContain('Canoe at Bowron Lake is booked and $20 is paid, but it is on no day.')
    expect(texts(cancelBooking(dropped, 'buy/canoe', me))).toEqual([])
    expect(texts(wantThing(sample, 'canoe', true, me))).toEqual([expect.stringMatching(/it is on no day yet/)])
    expect(texts(placeThings(sample, { town: null }, me))).toEqual([expect.stringMatching(/Nothing is planned on/)])
  })

  it('holds hours written by hand against the opening times', () => {
    const plan = {
      title: 'Late',
      timeline: [{ from: '21:30', to: '22:30', kind: 'visit', label: 'Sauna', thing: 'sauna' }],
    }
    const late = setDay(sample, 1, plan, me)
    expect(texts(late)).toEqual([expect.stringMatching(/last entry is 21:00, not 21:30/)])
    // Written there by hand, it costs what it costs.
    expect(resolveTrip(late).days[1].costs.filter(({ thing }) => thing === 'sauna')).toHaveLength(1)
  })

  it('finds a day for a thing, and what has to make room for it', () => {
    const choices = dayChoices(sample, 'canoe')
    expect(choices[1]).toMatchObject({
      problems: [],
      moves: [{ id: 'town', to: null }],
      placed: { canoe: 1, town: null },
      change: 10,
    })
    expect(choices[0].problems).toEqual([expect.stringMatching(/takes/)])
    expect(dayChoices(sample, 'panning').map(({ problems }) => problems.length)).toEqual([1, 1, 1])
    expect(() => planThing(sample, 'canoe', 1, me)).toThrow(/needs the room of Barkerville, which goes off the plan/)
    const made = planThing(sample, 'canoe', 1, me, { makeRoom: true })
    expect([dayOf(made, 'canoe'), dayOf(made, 'town')]).toEqual([1, undefined])
    expect(() => planThing(sample, 'sauna', 2, me)).toThrow(/closed/)
    expect(dayOf(planThing(sample, 'sauna', 2, me, { anyway: true }), 'sauna')).toBe(2)
  })

  it('swaps two things the file has on two days', () => {
    const visit = (thing: string, from: string, to: string) =>
      ({ from, to, kind: 'visit', label: thing, thing }) as const
    const { trip } = buildTripOptions({
      source: {
        id: 'swap',
        title: 'Swap',
        startDate: '2030-06-01',
        decisions: [],
        // The gates open after the file's own arrival, to queue.
        things: ['park', 'zoo'].map((id) => ({ id, title: id, category: 'Out', minutes: 480, open: '10:15' })),
      },
      chosen: {},
      evaluate: (): EvaluatedDay[] => [
        {
          plan: { title: 'Park', timeline: [visit('park', '09:00', '17:00')] },
          costs: { t: [{ category: 'Tickets', label: 'Park', amount: 30, thing: 'park' }] },
        },
        { plan: { title: 'Zoo', timeline: [visit('zoo', '10:00', '18:00')] }, costs: {} },
      ],
    })
    const [, there] = dayChoices(trip, 'park')
    expect(there).toMatchObject({ moves: [{ id: 'zoo', to: 0 }], change: 0 })
    const swapped = placeThings(trip, there.placed, me)
    const { days } = resolveTrip(swapped)
    expect(days.map(({ plan }) => plan?.title)).toEqual(['zoo', 'park'])
    expect(days[1]).toMatchObject({ total: 30, plan: { timeline: [{ from: '09:00', to: '17:00' }] } })
    // The way back is a swap as well, not a gap to fill.
    expect(dayChoices(swapped, 'park')[0]).toMatchObject({ moves: [{ id: 'zoo', to: 1 }] })
    // Back where the file has them there is nothing left to remember.
    expect(placeThings(swapped, { park: 0, zoo: 1 }, me).work.placed).toEqual({})
  })
})

describe('adding things to do', () => {
  const file = {
    format: 'trip-things',
    checked: '2030-01-02',
    things: [
      {
        title: 'Hidden lake',
        category: 'Outdoors',
        minutes: 60,
        at: [-121.5, 53.1],
        rules: [{ label: 'Parking', amount: 5, who: 'party' }],
      },
    ],
  }

  it('takes an agent’s answer in, with a place and the area it is in', () => {
    const { trip, ids } = addThings(sample, file, me)
    const lake = findThing(trip, ids[0])
    expect(lake).toMatchObject({ id: 'hidden-lake', checked: '2030-01-02', areas: ['Barkerville and Bowron'] })
    expect(trip.work.places[lake?.place ?? '']).toMatchObject({ name: 'Hidden lake' })
    expect(thingPrice(trip, lake!)).toEqual({ amount: 5, estimate: false })
    const planned = placeThings(trip, { [ids[0]]: 1 }, me)
    const again = addThings(planned, { things: [{ ...file.things[0], id: ids[0], minutes: 90 }] }, me).trip
    expect(again.work.things).toHaveLength(1)
    expect(dayOf(again, ids[0])).toBe(1)
    expect(readTripOptions(JSON.parse(JSON.stringify(again))).work).toEqual(again.work)
    expect(() => removeThing(again, 'town', me)).toThrow(/Only things added here/)
    expect(removeThing(again, ids[0], me).work).toMatchObject({ things: [], placed: {} })
  })

  it('names everything wrong with it at once', () => {
    const bad = {
      things: [{ title: 'No time' }, { title: 'Lost', minutes: 30, areas: ['Moon'], place: 'x', open: '9' }],
    }
    expect(() => addThings(sample, bad, me)).toThrow(/minutes.*no place "x".*open must be.*no area Moon/)
    expect(() => addThings(sample, { things: [{ id: 'town', title: 'Town', minutes: 60 }] }, me)).toThrow(/already/)
  })

  it('comes in with a package’s research too, and carries over to a new file', () => {
    const build = (previous?: unknown) =>
      buildTripOptions({
        source: { id: 'r', title: 'R', startDate: '2030-06-01', decisions: [] },
        chosen: {},
        evaluate: () => [{ plan: { title: 'Free', timeline: [] }, costs: {} }],
        research: [file],
        previous,
      })
    const { trip } = build()
    expect(trip.things.map(({ id }) => id)).toEqual(['hidden-lake'])
    const planned = placeThings(trip, { 'hidden-lake': 0 }, me)
    expect(build(planned).trip.work.placed).toEqual({ 'hidden-lake': 0 })
    const { work, dropped } = carryWork(planned, { ...trip, things: [] })
    expect(work.placed).toEqual({})
    expect(dropped).toEqual(['The day of Hidden lake: it is no longer something to do'])
  })

  it('briefs an agent with the days, the areas and the ids', () => {
    const brief = thingsBrief(sample, 'rainy days')
    for (const part of ['rainy days', 'Day 2, ', 'Barkerville and Bowron', '`sauna`', '"trip-things"', 'CAD'])
      expect(brief).toContain(part)
  })
})

describe('in words', () => {
  it('lists what there is to do, with its price and each day it could go on', () => {
    expect(describeThings(sample)).toMatchObject({
      problems: [],
      things: [
        { id: 'town', day: 2, price: 50 },
        { id: 'canoe', day: null },
        { id: 'sauna', priceIsEstimate: true },
        {},
      ],
    })
    expect(describeThing(sample, 'sauna').days).toMatchObject([
      { day: 1, changeInTotal: 44 },
      { day: 2, arrive: '19:30' },
      { day: 3, cannot: expect.stringMatching(/closed/) as string },
    ])
    expect(hoursWords(findThing(sample, 'sauna')!)).toBe('12:00 to 22:00, last entry 21:00, closed Mondays')
    expect(hoursWords({ ...findThing(sample, 'sauna')!, close: '25:00', closedWeekdays: undefined })).toMatch(
      /12:00 to 01:00 the next day/,
    )
    expect(tripMarkdown(sample)).toMatch(/## Could still do[\s\S]*Lakeside sauna: a few hours, about \$44/)
  })

  it('gives a comparison with the price of the whole trip', () => {
    expect(describeComparison(sample, 'lakes').items).toMatchObject([
      { id: 'bowron', planned: true },
      { id: 'west', wholeTrip: { total: 290 } },
    ])
    expect(() => describeComparison(sample, 'seas')).toThrow(/lakes/)
  })

  it('still prices every option of a decision with things moved', () => {
    const next = placeThings(sample, { sauna: 1 }, me)
    const [stay] = tripDecisions(next)
    expect(compareOptions(next, stay).map(({ change }) => change)).toEqual(
      compareOptions(sample, stay).map(({ change }) => change),
    )
  })
})
