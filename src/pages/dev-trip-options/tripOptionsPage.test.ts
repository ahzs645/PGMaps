import { describe, expect, it, vi } from 'vitest'
import { addOption, markOption, takeRates } from '@/lib/tripOptions/edits'
import type { TripOption, TripOptions } from '@/lib/tripOptions/model'
import { compareOptions, resolveTrip, tripDecisions } from '@/lib/tripOptions/resolve'
import { sampleTrip } from '@/lib/tripOptions/sample'
import { factColumns } from './CompareTable'
import { averageScore, orderItems } from './ComparisonWindow'
import { factFilters, groupRows, sharedFacts, showsPlaces } from './optionGroups'
import { readLines } from './DaysPanel'
import { boundsOf, dayLines, optionPins, placePins, priceLabels, tripLines, type OptionPin } from './mapContent'
import { optionRows, tableSources } from './tables'
import { tripOptionsTools, type ToolHost } from './useTripOptionsTools'

const me = { by: 'Test' }

function session(start: TripOptions | null = sampleTrip()) {
  const state = { trip: start }
  const host = (): ToolHost => ({
    trip: state.trip,
    kept: state.trip ? [{ id: state.trip.id, title: state.trip.title, updatedAt: '' }] : [],
    edit: (change) => Promise.resolve((state.trip = change(state.trip!))),
    show,
    updateRates: () => {
      state.trip = takeRates(state.trip!, { worth: { CAD: 1, USD: 1.4 }, date: '2030-01-02', by: 'A bank' })
      return Promise.resolve(state.trip)
    },
    open: vi.fn(),
    start: (trip) => {
      state.trip = trip
      return Promise.resolve()
    },
    exportPackage: (kind) => Promise.resolve({ fileName: `trip.${kind}`, bytes: 1 }),
  })
  const show = vi.fn()
  const tools = () => tripOptionsTools(host())
  const call = async (name: string, input: Record<string, unknown> = {}) => {
    const tool = tools().find((item) => item.name === name)
    if (!tool) throw Error(`No tool ${name}`)
    return (await tool.execute(input, { signal: new AbortController().signal })) as Record<string, unknown>
  }
  return { state, show, tools, call }
}

