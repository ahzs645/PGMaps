import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { buildTripOptions } from './build'
import {
  addDecision,
  addNote,
  addOption,
  cancelBooking,
  chooseAll,
  chooseOption,
  markOption,
  recordBooking,
  removeDecision,
  removeOption,
  setAssumption,
  setDay,
  setParty,
  setPrice,
  setStatus,
} from './edits'
import {
  GUIDE_FILE,
  PLAN_FILE,
  exportTripPackage,
  openTripPackage,
  packageName,
  readPackageFiles,
  tripJson,
} from './files'
import { TRIP_OPTIONS_FILE, createTripOptions, readTripOptions, type TripOptions } from './model'
import { unitSentence, unitsNeeded } from './party'
import { comparePartySizes, receiptCsv, tripBookings, tripReceipt } from './receipt'
import { compareOptions, decisionApplies, resolveTrip, tripDeadlines, tripDecisions } from './resolve'
import { sampleTrip } from './sample'
import { describeBookings, describeDay, describeDecision, describePreview, describeTrip, tripMarkdown } from './summary'
import { toTrip } from './toTrip'

const me = { by: 'Test', at: '2027-01-01T00:00:00.000Z' }
const again = (trip: TripOptions) => readTripOptions(JSON.parse(JSON.stringify(trip)))
const sample = sampleTrip()

describe('building and pricing', () => {
  it('prices any combination, and stores each day only by what it depends on', () => {
    const { total, categories, undecided } = resolveTrip(sample)
    expect(total).toBe(360 + 72 + 50 + 220)
    expect(categories.find(({ category }) => category === 'Lodging')?.total).toBe(360)
    expect(undecided).toEqual([])
    expect(sample.calendar[0].costs?.lodging.needs).toEqual(['stay'])
    expect(sample.calendar[2].plan?.needs).toEqual(['stay'])
    expect(sample.calendar[1].costs?.tickets.needs).toEqual(expect.arrayContaining(['saturday', 'show']))
  })

  it('compares options through the whole trip, meals and fuel included', () => {
    const [stay] = tripDecisions(sample)
    const rows = compareOptions(sample, stay)
    expect(rows.map(({ option, own }) => [option.id, own])).toEqual([
      ['hotel', 360],
      ['cabin', 290],
      ['campsite', 70],
    ])
    expect(rows[0].change).toBe(0)
    expect(rows[2].change).not.toBe(70 - 360)
    expect(rows[1].travelChange).toBeGreaterThan(0)
  })

  it('refuses a planner whose answer the tables cannot repeat', () => {
    let calls = 0
    const plan = { title: 'Day', timeline: [] }
    expect(() =>
      buildTripOptions({
        source: {
          id: 'x',
          title: 'X',
          startDate: '',
          decisions: [
            {
              id: 'a',
              title: 'A',
              kind: 'other',
              options: [
                { id: 'one', title: 'One' },
                { id: 'two', title: 'Two' },
              ],
            },
          ],
        },
        chosen: { a: 'one' },
        evaluate: () => [{ plan, costs: { c: [{ category: 'C', label: 'c', amount: calls++ }] } }],
      }),
    ).toThrow(/does not match/)
  })

  it('keeps choices, notes and added options when it is built again, and says what it dropped', () => {
    let trip = chooseOption(sample, 'stay', 'cabin', me)
    trip = addNote(trip, 'Ask about the canoe', 'stay/cabin', me)
    trip = addOption(trip, 'stay', { title: 'Friend’s place', price: 0 }, me).trip
    const next = sampleTrip(again(trip))
    expect(next.work.chosen.stay).toBe('cabin')
    expect(next.work.notes).toHaveLength(1)
    expect(tripDecisions(next)[0].options.at(-1)?.basedOn).toBe('cabin')

    const { dropped } = buildTripOptions({
      source: { id: 'y', title: 'Y', startDate: '', decisions: [] },
      chosen: {},
      evaluate: () => [],
      previous: again(trip),
    })
    expect(dropped.join()).toMatch(/cabin/)
  })
})

