import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { skiedRuns } from './mapSkiers'
import { AGE_BANDS, readOtwayReport } from './nordicPulse'
import { distanceShares, groomingTime, larchExample, snapshotDate, STATUS } from './nordicReport'
import { nordicTrails } from './nordicTrails'
import { runClosed, runPieces } from './runReport'
import { hillItems, itemProfile, runFeatures, skiLegend, type SkiHill } from './skiHill'
import { hillTours } from './tours'

const winter = JSON.parse(readFileSync(new URL('./data/otway.json', import.meta.url), 'utf8')) as SkiHill
const example = larchExample(winter)!

// Synthetic, with two distinct section dates and a deliberate collision with an OSM way.
const way = winter.runs[0].parts[0].way
const a = [-122.88, 53.96, 611, 0]
const b = [-122.878, 53.96, 618, 0.13]
const c = [-122.876, 53.96, 612, 0.26]
const elevation = {
  asc: 7,
  dsc: 6,
  low: 611,
  high: 618,
  ways: [
    { id: way, ele: [a, b] },
    { id: 22, ele: [b, c] },
  ],
}
const row = {
  _id: 'first',
  type: 'trail',
  names: { en: 'Test trail' },
  distance: 310,
  open: true,
  activities: ['nordic'],
  trackType: 'sk-cl',
  lit: true,
  'piste:difficulty': 'easy',
  elevation,
  lastGroomed: '2026-12-29T18:01:00Z',
  lastGroomedTrackSet: '2026-12-17T18:44:00Z',
  waypointsLastGroomedRendered: [
    { id: 22, '14d': 'sevenDaysAgo' },
    { id: way, '14d': 'today' },
  ],
  waypointsLastGroomedTrackSetRendered: [{ id: way, '14d': 'tenDaysAgo' }],
  lgg: {
    '14d': [
      { id: 'today', percent: 70 },
      { id: 'sevenDaysAgo', percent: 24 },
    ],
  },
  lggTr: { '14d': [{ id: 'tenDaysAgo', percent: 92 }] },
}
function saved(trails: unknown[] = [row], area = {}, closures: unknown[] = []) {
  const clubId = 'BC-CaledoniaNordic'
  const url = 'https://api.nordic-pulse.com/v3/ski-areas/' + clubId
  const state = {
    club: {
      u: url + '?project=test',
      b: { clubId, timezone: 'America/Vancouver', updatedAt: '2026-12-30T01:00:00Z', distance: 993, ...area },
    },
    data: { u: url + '/data-npw', b: { trails, closures, unrelated: 'ignored' } },
  }
  return '<script type="application/json" id="ng-state">' + JSON.stringify(state) + '</script>'
}

