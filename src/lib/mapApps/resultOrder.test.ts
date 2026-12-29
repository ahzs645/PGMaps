import { expect, it } from 'vitest'
import { MAP_APPS } from './catalogue'
import type { Place } from './places'
import { openingOrder, orderedRows, resultOrders } from './resultOrder'

const place = (title: string, more: Partial<Place> = {}): Place => ({ title, layer: 'Food', detail: [], ...more })
const titles = (rows: ReturnType<typeof orderedRows>) => rows.map((row) => row.place.title)
const visit = (date: string, findings: number, critical = 0) => ({
  date,
  rating: 'Low',
  critical,
  other: findings - critical,
  findings: Array.from({ length: findings }, () => 'finding'),
})

it('orders by name without case or accents, numbers by size, and keeps each record’s own row', () => {
  const rows = orderedRows(
    ['éclair', '10 Avenue', 'Zoo', '9 Avenue', 'Eclair', 'bakery', '(Camp) Nass'].map((t) => place(t)),
    'name',
  )
  expect(titles(rows)).toEqual(['9 Avenue', '10 Avenue', 'bakery', '(Camp) Nass', 'éclair', 'Eclair', 'Zoo'])
  expect(rows.map((row) => row.row)).toEqual([3, 1, 5, 6, 0, 4, 2])
})

it('ranks food by its violations over the last year, then puts the uninspected last', () => {
  const places = [
    place('Never'),
    place('Clean', { facts: { inspections: [visit('1-Apr-2026', 0)] } }),
    place('Old', { facts: { inspections: [visit('1-Jan-2020', 9)] } }),
    place('B two', { facts: { inspections: [visit('1-Mar-2026', 2)] } }),
    place('A two', { facts: { inspections: [visit('2-Mar-2026', 2)] } }),
    place('Critical two', { facts: { inspections: [visit('2-Feb-2026', 2, 1)] } }),
  ]
  expect(titles(orderedRows(places, 'violations'))).toEqual(['Critical two', 'A two', 'B two', 'Clean', 'Never', 'Old'])
  expect(titles(orderedRows(places, 'recent'))).toEqual(['Clean', 'A two', 'B two', 'Critical two', 'Old', 'Never'])
})

it('ranks by distance only from a place, and leaves the source order alone', () => {
  const at = (title: string, lng: number) => place(title, { geometry: { type: 'Point', coordinates: [lng, 0] } })
  const places = [at('far', 3), at('near', 1)]
  expect(titles(orderedRows(places, 'center', { lng: 0, lat: 0 }))).toEqual(['near', 'far'])
  expect(titles(orderedRows(places, 'original'))).toEqual(['far', 'near'])
})

it('opens every map on an order its menu offers', () => {
  for (const { id } of MAP_APPS)
    for (const located of [true, false]) expect(resultOrders(id, located)[0].value, id).toBe(openingOrder(id))
  expect(resultOrders('food', true).map(({ value }) => value)).toEqual([
    'name',
    'violations',
    'recent',
    'gps',
    'center',
  ])
  expect(resultOrders('water', false).map(({ value }) => value)).toEqual(['name'])
})

it('orders 30,000 addresses by name quickly enough to do as the list opens', () => {
  const places = Array.from({ length: 30_000 }, (_, i) => place(((i * 7919) % 30_000) + ' Main Street'))
  const started = performance.now()
  const rows = orderedRows(places, 'name')
  expect(performance.now() - started).toBeLessThan(2000)
  expect(titles(rows).slice(0, 3)).toEqual(['0 Main Street', '1 Main Street', '2 Main Street'])
})
