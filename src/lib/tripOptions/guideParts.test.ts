import { describe, expect, it } from 'vitest'
import { carryWork } from './build'
import { chooseOption } from './edits'
import { EXAMPLE_GUIDE, addGuide, guideBrief, readGuideFile, removeGuide } from './guideEdits'
import { PART_TYPES, readGuideParts, type GuideCard, type GuidePart } from './guideParts'
import { cardFilters, completeCard, fitsKinds, leastOf, sumPrice, tripLink, workPrice } from './guideView'
import { libraryName, searchLibrary, tripGuides, tripLibrary } from './library'
import { readTripOptions, type TripOptions } from './model'
import { withSharing } from './party'
import { compareOptions, resolveTrip, tripDecisions } from './resolve'
import { sampleTrip } from './sample'

const BY = { by: 'Agent' }
const guide = (parts: unknown[], more = {}) => ({ format: 'trip-guide', version: 1, title: 'Test', parts, ...more })
const problems = (parts: unknown[], more = {}) => {
  try {
    readGuideFile(sampleTrip(), guide(parts, more))
  } catch (error) {
    return (error as Error).message
  }
  return ''
}

describe('the parts of a guide', () => {
  it('reads every kind, and the example of the brief has each of them', () => {
    const wrong: string[] = []
    const parts = readGuideParts(EXAMPLE_GUIDE.parts, (words) => wrong.push(words))
    expect(wrong).toEqual([])
    expect(new Set(parts.map(({ type }) => type))).toEqual(new Set(PART_TYPES))
    expect(readGuideFile(sampleTrip(), EXAMPLE_GUIDE).parts).toHaveLength(EXAMPLE_GUIDE.parts.length)
  })

  it('says everything that is wrong at once', () => {
    const said = problems([
      { type: 'html', text: '<b>x</b>' },
      { type: 'text', text: 'Hello <script>x</script>' },
      {
        type: 'cards',
        cards: [{ text: 'No name' }, { title: 'A', price: { amount: 1, currency: 'XYZ' }, tone: 'red' }],
      },
      { type: 'table', columns: [{ label: 'A' }, { label: 'B', as: 'number' }], rows: [['x'], ['x', 'y']] },
      { type: 'text', text: 'See [the hotel](trip:decision/stay/nowhere).' },
      { type: 'steps', steps: [] },
    ])
    for (const words of [
      'type is one of',
      'without HTML',
      'needs a title',
      'tone is good, check, bad',
      'Give rate with XYZ',
      'row 1 has 1 cells for 2 columns',
      'row 2, B: a number or null',
      'no "decision/stay/nowhere"',
      'needs steps',
    ])
      expect(said).toContain(words)
  })

  it('takes no page of its own, and only from the web a link', () => {
    expect(problems([{ type: 'text', text: 'x' }], { html: '<p>' })).toContain('made of parts')
    expect(
      problems([{ type: 'cards', cards: [{ title: 'A', links: [{ title: 'x', url: 'javascript:alert(1)' }] }] }]),
    ).toContain('http address')
    // An address in brackets is a link and no HTML.
    expect(problems([{ type: 'text', text: 'See <https://example.com/a>.' }])).toBe('')
  })

  it('leaves out of a file what it cannot read, and keeps the rest', () => {
    const [read] = readTripOptions({
      ...sampleTrip(),
      guides: [
        { id: 'a', title: 'A', parts: [{ type: 'nope' }, { type: 'text', text: 'Hi' }] },
        { id: 'b', title: 'B' },
      ],
    }).guides!
    expect(read.parts).toEqual([{ type: 'text', id: 'text', text: 'Hi' }])
  })
})

