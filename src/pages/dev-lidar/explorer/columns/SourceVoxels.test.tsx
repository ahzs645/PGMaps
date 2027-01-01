import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, it, expect, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { PointScene, type PointSceneProps } from '@pgmaps/geo-toolkit/visualizations/react'
import type { Cloud } from '../cloud'
import type { PanelSession } from '../panelSession'
import { HOME } from '../viewState'
import { hydrateSourceVoxels } from './sourceGrid'
import { SourceVoxels } from './SourceVoxels'
import { sourcePng } from './sourceExport'
import { sourceScale } from './sourceScale'
import { readSourceSettings, sourceCode } from './sourceSettings'

provideWindowTimers()

vi.mock('@pgmaps/geo-toolkit/visualizations/react', () => ({ PointScene: () => null, SizedChart: () => null }))

const cloud = {
  id: '3792',
  label: 'Example',
  source: 'example',
  crs: 26911,
  voxels: hydrateSourceVoxels(
    {
      metric: 'point_count',
      voxel_size_m: [0.5, 0.5, 0.5],
      grid: { width: 2, height: 1, transform: [400000, 0.5, 0, 5700000, 0, -0.5] },
      band_count: 3,
      height_reference: 'metres above DTM',
      domain_cells: { valid: 2, excluded: 0, invalid_dtm: 0 },
      point_accounting: {
        read: 34,
        nonfinite: 0,
        excluded_domain: 0,
        invalid_dtm: 0,
        negative_height: 1,
        included: 33,
      },
      occupied_voxels: 4,
      nodata: 4294967295,
      validity_mask: { '1': 'valid' },
      noise_mask_applied_to_counts: false,
    },
    [0, 1, 1, 5, 4, 20, 5, 7],
  ),
} as Cloud

