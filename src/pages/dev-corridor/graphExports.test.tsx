import type { ReactElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { FigureMenu } from '@/components/FigureMenu'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { PlaybackControls } from '@/components/ui/playback-controls'
import { IDLE_SKETCH } from '@/lib/geo/mapSketch'
import { paletteContrast } from '@/lib/paletteScale'
import { figureArtwork, figureFile, readAnalysis } from '@/lib/reportFigure'
import { SectionPlot } from '@/lib/section'
import { cssPictureColour } from '@/lib/theme/picture'
import { CompactNetworkKey } from './city/CityLayers'
import { DEFAULT_VIEW, sectionOf, toGeo, undatedMainColour, type Relief, type View } from './city/cityModel'
import { readCompletions } from './city/completions'
import { ProfileDock } from './city/Dock'
import type { CityData } from './city/sceneData'
import { AgeDock } from './city/Years'
import type { Summary } from './resources/loss/grid'
import { LossHistory } from './resources/loss/History'
import { SurveyPanel } from './tabletop/SurveyPanel'
import { pairedTransect } from './tabletop/surveyPlot'
import { checkedPair, surveySources } from './tabletop/surveys/pair'
import { corridorJson } from './testing/corridorFile'
import { GroundProfile } from './twin/SurveyPlanner'

vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }))

let screen: ReactTestRenderer
afterEach(() => act(() => screen.unmount()))

/** Exercise the report built by the mounted page. Drawing the live plot alone skips GraphKit's report validation. */
function mount(element: ReactElement) {
  act(() => {
    screen = create(element)
  })
  const plot = screen.root.findByType(SectionPlot).findByType('svg')
  const instructions = screen.root.findByProps({ id: plot.props['aria-describedby'] })
  expect(instructions.children.join('')).toContain('left and right arrows')
  return plot
}

function report() {
  const figure = readAnalysis(screen.root.findByType(FigureMenu).props.build())
  if (figure.kind !== 'panels') throw Error('Expected a section figure')
  const { svg } = figureArtwork(figure)
  expect(svg).toContain(figure.options.title)
  return { figure, panel: figure.panels[0], svg }
}

const base: CityData = corridorJson('city-8km/downtown.json')
const completions = readCompletions(base, corridorJson('city-8km/completions/completed.json'))!
function years(view: Partial<View>, data: CityData = { ...base, completions }) {
  return mount(
    <AgeDock
      data={data}
      view={{ ...DEFAULT_VIEW, ...view }}
      change={vi.fn()}
      switchInventory={vi.fn()}
      hasYears
      close={vi.fn()}
    />,
  )
}

it('exports annual permit files separately from the cumulative cutoff on the map and slider', () => {
  const plot = years({ completed: 2025 })
  const { figure, panel, svg } = report()
  const label = 'Through 2025 · 519 permits'
  expect(figure.markers).toEqual([{ value: 2025, label }])
  expect(svg).toContain(label)
  expect(svg).toContain(completions.asOf)
  expect(plot.props['aria-valuetext']).toBe(label)
  expect(screen.root.findByType(PlaybackControls).props.valueText).toBe(label)
  expect(panel.unit).toBe('Permits')
  expect(panel.series[0].points).toContainEqual({ x: 2025, y: 27 })
})

it('exports the five annual main inventories, omitting undated sections', () => {
  years({ installed: 2024 })
  const { panel, svg } = report()
  expect(svg).toContain('Through 2024')
  expect(svg).toContain('Open Government License – City of Prince George')
  expect(panel.unit).toBe('Sections')
  expect(panel.series.map((s) => s.name)).toEqual([
    'Water distribution',
    'Water transmission',
    'Other water mains',
    'Storm drains',
    'Sanitary sewers',
  ])
  expect(panel.series.map((s) => s.points.reduce((n, p) => n + (p.y ?? 0), 0))).toEqual([2989, 198, 4, 6617, 2938])
})

it('keeps local water dashed and trunk water solid on screen and on white report paper', () => {
  const plot = years({ installed: 2025 })
  const trace = (name: string) => plot.findByProps({ 'data-layer': name }).findByType('path').props
  expect(trace('Water distribution').strokeDasharray).toBe('5 3')
  expect(trace('Water transmission').strokeDasharray).toBeUndefined()
  const { panel, svg } = report()
  const lines = svg.match(/<polyline\b[^>]*>/g) ?? []
  for (const series of panel.series) {
    const ink = series.color!
    expect(paletteContrast(ink, '#ffffff')).toBeGreaterThanOrEqual(3)
    const line = lines.find((tag) => tag.includes('stroke="' + ink + '"'))
    expect(line).toBeDefined()
    expect(line!.includes('stroke-dasharray')).toBe(series.name === 'Water distribution')
  }
})

it('shows the compact grey key only for undated sections in the visible, year-filtered networks', () => {
  const key = (view: View) => <CompactNetworkKey data={base} view={view} />
  const unknown = () => screen.root.findAllByType('span').find((el) => el.children[0] === 'No year')
  act(() => {
    screen = create(key(DEFAULT_VIEW))
  })
  expect(unknown()).toBeUndefined()
  const view = { ...DEFAULT_VIEW, installed: 1955 }
  act(() => screen.update(key(view)))
  expect(unknown()?.props.style.color).toBe(cssPictureColour(undatedMainColour))
  const shown = { ...view.shown, water: false, storm: false }
  act(() => screen.update(key({ ...view, installed: 2025, shown })))
  expect(unknown()).toBeUndefined()
})

