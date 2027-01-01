import type { ReactNode } from 'react'
import { act, create } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { PointScene } from '@pgmaps/geo-toolkit/visualizations/react'
import type { Cloud } from '../../cloud'
import type { PanelSession } from '../../panelSession'
import { hydrateSourceVoxels } from '../../columns/sourceGrid'
import { VIEWS } from '../../viewState'
import { DatesView } from './DatesView'
import * as dateData from './dateData'
import * as dateRasters from './dateRasters'
import * as dateVoxels from './dateVoxels'
import { prepareDates } from './dateData'
import { profileLevel, profileLimit, voxelProfiles } from './dateVoxels'
import { VoxelProfiles } from './VoxelProfiles'

provideWindowTimers()

vi.mock('@pgmaps/geo-toolkit/visualizations/react', () => ({
  PointScene: () => null,
  ChartViewport: ({ children }: { children: (n: number) => ReactNode }) => children(450),
  SizedChart: ({ children }: { children: (n: number) => ReactNode }) => children(580),
}))

function sample(id: '3792' | '3793', x = 402050): Cloud {
  const pre = id === '3792'
  const included = pre ? 100 : 200
  const voxels = hydrateSourceVoxels(
    {
      metric: 'point_count',
      height_reference: 'metres above DTM',
      voxel_size_m: [0.5, 0.5, 0.5],
      grid: { width: 2, height: 2, transform: [x, 0.5, 0, 5693622, 0, -0.5] },
      band_count: pre ? 4 : 3,
      occupied_voxels: 4,
      domain_cells: { valid: 4, excluded: 0, invalid_dtm: 0 },
      point_accounting: {
        read: included + 10,
        included,
        excluded_domain: 4,
        invalid_dtm: 1,
        negative_height: 3,
        nonfinite: 2,
      },
      nodata: 4294967295,
      validity_mask: {},
      noise_mask_applied_to_counts: false,
    },
    pre ? [0, 64, 1, 11, 8, 20, 12, 5] : [0, 30, 1, 10, 5, 100, 10, 60],
  )
  return {
    id,
    label: 'fixture',
    source: 'fixture',
    sourceCount: included + 10,
    origin: [402050, 5693542],
    crs: 26911,
    size: 80,
    ids: Uint32Array.of(4),
    positions: Float32Array.of(1, 1, 0),
    heightRange: [0, 0],
    models: [],
    voxels,
  }
}
const pre = sample('3792'),
  post = sample('3793')
const pair = prepareDates(post, pre)
const data = voxelProfiles(pair)!

