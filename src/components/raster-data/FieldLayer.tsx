/**
 * A whole field of readings on a map as one picture (docs/geophysics-rasters.md). Moving the map loads
 * nothing; it only gives the colours again, once it stops, where they go by what is on screen.
 */
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useMap } from '@/components/ui/map'
import type { MapKeyData } from '@/components/ui/map-key'
import { MapImageLayer } from '@/components/ui/map-layers'
import { cellsIn, paintField, shadesOf, stretchOf, type Field } from '@/lib/rasterSources/stretch'
import type { RasterSource } from '@/lib/rasterSources/types'
import { windowCorners, type LonLatBounds } from '@/lib/rasterSources/window'
import { fieldColors, type FieldLook } from './fieldLook'

const KEY_STOPS = 9
const reading = new Intl.NumberFormat('en-CA', { maximumSignificantDigits: 3 })

export function FieldLayer({
  id,
  shown,
  look,
  layerOrder,
  children,
}: {
  id: string
  /** Null while nothing is shown. */
  shown: { source: RasterSource; field: Field } | null
  look: FieldLook
  layerOrder?: number
  /** The map's own legend, given the field's scale to put in it. */
  children: (scale: MapKeyData['scale']) => ReactNode
}) {
  const { map } = useMap()
  const [view, setView] = useState<LonLatBounds | null>(null)
  const byView = !!shown && look.range === 'view'
  useEffect(() => {
    if (!map || !byView) return
    const settle = () => {
      const bounds = map.getBounds()
      setView([bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()])
    }
    settle()
    map.on('moveend', settle)
    return () => {
      map.off('moveend', settle)
    }
  }, [map, byView])
  const field = shown?.field ?? null
  const { range, equalise, ramp, reverse, sun, opacity } = useDeferredValue(look)
  const stretch = useMemo(
    () => field && stretchOf(field, equalise, range === 'view' && view ? cellsIn(field, view) : null),
    [field, equalise, range, view],
  )
  const picture = useMemo(
    () =>
      field &&
      stretch &&
      new ImageData(
        paintField(field, stretch, shadesOf(fieldColors({ ramp, reverse })), sun),
        field.width,
        field.height,
      ),
    [field, stretch, ramp, reverse, sun],
  )
  const corners = useMemo(() => field && windowCorners({ ...field, epsg: 3857 }), [field])
  if (!shown || !stretch || !picture || !corners) return children(undefined)
  const { label: name, values } = shown.source
  const label = (share: number) => reading.format(stretch.at(share))
  const colors = fieldColors({ ramp, reverse })
  return (
    <>
      <MapImageLayer
        id={id}
        image={picture}
        coordinates={corners}
        opacity={opacity}
        resampling="linear"
        attribution={shown.source.credit}
        layerOrder={layerOrder}
      />
      {children({
        colors: Array.from(
          { length: KEY_STOPS },
          (_, stop) => colors[Math.round((stop / (KEY_STOPS - 1)) * (colors.length - 1))],
        ),
        label: [name, values?.unit].filter(Boolean).join(', '),
        minLabel: label(0),
        // Evenly spread colours have their middle halfway; equalised ones have it at the median.
        midLabel: equalise ? label(0.5) : undefined,
        maxLabel: label(1),
        description: `${name}, ${label(0)} to ${label(1)} ${values?.unit ?? ''}`.trim(),
      })}
    </>
  )
}