describe('working on a trip', () => {
  it('starts blank and is decided by hand', () => {
    let trip = createTripOptions({ title: 'Blank', dayCount: 2 })
    const added = addDecision(trip, { title: 'Hotel', kind: 'stay', day: 0, nights: 1 }, me)
    trip = addOption(added.trip, added.decision.id, { title: 'First', price: 100, paid: 40 }, me).trip
    trip = addOption(trip, added.decision.id, { title: 'First', price: 80 }, me).trip
    const ids = tripDecisions(trip)[0].options.map(({ id }) => id)
    expect(new Set(ids).size).toBe(2)
    expect(resolveTrip(trip).undecided).toEqual([added.decision.id])
    trip = chooseOption(trip, added.decision.id, ids[0], me)
    trip = setDay(
      trip,
      1,
      { title: 'Walk', timeline: [{ from: '09:00', to: '10:00', kind: 'visit', label: 'Park' }] },
      me,
    )
    const now = resolveTrip(again(trip))
    expect(now).toMatchObject({ total: 100, paid: 40, remaining: 60, undecided: [] })
    expect(now.days[1].plan?.title).toBe('Walk')
    expect(resolveTrip(setDay(trip, 1, null, me)).days[1].plan).toBeNull()
    expect(() => setDay(trip, 2, null, me)).toThrow(/1 to 2/)
    expect(tripDecisions(removeDecision(trip, added.decision.id, me))).toEqual([])
  })

  it('prices an added option on the days of the one it stands in for', () => {
    const { trip, option } = addOption(sample, 'stay', { title: 'Inn', price: 200, basedOn: 'cabin' }, me)
    const [inn, cabin] = [option.id, 'cabin'].map((stay) => resolveTrip(trip, { ...trip.work.chosen, stay }))
    expect(cabin.total - inn.total).toBe(90)
    expect(inn.days[0].plan).toEqual(cabin.days[0].plan)
    const taken = chooseOption(trip, 'stay', option.id, me)
    expect(removeOption(taken, 'stay', option.id, me).work.chosen.stay).toBeUndefined()
    expect(() => removeOption(sample, 'stay', 'hotel', me)).toThrow(/Rule it out/)
  })

  it('warns of a booking the plan does not use, with what was paid', () => {
    const booked = again(sample)
    booked.decisions[0].options[0].booked = true
    booked.calendar[0].costs!.lodging.values.forEach((items) =>
      items.forEach((item) => item.amount === 360 && (item.paid = 100)),
    )
    expect(resolveTrip(booked)).toMatchObject({ paid: 100, unused: [] })
    const { unused, paid } = resolveTrip(booked, { ...booked.work.chosen, stay: 'cabin' })
    expect(paid).toBe(0)
    expect(unused.map(({ option, paid }) => [option.id, paid])).toEqual([['hotel', 100]])
  })

  it('names the choices when one is wrong, and changes nothing', () => {
    expect(() => chooseOption(sample, 'nope', 'x', me)).toThrow(/stay, saturday, show/)
    expect(() => chooseAll(sample, { stay: 'cabin', show: 'x' }, '', me)).toThrow(/no, yes/)
    expect(() => addNote(sample, '  ', undefined, me)).toThrow()
  })

  it('leaves an extra idle when its decision does not apply', () => {
    const trip = chooseAll(sample, { saturday: 'paddle' }, '', me)
    const without = { ...trip.work.chosen }
    delete without.show
    expect(resolveTrip(trip, without).undecided).toEqual([])
    expect(describeTrip(trip).decisions.find(({ id }) => id === 'show')).toMatchObject({ applies: false })
  })

  it('logs who did what', () => {
    let trip = markOption(sample, 'stay', 'campsite', 'out', { by: 'Agent' })
    trip = setStatus(trip, 'stay', 'settled', me)
    trip = setAssumption(trip, { reserve: 250 }, me)
    expect(trip.work.log.map(({ by }) => by)).toEqual(['Agent', 'Test', 'Test'])
    expect(resolveTrip(trip).reserve).toBe(250)
    expect(again(trip)).toEqual(trip)
  })
})

