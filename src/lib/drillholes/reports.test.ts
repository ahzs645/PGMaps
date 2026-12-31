import { describe, expect, it } from 'vitest'
import { parseCsvRecords, parseCsvRows } from '@/lib/parseCsv'
import { assayEvidence, reportPage } from './evidence'
import { printedGold, type ReportHole } from './intersections'
import { availableMetals, evidenceCsv, offsetCsv, reportData } from './reportData'
import { collarPlan, drillProfile, profileHoles, projectSection, reviewSection } from './drawings'
import { readSheets, linkedSheets } from './sheets'
import { drawingLinks, focusDrawing, linkedDrawing } from './sheetLinks'
import { sheetArtwork } from './sheetArtwork'
import { rockNames } from './mineSection'
import { METALS, type Site, type Assay } from './sites'

const report = '33'
const base = 'https://apps.nrs.gov.bc.ca/pub/aris/Report/'
const url = (n: number) => base + '33a.pdf/#page=' + n
const grid = { easting: 500000, northing: 6000000, zone: '10N', datum: 'NAD83' }
const site: Site = {
  id: 'h7',
  view: 'holes',
  name: 'Drill 1',
  property: 'West & East',
  lon: -123,
  lat: 54,
  year: 1970,
  length: 10,
  report,
  hasLog: true,
  hasAssay: true,
  azimuth: 90,
  dip: -60,
  elevation: 620,
  underground: false,
  localAzimuth: false,
  bends: false,
  files: 0,
  source: url(1),
  grid,
}
function sample(tag: string, from: number, to: number, gold: number, recovery: number): Assay {
  return {
    from,
    to,
    values: [gold, null, 0, null, null, null],
    evidence: {
      tag,
      intersection: 'I',
      components: 2,
      check: 'matched',
      reportedAu: 1.75,
      reportedRecovery: 95,
      source: url(2),
      certificate: url(3),
      summary: url(4),
      recovery,
      limits: [undefined, undefined, 0.01],
    },
  }
}
const example = (): ReportHole => ({
  site: { ...site },
  log: [
    { from: 0, to: 8, group: 2, unit: 'First', source: url(2) },
    { from: 6, to: 11, group: 3, unit: 'Second' },
  ],
  assays: [sample('Y', 3, 6, 2, 100), sample('X', 2, 3, 1, 80)],
})