it.each([
  [true, false, '1 undated in grey'],
  [false, true, '11 undated in grey'],
  [false, false, 'Visible mains all dated'],
] as const)('counts only the grey mains on enabled networks (water %s, storm %s)', (water, storm, text) => {
  years({ installed: 2025, shown: { ...DEFAULT_VIEW.shown, water, storm } })
  const note = screen.root.findByProps({ className: 'city-year-note' })
  expect(note.findByType('p').children.join('')).toContain(text)
  expect(report().panel.series).toHaveLength(5)
})

it('counts current outlines by parcel year without implying separate construction dates', () => {
  const buildings = [1940, 2010, 2010, null].map((year, i) => ({ ...base.buildings[i], year }))
  years({ through: 2010 }, { ...base, buildings })
  const { panel, svg } = report()
  expect(svg).toContain('Through 2010 · 3 footprints')
  expect(svg).toContain('BC Assessment')
  expect(panel.series.flatMap((s) => s.points)).toContainEqual({ x: 2010, y: 2 })
})

it('writes one elevation per station to CSV even though the profile also shades the ground', async () => {
  const grid: Relief = corridorJson('city-8km/relief.json')
  const profile = sectionOf(grid, [grid.origin, toGeo([140, 0], grid.origin)])!
  mount(
    <ProfileDock
      profile={profile}
      sketch={IDLE_SKETCH}
      dispatch={vi.fn()}
      close={vi.fn()}
      cursor={null}
      onCursor={vi.fn()}
    />,
  )
  const { figure, panel, svg } = report()
  expect(svg).toContain('AWS Terrain Tiles')
  expect(panel.series.map((s) => s.name)).toEqual(['Elevation'])
  expect(panel.unit).toBe('Elevation (m)')
  const csv = await (await figureFile(figure, 'csv')).text()
  expect(csv.trim().split(/\r?\n/)).toHaveLength(profile.points.length + 1)
})

it.each([2000, 2024])('keeps the %i loss marker and licences with no invented observation for 2000', (year) => {
  const summary: Summary = corridorJson('resources/loss/canopy-loss.json')
  const onYear = vi.fn()
  const plot = mount(<LossHistory summary={summary} year={year} onYear={onYear} />)
  const { figure, panel, svg } = report()
  expect(figure.domain).toEqual([2000, 2025])
  expect(figure.markers?.[0]).toEqual({ value: year, label: plot.props['aria-valuetext'] })
  expect(svg).toContain(plot.props['aria-valuetext'])
  expect(svg).toContain('https://creativecommons.org/licenses/by/4.0/')
  expect(svg).toContain('Open Government Licence – Canada')
  expect(panel.unit).toBe('ha')
  expect(panel.series[0].points).toEqual(summary.lossHa.map((y, i) => ({ x: 2001 + i, y })))
  const press = (key: string) => act(() => plot.props.onKeyDown({ key, preventDefault: vi.fn() }))
  press('End')
  expect(onYear).not.toHaveBeenCalled()
  press('Enter')
  expect(onYear).toHaveBeenCalledWith(2025)
})

it.each(['', 'line-25-110-25-150'])(
  'exports paired and difference surveys for section "%s" with gaps intact',
  (focus) => {
    const data = checkedPair(
      corridorJson('tabletop/grids/milligan.json'),
      corridorJson('tabletop/surveys/milligan.json'),
    )
    const transect = pairedTransect(data, focus)!
    const survey = { data, transect, loading: false, failure: undefined, error: '', retry: vi.fn() }
    const setDifference = vi.fn()
    const section = (difference: boolean) => (
      <SurveyPanel
        survey={survey}
        drawing={false}
        focus={focus}
        cursor={vi.fn()}
        select={vi.fn()}
        difference={difference}
        setDifference={setDifference}
      />
    )
    mount(section(false))
    const heights = report()
    expect(heights.svg).toContain(surveySources.datum)
    expect(heights.svg).toContain(surveySources.older.contract)
    expect(heights.svg).toContain(surveySources.newer.contract)
    expect(heights.panel.series.map((s) => s.name)).toEqual(['2025', '2021'])
    act(() => screen.root.findByType(SegmentedControl).props.onChange('d'))
    expect(setDifference).toHaveBeenCalledWith(true)
    act(() => screen.update(section(true)))
    const { panel, svg } = report()
    expect(svg).toContain('Open Government Licence – British Columbia')
    expect(panel.unit).toBe('Difference (m)')
    expect(panel.domain?.[0]).toBe(-panel.domain![1])
    expect(panel.references?.[0]).toMatchObject({ value: 0, label: 'No change' })
    expect(panel.series.map((s) => s.name)).toEqual(['2025 minus 2021'])
    const [after, before] = heights.panel.series
    const delta = after.points.map(({ x, y }, i) => {
      const prior = before.points[i].y
      return { x, y: y === null || prior === null ? null : y - prior }
    })
    if (focus) expect(delta.some((p) => p.y === null)).toBe(true)
    expect(panel.series[0].points).toEqual(delta)
  },
)

it('draws the ground under a survey and the height flown over it as a report figure', () => {
  const samples: [number, number][] = Array.from({ length: 21 }, (_, i) => [i * 100, 600 + (i % 7) * 12])
  act(() => {
    screen = create(<GroundProfile run={{ samples, low: 600, high: 672 }} height={60} />)
  })
  const { svg } = report()
  expect(svg).toContain('Ground under the survey route')
  expect(svg).toContain('Elevation (m)')
  expect(svg).toContain('Flight, 60 m over the ground')
})