describe('reading', () => {
  it('refuses other files and newer versions in words', () => {
    expect(() => readTripOptions({})).toThrow()
    expect(() => readTripOptions({ ...sample, version: 99 })).toThrow()
  })

  it('drops links and photos that are not safe to open', () => {
    const odd = JSON.parse(tripJson(sample)) as TripOptions
    odd.decisions[0].options[0].links = [
      { title: 'Bad', url: 'javascript:alert(1)' },
      { title: 'Good', url: 'https://example.com/' },
    ]
    odd.decisions[0].options[0].photos = [
      { src: '../../etc/passwd', title: 'x' },
      { src: 'img/a.jpg', title: 'a' },
    ]
    const [option] = readTripOptions(odd).decisions[0].options
    expect(option.links?.map(({ title }) => title)).toEqual(['Good'])
    expect(option.photos?.map(({ src }) => src)).toEqual(['img/a.jpg'])
  })
})

describe('packages', () => {
  const zip = zipSync({
    'trip/README.md': strToU8('Mine'),
    'trip/img/a.jpg': new Uint8Array([1, 2, 3]),
    ['trip/' + TRIP_OPTIONS_FILE]: strToU8(tripJson(sample)),
    ['trip/old/' + TRIP_OPTIONS_FILE]: strToU8('{}'),
  })

  it('opens a zip or the bare file, and says when there is none', () => {
    expect(openTripPackage(zip)).toMatchObject({ root: 'trip/', trip: { title: sample.title } })
    expect(openTripPackage(strToU8(tripJson(sample))).root).toBeNull()
    expect(() => openTripPackage(zipSync({ 'a.txt': strToU8('a') }))).toThrow(TRIP_OPTIONS_FILE)
    expect([...readPackageFiles(zip, 'trip/', ['img/a.jpg', 'img/b.jpg'])]).toEqual([
      ['img/a.jpg', new Uint8Array([1, 2, 3])],
    ])
  })

  it('exports the package with the new trip and the rest untouched, over and over', () => {
    const trip = chooseOption(sample, 'stay', 'cabin', me)
    const once = exportTripPackage(trip, { bytes: zip, root: 'trip/' })
    const twice = exportTripPackage(openTripPackage(once).trip, { bytes: once, root: 'trip/' })
    const files = unzipSync(twice)
    expect(Object.keys(files).sort()).toEqual(
      [...Object.keys(unzipSync(zip)), 'trip/' + PLAN_FILE, 'trip/' + GUIDE_FILE].sort(),
    )
    expect(strFromU8(files['trip/README.md'])).toBe('Mine')
    expect(strFromU8(files['trip/old/' + TRIP_OPTIONS_FILE])).toBe('{}')
    expect(openTripPackage(twice).trip).toEqual(trip)
    expect(strFromU8(files['trip/' + PLAN_FILE])).toContain('Cabin at Bowron Lake')
    expect(Object.keys(unzipSync(exportTripPackage(trip)))).toContain(TRIP_OPTIONS_FILE)
    expect(packageName(trip, 'zip')).toBe('Long-weekend-example.zip')
  })
})

describe('in words', () => {
  it('says the plan, a preview and a day', () => {
    expect(tripMarkdown(sample)).toContain('| Where to sleep | open | Small hotel in Wells · Queen room |')
    expect(tripDeadlines(sample)[0]).toMatchObject({ date: '2027-07-28', decision: 'stay' })
    const preview = describePreview(sample, { stay: 'campsite' })
    expect(preview.changeInTotal).toBeLessThan(0)
    expect(preview.daysChanged.map(({ day }) => day)).toContain(1)
    expect(describeDay(sample, 0).timeline?.[0]).toContain('(travel)')
    expect(() => describeDay(sample, 3)).toThrow(/1 to 3/)
    const decision = describeDecision(sample, sample.decisions[0])
    expect(decision.options[0]).toMatchObject({ id: 'hotel', price: 360, chosen: true })
  })

  it('makes a trip to tick off', () => {
    const trip = toTrip(sample)
    expect(trip.days.map((day) => day.stops.map((stop) => stop.name))).toEqual([
      ['Wells'],
      ['Barkerville'],
      ['Prince George'],
    ])
    expect(trip.days[1].stops[0]).toMatchObject({ time: '10:00', note: 'Walk the historic town' })
  })
})

