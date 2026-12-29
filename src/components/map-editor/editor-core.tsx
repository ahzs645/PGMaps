import { useEffect, useRef } from 'react'
import { Camera } from 'lucide-react'
import type { MapMouseEvent } from 'maplibre-gl'
import { useMap } from '@/components/ui/map-context'
import { cn } from '@/lib/utils'
import { MarkerGlyph } from './iconify'
import { MarkerTypes } from './catalog'
import type { LngLat, MarkerStyle } from './document'

export function MapClickHandler({ click, cursor }: { click: (p: LngLat) => void; cursor: string }) {
  const { map } = useMap()
  const cb = useRef(click)
  useEffect(() => {
    cb.current = click
  })
  useEffect(() => {
    if (!map) return
    const canvas = map.getCanvas()
    canvas.style.cursor = cursor
    function onClick(e: MapMouseEvent) {
      if (e.originalEvent.target !== canvas) return
      cb.current([e.lngLat.wrap().lng, e.lngLat.lat])
    }
    map.on('click', onClick)
    return () => {
      map.off('click', onClick)
      canvas.style.cursor = ''
    }
  }, [map, cursor])
  return null
}
export function markerGroup(t: MarkerStyle['type']) {
  return MarkerTypes.Point.some((m) => m[0] === t)
    ? 'Point'
    : MarkerTypes.Photo.some((m) => m[0] === t)
      ? 'Photo'
      : 'Icon'
}
export function anchored(t: MarkerStyle['type']) {
  return t === 'location_fill' || t === 'location_image_fill' || t === 'pin_fill' || t === 'badge'
}
const pointPaths: Record<string, string> = {
  dot_fill: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18',
  ring_fill: 'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20 M12 6a6 6 0 1 0 0 12 6 6 0 1 0 0-12',
  bullseye_fill:
    'M12 1a11 11 0 1 0 0 22 11 11 0 1 0 0-22 M12 4a8 8 0 1 0 0 16 8 8 0 1 0 0-16 M12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10',
  point_square_fill: 'M3 3h18v18H3z',
  point_square_ring_fill: 'M2 2h20v20H2z M6 6h12v12H6z',
  point_diamond_fill: 'M12 1 23 12 12 23 1 12z',
  triangle_fill: 'M12 2 23 21H1z',
  hexagon_fill: 'M12 1 22 6v12l-10 5L2 18V6z',
  star_fill: 'M12 1l3.4 7 7.6 1-5.5 5.4 1.3 7.6L12 18.4 5.2 22l1.3-7.6L1 9l7.6-1z',
  sparkle_fill: 'M12 0 15 9 24 12 15 15 12 24 9 15 0 12 9 9z',
  plus_fill: 'M9 2h6v7h7v6h-7v7H9v-7H2V9h7z',
  cross_fill: 'M5 1 12 8 19 1 23 5 16 12 23 19 19 23 12 16 5 23 1 19 8 12 1 5z',
}

export function EditorMarkerView({
  style: m,
  label = '',
  selected = false,
  small = false,
}: {
  style: MarkerStyle
  label?: string
  selected?: boolean
  small?: boolean
}) {
  const { type: t, color1: fill, color2: ink, border } = m
  const size = small ? 29 : m.size,
    category = markerGroup(t),
    point = category === 'Point',
    photo = category === 'Photo'
  const pin = t === 'location_fill' || t === 'location_image_fill',
    stem = t === 'pin_fill',
    diamond = t === 'diamond_fill',
    square = t.includes('square') || t === 'card_image_fill',
    bare = t === 'icon_fill'
  const sticker = m.finish === 'Sticker',
    stamp = m.finish === 'Stamp'
  const d = point ? size * 0.68 : pin || stem ? size * 0.76 : diamond ? size * 0.78 : size
  const frame = t === 'image_square_fill' || t === 'image_fill' ? 0 : photo ? Math.max(2, d * 0.085) : 0
  const badge = t === 'badge'
  return (
    <div
      className={cn('lab-marker', selected && 'is-picked')}
      data-marker={t}
      style={{
        color: ink,
        fontSize: size,
        filter: sticker
          ? 'drop-shadow(2px 0 ' +
            border +
            ') drop-shadow(-2px 0 ' +
            border +
            ') drop-shadow(0 2px ' +
            border +
            ') drop-shadow(0 -2px ' +
            border +
            ') drop-shadow(0 3px 2px #15263950)'
          : stamp
            ? 'contrast(1.15)'
            : 'drop-shadow(0 2px 2px #16344a30)',
      }}
    >
      {point ? (
        <svg viewBox="0 0 24 24" width={d} height={d} aria-hidden="true">
          <path
            fillRule="evenodd"
            d={pointPaths[t]}
            fill={fill}
            stroke={stamp ? border : ink}
            strokeDasharray={stamp ? '1 1' : undefined}
            strokeWidth={stamp ? 1.5 : 0.7}
          />
        </svg>
      ) : badge ? (
        <div
          className="flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 font-semibold"
          style={{ background: fill, fontSize: size * 0.31, border: stamp ? '2px dashed ' + border : undefined }}
        >
          <MarkerGlyph icon={m.iconDescription} image={m.imageUrl} className="size-[1.25em]" />
          {label || 'Label'}
        </div>
      ) : (
        <>
          <div
            className="relative grid shrink-0 place-items-center"
            style={{
              background: bare ? 'transparent' : fill,
              width: d,
              height: d,
              borderRadius: pin ? '50% 50% 5% 50%' : square || diamond ? '10%' : '50%',
              transform: pin || diamond ? 'rotate(45deg)' : stamp ? 'rotate(-7deg)' : undefined,
              border: stamp ? '2px dashed ' + border : undefined,
              padding: frame,
              paddingBottom: t === 'card_image_fill' ? d * 0.22 : frame,
            }}
          >
            <div
              style={{
                width: photo || bare ? '100%' : '62%',
                height: photo || bare ? '100%' : '62%',
                borderRadius: photo ? (square ? '6%' : '50%') : 0,
                transform: pin || diamond ? 'rotate(-45deg)' : undefined,
              }}
              className="grid place-items-center overflow-hidden"
            >
              {photo ? (
                m.imageUrl ? (
                  <img
                    src={m.imageUrl}
                    alt=""
                    draggable={false}
                    className="size-full object-cover"
                    style={{
                      objectPosition: m.x + '% ' + m.y + '%',
                      transformOrigin: m.x + '% ' + m.y + '%',
                      transform: 'scale(' + m.zoom + ')',
                    }}
                  />
                ) : (
                  <Camera className="size-3/4" />
                )
              ) : (
                <MarkerGlyph icon={m.iconDescription} image={m.imageUrl} className="size-full" />
              )}
            </div>
          </div>
          {stem ? (
            <span style={{ height: size * 0.48, width: Math.max(2, size * 0.07), background: fill }} />
          ) : pin ? (
            <span style={{ height: d * 0.19 }} />
          ) : null}
        </>
      )}
      {label && !badge && (
        <span
          className="absolute left-1/2 top-full mt-1 max-w-44 -translate-x-1/2 truncate rounded bg-white/95 px-1.5 py-0.5 text-xs font-semibold"
          style={{ color: m.labelColor }}
        >
          {label}
        </span>
      )}
    </div>
  )
}