describe('WebMCP tools', () => {
  it('offers only starting tools without a trip', async () => {
    const { tools, call, state } = session(null)
    expect(tools().map(({ name }) => name)).toEqual(['trip_list', 'trip_open', 'trip_start'])
    await call('trip_start', { title: 'Coast', days: 2 })
    expect(state.trip).toMatchObject({ title: 'Coast', dayCount: 2, currency: 'CAD' })
  })

  it('declares every tool closed to extra input, and its words as untrusted', () => {
    const tools = session().tools()
    expect(new Set(tools.map(({ name }) => name)).size).toBe(tools.length)
    for (const tool of tools) {
      expect(tool.inputSchema).toMatchObject({ type: 'object', additionalProperties: false })
      expect(tool.annotations?.untrustedContentHint).toBe(true)
    }
  })

  it('previews without changing anything, then takes the choice under the agent’s name', async () => {
    const { state, call, show } = session()
    const before = state.trip
    const preview = await call('trip_preview_choices', { choices: { stay: 'campsite', show: 'yes' } })
    expect(state.trip).toBe(before)
    const taken = await call('trip_choose', { choices: { stay: 'campsite', show: 'yes' }, agent: 'Planner' })
    expect(taken.total).toBe((preview.budget as { total: number }).total)
    expect(state.trip?.work.log.at(-1)?.by).toBe('Planner')
    expect(show).toHaveBeenLastCalledWith({ decision: 'stay' })
    await expect(call('trip_choose', { choices: { stay: 'castle' } })).rejects.toThrow(/hotel, cabin, campsite/)
    await expect(call('trip_choose', { choices: {} })).rejects.toThrow()
  })

  it('plans things to do: refuses, makes room, drops, and says what is left to sort out', async () => {
    const { state, call, show } = session()
    expect((await call('trip_list_things')).problems).toEqual([])
    expect(show).toHaveBeenLastCalledWith({ things: true })
    expect((await call('trip_read_thing', { thing: 'canoe' })).days).toMatchObject([
      { day: 1 },
      { day: 2, makesRoom: [{ id: 'town', goesTo: 'off the plan' }] },
      { day: 3 },
    ])
    await expect(call('trip_plan_thing', { thing: 'canoe', day: 2 })).rejects.toThrow(/needs the room of Barkerville/)
    await call('trip_plan_thing', { thing: 'canoe', day: 2, make_room: true, agent: 'Planner' })
    expect(state.trip?.work).toMatchObject({ placed: { canoe: 1, town: null } })
    expect(state.trip?.work.log.at(-1)?.by).toBe('Planner')
    await call('trip_want_thing', { thing: 'canoe' })
    const dropped = await call('trip_drop_thing', { thing: 'canoe' })
    expect(dropped.problems).toMatchObject([
      { text: expect.stringMatching(/Nothing is planned/) as string },
      { thing: 'canoe' },
    ])
  })

  it('takes in things an agent found, and reads a comparison', async () => {
    const { state, call, show } = session()
    expect((await call('trip_things_brief', { about: 'music' })).brief).toMatch(/music/)
    const { added } = await call('trip_add_things', { things: [{ title: 'Fiddle night', minutes: 120 }] })
    expect(added).toEqual(['fiddle-night'])
    expect(state.trip?.work.things).toHaveLength(1)
    await call('trip_drop_thing', { thing: 'fiddle-night', remove: true })
    expect(state.trip?.work.things).toEqual([])
    expect(await call('trip_read_comparison', { comparison: 'lakes' })).toMatchObject({
      title: 'Which lake for next time',
    })
    expect(show).toHaveBeenLastCalledWith({ comparison: 'lakes' })
  })

  it('works a new decision through: add, price, compare, note, settle', async () => {
    const { state, call } = session()
    const { decision } = await call('trip_add_decision', { title: 'Lunch on Sunday', kind: 'activity', day: 3 })
    const { option } = await call('trip_add_option', {
      decision,
      title: 'Café',
      price: 45,
      url: 'https://example.com/',
    })
    await call('trip_add_note', { text: 'Opens at 11', decision, option })
    await call('trip_add_note', {
      text: 'Closed on Mondays',
      decision,
      sure: 'confirmed',
      source: 'https://example.com',
    })
    await expect(call('trip_add_note', { text: 'Closed', sure: 'check' })).rejects.toThrow(/decision/)
    await call('trip_mark_option', { decision, option, mark: 'shortlist' })
    const read = await call('trip_compare_options', { decision })
    expect(read).toMatchObject({ options: [{ id: option, price: 45, changeInTotal: 45, mark: 'shortlist' }] })
    await call('trip_choose', { choices: { [decision as string]: option } })
    await call('trip_settle_decision', { decision, settled: true })
    expect(state.trip?.work.status[decision as string]).toBe('settled')
    expect(resolveTrip(state.trip!).days[2].costs.at(-1)).toMatchObject({ label: 'Café', amount: 45 })
  })

  it('works out rooms and the bill for any party, and records bookings', async () => {
    const { state, call, show } = session()
    const groups = await call('trip_compare_group_sizes', { sizes: [2, 5] })
    expect(groups).toMatchObject({
      now: { people: 2, sharing: '1 couple' },
      sizes: [{ party: 2 }, { party: 5, needs: { stay: '3 rooms' } }],
    })
    expect(state.trip?.work.party).toBeUndefined()
    expect(await call('trip_set_party', { people: 5 })).toMatchObject({ needs: { stay: '3 rooms' } })
    await call('trip_set_price', { key: 'stay/hotel', amount: 800 })
    await call('trip_record_booking', { key: 'stay/hotel', paid: 200, agent: 'Planner' })
    expect(show).toHaveBeenLastCalledWith({ view: 'bookings' })
    expect(await call('trip_list_bookings')).toMatchObject({ booked: [{ key: 'stay/hotel', amount: 800, paid: 200 }] })
    expect(await call('trip_read_receipt')).toMatchObject({
      party: 5,
      paid: 200,
      total: resolveTrip(state.trip!).total,
    })
    await call('trip_record_booking', { key: 'stay/hotel', booked: false })
    expect(await call('trip_list_bookings')).toMatchObject({ booked: [] })
    await expect(call('trip_set_party', { people: 0 })).rejects.toThrow(/1 to 100/)
    await expect(call('trip_compare_group_sizes', { sizes: ['two'] })).rejects.toThrow()
  })

  it('sets who shares a room, and says what each pays', async () => {
    const { call } = session()
    const set = await call('trip_set_party', { sharing: [2, 1] })
    const each = set.paidByRoomEach as Record<string, number>
    expect(each['On your own']).toBeGreaterThan(each['In a couple'])
    const groups = await call('trip_compare_group_sizes', { sizes: [[2, 2], 4] })
    const [couples, four] = groups.sizes as { total: number }[]
    expect(couples.total).toBe(four.total)
    await expect(call('trip_set_party', { sharing: [2.5] })).rejects.toThrow(/group sizes/)
    await expect(call('trip_set_party', {})).rejects.toThrow(/people or sharing/)
  })

  it('adds a place and a way to it, which the stays are then weighed by', async () => {
    const { call, show } = session()
    const { areas } = (await call('trip_list_places')) as { areas: { area: string }[] }
    expect(areas.length).toBeGreaterThan(0)
    const { place, area } = await call('trip_add_place', { name: 'Lake', lng: -121.55, lat: 53.1, kind: 'sight' })
    expect(show).toHaveBeenLastCalledWith({ view: 'places', area })
    const ways = await call('trip_add_way', { from: 'wells', to: place, name: 'Bus', minutes: 12, wait: 4, fare: 3 })
    expect(ways).toMatchObject({ to: 'Lake', ways: [{ way: 'Bus', oneWayMinutes: 12, fareEach: 3, fareForAll: 6 }] })
    expect(await call('trip_compare_ways', { from: 'wells' })).toMatchObject({ from: 'Wells' })
    await call('trip_want_place', { place, wanted: false })
    expect((await call('trip_list_stations')).stations).toBeTruthy()
    await expect(call('trip_compare_ways', { from: 'nowhere' })).rejects.toThrow(/No place/)
  })

  it('takes research in from a brief, and follows the trip', async () => {
    const { call, show } = session()
    const { brief } = await call('trip_research_brief', { topic: 'Phones' })
    expect(brief).toContain('trip-research')
    const research = {
      format: 'trip-research',
      version: 1,
      id: 'phones',
      title: 'Phones',
      needs: [{ id: 'data', label: 'Data each', unit: 'GB', amount: 1, per: 'days' }],
      options: [
        { id: 'small', title: 'Small', gives: { data: { amount: 2 } }, rules: [{ label: 'Small', amount: 10 }] },
        { id: 'big', title: 'Big', gives: { data: 'unlimited' }, rules: [{ label: 'Big', amount: 15 }] },
      ],
    }
    const added = await call('trip_add_research', { research })
    expect(added).toMatchObject({ decision: 'phones', options: 2 })
    expect(show).toHaveBeenLastCalledWith({ decision: 'phones' })
    const small = async () =>
      ((await call('trip_compare_options', { decision: 'phones' })).options as { unmet: string[]; price: number }[])[0]
    expect(await small()).toMatchObject({ unmet: ['Data each'], price: 20 })
    await call('trip_set_need', { decision: 'phones', need: 'data', amount: 0.5 })
    expect((await small()).unmet).toEqual([])
  })

  it('shows another currency and keeps prices as they were found', async () => {
    const { call, state } = session()
    const read = await call('trip_set_currency', { daily: true, show: 'usd' })
    expect(read).toMatchObject({ tripCurrency: 'CAD', shownIn: 'USD', rates: ['1 USD = 1.4 CAD, A bank, 2030-01-02'] })
    await call('trip_set_price', { key: 'stay/hotel', amount: 100, currency: 'USD' })
    expect(Object.values(state.trip!.work.prices['stay/hotel'])[0]).toMatchObject({ amount: 100, currency: 'USD' })
    expect(await call('trip_set_currency', { currency: 'USD', rate: 1.5 })).toMatchObject({
      rates: [expect.stringContaining('by hand') as string],
    })
    await expect(call('trip_set_currency', { rate: 2 })).rejects.toThrow(/Name the currency/)
  })

  it('writes a day and puts it back', async () => {
    const { call } = session()
    const timeline = [{ from: '09:00', to: '11:00', kind: 'visit', label: 'Market' }]
    expect(await call('trip_write_day', { day: 2, title: 'Slow', timeline })).toMatchObject({ writtenByHand: true })
    expect(await call('trip_write_day', { day: 2 })).toMatchObject({ writtenByHand: false })
    await expect(call('trip_read_day', { day: 9 })).rejects.toThrow(/1 to 3/)
    expect(await call('trip_export_package', { format: 'zip' })).toMatchObject({ fileName: 'trip.zip' })
  })
})