describe('drillhole reports', () => {
  it('keeps source pages attached to the correct ARIS volume', () => {
    expect(reportPage('033', base + '33a.pdf#page=2')).toBe(url(2))
    expect(reportPage(report, base + '033b2.pdf/#page=12')).toBe(base + '033b2.pdf/#page=12')
    for (const link of [
      url(0),
      url(8) + '&open=true',
      url(3).replace('33a', '34a'),
      'file:///tmp/a',
      url(1).replace('.ca/', '.ca.example/'),
      '<a href="">',
    ])
      expect(reportPage(report, link)).toBeUndefined()
  })
  it('accepts limits only for non-detects and refuses a foreign certificate', () => {
    const row = ['Test', url(2), url(3).replace('33a', '88a'), 'limit', '0.03', '0.7', '0.1', '105.5']
    const at = { tag: 0, source: 1, certificate: 2, check: 3, limitAu: 4, limitAg: 5, limitCu: 6, recovery: 7 }
    const e = assayEvidence(report, row, at, [0, 0.2, null, null, null, null], METALS).evidence
    expect(e).toMatchObject({ tag: 'Test', check: 'limit', source: url(2), recovery: 105.5, certificate: undefined })
    expect(e?.limits).toEqual([0.03, undefined, undefined, undefined, undefined, undefined])
  })
  it('weights each component by its length, leaves input order unchanged and keeps the same group name in another hole separate', () => {
    const h = example(),
      other = example()
    other.site.id = 'h2'
    other.assays[0].evidence!.check = 'different'
    const results = printedGold([h, other])
    expect(results).toHaveLength(2)
    expect(results[0]).toMatchObject({ grade: 1.75, from: 2, to: 6, printedGrade: 1.75, recovery: 95, allLinked: true })
    expect(results[1]).toMatchObject({ grade: 1.75, allLinked: false })
    expect(h.assays.map((a) => a.from)).toEqual([3, 2])
  })
  it('requires every recovery but still calculates the grade when a recovery is unknown', () => {
    const h = example()
    delete h.assays[0].evidence!.recovery
    const [result] = printedGold([h])
    expect(result.grade).toBe(1.75)
    expect(result.recovery).toBeUndefined()
  })
  it('withholds a grade when depths, expected count, tags, printed lines or detections disagree', () => {
    const mutations: ((a: Assay[]) => void)[] = [
      (a) => a.pop(),
      (a) => (a[1].to = 2.9),
      (a) => (a[1].to = 3.1),
      (a) => (a[0].values[0] = 0),
      (a) => (a[0].values[0] = null),
      (a) => (a[0].evidence!.tag = 'X'),
      (a) => (a[0].evidence!.summary = url(8)),
      (a) => (a[0].evidence!.reportedAu = 1),
      (a) => a.push({ from: 0, to: 1, values: [4], evidence: { tag: 'Y' } }),
    ]
    for (const mutate of mutations) {
      const h = example()
      mutate(h.assays)
      const [r] = printedGold([h])
      expect(r.grade).toBeUndefined()
      expect(r.allLinked).toBe(false)
      expect(r.issue).toBeTruthy()
    }
  })
  it('clips the logged length at end of hole, counts overlap once and keeps censored and blank grades distinct', () => {
    const h = example()
    expect(availableMetals([h])).toEqual([0, 2])
    const d = reportData([h], 2)
    expect(d).toMatchObject({ logged: 10, sampled: 4, measured: 2, censored: 2, printed: [], pages: 4 })
    expect(d.status[0].log.overlap).toBe(2)
    expect(d.status[0].top).toBeUndefined()
    expect(reportData([h], null).measured).toBe(0)
    h.log[0].unit = '=2+3'
    const csv = evidenceCsv(d),
      rows = parseCsvRecords(csv)
    expect(new Set(parseCsvRows(csv).map((r) => r.length)).size).toBe(1)
    expect(rows).toHaveLength(5)
    expect(rows[1].unit).toBe("'=2+3")
    expect(rows[3]).toMatchObject({
      sample: 'Y',
      source: url(2),
      certificate: url(3),
      Au_ppm: '2',
      Ag_ppm: '',
      Cu_ppm: '<0.01',
      calculated_Au_ppm: '1.75',
      calculated_recovery_pct: '95',
    })
  })
  it('does not merge multiple reports or make up a hole', () => {
    const other = example()
    other.site.report = '34'
    expect(() => reportData([example(), other], 0)).toThrow(/one report/)
    expect(() => reportData([], 0)).toThrow(/one report/)
  })
})

