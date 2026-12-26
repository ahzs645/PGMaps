import { readFileSync } from 'node:fs'
import * as jspdf from 'jspdf'
import { describe, expect, it } from 'vitest'
import type { DrawOp, Point } from '@/lib/mapSheet/drawOps'
import { buildingColours, campusPage, campusTargets, SITE_NOTICE } from './campusPage'
import { readMarks } from './campusMarks'
import { mapToSite, readCampusSite, siteToMap } from './campusSite'
import { fitCampus, original } from './alignment'
import { planPdf, planSvgs } from './floorPlanFile'
import { outsideDoors } from './floorPlanSource'
import { stallLines } from './ParkingStalls.tsx'
import { planSymbols } from './planSymbols'
import { createWalking } from './walking'

const read = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
const site = readCampusSite(read('./campus-site.json'))
const targets = campusTargets(site)
const date = 'December 24, 2026'
const said = (ops: readonly DrawOp[]) => ops.flatMap((op) => (op.op === 'text' ? [op.text] : []))
const boxes = (ops: readonly DrawOp[]) => ops.flatMap((op) => (op.op === 'rect' && !op.fill ? [op] : []))

type Paved = { id?: string; properties: { kind: string }; geometry: { type: string; coordinates: unknown } }

/** From a point to a side, in metres. */
const toSide = ([x, y]: Point, [ax, ay]: Point, [bx, by]: Point) => {
  const along = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)
  const t = Math.max(0, Math.min(1, along))
  return Math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y)
}
/** Whether a point is in a shape. */
const within = ([x, y]: Point, ring: Point[]) =>
  ring.reduce((odd, [ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length]
    return ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay) ? !odd : odd
  }, false)

