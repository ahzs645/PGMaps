/**
 * The focused area's LidarBC tiles, read live with the coverage page's reader (`readProductTiles`),
 * drawn over the area by acquisition year or stated density, with the map outside the area dimmed.
 * Where the package asks for it (`focus.flown`) the ground is cut by LidarBC's acquisition footprints:
 * ground no tile lists is hatched amber where it was flown and red where no footprint reaches, and the
 * `flights` view colours all of it by its newest flight, hatched where nothing is listed from that
 * flight. When the footprints cannot be read the whole gap is red under its own label, and the legend
 * says so. `FocusLegend.tsx` is its legend.
 */
import { useCallback, useMemo } from 'react'
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson'

import { MapFillLayer } from '@/components/ui/map-layers'
import { mapPopupHtml, mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { yearColorExpression } from '@/lib/lidar/bcLidarIndex'
import type { AreaShape } from '@/lib/lidar/lidarBcArea'
import type { AreaExplorerFocusView } from '@/lib/projectAreaExplorer'

import { HatchFill } from './AreaHatchLayer'
import { FocusFrame } from './FocusFrame'
import { densityColourExpression, groundCollection, pieceRows } from './focusShapes'
import type { FocusGround } from './focusShapes'

import { FOCUS_GAP_COLOUR, FOCUS_FLOWN_COLOUR, FOCUS_FLOWN_TINT, FOCUS_UNLISTED_HATCH } from './focusLegendModel'

const inState = (value: string) => ['==', ['get', 'state'], value]
const FLOWN = inState('flown')
const UNFLOWN = inState('none')
const ANY_FLIGHT = ['!=', ['get', 'state'], 'none']
const UNLISTED = ['get', 'unlisted']

export function LidarBcFocusLayer({
  name,
  shape,
  tiles,
  ground,
  view,
}: {
  name: string
  shape: AreaShape
  tiles: FeatureCollection | null
  ground: FocusGround | null
  view: AreaExplorerFocusView
}) {
  const area = useMemo<FeatureCollection<Polygon | MultiPolygon>>(
    () => ({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: shape }] }),
    [shape],
  )
  const pieces = useMemo(() => ground && groundCollection(ground), [ground])
  const spot = useCallback(
    ({ id }: Record<string, unknown>) => {
      const piece = ground?.pieces[Number(id)]
      return piece ? { title: name, rows: pieceRows(piece) } : null
    },
    [ground, name],
  )
  const flights = view === 'flights' && pieces
  return (
    <>
      {/* The gap is painted only once the tiles are read: before then the whole area would read as one.
          Uncut, the whole area is painted and the tiles cover what they list. */}
      {tiles && (
        <MapFillLayer
          key={pieces ? 'cut' : 'whole'}
          layerOrder={20}
          data={pieces ?? area}
          fillColor={FOCUS_GAP_COLOUR}
          fillOpacity={0.55}
          lineOpacity={0}
          filter={(pieces ? UNFLOWN : null) as never}
          interactive={false}
        />
      )}
      {pieces && !flights && (
        <>
          <MapFillLayer
            layerOrder={20}
            data={pieces}
            fillColor={FOCUS_FLOWN_COLOUR}
            fillOpacity={FOCUS_FLOWN_TINT}
            lineOpacity={0}
            filter={FLOWN as never}
            interactive={false}
          />
          <HatchFill color={FOCUS_FLOWN_COLOUR} data={pieces} layerOrder={20} filter={FLOWN} />
        </>
      )}
      {flights && (
        <>
          <MapFillLayer
            layerOrder={21}
            data={flights}
            fillColor={yearColorExpression('flight')}
            fillOpacity={0.92}
            lineOpacity={0}
            filter={ANY_FLIGHT as never}
            interactive={false}
          />
          <HatchFill color={FOCUS_UNLISTED_HATCH} data={flights} layerOrder={21} filter={UNLISTED} />
        </>
      )}
      {tiles && !flights && (
        <MapFillLayer
          layerOrder={21}
          data={tiles}
          fillColor={view === 'density' ? densityColourExpression : yearColorExpression('year')}
          fillOpacity={0.92}
          lineColor="#0f172a"
          lineWidth={0.4}
          lineOpacity={0.35}
          interactive={false}
        />
      )}
      <FocusFrame shape={shape} />
      {/* Drawn clear, for the card on hover and, where there is no pointer to hover, on a tap. */}
      {pieces && (
        <MapFillLayer
          layerOrder={24}
          data={pieces}
          fillColor="#000000"
          fillOpacity={0}
          lineOpacity={0}
          hoverHtml={(piece) => {
            const card = spot(piece)
            return card && mapTooltipHtml(card)
          }}
          clickHtml={(piece) => {
            const card = spot(piece)
            return card && mapPopupHtml(card)
          }}
        />
      )}
    </>
  )
}
