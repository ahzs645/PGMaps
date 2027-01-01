import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Cloud } from './cloud'
import { hydrateSourceVoxels } from './columns/sourceGrid'
import { returnColumn } from './returnColumn'
import { SelectionPanel } from './SelectionPanel'
import { useScene } from './useScene'

// Two returns straddling both cell edges coincide after rounding to Float32.
const cloud: Cloud = {
  id: 'fixture',
  source: 'fixture',
  label: 'Sample',
  origin: [402049.75, 5693620.75],
  size: 2,
  crs: 26911,
  sourceCount: 1082,
  ids: Uint32Array.of(20, 54, 90, 113),
  positions: Float32Array.of(0.75, 0.75, -0.01, 0.75, 0.75, 0.2, 1.3, 1, 0.5, 0.1, 0.9, 0.4),
  xy: Float64Array.of(0.749999999, 0.750000001, 0.75, 0.75, 1.3, 1, 0.1, 0.9),
  models: [{ id: 'example', label: 'Example', instance: new Int32Array(4).fill(-1) }],
  heightRange: [-0.01, 0.5],
  voxels: hydrateSourceVoxels(
    {
      metric: 'point_count',
      voxel_size_m: [0.5, 0.5, 0.5],
      grid: { width: 3, height: 2, transform: [402050, 0.5, 0, 5693622, 0, -0.5] },
      band_count: 3,
      occupied_voxels: 5,
      height_reference: 'metres above DTM',
      domain_cells: { valid: 5, excluded: 1, invalid_dtm: 0 },
      point_accounting: {
        read: 1082,
        included: 1081,
        negative_height: 1,
        excluded_domain: 0,
        invalid_dtm: 0,
        nonfinite: 0,
      },
      nodata: 4294967295,
      validity_mask: {},
      noise_mask_applied_to_counts: false,
    },
    [0, 70, 4, 2, 6, 1, 12, 1000, 16, 8],
  ),
}

function inspect(hash: string, sample = cloud) {
  function Scene() {
    return <SelectionPanel c={useScene(sample, hash)} />
  }
  return renderToStaticMarkup(<Scene />)
}

describe('full survey column at an inspected sample return', () => {
  it('uses exact XY, the source transform and all occupied bands regardless of sample Z', () => {
    expect(returnColumn(cloud, 0)?.cell).toEqual({ column: 1, row: 1, counts: { returns: 1071, cubes: 3 } })
    expect(returnColumn(cloud, 1)?.cell).toEqual({ column: 2, row: 2, counts: { returns: 10, cubes: 2 } })
    const html = inspect('#return=20')
    expect(html).toContain('Full survey · 0.5 m grid')
    expect(html).toContain('1,071 returns · 3 occupied cubes')
    expect(html).toContain('Loaded sample linked by location only')
  })

  it('includes west and north edges, excludes east and south and never wraps a neighbour', () => {
    const at = (x: number, y: number) => returnColumn({ ...cloud, xy: Float64Array.of(x, y) }, 0)?.cell
    expect(at(0.25, 1.25)).toMatchObject({ column: 1, row: 1 })
    expect(at(1.75, 1)).toBeNull()
    expect(at(0.5, 0.25)).toBeNull()
    expect(at(0.5, 1.25001)).toBeNull()
    expect(at(0.24999, 1)).toBeNull()
  })

  it('distinguishes no published record from out of bounds, and never assigns zero', () => {
    expect(returnColumn(cloud, 2)?.cell).toEqual({ column: 3, row: 1, counts: null })
    const unknown = inspect('#return=90')
    expect(unknown).toContain('No published counts for this column')
    expect(unknown).not.toMatch(/0 returns|0 occupied/)
    expect(inspect('#return=113')).toContain('outside the survey grid')
  })

  it('stays hidden without a source product, exact coordinates or an inspected return', () => {
    expect(inspect('#return=54', { ...cloud, voxels: undefined })).not.toContain('Full survey')
    expect(inspect('#return=54', { ...cloud, xy: undefined })).not.toContain('Full survey')
    expect(inspect('#view=voxels&return=54')).not.toContain('Full survey')
    expect(inspect('')).toBe('')
  })
})
