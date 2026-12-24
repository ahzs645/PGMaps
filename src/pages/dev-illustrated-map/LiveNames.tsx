/**
 * Names that come in as the live illustrated map zooms (seas, ranges, lakes, islands, towns and
 * summits), as map lettering: MapLibre finds each its room and fades it in, off the page's layout.
 * The map's style has no glyph service, so the letters are drawn here from the page's own fonts: the
 * drawing's, places in Great Forest Small Caps, ranges and seas in Simplified, or a theme's.
 * They give way to the drawing's lettering by leaving out the names it sets (`namesGeoJson`).
 */
import { useEffect, useRef, useState } from 'react'
import type { ExpressionSpecification, GeoJSONSource, SymbolLayerSpecification } from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { registerMapLayerOrder } from '@/components/ui/map-layer-order'
import { withBase } from '@/lib/dataUrl'
import { MAP_PALETTE } from '@/lib/illustratedMap/layout'
import type { LetteringSource } from '@/lib/illustratedMap/lettering'
import { REGION_NAME_KINDS, type NameLettering } from '@/lib/illustratedMap/liveAtlas'

const SOURCE = 'illustrated-names'
export const LIVE_NAMES_LAYER_ID = 'illustrated-names'

/** The page's fonts by family: the drawing's built-in lettering, and BC Sans for letters it lacks. */
const FONTS = {
  'Great Forest Small Caps': '/illustrated-map/fonts/great-forest/GreatForest-SmallCaps-website.ttf',
  'Great Forest Simplified': '/illustrated-map/fonts/great-forest/GreatForestv2-Simplified.ttf',
  'BC Sans': '/illustrated-map/fonts/bc-sans/BCSans-Regular.ttf',
} as const
/** Each family is loaded once; one that fails leaves its letters to the next in the stack. */
const loading = new Map<string, Promise<unknown>>()
function loadFamily(family: string, source: string | BufferSource) {
  let load = loading.get(family)
  if (!load) {
    load = new FontFace(family, source)
      .load()
      .then((face) => document.fonts.add(face))
      .catch(() => undefined)
    loading.set(family, load)
  }
  return load
}
/**
 * A theme font has a family of its own, since the map keeps the letters it has drawn by family. The
 * map gives the family to a canvas unquoted, where a word of digits alone voids the whole font.
 */
const themeFamilies = new WeakMap<Uint8Array, string>()
let themeFonts = 0
async function familyOf(font: LetteringSource | undefined, builtIn: keyof typeof FONTS): Promise<string> {
  const bytes = typeof font === 'object' ? font.source?.bytes : undefined
  if (!bytes) {
    await loadFamily(builtIn, `url(${withBase(FONTS[builtIn])})`)
    return builtIn
  }
  let family = themeFamilies.get(bytes)
  if (!family) themeFamilies.set(bytes, (family = `IllustratedTheme${++themeFonts}`))
  await loadFamily(family, bytes.slice().buffer)
  return family
}
export interface NameFamilies {
  places: string
  regions: string
}

const byKind = <T,>(values: Record<string, T>, rest: T) =>
  ['match', ['get', 'kind'], ...Object.entries(values).flat(), rest] as unknown as ExpressionSpecification

const PLAIN = ['BC Sans', 'Noto Sans', 'Arial', 'sans-serif']
const plainOr = (plain: unknown, lettered: unknown) =>
  ['case', ['get', 'plain'], plain, lettered] as unknown as ExpressionSpecification

const layoutFor = ({ places, regions }: NameFamilies): SymbolLayerSpecification['layout'] => ({
  'text-field': ['get', 'text'],
  'text-font': plainOr(
    ['literal', PLAIN],
    [
      'match',
      ['get', 'kind'],
      [...REGION_NAME_KINDS],
      ['literal', [regions, ...PLAIN]],
      ['literal', [places, ...PLAIN]],
    ],
  ),
  'text-size': [
    'interpolate',
    ['linear'],
    ['zoom'],
    6,
    byKind({ sea: 11, range: 11, peak: 10.5, town: 13.5 }, 11.5),
    12,
    byKind({ sea: 14.5, range: 14, peak: 12.5, town: 16.5 }, 13.5),
  ],
  'text-letter-spacing': byKind({ sea: 0.08, range: 0.08 }, 0.03),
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
})
const PAINT: SymbolLayerSpecification['paint'] = {
  'text-color': byKind({ sea: '#4B7F7A', lake: '#4B7F7A', range: MAP_PALETTE.emerald }, MAP_PALETTE.canopy),
  'text-halo-color': byKind({ sea: MAP_PALETTE.ocean }, MAP_PALETTE.paper),
  'text-halo-width': 2.1,
  'text-halo-blur': 0.3,
}

/** The families of the drawing's lettering, or a theme's, once the page has them. */
export function useNameFamilies(lettering?: NameLettering): NameFamilies | null {
  const [families, setFamilies] = useState<NameFamilies | null>(null)
  const { places, regions } = lettering ?? {}
  useEffect(() => {
    let live = true
    void Promise.all([
      familyOf(places, 'Great Forest Small Caps'),
      familyOf(regions, 'Great Forest Simplified'),
      familyOf(undefined, 'BC Sans'),
    ]).then(([places, regions]) => live && setFamilies({ places, regions }))
    return () => {
      live = false
    }
  }, [places, regions])
  return families
}

export default function LiveNames({
  data,
  families,
  visible,
  layerOrder,
}: {
  data: GeoJSON.FeatureCollection
  /** The fonts the drawing is lettered in (`useNameFamilies`). */
  families: NameFamilies | null
  visible: boolean
  layerOrder: number
}) {
  const { map, isLoaded } = useMap()
  const drawn = useRef(data)
  useEffect(() => {
    if (!map || !isLoaded || !families) return
    map.addSource(SOURCE, { type: 'geojson', data: drawn.current, tolerance: 0 })
    map.addLayer({
      id: LIVE_NAMES_LAYER_ID,
      type: 'symbol',
      source: SOURCE,
      // Its own zoom for each name; a whole step at a time, as MapLibre reads zoom in a filter.
      filter: ['<=', ['get', 'zoom'], ['zoom']],
      layout: layoutFor(families),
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
  }, [map, isLoaded, families, layerOrder])
  // New names go into the layer that is there: taken off and put back, every name would blink.
  useEffect(() => {
    if (drawn.current === data) return
    drawn.current = data
    map?.getSource<GeoJSONSource>(SOURCE)?.setData(data)
  }, [map, data])
  useEffect(() => {
    if (!map?.getLayer(LIVE_NAMES_LAYER_ID)) return
    map.setLayoutProperty(LIVE_NAMES_LAYER_ID, 'visibility', visible ? 'visible' : 'none')
  }, [map, isLoaded, families, layerOrder, visible])
  return null
}
