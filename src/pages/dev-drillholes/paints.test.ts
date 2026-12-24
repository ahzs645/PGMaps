import { describe, expect, it } from 'vitest'
import { placeHoles } from '@/lib/drillholes/geometry'
import { GROUPS, METALS, type Site } from '@/lib/drillholes/sites'
import { barsOf, keysOf, ROCK } from './paints'

const GOLD = METALS.findIndex(({ column }) => column === 'Au')
const VOLCANIC = GROUPS.findIndex(({ label }) => label === 'Volcanic')
const rocks = GROUPS.map(({ color }) => color)

const site = (change: Partial<Site> = {}): Site => ({
  id: 'h1',
  view: 'holes',
  name: 'DH-1',
  property: 'Example',
  lon: -123,
  lat: 54,
  year: 1990,
  length: 20,
  report: '33',
  hasLog: true,
  hasAssay: true,
  azimuth: 90,
  dip: -60,
  elevation: 700,
  underground: false,
  localAzimuth: false,
  bends: false,
  files: 0,
  ...change,
})
const gold = (from: number, to: number, ppm: number) => ({
  from,
  to,
  values: METALS.map((_, metal) => (metal === GOLD ? ppm : null)),
})
const [hole] = placeHoles([
  {
    site: site(),
    log: [{ from: 0, to: 20, group: VOLCANIC, unit: 'Tuff' }],
    assays: [gold(0, 10, 0), gold(10, 20, 5)],
  },
])
const labels = (...args: Parameters<typeof keysOf>) => keysOf(...args).map(({ label }) => label)

describe('the 3D view’s key', () => {
  it('lists only the rock these holes have', () => {
    expect(labels([hole], ROCK, 'light', rocks)).toEqual(['Volcanic', 'Direction recorded'])
  })

  it('says when a direction is partly an estimate, and when part was not logged', () => {
    const other = { ...hole, length: 40, site: site({ bends: true }) }
    expect(labels([hole, other], ROCK, 'light', rocks)).toEqual([
      'Volcanic',
      'Not logged',
      'Direction recorded',
      'Direction partly an estimate',
    ])
  })

  it('lists only the grades these holes have', () => {
    expect(labels([hole], { rock: false, metal: GOLD }, 'light', rocks)).toEqual([
      'Not detected',
      '2 ppm or more',
      'Direction recorded',
    ])
  })
})

describe('rock and grade together', () => {
  it('keeps the chosen rock colour and thickens with the grade', () => {
    const chosen = rocks.map((color, group) => (group === VOLCANIC ? '#0055ff' : color))
    const [poor, rich] = barsOf(hole, { rock: true, metal: GOLD }, 'light', chosen)
    expect([poor.color, rich.color]).toEqual(['#0055ff', '#0055ff'])
    expect(rich.width).toBeGreaterThan(poor.width!)
  })
})