describe('Full processing runs by height above the terrain model', () => {
  it('restores choices in memory, gives fresh Finder requests precedence and shares only the visible product', async () => {
    const session: PanelSession = { initialHash: '#plot=3792&panel=dates&product=profiles' }
    const before = { ...pre, rgb: Uint8Array.of(20, 50, 110) }
    const after = { ...post, rgb: Uint8Array.of(80, 10, 90) }
    let renderer!: ReturnType<typeof create>
    const enter = async (request: number, initial: 'profiles' | 'surveys' = 'profiles') => {
      await act(async () => renderer?.unmount())
      await act(async () => {
        renderer = create(
          <DatesView cloud={before} other={after} initial={initial} request={request} session={session} />,
        )
      })
    }
    const field = (label: string) => renderer.root.findByProps({ 'aria-label': label })
    const select = (label: string, value: string) => act(async () => field(label).props.onChange({ target: { value } }))
    const button = (label: string) => renderer.root.findAllByType('button').find((b) => b.children.includes(label))!
    const scenes = () => renderer.root.findAllByType(PointScene)
    const camera = { ...VIEWS.Top, zoom: 2.5, panX: 5 }
    await enter(3)
    expect(session.code).toBe('&product=profiles')
    await select('Voxel profile measure', 'share')
    await select('Selected voxel height band', '2')
    await act(async () => button('Hide lowest band').props.onClick())
    await act(async () => button('Surveys').props.onClick())
    await act(async () => scenes()[1].props.onCameraChange(camera))
    await select('Shared point colours', 'RGB')
    await act(async () => field('Eye-dome lighting').props.onClick())
    await select('Height band width', '1')
    await select('Show a height band in both scenes', '0')
    expect(session.code).toBe('&product=surveys')
    await enter(3)
    expect(scenes().map((s) => s.props.camera)).toEqual([camera, camera])
    expect(scenes()[0].props.eyeDomeLighting).toBe(true)
    expect(field('Shared point colours').props.value).toBe('RGB')
    expect(field('Height band width').props.value).toBe(1)
    expect(field('Show a height band in both scenes').props.value).toBe(0)
    await enter(4)
    expect(scenes()).toHaveLength(0)
    expect(field('Voxel profile measure').props.value).toBe('share')
    expect(field('Selected voxel height band').props.value).toBe(2)
    expect(button('Hide lowest band').props['aria-pressed']).toBe(true)
    expect(session.code).toBe('&product=profiles')
    expect(JSON.stringify(session.local)).not.toMatch(/positions|counts|voxels|sourceCount|geometry/)
    await enter(4, 'surveys')
    expect(scenes()).toHaveLength(2)
    expect(session.code).toBe('&product=surveys')
    await act(async () => renderer.unmount())
  })
  it('switches a repeated Finder request after a tab change without repeating point or voxel calculations', async () => {
    const prepare = vi.spyOn(dateData, 'preparePoints')
    const heights = vi.spyOn(dateData, 'heightBands')
    const profiles = vi.spyOn(dateVoxels, 'voxelProfiles')
    const rasters = vi.spyOn(dateRasters, 'matchDateRasters')
    const source = { ...pre, rasters: {} }
    const other = { ...post, rasters: {} }
    const show = (request: number, initial: 'profiles' | 'surveys' = 'profiles') => (
      <DatesView cloud={source} other={other} initial={initial} request={request} />
    )
    let renderer!: ReturnType<typeof create>
    try {
      await act(async () => {
        renderer = create(show(1))
      })
      const root = renderer.root
      const scenes = () => root.findAllByType(PointScene)
      const switchTo = (name: string) =>
        act(async () =>
          root
            .findAllByType('button')
            .find((b) => b.children.includes(name))!
            .props.onClick(),
        )
      expect(root.findByType(VoxelProfiles)).toBeTruthy()
      expect(profiles).toHaveBeenCalledOnce()
      expect(prepare).not.toHaveBeenCalled()
      expect(heights).not.toHaveBeenCalled()
      await switchTo('Surveys')
      await act(async () => scenes()[0].props.onCameraChange(VIEWS.Top))
      await act(async () => renderer.update(show(1)))
      expect(scenes()).toHaveLength(2)
      await act(async () => renderer.update(show(2)))
      expect(scenes()).toHaveLength(0)
      expect(root.findByType(VoxelProfiles)).toBeTruthy()
      await act(async () => renderer.update(show(2, 'surveys')))
      expect(scenes()[0].props.camera).toEqual(VIEWS.Top)
      await act(async () => scenes()[0].props.onPick(0))
      await act(async () => renderer.update(show(3, 'surveys')))
      expect(scenes()[0].props.selected).toBe(0)
      expect(prepare).toHaveBeenCalledOnce()
      expect(heights).toHaveBeenCalledOnce()
      expect(profiles).toHaveBeenCalledOnce()
      expect(rasters).not.toHaveBeenCalled()
    } finally {
      await act(async () => renderer?.unmount())
      vi.restoreAllMocks()
    }
  })
  it('explains a missing or incompatible requested product and marks Surveys as active', async () => {
    const session: PanelSession = { initialHash: '' }
    const show = (other: Cloud) => <DatesView cloud={pre} other={other} initial="profiles" session={session} />
    let renderer!: ReturnType<typeof create>
    await act(async () => {
      renderer = create(show({ ...post, voxels: undefined }))
    })
    const root = renderer.root
    expect(root.findAllByType(PointScene)).toHaveLength(2)
    expect(session.code).toBe('&product=surveys')
    expect(JSON.stringify(renderer.toJSON())).toContain('requested comparison is unavailable')
    await act(async () =>
      renderer.update(
        <DatesView cloud={pre} other={sample('3793', 402051)} initial="profiles" session={session} request={1} />,
      ),
    )
    expect(JSON.stringify(renderer.toJSON())).toContain('different positions')
    expect(root.findAllByType('button').find((b) => b.children.includes('Surveys'))!.props['aria-pressed']).toBe(true)
    await act(async () => renderer.unmount())
  })
  it('counts sparse occupied addresses, sums returns and uses the included total of each flight', () => {
    expect(data.length).toBe(4)
    const [before, after] = data.sides
    expect(before.bands[0]).toEqual({ cubes: 2, returns: 75, share: 75 })
    expect(after.bands[0]).toEqual({ cubes: 2, returns: 40, share: 20 })
    expect(before.bands[1]).toEqual({ cubes: 0, returns: 0, share: 0 })
    expect(after.bands[3]).toBeUndefined()
    for (const s of data.sides) {
      expect(s.bands.reduce((n, v) => n + v.cubes, 0)).toBe(s.summary.occupied_voxels)
      expect(s.bands.reduce((n, v) => n + v.returns, 0)).toBe(s.summary.point_accounting.included)
      expect(s.bands.reduce((n, v) => n + v.share, 0)).toBeCloseTo(100)
    }
    expect(profileLimit(data, 'share', 0)).toBe(75)
    expect(profileLimit(data, 'share', 1)).toBe(50)
    expect(profileLevel(1, 0, 61)).toBe(0)
    expect(profileLevel(1, 1, 61)).toBe(1)
    expect(profileLevel(0, 1, 61)).toBe(60)
    expect(profileLevel(0.5, 0, 61)).toBe(30)
  })
  it('disables missing, spatially mismatched or unaccounted counts', () => {
    expect(voxelProfiles(prepareDates(pre, { ...post, voxels: undefined }))).toBeNull()
    expect(() => voxelProfiles(prepareDates(pre, sample('3793', 402050.5)))).toThrow(/positions/)
    expect(() => voxelProfiles(prepareDates(pre, { ...post, sourceCount: 200 }))).toThrow(/incompatible/)
    const bad = sample('3793')
    bad.voxels!.counts[2]++
    expect(() => voxelProfiles(prepareDates(pre, bad))).toThrow(/total/)
  })
  it('reads all measures, keeps the full denominator when dropping the ground band, and never invents a missing comparison', async () => {
    let renderer: ReturnType<typeof create>
    await act(async () => {
      renderer = create(
        <VoxelProfiles pair={pair} data={data}>
          Comparison
        </VoxelProfiles>,
      )
    })
    const root = renderer!.root
    const byName = (label: string) => root.findByProps({ 'aria-label': label })
    const select = (key: string) =>
      act(async () => byName('Voxel profile measure').props.onChange({ target: { value: key } }))
    const slider = () => root.findByProps({ role: 'slider' }).props
    const press = (key: string) => act(async () => slider().onKeyDown({ key, preventDefault() {} }))
    expect(slider()['aria-valuetext']).toContain('Occupied cubes · 2024 2 · 2025 2')
    await select('returns')
    expect(slider()['aria-valuetext']).toContain('Returns · 2024 75 · 2025 40')
    await select('share')
    expect(slider()['aria-valuetext']).toContain('2024 75% · 2025 20%')
    await act(async () =>
      root
        .findAllByType('button')
        .find((b) => b.children.includes('Hide lowest band'))!
        .props.onClick(),
    )
    expect(slider()['aria-valuemin']).toBe(1)
    expect(slider()['aria-valuetext']).toContain('2024 0% · 2025 50%')
    await press('End')
    expect(slider()['aria-valuetext']).toContain('2024 5% · 2025 No band')
    expect(root.findAllByType('strong').some((b) => b.children.includes('Unavailable'))).toBe(true)
    await press('ArrowDown')
    expect(slider()['aria-valuetext']).toContain('2024 20% · 2025 30%')
    expect(root.findAllByType('strong').some((b) => b.children.includes('+10 pp'))).toBe(true)
    await act(async () => renderer!.unmount())
  })
})