describe('published voxel controls', () => {
  it('keeps the selected source cell and positions while enabling registered RGB, white and off', () => {
    const width = 159
    const registered: Cloud = {
      ...cloud,
      origin: [400000, 5699920],
      size: 80,
      xy: new Float64Array([0.25, 79.75, 0.75, 79.75]),
      rgb: new Uint8Array([10, 20, 30, 60, 70, 80]),
      positions: new Float32Array([0.25, 79.75, 0.1, 0.75, 79.75, 1.25]),
      rasters: {
        dtm: {
          dataset: 3792,
          crs: 'EPSG:26911',
          schema: 'revelstoke-raster-v1',
          resolution: 1,
          noData: -9999,
          west: 400000,
          north: 5700000,
          width: 80,
          height: 80,
          values: Array(6400).fill(0),
        },
      },
      voxels: hydrateSourceVoxels(
        {
          ...cloud.voxels!.summary,
          grid: { ...cloud.voxels!.summary.grid, width, height: width },
          domain_cells: { valid: width * width, excluded: 0, invalid_dtm: 0 },
        },
        [0, 1, 1, 5, width * width * 2, 20, width * width * 2 + 1, 7],
      ),
    }
    const session: PanelSession = { initialHash: '#plot=3792&panel=counts' }
    let view!: ReactTestRenderer
    act(() => {
      view = create(<SourceVoxels cloud={registered} onSample={vi.fn()} session={session} />)
    })
    const scene = () => view.root.findByType(PointScene).props as PointSceneProps
    const click = (name: string) =>
      act(() =>
        view.root
          .findAllByType('button')
          .find((b) => b.children.some((c) => typeof c === 'string' && c.trim() === name))!
          .props.onClick(),
      )
    try {
      const positions = scene().positions
      expect(session.code).toBe('')
      expect(scene().overlayPoints).toBeUndefined()
      act(() => scene().onPick!(3))
      click('RGB')
      expect(scene().overlayPoints?.pickIndices).toEqual(new Int32Array([0, 3]))
      expect(scene().overlayPoints?.colors).toEqual(registered.rgb)
      expect(scene().voxelSize).toBe(0.3)
      expect(scene().positions).toBe(positions)
      expect(scene().selected).toBe(3)
      const geometry = scene().overlayPoints
      click('Centres')
      expect(scene().voxelSize).toBeUndefined()
      expect(scene().positions).toBe(positions)
      expect(scene().overlayPoints).toBe(geometry)
      expect(scene().selected).toBe(3)
      expect(session.code).toBe('&svmode=centres&svoverlay=rgb&svcell=' + (width * width * 2 + 1))
      expect(sourceCode(registered, session.code!)).toBe(session.code)
      expect(sourceCode({ ...registered, rgb: undefined }, '&svoverlay=rgb')).toBe('')
      expect(sourceCode({ ...registered, rgb: undefined }, '&svoverlay=white')).toBe('&svoverlay=white')
      click('Cubes')
      expect(scene().voxelSize).toBe(0.3)
      expect(scene().pointSize).toBeLessThan(2)
      act(() => scene().onCameraChange({ ...scene().camera, zoom: 4 }))
      expect(scene().pointSize).toBeGreaterThan(2)
      click('White')
      expect(scene().overlayPoints?.colors).toEqual(new Uint8Array(6).fill(255))
      act(() => view.unmount())
      act(() => {
        view = create(<SourceVoxels cloud={registered} onSample={vi.fn()} session={{ initialHash: session.code! }} />)
      })
      expect(scene().selected).toBe(3)
      expect(scene().overlayPoints?.colors).toEqual(new Uint8Array(6).fill(255))
      click('Slice at this height')
      expect(scene().overlayPoints?.pickIndices).toEqual(new Int32Array([1]))
      click('Off')
      expect(scene().voxelSize).toBe(0.5)
      expect(scene().overlayPoints).toBeUndefined()
      expect(scene().pointSize).toBeUndefined()
    } finally {
      act(() => view.unmount())
    }
  })
  it('restores filtered source settings from a code and keeps the latest state when returning to this panel', () => {
    const code =
      '&svmode=centres&svcounts=7%2C20&svheight=1%2C1&svpalette=Viridis&svreverse=1&svshading=log10&svlimits=custom&svcustom=1%2C12&svcamera=0%2C90%2C2%2C4%2C-7&svcell=5'
    const session: PanelSession = { initialHash: '#plot=3792&panel=counts' + code }
    let view!: ReactTestRenderer
    const mount = () =>
      act(() => {
        view = create(<SourceVoxels cloud={cloud} onSample={vi.fn()} session={session} />)
      })
    const scene = () => view.root.findByType(PointScene).props as PointSceneProps
    const click = (name: string) =>
      act(() =>
        view.root
          .findAllByType('button')
          .find((b) => b.children.some((c) => typeof c === 'string' && c.trim() === name))!
          .props.onClick(),
      )
    mount()
    try {
      expect(sourceCode(cloud, session.initialHash)).toBe(code)
      expect(session.code).toBe(code)
      expect(scene().positions.length).toBe(6)
      expect(scene().selected).toBe(1)
      expect(scene().camera).toEqual({ azimuth: 0, elevation: 90, zoom: 2, panX: 4, panY: -7 })
      expect(scene().voxelSize).toBeUndefined()
      const originalColors = scene().colors
      const camera = { ...scene().camera, azimuth: 12.34567891 }
      act(() => scene().onCameraChange(camera))
      act(() => scene().onPick!(0))
      click('Cubes')
      click('Full')
      const current = session.code!
      expect(current).toContain('&svcell=4')
      expect(current).not.toContain('svcustom')
      expect(current).not.toContain('svmode')
      expect(sourceCode(cloud, current)).toBe(current)
      act(() => view.unmount())
      mount()
      expect(session.code).toBe(current)
      expect(scene().camera).toEqual(camera)
      expect(scene().selected).toBe(0)
      expect(scene().positions.length).toBe(6)
      expect(scene().voxelSize).toBe(0.5)
      click('Custom')
      expect(scene().colors).toEqual(originalColors)
      expect(session.code).toContain('&svcustom=1%2C12')
      click('Clear filters')
      expect(scene().selected).toBeNull()
      expect(scene().positions.length).toBe(12)
      expect(session.code).not.toMatch(/sv(cell|height|counts)=/)
    } finally {
      act(() => view.unmount())
    }
  })
  it('rejects unrecognised settings, unavailable samples, invalid numbers and hidden or missing cells', () => {
    for (const bad of [
      'svpalette=__proto__',
      'svpalette=Blue',
      'svpalette=Viridis&svpalette=Forest',
      'svoverlay=rgb',
      'svoverlay=white',
      'svcounts=1.2,3',
      'svcounts=1,21',
      'svcounts=7,3',
      'svcounts=,3',
      'svheight=-0.5,1',
      'svheight=0,1.5',
      'svheight=0,0.1',
      'svheight=1,0',
      'svreverse=true',
      'svmode=points',
      'svlimits=unknown',
      'svcustom=1,2',
      'svshading=log',
      'svcamera=0,91,1,0,0',
      'svcamera=181,0,1,0,0',
      'svcamera=0,0,31,0,0',
      'svcamera=0,0,1,Infinity,0',
      'svcamera=0,0,1,0,10001',
      'svcamera=0,0,1,,0',
      'svcamera=1e9,0,1,0,0',
      'svcamera=0,0,0.01,0,0',
      'svcell=2',
      'svcell=-1',
      'svcell=4294967296',
      'svcell=4.0',
      'svurl=https://invalid.example/private',
      'svmode=centres&x=' + 'x'.repeat(2000),
    ])
      expect(sourceCode(cloud, '#' + bad), bad).toBe('')
    expect(sourceCode(cloud, '#svheight=0,0&svcell=4')).toBe('&svheight=0%2C0')
    expect(sourceCode(cloud, '#svcounts=7,20&svcell=0')).toBe('&svcounts=7%2C20')
    expect(sourceCode(cloud, '#svcell=0&find=1&name=ignored')).toBe('&svcell=0')
    expect(sourceCode(cloud, '#plot=3793&panel=counts&svmode=centres&svcell=0')).toBe('')
    expect(sourceCode(cloud, '#plot=3792&panel=rasters&svmode=centres')).toBe('')
    expect(sourceCode(cloud, '#plot=3792&plot=3792&svmode=centres')).toBe('')
    expect(sourceCode(cloud, 'https://example.invalid/?plot=3792&svmode=centres')).toBe('')
    expect(sourceCode({ ...cloud, detailTile: 2 }, '#svmode=centres')).toBe('')
    expect(sourceCode({ ...cloud, local: { potree: true } } as Cloud, '#svmode=centres')).toBe('')
    expect(readSourceSettings(cloud, '').camera).toEqual(HOME)
    expect(sourceCode({ ...cloud, voxels: undefined }, '#svmode=centres')).toBe('')
    for (const id of ['3793', 'nazko']) {
      const survey = { ...cloud, id }
      expect(sourceCode(survey, '#panel=counts')).toBe('')
      expect(readSourceSettings(survey, '')).toMatchObject({ shading: 'log10', mode: 'central' })
      expect(sourceCode(survey, '#svshading=linear&svlimits=percentile')).toBe('&svshading=linear&svlimits=percentile')
    }
  })
  it('labels the sample separately in an annotated source PNG', async () => {
    const note = 'RGB sample · 2 dots at visible cells · cubes drawn at 60% size · source counts only'
    const text = vi.fn()
    const ctx = {
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      fillText: text,
      createLinearGradient: () => ({ addColorStop: vi.fn() }),
    }
    const canvas = { height: 0, getContext: () => ctx, toBlob: (send: (blob: Blob) => void) => send(new Blob()) }
    vi.stubGlobal('createImageBitmap', async () => ({ width: 420, height: 300, close: vi.fn() }))
    vi.stubGlobal('document', { createElement: () => canvas })
    try {
      await sourcePng(
        new Blob(),
        cloud,
        sourceScale([1, 20], 'Forest', false, 'linear', 'full'),
        '4 source voxels',
        '0–1.5 m',
        note,
      )
      expect(text.mock.calls.map(([s]) => s)).toEqual(
        expect.arrayContaining(['4 source voxels', '1–20 points per voxel · Linear · Full', note]),
      )
      expect(canvas.height).toBe(466)
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it('starts the post-thinning survey in log10 and keeps the picked source voxel across scale changes', () => {
    let view!: ReactTestRenderer
    act(() => {
      view = create(<SourceVoxels cloud={{ ...cloud, id: '3793' }} onSample={vi.fn()} />)
    })
    const scene = () => view.root.findByType(PointScene).props as PointSceneProps
    const button = (name: string) =>
      view.root.findAllByType('button').find((b) => b.children.some((c) => typeof c === 'string' && c.trim() === name))!
    try {
      expect(button('Log₁₀').props['aria-pressed']).toBe(true)
      expect(button('5th–95th').props['aria-pressed']).toBe(true)
      act(() => scene().onPick!(1))
      const colors = scene().colors.slice()
      act(() => button('Linear').props.onClick())
      expect(scene().colors).not.toEqual(colors)
      expect(scene().selected).toBe(1)
      act(() => button('1st–95th').props.onClick())
      expect(scene().selected).toBe(1)
      expect(scene().positions.length).toBe(12)
    } finally {
      act(() => view.unmount())
    }
  })
  it('steps across occupied bands, slices at the selected height, restores all heights and opens sample mode', () => {
    let view!: ReactTestRenderer
    const sample = vi.fn()
    act(() => {
      view = create(<SourceVoxels cloud={cloud} onSample={sample} />)
    })
    const scene = () => view.root.findByType(PointScene).props as PointSceneProps
    const click = (name: string) =>
      act(() =>
        view.root
          .findAllByType('button')
          .find(
            (b) => b.props['aria-label'] === name || b.children.some((x) => typeof x === 'string' && x.trim() === name),
          )!
          .props.onClick(),
      )
    try {
      expect(scene().positions.length).toBe(12)
      expect(scene().overlayPoints).toBeUndefined()
      expect(JSON.stringify(view.toJSON())).toContain('matching 1 m terrain grid')
      click('Inspect peak')
      expect(scene().selected).toBe(2)
      click('Lower visible band')
      expect(scene().selected).toBe(0)
      click('Higher visible band')
      expect(scene().selected).toBe(2)
      click('Slice at this height')
      expect(scene().positions.length).toBe(6)
      expect(scene().camera.elevation).toBe(90)
      expect(scene().selected).toBeNull()
      act(() => scene().onPick!(1))
      click('Show all heights')
      expect(scene().positions.length).toBe(12)
      click('Sample grid')
      expect(sample).toHaveBeenCalledOnce()
    } finally {
      act(() => view.unmount())
    }
  })
})