describe('drillhole drawings', () => {
  const label = {
    kind: 'dot',
    points: [[20, 10]],
    color: '#CC2222',
    label: 'A&B <7>',
    key: 'soil',
    note: 'measured',
    radius: 3,
  }
  const area = {
    kind: 'area',
    points: [
      [0, 0],
      [0, 200],
      [300, 0],
    ],
    rings: [
      [
        [5, 5],
        [10, 10],
        [10, 5],
      ],
    ],
    color: '#aabcff',
  }
  const raw = {
    kind: 'soil',
    title: 'Soil <test>',
    note: 'Historical plan',
    grid: 'Local',
    source: url(12),
    marks: [area, label],
  }
  const options = { report, property: 'North <test>', figure: 1 }
  it('keeps polygon holes, escapes all imported text and permits hiding annotations', () => {
    const [s] = readSheets(report, [raw])
    expect(s.marks[0].rings).toEqual(area.rings)
    const { svg } = sheetArtwork(s, options)
    expect(svg).not.toContain('<test>')
    expect(svg).toContain('A&amp;B &lt;7&gt;')
    expect(sheetArtwork(s, { ...options, labels: false }).svg).not.toContain('A&amp;B')
    expect(readSheets(report, undefined)).toEqual([])
  })
  it('rejects a malformed sheet in full, including disguised paint values and invalid source links', () => {
    for (const v of [
      { source: url(0) },
      { kind: 'custom' },
      {
        ends: [
          [1, 1],
          [1, 1],
        ],
      },
      { marks: [] },
      ...[
        { color: 'url(#x)' },
        { points: [[Infinity, 0]] },
        { radius: -1 },
        { points: [[20, 0, 2]] },
        { rings: area.rings },
        { kind: 'trace' },
        { kind: 'embed' },
        { dashed: 'yes' },
      ].map((m) => ({ marks: [area, { ...label, ...m }] })),
    ]) {
      expect(() => readSheets(report, [raw, { ...raw, ...v }])).toThrow()
    }
    expect(() => readSheets(report, Array(49).fill(raw))).toThrow()
  })
  it('uses one coordinate system for the entire plan, and leaves local bearings unprojected', () => {
    const a = example(),
      b = example()
    a.site.localAzimuth = true
    b.site.grid = { ...grid, datum: 'NAD27' }
    expect(collarPlan([a])?.marks.map((m) => m.kind)).toEqual(['collar'])
    expect(collarPlan([a])?.grid).toBe('NAD83 / UTM 10N')
    expect(collarPlan([a, b])?.grid).toMatch(/^Local/)
    expect(projectSection([a], a, 90)).toBeUndefined()
    expect(drillProfile(a, 2)?.marks.some((m) => m.kind === 'dot')).toBe(false)
  })
  it('allows separate dip profiles without a shared vertical datum or a compass bearing', () => {
    const h = example()
    h.site.elevation = null
    h.site.localAzimuth = true
    h.site.excludePosition = true
    const a = example()
    a.site.dip = null
    const b = example()
    b.site.length = 0.001
    expect(profileHoles([h, a, b])).toEqual([h])
    expect(collarPlan([h])).toBeUndefined()
    const sheet = drillProfile(h, 0)!
    expect(Math.hypot(...sheet.marks.find((m) => m.kind === 'trace')!.points[0])).toBe(0)
    const art = sheetArtwork(sheet, {
      property: h.site.property,
      report,
      format: 'strip',
      labels: true,
      grid: true,
      figure: 1,
    })
    expect(art.svg).toContain('Drill 1')
    expect(art.svg).not.toMatch(/NaN|Infinity/)
  })
  it('keeps excluded positions out of both the plan and the projected section', () => {
    const h = example(),
      other = example()
    h.site.excludePosition = true
    other.site.id = 'accepted'
    expect(collarPlan([h])).toBeUndefined()
    expect(collarPlan([h, other])?.marks.filter((m) => m.kind === 'collar')).toHaveLength(1)
    expect(projectSection([h, other], h, 90)).toBeUndefined()
    expect(projectSection([h, other], other, 90)?.marks.filter((m) => m.kind === 'collar')).toHaveLength(1)
  })
  it('keeps the plan and profile ends independent and honours standalone print scale on both axes', () => {
    const [s] = readSheets(report, [
      {
        ...raw,
        kind: 'section',
        marks: [
          { ...label, points: [[0, 400]], source: url(4) },
          { ...label, points: [[400, 0]], source: url(5) },
        ],
        ends: [
          [500000, 6000000],
          [500400, 6000000],
        ],
        letters: ['A', 'A′'],
        plan: {
          source: url(3),
          ends: [
            [500002, 5999998],
            [500390, 6000000],
          ],
        },
        denominator: 1000,
      },
    ])
    const art = sheetArtwork(s, options)
    const [a, b] = art.targets.map((t) => t.point)
    const pixels = (400 * 96) / 25.4
    expect(b[0] - a[0]).toBeCloseTo(pixels, 2)
    expect(b[1] - a[1]).toBeCloseTo(pixels, 2)
    expect(art.svg).toContain('1:1,000')
    expect(art.svg).toContain('Easting (m)')
    expect(art.svg).toContain('E -10.00')
    expect(drawingLinks(art).map((l) => l.url)).toEqual([url(4), url(5), url(3), url(12)])
    expect(art.svg).not.toContain('href=')
    expect(linkedDrawing(art)).toContain('href="' + url(4) + '"')
    expect(focusDrawing(art, art.targets[0])).not.toEqual(art.svg)
    expect(focusDrawing(art)).toBe(art.svg)
    const other = sheetArtwork(s, { ...options, format: 'standard' })
    expect(other.svg).not.toContain('1:1,000')
    expect(other.plan).toBeUndefined()
    expect(sheetArtwork({ ...s, denominator: 10 }, options).svg).toContain('Fitted to sheet')
    for (const invalid of [
      { denominator: 0 },
      { plan: { ...s.plan, source: url(12) } },
      { kind: 'plan' },
      {
        plan: {
          ends: [
            [4, 4],
            [4, 4],
          ],
          source: url(9),
        },
      },
    ]) {
      expect(() => readSheets(report, [{ ...s, ...invalid }])).toThrow()
    }
  })
  it('does not assign a shared symbol to the wrong lab page', () => {
    const pair = [
      { ...label, source: url(4), certificate: url(5) },
      { ...label, source: url(4), certificate: url(6) },
    ]
    const [s] = readSheets(report, [{ ...raw, marks: pair }])
    const art = sheetArtwork(s, options)
    expect(art.targets).toHaveLength(2)
    expect(drawingLinks(art).map((r) => r.url)).toEqual([url(12)])
    expect(drawingLinks(sheetArtwork({ ...s, marks: [s.marks[0]] }, options))[0].url).toBe(url(5))
  })
  it('separates nearby source links while keeping the full width across a narrow interval', () => {
    const [sheet] = readSheets(report, [raw])
    const mark = (index: number, point: [number, number], radius = 5) => ({
      index,
      point,
      radius,
      description: 'Interval ' + index,
      source: url(2),
      certificate: url(index),
    })
    const targets = [
      mark(3, [119, 60]),
      mark(4, [121, 60]),
      mark(5, [80, 79]),
      mark(6, [81, 81]),
      mark(7, [241.001, 80]),
      mark(8, [241.002, 80]),
      mark(9, [300, 80], 10),
      mark(10, [312, 80], 3),
    ]
    const art = { ...sheetArtwork(sheet, options), source: undefined, targets }
    const links = drawingLinks(art)
    expect(links.map((l) => l.url)).toEqual(targets.map((t) => t.certificate))
    expect(links[0]).toMatchObject({ x: 114, y: 55, h: 10 })
    expect(links[2]).toMatchObject({ x: 75, y: 74, w: 10 })
    expect(links[7]).toMatchObject({ w: 6, h: 6 })
    for (const [i, a] of links.entries()) {
      const [x, y] = targets[i].point
      expect(a.x < x && a.x + a.w > x && a.y < y && a.y + a.h > y).toBe(true)
      for (const b of links.slice(i + 1)) {
        expect(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y).toBe(true)
      }
    }
    expect(drawingLinks({ ...art, targets: [...targets].reverse() }).reverse()).toEqual(links)
    expect(linkedDrawing(art).match(/<a href=/g)).toHaveLength(targets.length)
  })
  it('keeps an ambiguous point clear of neighbouring links and merges identical destinations', () => {
    const [sheet] = readSheets(report, [{ ...raw, marks: [{ ...label, source: url(4) }] }])
    const art = sheetArtwork(sheet, options)
    const first = art.targets[0]
    const [x, y] = first.point
    const next = { ...first, source: url(5), point: [x + 1, y] as [number, number] }
    const targets = [first, first, next, { ...next, source: url(6) }, next]
    const links = drawingLinks({ ...art, targets })
    expect(links.map((l) => l.url)).toEqual([url(4), url(12)])
    expect(links[0].x + links[0].w).toBeLessThan(x + 1)
    expect(first.radius).toBe(3)
  })
  it('uses measured spans in an angled drill log and rejects off-axis or out-of-depth coordinates', () => {
    const profile = { heading: 'Drill log', details: ['Straight profile'], columns: 'Gold', preferred: true }
    const trace = {
      kind: 'trace',
      points: [
        [0, 0],
        [60, -80],
      ],
      color: '#121212',
    }
    const band = { ...trace, kind: 'band', key: 'Greenstone', unit: 'Greenstone & tuff', source: url(2) }
    const observation = { ...label, points: [[30, -40]], span: [40, 60], source: url(5) }
    const single = { ...raw, kind: 'section', profile, marks: [trace, band, observation] }
    const [s] = readSheets(report, [single])
    const art = sheetArtwork(s, options)
    expect(art.svg).toContain('Greenstone &amp; tuff')
    expect(art.svg).toContain('100 m')
    expect(art.targets.map((t) => t.source)).toEqual([url(2), url(5)])
    expect(art.targets[0].point).not.toEqual(art.targets[1].point)
    expect(art.svg).not.toMatch(/NaN|Infinity/)
    expect(sheetArtwork(s, { ...options, format: 'standard' }).svg).not.toEqual(art.svg)
    for (const invalid of [
      { span: [55, 75] },
      { span: [-5, 105] },
      { points: [[30, -39]] },
      { points: [[66, -88]] },
      { span: [60, 40] },
    ]) {
      expect(() => readSheets(report, [{ ...single, marks: [trace, band, { ...observation, ...invalid }] }])).toThrow()
    }
  })
  it('checks signed collar offsets on both sides, retaining all plan positions and the grid origin', () => {
    const at = (n: number, e: number, id: string) => {
      const h = example()
      h.site = { ...h.site, id, name: id, grid: { ...grid, northing: grid.northing + n, easting: grid.easting + e } }
      return h
    }
    const center = at(0, 0, 'Origin')
    const far = at(50, 31, 'Far')
    const left = at(-17, -25, 'Left, 25')
    const right = at(42, 25, 'Right')
    const outside = at(85, -25.1, 'Outside')
    const local = at(-47, -8, 'Local')
    local.site.localAzimuth = true
    const bad = at(0, 0, 'Disputed')
    bad.site.excludePosition = true
    const all = [center, far, left, right, outside, local, bad]
    const r = reviewSection(all, center, 0, 25)!
    expect(r.rows.map((x) => x.status)).toEqual([
      'In section',
      'Outside limit',
      'In section',
      'In section',
      'Outside limit',
      'Check direction',
      'Disputed position',
    ])
    expect(r.rows.map((x) => x.offset)).toEqual(
      [0, 31, -25, 25, -25.1, -8, undefined].map((n, i) => (i === 4 ? outside.site.grid!.easting - grid.easting : n)),
    )
    expect(r.rows[2].along).toBe(-17)
    const plan = collarPlan(all, r.sheet, r)!
    expect(plan.marks.filter((x) => x.kind === 'collar')).toHaveLength(6)
    expect(plan.marks.filter((x) => x.key === 'Plan only')).toHaveLength(3)
    expect(plan.marks.filter((x) => x.kind === 'trace')).toHaveLength(3)
    expect(r.sheet!.marks.filter((x) => x.kind === 'trace')).toHaveLength(3)
    const rows = parseCsvRows(offsetCsv(report, r))
    expect(rows).toHaveLength(8)
    expect(rows[3].slice(5, 9)).toEqual(['Left, 25', '-17', '-25', 'In section'])
    expect(rows[7].slice(6, 9)).toEqual(['', '', 'Disputed position'])
    const turned = reviewSection(all, far, 90, 25)!
    expect(turned.origin).toBe('Far')
    expect(turned.rows[0].offset).toBeCloseTo(50)
    expect(turned.rows[1].status).toBe('In section')
    expect(projectSection(all, center, 0, -1)).toBeUndefined()
    const empty = reviewSection([local, far], local, 0, 1)!
    expect(empty.sheet).toBeUndefined()
    expect(empty.rows.map((r) => r.status)).toEqual(['Check direction', 'Outside limit'])
    expect(collarPlan([local, far], empty.sheet, empty)!.marks.every((m) => m.kind === 'collar')).toBe(true)
  })
  it('uses one section line for the calculated plan and the section at every available bearing', () => {
    const a = example(),
      other = example()
    other.site = {
      ...other.site,
      name: 'Other',
      grid: { ...grid, easting: grid.easting - 12, northing: grid.northing + 15 },
    }
    const all = [a, other]
    for (let angle = 0; angle < 360; angle += 15) {
      const section = projectSection(all, a, angle)!
      const plan = collarPlan(all, section)!
      const [x, y] = section.ends!
      expect(plan.marks.find((m) => m.kind === 'line')?.points).toEqual(section.ends)
      const rad = (angle * Math.PI) / 180
      const length = Math.hypot(y[0] - x[0], y[1] - x[1])
      expect(length).toBeGreaterThan(0)
      const [u, v] = [Math.sin(rad), Math.cos(rad)]
      expect((y[0] - x[0]) / length).toBeCloseTo(u)
      expect((y[1] - x[1]) / length).toBeCloseTo(v)
      const stations = section.marks.filter((m) => m.kind === 'collar').map((m) => m.points[0][0])
      expect(stations[1] - stations[0]).toBeCloseTo(-12 * u + 15 * v)
      expect(x[0] + stations[0] * u).toBeCloseTo(grid.easting)
      expect(x[1] + stations[0] * v).toBeCloseTo(grid.northing)
      expect(section.marks.every((m) => m.points.every(([s]) => s >= 0 && s <= length))).toBe(true)
      expect(sheetArtwork(section, { ...options, format: 'mine' }).svg).not.toMatch(/NaN|Infinity/)
    }
    expect(projectSection(all, a, NaN)).toBeUndefined()
    expect(collarPlan(all)?.marks.some((m) => m.kind === 'line')).toBe(false)
  })
  it('exports related pages together in plan order from any member, without inventing a page match', () => {
    const plan = { ...collarPlan([example()])!, source: url(11) }
    const line = projectSection([example()], example(), 45)!
    const a = { ...line, source: url(12), plan: { source: url(11), ends: line.ends! } }
    const b = { ...a, source: url(14) }
    const unrelated = { ...plan, source: url(13) }
    const sheets = [a, unrelated, plan, b]
    for (const sheet of [a, b, plan]) expect(linkedSheets(sheets, sheet)).toEqual([plan, a, b])
    expect(linkedSheets(sheets, unrelated)).toEqual([])
    expect(linkedSheets(sheets, line)).toEqual([])
    expect(linkedSheets([a, b], a)).toEqual([])
    expect(linkedSheets([...sheets, { ...plan }], b)).toEqual([])
  })
  it('labels contiguous groups once on a calculated section and keeps all source intervals', () => {
    const a = example()
    const [r] = a.log
    a.log = [
      { ...r, to: 2 },
      { ...r, from: 2, to: 4, source: url(3) },
      { ...r, from: 5, to: 7, source: url(4) },
    ]
    const section = projectSection([a], a, 90)!
    const before = JSON.stringify(section)
    const labels = (source?: string) =>
      rockNames({ ...section, source }, { x: 0, y: 0, w: 1200, h: 1200 }, ([x, y]) => [x * 54, (630 - y) * 54])
    expect(labels().svg.match(/<text /g)).toHaveLength(2)
    expect(labels(url(6)).svg.match(/<text /g)).toHaveLength(3)
    expect(JSON.stringify(section)).toBe(before)
    expect(section.marks.filter((m) => m.kind === 'band').map((m) => m.source)).toEqual([url(2), url(3), url(4)])
  })
  it('projects the hole with uniform distance and elevation scales', () => {
    const a = example()
    const s = projectSection([a], a, 90)
    const end = s?.marks.find((m) => m.kind === 'trace')?.points.at(-1)
    const start = s?.marks.find((m) => m.kind === 'trace')?.points[0]
    expect(end![0] - start![0]).toBeCloseTo(5)
    expect(s!.ends![0][0] + start![0]).toBeCloseTo(grid.easting)
    expect(end?.[1]).toBeCloseTo(620 - 5 * Math.sqrt(3))
    a.site.azimuth = null
    a.site.dip = -90
    const vertical = drillProfile(a, 0)!
    expect(vertical.marks.filter((m) => m.kind === 'dot')).toHaveLength(2)
    expect(sheetArtwork(vertical, options).svg).not.toMatch(/NaN|Infinity/)
    a.site.elevation = null
    expect(projectSection([a], a, 90)).toBeUndefined()
  })
})
