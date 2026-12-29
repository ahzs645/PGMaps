import { describe, expect, it } from 'vitest'
import { metresBetween, SearchIndex, searchOffline, slips, topicsOf, type SearchDoc } from './index'

const home = [-122.75, 53.92] as const
const doc = (title: string, extra: Partial<SearchDoc<string>> = {}): SearchDoc<string> => ({
  title,
  topics: [],
  source: 'BC trails',
  ref: title,
  ...extra,
})
function index(...docs: SearchDoc<string>[]) {
  const made = new SearchIndex<string>()
  docs.forEach((d) => made.add(d))
  return made
}
const titles = (result: ReturnType<typeof searchOffline<string>>) => result.hits.map((h) => h.doc.title)

const downloads = index(
  doc('Fraser River Trail', { topics: ['trails'], at: [-122.74, 53.93] }),
  doc('Fraser Lake Campground', { topics: ['camping'], at: [-124.85, 54.06] }),
  doc('Cottonwood Island', { text: 'river walk', topics: ['trails'], at: [-122.73, 53.92] }),
  doc('Viewpoint', { text: 'Above the Fraser', at: [-122.76, 53.92] }),
)
const yours = index(doc('Hidden spring', { topics: ['yours', 'water'], source: 'Library', text: 'good water' }))
const all = [downloads, yours]

describe('offline search', () => {
  it('needs every word, across title and details, and puts titles first', () => {
    expect(titles(searchOffline(all, { text: 'fraser' }))).toEqual([
      'Fraser Lake Campground',
      'Fraser River Trail',
      'Viewpoint',
    ])
    expect(titles(searchOffline(all, { text: 'river trail' }))).toEqual(['Fraser River Trail', 'Cottonwood Island'])
    expect(titles(searchOffline(all, { text: 'fras camp' }))).toEqual(['Fraser Lake Campground'])
    expect(titles(searchOffline(all, { text: 'fraser volcano' }))).toEqual([])
    expect(searchOffline(all, { text: '  ' }).total).toBe(0)
  })
  it('puts the nearer of two equal matches first and limits by distance', () => {
    const near = searchOffline(all, { text: 'fraser', near: home })
    expect(titles(near).slice(0, 2)).toEqual(['Fraser River Trail', 'Fraser Lake Campground'])
    expect(near.hits[0].distanceM).toBeCloseTo(metresBetween(home, [-122.74, 53.93]))
    expect(titles(searchOffline(all, { text: 'fraser', near: home, withinM: 25_000 }))).toEqual([
      'Fraser River Trail',
      'Viewpoint',
    ])
    // No position on the record, or none known: it cannot be said to be near.
    expect(titles(searchOffline(all, { text: 'spring', near: home, withinM: 25_000 }))).toEqual([])
    expect(titles(searchOffline(all, { text: 'fraser', withinM: 25_000 }))).toEqual([])
  })
  it('filters by topic and says how many matched beyond the limit', () => {
    expect(titles(searchOffline(all, { text: 'fraser', topic: 'camping' }))).toEqual(['Fraser Lake Campground'])
    expect(searchOffline(all, { text: 'fraser', limit: 1 })).toMatchObject({ total: 3, hits: { length: 1 } })
  })
  it('corrects a misspelled word only when nothing is spelled that way', () => {
    const fixed = searchOffline(all, { text: 'frasier trail' })
    expect(fixed.corrected).toBe('fraser trail')
    expect(titles(fixed)[0]).toBe('Fraser River Trail')
    expect(searchOffline(all, { text: 'cotonwod' }).corrected).toBe('cottonwood')
    expect(searchOffline(all, { text: 'cotton' }).corrected).toBeUndefined()
    // Short words and numbers are taken as typed.
    expect(searchOffline(all, { text: 'lak' }).corrected).toBeUndefined()
    expect(searchOffline([index(doc('Road 7421'))], { text: '7412' }).total).toBe(0)
  })
  it('reads accents as plain letters', () => {
    expect(titles(searchOffline([index(doc('Lac La Pêche'))], { text: 'peche' }))).toEqual(['Lac La Pêche'])
  })
})

it('counts slips and stops early', () => {
  expect(slips('river', 'rievr', 2)).toBe(1)
  expect(slips('river', 'rivers', 1)).toBe(1)
  expect(slips('river', 'lake', 1)).toBe(2)
})

it('reads a topic from layer names, by whole words', () => {
  expect(topicsOf('Recreation sites')).toEqual(['camping'])
  expect(topicsOf('Hiking trails')).toEqual(['trails'])
  expect(topicsOf('Drinking water')).toEqual(['water'])
  expect(topicsOf('Campus buildings · Jewellery')).toEqual([])
})

it('searches a province of trails quickly', () => {
  const names = ['Ridge', 'Creek', 'Falls', 'Meadow', 'Summit', 'Canyon', 'Bluff', 'Pass']
  const big = new SearchIndex<number>()
  for (let i = 0; i < 40_000; i++)
    big.add({
      title: names[i % 8] + ' ' + i,
      text: 'hiking trail region ' + (i % 90),
      topics: ['trails'],
      source: 'BC',
      ref: i,
    })
  const start = performance.now()
  expect(searchOffline([big], { text: 'canyn trail' }).corrected).toBe('canyon trail')
  // Generous: this holds the search to something typed at, not to a benchmark.
  expect(performance.now() - start).toBeLessThan(1500)
})
