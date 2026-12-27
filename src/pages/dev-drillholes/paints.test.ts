import { describe, expect, it } from 'vitest'
import { placeHoles } from '@/lib/drillholes/geometry'
import { GROUPS, METALS, type Site } from '@/lib/drillholes/sites'
import { barsOf, keysOf, ROCK, rangeOf } from './paints'
import { inkOn, rockFill } from './patterns'
import { createPointing } from './pointing'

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
    expect(labels([hole], ROCK, 'light', rocks)).toEqual(['Volcanic'])
  })

  it('says when a direction is partly an estimate, and when part was not logged', () => {
    const other = { ...hole, length: 40, site: site({ bends: true }) }
    expect(labels([hole, other], ROCK, 'light', rocks)).toEqual([
      'Volcanic',
      'Not logged',
      'Direction recorded',
      'Direction partly estimated',
    ])
  })

  it('lists only the grades these holes have', () => {
    expect(labels([hole], { rock: false, metal: GOLD }, 'light', rocks)).toEqual(['Not detected', '2 ppm or more'])
  })

  it('emphasises observed grades at the estimate cut-off without changing the readings or colour', () => {
    const paint = { rock: false, metal: GOLD }
    const mixed = { ...hole, assays: [gold(0, 2, 0), gold(2, 3, 0.49), gold(3, 5, 0.5)] }
    const bars = barsOf(mixed, paint, 'light', rocks, 4)
    expect(bars.map(({ reading }) => reading)).toEqual(['Not detected', '0.49 ppm', '0.5 ppm'])
    expect(bars[2].width).toBeGreaterThan(bars[1].width!)
    expect(bars.map(({ color }) => color)).toEqual(barsOf(mixed, paint, 'light', rocks).map(({ color }) => color))
  })

  it('says where each colour starts, with the unit once', () => {
    const [low, high] = [gold(0, 5, 0.01), gold(5, 10, 0.3)]
    const mixed = { ...hole, assays: [...hole.assays, low, high] }
    expect(keysOf([mixed], { rock: false, metal: GOLD }, 'light', rocks).map(({ least }) => least)).toEqual([
      'Not detected',
      '<0.02 ppm',
      '0.1',
      '2+',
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

describe('rock patterns', () => {
  it('draws in ink that shows on whatever colour was chosen', () => {
    expect(inkOn('#ffe08a')).toBe('#000000')
    expect(inkOn('#1e293b')).toBe('#ffffff')
  })

  it('keeps the colour under the mark, and alone when patterns are off', () => {
    expect(rockFill(VOLCANIC, '#16a34a', true)).toMatchObject({ backgroundColor: '#16a34a' })
    expect(rockFill(VOLCANIC, '#16a34a', false)).toEqual({ background: '#16a34a' })
  })
})

describe('the depth under the pointer', () => {
  it('tells its listeners once for each new place', () => {
    const pointing = createPointing()
    const heard: unknown[] = []
    const stop = pointing.subscribe(() => heard.push(pointing.get()))
    pointing.set({ id: 'h1', depth: 5 })
    pointing.set({ id: 'h1', depth: 5 })
    pointing.set(null)
    stop()
    pointing.set({ id: 'h1', depth: 9 })
    expect(heard).toEqual([{ id: 'h1', depth: 5 }, null])
  })
})

describe('the range on the closed key', () => {
  it('gives the unit once', () => {
    expect(rangeOf(['<0.02 ppm', '0.1', '2+'])).toBe('<0.02 to 2+ ppm')
    expect(rangeOf(['<0.05%', '0.2%', '1%+'])).toBe('<0.05 to 1%+')
    expect(rangeOf(['0.5 ppm'])).toBe('0.5 ppm')
  })
})