describe('what the page draws', () => {
  const trip = sampleTrip()
  const now = resolveTrip(trip)
  const [stay] = tripDecisions(trip)

  it('draws the trip a line a day, or one day by its rides', () => {
    expect(tripLines(trip, now).map(({ id }) => id)).toEqual(['day-0', 'day-1', 'day-2'])
    expect(dayLines(trip, now.days[0])[0].coordinates).toHaveLength(3)
    expect(placePins(trip, now.days).map(({ name }) => name)).toEqual(['Wells', 'Barkerville', 'Prince George'])
    expect(placePins(trip, [now.days[1]])[0].order).toBe(1)
    expect(boundsOf([])).toBeNull()
  })

  it('gives a building one pin, by its chosen or cheapest rate', () => {
    const more = addOption(trip, 'stay', { title: 'Small hotel', price: 300, at: stay.options[0].at }, me).trip
    const [decision] = tripDecisions(more)
    const pins = optionPins(more, decision, compareOptions(more, decision))
    expect(pins).toHaveLength(3)
    expect(pins[0]).toMatchObject({ id: 'hotel', chosen: true })
    const out = markOption(trip, 'stay', 'cabin', 'out', me)
    expect(optionPins(out, stay, compareOptions(out, stay)).find(({ id }) => id === 'cabin')?.out).toBe(true)
  })

  it('orders options and keeps rates of one place together', () => {
    const rows = compareOptions(trip, stay)
    expect(groupRows(rows, 'price').map(([row]) => row.option.id)).toEqual(['campsite', 'cabin', 'hotel'])
    const grouped = rows.map((row, i) => ({ ...row, option: { ...row.option, group: i === 1 ? undefined : 'one' } }))
    expect(groupRows(grouped, 'file').map((group) => group.length)).toEqual([2, 1])
  })

  it('gives short facts a column and leaves paragraphs to the details', () => {
    const rows = compareOptions(trip, stay).map((row, i) => ({
      ...row,
      option: {
        ...row.option,
        detail: undefined,
        facts: [
          ['Baths', 'x'.repeat(101 - i)],
          ['Meals', 'Breakfast'],
        ] as [string, string][],
      },
    }))
    expect(factColumns(rows)).toEqual(['Meals'])
    expect(factColumns(rows.slice(1))).toEqual(['Baths', 'Meals'])
  })

  it('filters places by the facts that sort them into kinds, and says what they share once', () => {
    const option = (id: string, group: string, facts: [string, string][]): TripOption => ({
      id,
      title: id,
      group,
      facts,
      at: [0, 0],
      photos: [{ src: 'a.jpg', title: 'A' }],
    })
    const options = [
      option('a1', 'a', [
        ['Meals', 'None'],
        ['Walk', '5 min'],
        ['Room', 'Twin'],
        ['View', 'Garden'],
      ]),
      option('a2', 'a', [
        ['Meals', 'Breakfast'],
        ['Walk', '5 min'],
        ['Room', 'Twin'],
      ]),
      option('b', 'b', [
        ['Meals', 'None'],
        ['Walk', '9 min'],
        ['Room', 'Twin'],
      ]),
      option('c', 'c', [['Meals', 'None']]),
    ]
    expect(factFilters(options)).toEqual([{ label: 'Meals', values: ['None', 'Breakfast'] }])
    expect(sharedFacts(options.slice(0, 2))).toEqual([
      ['Walk', '5 min'],
      ['Room', 'Twin'],
    ])
    expect(showsPlaces({ ...stay, options })).toBe(true)
    expect(showsPlaces({ ...stay, options: options.slice(0, 3) })).toBe(false)
  })

  it('tables add up to the plan', () => {
    const sources = tableSources(trip, now, optionRows(trip, now, undefined))
    expect(sources.map(({ id }) => id)).toEqual(['options', 'days', 'costs'])
    expect(optionRows(trip, now, stay)).toHaveLength(3)
  })

  it('orders a comparison by what matters', () => {
    const { items } = trip.comparisons[0]
    const order = (by: string) => orderItems(items, ['water', 'quiet', 'drive'], by).map(({ id }) => id)
    expect([order(''), order('all'), order('quiet')]).toEqual([
      ['bowron', 'west'],
      ['west', 'bowron'],
      ['bowron', 'west'],
    ])
    expect(averageScore({ id: 'x', title: 'X' }, ['water'])).toBeNull()
  })

  it('reads a day typed as lines, and says which line is wrong', () => {
    const before = now.days[1].plan!.timeline
    expect(readLines('9:00-10:00 > Bus\n10:00-17:00 Walk the historic town', before)).toEqual([
      { from: '09:00', to: '10:00', kind: 'travel', label: 'Bus' },
      {
        from: '10:00',
        to: '17:00',
        kind: 'visit',
        label: 'Walk the historic town',
        place: 'barkerville',
        thing: 'town',
      },
    ])
    expect(() => readLines('noon lunch', before)).toThrow(/noon lunch/)
    expect(() => readLines('12:00-11:00 lunch', before)).toThrow(/ends before/)
  })
})

