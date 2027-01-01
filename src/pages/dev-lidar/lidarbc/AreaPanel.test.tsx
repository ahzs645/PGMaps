import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { DemMeasure, FileMeasure } from '@/lib/lidar/demFileCoverage'
import { MeasureStep } from './AreaPanel'

function render(files: FileMeasure[], elevationShare: number) {
  const result: DemMeasure = {
    files,
    elevationShare,
    emptyShare: 1 - elevationShare,
    noFileShare: 0,
    areaM2: 10000,
    spacingM: 1,
    samples: 10000,
    grid: { width: 0, height: 0, state: new Uint8Array(), corners: [] },
  }
  return renderToStaticMarkup(
    <MeasureStep
      ready
      measure={{
        files: files.map(({ name }) => new File([], name)),
        result,
        running: false,
        progress: 0,
        error: '',
        run: vi.fn(),
        clear: vi.fn(),
        cancel: vi.fn(),
      }}
      shown
      onShown={vi.fn()}
    />,
  )
}

const las: FileMeasure = { name: 'tile.LAS', epsg: 3157, extentShare: 1, elevationShare: 0 }
const tif: FileMeasure = { ...las, name: 'terrain.tif' }

describe('downloaded LidarBC coverage labels', () => {
  it('reports a zero-return estimate without claiming that an overlapping LAZ is empty', () => {
    const html = render([{ ...las, name: 'tile.laz' }], 0)
    expect(html).toContain('No returns at the sampled locations')
    expect(html).toContain('Gaps between samples can be missed.')
    expect(html).toContain('Estimated return coverage')
    expect(html).toMatch(/>Pick GeoTIFFs, LAZ or LAS…<\/button>/)
    expect(html).not.toContain('Empty in file')
    expect(html).not.toContain('Elevations')
  })

  it('labels sparse returns as a percentage, not as proven ground or raster coverage', () => {
    const html = render([{ ...las, elevationShare: 0.005 }], 0.005)
    expect(html).toContain('0.5% estimated return coverage')
    expect(html).toContain('vegetation and other non-ground returns')
    expect(html).not.toContain('elevation coverage')
  })

  it('distinguishes the combined summary from each source and keeps the raster-only label', () => {
    const mixed = render([las, { ...tif, elevationShare: 0.4 }], 0.4)
    expect(mixed).toContain('Elevation or return coverage')
    expect(mixed).toContain('No returns at the sampled locations')
    expect(mixed).toContain('40% elevation coverage')
    const raster = render([tif], 0)
    expect(raster).toContain('No elevations here')
    expect(raster).not.toContain('return coverage')
  })
})
