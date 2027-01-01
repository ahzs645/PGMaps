import { act, create } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { StyledSelect } from '@/components/ui/form-field'
import { paletteContrast } from '@pgmaps/geo-toolkit/scales'
import { PointScene } from '@pgmaps/geo-toolkit/visualizations/react'
import { channelFor, MISSING } from '../attributes'
import type { Cloud } from '../cloud'
import { LICENSE, REVELSTOKE, SOURCE, type SurveyId } from '../overview/related/surveys'
import type { PlotTile } from '../tileMetrics'
import { VIEWS } from '../viewState'
import { boundsFor, compare, groupSize, highlightGroup, plotFrame, stepsFor } from './comparison'
import { MethodsView } from './MethodsView'

provideWindowTimers()

vi.mock('@pgmaps/geo-toolkit/visualizations/react', () => ({ PointScene: () => null }))
vi.mock('@pgmaps/geo-toolkit/ui/motion', () => ({ useReducedMotion: () => true }))

function sample(): Cloud {
  return {
    id: '1-19',
    label: 'Test plot',
    source: 'fixture',
    sourceCount: 5,
    origin: [250, 500],
    crs: 3157,
    size: 50,
    ids: new Uint32Array([800, 20, 12, 22, 42]),
    positions: new Float32Array([0, 0, -0.5, 0.2, 0, 1, 0.5, 0, 1.5, 0.7, 0, 1.5, 1, 0, 4]),
    heightRange: [-0.5, 4],
    elevation: new Float64Array([700.5, 702, 703, 704, 707]),
    models: [
      {
        id: 'a',
        label: 'First',
        instance: new Int32Array([-1, 0, 0, 0, 1]),
        semantic: new Uint8Array([0, 1, 1, 1, 1]),
        classes: ['Ground', 'Vegetation'],
      },
      {
        id: 'b',
        label: 'Second',
        instance: new Int32Array([-1, 0, 5, 5, -1]),
        semantic: new Uint8Array([0, 0, 1, 1, 1]),
        classes: ['Soil', 'Wood'],
      },
    ],
  }
}

function flight(id: SurveyId): Cloud {
  const cloud = sample()
  return {
    ...cloud,
    id,
    label: 'Revelstoke · ' + REVELSTOKE[id].stage,
    sourceCount: REVELSTOKE[id].count,
    size: 80,
    crs: 26911,
    rgb: new Uint8Array(15).fill(148),
    elevation: undefined,
    models: [
      {
        ...cloud.models[0],
        id: 'fm',
        label: 'ForestMamba',
        instance: new Int32Array([-1, 1, 1, 1, 2]),
        classes: ['Ground', 'Wood', 'Leaf'],
        species: new Uint8Array([255, 4, 4, 4, 5]),
        probability: new Float32Array([NaN, 0.5, 0.5, 0.5, 0.6]),
        score: new Float32Array([NaN, 0.95, 0.95, 0.95, 1.0011]),
      },
      {
        ...cloud.models[1],
        id: 'sat',
        label: 'SegmentAnyTree',
        instance: new Int32Array([-1, -1, 5, 5, 5]),
        classes: ['Non-vegetation', 'Vegetation'],
        species: new Uint8Array([255, 255, 7, 7, 7]),
        probability: new Float32Array([NaN, NaN, 0.2, 0.2, 0.2]),
      },
    ],
  }
}

