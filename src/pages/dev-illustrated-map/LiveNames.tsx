/**
 * Names that come in as the live illustrated map zooms (seas, ranges, lakes, islands, towns and
 * summits), as map lettering: MapLibre finds each its room and fades it in, off the page's layout.
 * The map's style has no glyph service, so the letters are drawn here from the page's own BC Sans.
 * They give way to the drawing's lettering by leaving out the names it sets (`namesGeoJson`).
 */
import { useEffect, useState } from 'react'
import type { ExpressionSpecification, SymbolLayerSpecification } from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { registerMapLayerOrder } from '@/components/ui/map-layer-order'
import { withBase } from '@/lib/dataUrl'
import { MAP_PALETTE } from '@/lib/illustratedMap/layout'

const SOURCE = 'illustrated-names'
export const LIVE_NAMES_LAYER_ID = 'illustrated-names'
const FAMILY = 'BC Sans'
const FONT_URL = '/illustrated-map/fonts/bc-sans/BCSans-Regular.ttf'

/** The page's copy of the font, asked for once; without it the letters fall back to a system sans. */
let font: Promise<unknown> | null = null
function loadFont(): Promise<unknown> {
  font ??= new FontFace(FAMILY, `url(${withBase(FONT_URL)})`)
    .load()
    .then((face) => document.fonts.add(face))
    .catch(() => undefined)
  return font
}

const byKind = <T,>(values: Record<string, T>, rest: T) =>
  ['match', ['get', 'kind'], ...Object.entries(values).flat(), rest] as unknown as ExpressionSpecification

const LAYOUT: SymbolLayerSpecification['layout'] = {
  'text-field': ['get', 'name'],
  'text-font': [FAMILY, 'Noto Sans', 'Arial', 'sans-serif'],
  'text-size': [
    'interpolate',
    ['linear'],
    ['zoom'],
    6,
    byKind({ sea: 11.5, range: 11, peak: 9.5, town: 11 }, 10),
    12,
    byKind({ sea: 15, range: 14, peak: 11.5, town: 15 }, 13),
  ],
  'text-letter-spacing': byKind({ sea: 0.12, range: 0.16, island: 0.06 }, 0.01),
  'text-transform': byKind({ range: 'uppercase' }, 'none') as unknown as 'none',
  'text-max-width': 7.5,
  'text-line-height': 1.1,
  'text-variable-anchor-offset': byKind(
    {
      peak: ['literal', ['top', [0, 0.35], 'left', [1.6, -1.2], 'right', [-1.6, -1.2]]],
      town: ['literal', ['left', [0.55, 0], 'right', [-0.55, 0], 'top', [0, 0.5], 'bottom', [0, -0.5]]],
    },
    ['literal', ['center', [0, 0]]] as never,
  ),
  'text-justify': 'auto',
  'text-padding': 5,
  'symbol-sort-key': ['get', 'sort'],
}
const PAINT: SymbolLayerSpecification['paint'] = {
  'text-color': byKind({ sea: '#4B7F7A', lake: '#4B7F7A', range: MAP_PALETTE.emerald }, MAP_PALETTE.canopy),
  'text-halo-color': byKind({ sea: MAP_PALETTE.ocean }, MAP_PALETTE.paper),
  'text-halo-width': 1.7,
  'text-halo-blur': 0.3,
}

export default function LiveNames({
  data,
  visible,
  layerOrder,
}: {
  data: GeoJSON.FeatureCollection
  visible: boolean
  layerOrder: number
}) {
  const { map, isLoaded } = useMap()
  const [lettered, setLettered] = useState(false)
  useEffect(() => {
    let live = true
    void loadFont().then(() => live && setLettered(true))
    return () => {
      live = false
    }
  }, [])
  useEffect(() => {
    if (!map || !isLoaded || !lettered) return
    map.addSource(SOURCE, { type: 'geojson', data, tolerance: 0 })
    map.addLayer({
      id: LIVE_NAMES_LAYER_ID,
      type: 'symbol',
      source: SOURCE,
      // Its own zoom for each name; a whole step at a time, as MapLibre reads zoom in a filter.
      filter: ['<=', ['get', 'zoom'], ['zoom']],
      layout: LAYOUT,
      paint: PAINT,
    })
    const release = registerMapLayerOrder(map, [LIVE_NAMES_LAYER_ID], layerOrder)
    return () => {
      release()
      try {
        if (!map.getStyle()) return
        if (map.getLayer(LIVE_NAMES_LAYER_ID)) map.removeLayer(LIVE_NAMES_LAYER_ID)
        if (map.getSource(SOURCE)) map.removeSource(SOURCE)
      } catch {
        // The map was already gone.
      }
    }
  }, [map, isLoaded, lettered, data, layerOrder])
  useEffect(() => {
    if (!map?.getLayer(LIVE_NAMES_LAYER_ID)) return
    map.setLayoutProperty(LIVE_NAMES_LAYER_ID, 'visibility', visible ? 'visible' : 'none')
  }, [map, isLoaded, lettered, data, visible])
  return null
}
