import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect } from 'vitest'
import { checkedGrid, mines, type Grid, type Mine, type NodeXY } from './catalogue'
import { allViewpoints, nearby, partPoint, readDisplay, selectedPart, type SiteMap, type Way } from './landmarks'
import { groundSection, measureWay, nearestPiece } from './measures'
import { markerPosition, miningOrigin, recordLink } from './MineRecord'
import { WayPanel } from './WayPanel'
import type { Mine as RegisterMine } from '../resources/model'

const load = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL('./grids/' + name + '.json', import.meta.url), 'utf8'))
const plane: Grid = {
  ...load<Grid>('gibraltar'),
  rows: 4,
  columns: 4,
  step: 10,
  dm: Array.from({ length: 16 }, (_, i) => 1000 + 20 * (i % 4) + 30 * Math.floor(i / 4)),
}
const line: Way = {
  id: 1,
  name: '',
  layer: 'service',
  paths: [
    [
      [0, 0],
      [2, 0],
      [2, 3],
    ],
    [
      [3, 2],
      [3, 3],
    ],
  ],
}

describe('Terrain under mapped ways', () => {
  it('restores only an existing section of the selected way and uses one-based links', () => {
    const grid = checkedGrid('gibraltar', load<Grid>('gibraltar'))
    const map = load<SiteMap>('map-gibraltar')
    const read = (q: string) => readDisplay('gibraltar', new URLSearchParams(q), map)
    const road = map.features.find((w) => w.id === 42470999)!
    expect(read('focus=42470999&part=2').part).toBe(2)
    expect(read('layers=service&focus=way-438369753&part=2').part).toBe(2)
    expect(nearestPiece(partPoint(grid, road.paths[1]), road)).toBe(1)
    for (const part of ['', '0', '1', '02', '-1', '2e0', '2.1', '3', '999999']) {
      expect(read('focus=42470999&part=' + part).part).toBeUndefined()
    }
    for (const focus of ['1117936076', 'way-42470999', 'way-1234', 'low', 'unit-5200', 'record', 'whole']) {
      expect(read('surface=bedrock&layers=road&site=1&focus=' + focus + '&part=2').part).toBeUndefined()
    }
    expect(read('focus=whole').focus).toBe('')
    expect(read('site=1&focus=whole').focus).toBe('whole')
    expect(selectedPart(load<SiteMap>('map-milligan'), 'way-593383936', 3)).toBe(3)
    expect(selectedPart(map, 'way-593383936', 3)).toBeUndefined()
  })
  it('measures the verified Maintenance Shop outline in plan and offers no ground grade', () => {
    const grid = load<Grid>('highland')
    const way = load<SiteMap>('map-highland').features.find((feature) => feature.id === 136942839)!
    const measure = measureWay(grid, way)
    expect(measure.area).toBeCloseTo(9846.77, 2)
    expect(measure.length).toBeCloseTo(640.33, 2)
    const panel = renderToStaticMarkup(
      createElement(WayPanel, {
        way,
        name: way.name,
        measure,
        part: 0,
        section: null,
        choose: () => {},
        open: () => {},
      }),
    )
    expect(panel).toContain('Footprint')
    expect(panel).toContain('m²')
    expect(panel).not.toContain('Ground profile')
  })
  it('selects a verified building from its interior only when its layer is present', () => {
    const way: Way = {
      id: 12,
      layer: 'building',
      name: '',
      completeRing: true,
      paths: [
        [
          [0, 0],
          [9, 0],
          [9, 9],
          [0, 9],
          [0, 0],
        ],
      ],
    }
    const map = { ...load<SiteMap>('map-gibraltar'), features: [way] }
    expect(nearby([4, 4], map, ['building'])).toBe(way)
    expect(nearby([4, 4], map, ['road'])).toBeUndefined()
    expect(nearby([4, 4], { ...map, features: [{ ...way, completeRing: undefined }] }, ['building'])).toBeUndefined()
  })
  it('provides separate ground sections for Gibraltar Mine Road in compact markup', () => {
    const grid = load<Grid>('gibraltar')
    const way = load<SiteMap>('map-gibraltar').features.find((feature) => feature.id === 42470999)!
    const measure = measureWay(grid, way)
    expect(measure.length).toBeCloseTo(4072.83, 1)
    expect(measure.pieces[0].length).toBeCloseTo(2936.61, 2)
    const section = groundSection(grid, measure.pieces[1].path)!
    expect(section.covered).toBeCloseTo(1136.22, 2)
    expect(section.grade).toBeCloseTo(5.50736, 4)
    const panel = renderToStaticMarkup(
      createElement(WayPanel, { way, name: way.name, measure, part: 1, section, choose: () => {}, open: () => {} }),
    )
    expect(panel).toContain('Mapped section')
    expect(panel).toContain('mean ground grade')
    expect(panel).toContain('Ground profile')
    expect(panel).toContain('road grades are unknown')
  })
  it('uses horizontal metres along the bends without connecting clipped fragments', () => {
    const { length, pieces, area } = measureWay(plane, line)
    expect(length).toBe(60)
    expect(area).toBeNull()
    expect(pieces.map((p) => p.length)).toEqual([50, 10])
    expect(nearestPiece([3, 2.4], line)).toBe(1)
    const section = groundSection(plane, pieces[0].path)!
    expect(section).toMatchObject({ length: 50, covered: 50, low: 100, high: 113, grade: 26, ascent: 13, descent: 0 })
    expect(section.points.find((p) => p.x === 20)?.at).toEqual([2, 0])
    expect(groundSection(plane, pieces[0].path.toReversed())).toMatchObject({ grade: -26, ascent: 0, descent: 13 })
  })
  it('breaks a profile at a narrow missing triangle even between two supported endpoints', () => {
    const grid = { ...plane, dm: plane.dm.with(10, null) }
    const section = groundSection(grid, [
      [1.75, 1.175],
      [2.25, 0.925],
    ])!
    expect(section.points[0].y).not.toBeNull()
    expect(section.points.at(-1)?.y).not.toBeNull()
    expect(section.covered).toBeGreaterThan(0)
    expect(section.covered).toBeLessThan(section.length)
    expect(section.points.some((p) => p.y === null)).toBe(true)
    expect(section).toMatchObject({ rise: null, grade: null, ascent: null, descent: null })
    expect(
      groundSection(grid, [
        [2, 2],
        [2.1, 2],
      ]),
    ).toBeNull()
  })
  it('does not state a grade on a closed path or one shorter than a terrain cell', () => {
    expect(
      groundSection(plane, [
        [0, 0],
        [1, 1],
        [1, 0],
        [0, 0],
      ])?.grade,
    ).toBeNull()
    expect(
      groundSection(plane, [
        [1, 1],
        [1.1, 1],
      ])?.grade,
    ).toBeNull()
    expect(
      groundSection(plane, [
        [1, 1],
        [1, 1],
      ]),
    ).toBeNull()
  })
  it('measures areas only for verified, complete single building outlines', () => {
    const ring: NodeXY[] = [
      [0, 0],
      [2, 0],
      [2, 1],
      [0, 1],
      [0, 0],
    ]
    const building = { ...line, layer: 'building' as const, completeRing: true, paths: [ring] }
    expect(measureWay(plane, building)).toMatchObject({ area: 200, length: 60 })
    expect(measureWay(plane, { ...building, paths: [ring.toReversed()] }).area).toBe(200)
    expect(measureWay(plane, { ...building, completeRing: undefined }).area).toBeNull()
    expect(measureWay(plane, { ...building, paths: [ring.slice(1)] }).area).toBeNull()
    expect(measureWay(plane, { ...building, paths: [ring, ring] }).area).toBeNull()
    expect(measureWay(plane, { ...building, layer: 'road' }).area).toBeNull()
  })
  it.each(Object.keys(mines) as Mine[])('%s traces only supported intervals and has no jumps at crop edges', (id) => {
    const grid = load<Grid>(id),
      map = load<SiteMap>('map-' + id)
    const choices = allViewpoints(checkedGrid(id, grid), map)
    expect(choices.length).toBe(map.features.length + 2)
    expect(new Set(choices.map(({ label }) => label)).size).toBe(choices.length)
    for (const choice of choices) {
      if (choice.way?.name === 'Highway 97C') expect(choice.label).toBe('Highway 97C · ' + choice.way.id)
    }
    expect(map.features.filter((way) => way.completeRing)).toHaveLength(
      { highland: 27, gibraltar: 14, milligan: 0, willow: 0, fording: 0 }[id],
    )
    for (const way of map.features) {
      const { pieces, length } = measureWay(grid, way)
      expect(length).toBeGreaterThan(0)
      for (const piece of pieces) {
        const profile = groundSection(grid, piece.path)
        if (!profile) continue
        expect(profile.length).toBeCloseTo(piece.length)
        expect(profile.covered).toBeLessThanOrEqual(profile.length + 1e-8)
        expect(profile.points.every((p, i, all) => Number.isFinite(p.x) && (!i || p.x > all[i - 1].x))).toBe(true)
        if (profile.points.some((p) => p.y === null)) expect(profile.grade).toBeNull()
      }
    }
  })
})

