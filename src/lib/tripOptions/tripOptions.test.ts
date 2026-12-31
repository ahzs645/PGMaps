import { addResearch, readResearch, readResearchText, researchBrief } from './research'
import {
  convertTo,
  fetchRates,
  readBankOfCanada,
  readEcb,
  ratesInUse,
  shown,
  shownCurrency,
  usedCurrencies,
} from './currency'
import { foundPrice, optionFit, tripFacts, unmetNeeds, workRule } from './rules'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { buildTripOptions, carryWork } from './build'
import {
  addDecision,
  addNote,
  addOption,
  addPlace,
  addWay,
  cancelBooking,
  chooseAll,
  chooseOption,
  markOption,
  recordBooking,
  removeDecision,
  removeOption,
  removePlace,
  removeWay,
  setAssumption,
  setDay,
  setNeed,
  setParty,
  setPrice,
  setRate,
  setStatus,
  showIn,
  takeRates,
  wantPlace,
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
import {
  MAX_DECISIONS,
  MAX_OPTIONS,
  TRIP_OPTIONS_FILE,
  createTripOptions,
  readTripOptions,
  type TripOptions,
} from './model'
import { groupsOf, partyOf, readSharing, sharingWords, unitSentence, unitsFor, unitsNeeded } from './party'
import {
  areaPlaces,
  destinations,
  kmBetween,
  nearby,
  reach,
  rideLines,
  staysByReach,
  tripStations,
  wantedPlaces,
  wayName,
  waysBetween,
} from './places'
import { categoryLines, comparePartySizes, receiptCsv, setBookingNeeded, tripBookings, tripReceipt } from './receipt'
import { compareOptions, decisionApplies, resolveTrip, tripDeadlines, tripDecisions } from './resolve'
import { sampleTrip } from './sample'
import {
  bookingText,
  describeArea,
  describeBookings,
  describeDay,
  describeDecision,
  describeGroups,
  describePreview,
  describeReceipt,
  describeStations,
  describeTrip,
  describeWays,
  tripMarkdown,
} from './summary'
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
    expect([2, 3].map((people) => decisionApplies(sample, split, {}, people))).toEqual([true, false])
    const either = {
      ...sample.decisions[1],
      appliesWhen: [
        { decision: 'a', options: ['x'] },
        { decision: 'b', options: ['y'] },
      ],
    }
    expect(decisionApplies(sample, either, { a: 'z', b: 'y' }, 2)).toBe(true)
    expect(decisionApplies(sample, either, { a: 'z' }, 2)).toBe(false)
  })

  it('compares sizes round the one now, and any others asked for', () => {
    // The number now comes twice: sharing as they do, and a room each.
    expect(comparePartySizes(sample).map(({ party }) => party)).toEqual([1, 2, 2, 3, 4])
    expect(comparePartySizes(setParty(sample, 7, me)).map(({ party }) => party)).toEqual([6, 7, 7, 8, 9])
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

  it('can leave an optional ride undecided without a reminder and bring it back', () => {
    const source = again(sample)
    source.decisions.push({
      id: 'shuttle',
      kind: 'transport',
      title: 'Take a shuttle',
      day: 1,
      deadlines: [{ date: '2027-07-29', label: 'Request shuttle' }],
      findings: [{ sure: 'check', text: 'Where is the stop?' }],
      options: [{ id: 'walk', title: 'Walk', costs: [{ category: 'Transport', label: 'Walk', amount: 0 }] }],
    })
    const skipped = again(setBookingNeeded(source, 'shuttle', false, me))
    expect(describeBookings(skipped).noBookingNeeded).toMatchObject([{ key: 'shuttle', category: 'Transport' }])
    const overview = describeTrip(skipped)
    expect(overview.undecided).not.toContain('shuttle')
    expect(overview.stillToBook.some((line) => line.key === 'shuttle')).toBe(false)
    expect(overview.deadlines.some((line) => line.decision === 'shuttle')).toBe(false)
    expect(overview.toCheck.some((line) => line.decision === 'shuttle')).toBe(false)
    expect(tripMarkdown(skipped)).toContain('## No booking needed\n\n- Take a shuttle')
    expect(resolveTrip(skipped).total).toBe(resolveTrip(source).total)
    expect(resolveTrip(setBookingNeeded(skipped, 'shuttle', true, me)).undecided).toContain('shuttle')
    const walking = chooseAll(skipped, { shuttle: 'walk' }, 'Walk', me)
    expect(walking.work.noBooking).toBeUndefined()
    // A way that costs nothing leaves nothing to book.
    expect(stateOf(walking, 'shuttle/walk')).toBeUndefined()
    expect(() => setBookingNeeded(skipped, 'missing', false, me)).toThrow(/current plan/)
  })

  it('keeps costs, protects existing bookings and clears skips after purchase or a change of choice', () => {
    const skip = setBookingNeeded(sample, 'buy/admission', false, me)
    expect(resolveTrip(skip).total).toBe(resolveTrip(sample).total)
    const paid = recordBooking(skip, 'buy/admission', {}, me)
    expect(paid.work.noBooking).toBeUndefined()
    expect(() => setBookingNeeded(paid, 'buy/admission', false, me)).toThrow(/booked or paid/)
    expect(() => setBookingNeeded(setParty(paid, 3, me), 'buy/admission', false, me)).toThrow(/booked or paid/)
    const other = chooseOption(setBookingNeeded(sample, 'stay/hotel', false, me), 'stay', 'cabin', me)
    expect(stateOf(other, 'stay/cabin')?.state).toBe('todo')
    expect(other.work.noBooking).toBeUndefined()
    const malformed = again({
      ...sample,
      work: { ...sample.work, noBooking: ['buy/admission', 'buy/admission', 'x/y/z', '', '__proto__'] },
    })
    expect(malformed.work.noBooking).toEqual(['buy/admission'])
  })

  it('copies a single stay with its dates, units, payments, policy and listing', () => {
    const trip = recordBooking(sample, 'stay/hotel', { paid: 125 }, me)
    const stay = stateOf(trip, 'stay/hotel')!
    const text = bookingText(trip, { ...stay, estimate: true, url: 'https://example.org/room' })
    expect(text).toContain('Jul 31, 2027 to Mon, Aug 2, 2027 · 2 nights')
    expect(text).toContain('1 room, sleeping 2')
    expect(text).toContain('$125 paid · $235 due (estimate)')
    expect(text).toContain('Free cancellation up to three days before')
    expect(text).toContain('https://example.org/room')
    expect(text).not.toContain('Town admission')
  })

  it('keeps both dates and exchange details on one purchase, with the link from its checked price', () => {
    const source = again(sample)
    source.decisions.push({
      id: 'fare',
      title: 'Ferry fare',
      kind: 'other',
      purchase: 'boat',
      options: [{ id: 'pair', title: 'Return' }],
    })
    for (const day of [0, 2]) {
      source.calendar[day].costs!.boat = {
        needs: [],
        pick: { '': 0 },
        values: [
          [
            {
              label: day ? 'Sail back' : 'Sail out',
              category: 'Transport',
              amount: 20,
              buy: 'boat',
              note: 'Show voucher',
            },
          ],
        ],
      }
    }
    const trip = again(setPrice(source, 'buy/boat', 36, me, { link: 'https://example.org/ferry' }))
    const line = stateOf(trip, 'buy/boat')!
    expect(line).toMatchObject({ decision: 'fare', amount: 36, url: 'https://example.org/ferry' })
    expect(compareOptions(trip, trip.decisions.at(-1)!)[0].own).toBe(36)
    expect(describeBookings(trip).stillToBook.find((row) => row.key === 'buy/boat')?.parts).toMatchObject([
      { day: 1, date: '2027-07-31' },
      { day: 3, date: '2027-08-02' },
    ])
    expect(bookingText(trip, line)).toMatch(/Jul 31.*\nSail out\nShow voucher\nMon, Aug 2.*\nSail back/)
    expect(bookingText(trip, line)).not.toContain('left')
    expect(resolveTrip(recordBooking(trip, 'buy/boat', {}, me)).paid).toBe(36)
  })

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
    const text = bookingText(trip, stateOf(trip, 'stay/hotel')!)
    expect(text).toContain('1 of 2 rooms booked')
    expect(text).toContain('1 more to book')
    expect(text).toContain('$360 paid')
    expect(text).not.toContain('due')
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
    expect(csv).toHaveLength(1 + tripReceipt(sample).days.reduce((n, day) => n + day.lines.length, 0) + 2)
    expect(csv.at(-2)).toContain('Total for 2: 1 couple')
    expect(csv.at(-1)).toContain('Split evenly')
  })
})

