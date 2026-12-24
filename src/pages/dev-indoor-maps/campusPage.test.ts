import { readFileSync } from 'node:fs'
import * as jspdf from 'jspdf'
import { describe, expect, it } from 'vitest'
import type { DrawOp, Point } from '@/lib/mapSheet/drawOps'
import { buildingColours, campusPage, campusTargets, SITE_NOTICE } from './campusPage'
import { readMarks } from './campusMarks'
import { mapToSite, readCampusSite, siteToMap } from './campusSite'
import { planPdf, planSvgs } from './floorPlanFile'
import { stallLines } from './ParkingStalls'
import { planSymbols } from './planSymbols'

const read = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
const site = readCampusSite(read('./campus-site.json'))
const targets = campusTargets(site)
const date = 'December 24, 2026'
const said = (ops: readonly DrawOp[]) => ops.flatMap((op) => (op.op === 'text' ? [op.text] : []))
const boxes = (ops: readonly DrawOp[]) => ops.flatMap((op) => (op.op === 'rect' && !op.fill ? [op] : []))

describe('the campus drawing', () => {
  it('has every building once, each with a colour, and the lots with their stalls', () => {
    const ids = site.buildings.map(({ id }) => id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.filter((id) => !buildingColours[id])).toEqual([])
    expect(site.lots.map(({ id }) => id).sort()).toEqual([
      '03',
      'A',
      'B',
      'C',
      'Lab',
      'Library',
      'Residence',
      'South',
      'West',
    ])
    for (const { id, lines } of site.lots) expect(lines.length, id).toBeGreaterThan(10)
  })

  it('stands where the rest of the map has the same places', () => {
    const marks: { id: string; at: Point }[] = read('./campus-marks.json').marks
    const middle = (id: string): Point => {
      const [outline] = site.buildings.find((building) => building.id === id)!.parts[0]
      const [xs, ys] = [outline.map((p) => p[0]), outline.map((p) => p[1])]
      return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]
    }
    for (const [mark, building] of [
      ['residence-1', '17'],
      ['residence-2', '18'],
      ['childcare-centre', '16'],
      ['bioenergy-plant', '19'],
      ['power-plant', '02'],
    ]) {
      const [x, y] = mapToSite(site, marks.find(({ id }) => id === mark)!.at)
      const [cx, cy] = middle(building)
      expect(Math.hypot(x - cx, y - cy), mark).toBeLessThan(25)
    }
    const there: Point = [120, -45]
    const [x, y] = mapToSite(site, siteToMap(site, there))
    expect([x, y].map((n) => Math.round(n * 100) / 100)).toEqual(there)
  })

  it('gives the map the stalls of every lot', () => {
    const { features } = stallLines(site)
    expect(features).toHaveLength(site.lots.length)
    for (const [lng, lat] of features.flatMap((f) => f.geometry.coordinates.flat()))
      expect(Math.abs(lng + 122.81) < 0.02 && Math.abs(lat - 53.89) < 0.01).toBe(true)
  })

  it('joins the road to Lab Parking to Campus Ring Road, with every stall on it', () => {
    const inside = ([x, y]: Point, ring: Point[]) =>
      ring.reduce((odd, [ax, ay], i) => {
        const [bx, by] = ring[(i + 1) % ring.length]
        return ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay) ? !odd : odd
      }, false)
    const on = (lngLat: number[]) => mapToSite(site, lngLat as Point)
    const [road] = read('./campus-roads.json').features
    const paved: Point[] = road.geometry.coordinates[0].map(on)
    const lab = site.lots.find(({ id }) => id === 'Lab')!
    expect(lab.name).toBe('Lab Parking')
    for (const [[ax, ay], [bx, by]] of lab.lines) expect(inside([(ax + bx) / 2, (ay + by) / 2], paved)).toBe(true)
    const ring: Point[] = read('./unbc-roads.geojson')
      .features.find((f: { properties: { id: string } }) => f.properties.id === '37894385-0')
      .geometry.coordinates.map(on)
    // Two of its corners lie on the middle of the ring road, so nothing shows between them.
    const joined = paved.slice(1).filter((p) => ring.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.3))
    expect(joined.length).toBeGreaterThanOrEqual(2)
  })

  it('refuses another file', () => {
    expect(() => readCampusSite({ format: 'campus-marks', version: 1 })).toThrow('could not be read')
  })
})

describe('the campus map in colour', () => {
  it('has the numbers, the names, the lots and what it is not', () => {
    const { ops, title } = campusPage(site, { paper: 'letter', date })
    const all = said(ops)
    expect(title).toBe('Campus map')
    for (const part of [
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
      '14',
      'Parking Lot A',
      'Childcare Centre',
      SITE_NOTICE,
      date,
    ])
      expect(all, part).toContain(part)
    expect(boxes(ops)).toEqual([])
  })

  it.each(['letter', 'tabloid'] as const)('points out any one place, on the paper: %s', (paper) => {
    expect(targets.length).toBe(site.lots.length + site.buildings.length)
    for (const target of targets) {
      const page = campusPage(site, { paper, date, target })
      const [box, ...others] = boxes(page.ops)
      expect(others, target.id).toEqual([])
      expect(box.x > 0 && box.y > 0 && box.x + box.w < page.width && box.y + box.h < page.height, target.id).toBe(true)
      expect(page.title).toContain(target.name)
      const arrow = page.ops[page.ops.indexOf(box) + 1]
      if (arrow.op !== 'path') throw new Error(target.id)
      for (const [x, y] of arrow.parts[0]) {
        expect(x > 0 && x < page.width && y > 0 && y < page.height, target.id).toBe(true)
        expect(x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h, target.id).toBe(false)
      }
    }
  })

  it('adds the places outdoors with a legend, where they are on the page', () => {
    const at = (position: Point) => ({
      kind: 'muster',
      label: 'Assembly point',
      icon: 'M',
      position,
      floor: 'outdoors' as const,
    })
    const some = said(campusPage(site, { paper: 'letter', date, symbols: [at([10, 10]), at([9000, 0])] }).ops)
    expect(some.filter((text) => text === 'Assembly point')).toHaveLength(1)
    expect(some.filter((text) => text === 'M')).toHaveLength(2)
  })

  it('shows a muster point by its number', () => {
    const symbols = planSymbols(readMarks(read('./campus-marks.json')), new Set(['safety']))
      .filter(({ kind }) => kind === 'assembly-point')
      .map((symbol) => ({ ...symbol, position: mapToSite(site, [...symbol.position]) }))
    const plain = said(campusPage(site, { paper: 'letter', date }).ops)
    const more = said(campusPage(site, { paper: 'letter', date, symbols }).ops)
    for (const number of ['1', '11', '12', '13'])
      expect(more.filter((t) => t === number).length - plain.filter((t) => t === number).length, number).toBe(1)
  })

  it('saves as a PDF and an SVG', () => {
    const page = campusPage(site, { paper: 'letter', date, target: targets.find(({ id }) => id === 'lot-Residence') })
    expect(Buffer.from(planPdf(jspdf, [page])).toString('latin1', 0, 5)).toBe('%PDF-')
    const [file] = planSvgs([page])
    expect(file.name).toBe('unbc-campus-map-residence-parking-lot.svg')
    expect(new TextDecoder().decode(file.data)).toContain('Residence 1 (Neyoh)')
  })
})