describe('a dated Nordic report', () => {
  it('uses the source clock in Prince George, including the local day and old seasons', () => {
    const report = readOtwayReport(saved())
    const [trail] = report.trails
    expect(snapshotDate(report)).toBe('Dec 29, 2026')
    expect(groomingTime(trail.groomed.last, report)).toBe('Dec 29, 11:01 AM')
    expect(groomingTime(trail.trackset.last, report)).toBe('Dec 17, 11:44 AM')
    expect(groomingTime('2025-12-17T18:44:00Z', report)).toBe('Dec 17, 2025')
    expect(trail).toMatchObject({
      status: 'open',
      start: 611,
      end: 612,
      high: 618,
      low: 611,
      ascent: 7,
      descent: 6,
      distance: 310,
      lit: true,
      technique: 'Skate and classic',
      activities: ['nordic'],
    })
  })

  it('keeps the given shares and the unknown remainder, including a missing breakdown', () => {
    const report = readOtwayReport(saved())
    const [trail] = report.trails
    const pairs = (data: typeof trail.groomed) => distanceShares(data).map((r) => [r.key, r.percent])
    expect(pairs(trail.groomed)).toEqual([
      ['today', '70%'],
      ['sevenDaysAgo', '24%'],
      ['unknown', '6%'],
    ])
    expect(pairs(trail.trackset)).toEqual([
      ['tenDaysAgo', '92%'],
      ['unknown', '8%'],
    ])
    expect(pairs(report.total!.trackset)).toEqual([['unknown', '100%']])
    expect(pairs({ last: null, shares: { today: 99.99 } })).toEqual([['today', '100%']])
  })

  it('paints the supplied paths section by section and keeps the profile at its traced distance', () => {
    const report = readOtwayReport(saved())
    const hill = nordicTrails({ ...winter, runs: [] }, report)
    expect(hill.runs).toHaveLength(1)
    const [one, two] = runFeatures(hill).features
    expect(one.geometry.coordinates).toEqual([a.slice(0, 2), b.slice(0, 2)])
    expect(one.properties).toMatchObject({
      groomed: AGE_BANDS.today.color,
      trackset: AGE_BANDS.tenDaysAgo.color,
      status: STATUS.open.color,
      width: 0,
      arrows: false,
    })
    expect(two.properties).toMatchObject({ groomed: AGE_BANDS.sevenDaysAgo.color, trackset: AGE_BANDS.unknown.color })
    const profile = itemProfile(hillItems(hill, 'Otway')[0])!
    expect(profile.line).toHaveLength(3)
    expect(profile.distance).toBeCloseTo(262, -1)
    expect(profile.samples.at(-1)).toBe(612)
    expect(skiLegend(hill, false, false, undefined, 'trackset')[0]).toMatchObject({
      title: 'Last trackset · Dec 29, 2026',
      entries: expect.arrayContaining([expect.objectContaining(AGE_BANDS.tenDaysAgo)]),
    })
    expect(skiLegend(hill, false, false, undefined, 'difficulty')[0].title).toBe('Trail difficulty')
    expect(winter.nordicReport).toBeUndefined()
  })

  it('never draws a connector or assigns whole-trail times to a gap', () => {
    const gap = { ...elevation, ways: [elevation.ways[0], { id: 33, ele: [c, b] }] }
    const report = readOtwayReport(saved([{ ...row, elevation: gap }]))
    const hill = nordicTrails({ ...winter, runs: [] }, report)
    expect(runFeatures(hill).features).toHaveLength(2)
    expect(runFeatures(hill).features[1].properties?.groomed).toBe(AGE_BANDS.unknown.color)
    expect(itemProfile(hillItems(hill, 'Otway')[0])).toBeUndefined()
  })

  it('keeps closures distinct from grooming, missing status, list-only trails and routes', () => {
    const report = readOtwayReport(
      saved(
        [
          { ...row, open: false },
          { ...row, _id: 'second', open: null, lastGroomedTrackSetClass: 'not-groomed', lggTr: null },
          { ...row, _id: 'third', type: 'route' },
          { ...row, _id: 'fourth', hideMap: true },
          { ...row, _id: 'hidden', hide: true },
        ],
        { apiAccess: 'ignored' },
      ),
    )
    expect(JSON.stringify(report)).not.toContain('ignored')
    expect(report.trails).toHaveLength(4)
    expect(report.total!.distance).toBe(993)
    const hill = nordicTrails({ ...winter, runs: [] }, report)
    expect(hill.runs).toHaveLength(2)
    expect(runClosed(hill.runs[0], null)).toBe(true)
    expect(skiedRuns({ ...hill, runs: [hill.runs[0]] }, null)).toHaveLength(0)
    expect(runPieces(hill.runs[1], null).every((p) => p.state == null)).toBe(true)
    expect(hill.runs[1].nordicTrail?.trackset.last).toBeNull()
    expect(runFeatures(hill).features[0].properties).toMatchObject({ status: STATUS.closed.color, closed: true })
    expect(runFeatures(hill).features[2].properties?.status).toBe(STATUS.unknown.color)
    const summer = { ...winter, season: 'summer' as const }
    expect(nordicTrails(summer, report)).toBe(summer)
  })

  it('rejects other clubs, invalid dates, impossible percentages, unknown closures and bad coordinates', () => {
    expect(() => readOtwayReport('Not a page')).toThrow()
    expect(() => readOtwayReport(saved([row], { clubId: 'different' }))).toThrow()
    expect(() => readOtwayReport(saved([row], { updatedAt: 'yesterday' }))).toThrow()
    expect(() => readOtwayReport(saved([row], { updatedAt: '2026-02-30T00:00:00Z' }))).toThrow()
    expect(() => readOtwayReport(saved([row, row]))).toThrow()
    expect(() => readOtwayReport(saved().replace('"percent":70', '"percent":99'))).toThrow()
    expect(() => readOtwayReport(saved([row], {}, [{}]))).toThrow(/closure/)
    expect(() => readOtwayReport(saved().replace('-122.88', '120'))).toThrow()
  })

  it('the Larch demo keeps all OSM ways, only reports Larch and never invents section ages', () => {
    const hill = nordicTrails(winter, example)
    expect(hill.runs.flatMap((r) => r.parts.map((p) => p.way)).sort()).toEqual(
      winter.runs.flatMap((r) => r.parts.map((p) => p.way)).sort(),
    )
    expect(hill.runs.filter((r) => r.nordicTrail)).toHaveLength(1)
    const larch = hillItems(hill, 'Otway').filter((item) => item.title === 'Larch Loop')
    expect(larch).toHaveLength(1)
    expect(itemProfile(larch[0])!.distance).toBeCloseTo(1800, -1)
    expect(runFeatures(hill).features.every((f) => f.properties?.groomed === AGE_BANDS.unknown.color)).toBe(true)
    expect(runFeatures(hill).features.filter((f) => f.properties?.status === STATUS.open.color)).toHaveLength(6)
  })
})