describe('who shares a room', () => {
  const each = (trip: TripOptions) =>
    Object.fromEntries(tripReceipt(trip).shares.map(({ size, perPerson }) => [size, perPerson]))

  it('pairs people up unless told otherwise', () => {
    expect([1, 2, 3, 4].map((people) => sharingWords(people))).toEqual([
      '1 single',
      '1 couple',
      '1 couple and 1 single',
      '2 couples',
    ])
    expect(sharingWords([3, 2, 1, 1])).toBe('1 group of 3, 1 couple and 2 singles')
    expect([readSharing('4'), readSharing('2+1')]).toEqual([4, [2, 1]])
    for (const wrong of ['', '2+', '0', '1.5', '60+60']) expect(() => readSharing(wrong)).toThrow(/Give a number/)
    expect(setParty(sample, 3, me).work).toMatchObject({ party: 3 })
    expect(setParty(sample, [1, 2], me).work.groups).toBeUndefined()
    const friends = setParty(sample, [1, 1], me)
    expect(friends.work.groups).toEqual([1, 1])
    expect(again(friends)).toEqual(friends)
    // Another friend sleeps alone too. Going back to couples is said with groups.
    expect(groupsOf(setParty(friends, 3, me))).toEqual([1, 1, 1])
    expect(groupsOf(setParty(friends, [2], me))).toEqual([2])
    expect(partyOf(setParty(friends, [2], me))).toBe(2)
    // Groups that do not add up to the party are not believed.
    expect(readTripOptions({ ...sample, work: { groups: [2, 2] } }).work.groups).toBeUndefined()
  })

  it('counts rooms by group, pods by person and a cabin for everyone', () => {
    expect([[2, 2], [2, 1, 1], [1, 1, 1, 1], [3, 1], [4]].map((groups) => unitsFor(groups, 2))).toEqual([2, 3, 4, 3, 2])
    expect(unitsFor([1, 1, 1], 1)).toBe(3)
    expect(unitsFor([1, 1, 1], 6)).toBe(1)
    const lodging = (groups: number[]) =>
      resolveTrip(setParty(sample, groups, me)).categories.find(({ category }) => category === 'Lodging')?.total
    expect([[2], [1, 1], [2, 2], [1, 1, 1, 1]].map(lodging)).toEqual([360, 720, 720, 1440])
  })

  it('gives a couple what two alone would pay, and the single the rest', () => {
    const two = tripReceipt(sample)
    expect(two.shares).toMatchObject([{ size: 2, count: 1 }])
    expect(two.shares[0].perPerson).toBeCloseTo(two.total / 2, 9)
    // Fuel is for the whole car, so with nothing shared across groups the couple pays the same with a third along.
    const three = setParty(sample, 3, me)
    const fuel = 72
    expect(each(three)[2]).toBeCloseTo((two.total - fuel) / 2 + fuel / 3, 9)
    expect(each(three)[1] - each(three)[2]).toBeCloseTo(180, 9)
    expect(tripReceipt(three).perPerson).toBeCloseTo(tripReceipt(three).total / 3, 1)
  })

  it('always adds up to the whole receipt, by category and by day', () => {
    for (const groups of [[2, 2], [2, 1], [1, 1, 1], [3, 2, 2, 1], [5]])
      for (const stay of ['hotel', 'cabin', 'campsite']) {
        const trip = chooseOption(setParty(sample, groups, me), 'stay', stay, me)
        const paid = recordBooking(trip, `stay/${stay}`, { price: 501, paid: 100 }, me)
        for (const { total, shares, days } of [tripReceipt(trip), tripReceipt(paid)]) {
          const all = (value: (share: (typeof shares)[number]) => number) =>
            shares.reduce((n, share) => n + value(share) * share.size * share.count, 0)
          expect(all(({ perPerson }) => perPerson)).toBeCloseTo(total, 6)
          expect(all(({ categories }) => categories.reduce((n, item) => n + item.perPerson, 0))).toBeCloseTo(total, 6)
          days.forEach((day, index) => expect(all((share) => share.days[index])).toBeCloseTo(day.total, 6))
        }
      }
  })

  it('keeps prices and bookings for the way people shared when they were made', () => {
    const friends = setParty(sample, [1, 1], me)
    const priced = setPrice(friends, 'stay/hotel', 500, me)
    expect(priced.work.prices['stay/hotel']).toMatchObject({ '2x2': { amount: 500 } })
    expect(again(priced)).toEqual(priced)
    expect(resolveTrip(priced).total - resolveTrip(sample).total).toBe(140)
    expect(resolveTrip(setParty(priced, [2], me)).total).toBe(resolveTrip(sample).total)
    const booked = recordBooking(friends, 'stay/hotel', {}, me)
    expect(booked.work.bookings['stay/hotel']).toMatchObject({ party: 2, units: 2, price: 720 })
    expect(again(booked)).toEqual(booked)
    expect(tripBookings(booked)[0]).toMatchObject({ state: 'booked', unitsToBook: 0 })
    // One room booked for the couple is one short when they want a room each.
    const couple = setParty(recordBooking(sample, 'stay/hotel', {}, me), [1, 1], me)
    expect(tripBookings(couple)[0]).toMatchObject({ state: 'part', unitsToBook: 1, amount: 720, paid: 360 })
  })

  it('is said to agents and in the plan', () => {
    const three = setParty(sample, 3, me)
    expect(describeReceipt(three)).toMatchObject({
      sharing: '1 couple and 1 single',
      paidByRoom: [{ who: 'In a couple' }, { who: 'On your own' }],
    })
    expect(describeGroups(sample, [[1, 1]]).sizes[0]).toMatchObject({
      sharing: '2 singles',
      needs: { stay: '2 rooms' },
    })
    expect(tripMarkdown(three)).toMatch(/In a couple, each \| On your own, each/)
  })
})

