import { describe, expect, it, vi } from 'vitest'
import { addOption, markOption } from '@/lib/tripOptions/edits'
import type { TripOptions } from '@/lib/tripOptions/model'
import { compareOptions, resolveTrip, tripDecisions } from '@/lib/tripOptions/resolve'
import { sampleTrip } from '@/lib/tripOptions/sample'
import { groupRows } from './DecisionPanel'
import { readLines } from './DaysPanel'
import { boundsOf, dayLines, optionPins, placePins, tripLines } from './mapContent'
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
    expect(groups).toMatchObject({ now: 2, sizes: [{ party: 2 }, { party: 5, needs: { stay: '3 rooms' } }] })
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

  it('tables add up to the plan', () => {
    const sources = tableSources(trip, now, optionRows(trip, now, undefined))
    expect(sources.map(({ id }) => id)).toEqual(['options', 'days', 'costs'])
    expect(optionRows(trip, now, stay)).toHaveLength(3)
  })

  it('reads a day typed as lines, and says which line is wrong', () => {
    const before = now.days[1].plan!.timeline
    expect(readLines('9:00-10:00 > Bus\n10:00-17:00 Walk the historic town', before)).toEqual([
      { from: '09:00', to: '10:00', kind: 'travel', label: 'Bus' },
      { from: '10:00', to: '17:00', kind: 'visit', label: 'Walk the historic town', place: 'barkerville' },
    ])
    expect(() => readLines('noon lunch', before)).toThrow(/noon lunch/)
    expect(() => readLines('12:00-11:00 lunch', before)).toThrow(/ends before/)
  })
})