describe('LiDAR method comparisons', () => {
  it('keeps predicted IDs stable across dates and models, including zero, absent IDs and missing predictions', () => {
    const before = flight('3792')
    const after = flight('3793')
    const [fm] = before.models
    const sat = after.models[1]
    const ids = Uint8Array.from({ length: 33 }, (_, i) => (i === 32 ? 255 : i))
    const all = channelFor(before, { ...fm, species: ids }, 'species').categories!
    expect(all.find((c) => c.id === -1)).toEqual({ id: -1, name: 'Unknown', color: MISSING })
    expect(new Set(all.map((c) => c.color)).size).toBe(all.length)
    for (const c of all) expect(paletteContrast(c.color, '#0e202e')).toBeGreaterThan(3)
    fm.species = Uint8Array.of(255, 0, 4, 14, 30)
    sat.species = Uint8Array.of(30, 14, 14, 14, 14)
    const a = compare(before, 'species', fm, before.models[1], 'surface').a
    const b = compare(after, 'species', sat, after.models[0], 'surface').a
    for (const layer of [a, b]) {
      for (const [row, id] of Array.from(layer.categoryIds!).entries()) {
        const entry = all.find((item) => item.id === id)!
        expect(layer.categories).toContainEqual(entry)
        const rgb = parseInt(entry.color.slice(1), 16)
        expect([...layer.geometry.colors.slice(row * 3, row * 3 + 3)]).toEqual([rgb >> 16, (rgb >> 8) & 255, rgb & 255])
      }
    }
  })

  it('preserves recorded scores over 1, distinguishes missing scores and keeps species probabilities separate', () => {
    const cloud = flight('3793')
    const [fm, sat] = cloud.models
    expect(stepsFor(cloud).map((s) => s.value)).toEqual(['height', 'classes', 'segments', 'species', 'structure'])
    const score = compare(cloud, 'score', fm, sat, 'surface')
    expect(score.a.read(4)).toBe('#2')
    expect(score.b.read(4)).toBe('1.001')
    expect(score.b.domain?.[1]).toBeGreaterThan(1)
    expect(score.b.read(0)).toBe('Unavailable')
    const species = compare(cloud, 'species', sat, fm, 'surface')
    expect(species.b.domain).toEqual([0, 1])
    expect(species.a.read(4)).toBe('ID 7')
    expect(species.b.read(4)).toBe('0.2')
    expect(species.explanation).toContain('DetailView')
    expect(species.explanation).not.toContain('European')
  })

  it.each(['3792', '3793'] as const)('credits the correct flight and its saved model outputs for %s', async (id) => {
    const cloud = flight(id)
    let renderer: ReturnType<typeof create>
    await act(async () => {
      renderer = create(<MethodsView cloud={cloud} onOpen={vi.fn()} />)
    })
    const root = renderer!.root
    const record = REVELSTOKE[id]
    const links = root.findAllByType('a').map((a) => a.props.href)
    expect(links).toEqual(expect.arrayContaining([record.url, SOURCE, LICENSE]))
    for (const method of ['forestmamba', 'sat', 'species_forestmamba', 'species_sat'])
      expect(links).toContain('https://3dtrees.earth/docs/methods/workflows/default/11#stage-' + method)
    const summary = root.findByType('summary').children.join('')
    expect(summary).toContain(record.date)
    expect(summary).toContain('5 sampled returns')
    const text = JSON.stringify(renderer!.toJSON())
    expect(text.includes('8 May 2025')).toBe(id === '3793')
    expect(text).not.toMatch(/CGVD2013|Nazko|core returns|BC 093G086/)
    expect(text).toContain('coarsest point level')
    expect(text).toContain('Recorded colour')
    await act(async () => renderer!.unmount())
  })

  it('swaps the two models together and follows one return through group, score and species comparisons', async () => {
    const cloud = flight('3792')
    let renderer: ReturnType<typeof create>
    await act(async () => {
      renderer = create(<MethodsView cloud={cloud} onOpen={vi.fn()} />)
    })
    const root = renderer!.root
    const scenes = () => root.findAllByType(PointScene).map((s) => s.props)
    const step = (name: string) => act(async () => root.findByProps({ 'data-tab-value': name }).props.onClick())
    const select = (name: string, value: string) =>
      act(async () => root.findByProps({ 'aria-label': name }).props.onChange({ target: { value } }))
    const status = () => root.findByProps({ role: 'status' }).children.join('')
    await act(async () => scenes()[0].onPick(4))
    await step('classes')
    await select('Model A', 'sat')
    expect(status()).toContain('A Vegetation · B Wood')
    await step('segments')
    expect(status()).toContain('A #5 · B #2')
    await select('Model B', 'sat')
    expect(status()).toContain('A #2 · B #5')
    await act(async () =>
      root
        .findAllByType('button')
        .find((b) => b.children.includes('ForestMamba score'))!
        .props.onClick(),
    )
    expect(status()).toContain('A #2 · B 1.001')
    expect(JSON.stringify(renderer!.toJSON())).not.toContain('shared returns')
    await step('species')
    expect(status()).toContain('A ID 5 · B 0.6')
    const legend = () => root.findByProps({ 'aria-label': 'Predicted species ID legend' })
    const current = () =>
      legend()
        .findByProps({ 'aria-current': true })
        .children.find((child) => typeof child === 'string')
    expect(current()).toBe('ID 5')
    await select('Species model', 'sat')
    expect(status()).toContain('A ID 7 · B 0.2')
    expect(current()).toBe('ID 7')
    expect(scenes().map((scene) => scene.selected)).toEqual([4, 4])
    await act(async () => scenes()[1].onPick(0))
    expect(current()).toBe('Unknown')
    await act(async () => scenes()[0].onPick(null))
    expect(legend().findAllByProps({ 'aria-current': true })).toHaveLength(0)
    await act(async () => renderer!.unmount())
  })

  it('offers only usable outputs when scores are missing or a model has no semantic classes', async () => {
    const cloud = flight('3792')
    cloud.models[0].score!.fill(NaN)
    cloud.models.push({ id: 'extra', label: 'Extra groups', instance: new Int32Array(5).fill(11) })
    let renderer: ReturnType<typeof create>
    await act(async () => {
      renderer = create(<MethodsView cloud={cloud} onOpen={vi.fn()} />)
    })
    const root = renderer!.root
    const step = (name: string) => act(async () => root.findByProps({ 'data-tab-value': name }).props.onClick())
    await step('segments')
    expect(root.findAllByProps({ 'aria-label': 'Segment comparison' })).toHaveLength(0)
    await act(async () => root.findByProps({ 'aria-label': 'Model A' }).props.onChange({ target: { value: 'extra' } }))
    await step('classes')
    expect(root.findAllByType(StyledSelect).map((s) => s.props.value)).toEqual(['fm', 'sat'])
    await step('segments')
    expect(root.findAllByType(StyledSelect).map((s) => s.props.value)).toEqual(['extra', 'sat'])
    await act(async () => renderer!.unmount())
  })

  it('preserves row identity and absolute readouts when rebasing the source elevation for rendering', () => {
    const cloud = sample()
    expect(stepsFor(cloud).map((s) => s.value)).toEqual(['height', 'classes', 'segments', 'structure'])
    const [first, second] = cloud.models
    const { a, b } = compare(cloud, 'height', first, second, 'surface')
    expect(a.geometry.positions[2]).toBe(0)
    expect(a.geometry.positions[14]).toBe(6.5)
    expect(a.read(0)).toBe('700.5 m')
    expect(b.geometry.positions).toBe(cloud.positions)
    expect(b.geometry.positions[2]).toBe(-0.5)
    expect(a.rowForIndex(2)).toBe(b.indexForRow(2))
    const classes = compare(cloud, 'classes', first, second, 'surface')
    expect([classes.a.read(2), classes.b.read(2)]).toEqual(['Vegetation', 'Wood'])
  })

  it('counts overlap by shared returns, including group zero and excluding unassigned rows', () => {
    const cloud = sample()
    const [first, second] = cloud.models
    const { a } = compare(cloud, 'segments', first, second, 'surface')
    expect(a.note).toContain('2 groups')
    expect(a.read(1)).toBe('#0')
    expect(groupSize(first, second, 2)).toEqual({ left: 3, right: 2, shared: 2 })
    expect(groupSize(first, second, 0)).toEqual({ left: 0, right: 0, shared: 0 })
    const focus = highlightGroup(a, first, 2)
    expect(focus.geometry.positions).toBe(a.geometry.positions)
    expect(focus.geometry.colors).not.toBe(a.geometry.colors)
    expect(focus.geometry.colors[3]).toEqual(focus.geometry.colors[6])
    expect(focus.geometry.colors[3]).not.toEqual(focus.geometry.colors[0])
  })

  it('links each occupied cell to a real peak, keeps the first equal peak and applies the voxel floor only in 3D', () => {
    const cloud = sample()
    const [first, second] = cloud.models
    const surface = compare(cloud, 'structure', first, second, 'surface')
    expect(surface.b.indexForRow(0)).toBe(0)
    expect(surface.b.rowForIndex(0)).toBe(2)
    expect(surface.b.read(1)).toBe('4 returns · max 1.5 m')
    expect(surface.b.rowForIndex(1)).toBe(4)
    expect(surface.b.domain).toEqual(surface.a.domain)
    expect(surface.links).toEqual(['surface'])
    const voxels = compare(cloud, 'structure', first, second, 'voxels')
    expect(voxels.b.domain).toEqual([1, 3])
    expect(voxels.b.title).toContain('log scale')
    expect(voxels.b.indexForRow(0)).toBeNull()
    expect(voxels.b.rowForIndex(0)).toBe(2)
    expect(voxels.b.read(1)).toBe('3 returns · max 1.5 m')
    const [points, cubes] = boundsFor(plotFrame(cloud), voxels)
    expect(points[5] - points[2]).toBe(cubes[5] - cubes[2] + 1)
  })

  it('keeps the tile grid in plot coordinates and distinguishes species codes from missing predictions', () => {
    const cloud = sample()
    cloud.elevation = undefined
    cloud.rgb = new Uint8Array(15).fill(24)
    cloud.detailTile = 1
    const tile = { tile_xmin: 270, tile_ymin: 560 } as PlotTile
    cloud.tiles = [{ fm: tile, sat: tile }]
    const [first, second] = cloud.models
    first.species = new Uint8Array([255, 0, 1, 2, 1])
    first.probability = new Float32Array([NaN, 0, 0.2, 0.5, 1])
    expect(stepsFor(cloud).map((s) => s.value)).toContain('species')
    expect(compare(cloud, 'height', first, second, 'surface').a.geometry.colors).toBe(cloud.rgb)
    const { a, b } = compare(cloud, 'species', first, second, 'surface')
    expect([a.read(0), b.read(0)]).toEqual(['Unknown', 'Unavailable'])
    expect([a.read(1), b.read(1)]).toEqual(['ID 0', '0'])
    const frame = plotFrame(cloud)
    expect(frame).toMatchObject({ x: 20, y: 60, side: 20 })
    const xs = frame.lines.positions.filter((_, index) => index % 3 === 0)
    const ys = frame.lines.positions.filter((_, index) => index % 3 === 1)
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([20, 40, 60, 80])
    expect(compare(cloud, 'structure', first, second, 'surface').links).toContain('tiles')
  })

  it('moves both cameras, links picks across steps, opens the active analysis, and resets on plot changes', async () => {
    const cloud = sample()
    const open = vi.fn()
    let renderer: ReturnType<typeof create>
    await act(async () => {
      renderer = create(<MethodsView cloud={cloud} onOpen={open} />)
    })
    const root = renderer!.root
    const scenes = () => root.findAllByType(PointScene).map((s) => s.props)
    const step = (name: string) => act(async () => root.findByProps({ 'data-tab-value': name }).props.onClick())
    const click = (text: string) =>
      act(async () =>
        root
          .findAllByType('button')
          .find((b) => b.children.includes(text))!
          .props.onClick(),
      )
    expect(scenes()).toHaveLength(2)
    expect(root.findAllByProps({ 'aria-pressed': false })).toHaveLength(0)
    const heights = scenes()[1].colors
    await click('Cut a section')
    expect(open).toHaveBeenLastCalledWith('section')
    await act(async () => scenes()[1].onCameraChange(VIEWS.Top))
    expect(scenes()[0].camera).toEqual(VIEWS.Top)
    await step('structure')
    expect(scenes()[0].colors).toBe(heights)
    const surface = scenes()[1].positions
    await click('Voxels')
    const cubes = scenes()[1].positions
    expect(cubes).not.toBe(surface)
    await click('Surface')
    expect(scenes()[1].positions).toBe(surface)
    await act(async () => scenes()[1].onPick(0))
    expect(scenes().map((s) => s.selected)).toEqual([2, 0])
    await click('Explore surface')
    expect(open).toHaveBeenLastCalledWith('surface')
    await step('segments')
    expect(scenes().map((s) => s.selected)).toEqual([2, 2])
    await click('Show all groups')
    await click('Inspect points')
    expect(open).toHaveBeenLastCalledWith('points', 2)
    await click('Cut a section')
    expect(open).toHaveBeenLastCalledWith('section', 2)
    await step('structure')
    await click('Voxels')
    expect(scenes()[1].positions).toBe(cubes)
    await act(async () => scenes()[0].onPick(0))
    await step('height')
    await click('Cut a section')
    expect(open).toHaveBeenLastCalledWith('section', 0)
    await act(async () => renderer!.update(<MethodsView cloud={{ ...cloud, id: 'other' }} onOpen={open} />))
    expect(scenes().map((s) => s.selected)).toEqual([null, null])
    expect(scenes()[1].colors).not.toBe(heights)
    await act(async () => renderer!.unmount())
  })
})