describe('places and ways', () => {
  const AREA = 'Barkerville and Bowron'
  const stay = (trip: TripOptions) => tripDecisions(trip)[0]

  it('weighs stays by every place of the area, then only by the wanted ones', () => {
    expect(wantedPlaces(sample, AREA).map(({ id }) => id)).toEqual(['barkerville', 'bowron', 'wells'])
    const canoe = wantPlace(sample, 'bowron', true, me)
    expect(again(canoe)).toEqual(canoe)
    const far = staysByReach(canoe, stay(canoe))
    expect(far.get('cabin')).toMatchObject({ average: 0, known: 1 })
    // The one journey is known from the lake. It takes as long from town.
    expect(far.get('campsite')).toMatchObject({ average: 35, known: 1 })
    expect(far.get('hotel')?.to[0]).toMatchObject({ id: 'bowron' })
    expect(far.get('hotel')?.to[0].how).not.toBe('known')
    expect(wantPlace(canoe, 'bowron', false, me).work.wants).toEqual([])
    expect(() => wantPlace(sample, 'moon', true, me)).toThrow(/No place/)
  })

  it('takes a new place into its area, and a new stay by what is next door', () => {
    const { trip, id } = addPlace(sample, { name: 'Gold panning', at: [-121.516, 53.067] }, me)
    expect(trip.work.places[id]).toMatchObject({ area: AREA, kind: 'sight' })
    expect(trip.work.wants).toEqual([id])
    expect(again(trip)).toEqual(trip)
    expect(reach(trip, { place: 'bowron' }, id)).toMatchObject({ how: 'near', by: 'Barkerville' })
    const near = addOption(trip, 'stay', { title: 'Guesthouse', price: 200, at: [-121.565, 53.1025] }, me).trip
    const guest = staysByReach(near, stay(near)).get('guesthouse')
    expect(guest?.to[0]).toMatchObject({ how: 'near', name: 'Gold panning' })
    expect(guest?.average).toBeLessThan(25)
    const gone = removePlace(trip, id, me)
    expect(gone.work).toMatchObject({ places: {}, wants: [] })
    expect(() => removePlace(sample, 'wells', me)).toThrow(/Only places added/)
    expect(() => addPlace(sample, { name: 'Nowhere', at: [400, 0] }, me)).toThrow(/longitude/)
    expect(kmBetween([-121.5669, 53.1019], [-121.5172, 53.0661])).toBeCloseTo(5.2, 0)
  })

  it('compares the ways between two places, with their time, fare and hours', () => {
    const ways = waysBetween(sample, 'wells', 'barkerville')
    expect(ways.map(({ journey }) => [wayName(journey), journey.minutes])).toEqual([
      ['Car', 10],
      ['Shuttle bus', 27],
    ])
    expect(waysBetween(sample, 'barkerville', 'wells').every(({ back }) => back)).toBe(true)
    expect(describeWays(setParty(sample, 3, me), 'wells', 'barkerville').to).toBe('Barkerville')
    expect(describeWays(setParty(sample, 3, me), 'wells', 'barkerville')).toMatchObject({
      ways: [
        {},
        { fareEach: 6, fareForAll: 18, minutes: { walk: 5, wait: 10, ride: 12 }, departures: expect.any(Array) },
      ],
    })
    expect(destinations(sample, 'wells').map(({ id }) => id)).toEqual(['barkerville', 'pg'])
    expect(tripStations(sample)).toMatchObject([{ id: 'stop', lines: [{ name: 'Shuttle bus' }] }])
    expect(describeStations(sample, AREA)).toMatchObject([{ name: 'Wells bus stop' }])
    expect(describeWays(sample, 'wells', 'bowron')).toMatchObject({ ways: [], noneLookedUp: expect.any(String) })
  })

  it('adds a way, which the stays use, and takes it off again', () => {
    const boat = { from: 'wells', to: 'bowron', title: 'Water taxi', minutes: 30, wait: 10, fare: 20, vehicle: 'boat' }
    const { trip, id } = addWay(sample, { ...boat, vehicle: 'boat' }, me)
    expect(again(trip)).toEqual(trip)
    expect(waysBetween(trip, 'wells', 'bowron')[0].journey).toMatchObject({ title: 'Water taxi', fare: 20 })
    expect(reach(trip, { place: 'wells' }, 'bowron')).toMatchObject({ minutes: 30, how: 'known', fare: 20 })
    expect(removeWay(trip, id, me).work.journeys).toEqual([])
    expect(() => addWay(sample, { ...boat, vehicle: 'boat', wait: 40 }, me)).toThrow(/minutes/)
    expect(() => addWay(sample, { ...boat, vehicle: 'boat', to: 'moon' }, me)).toThrow(/No place/)
    // A place that leaves the source takes what was built on it along, and says so.
    const places = Object.fromEntries(Object.entries(sample.places).filter(([key]) => key !== 'bowron'))
    const carried = carryWork(wantPlace(trip, 'bowron', true, me), { ...sample, places })
    expect(carried.work).toMatchObject({ wants: [], journeys: [] })
    expect(carried.dropped).toHaveLength(2)
  })

  it('tells agents about an area', () => {
    const area = describeArea(sample, AREA)
    expect(area.stays[0].closestFirst.map(({ averageMinutes }) => averageMinutes)).toEqual(
      [...area.stays[0].closestFirst.map(({ averageMinutes }) => averageMinutes)].sort((a, b) => a - b),
    )
    expect(() => describeArea(sample, 'Mars')).toThrow(/Areas: Barkerville/)
    expect(areaPlaces(sample, AREA).at(-1)?.kind).toBe('station')
    expect(describeDecision(sample, stay(sample)).options[0]).toHaveProperty('toWantedPlaces')
  })
})

