import { memo } from 'react'
import { resolveContinuousScale } from '@pgmaps/geo-toolkit/scales'
import { SurfaceCells } from '../overview/location/SiteMap'
import type { Surface } from '../overview/location/site'
import { TILE_SIZE_M } from '../tileMetrics'
import { SURVEYS, type CatalogPlot, type MapCell } from './catalogData'

const heights = resolveContinuousScale({
  domain: [0, 20],
  colors: ['#172d40', '#2b6291', '#219189', '#6dc580', '#f6db6e'],
})
export const TOP_COLORS = ['#42a3bd', '#5ce0b7', '#ffe17a']
export const TOP_DOMAIN: [number, number] = [5, 35]
const apex = resolveContinuousScale({ domain: TOP_DOMAIN, colors: TOP_COLORS })

/**
 * A picture from data already loaded, never a request. Cores show each SAT candidate top once, the Nazko grid its own
 * tile heights, and a loaded Revelstoke flight its sampled surface.
 */
export const PlotThumbnail = memo(function PlotThumbnail({
  plot,
  tiles,
  surface,
  className = 'size-12 rounded-md',
}: {
  plot: CatalogPlot
  tiles: MapCell[]
  surface: Surface
  className?: string
}) {
  const box = className + ' bg-[#0b1821]'
  if (plot.site)
    return (
      <svg
        className={box}
        role="img"
        aria-label={surface ? 'Sample height overview' : 'Revelstoke survey ' + plot.id}
        viewBox="0 0 96 96"
      >
        {surface ? (
          <g transform="translate(0 96) scale(1 -1)">
            <SurfaceCells surface={surface} />
          </g>
        ) : (
          <>
            <path d="M8 24h80M8 48h80M8 72h80M24 8v80M48 8v80M72 8v80" stroke="#285066" />
            <text x="48" y="56" fill="#a5f3de" fontSize="24" fontWeight="600" textAnchor="middle">
              {plot.id}
            </text>
          </>
        )}
      </svg>
    )
  const isCore = plot.survey === 'pg'
  const size = SURVEYS[plot.survey].size
  const title = isCore ? 'SegmentAnyTree candidate tops' : tiles.length ? 'Vegetation P90 by tile' : '20 m tile layout'
  return (
    <svg className={box} role="img" aria-label={title} viewBox={'0 0 ' + size + ' ' + size}>
      <title>{title}</title>
      {isCore && !plot.apices.length && (
        <text x="25" y="28" textAnchor="middle" fontSize="9" fill="#bcd3e3">
          {plot.count === null ? '…' : '0 tops'}
        </text>
      )}
      {isCore
        ? plot.apices.map(([x, y, h], i) => (
            <circle key={i} cx={x} cy={size - y} r={1.1} fill={apex.colorForValue(h)} />
          ))
        : plot.origin &&
          Array.from({ length: 25 }, (_, i) => {
            const tile = tiles[i]
            const x = tile ? tile.x - plot.origin![0] : (i % 5) * TILE_SIZE_M
            const y = tile ? tile.y - plot.origin![1] : Math.floor(i / 5) * TILE_SIZE_M
            return (
              <rect
                key={i}
                x={x + 1}
                y={size - y - TILE_SIZE_M + 1}
                width={TILE_SIZE_M - 2}
                height={TILE_SIZE_M - 2}
                fill={tile ? heights.colorForValue(tile.value) : '#34576a'}
              />
            )
          })}
    </svg>
  )
})
