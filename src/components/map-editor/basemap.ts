import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import { buildBasemapStyle } from '@/components/ui/map-styles'
import type { Theme, EditorArea } from './document'
import { areaOutline } from './geometry'
import { brush } from './surfaces'

export function classify(layer: LayerSpecification) {
  const n = layer.id.toLowerCase()
  const source = 'source-layer' in layer ? (layer['source-layer'] ?? '') : ''
  if (n.startsWith('lab-class-')) return layer.id.slice(10)
  if (layer.type === 'symbol') {
    if (/poi/.test(source + n)) return 'POI.' + (/park|stadium/.test(n) ? 'Leisure' : 'Services')
    return (
      'Labels.' +
      (/country/.test(n)
        ? 'Country'
        : /city|town|village/.test(n)
          ? 'City'
          : /road|street/.test(n)
            ? 'Roads'
            : /air/.test(n)
              ? 'Airport'
              : 'Others')
    )
  }
  if (layer.type === 'background') return 'Natural.Land'
  if (layer.type === 'hillshade') return 'Natural.Terrain'
  if (/building/.test(source + n)) return 'Land use.Building'
  if (/boundary/.test(source + n)) return 'Boundary.' + (n.includes('country') ? 'Country' : 'Other')
  if (/water/.test(source + n)) return 'Natural.Water'
  if (/road|transportation|rail|aeroway|bridge|tunnel/.test(n + source)) {
    return (
      'Road.' +
      (/bridge/.test(n)
        ? 'Bridge'
        : /tunnel/.test(n)
          ? 'Tunnel'
          : /subway/.test(n)
            ? 'Subway'
            : /rail/.test(n)
              ? 'Railway'
              : /path/.test(n)
                ? 'Path'
                : /aero/.test(n)
                  ? 'Aeroway'
                  : /minor|sec|service/.test(n)
                    ? 'Secondary'
                    : 'Primary')
    )
  }
  if (/residential/.test(n)) return 'Land use.Residential'
  if (/landcover|park|grass/.test(n)) return 'Natural.Grass'
  if (/wood|forest/.test(n)) return 'Natural.Wood'
  return 'Land use.Others'
}