describe('growing', () => {
  const many = (decisions: number, options: number) =>
    Array.from({ length: decisions }, (_, d) => ({
      id: `d${d}`,
      title: `Decision ${d}`,
      kind: 'other' as const,
      options: Array.from({ length: options }, (_, o) => ({ id: `o${o}`, title: `Option ${o}` })),
    }))
  const build = (decisions: number, options: number) =>
    buildTripOptions({
      source: { id: 'big', title: 'Big', startDate: '2027-01-01', decisions: many(decisions, options) },
      chosen: Object.fromEntries(many(decisions, options).map(({ id }) => [id, 'o0'])),
      evaluate: (chosen) => [
        {
          plan: { title: 'Day', timeline: [] },
          costs: {
            all: Object.values(chosen).map((option, i) => ({
              category: 'Other',
              label: `Cost ${i}`,
              amount: Number(option.slice(1)),
            })),
          },
        },
      ],
      probes: 2,
      checks: 5,
    })

  it('takes options the planner has no days for, priced by themselves', () => {
    const cost = { category: 'Other', label: 'Room', amount: 70 }
    const [decision, other] = many(2, 3)
    const make = (option: object) =>
      buildTripOptions({
        source: {
          id: 'borrowed',
          title: 'Borrowed',
          startDate: '2030-03-04',
          decisions: [
            { ...decision, options: [...decision.options, { id: 'extra', title: 'Extra', ...option }] },
            other,
          ],
        },
        chosen: { d0: 'o0', d1: 'o1' },
        evaluate: (chosen) => {
          if (chosen.d0 === 'extra') throw Error('The planner does not know it.')
          return [
            {
              plan: { title: `Day of ${chosen.d0}`, timeline: [] },
              costs: {
                all: Object.entries(chosen).map(([id, option]) => ({
                  category: 'Other',
                  label: id,
                  amount: Number(option.slice(1)),
                  decision: id,
                })),
              },
            },
          ]
        },
      }).trip
    const plan = resolveTrip(make({ basedOn: 'o2', costs: [cost] }), { d0: 'extra', d1: 'o1' })
    expect(plan.total).toBe(71)
    expect(plan.days[0].plan?.title).toBe('Day of o2')
    expect(() => make({ basedOn: 'nothing', costs: [cost] })).toThrow(/d0\/extra is based on nothing/)
    expect(() => make({ basedOn: 'o2' })).toThrow(/needs costs/)
  })

  it('says what is over a limit and drops nothing in silence', () => {
    expect(() => build(MAX_DECISIONS + 1, 1)).toThrow(/61 decisions. A file holds up to 60/)
    expect(() => build(1, MAX_OPTIONS + 1)).toThrow(/201 options for d0/)
    expect(() => build(5, 12)).toThrow(/Day 1 all changes with d0, d1.*248832 combinations/)
    expect(build(3, 10).trip.decisions).toHaveLength(3)
  })

  it('keeps every added option and decision in the total, the bookings and the receipt', () => {
    let trip = sample
    for (let i = 0; i < 20; i++) {
      const added = addDecision(trip, { title: `Extra ${i}`, kind: 'transport', day: i % 3 }, me)
      trip = added.trip
      for (let o = 0; o < 10; o++)
        trip = addOption(trip, added.decision.id, { title: `Way ${o}`, price: 10 + o }, me).trip
      trip = chooseOption(trip, added.decision.id, 'way-5', me)
    }
    const total = resolveTrip(sample).total + 20 * 15
    expect(resolveTrip(trip).total).toBe(total)
    expect(tripReceipt(trip).total).toBe(total)
    expect(tripBookings(trip)).toHaveLength(22)
    expect(again(trip)).toEqual(trip)
    expect(tripReceipt(trip).shares[0].perPerson).toBeCloseTo(total / 2, 6)
  })
})

