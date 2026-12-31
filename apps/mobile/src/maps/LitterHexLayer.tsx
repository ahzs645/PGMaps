import { memo, useMemo } from 'react'
import { GeoJSONSource, Layer, type FillLayerSpecification } from '@maplibre/maplibre-react-native'
import { HEX_LINE } from '@/maps/pgdata/litterHex'
import { above } from './layerOrder'
import type { useLitterHexes } from './useLitterHexes'

/** Under the heatmap and the reports, as on the web. */
export const LitterHexLayer = memo(function LitterHexLayer({
  hexes,
}: {
  hexes: NonNullable<ReturnType<typeof useLitterHexes>['layer']>
}) {
  const data = useMemo(() => JSON.stringify(hexes.data), [hexes.data])
  return (
    <GeoJSONSource id="litter-hexes" data={data}>
      <Layer
        id="litter-hex-fill"
        type="fill"
        beforeId={above.shapes}
        paint={{
          'fill-color': hexes.fill as unknown as NonNullable<FillLayerSpecification['paint']>['fill-color'],
          'fill-opacity': hexes.opacity,
        }}
      />
      <Layer
        id="litter-hex-line"
        type="line"
        beforeId={above.shapes}
        paint={{ 'line-color': HEX_LINE.color, 'line-width': HEX_LINE.width, 'line-opacity': hexes.lineOpacity }}
      />
    </GeoJSONSource>
  )
})
