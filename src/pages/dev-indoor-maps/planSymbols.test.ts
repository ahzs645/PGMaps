import { describe, expect, it } from 'vitest'
import { markShapes } from './campusMarkIcons'
import { markKinds, type CampusMark, type MarkGroup, type MarkKind } from './campusMarks'
import { floorPage, PLAN_NOTICE, sitePage, type PlanFloor, type PlanPaper } from './floorPlan'
import { iconLines, pathLines, planSymbols } from './planSymbols'

const kinds = Object.keys(markKinds) as MarkKind[]
/** Flagpoles are left off the page. */
const printed = kinds.filter((kind) => kind !== 'flagpole' && kind !== 'speed-bump')
const all = new Set<MarkGroup>(['safety', 'service', 'feature'])
// Made up. None of these are on campus.
const mark = (kind: MarkKind, i: number, more?: Partial<CampusMark>): CampusMark => ({
  id: kind + '-' + i,
  kind,
  name: 'Made up ' + i,
  floor: '1',
  building: '07',
  at: [2 + (i % 8) * 5, 2 + Math.floor(i / 8) * 5],
  ...more,
})
const plan: PlanFloor = {
  storey: '1',
  walls: [],
  walkways: [],
  stairs: [],
  treads: [],
  doors: [],
  rooms: [],
  labels: [],
  lifts: [],
  exits: [],
  north: 0,
  bounds: { x: 0, y: 0, w: 60, h: 40 },
}
const page = (marks: CampusMark[], groups = all, paper: PlanPaper = 'letter') =>
  floorPage(plan, { paper, date: 'Today', symbols: planSymbols(marks, groups) })
const texts = ({ ops }: ReturnType<typeof page>) => ops.flatMap((op) => (op.op === 'text' ? [op] : []))
const said = (drawn: ReturnType<typeof page>) => texts(drawn).map((op) => op.text)

describe('icons as lines', () => {
  it('draws every kind, inside its box', () => {
    for (const kind of kinds) {
      const points = iconLines(markShapes(kind)).flat()
      expect(points.length, kind).toBeGreaterThan(3)
      for (const point of points)
        for (const v of point) {
          expect(v, kind).toBeGreaterThanOrEqual(0)
          expect(v, kind).toBeLessThanOrEqual(24)
        }
    }
  })

  it('has no ring or square of its own round a letter', () => {
    // The badge is a circle already.
    for (const kind of ['parking-lot', 'information'] as const) {
      const [xs, ys] = [0, 1].map((i) => iconLines(markShapes(kind)).flatMap((line) => line.map((p) => p[i])))
      expect(Math.max(...xs) - Math.min(...xs), kind).toBeLessThan(12)
      expect(Math.max(...ys) - Math.min(...ys), kind).toBeGreaterThan(12)
    }
  })

  it('follows arcs and curves', () => {
    // Half a circle round 5,5, over the top.
    const [half] = pathLines('M0 5a5 5 0 0110 0')
    for (const [x, y] of half) expect(Math.hypot(x - 5, y - 5)).toBeCloseTo(5)
    expect(Math.min(...half.map((p) => p[1]))).toBeCloseTo(0, 1)
    expect(half.at(-1)).toEqual([10, 5])
    // The long way round, under it.
    const [long] = pathLines('M2 2A5 5 0 1 0 8 2')
    for (const [x, y] of long) expect(Math.hypot(x - 5, y - 6)).toBeCloseTo(5)
    expect(Math.max(...long.map((p) => p[1]))).toBeGreaterThan(10.8)
    const [bend] = pathLines('M0 0C0 4 4 4 4 0S8-4 8 0')
    expect(bend[4]).toEqual([2, 3])
    expect(bend[12]).toEqual([6, -3])
    expect(pathLines('M1 1h2v2zl1 1')).toEqual([
      [
        [1, 1],
        [3, 1],
        [3, 3],
        [1, 1],
      ],
      [
        [1, 1],
        [2, 2],
      ],
    ])
    expect(() => pathLines('M0 0X1 1')).toThrow('cannot be read')
  })
})