describe('guides written here', () => {
  it('is added, rewritten under the same id and taken away again', () => {
    const added = addGuide(sampleTrip(), guide([{ type: 'text', text: 'One' }]), BY)
    expect(added).toMatchObject({ id: 'test', updated: false })
    const again = addGuide(added.trip, guide([{ type: 'text', text: 'Two' }], { id: 'test' }), BY)
    expect(again.updated).toBe(true)
    expect(tripGuides(again.trip).filter(({ id }) => id === 'test')).toHaveLength(1)
    const kept = readTripOptions(JSON.parse(JSON.stringify(again.trip)))
    expect(kept.work.guides).toEqual(again.trip.work.guides)
    expect(carryWork(kept, sampleTrip()).work.guides).toEqual(kept.work.guides)
    expect(tripGuides(removeGuide(kept, 'test', BY)).map(({ id }) => id)).toEqual(['barkerville'])
  })

  it('makes a page of the package again out of parts, and keeps the page to look back at', () => {
    const trip = readTripOptions({ ...sampleTrip(), guides: [{ id: 'old', title: 'Old', file: 'travel/Old.html' }] })
    expect(guideBrief(trip, '', 'old')).toContain('travel/Old.html')
    const { trip: next } = addGuide(trip, guide([{ type: 'text', text: 'New' }], { id: 'old' }), BY)
    expect(tripGuides(next)).toMatchObject([{ id: 'old', title: 'Test', file: 'travel/Old.html' }])
    expect(tripGuides(removeGuide(next, 'old', BY))).toEqual(trip.guides)
  })

  it('is found by what its cards say, and a link opens on one', () => {
    const trip = sampleTrip()
    const [found] = searchLibrary(tripLibrary(trip, resolveTrip(trip)), 'panning keep what you find')
    expect(found.at).toEqual({ kind: 'guide', id: 'barkerville' })
    expect(found.lines[0].at.item).toBe('gold')
    expect(libraryName(trip, 'guide/barkerville/gold')).toBe('A day in Barkerville')
    expect(libraryName(trip, 'guide/barkerville/tin')).toBeUndefined()
    expect(tripLink('trip:decision/saturday/canoe')).toEqual({ kind: 'decision', id: 'saturday', item: 'canoe' })
    expect(tripLink('https://example.com')).toBeNull()
  })

  it('points only at what the example trip has', () => {
    const trip = sampleTrip()
    const [own] = tripGuides(trip)
    expect(() => readGuideFile(trip, { ...own, format: 'trip-guide', version: 1 })).not.toThrow()
  })
})

describe('what a guide comes to', () => {
  const trip = withSharing(sampleTrip(), [2, 2])
  const part = <K extends 'cards' | 'sum'>(type: K) =>
    tripGuides(trip)[0].parts!.find((item) => item.type === type) as Extract<GuidePart, { type: K }>

  it('prices for one and for everyone travelling', () => {
    expect(workPrice(trip, { amount: 12 })).toMatchObject({ one: 12, all: 48, covers: 1, people: 4 })
    expect(workPrice(trip, { amount: 40, covers: 4 }).all).toBe(40)
    expect(workPrice(trip, { amount: 30, who: 'party' })).toMatchObject({ all: 30, covers: undefined })
  })

  it('adds up a sum with what is switched on', () => {
    const sum = part('sum')
    expect(sumPrice(sum, new Set()).amount).toBe(43)
    expect(sumPrice(sum, new Set(['picnic', 'pan'])).amount).toBe(41)
  })

  it('takes the name, place and price of a card from the trip', () => {
    const { cards, filters } = part('cards')
    const show = completeCard(trip, cards.at(-1)!)
    const decision = tripDecisions(trip).find(({ id }) => id === 'show')!
    const option = decision.options.find(({ id }) => id === 'yes')!
    expect(show.title).toBe(option.title)
    expect(leastOf(compareOptions(trip, decision), option)?.own).toBeGreaterThan(0)
    expect(cardFilters(cards, filters)).toEqual([{ label: 'Good for', values: ['Everyone', 'Children'] }])
    const children = (card: GuideCard) => fitsKinds(card, { 'Good for': 'Children' })
    expect(cards.filter(children).map(({ id }) => id)).toEqual(['gold', 'ride'])
    // Gone from the trip, it stands on its own.
    expect(completeCard(trip, { id: 'x', title: 'X', see: 'decision/none' }).title).toBe('X')
  })
})

describe('the brief', () => {
  it('names the parts, the people and what there is to point at', () => {
    const trip: TripOptions = chooseOption(sampleTrip(), 'show', 'yes', { by: 'You' })
    const brief = guideBrief(trip, 'Parking')
    for (const words of ['Parking', '**`sum`**', '`decision/show/yes`', '`guide/barkerville`', '2 travelling'])
      expect(brief).toContain(words)
  })
})
