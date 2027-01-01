import type { ReactNode } from 'react'
import { act, create } from 'react-test-renderer'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { downloadText } from '@/lib/download'
import type { Cloud } from '../../cloud'
import { hydrateSourceVoxels } from '../../columns/sourceGrid'
import { sceneCsv } from '../../sceneExport'
import { TILE_METRICS, type PlotTile } from '../../tileMetrics'
import { useScene, type SceneController } from '../../useScene'
import { DownloadPanel } from './DownloadPanel'
import { sourceManifest } from './manifest'

vi.mock('@/components/ui/dialog-shell', () => ({ PanelDialog: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/lib/download', () => ({ downloadText: vi.fn() }))
vi.mock('../../TileMap', () => ({ TileMap: () => null }))

function sample(): Cloud {
  return {
    id: '3792',
    label: 'Synthetic pre-thinning survey',
    origin: [204532.5, 5938271.25],
    crs: 26911,
    size: 79,
    source: 'fixture',
    sourceCount: 24_348_492,
    ids: new Uint32Array([8, 6, 1, 3]),
    positions: new Float32Array([0, 0, -0.25, 0.2, 0.1, 0.25, 0.3, 0.3, 0.5, 1.5, 1.5, 2]),
    heightRange: [-0.25, 2],
    models: [
      {
        id: 'fm',
        label: 'ForestMamba',
        instance: new Int32Array([-1, 2, 3, 4]),
        score: new Float32Array([NaN, 0.45, 0.85, 0.93]),
      },
      { id: 'sat', label: 'SegmentAnyTree', instance: new Int32Array([-1, 1, 2, 2]) },
    ],
  }
}

function render(cloud: Cloud, hash = '', canCapture = true) {
  const download = vi.fn(),
    open = vi.fn(),
    onClose = vi.fn()
  function Example() {
    return (
      <DownloadPanel
        c={useScene(cloud, hash)}
        download={download}
        open={open}
        onClose={onClose}
        canCapture={canCapture}
      />
    )
  }
  let renderer!: ReturnType<typeof create>
  act(() => {
    renderer = create(<Example />)
  })
  onTestFinished(() => {
    act(() => renderer.unmount())
  })
  const { root } = renderer
  const c = root.findByType(DownloadPanel).props.c as SceneController
  const buttons = root.findAllByType('button')
  const control = (label: string) => buttons.find((b) => b.props['aria-label'] === label || b.children.includes(label))
  return { root, c, data: sourceManifest(c), download, open, onClose, control }
}

describe('LiDAR data and exports', () => {
  beforeEach(() => vi.clearAllMocks())

  it('exports exactly the matching returns despite a larger ghost context and identifies the active model', async () => {
    const ui = render(sample(), '#h=0,1&ghost=1')
    expect(ui.data.source).toMatchObject({ catalogue: { id: '3792' }, crs: 'EPSG:26911', returns: 24_348_492 })
    expect(ui.data.loaded).toMatchObject({ returns: 4, sample: true, activeModel: 'ForestMamba' })
    expect(ui.data.loaded.pointFields).toContain('Segment score')
    expect(ui.data.loaded.pointFields).not.toContain('Intensity')
    expect(ui.c.geometry?.indices.length).toBe(4)
    expect(ui.data.csv.records).toBe(2)
    expect((await sceneCsv(ui.c).text()).trim().split('\r\n')).toHaveLength(3)
    ui.control('Filtered returns · CSV')!.props.onClick()
    ui.control('Scene image · PNG')!.props.onClick()
    expect(ui.download.mock.calls).toEqual([['csv'], ['image']])
  })

  it.each(['surface', 'voxels'])(
    'reports only displayed %s cells and reconciles negative returns with the CSV',
    async (mode) => {
      const ui = render(sample(), '#view=' + mode + '&min=2')
      expect(ui.data.selection.matchingReturns).toBe(4)
      expect(ui.data.csv).toMatchObject({
        product: mode,
        records: 1,
        grid: { sizeM: 1, minimumReturns: 2, occupiedCells: 2, excludedReturns: mode === 'voxels' ? 1 : 0 },
      })
      expect((await sceneCsv(ui.c).text()).trim().split('\r\n')).toHaveLength(2)
      ui.control('Displayed cells · CSV')!.props.onClick()
      expect(ui.download).toHaveBeenCalledWith('csv')
      ui.control('Cross-section')!.props.onClick()
      expect(ui.onClose).toHaveBeenCalledOnce()
      expect(ui.open).toHaveBeenCalledWith('section')
    },
  )

  it('distinguishes the two acquisitions, links their common public DOI and preserves the separate Nazko source', () => {
    const ui = render({ ...sample(), id: '3793', sourceCount: 36_579_544 })
    expect(ui.data.source).toMatchObject({
      catalogue: { id: '3793' },
      date: '10 May 2025',
      dateNote: expect.stringContaining('8 May 2025'),
      sourceURL: 'https://doi.org/10.5281/zenodo.16413783',
    })
    const links = ui.root.findAllByType('a')
    expect(links.map((a) => a.props.href)).toEqual(
      expect.arrayContaining([
        'https://doi.org/10.5281/zenodo.16413783',
        'https://doi.org/10.5281/zenodo.16413742',
        ...[3792, 3793, 3794].map((id) => 'https://3dtrees.earth/datasets/' + id),
      ]),
    )
    expect(links.every((a) => a.props.rel.includes('noreferrer'))).toBe(true)
    expect(ui.control('All tile metrics · CSV')).toBeUndefined()
  })

  it('keeps names, attributes, private locations and arbitrary source strings out of the local manifest', () => {
    const cloud = sample()
    cloud.id = 'local'
    cloud.label = '/private/survey.laz'
    cloud.source = 'https://private.invalid/file?token=sensitive'
    cloud.local = {
      format: 7,
      normalized: false,
      withheld: 2,
      segments: false,
      originZ: 923.14159,
      derivedName: 'private extra',
    }
    cloud.extra = new Float64Array(4)
    cloud.models = [{ id: 'source', label: 'private label', instance: new Int32Array(4).fill(-1) }]
    cloud.sourceCount = 6
    const ui = render(cloud)
    expect(ui.control('Raster layers')).toBeUndefined()
    expect(ui.control('Processing steps')).toBeUndefined()
    ui.control('Source manifest · JSON')!.props.onClick()
    const [text, filename, mime] = vi.mocked(downloadText).mock.calls[0]
    expect(filename).toBe('lidar-manifest.json')
    expect(mime).toBe('application/json')
    expect(text).not.toMatch(/private|sensitive|204532|5938271|923\.14159|https?:|survey\.laz/)
    expect(JSON.parse(text)).toMatchObject({
      source: { heightBasis: 'relative to minimum non-withheld Z', withheld: 2 },
      loaded: { returns: 4, sample: false, models: [], activeModel: null },
    })
  })

  it('preserves a Potree local frame and raw-angle semantics without assigning an EPSG code', () => {
    const ui = render({
      ...sample(),
      id: 'local',
      crs: 0,
      local: {
        format: -1,
        normalized: false,
        withheld: 0,
        originZ: 890,
        segments: false,
        potree: true,
        rawScanAngle: true,
      },
      models: [{ id: 'source', label: 'Source', instance: new Int32Array(4).fill(-1) }],
      classificationFlags: new Uint8Array(4),
      userData: new Uint8Array(4),
      scanAngle: new Float32Array(4),
    })
    expect(ui.data.source).toMatchObject({
      format: 'Potree 2',
      crs: 'Local metric frame',
      heightBasis: 'relative to minimum non-withheld root Z',
    })
    expect(ui.data.loaded.pointFields).toEqual(
      expect.arrayContaining(['Raw scan angle', 'LAS user data', 'Classification flags']),
    )
    expect(ui.data.loaded.models).toEqual([])
  })

  it('distinguishes Potree models and limits withheld counts to the root', () => {
    const ui = render({
      ...sample(),
      id: 'local',
      local: {
        format: -1,
        normalized: true,
        withheld: 5,
        originZ: 0,
        segments: true,
        potree: true,
        potreeGroundId: -1,
      },
    })
    expect(ui.data.source).toMatchObject({ withheldInRoot: 5, heightBasis: 'terrain-normalized', potreeGroundId: -1 })
    expect(ui.data.source.withheld).toBeUndefined()
    expect(ui.data.loaded.models).toEqual(['ForestMamba', 'SegmentAnyTree'])
    expect(ui.data.loaded.activeModel).toBe('ForestMamba')
  })

  it.each([
    { id: 'nazko', record: '3794', crs: 3005, side: 5, source: '10.5281/zenodo.16413742' },
    { id: '3792', record: '3792', crs: 26911, side: 4, source: '10.5281/zenodo.16413783' },
    { id: '3793', record: '3793', crs: 26911, side: 4, source: '10.5281/zenodo.16413783' },
  ])(
    'exports the complete table with the correct recording and reference for $id',
    ({ id, record, side, crs, source }) => {
      const tiles = Array.from({ length: side * side }, (_, i) => {
        const x = i % side,
          y = Math.floor(i / side)
        const fm = {
          ...Object.fromEntries(TILE_METRICS.map((m) => [m.key, 0])),
          tile_id: i + 1,
          tile_xmin: 20 * x,
          tile_ymin: 20 * y,
          edge_tile: x === 0 || x === side - 1 || y === 0 || y === side - 1,
        } as PlotTile
        return { fm, sat: { ...fm, n_trees: 1 } }
      })
      const ui = render(
        { ...sample(), id, crs, source, tiles, detailTile: id === 'nazko' ? 7 : undefined },
        '#view=tiles',
      )
      expect(ui.data.source).toMatchObject({ catalogue: { id: record } })
      expect(ui.data.csv.product).toBe('points')
      expect(ui.data.tileTable).toMatchObject({ side, tiles: side * side, metrics: 27, rows: 2 * side * side })
      expect(ui.control('Scene image · PNG')).toBeUndefined()
      ui.control('All tile metrics · CSV')!.props.onClick()
      const [csv, filename] = vi.mocked(downloadText).mock.calls[0]
      expect(filename).toContain(id + '-' + side * side)
      expect(csv.trim().split('\r\n')).toHaveLength(1 + 2 * side * side)
      expect(csv).toContain('3Dtrees ' + record)
      expect(csv).toContain('EPSG:' + crs)
      expect(csv).toContain(source)
      expect(csv).toContain('SegmentAnyTree')
      expect(csv).toContain('ForestMamba')
    },
  )

  it('scopes the minimum Z and withheld counts to all loaded levels of a Potree selection', () => {
    const ui = render({
      ...sample(),
      id: 'local',
      local: {
        format: -1,
        normalized: false,
        originZ: 423,
        potree: true,
        potreeDepth: 2,
        withheld: 8,
        segments: true,
      },
    })
    expect(ui.data.source).toMatchObject({
      potreeDepth: 2,
      withheldInLevels: 8,
      heightBasis: 'relative to minimum non-withheld Z across loaded levels',
    })
    expect(ui.data.source.withheldInRoot).toBeUndefined()
    expect(ui.data.source.withheld).toBeUndefined()
  })

  it('keeps published voxel counts independent of sampled voxels and omits private transforms', () => {
    const voxels = hydrateSourceVoxels(
      {
        metric: 'point_count',
        voxel_size_m: [0.5, 0.5, 0.5],
        grid: { width: 1, height: 1, transform: [123456, 0.5, 0, 654321, 0, -0.5] },
        band_count: 2,
        height_reference: 'metres above DTM',
        domain_cells: { valid: 1, excluded: 0, invalid_dtm: 0 },
        point_accounting: {
          read: 101,
          nonfinite: 0,
          excluded_domain: 0,
          invalid_dtm: 0,
          negative_height: 1,
          included: 100,
        },
        occupied_voxels: 2,
        nodata: 4294967295,
        validity_mask: { '1': 'private' },
        noise_mask_applied_to_counts: false,
      },
      [0, 60, 1, 40],
    )
    const ui = render({ ...sample(), voxels }, '#view=voxels')
    expect(ui.data.loaded.sourceVoxels).toMatchObject({
      sizeM: 0.5,
      occupiedVoxels: 2,
      includedReturns: 100,
      belowTerrain: 1,
    })
    expect(ui.data.csv.grid?.sizeM).toBe(1)
    expect(JSON.stringify(ui.data)).not.toMatch(/123456|654321|private/)
    ui.control('Source voxels')!.props.onClick()
    expect(ui.open).toHaveBeenCalledWith('counts')
  })

  it('describes valid native source grids without copying cells or coordinates into the manifest', () => {
    const ui = render({
      ...sample(),
      size: 80,
      origin: [204532, 5938271],
      rasters: {
        dtm: {
          schema: 'revelstoke-raster-v1',
          dataset: 3792,
          crs: 'EPSG:26911',
          west: 204532,
          north: 5938351,
          width: 80,
          height: 80,
          resolution: 1,
          noData: -9999,
          values: new Array(6400).fill(-0.012345),
        },
      },
    })
    expect(ui.data.loaded.sourceRasters).toEqual([
      {
        source: '3Dtrees 3792 · DTM',
        width: 80,
        height: 80,
        cellM: 1,
        reference: 'Normalized Z',
        validCells: 6400,
        missingCells: 0,
      },
    ])
    expect(JSON.stringify(ui.data)).not.toMatch(/204532|5938351|0\.012345/)
  })

  it('shows source links and a manifest without inventing a sample or export for metadata alone', () => {
    const ui = render({
      ...sample(),
      sourceCount: 0,
      ids: new Uint32Array(),
      positions: new Float32Array(),
      models: [{ id: 'source', label: 'Metadata', instance: new Int32Array() }],
    })
    expect(ui.data.source.returns).toBe(24_348_492)
    expect(ui.data.loaded).toMatchObject({ returns: 0, sample: false, models: [], pointFields: [] })
    expect(ui.control('Filtered returns · CSV')).toBeUndefined()
    expect(ui.control('Source manifest · JSON')).toBeDefined()
    expect(ui.control('Scene image · PNG')).toBeUndefined()
  })

  it('handles a core with an empty filtered result and no mounted scene', () => {
    const ui = render({ ...sample(), id: '1-19', crs: 3157, sourceCount: 4, source: 'a'.repeat(64) }, '#h=1,1', false)
    expect(ui.data.source).toMatchObject({ kind: 'inventory', elevationDatum: 'CGVD2013', sha256: 'a'.repeat(64) })
    expect(ui.control('Filtered returns · CSV')?.props.disabled).toBe(true)
    expect(ui.control('Scene image · PNG')).toBeUndefined()
    expect(ui.data.csv.records).toBe(0)
  })
})
