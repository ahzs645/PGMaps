import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LidarBcTileList } from './DetailAreaDialog'
import type { LidarBcDemTile } from './lidarBcDem'
import type { LidarBcDemEvidence } from './lidarBcDemEvidence'

function tile(filename: string): LidarBcDemTile {
  return {
    filename,
    url: `https://nrs.objectstore.gov.bc.ca/example/${filename}`,
    productId: 'dem20000',
    grid: '1:20,000',
    maptile: filename,
    year: 2019,
    project: 'NDMP Floodplains',
    spacing: '1 metre',
    estimatedBytes: null,
  }
}

describe('LidarBC DEM download warning', () => {
  const good = tile('ordinary.tif')
  const empty = tile('bc_093i003_xli1m_utm10_2019.tif')
  const second = tile('second-likely-empty.tif')
  const unavailable = tile('coverage-unchecked.tif')
  const evidence = new Map<string, LidarBcDemEvidence>([
    [empty.url, { verdict: 'likely-empty', withPointClouds: 0 }],
    [second.url, { verdict: 'likely-empty', withPointClouds: 0 }],
    [unavailable.url, { verdict: 'unknown', withPointClouds: null }],
  ])

  function render(tiles: LidarBcDemTile[]) {
    return renderToStaticMarkup(
      <LidarBcTileList
        problem={null}
        state={{ status: 'ready', tiles, evidence, acquisition: [], truncated: false }}
      />,
    )
  }

  it('shows one non-modal warning before all download links and leaves the links intact', () => {
    const html = render([empty, good, second])
    expect(html.match(/data-testid="lidarbc-download-warning"/g)).toHaveLength(1)
    expect(html).toContain('2 marked tiles overlap')
    expect(html).toContain('Likely no usable elevation in your selected area.')
    expect(html).not.toContain('role="dialog"')
    for (const { url } of [empty, good, second]) expect(html).toContain(`href="${url}"`)
    expect(html.indexOf('lidarbc-download-warning')).toBeLessThan(html.indexOf(good.url))
    expect(html.indexOf(good.url)).toBeLessThan(html.indexOf(empty.url))
  })

  it('does not warn that files are likely empty when coverage is only unknown', () => {
    const html = render([good, unavailable])
    expect(html).not.toContain('lidarbc-download-warning')
    expect(html).toContain('cannot be checked')
  })
})
