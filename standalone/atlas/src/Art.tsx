import { memo, useLayoutEffect, useRef } from 'react'
import { paint } from './raster'
import { type ArtProps, type GlyphProps, type ShadeProps } from './drawing'

// The canvas is repainted only when its buffered geographic extent changes.
export const MapArt = memo(function MapArt({ scene, index }: ArtProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    paint(scene, index, ref.current!)
  }, [scene, index])
  return <canvas ref={ref} data-map={index} style={{ width: scene.width, height: scene.height, display: 'block' }} />
})
export function Glyph({ d, color, size, fill }: GlyphProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill ? color : 'none'}
      stroke={color}
      strokeWidth={fill ? 0 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={d} />
    </svg>
  )
}
export function Shade({ colors, vertical }: ShadeProps) {
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        background: 'linear-gradient(' + (vertical ? 'to bottom' : 'to right') + ',' + colors.join(',') + ')',
      }}
    />
  )
}