describe('consolidating reported trails and OpenStreetMap', () => {
  const d = [-122.874, 53.96, 614, 0.39]
  const north = [-122.878, 53.961, 620]
  const south = [-122.878, 53.959, 610]
  const section = (id: number, points: number[][], name = 'Test trail') => ({
    ...winter.runs[0],
    id: 'way-' + id,
    name,
    parts: [
      { way: id, rating: 'easy' as const, line: points.map(([x, y, h]) => [x, y, h] as [number, number, number]) },
    ],
  })

  it('keeps every original link, groups names and preserves the unnamed connectors', () => {
    const hill = nordicTrails(winter, null)
    const named = hill.runs.filter((r) => r.name)
    expect(named).toHaveLength(53)
    expect(hill.runs.length - named.length).toBe(15)
    expect(new Set(named.map((r) => r.name)).size).toBe(named.length)
    const ids = new Set(hill.runs.map((r) => r.id))
    expect(hill.nordicWays?.size).toBe(187)
    expect(winter.runs.every((r) => ids.has(hill.nordicWays!.get(r.id)!))).toBe(true)
    const larch = winter.runs.filter((r) => r.name === 'Larch Loop')
    expect(larch).toHaveLength(6)
    expect(new Set(larch.map((r) => hill.nordicWays?.get(r.id))).size).toBe(1)
    expect(runFeatures(hill).features).toHaveLength(187)
  })

  it('removes reversed duplicates, retains the unmapped tail, and never colours across a junction', () => {
    const original = [section(45, [c, b, a]), section(46, [a, b, c, d]), section(way, [north, b, south], 'Crossing')]
    const hill = nordicTrails({ ...winter, runs: original }, readOtwayReport(saved()))
    const run = hill.runs.find((r) => r.nordicTrail)!
    expect(hill.runs).toHaveLength(2)
    expect(hill.nordicWays?.get('way-45')).toBe(run.id)
    expect(hill.nordicWays?.get('way-46')).toBe(run.id)
    expect(hill.nordicWays?.get('way-' + way)).toBe('way-' + way)
    expect(run.parts).toHaveLength(3)
    expect(run.parts.at(-1)?.line.at(-1)).toEqual(d.slice(0, 3))
    expect(run.osmExtraM).toBeGreaterThan(120)
    expect(run.osmExtraM).toBeLessThan(134)
    expect(run.lengthM).toBe(310)
    expect(runPieces(run, null).map((p) => p.state)).toEqual(['open', 'open', null])
    expect(runFeatures(hill).features.filter((f) => f.properties?.status === STATUS.unknown.color)).toHaveLength(2)
    expect(original[1].parts[0].line).toHaveLength(4)
  })

  it('uses the club’s section times on an OSM branch only when ID, name and remaining distance agree', () => {
    const branch = section(23, [c, d])
    const input = {
      ...row,
      distance: 392,
      waypoints: [way, 22, 23],
      waypointsLastGroomedRendered: [...row.waypointsLastGroomedRendered, { id: 23, '14d': 'fourDaysAgo' }],
    }
    const merge = (record: typeof input, part = branch) =>
      nordicTrails({ ...winter, runs: [part] }, readOtwayReport(saved([record])))
    const hill = merge(input)
    expect(hill.runs).toHaveLength(1)
    expect(hill.runs[0].profile).toHaveLength(3)
    expect(hill.runs[0].osmExtraM).toBe(0)
    expect(runFeatures(hill).features[2].properties).toMatchObject({
      groomed: AGE_BANDS.fourDaysAgo.color,
      trackset: AGE_BANDS.unknown.color,
      status: STATUS.open.color,
    })
    for (const other of [
      merge({ ...input, distance: 350 }),
      merge(input, section(23, [c, d], 'Other')),
      merge(input, section(24, [c, d])),
    ]) {
      const piece = other.runs.flatMap((r) => r.parts).find((p) => p.way === 23 || p.way === 24)
      expect(piece).toBeDefined()
      expect(piece?.conditions).toBeUndefined()
    }
  })

  it('stops the chart at a fork and draws every branch without a guessed connection', () => {
    const parts = [section(31, [a, b]), section(32, [c, b]), section(33, [b, north])]
    const hill = nordicTrails({ ...winter, runs: parts }, null)
    expect(hill.runs).toHaveLength(1)
    expect(hill.runs[0].profile).toHaveLength(2)
    expect(hill.runs[0].parts).toHaveLength(3)
  })

  it('selects overlapping routes without adding them to the trail features or network totals', () => {
    const route = {
      ...row,
      _id: 'tour',
      type: 'route',
      names: { en: 'Tour' },
      waypoints: [way, 22, 31],
      distance: 392,
      elevation: { ...elevation, ways: [elevation.ways[0]] },
    }
    const hill = nordicTrails({ ...winter, runs: [section(31, [c, d], 'Link')] }, readOtwayReport(saved([row, route])))
    expect(hill.runs).toHaveLength(2)
    expect(hill.nordicRoutes).toHaveLength(1)
    expect(hill.nordicRoutes![0].parts.map((p) => p.way)).toEqual([way, 22, 31])
    expect(hillItems(hill, 'Otway').filter((item) => item.title === 'Tour')).toHaveLength(1)
    expect(runFeatures(hill).features).toHaveLength(3)
    expect(hill.nordicReport?.total?.distance).toBe(993)
    const network = nordicTrails(winter, null)
    const withRoute = { ...network, nordicRoutes: [{ ...hill.nordicRoutes![0], lengthM: 99999 }] }
    const tours = (h: SkiHill) => hillTours(h, hillItems(h, 'Otway'), 'Otway')
    expect(tours(withRoute)).toEqual(tours(network))
  })
})
