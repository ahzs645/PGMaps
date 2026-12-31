/**
 * Diagonal lines over areas: a colouring's hatch (`AreaExplorerHatchDef`) above the class colours, and
 * a focused area's ground flown with nothing listed. The map and the legend's swatch draw one sheet
 * symbol, so they cannot differ.
 */
import { useMemo } from 'react'
import type { FeatureCollection } from 'geojson'

import { MapFillLayer } from '@/components/ui/map-layers'
import { SheetSymbolSwatch } from '@/components/ui/sheet-symbol-swatch'
import { mapSymbolImages } from '@/lib/mapSheet/mapSymbols'
import type { AreaSymbol } from '@/lib/mapSheet/symbols'
import type { AreaExplorerHatchDef } from '@/lib/projectAreaExplorer'

import { AREA_ID } from './areaModel'

/** The dark edge keeps the lines legible over both ends of a light-to-dark colour ramp. */
const HATCH_EDGE = '#1e293b'
/** Points between lines: close enough that a small area at a province-wide zoom still catches one. */
const HATCH_SPACING = 3.6

const hatchSymbol = (color: string): AreaSymbol => ({
  kind: 'area',
  label: 'Hatch',
  hatches: [
    { angleDeg: 45, spacing: HATCH_SPACING, stroke: { color: HATCH_EDGE, width: 1.5, opacity: 0.55 } },
    { angleDeg: 45, spacing: HATCH_SPACING, stroke: { color, width: 1 } },
  ],
  outline: [],
})

export function HatchFill({
  color,
  data,
  layerOrder,
  filter = null,
}: {
  color: string
  data: FeatureCollection
  layerOrder: number
  filter?: unknown[] | null
}) {
  const pattern = useMemo(() => {
    const [drawn] = mapSymbolImages(hatchSymbol(color), window.devicePixelRatio)
    return drawn ? { id: drawn.id, pixelRatio: drawn.pixelRatio, ...drawn.image } : null
  }, [color])
  return (
    <MapFillLayer
      layerOrder={layerOrder}
      data={data}
      idProperty={AREA_ID}
      fillColor={color}
      fillPattern={pattern}
      fillOpacity={1}
      lineOpacity={0}
      filter={filter as never}
      interactive={false}
    />
  )
}

export function AreaHatchLayer({
  hatch,
  data,
  ids,
  layerOrder = 11,
}: {
  hatch: AreaExplorerHatchDef
  data: FeatureCollection
  ids: readonly string[]
  /** Above the areas it marks. */
  layerOrder?: number
}) {
  const filter = useMemo(() => ['in', ['get', AREA_ID], ['literal', ids]] as unknown[], [ids])
  return <HatchFill color={hatch.color} data={data} layerOrder={layerOrder} filter={filter} />
}

/** Mid grey under white lines, which a light legend would otherwise lose. */
const WHITE_GROUND: readonly [string, number] = ['#64748b', 0.6]

/** `ground` is the colour and opacity under the lines, for ground the map tints as well as hatches. */
export function HatchSwatch({ color, ground }: { color: string; ground?: readonly [string, number] }) {
  const [fill, fillOpacity] = ground ?? (color.toLowerCase() === '#ffffff' ? WHITE_GROUND : [])
  const symbol = useMemo<AreaSymbol>(
    () => ({ ...hatchSymbol(color), ...(fill && { fill, fillOpacity }) }),
    [color, fill, fillOpacity],
  )
  return <SheetSymbolSwatch symbol={symbol} widthPt={15} heightPt={9} className="rounded-sm border" />
}