describe('how many are travelling', () => {
  const for_ = (people: number, trip = sample) => resolveTrip(setParty(trip, people, me))
  const costOf = (people: number, label: string, trip = sample) =>
    for_(people, trip)
      .days.flatMap((day) => day.costs)
      .find((item) => item.label.startsWith(label))

  it('grows each cost by how many of it the party needs', () => {
    expect(costOf(3, 'Two nights')).toMatchObject({ amount: 720, basis: 'estimate' })
    expect(costOf(4, 'Two nights')?.amount).toBe(720)
    expect(costOf(1, 'Two nights')?.amount).toBe(360)
    expect(costOf(3, 'Town admission')).toMatchObject({ amount: 75 })
    expect(costOf(3, 'Town admission')?.basis).toBeUndefined()
    // One car up to five, then two.
    expect([2, 5, 6].map((people) => costOf(people, 'Fuel')?.amount)).toEqual([36, 36, 72])
    expect(setParty(sample, 2, me)).toBe(sample)
    expect(for_(3).reserve).toBe(150)
    expect(for_(3, setAssumption(sample, { reserve: 80 }, me)).reserve).toBe(80)
    expect(setParty(setParty(sample, 7, me), 2, me).work.party).toBeUndefined()
    expect(() => setParty(sample, 0, me)).toThrow(/1 to 100/)
  })

  it('says rooms for rooms and one each for pods', () => {
    const { trip } = addOption(sample, 'stay', { title: 'Pods', price: 90, sleeps: 1, unit: 'pod' }, me)
    const [stay] = tripDecisions(trip)
    const said = (id: string, people: number) =>
      unitSentence(unitsNeeded(trip, stay, stay.options.find((option) => option.id === id)!, people)!)
    expect(said('hotel', 2)).toBe('1 room, sleeping 2')
    expect(said('hotel', 3)).toBe('2 rooms, sleeping 2 each, 1 bed spare')
    expect(said('cabin', 5)).toBe('1 cabin, sleeping 6, 1 bed spare')
    expect(said('pods', 3)).toBe('3 pods, one each')
    const pods = chooseOption(trip, 'stay', 'pods', me)
    expect(costOf(3, 'Pods', pods)?.amount).toBe(135)
  })

  it('leaves out a question that only fits some parties', () => {
    const split = { ...sample.decisions[1], onlyForParty: [2] }
    expect([2, 3].map((people) => decisionApplies(split, {}, people))).toEqual([true, false])
    const either = {
      ...sample.decisions[1],
      appliesWhen: [
        { decision: 'a', options: ['x'] },
        { decision: 'b', options: ['y'] },
      ],
    }
    expect(decisionApplies(either, { a: 'z', b: 'y' }, 2)).toBe(true)
    expect(decisionApplies(either, { a: 'z' }, 2)).toBe(false)
  })

  it('compares sizes round the one now, and any others asked for', () => {
    expect(comparePartySizes(sample).map(({ party }) => party)).toEqual([1, 2, 3, 4])
    expect(comparePartySizes(setParty(sample, 7, me)).map(({ party }) => party)).toEqual([6, 7, 8, 9])
    const [two, three] = comparePartySizes(sample, [2, 3])
    expect(two.total).toBe(resolveTrip(sample).total)
    expect(three).toMatchObject({ total: for_(3).total, units: [{ decision: 'stay', words: '2 rooms' }] })
  })

  it('uses a price seen for that many instead of the estimate, and only for that many', () => {
    const trip = setPrice(setParty(sample, 3, me), 'stay/hotel', 500, me)
    expect(costOf(3, 'Two nights', trip)).toMatchObject({ amount: 500 })
    expect(costOf(3, 'Two nights', trip)?.basis).toBeUndefined()
    expect(costOf(4, 'Two nights', trip)).toMatchObject({ amount: 720, basis: 'estimate' })
    expect(again(trip)).toEqual(trip)
    expect(resolveTrip(setPrice(trip, 'stay/hotel', null, me)).total).toBe(for_(3).total)
  })

  it('prices an added option for the party it was added for', () => {
    const { trip } = addOption(setParty(sample, 4, me), 'stay', { title: 'House', price: 400 }, me)
    const chosen = chooseOption(trip, 'stay', 'house', me)
    expect([2, 4, 5].map((people) => costOf(people, 'House', chosen)?.amount)).toEqual([400, 400, 800])
  })
})

