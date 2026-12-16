/**
 * A colouring's hatch (`AreaExplorerHatchDef`): diagonal lines over the areas it marks, above their
 * class colour. The map and the legend's swatch draw one sheet symbol, so they cannot differ.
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

const hatchSymbol = ({ label, color }: AreaExplorerHatchDef): AreaSymbol => ({
  kind: 'area',
  label,
  hatches: [
    { angleDeg: 45, spacing: HATCH_SPACING, stroke: { color: HATCH_EDGE, width: 1.5, opacity: 0.55 } },
    { angleDeg: 45, spacing: HATCH_SPACING, stroke: { color, width: 1 } },
  ],
  outline: [],
})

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
  const pattern = useMemo(() => {
    const [drawn] = mapSymbolImages(hatchSymbol(hatch), window.devicePixelRatio)
    return drawn ? { id: drawn.id, pixelRatio: drawn.pixelRatio, ...drawn.image } : null
  }, [hatch])
  const filter = useMemo(() => ['in', ['get', AREA_ID], ['literal', ids]] as unknown[], [ids])
  return (
    <MapFillLayer
      layerOrder={layerOrder}
      data={data}
      idProperty={AREA_ID}
      fillColor={hatch.color}
      fillPattern={pattern}
      fillOpacity={1}
      lineOpacity={0}
      filter={filter as never}
      interactive={false}
    />
  )
}

export function AreaHatchSwatch({ hatch }: { hatch: AreaExplorerHatchDef }) {
  const symbol = useMemo(() => hatchSymbol(hatch), [hatch])
  return <SheetSymbolSwatch symbol={symbol} widthPt={15} heightPt={9} className="rounded-sm border" />
}
