import { useEffect, useRef, useState } from 'react'
import type { LngLat } from '@/lib/geo/mapSketch'
import { localRings, type Scene, type Rings } from '@/lib/fieldNotes/scene'
import { rad, type Alignment } from '@/lib/fieldNotes/alignment'

/** North-up plan of the very same offline grid. No tile requests or image geocoding. */
export function TerrainPlan({
  scene,
  polygons,
  view,
  point,
  choose,
  ratio,
}: {
  scene: Scene
  polygons: Rings
  view: Alignment
  point?: LngLat
  choose: (v: LngLat) => void
  ratio: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { columns, rows, west, south, spacing, heights } = scene.terrain
  const width = (columns - 1) * spacing,
    height = (rows - 1) * spacing
  const [x, y] = scene.camera.position
  const extent = Math.max(width, height)
  const [zoom, magnify] = useState(() =>
    point
      ? Math.max(
          1,
          Math.min(32, 2 ** Math.floor(Math.log2(extent / Math.max(1, Math.hypot(point[0] - x, point[1] - y) * 4)))),
        )
      : 1,
  )
  const size = Math.max(width, height) / zoom
  const centre = zoom === 1 ? [west + width / 2, south + height / 2] : (point ?? [x, y])
  const sideX = centre[0] - size / 2,
    sideY = centre[1] + size / 2
  const px = (x: number) => ((x - sideX) / size) * 500,
    py = (y: number) => ((sideY - y) / size) * 500
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const data = ctx.createImageData(columns, rows)
    for (let i = 0; i < heights.length; i++) {
      const h = heights[i]
      if (h === null) continue
      const right = (i + 1) % columns ? heights[i + 1] : h
      const shade = Math.min(185, Math.max(25, 103 + (120 * ((right ?? h) - (heights[i + columns] ?? h))) / spacing))
      const k = 4 * ((rows - 1 - Math.floor(i / columns)) * columns + (i % columns))
      data.data.set([shade * 0.8, shade + 22, shade + 10, 255], k)
    }
    ctx.putImageData(data, 0, 0)
  }, [heights, columns, rows, spacing])
  const half = Math.atan(Math.tan((view.fov * rad) / 2) * ratio)
  function ray(offset: number) {
    const angle = view.bearing * rad + offset
    return [px(x) + Math.sin(angle) * 270, py(y) - Math.cos(angle) * 270].join(',')
  }
  return (
    <div
      style={{
        margin: '6px auto',
        position: 'relative',
        width: '100%',
        maxWidth: 360,
        aspectRatio: '1',
        overflow: 'hidden',
        borderRadius: 10,
        background: '#15242e',
      }}
    >
      <canvas
        aria-hidden
        ref={ref}
        width={columns}
        height={rows}
        style={{
          position: 'absolute',
          left: px(west) / 5 + '%',
          top: py(south + height) / 5 + '%',
          width: (width / size) * 100 + '%',
          height: (height / size) * 100 + '%',
        }}
      />
      <svg
        viewBox="0 0 500 500"
        role="img"
        aria-label="Offline terrain map"
        style={{ position: 'absolute', inset: 0, cursor: 'crosshair', width: '100%', height: '100%' }}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const p: LngLat = [
            sideX + ((e.clientX - r.left) / r.width) * size,
            sideY - ((e.clientY - r.top) / r.height) * size,
          ]
          if (p[0] >= west && p[0] <= west + width && p[1] >= south && p[1] <= south + height) choose(p)
        }}
      >
        <polygon
          points={[px(x) + ',' + py(y), ray(-half), ray(half)].join(' ')}
          fill="#bcf5ff"
          fillOpacity={0.2}
          stroke="white"
          strokeWidth={1.5}
        />
        <line
          x1={px(x)}
          y1={py(y)}
          x2={Number(ray(0).split(',')[0])}
          y2={Number(ray(0).split(',')[1])}
          stroke="white"
          strokeDasharray="5 6"
          strokeWidth={2}
        />
        {[
          view.openings ? scene.openings.flatMap((o) => o.rings) : [],
          view.field ? localRings(scene, polygons) : [],
        ].map((rings, k) => (
          <g key={k} stroke={k ? '#29effd' : '#ffbe2f'} strokeWidth="3" fill="none">
            {rings.map((r, i) => (
              <polygon key={i} points={r.map(([x, y]) => px(x) + ',' + py(y)).join(' ')} />
            ))}
          </g>
        ))}
        <circle cx={px(x)} cy={py(y)} r={7} fill="#1986fe" stroke="white" strokeWidth="3" />
        {point && (
          <circle
            onClick={(e) => {
              e.stopPropagation()
              choose(point)
            }}
            cx={px(point[0])}
            cy={py(point[1])}
            r={8}
            fill="#d7255b"
            stroke="white"
            strokeWidth="3"
          />
        )}
        <text x={14} y={28} fill="white" fontSize={19} fontWeight={650}>
          ↑ N
        </text>
        <rect x={12} y={457} width="134" height="34" rx="6" fill="#10222dcc" />
        <text x={22} y={481} fontSize={17} fill="white">
          {(size / 1000).toFixed(1)} km wide
        </text>
      </svg>
      <div style={{ position: 'absolute', right: 6, bottom: 6, display: 'flex', gap: 4 }}>
        {[0.5, 2].map((f) => (
          <button
            type="button"
            aria-label={f > 1 ? 'Zoom in on terrain' : 'Zoom out of terrain'}
            key={f}
            disabled={zoom * f < 1 || zoom * f > 32}
            style={{
              width: 36,
              height: 36,
              border: 0,
              borderRadius: 8,
              fontSize: 22,
              cursor: 'pointer',
              color: 'white',
              background: '#10222de0',
              opacity: zoom * f < 1 || zoom * f > 32 ? 0.5 : 1,
            }}
            onClick={() => magnify(zoom * f)}
          >
            {f > 1 ? '+' : '−'}
          </button>
        ))}
      </div>
    </div>
  )
}