describe('bookings', () => {
  const stateOf = (trip: TripOptions, key: string) => tripBookings(trip).find((item) => item.key === key)

  it('lists what is booked and what is not, and records a booking', () => {
    expect(tripBookings(sample).map(({ key, state }) => [key, state])).toEqual([
      ['stay/hotel', 'todo'],
      ['buy/admission', 'todo'],
    ])
    let trip = recordBooking(sample, 'stay/hotel', { price: 340, paid: 100 }, me)
    trip = recordBooking(trip, 'buy/admission', {}, me)
    expect(stateOf(trip, 'stay/hotel')).toMatchObject({ state: 'booked', amount: 340, paid: 100, unitsToBook: 0 })
    expect(resolveTrip(trip)).toMatchObject({ paid: 150, total: resolveTrip(sample).total - 20 })
    expect(again(trip)).toEqual(trip)
    expect(describeBookings(trip).stillToBook).toEqual([])
    expect(resolveTrip(chooseOption(trip, 'stay', 'cabin', me)).unused).toMatchObject([{ paid: 100 }])
    expect(resolveTrip(cancelBooking(trip, 'stay/hotel', me)).paid).toBe(50)
  })

  it('keeps a booking when the party grows, and says how much more to book', () => {
    const trip = setParty(recordBooking(sample, 'stay/hotel', {}, me), 3, me)
    expect(stateOf(trip, 'stay/hotel')).toMatchObject({
      state: 'part',
      unitsToBook: 1,
      amount: 720,
      paid: 360,
      estimate: true,
    })
    // Fewer people do not get money back.
    expect(resolveTrip(setParty(trip, 1, me)).days[0].costs[0]).toMatchObject({ amount: 360, paid: 360 })
  })

  it('cancels a booking the file came with', () => {
    const source = again(sample)
    source.decisions[0].options[0].booked = true
    expect(stateOf(source, 'stay/hotel')?.state).toBe('booked')
    expect(stateOf(cancelBooking(source, 'stay/hotel', me), 'stay/hotel')?.state).toBe('todo')
    expect(() => cancelBooking(sample, 'stay/hotel', me)).toThrow(/not booked/)
    expect(() => recordBooking(sample, 'buy/moon', {}, me)).toThrow(/nothing to buy/)
    expect(() => recordBooking(sample, 'stay', {}, me)).toThrow(/decision\/option/)
    expect(() => recordBooking(sample, 'stay/hotel', { price: 5, paid: 9 }, me)).toThrow(/More is paid/)
  })
})

describe('the receipt', () => {
  it('adds up to the plan for any party, with a stay spread over its nights', () => {
    for (const people of [1, 2, 3, 7]) {
      const trip = recordBooking(setParty(sample, people, me), 'stay/hotel', { price: 500.01, paid: 99.98 }, me)
      const [plan, receipt] = [resolveTrip(trip), tripReceipt(trip)]
      expect(receipt.total).toBeCloseTo(plan.total, 6)
      expect(receipt.paid).toBeCloseTo(plan.paid, 6)
      expect(receipt.estimated).toBeCloseTo(plan.estimated, 6)
      expect(receipt.paid + receipt.seen + receipt.estimated).toBeCloseTo(receipt.total, 6)
      expect(receipt.days.reduce((n, day) => n + day.total, 0)).toBeCloseTo(plan.total, 6)
    }
    const [first, second, third] = tripReceipt(sample).days
    expect(first.lines[0]).toMatchObject({ amount: 180, night: { of: 1, nights: 2 }, status: 'seen' })
    expect(second.lines.some(({ night }) => night?.of === 2)).toBe(true)
    expect(third.lines.every(({ status }) => status === 'estimate')).toBe(true)
  })

  it('is in the plan in words and as a spreadsheet', () => {
    expect(tripMarkdown(setParty(sample, 3, me))).toMatch(/## Still to book[\s\S]*2 rooms[\s\S]*## Receipt\n\nFor 3\./)
    const csv = receiptCsv(sample).trim().split('\r\n')
    expect(csv).toHaveLength(1 + tripReceipt(sample).days.reduce((n, day) => n + day.lines.length, 0) + 1)
    expect(csv.at(-1)).toContain('Total for 2')
  })
})