describe('the campus drawing', () => {
  it('has every building once, each with a colour, and the lots with their stalls', () => {
    const ids = site.buildings.map(({ id }) => id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.filter((id) => !buildingColours[id])).toEqual([])
    expect(site.lots.map(({ id }) => id).sort()).toEqual([
      '03',
      '10',
      'A',
      'B',
      'C',
      'Childcare',
      'Lab',
      'Library',
      'Plant',
      'Residence',
      'Residences',
      'South',
      'West',
    ])
    for (const { id, lines } of site.lots) expect(lines.length, id).toBeGreaterThanOrEqual(4)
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
    expect(features.filter((f) => !f.properties.yellow)).toHaveLength(site.lots.length)
    // The striped ground that is painted yellow has a colour of its own.
    expect(features.filter((f) => f.properties.yellow).map((f) => f.id)).toEqual(['A-yellow', 'B-yellow'])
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
    // Some are painted right along the kerb, so within 0.2 m of the pavement will do.
    for (const [[ax, ay], [bx, by]] of lab.lines)
      expect(
        [-0.2, 0, 0.2].some((dx) =>
          [-0.2, 0, 0.2].some((dy) => inside([(ax + bx) / 2 + dx, (ay + by) / 2 + dy], paved)),
        ),
      ).toBe(true)
    const ring: Point[] = read('./unbc-roads.geojson')
      .features.find((f: { properties: { id: string } }) => f.properties.id === '37894385-0')
      .geometry.coordinates.map(on)
    // Two of its corners lie on the middle of the ring road, so nothing shows between them.
    const joined = paved.slice(1).filter((p) => ring.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.3))
    expect(joined.length).toBeGreaterThanOrEqual(2)
  })

  it('keeps the sidewalks off the lot between the Library and Building 09, and takes its path to Lot B', () => {
    const features: Paved[] = read('./campus-roads.json').features
    const rings = (id: string) => {
      const { type, coordinates } = features.find((f) => f.id === id)!.geometry
      const parts = (type === 'Polygon' ? [coordinates] : coordinates) as Point[][][]
      return parts.map(([ring]) => ring.map((p) => mapToSite(site, p)))
    }
    expect(new Set(features.map((f) => f.properties.kind))).toEqual(
      new Set([
        ...['grass', 'woods', 'gravel', 'road', 'parking', 'walk', 'plaza', 'crossing'],
        ...['garden', 'bed', 'water', 'track', 'plot'],
      ]),
    )
    const [lot] = rings('health-lot')
    for (const line of site.lots.find(({ id }) => id === 'Library')!.lines) {
      const middle: Point = [(line[0][0] + line[1][0]) / 2, (line[0][1] + line[1][1]) / 2]
      // The line beside a curb is as good as on the edge of the asphalt, which is the foot of the curb.
      if (Math.min(...lot.slice(1).map((p, i) => toSide(middle, lot[i], p))) < 0.25) continue
      expect(within(middle, lot)).toBe(true)
      for (const walk of ['library-walk', 'health-plaza']) expect(within(middle, rings(walk)[0])).toBe(false)
    }
    const nearest = (from: Point[], to: Point[]) =>
      Math.min(...from.flatMap(([x, y]) => to.map(([u, v]) => Math.hypot(x - u, y - v))))
    const bars = rings('health-crossing')
    // The path ends at the kerb, two metres before the first bar.
    expect(nearest(rings('health-path')[0], bars[0])).toBeLessThan(2.5)
    expect(nearest(rings('lot-b-path')[0], bars.at(-1)!)).toBeLessThan(3)
  })
  it('joins each walk to the walks and roads it meets, with no strip of ground between them', () => {
    const paved = (read('./campus-roads.json').features as (Paved & { id: string })[])
      // Grass and woods lie under all the rest.
      .filter((f) => !['crossing', 'grass', 'woods'].includes(f.properties.kind))
      .flatMap(({ id, properties, geometry: { type, coordinates } }) =>
        ((type === 'Polygon' ? [coordinates] : coordinates) as Point[][][]).map(([ring]) => ({
          id,
          walk: properties.kind === 'walk',
          ring: ring.map((p) => mapToSite(site, p)),
        })),
      )
      .map((shape) => {
        const [xs, ys] = [shape.ring.map(([x]) => x), shape.ring.map(([, y]) => y)]
        return { ...shape, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }
      })
    /** From a point to a shape, in metres. */
    const gap = ([x, y]: Point, ring: Point[]) => {
      if (within([x, y], ring)) return 0
      return Math.min(...ring.slice(1).map((p, i) => toSide([x, y], ring[i], p)))
    }
    const planted = new Set([
      ...['garden-beds', 'garden-pond', 'community-garden'],
      ...['display-garden-beds', 'display-garden-ponds', 'display-garden-plots'],
    ])
    // The photos show a kerb or a strip of grass between these, or they meet at another part.
    const strips = new Set([
      ...['power-yard and west-bridge', 'agora-west-path and teaching-lab-path', 'ring-road and lot-c-walk'],
      ...['ring-road and health-lot-corner', 'ring-walk and sport-path', 'ring-walk and lot-a-corner-gravel'],
      ...['lot-residence and ring-south-walk', 'ceremonial-road and university-way-walk-south'],
      'sport-north-walk and sport-plaza',
    ])
    const apart = paved.flatMap((a, i) =>
      paved.slice(i + 1).flatMap((b) => {
        if ((!a.walk && !b.walk) || a.id === b.id) return []
        // A bed or a pond has planted ground round it, and a fence stands between the garden and its lot.
        if (planted.has(a.id) || planted.has(b.id) || strips.has(`${a.id} and ${b.id}`)) return []
        // Too far apart to be meant to meet.
        if ([0, 1].some((i) => a.box[i] > b.box[i + 2] + 5 || b.box[i] > a.box[i + 2] + 5)) return []
        const least = Math.min(...a.ring.map((p) => gap(p, b.ring)), ...b.ring.map((p) => gap(p, a.ring)))
        return least > 0.03 && least < 1.5 ? [`${a.id} and ${b.id}: ${least.toFixed(2)} m`] : []
      }),
    )
    expect(apart).toEqual([])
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

  it('has an arrow in at every entrance, off the words, with a legend', () => {
    const network = createWalking(read('./trails.json'), read('./campus-paths.json'), read('./approaches.json'))
    const entrances = outsideDoors(network, fitCampus(original)).map(({ floor, at, inside }) => ({
      floor,
      at: mapToSite(site, at),
      inside: mapToSite(site, inside),
    }))
    const arrows = (ops: readonly DrawOp[]) =>
      ops.flatMap((op) => (op.op === 'path' && op.fill === '#0f7a3d' ? [op.parts[0]] : []))
    expect(new Set(entrances.map(({ floor }) => floor))).toEqual(new Set(['B', '1', '2', '3', '14-2', '11-1']))
    expect(said(campusPage(site, { paper: 'letter', date }).ops)).not.toContain('Entrance')
    for (const paper of ['letter', 'tabloid'] as const) {
      const { ops } = campusPage(site, { paper, date, entrances })
      expect(said(ops)).toContain('Entrance')
      // One more in the legend.
      expect(arrows(ops)).toHaveLength(entrances.length + 1)
      const [first] = arrows(ops)
      const middle = (points: Point[], i: number) => (points[0][i] + points[6][i]) / 2
      // North is to the right, so east is down.
      const { at, inside } = entrances[0]
      const way = [inside[1] - at[1], inside[0] - at[0]]
      expect((first[3][0] - middle(first, 0)) * way[0] + (first[3][1] - middle(first, 1)) * way[1]).toBeGreaterThan(0)
    }
    // The words above the door push its arrow in through it.
    const door = { at: [0, 0] as Point, inside: [0, 1] as Point }
    const tip = (labels: typeof site.labels) =>
      arrows(campusPage({ ...site, labels }, { paper: 'letter', date, entrances: [door] }).ops)[0]
    const words = { rows: ['Library'], at: [0, -26] as Point, angle: 0, tone: 'name' as const }
    const [free, pushed] = [tip([]), tip([words])]
    expect(pushed[0][0]).toBeCloseTo(free[3][0], 5)
  })

  it('saves as a PDF and an SVG', () => {
    const page = campusPage(site, { paper: 'letter', date, target: targets.find(({ id }) => id === 'lot-Residence') })
    expect(Buffer.from(planPdf(jspdf, [page])).toString('latin1', 0, 5)).toBe('%PDF-')
    const [file] = planSvgs([page])
    expect(file.name).toBe('unbc-campus-map-residence-parking-lot.svg')
    expect(new TextDecoder().decode(file.data)).toContain('Residence 1 (Neyoh)')
  })
})
