import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { missionAt } from '@pgmaps/geo-toolkit/calculations/mission-plan'
import { metresBetween } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { crossingsOf, inside, sharedGround } from './exposure'
import { digOf, landOf, landWords } from './land'
import type { Point } from './model'
import { blanksOf, draftNotice } from './notice'
import { shiftDocument } from './shiftLog'
import { buildTwin, type TwinData } from './sites'
import { BATTERY, draftSurvey, kitIds, kitsFor, planSurvey } from './survey'
import { hoursFor, jobs, windowsFor } from './windows'

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const twin = buildTwin({
  shuswap: read('./data/shuswap.json'),
  coldwater: read('./data/coldwater.json'),
  shelley: read('./data/shelley.json'),
  study: read('../prince-george.json'),
  sample: read('../lidar-sample.json'),
  history: read('../fire-history.json'),
  structures: read('./data/structures.json'),
  robson: read('./data/robson.json'),
  land: read('./data/land.json'),
  images: {},
} as TwinData)
const site = (id: string) => twin.sites.find((item) => item.id === id)!
const conditions = twin.sites.flatMap((item) => item.conditions)
const coldwater = site('coldwater')

describe('drone planner', () => {
  it('has a route for every condition with every kit offered for it, each battery home in time', () => {
    for (const item of conditions) {
      const place = site(item.site)
      const tags = twin.assets.find(({ id }) => id === item.asset)?.tags
      for (const kit of kitsFor(place, item, tags)) {
        const plan = planSurvey(place, item.asset, draftSurvey(place, item.asset, item.point, kit))
        expect(plan.blocked, `${item.id} ${kit}`).toBeUndefined()
        let aloft = 0
        for (const phase of plan.phases!) {
          aloft = phase.id.startsWith('change') ? 0 : aloft + phase.minutes
          expect(aloft).toBeLessThanOrEqual(BATTERY + 0.01)
        }
        // It ends where it began.
        const end = missionAt(plan.phases!, 1e6).position as Point
        expect(metresBetween(end, plan.draft.launch)).toBeLessThan(1)
      }
    }
  })
  it('keeps the passes in the area and flies more of them lower down', () => {
    const { asset, point } = conditions.find(({ id }) => id === 'erosion-26')!
    const draft = draftSurvey(coldwater, asset, point, 'photos')
    const high = planSurvey(coldwater, asset, draft)
    const low = planSurvey(coldwater, asset, { ...draft, height: 50 })
    expect(low.pictures!).toBeGreaterThan(high.pictures! * 2)
    const passes = high.route
      .slice(1)
      .map((to, i): [Point, Point] => [high.route[i], to])
      .filter(([from, to]) => metresBetween(from, to) > 100)
    expect(passes.length).toBeGreaterThan(5)
    for (const [[x, y], [a, b]] of passes) expect(inside([(x + a) / 2, (y + b) / 2], draft.area)).toBe(true)
  })
  it('says why there is no route rather than drawing a wrong one', () => {
    const { asset, point } = conditions.find(({ id }) => id === 'erosion-26')!
    const draft = draftSurvey(coldwater, asset, point, 'photos')
    const [a, b, c, d] = draft.area
    expect(planSurvey(coldwater, asset, { ...draft, area: [a, c, b, d] }).blocked).toMatch(/cross/)
    expect(planSurvey(coldwater, asset, { ...draft, launch: [point[0] + 0.5, point[1]] }).blocked).toMatch(/too far/)
    const aside = draft.area.map(([x, y]): Point => [x + 0.02, y])
    expect(planSurvey(coldwater, asset, { ...draft, kit: 'closeup', area: aside }).blocked).toMatch(/No line/)
  })
  it('offers the gas sweep on gas pipes only', () => {
    const offered = (id: string) => {
      const item = conditions.find((entry) => entry.id === id)!
      return kitsFor(site(item.site), item, twin.assets.find((entry) => entry.id === item.asset)?.tags)
    }
    expect(offered('digging-dpr2024-233')).toContain('gas')
    expect(offered('erosion-26')).not.toContain('gas')
    expect(kitIds).toHaveLength(5)
  })
})

describe('work window', () => {
  it('opens an hour only where wind, rain and light are all within the limits', () => {
    for (const hour of hoursFor(coldwater, 'drone')) if (hour.open) expect(hour.broken).toHaveLength(0)
    const [first] = windowsFor(coldwater, 'drone', 2)
    expect(first.hours).toBeGreaterThanOrEqual(2)
    // It pours for most of the first day there.
    expect(first.from).toBeGreaterThan(12)
    expect(jobs.dig.wind).toBeGreaterThan(jobs.drone.wind)
  })
  it('shuts the hours past the end of the record instead of guessing', () => {
    const late = hoursFor(coldwater, 'dig', 2000, 3)
    expect(late.every((hour) => !hour.open && hour.unknown.includes('wind'))).toBe(true)
  })
})

describe('land and digs', () => {
  it('ties each digging condition to its report and names no single owner', () => {
    const digging = conditions.filter(({ kind }) => kind === 'digging')
    expect(digging.length).toBeGreaterThan(1)
    for (const item of digging) expect(digOf(twin.digs, item), item.id).toBeDefined()
    const dig = twin.digs.find(({ id }) => id === 'DPR2024-233')!
    expect(landOf(dig).private).toHaveLength(9)
    expect(landWords(dig)).toBe('9 private lots and 2 pieces of public land')
    expect(landOf(dig).plans[0].plan).toBe('KAP460CG')
  })
  it('puts the right-of-way plan in the notice and leaves the rest blank', () => {
    const item = conditions.find(({ id }) => id === 'digging-dpr2024-233')!
    const notice = draftNotice(item, site(item.site), 'Westcoast 4AL2', digOf(twin.digs, item))
    expect(notice.clauses[0].text).toContain('KAP460CG')
    expect(blanksOf(notice).length).toBeGreaterThan(2)
    expect(notice.clauses.map(({ text }) => text).join()).not.toMatch(/PID|private lot/)
  })
})

describe('crossings', () => {
  it('finds the ground the two Coldwater pipelines share, with every pipe crossing in it', () => {
    const shared = sharedGround(coldwater)
    expect(shared).toHaveLength(6)
    const crossings = crossingsOf(coldwater).filter(({ kind }) => kind === 'pipe')
    expect(crossings).toHaveLength(4)
    for (const { along } of crossings)
      expect(shared.some(({ from, to, closest }) => !closest && from <= along + 60 && to >= along - 60)).toBe(true)
  })
})

describe('shift log', () => {
  it('prints with nothing in it', () => {
    const empty = shiftDocument({ who: '', place: 'All places', open: [], out: [], asked: [], entries: [] })
    expect(JSON.stringify(empty)).toContain('Nothing has been logged.')
  })
})
