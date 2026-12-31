import { describe, expect, it, vi } from 'vitest'
import { addOption, markOption, takeRates, wantPlace } from '@/lib/tripOptions/edits'
import type { TripOption, TripOptions, Vehicle } from '@/lib/tripOptions/model'
import { tripPlaces } from '@/lib/tripOptions/places'
import { compareOptions, resolveTrip, tripDecisions } from '@/lib/tripOptions/resolve'
import { categoryColours, exploreList, finderOf, plannedIds, sameName } from '@/lib/tripOptions/explore'
import { placeLinks } from '@/lib/tripOptions/placeLinks'
import { roadTripSample } from '@/lib/tripOptions/roadTripSample'
import { sampleTrip } from '@/lib/tripOptions/sample'
import { daysWords, toDoGroups, toDoList } from '@/lib/tripOptions/toDo'
import { dayColour } from '@/lib/trips/model'
import { factColumns } from './CompareTable'
import { averageScore, orderItems } from './ComparisonWindow'
import type { OptionPrice } from '@/lib/tripOptions/resolve'
import {
  factFilters,
  groupRows,
  leftOut,
  missesOf,
  placePhotos,
  sharedFacts,
  sharedLinks,
  showsPlaces,
} from './optionGroups'
import { DISPLAY, layerOf, readDisplay, withFigure, withLayer } from './display'
import { dayRows } from './dayRows'
import { readLines } from './DaysPanel'
import {
  boundsOf,
  dayLines,
  drives,
  optionPins,
  placePins,
  plannedRoutes,
  priceLabels,
  railLines,
  tripLines,
  wayLines,
  type OptionPin,
  stopPins,
} from './mapContent'
import { inView, mapLegend } from './mapLegend'
import { dayMark, decisionMark, hourMark, isMarked, stepMark, wayMark } from './marks'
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
    expect(tripLines(trip, now).map(({ day }) => day)).toEqual([0, 1, 2])
    expect(dayLines(trip, now.days[0])[0].coordinates).toHaveLength(3)
    expect(placePins(trip, now.days).map(({ name }) => name)).toEqual(['Wells', 'Barkerville', 'Prince George'])
    expect(placePins(trip, [now.days[1]])[0].order).toBe(1)
    expect(boundsOf([])).toBeNull()
  })

  it('explains every mark that is on the map, and no others', () => {
    const none = { lines: [], places: [], spots: [], options: [] }
    const rows = (content: Partial<Parameters<typeof mapLegend>[0]>, faint?: boolean) =>
      mapLegend({ ...none, ...content }, faint).map(({ label }) => label)
    expect(rows({})).toEqual([])
    const [car] = dayLines(trip, now.days[0])
    const day = { lines: [car, { ...car, id: 'again' }], places: placePins(trip, [now.days[1]]) }
    expect(rows(day)).toEqual(['Car', 'Place, in the order of the day'])
    // A walk and a way nobody drew are both dotted, and say which they are.
    expect(rows({ lines: [{ ...car, walk: true }] })).toEqual(['Walk'])
    expect(rows({ lines: [{ ...car, walk: true, part: undefined }] })).toEqual(['Way not drawn, shown straight'])
    // Day 9 has the colour of day 1.
    const whole = [0, 1, 8].map((index) => ({ ...car, day: index, colour: dayColour(index) }))
    expect(rows({ lines: whole, places: placePins(trip, now.days) })).toEqual([
      'Day 1 and 9',
      'Day 2',
      'Place, in the colour of its day',
    ])
    const pin = { id: 'a', name: 'A', at: [0, 0] as [number, number], kind: 'place' as const }
    expect(rows({ spots: [pin, { ...pin, wanted: true }, { ...pin, kind: 'station' }] })).toEqual([
      'Station',
      'Place you want to see',
      'Place',
    ])
    // Closer in it names only what is there, and a map with a great many lines sums them up.
    const far = {
      ...car,
      title: 'Far',
      coordinates: [
        [10, 10],
        [12, 12],
      ] as [number, number][],
    }
    const near = inView({ ...none, lines: [car, far], spots: [pin] }, [
      [10.9, 10.9],
      [11, 11],
    ])
    expect(near).toMatchObject({ lines: [{ title: 'Far' }], spots: [] })
    const many = Array.from({ length: 12 }, (_, index) => ({ ...car, title: `Line ${index}` }))
    expect(rows({ lines: many })).toEqual(['12 lines, named closer in'])
    const options = optionPins(trip, stay, compareOptions(trip, stay))
    expect(rows({ lines: whole, options }, true)).toEqual(['In the plan', 'Another option'])
  })

  it('lists what the trip is for by city, once each, without stations and check-ins', () => {
    const items = toDoList(trip, now)
    expect(items.map(({ title }) => title)).toEqual(['Wells', 'Barkerville', 'Prince George'])
    expect(items.every(({ days }) => days.length)).toBe(true)
    const starred = toDoList(wantPlace(trip, 'bowron', true, me), now)
    expect(starred.at(-1)).toMatchObject({ place: 'bowron', days: [] })
    expect(toDoGroups(trip, starred, 'area').flatMap(({ items: inside }) => inside)).toHaveLength(starred.length)
    expect(toDoGroups(trip, starred, 'kind').flatMap(({ items: inside }) => inside)).toHaveLength(starred.length)
    // A road trip has its stops, each region under its own heading.
    const road = roadTripSample()
    const groups = toDoGroups(road, toDoList(road, resolveTrip(road)), 'area')
    const headings = groups.map(({ heading }) => heading)
    expect(headings.filter((heading, index) => heading !== headings[index - 1])).toHaveLength(new Set(headings).size)
    expect(daysWords([0, 1, 2, 10])).toBe('Days 1 to 3 and 11')
    expect(daysWords([1])).toBe('Day 2')
    expect(daysWords([4, 5])).toBe('Days 5 to 6')
  })

  it('draws the routes of the plan once each, by what they ride, and keeps what was turned off', () => {
    const routes = plannedRoutes(trip, now)
    expect(routes.length).toBeGreaterThan(0)
    expect(routes.every(({ backdrop, layer }) => backdrop && layer)).toBe(true)
    expect(new Set(routes.map(({ coordinates }) => JSON.stringify(coordinates))).size).toBe(routes.length)
    expect([undefined, 'tram', 'bus', 'plane'].map((vehicle) => layerOf(vehicle as Vehicle))).toEqual([
      'train',
      'train',
      'bus',
      'car',
    ])
    const off = withLayer(withFigure(DISPLAY, 'paid', true), 'bus', false)
    expect(off).toEqual({ figures: ['total', 'remaining', 'day', 'paid'], hidden: ['bus'] })
    expect(readDisplay(JSON.stringify(off))).toEqual(off)
    expect(withLayer(off, 'bus', true).hidden).toEqual([])
    expect(readDisplay('{"figures":["gone","paid"],"hidden":7}')).toEqual({ figures: ['paid'], hidden: [] })
    expect(readDisplay(null)).toEqual(DISPLAY)
  })

  it('names the drives of a road trip by their day, and says they are drawn straight', () => {
    const road = roadTripSample()
    const all = resolveTrip(road)
    const whole = drives(road, all, all.days)
    expect(whole.lines.length).toBeGreaterThan(0)
    const [{ day, title }] = whole.lines
    expect(title).toBe(`Day ${day! + 1}`)
    const labels = (content: typeof whole) => mapLegend({ ...content, spots: [], options: [] }).map((row) => row.label)
    expect(labels(whole)).toContain(title)
    expect(labels(drives(road, all, [all.days[day!]]))).toContain('Way not drawn, shown straight')
  })

  it('says on every line what rides it, and draws one line wherever the trip takes it', () => {
    expect(dayLines(trip, now.days[0])[0]).toMatchObject({ title: 'Car', words: '2 h 30 min', way: 0, part: 0 })
    const car = railLines(trip, 'Car')
    expect(car).toHaveLength(5)
    expect(new Set(car.map(({ way }) => way)).size).toBe(5)
    expect(railLines(trip, 'Nothing')).toEqual([])
  })

  it('draws a ride that runs back along another beside it, and letters the stations', () => {
    const station = (name: string, lng: number) => ({ ...trip.places.wells, name, at: [lng, 35] as [number, number] })
    const ride = (from: string, to: string, path: number) =>
      ({ mode: 'ride', label: `To ${to}`, line: 'Line', minutes: 5, from, to, path }) as const
    const there = {
      ...trip,
      places: { ...trip.places, a: station('A', 139.01), b: station('B', 139), c: station('C', 139.1) },
      // The second is drawn from its far end, as one line for both directions is.
      paths: [[139.01, 139].map((lng) => [lng, 35]), [139.1, 139].map((lng) => [lng, 35])] as [number, number][][],
      journeys: [{ from: 'a', to: 'c', minutes: 10, steps: [ride('a', 'b', 0), ride('b', 'c', 1)] }],
    } as TripOptions
    const day = { ...now.days[0], plan: { ...now.days[0].plan!, journeys: [{ journey: 0, depart: '09:00' }] } }
    const lines = dayLines(there, day)
    expect(lines.map(({ beside }) => beside)).toEqual([true, true])
    expect(lines[1].coordinates[0]).toEqual([139, 35])
    expect(stopPins(there, 0).map(({ letter, name }) => letter + name)).toEqual(['AA', 'BB', 'CC'])
    // On from there the same way is one line after another.
    const on = { ...there, journeys: [{ ...there.journeys[0], steps: [ride('c', 'a', 1), ride('a', 'b', 0)] }] }
    expect(dayLines(on, day).some(({ beside }) => beside)).toBe(false)
  })

  it('finds on the map what an hour of a day is about', () => {
    const [first, second] = now.days
    const drive = first.plan!.timeline.find(({ kind }) => kind === 'travel')!
    expect(hourMark(trip, first.plan!, drive)).toEqual(stepMark(trip, 0, 0))
    const visit = second.plan!.timeline.find(({ place }) => place === 'barkerville')!
    expect(hourMark(trip, second.plan!, visit)).toMatchObject({ key: 'place:barkerville', name: 'Barkerville' })
    expect(hourMark(trip, { journeys: [] }, drive)).toBeUndefined()
    expect(hourMark(trip, first.plan!, { ...drive, from: '22:00', to: '22:30' })).toBeUndefined()
  })

  it('makes one row of all the hours it takes to get somewhere', () => {
    const plan = now.days[0].plan!
    const [drive, visit] = plan.timeline
    const wait = { ...drive, from: '08:45', to: '09:00', label: 'Load the car' }
    expect(dayRows(trip, { ...plan, timeline: [wait, drive, visit] })).toEqual([
      { kind: 'way', journey: 0, steps: [wait, drive] },
      { kind: 'step', step: visit, until: '18:00' },
    ])
    // Written by hand, with no journey under way: each hour is its own row, and a gap after one shows.
    const early = { ...wait, from: '07:00', to: '07:30' }
    expect(dayRows(trip, { ...plan, journeys: [], timeline: [early, wait, drive, visit] })).toEqual([
      { kind: 'step', step: early, until: '07:30' },
      { kind: 'step', step: wait },
      { kind: 'step', step: drive },
      { kind: 'step', step: visit, until: '18:00' },
    ])
  })

  it('lights the lines of a mark and no others', () => {
    const [line] = wayLines(trip, 0)
    expect(isMarked(wayMark(0), line)).toBe(true)
    expect(isMarked(wayMark(0, 1), line)).toBe(false)
    expect(tripLines(trip, now).filter((item) => isMarked(dayMark(1), item))).toHaveLength(1)
    expect(isMarked({ key: 'place:pg', at: [0, 0] }, line)).toBe(false)
    expect(decisionMark(now.chosen, stay)).toMatchObject({ key: 'place:wells' })
    expect(decisionMark({}, stay)).toEqual(dayMark(0))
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
    // The rate booked, added later with no pictures and facts of its own: the place still shows what the others say.
    const booked: TripOption = { id: 'booked', title: 'a', group: 'a', facts: [['Payment', 'On 19 January']] }
    expect(sharedFacts([booked, ...options.slice(0, 2)])).toEqual(sharedFacts(options.slice(0, 2)))
    expect(sharedFacts([booked])).toEqual(booked.facts)
    expect(placePhotos(booked, [booked, options[0]])).toEqual(options[0].photos)
    expect(placePhotos(booked, [booked])).toBeUndefined()
    const site = { title: 'Baths', url: 'https://example.com/baths' }
    const offer = (n: number) => ({ title: 'Offer', url: `https://example.com/offer/${n}` })
    const linked = [booked, ...options.slice(0, 2).map((rate, n) => ({ ...rate, links: [offer(n), site] }))]
    expect(sharedLinks(linked)).toEqual([site])
    expect(showsPlaces({ ...stay, options })).toBe(true)
    expect(showsPlaces({ ...stay, options: options.slice(0, 3) })).toBe(false)
  })

  it('says why a place does not fit the filters, by the rate of it that comes nearest', () => {
    const rate = (id: string, group: string, facts: [string, string][], freeUntil?: string) =>
      ({ option: { id, title: id, group, facts, freeUntil } as TripOption, chosen: false }) as OptionPrice
    const a = [
      rate('a1', 'a', [
        ['Meals', 'No meals'],
        ['Bath', 'Shared'],
      ]),
      rate(
        'a2',
        'a',
        [
          ['Meals', 'Breakfast'],
          ['Bath', 'Shared'],
        ],
        '2027-01-20',
      ),
    ]
    const b = [
      rate(
        'b',
        'b',
        [
          ['Meals', 'Breakfast'],
          ['Bath', 'In the room'],
        ],
        '2027-01-20',
      ),
    ]
    const c = [rate('c', 'c', [['Bath', 'In the room']], '2027-01-10')]
    const wanted = { kinds: { Meals: 'Breakfast', Bath: 'In the room' }, freeOn: '2027-01-15' }
    expect(missesOf(b[0].option, wanted)).toEqual([])
    expect(leftOut([c, a, b], wanted).map(({ rows, why }) => [rows[0].option.group, why])).toEqual([
      ['a', ['Shared']],
      ['c', ['Meals: not known', 'Not free to cancel']],
    ])
    expect(leftOut([a, b, c], { kinds: { Meals: '' } })).toEqual([])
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

describe('exploring', () => {
  it('lists what the trip has by what it is, whether a day goes there or not', () => {
    const trip = sampleTrip()
    const found = exploreList(trip)
    const planned = new Set(toDoList(trip, resolveTrip(trip)).map(({ title }) => title))
    expect(found.some(({ title }) => !planned.has(title))).toBe(true)
    expect(new Set(found.map(({ title }) => title)).size).toBe(found.length)
    const places = tripPlaces(trip)
    for (const { place, category } of found) {
      expect(category).toBeTruthy()
      if (place) expect(['station', 'pier', 'stay']).not.toContain(places[place].kind)
    }
  })

  it('says what a place is, not how a day there is planned', () => {
    const trip = sampleTrip()
    const [id, { name }] = Object.entries(tripPlaces(trip)).find(([key]) => key === 'barkerville')!
    const as = (category: string) => {
      const thing = { id: 'x', title: name, category, place: id } as NonNullable<TripOptions['things']>[number]
      return exploreList({ ...trip, things: [thing] }).find(({ place }) => place === id)
    }
    expect(as('Museum')).toMatchObject({ category: 'Museum', thing: 'x' })
    expect(as('City day')?.category).toBe('Sight')
  })

  it('knows a place near by that the trip has already', () => {
    expect(sameName('Togetsukyo', 'Togetsu-kyō Bridge')).toBe(true)
    expect(sameName('Nara', 'Narai Station')).toBe(false)
    const found = [{ id: 'a', title: 'The old mill', category: 'Sight', at: [10, 50] as [number, number] }]
    const find = finderOf(found)
    expect(find({ name: 'Alte Mühle', at: [10.0003, 50] })?.id).toBe('a')
    expect(find({ name: 'Alte Mühle', at: [10.01, 50] })).toBeUndefined()
    expect(find({ name: 'Old Mill', at: [0, 0] })).toBeUndefined()
    expect(find({ name: 'the old mill', at: [0, 0] })?.id).toBe('a')
    expect(find({ name: 'Upper Town The Old Mill', at: [10.005, 50.002] })?.id).toBe('a')
    expect(find({ name: 'Upper Town The Old Mill', at: [11, 50] })).toBeUndefined()
  })

  it('tells what a day goes to from what is only known', () => {
    const trip = sampleTrip()
    const now = resolveTrip(trip)
    const found = exploreList(trip)
    const planned = plannedIds(now, found)
    const visited = new Set(now.days.flatMap(({ plan }) => plan?.timeline.map(({ place }) => place) ?? []))
    expect(planned.size).toBeGreaterThan(0)
    expect(planned.size).toBeLessThan(found.length)
    for (const { id, place } of found) if (place && visited.has(place)) expect(planned.has(id)).toBe(true)
  })

  it('names each category once in the legend, and not the pins as places', () => {
    const pin = { id: 'a', name: 'A', at: [0, 0] as [number, number], kind: 'place' as const }
    const spots = [
      { ...pin, colour: '#111111', words: 'Museum' },
      { ...pin, id: 'b', colour: '#111111', words: 'Museum', wanted: true },
      { ...pin, id: 'c', colour: '#222222', words: 'Bath' },
    ]
    const rows = mapLegend({ lines: [], places: [], options: [], spots })
    expect(rows.map(({ label, colour }) => [label, colour])).toEqual([
      ['Museum', '#111111'],
      ['Bath', '#222222'],
    ])
  })

  it('gives each category a colour of its own', () => {
    const colours = categoryColours(['Sight', 'Bath', 'Day trip', 'Outdoors', 'Sight'])
    expect(colours.size).toBe(4)
    expect(new Set(colours.values()).size).toBe(4)
  })
})

describe('links to a place elsewhere', () => {
  const at: [number, number] = [-121.5, 53.1]
  const urls = (place: Partial<Parameters<typeof placeLinks>[0]>) =>
    Object.fromEntries(placeLinks({ name: 'Old mill', at, ...place }).map(({ title, url }) => [title, url]))

  it('goes to a map, pictures and an article', () => {
    expect(urls({ area: 'Wells', url: 'https://example.org' })).toEqual({
      Website: 'https://example.org',
      'Google Maps': 'https://www.google.com/maps/search/Old%20mill/@53.10000,-121.50000,17z',
      Photos: 'https://www.google.com/search?udm=2&q=Old%20mill%20Wells',
      Wikipedia: 'https://en.wikipedia.org/wiki/Special:Search?search=Old%20mill',
    })
    expect(urls({ article: 'https://en.wikipedia.org/wiki/Mill' }).Wikipedia).toBe('https://en.wikipedia.org/wiki/Mill')
    expect(Object.keys(urls({ category: 'Food' }))).toEqual(['Google Maps', 'Photos'])
  })

  it('keeps our own note on a place out of them', () => {
    expect(JSON.stringify(placeLinks({ name: 'Old mill · From a friend', at }))).not.toContain('friend')
  })
})
