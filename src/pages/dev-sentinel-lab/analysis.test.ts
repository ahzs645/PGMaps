import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { credit, earlier, later, observationDates, site, utm } from './study'
import {
  analyse,
  codes,
  coordinates,
  decodeScene,
  full,
  position,
  rectangle,
  type Request,
  type Study,
} from './analysis'

function read(name: string) {
  return gunzipSync(readFileSync('public/data/sentinel-lab/' + name + '.gz'))
}

function load(side: Request['side'], metric: Request['metric'] = 'dNBR', method: Request['method'] = 'lite25'): Study {
  const scene = decodeScene(JSON.parse(read(side + '.json').toString()))
  const bytes = read(side + '-' + metric + method + '.f32')
  return { side, metric, method, scene, candidate: new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4) }
}
const settings = { threshold: 0.27, exclude: false, area: full }

describe('Sentinel-2 comparisons', () => {
  it('reproduces the Lytton GIS check on the same ground, including the water mask', () => {
    const site = load('east')
    const r = analyse(site, settings)
    expect([r.usable, r.original, r.model, r.different, r.wet]).toEqual([
      3923200, 1956200, 1948443.75, 123343.75, 250000,
    ])
    expect(r.usable + r.m.missing).toBe(4000000)
    const masked = analyse(site, { ...settings, exclude: true })
    expect([masked.original, masked.model, masked.different, masked.m.excluded]).toEqual([
      1706200, 1698162.5, 114925, 264000,
    ])
    expect(masked.m.missing).toBe(r.m.missing)
    const west = analyse(load('west'), { ...settings, exclude: true })
    expect([west.original, west.wet, west.grid.left]).toEqual([12700, 39900, 598840])
  })
  it('keeps the intermediate grid at 10 m, shows the interpolation control and uses the later date for water', () => {
    const intermediate = analyse(load('east', 'dNBR', 'lite10'), settings)
    expect([intermediate.grid.cellM, intermediate.model, intermediate.different]).toEqual([10, 1949000, 82400])
    expect(analyse(load('east', 'dNBR', 'interp'), settings).model).toBe(1948006.25)
    const r = analyse(load('east', 'MNDWI'), { ...settings, threshold: 0, exclude: true })
    expect([r.original, r.model, r.different, r.m.excluded]).toEqual([245900, 251712.5, 31337.5, 0])
  })
  it('includes the threshold, keeps NoData separate and snaps either draw direction to the original grid', () => {
    const site = load('east')
    const area = rectangle([5.2, 4.5], [3.8, 2.1])
    expect(area).toEqual({ column: 3, row: 2, width: 3, height: 3 })
    const point = position('east', coordinates('east', area)[0])!
    expect(point[0]).toBeCloseTo(3, 5)
    expect(point[1]).toBeCloseTo(2, 5)
    site.scene.dNBR[403] = 0.25
    site.candidate.set([0.25, 0, NaN], 8 * 800 + 12)
    const { grid } = analyse(site, { ...settings, area, threshold: 0.25 })
    expect([grid.left, grid.top, grid.width, grid.height]).toEqual([600870, 5566100, 12, 12])
    expect([...grid.values.slice(0, 3)]).toEqual([codes.both, codes.original, codes.missing])
    expect(() => analyse(site, { ...settings, area: { ...area, column: 199 } })).toThrow()
  })
})

describe('Sentinel-2 study configuration', () => {
  it('uses the scene dates for imagery, credit and GIS exports', () => {
    expect([earlier.iso, later.iso, utm]).toEqual(['2020-09-12', '2021-09-07', '10N'])
    expect(credit).toContain('2020, 2021')
    const [a, b] = observationDates('S2B_10UEA_20210901_1_L2A', site.after)
    expect([a.value, b.value, b.label]).toEqual(['20210901', '20210907', '7 Sep 2021'])
  })
  it('reads every model and control file on the same valid ground for each site and index', () => {
    for (const side of ['west', 'east'] as const) {
      for (const metric of ['dNBR', 'MNDWI'] as const) {
        const scenes = (['lite10', 'lite25', 'interp'] as const).map((method) => load(side, metric, method))
        const expected = scenes[0].scene[metric].filter(Number.isFinite).length * 100
        expect(expected).toBeGreaterThan(0)
        for (const scene of scenes) {
          const result = analyse(scene, { ...settings, threshold: metric === 'MNDWI' ? 0 : 0.27 })
          expect(result.usable).toBe(expected)
          expect(result.grid.left).toBe(site.west + (side === 'east' ? 2000 : 0))
          expect(result.grid.top).toBe(site.north)
        }
      }
    }
  })
})
