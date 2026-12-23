/**
 * DataBC's layers in this page's own colours. Its WMS draws a style sent with the request (`SLD_BODY`),
 * so a layer's key, its lines and its readout all follow one list of rules here, and a layer is not
 * left blank at the scales its stock style skips. DOM and network free.
 */
import { WMS_ENDPOINT, WMS_TILE_SIZE, wmsIdentifyUrl } from '@/lib/layerGallery/wms'
import type { WmsAccess } from '@/lib/layerGallery/types'

export interface DrawRule {
  /** Records whose field holds one of these values; every record without it. */
  where?: { field: string; is: readonly string[] }
  fill?: string
  fillOpacity?: number
  stroke?: string
  /** Pixels on the tile, which draws at twice the screen's on a dense display. */
  width?: number
  dash?: readonly [number, number]
}

const escape = (text: string) =>
  text.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!)
const css = (name: string, value: string | number) => `<CssParameter name="${name}">${value}</CssParameter>`

export function styledLayer(layer: string, rules: readonly DrawRule[]): string {
  const drawn = rules.map(({ where, fill, fillOpacity = 0.35, stroke, width = 1, dash }) => {
    const tests = where?.is.map(
      (value) =>
        `<ogc:PropertyIsEqualTo><ogc:PropertyName>${escape(where.field)}</ogc:PropertyName><ogc:Literal>${escape(value)}</ogc:Literal></ogc:PropertyIsEqualTo>`,
    )
    const filter = tests
      ? `<ogc:Filter>${tests.length > 1 ? `<ogc:Or>${tests.join('')}</ogc:Or>` : tests[0]}</ogc:Filter>`
      : ''
    const line = stroke
      ? `<Stroke>${css('stroke', stroke)}${css('stroke-width', width)}${css('stroke-linejoin', 'round')}${dash ? css('stroke-dasharray', dash.join(' ')) : ''}</Stroke>`
      : ''
    const symbol = fill
      ? `<PolygonSymbolizer><Fill>${css('fill', fill)}${css('fill-opacity', fillOpacity)}</Fill>${line}</PolygonSymbolizer>`
      : `<LineSymbolizer>${line}</LineSymbolizer>`
    return `<Rule>${filter}${symbol}</Rule>`
  })
  return `<StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld" xmlns:ogc="http://www.opengis.net/ogc"><NamedLayer><Name>pub:${layer}</Name><UserStyle><FeatureTypeStyle>${drawn.join('')}</FeatureTypeStyle></UserStyle></NamedLayer></StyledLayerDescriptor>`
}

const styleParams = (layer: string, rules: readonly DrawRule[], filter?: string) =>
  `&SLD_BODY=${encodeURIComponent(styledLayer(layer, rules))}${filter ? `&CQL_FILTER=${encodeURIComponent(filter)}` : ''}`

/** A MapLibre tile template for a DataBC layer drawn by these rules. */
export function databcTiles(layer: string, rules: readonly DrawRule[], filter?: string): string {
  return (
    `${WMS_ENDPOINT}?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=pub:${layer}` +
    `&FORMAT=image/png&TRANSPARENT=TRUE&SRS=EPSG:3857&WIDTH=${WMS_TILE_SIZE}&HEIGHT=${WMS_TILE_SIZE}` +
    `&BBOX={bbox-epsg-3857}${styleParams(layer, rules, filter)}`
  )
}

/** What the same rules draw under a point: only the listed fields leave DataBC. */
export function databcIdentifyUrl(
  layer: string,
  rules: readonly DrawRule[],
  fields: readonly string[],
  point: readonly [number, number],
  zoom: number,
  filter?: string,
): string {
  const access: WmsAccess = {
    kind: 'wms',
    layer,
    styles: [],
    minZoom: 0,
    identify: fields.map((field) => ({ field, label: field })),
  }
  return wmsIdentifyUrl(access, '', point, zoom) + styleParams(layer, rules, filter)
}
