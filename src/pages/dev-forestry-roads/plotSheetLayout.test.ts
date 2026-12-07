import { describe, expect, it } from 'vitest'
import { analyzeRoad, offsetCoordinate } from './engine'
import { plotBook, plotBookHtml } from './plotBook'
import { DEFAULT_ROAD_SETTINGS, DEFAULT_TEMPLATE, exportGrid } from './terrain'
import { createReportChapter, createRoadReportSettings, parseRoadReportSettings } from './reportSettings'
import type { Alignment, Coordinate, TerrainMetadata } from './types'
import {
  parsePlotSheetLayout,
  plotBookFitNotice,
  plotBoxes,
  plotNorthBox,
  plotPanelFit,
  plotPanels,
  plotScaleBox,
  planFrame,
  sectionGridFor,
} from './plotSheetLayout'

const origin: Coordinate = [-122.8, 53.9]
const alignment: Alignment = {
  id: 'r',
  name: 'Spur',
  color: '#16817a',
  points: [
    { id: 'a', coordinate: origin, radiusM: 0 },
    { id: 'b', coordinate: offsetCoordinate(origin, 60, 600), radiusM: 0 },
  ],
  vertical: [
    { id: 's', chainage: 0, elevation: 799, curveLength: 0 },
    { id: 'e', chainage: 600, elevation: 805, curveLength: 0 },
  ],
  template: { ...DEFAULT_TEMPLATE },
  overrides: [],
}
const terrain: TerrainMetadata = { kind: 'demo', name: 'Slope', resolutionM: 1, verticalReference: 'CGVD2013' }
const analysis = analyzeRoad(alignment, { elevationAt: (lng) => 800 + (lng - origin[0]) * 1000 }, DEFAULT_ROAD_SETTINGS)
const base = { projectName: 'Demo', alignment, analysis, terrain, ...exportGrid(terrain, origin) }
const all = { plan: true, profile: true, mass: true }

