import { useEffect, useId, useRef } from 'react'
import type { Map as MapGL, CustomLayerInterface } from 'maplibre-gl'
import { localFrame, type Position } from '@/lib/geo/sceneCamera'

export interface SceneSite {
  id: string
  label: string
  position: Position
  halfWidth: number
  elevation: number
}
/** Project markers with the actual custom-layer matrix so they stay on a pitched DEM. */
export function MapSiteMarkers({
  map,
  sites,
  onSelect,
  plan,
}: {
  map: MapGL
  sites: SceneSite[]
  onSelect: (id: string) => void
  plan: boolean
}) {
  const host = useRef<HTMLDivElement>(null)
  const id = useId()
  useEffect(() => {
    const markers = sites.map((s, i) => {
      const { origin, unit } = localFrame(s.position)
      const distance = unit * s.halfWidth
      return {
        origin,
        distance,
        z: plan ? 0 : s.elevation * unit,
        button: host.current!.querySelectorAll('button')[i],
        line: host.current!.querySelectorAll('polygon')[i],
      }
    })
    const layer: CustomLayerInterface = {
      id,
      type: 'custom',
      render(_, args) {
        if (!host.current) return
        const m = args.defaultProjectionData.mainMatrix
        const { clientWidth: w, clientHeight: h } = host.current
        const positions: [number, number][] = []
        for (const { origin, distance: d, z, button, line } of markers) {
          const project = (x: number, y: number) => {
            const row = (i: number) => m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i]
            const depth = row(3)
            return [((1 + row(0) / depth) * w) / 2, ((1 - row(1) / depth) * h) / 2, depth]
          }
          const [x, y, depth] = project(origin.x, origin.y)
          button.hidden = depth <= 0
          button.style.left = x + 'px'
          let top = y
          while (positions.some(([px, py]) => Math.abs(x - px) < 78 && Math.abs(top - py) < 28)) top += 28
          positions.push([x, top])
          button.style.top = top + 'px'
          const corners = [
            [-d, -d],
            [d, -d],
            [d, d],
            [-d, d],
          ].map(([dx, dy]) => project(origin.x + dx, origin.y + dy))
          line.setAttribute(
            'points',
            corners.some((p) => p[2] <= 0) ? '' : corners.map(([x, y]) => x + ',' + y).join(' '),
          )
        }
      },
    }
    map.addLayer(layer)
    return () => {
      if (map.getStyle() && map.getLayer(id)) map.removeLayer(id)
    }
  }, [id, map, sites, plan])
  return (
    <div className="pointer-events-none absolute inset-0 z-[4]" ref={host}>
      <svg className="absolute size-full" aria-hidden>
        {sites.map((s) => (
          <polygon key={s.id} stroke="white" strokeDasharray="5 3" fill="#ffffff12" />
        ))}
      </svg>
      {sites.map((s) => (
        <button
          key={s.id}
          type="button"
          className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 rounded-md bg-background/95 px-2 py-1 text-xs font-semibold shadow-md hover:bg-accent"
          onClick={() => onSelect(s.id)}
        >
          {s.label}
        </button>
      ))}
    </div>
  )
}