describe('Provincial mine return', () => {
  it('projects the published point into the crop or states the actual offset without clamping', () => {
    const records: RegisterMine[] = JSON.parse(
      readFileSync(new URL('../resources/mines.json', import.meta.url), 'utf8'),
    )
    for (const id of Object.keys(mines) as Mine[]) {
      const grid = load<Grid>(id)
      const record = records.find((item) => item.name === mines[id].name)!
      const position = markerPosition(grid, record)!
      if (id === 'fording') {
        expect(position.at).toBeNull()
        expect(position.beyond).toBeCloseTo(874, -1)
      } else {
        expect(position.beyond).toBe(0)
        expect(position.at).not.toBeNull()
        if (id === 'gibraltar') {
          expect(position.at![0]).toBeCloseTo(134.95, 0)
          expect(position.at![1]).toBeCloseTo(60.64, 0)
        }
      }
    }
  })
  it('restores only the same-site mining mode and recognised group filters', () => {
    expect(
      miningOrigin(
        { mining: '?view=mining&feature=mount-milligan&mode=geology&groups=Sedimentary|fake&private=omit' },
        'milligan',
      ),
    ).toBe('?view=mining&mode=geology&feature=mount-milligan&groups=Sedimentary')
    expect(recordLink('willow')).toBe('?view=mining&feature=willow-creek')
  })
  it('ignores other routes, other sites, external links, duplicate keys and missing navigation state', () => {
    for (const mining of [
      '?view=city&feature=gibraltar',
      '?view=mining&feature=willow-creek',
      'https://example.org/?view=mining&feature=gibraltar',
      '?view=mining&view=city&feature=gibraltar',
      '?view=mining&mode=fires&feature=gibraltar',
      true,
      undefined,
    ]) {
      expect(miningOrigin({ mining }, 'gibraltar')).toBeNull()
    }
    expect(miningOrigin(null, 'gibraltar')).toBeNull()
    expect(miningOrigin({ mining: '?view=mining&feature=gibraltar' }, 'tower')).toBeNull()
  })
})
