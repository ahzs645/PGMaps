import { useState, type ReactNode } from 'react'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useElementSize } from '@/hooks/useElementSize'
import { cn } from '@/lib/utils'
import { NARROW_MAP_WIDTH } from './map-attribution'

/**
 * The credits of a picture no `Map` draws, as every map here shows its own: MapLibre's compact box in the bottom right
 * corner, open beside its ⓘ on a wide picture and folded to it on a narrow one. It wears MapLibre's classes, so
 * `src/index.css` styles both. Put it in the positioned element that holds the picture.
 */
export function PictureCredits({ className, children }: { className?: string; children: ReactNode }) {
  const [box, setBox] = useState<HTMLElement | null>(null)
  const { width } = useElementSize(box?.parentElement ?? null)
  const [chosen, choose] = useState<boolean | null>(null)
  const open = chosen ?? width > NARROW_MAP_WIDTH
  return (
    <div ref={setBox} data-map-chrome="" className={cn('maplibregl-ctrl-bottom-right z-10', className)}>
      <div
        className={cn('maplibregl-ctrl maplibregl-ctrl-attrib maplibregl-compact', open && 'maplibregl-compact-show')}
      >
        <button
          type="button"
          className="maplibregl-ctrl-attrib-button"
          aria-label="Credits"
          title="Credits"
          aria-expanded={open}
          onClick={() => choose(!open)}
        />
        <div className="maplibregl-ctrl-attrib-inner">{children}</div>
      </div>
    </div>
  )
}