describe('prices on the map', () => {
  const pin = (id: string, lng: number, amount: number, more: Partial<OptionPin> = {}): OptionPin => ({
    ...{ id, title: id, at: [lng, 53], label: `$${amount}`, amount, words: '', chosen: false, out: false },
    ...more,
  })
  const close = [
    pin('a', -122, 300),
    pin('b', -121.999, 200),
    pin('c', -121.998, 100, { out: true }),
    pin('d', -121, 50),
  ]

  it('are one label where they would cover each other, and come apart on zooming in', () => {
    const [far, near] = [priceLabels(close, 11, null), priceLabels(close, 18, null)]
    expect(far.map(({ text }) => text)).toEqual(['3 from $200', '$50'])
    expect(near.map(({ text }) => text)).toEqual(['$300', '$200', '$100', '$50'])
    expect(near.every(({ shift }) => shift === 0)).toBe(true)
  })

  it('keep the chosen and the open one apart, with room made for them', () => {
    const chosen = close.map((item) => (item.id === 'a' ? { ...item, chosen: true } : item))
    const labels = priceLabels(chosen, 11, 'b')
    expect(labels.map(({ text }) => text)).toEqual(['$300', '$200', '$100', '$50'])
    expect(new Set(labels.slice(0, 3).map(({ shift }) => shift)).size).toBe(3)
  })
})