describe('research and prices that follow the trip', () => {
  const plan = (id: string, gb: number, amount: number, every: number, more = {}) => ({
    id,
    title: id,
    gives: { data: { amount: gb, per: 'days', every }, number: false },
    rules: [{ label: id, amount, per: 'days', every, ...more }],
  })
  const research = {
    format: 'trip-research',
    version: 1,
    id: 'phone',
    title: 'Phone and data',
    kind: 'other',
    category: 'Phone and data',
    needs: [
      { id: 'data', label: 'Data each', amount: 1, per: 'days', unit: 'GB' },
      { id: 'number', label: 'Local number', wish: true },
    ],
    options: [
      plan('small', 2, 8, 30),
      plan('month', 20, 20, 30),
      plan('days', 5, 4, 2),
      {
        id: 'mix',
        title: 'One voice line',
        gives: { data: 'unlimited', number: true },
        rules: [
          { label: 'Voice', amount: 60, who: 'party' },
          { label: 'Data', amount: 20, who: 'others' },
        ],
      },
      { id: 'town', title: 'Hotel wifi', rules: [{ label: 'Wifi', amount: 5, per: 'nights:Barkerville and Bowron' }] },
    ],
  }
  const found = addResearch(sample, research, me).trip
  const phone = (trip: TripOptions) => tripDecisions(trip).find(({ id }) => id === 'phone')!
  const price = (trip: TripOptions, option: string) =>
    resolveTrip(chooseOption(trip, 'phone', option, me)).categories.find(
      ({ category }) => category === 'Phone and data',
    )?.total

  it('prices options from the days, the nights and the people of the trip', () => {
    expect(Object.fromEntries(tripFacts(sample).map(({ id, value }) => [id, value]))).toEqual({
      days: 3,
      nights: 2,
      people: 2,
      'nights:Barkerville and Bowron': 2,
    })
    expect(['small', 'month', 'days', 'mix', 'town'].map((id) => price(found, id))).toEqual([16, 40, 16, 80, 20])
    const three = setParty(found, 3, me)
    expect(['month', 'days', 'mix'].map((id) => price(three, id))).toEqual([60, 24, 100])
    expect(['days', 'mix'].map((id) => price({ ...found, dayCount: 5 }, id))).toEqual([24, 80])
    expect(price(setParty(found, 1, me), 'mix')).toBe(60)
    const voice = chooseOption(three, 'phone', 'mix', me)
    const { shares, total } = tripReceipt(voice)
    expect(shares.reduce((n, share) => n + share.perPerson * share.size * share.count, 0)).toBeCloseTo(total, 6)
    expect(resolveTrip(voice).undecided).toEqual([])
  })

  it('changes other currencies at the trip’s rate, or the rule’s', () => {
    const trip = { ...sample, exchange: { currency: 'USD', rate: 1.4 } }
    expect(workRule(trip, { label: 'a', amount: 10, currency: 'USD' }).amount).toBe(28)
    expect(workRule(sample, { label: 'a', amount: 10, currency: 'EUR', rate: 1.6 }).amount).toBe(32)
    // What was found stays readable beside it, unless amounts are read in that currency already.
    const option = { id: 'a', title: 'A', rules: [{ label: 'a', amount: 10, currency: 'USD' }] }
    expect(foundPrice(trip, option)).toMatch(/^USD .*20/)
    expect(foundPrice(showIn(trip, 'USD', me), option)).toBe('')
    expect(foundPrice(trip, { id: 'b', title: 'B', rules: [{ label: 'b', amount: 5 }] })).toBe('')
    expect(ratesInUse(trip)).toBe('1 USD = 1.4 CAD (from the file)')
    expect(ratesInUse(setRate(trip, 'EUR', 1.6, me))).toBe(
      '1 USD = 1.4 CAD (from the file), 1 EUR = 1.6 CAD (set by hand)',
    )
    const euros = { ...research, options: [plan('a', 1, 1, 1, { currency: 'EUR' })] }
    expect(() => readResearch(euros, sample)).toThrow(/what 1 EUR costs in CAD/)
  })

  it('holds options against what each person needs, and lets people change it', () => {
    const unmet = (trip: TripOptions) =>
      phone(trip)
        .options.filter((option) => unmetNeeds(trip, phone(trip), option).length)
        .map(({ id }) => id)
    expect(unmet(found)).toEqual(['small', 'town'])
    expect(optionFit(found, phone(found), phone(found).options[0]).map(({ words }) => words)).toEqual([
      '2 GB of 3 GB',
      'No',
    ])
    const more = setNeed(found, 'phone', 'data', 8, me)
    expect(unmet(more)).toEqual(['small', 'month', 'days', 'town'])
    expect(again(more)).toEqual(more)
    expect(() => setNeed(found, 'phone', 'number', 1, me)).toThrow(/no amount/)
  })

  it('keeps what was found out, with how sure it is and where it was read', () => {
    const findings = [
      { text: 'Turn roaming off first.', sure: 'confirmed', url: 'https://example.com/help' },
      { text: 'Whether the phones take an eSIM.', sure: 'check' },
    ]
    const known = addResearch(sample, { ...research, findings }, me).trip
    const noted = addNote(known, 'The shop closes at five.', research.id, me, { sure: 'reported' })
    const plain = addNote(noted, 'Ask again on Monday.', research.id, me)
    const decision = tripDecisions(plain).find(({ id }) => id === research.id)!
    expect(describeDecision(plain, decision).findings.map(({ text, sure }) => [sure, text])).toEqual([
      ['confirmed', findings[0].text],
      ['check', findings[1].text],
      ['reported', 'The shop closes at five.'],
    ])
    expect(describeTrip(plain).toCheck).toEqual([{ decision: research.id, text: findings[1].text }])
    expect(tripMarkdown(plain)).toContain('- To check: Whether the phones take an eSIM.')
    expect(readTripOptions(JSON.parse(tripJson(plain)))).toEqual(plain)
    expect(() => addNote(sample, 'Yes', 'stay', me, { sure: 'maybe' })).toThrow(/confirmed, reported, check/)
    expect(() => addNote(sample, 'Yes', 'stay', me, { sure: 'check', url: 'here' })).toThrow(/web address/)
    expect(() => readResearch({ ...research, findings: [{ sure: 'check' }] }, sample)).toThrow(/finding needs a text/)
  })

  it('books and prices a researched option like any other', () => {
    const taken = recordBooking(chooseOption(found, 'phone', 'month', me), 'phone/month', { price: 38, paid: 38 }, me)
    expect(price(taken, 'month')).toBe(38)
    expect(tripBookings(taken).find(({ key }) => key === 'phone/month')).toMatchObject({ state: 'booked' })
    expect(price(cancelBooking(taken, 'phone/month', me), 'month')).toBe(40)
    expect(again(found)).toEqual(found)
  })

  it('takes newer research over the old and keeps the choice', () => {
    const chosen = chooseOption(found, 'phone', 'month', me)
    const cheaper = { ...research, options: [plan('month', 20, 15, 30), plan('new', 9, 9, 30)] }
    const next = addResearch(chosen, cheaper, me)
    expect(next).toMatchObject({ updated: true, options: 2, dropped: undefined })
    expect(price(next.trip, 'month')).toBe(30)
    const gone = addResearch(chosen, { ...research, options: [plan('new', 9, 9, 30)] }, me)
    expect(gone.dropped).toMatch(/month/)
    expect(gone.trip.work.chosen.phone).toBeUndefined()
    // For a decision of the file it only adds.
    const cabins = {
      ...research,
      id: 'stay',
      kind: 'stay',
      needs: undefined,
      options: [{ id: 'hut', title: 'Hut', rules: [{ label: 'Hut', amount: 50, per: 'nights', who: 'party' }] }],
    }
    const hut = chooseOption(addResearch(sample, cabins, me).trip, 'stay', 'hut', me)
    expect(resolveTrip(hut).categories.find(({ category }) => category === 'Phone and data')).toBeUndefined()
    expect(
      resolveTrip(hut)
        .days.flatMap(({ costs }) => costs)
        .find(({ label }) => label.startsWith('Hut'))?.amount,
    ).toBe(100)
  })

  it('says everything that is wrong at once and changes nothing', () => {
    const wrong = {
      ...research,
      options: [
        { title: 'No price' },
        plan('moon', 1, 1, 1, { per: 'moons' }),
        { ...plan('odd', 1, 1, 1), gives: { colour: true } },
      ],
    }
    expect(() => addResearch(sample, wrong, me)).toThrow(/No price: give it rules.*moon.*Count by days.*gives\.colour/)
    expect(() => readResearch({}, sample)).toThrow(/trip-research/)
  })

  it('briefs any agent, whose answer goes straight in', () => {
    const brief = researchBrief(sample, 'eSIM')
    expect(brief).toContain('`nights:Barkerville and Bowron`: 2')
    expect(brief).toMatch(/- 2 travelling: 1 couple/)
    // The example in the brief is itself a valid answer.
    expect(readResearch(readResearchText(brief), sample).options).toHaveLength(2)
    expect(readResearchText('Here you go: {"a": 1} Enjoy')).toEqual({ a: 1 })
    expect(() => readResearchText('nothing')).toThrow(/no JSON/)
  })

  it('comes with a built file, and gives way when the source brings it too', () => {
    const { trip } = buildTripOptions({
      source: { id: 'x', title: 'X', startDate: '2027-01-01', decisions: [] },
      chosen: {},
      evaluate: () => [{ plan: { title: 'Day', timeline: [] }, costs: {} }],
      research: [{ ...research, options: research.options.slice(0, 2) }],
    })
    expect(trip.decisions).toMatchObject([{ id: 'phone', options: [{}, {}] }])
    const mine = chooseOption(found, 'phone', 'month', me)
    const { work } = carryWork(mine, { ...sample, decisions: [...sample.decisions, trip.decisions[0]] })
    expect(work).toMatchObject({ decisions: [], chosen: { phone: 'month' } })
    expect(work.options.phone.map(({ id }) => id)).toEqual(['days', 'mix', 'town'])
  })
})