describe('marks on the floor plans', () => {
  it('has fire hydrants only with the other safety equipment', () => {
    const hydrant = mark('hydrant', 1, { floor: 'outdoors', building: undefined, at: [-122.81, 53.89] })
    expect(planSymbols([hydrant], new Set(['service', 'feature']))).toEqual([])
    expect(planSymbols([hydrant], new Set(['safety'])).map(({ label }) => label)).toEqual(['Fire hydrant'])
  })

  it('adds the groups asked for, on their own floor', () => {
    const marks = [
      mark('aed', 1),
      mark('pay-station', 2),
      mark('fireplace', 3),
      mark('water', 4, { floor: '2' }),
      mark('bus-stop', 5, { floor: 'outdoors', building: undefined, at: [-122.81, 53.89] }),
    ]
    const labels = (groups: MarkGroup[]) =>
      said(page(marks, new Set(groups))).filter((text) => kinds.some((kind) => markKinds[kind].label === text))
    expect(labels(['safety'])).toEqual(['Defibrillator'])
    expect(labels(['service'])).toEqual(['Parking pay station'])
    expect(labels(['feature'])).toEqual(['Fireplace'])
    expect(labels([])).toEqual([])
  })

  it('says of every emergency exit that it is one', () => {
    // Close enough together for their words to be in each other's way.
    const drawn = page([mark('emergency-exit', 1), mark('emergency-exit', 2), mark('aed', 3)])
    const words = said(drawn)
    expect(words.filter((text) => text === 'EMERGENCY')).toHaveLength(2)
    expect(words.filter((text) => text === 'EXIT')).toHaveLength(2)
    expect(words).toContain('Emergency exit, only in an emergency')
    expect(words.join(' ')).toContain(PLAN_NOTICE)
    const spots = texts(drawn).filter((op) => op.text === 'EMERGENCY')
    expect(Math.hypot(spots[0].x - spots[1].x, spots[0].y - spots[1].y)).toBeGreaterThan(15)
  })

  it('keeps a long legend clear of the plan and of the notice', () => {
    for (const paper of ['letter', 'tabloid'] as const) {
      const marks = printed.map((kind, i) => mark(kind, i))
      const drawn = page(marks, all, paper)
      const words = texts(drawn)
      const notice = Math.min(...words.filter((op) => PLAN_NOTICE.includes(op.text) && op.size === 8).map((op) => op.y))
      const keys = words.filter((op) => op.baseline === 'middle' && op.size === 8 && op.text !== 'N')
      expect(keys.length).toBeGreaterThanOrEqual(printed.length + 5)
      expect(Math.max(...keys.map((op) => op.y))).toBeLessThan(notice - 10)
      const symbols = drawn.ops.flatMap((op) => (op.op === 'circle' && op.r === 5.5 ? [op.y] : []))
      expect(symbols).toHaveLength(printed.length)
      expect(Math.max(...symbols)).toBeLessThan(Math.min(...keys.map((op) => op.y)) - 10)
    }
  })

  it('draws none over another, however close they are', () => {
    const drawn = page(kinds.slice(0, 14).map((kind, i) => mark(kind, i, { at: [30 + i * 0.2, 20] })))
    const symbols = drawn.ops.flatMap((op) => (op.op === 'circle' && op.r === 5.5 ? [op] : []))
    expect(symbols).toHaveLength(14)
    symbols.forEach((a, i) =>
      symbols.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(10.9)),
    )
    // Each that moved has a dot where it really is.
    expect(drawn.ops.filter((op) => op.op === 'circle' && op.r === 1.2)).toHaveLength(13)
  })

  it('has those outdoors on the campus page, if they are on it', () => {
    const [stop, far] = planSymbols(
      [1, 2].map((i) => mark(i === 1 ? 'bus-stop' : 'bike-rack', i, { floor: 'outdoors', building: undefined })),
      all,
    )
    const ring: [number, number][] = [
      [0, 0],
      [80, 0],
      [80, 60],
    ]
    const site = { buildings: [{ rings: [ring] }], names: [], paths: [], roads: [], exits: [] }
    const symbols = [
      { ...stop, position: [90, 10] as [number, number] },
      { ...far, position: [900, 10] as [number, number] },
    ]
    const words = said(sitePage({ ...site, symbols }, { paper: 'letter', date: 'Today' }))
    expect(words).toContain('Bus stop')
    expect(words).not.toContain(markKinds['bike-rack'].label)
  })
})