describe('plot sheet layout', () => {
  it('lays the views out where the plot book always drew them', () => {
    expect(plotBoxes(1587, false, all)).toEqual({
      plan: { top: 40, height: 380 },
      profile: { top: 470, height: 330 },
      mass: { top: 850, height: 110 },
    })
    const banded = plotBoxes(1587, true, all)
    expect(banded.plan).toEqual({ top: 40, height: 320 })
    expect(banded.profile!.top).toBe(410)
    expect(banded.mass).toEqual({ top: 850, height: 110 })
    // The arrow and the bar keep their spots: the arrow turns about (plan left + 40, plan top + 50).
    const frame = planFrame(1587, { top: 40, height: 380 })
    const arrow = plotNorthBox(frame)
    expect([arrow.cx, arrow.top + arrow.height / 2 + 14]).toEqual([100, 90])
    expect(plotScaleBox(frame, undefined, 100)).toMatchObject({ x: 80, y: 384 })
  })

  it('reorders and resizes the views down the sheet, keeping the run', () => {
    const boxes = plotBoxes(1587, false, all, {
      panels: { order: ['mass', 'profile', 'plan'], sizes: { mass: 0.2, profile: 0.4, plan: 0.4 } },
    })
    expect(boxes.mass!.top).toBe(10 + 26)
    expect(boxes.mass!.top).toBeLessThan(boxes.profile!.top)
    expect(boxes.profile!.top).toBeLessThan(boxes.plan!.top)
    const last = boxes.plan!
    // The plan ends where the mass haul used to: the run's end is kept.
    expect(last.top + last.height).toBeCloseTo(960, 6)
  })

  it('reads a layout back with only the plot views and the plot scale bars', () => {
    expect(
      parsePlotSheetLayout({
        north: { at: [0.5, 2], style: 'compass' },
        scale: { style: 'solid' },
        panels: { order: ['mass', 'legend', 'plan'], sizes: { plan: 0.5, roadTable: 0.2 }, fit: true },
      }),
    ).toEqual({
      north: { at: [0.5, 1], style: 'compass' },
      scale: { style: 'solid' },
      panels: { order: ['mass', 'plan'], sizes: { plan: 0.5 }, fit: true },
    })
    const settings = createRoadReportSettings()
    settings.chapters[0].layout = { north: { style: 'arrow' } }
    settings.chapters[1].sectionGrid = { columns: 2, rows: 2 }
    const read = parseRoadReportSettings(JSON.parse(JSON.stringify(settings)))
    expect(read.chapters[0].layout).toEqual({ north: { style: 'arrow' } })
    expect(read.chapters[1].sectionGrid).toEqual({ columns: 2, rows: 2 })
    // An empty layout and the default grid are not written.
    settings.chapters[0].layout = {}
    settings.chapters[1].sectionGrid = { columns: 4, rows: 3 }
    const plain = parseRoadReportSettings(settings)
    expect('layout' in plain.chapters[0]).toBe(false)
    expect('sectionGrid' in plain.chapters[1]).toBe(false)
  })

  it('prints the arrow, the bar and the views as the chapter lays them out', () => {
    const own = plotBookHtml({ ...base, settings: createRoadReportSettings() })
    expect(own).toContain('M0,-22 L7,8 L0,3 L-7,8 Z')
    const settings = createRoadReportSettings()
    settings.chapters[0].layout = {
      north: { at: [0.9, 0.2], style: 'compass' },
      scale: { at: [0.5, 0.9], style: 'alternating' },
      panels: { order: ['mass', 'plan', 'profile'] },
    }
    const book = plotBookHtml({ ...base, settings })
    expect(book).toContain('M0,-18 L4,-4 L18,0')
    expect(book).not.toContain('M0,-22 L7,8 L0,3 L-7,8 Z')
    expect(book).toMatch(/data-role="scale-bar"><rect [^>]*fill="#111827"/)
    // The mass haul is now first down the sheet, above the plan.
    const massTitle = /<text x="90" y="([\d.]+)" font-size="12" font-weight="600">Mass haul/.exec(book)
    const planTitle = /<text x="60" y="([\d.]+)" font-size="14" font-weight="600">Plan ·/.exec(book)
    expect(Number(massTitle![1])).toBeLessThan(Number(planTitle![1]))
    settings.chapters[0].layout = { north: { style: 'none' }, scale: { style: 'none' } }
    const bare = plotBookHtml({ ...base, settings })
    expect(bare).not.toContain('data-role="north-arrow"')
    expect(bare).not.toContain('data-role="scale-bar"')
  })

  it('says when a fixed scale cuts the plan at its frame, and makes room for it', () => {
    const settings = createRoadReportSettings()
    settings.chapters = [
      {
        ...createReportChapter('plan-profile', 'fixed'),
        horizontalScale: 500,
        layout: { panels: { sizes: { plan: 0.1, profile: 0.6, mass: 0.3 } } },
      },
    ]
    const cut = plotBook({ ...base, settings })
    const plan = cut.fits[0].kind === 'plan-profile' ? cut.fits[0].panels.find((p) => p.id === 'plan')! : null
    expect(plan!.hidden).toBe(true)
    expect(plan!.needed).toBeGreaterThan(plan!.share)
    expect(plotBookFitNotice(cut.fits)).toMatch(
      /^Plan & profile: the plan is cut at the frame; make room under Layout\./,
    )
    settings.chapters[0].layout = { panels: { ...settings.chapters[0].layout!.panels, fit: true } }
    const fitted = plotBook({ ...base, settings })
    expect(fitted.fits[0].kind === 'plan-profile' && fitted.fits[0].panels.some((p) => p.hidden)).toBe(false)
    expect(plotBookFitNotice(fitted.fits)).toBeNull()
    // The sheet's own heights cut this plan at 1:500 too; at 1:250 not even the whole sheet holds it.
    settings.chapters[0].layout = undefined
    expect(plotBookFitNotice(plotBook({ ...base, settings }).fits)).toMatch(/the plan is cut/)
    settings.chapters[0] = { ...settings.chapters[0], horizontalScale: 250 }
    expect(plotBookFitNotice(plotBook({ ...base, settings }).fits)).toMatch(/not even the whole sheet holds the plan/)
    // Auto-fit scales each view to its box: nothing is cut however small.
    settings.chapters[0] = {
      ...settings.chapters[0],
      horizontalScale: null,
      layout: { panels: { sizes: { plan: 0.1 } } },
    }
    expect(plotBookFitNotice(plotBook({ ...base, settings }).fits)).toBeNull()
  })

  it('flags a view only past its need, and a need no run can hold', () => {
    const panels = plotPanels(1587, false, all)
    const run = panels.reduce((sum, p) => sum + p.rect.h, 0)
    const fit = plotPanelFit(1587, false, all, undefined, [{ plan: 380 }, { plan: 370, profile: 2000 }])
    expect(fit.find((p) => p.id === 'plan')!.hidden).toBe(false)
    expect(fit.find((p) => p.id === 'plan')!.needed).toBeCloseTo(410 / run, 6)
    expect(fit.find((p) => p.id === 'profile')).toMatchObject({ hidden: true, cannot: true })
  })

  it('puts the sections on a grid, says when a fixed scale cuts them and finds a grid that holds them', () => {
    expect(sectionGridFor(1587, 200, 100)).toEqual({ columns: 6, rows: 4 })
    expect(sectionGridFor(1587, 500, 300)).toEqual({ columns: 2, rows: 2 })
    expect(sectionGridFor(1587, 2000, 300)).toBeNull()
    const settings = createRoadReportSettings()
    settings.chapters = [
      { ...createReportChapter('sections', 'sections'), sectionIntervalM: 100, horizontalScale: 500 },
    ]
    const cut = plotBook({ ...base, settings })
    const fit = cut.fits[0]
    expect(fit.kind).toBe('sections')
    if (fit.kind !== 'sections') return
    expect(fit.cut).toBeGreaterThan(0)
    expect(fit.room).not.toBeNull()
    expect(plotBookFitNotice(cut.fits)).toContain('sections are cut at their cell')
    settings.chapters[0].sectionGrid = fit.room!
    const roomy = plotBook({ ...base, settings })
    expect(roomy.fits[0].kind === 'sections' && roomy.fits[0].cut).toBe(0)
    // Fewer to a sheet: the same sections on more sheets.
    const count = (html: string) => html.match(/<section class="sheet">/g)!.length
    expect(count(roomy.html)).toBeGreaterThanOrEqual(count(cut.html))
  })

  it('reorders and resizes the charts, and says when one is too short for its axis', () => {
    const settings = createRoadReportSettings()
    settings.chapters = [createReportChapter('charts', 'charts')]
    const own = plotBook({ ...base, settings })
    expect(own.fits[0]).toMatchObject({ kind: 'charts' })
    expect(plotBookFitNotice(own.fits)).toBeNull()
    settings.chapters[0].layout = {
      panels: { order: ['mass', 'grade', 'profile'], sizes: { mass: 0.05, grade: 0.15, profile: 0.8 } },
    }
    const squeezed = plotBook({ ...base, settings })
    const mass = /<text x="100" y="([\d.]+)" font-size="14" font-weight="600">Mass haul/.exec(squeezed.html)
    const profile = /<text x="100" y="([\d.]+)" font-size="14" font-weight="600">Profile/.exec(squeezed.html)
    expect(Number(mass![1])).toBeLessThan(Number(profile![1]))
    const fit = squeezed.fits[0]
    expect(fit.kind === 'charts' && fit.panels.find((p) => p.id === 'mass')!.hidden).toBe(true)
    expect(plotBookFitNotice(squeezed.fits)).toMatch(/the mass haul is too short for its axis to read/)
    settings.chapters[0].layout = { panels: { ...settings.chapters[0].layout.panels, fit: true } }
    expect(plotBookFitNotice(plotBook({ ...base, settings }).fits)).toBeNull()
  })
})