describe('money in other currencies', () => {
  const table = { worth: { CAD: 1, JPY: 0.008, USD: 1.4 }, date: '2030-01-02', by: 'A bank' }
  const rated = () => takeRates(sampleTrip(), table, '2030-01-02')

  it('keeps a price as it was found and follows the rate', () => {
    const trip = setPrice(rated(), 'stay/cabin', 100, me, { currency: 'USD' })
    expect(Object.values(trip.work.prices['stay/cabin'])[0]).toMatchObject({ amount: 100, currency: 'USD', rate: 1.4 })
    const price = (at: TripOptions) =>
      compareOptions(at, tripDecisions(at)[0]).find(({ option }) => option.id === 'cabin')?.own
    const before = price(trip)!
    const after = price(setRate(trip, 'USD', 1.5, me))!
    expect(after - before).toBeCloseTo(10)
    // A file read where no rates are known still has the one the price was saved with.
    const alone = { ...trip, work: { ...trip.work, rates: undefined } }
    expect(price(readTripOptions(JSON.parse(tripJson(alone))))).toBe(before)
  })

  it('books and adds options in another currency', () => {
    const booked = recordBooking(rated(), 'stay/hotel', { price: 200, paid: 50, currency: 'USD' }, me)
    const line = tripBookings(booked).find(({ key }) => key === 'stay/hotel')
    expect(line).toMatchObject({ amount: 280, paid: 70 })
    const added = addOption(rated(), 'stay', { title: 'Lodge', price: 10_000, currency: 'JPY' }, me)
    expect(added.option.costs).toMatchObject([{ amount: 10_000, currency: 'JPY' }])
    expect(compareOptions(added.trip, tripDecisions(added.trip)[0]).at(-1)?.option.title).toBe('Lodge')
    expect(usedCurrencies(added.trip)).toContain('JPY')
    expect(() => setPrice(rated(), 'stay/hotel', 5, me, { currency: 'CHF' })).toThrow(/No rate for CHF/)
  })

  it('shows everything in another currency without touching a price', () => {
    const trip = showIn(rated(), 'JPY', me)
    expect(shownCurrency(trip)).toBe('JPY')
    expect(resolveTrip(trip).total).toBe(resolveTrip(rated()).total)
    expect(shown(trip, 8)).toBe('¥1,000')
    expect(convertTo(trip, 8, 'CAD')).toBe(8)
    expect(receiptCsv(trip)).toContain('Amount (JPY)')
    expect(tripMarkdown(trip)).toContain('1 JPY = 0.008 CAD, A bank, 2030-01-02')
    expect(showIn(trip, 'CAD', me).work.show).toBeUndefined()
    expect(() => showIn(trip, 'CHF', me)).toThrow(/No rate/)
  })

  it('leaves a rate set by hand alone until it is given back', () => {
    const mine = setRate(rated(), 'USD', 1.5, me)
    const log = mine.work.log.length
    const later = takeRates(mine, { ...table, worth: { ...table.worth, USD: 1.3, JPY: 0.009 } }, '2030-01-03')
    expect(later.work.rates).toMatchObject({ USD: { rate: 1.5, set: true }, JPY: { rate: 0.009 } })
    expect(later.work.log).toHaveLength(log)
    expect(setRate(later, 'USD', null, me).work.ratesOn).toBeUndefined()
    expect(() => setRate(later, 'CAD', 2, me)).toThrow()
    expect(() => setRate(later, 'USD', 0, me)).toThrow()
  })

  it('reads the daily rates, and goes to the second source when the first fails', async () => {
    const bank = {
      observations: [
        { d: '2030-01-02', FXUSDCAD: { v: '1.4' }, FXJPYCAD: { v: '0.008' } },
        { d: '2022-04-30', FXRUBCAD: { v: '0.018' } },
      ],
    }
    expect(readBankOfCanada(bank)).toMatchObject({ date: '2030-01-02', worth: { CAD: 1, USD: 1.4, JPY: 0.008 } })
    expect(readBankOfCanada(bank).worth.RUB).toBeUndefined()
    const ecb = { base: 'CAD', date: '2030-01-02', rates: { USD: 0.5 } }
    expect(readEcb(ecb).worth).toEqual({ CAD: 1, USD: 2 })
    const asked: string[] = []
    const table = await fetchRates((url) => {
      asked.push(url)
      return Promise.resolve({ ok: asked.length > 1, json: () => Promise.resolve(ecb) })
    }, 'USD')
    expect([asked.length, table.by]).toEqual([2, 'European Central Bank'])
    // In a trip counted in dollars a Canadian one costs half of one.
    expect(takeRates({ ...sampleTrip(), currency: 'USD' }, table).work.rates?.CAD.rate).toBe(0.5)
    await expect(fetchRates(() => Promise.reject(Error('offline')), 'CAD')).rejects.toThrow('offline')
  })

  it('reads the one rate of an older file as set by hand', () => {
    const old = { ...sampleTrip(), exchange: { currency: 'USD', rate: 1.3 } }
    const read = readTripOptions({ ...old, work: { ...old.work, rate: 1.45 } })
    expect(read.work.rates).toMatchObject({ USD: { rate: 1.45, set: true } })
  })
})