const extra: Record<string, string[]> = {
  'Land use.Education': ['university', 'school', 'college', 'kindergarten'],
  'Land use.Sports': ['stadium', 'sports_centre', 'pitch', 'golf_course'],
  'Land use.Hospital': ['hospital', 'clinic'],
  'Land use.Military': ['military'],
  'Land use.Commercial': ['commercial', 'retail', 'industrial'],
  'Land use.Transportation': ['parking', 'aerodrome', 'railway'],
  'Natural.Wood': ['wood', 'forest'],
  'Natural.Farmland': ['farmland', 'farmyard', 'orchard'],
  'Natural.Ice': ['ice', 'glacier'],
  'Natural.Sand': ['sand', 'beach'],
  'Natural.Wetland': ['wetland', 'marsh'],
  'POI.Retail': ['shop', 'supermarket', 'marketplace'],
  'POI.Travel': ['hotel', 'tourism', 'station'],
  'POI.Civic': ['school', 'townhall', 'library'],
  'POI.Services': ['hospital', 'fuel', 'bank'],
  'Labels.Airport': ['airport', 'aerodrome'],
  'Road.Subway': ['subway', 'light_rail'],
}
export function labStyle(base: StyleSpecification, t: Theme, areas: EditorArea[]): StyleSpecification {
  const style = buildBasemapStyle(base, t)
  const types = style.layers
  const layers: LayerSpecification[] = []
  const source = style.sources.protomaps ? 'protomaps' : undefined
  const groups = new Set(types.map(classify))
  if (source)
    for (const [key, values] of Object.entries(extra)) {
      if (!t.layers[key] || groups.has(key)) continue
      const text = key.startsWith('POI') || key.startsWith('Labels')
      const line = key === 'Road.Subway'
      const sample = types.find((v) => v.type === 'symbol' && v.id.startsWith('poi'))
      const layer = {
        ...(text ? sample : {}),
        type: text ? 'symbol' : line ? 'line' : 'fill',
        source,
        'source-layer': text ? 'pois' : line ? 'roads' : 'landuse',
        id: 'lab-class-' + key,
        filter: ['in', ['coalesce', ['get', 'kind_detail'], ['get', 'kind']], ['literal', values]],
      } as LayerSpecification
      types.splice(
        text
          ? types.length
          : Math.max(
              1,
              types.findIndex((v) => v.type === 'line'),
            ),
        0,
        layer,
      )
    }
  const defaults: Record<string, string> = {
    'Natural.Land': t.backgroundColor,
    'Natural.Grass': t.landcoverColor,
    'Natural.Wood': t.landcoverColor,
    'Natural.Water': t.waterColor,
    'Land use.Building': t.buildingColor,
    'Boundary.Country': t.countryBoundaryColor,
    'Boundary.Other': t.otherBoundaryColor,
  }
  for (const l of types) {
    const key = classify(l),
      v = t.layers[key] ?? {}
    const paint: Record<string, unknown> = { ...l.paint }
    const layout: Record<string, unknown> = { ...l.layout }
    const road = key.startsWith('Road.')
    const cased = road && l.id.includes('case')
    const color = cased ? v.outline : (v.color ?? defaults[key] ?? (road ? t.roadColor : undefined))
    if (v.visible !== undefined) layout.visibility = v.visible ? 'visible' : 'none'
    if (l.type === 'symbol') {
      paint['text-color'] = v.color ?? t.labelColor
      paint['text-halo-color'] = v.outline ?? t.labelHaloColor
      if (layout['text-field'] && t.language !== 'Native + English')
        layout['text-field'] =
          t.language === 'Native only'
            ? ['get', 'name']
            : ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name']]
    }
    if (color && ['background', 'fill', 'line', 'circle'].includes(l.type)) paint[l.type + '-color'] = color
    if (l.type === 'line') {
      if (v.width !== undefined) paint['line-width'] = v.width + (cased ? 2 : 0)
      const d = brush(v.brush ?? '')
      if (d) paint['line-dasharray'] = d
    }
    if (l.type === 'fill' && v.outline) paint['fill-outline-color'] = v.outline
    layers.push({ ...l, paint, layout } as LayerSpecification)
    const surf = v.surface
    if (surf && (surf.material || surf.pattern) && (l.type === 'background' || l.type === 'fill')) {
      const image = 'lab:' + key + ':' + JSON.stringify(surf) + ':' + (color ?? '#ffffff')
      layers.push({
        ...l,
        id: 'texture-' + l.id,
        layout,
        paint: { [l.type + '-pattern']: image },
      } as LayerSpecification)
    }
  }
  if (t.hillshade || t.relief) {
    style.sources.labDEM = {
      type: 'raster-dem',
      tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
      encoding: 'terrarium',
      tileSize: 256,
      maxzoom: 14,
      attribution: 'Elevation © Mapzen',
    }
    if (t.relief) style.terrain = { source: 'labDEM', exaggeration: t.relief }
    if (t.hillshade)
      layers.splice(1, 0, {
        id: 'lab-shading',
        type: 'hillshade',
        source: 'labDEM',
        paint: {
          'hillshade-exaggeration': t.hillshade / 100,
          'hillshade-illumination-direction': t.direction,
          'hillshade-illumination-anchor': t.anchor,
          'hillshade-highlight-color': t.highlight,
          'hillshade-shadow-color': t.shadow,
        },
      })
  }
  const buildings = areas.filter((a) => a.height > 0)
  if (buildings.length) {
    style.sources.labBuildings = {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: buildings.map((a) => ({
          type: 'Feature',
          properties: { height: a.height, color: a.fill },
          geometry: { type: 'Polygon', coordinates: [areaOutline(a), ...a.holes].map((p) => [...p, p[0]]) },
        })),
      },
    }
    layers.push({
      id: 'lab-3d',
      type: 'fill-extrusion',
      source: 'labBuildings',
      paint: {
        'fill-extrusion-height': ['get', 'height'],
        'fill-extrusion-color': ['get', 'color'],
        'fill-extrusion-opacity': 0.82,
      },
    })
  }
  style.layers = layers
  return style
}