describe('what a click opens', () => {
  const trip = sampleTrip()
  const now = resolveTrip(trip)

  it('names the lines the trip rides, with the stops on them', () => {
    expect(rideLines(trip).map(({ name, vehicle, stops }) => [name, vehicle, stops])).toEqual([
      ['Car', 'car', []],
      ['Shuttle bus', 'bus', ['stop', 'barkerville']],
    ])
  })

  it('says which stay and which place is close, so each can be opened', () => {
    const { stays, places } = nearby(trip, trip.places.wells.at)
    expect(stays[0]).toMatchObject({ id: 'hotel', decision: 'stay', minutes: 1 })
    expect(places.map(({ id }) => id)).toEqual(['wells'])
  })

  it('takes every category of the receipt apart without losing a cent', () => {
    for (const { category, total } of now.categories) {
      const lines = categoryLines(tripReceipt(trip), category)
      expect(lines.reduce((sum, { amount }) => sum + amount, 0)).toBeCloseTo(total)
      expect(new Set(lines.map(({ label, decision }) => `${label}/${decision}`)).size).toBe(lines.length)
    }
    expect(categoryLines(tripReceipt(trip), 'Lodging')).toMatchObject([{ decision: 'stay', nights: 2, days: [0, 1] }])
    expect(tripReceipt(trip).days[0].lines.find(({ night }) => night)?.decision).toBe('stay')
  })
})
