import type { Analysis, MapLayer } from './analysis'
import { GRID, INK, type Box, type FigureLayout } from './layout'
import type { ProjectLayer } from './qgis'
import { rgba, symbol, textStyle } from './qgisStyle'
import { figureTemplate } from './model'
import { qgisLiteral, xml } from './xml'

const uuid = (index: number) => `{715cf1bd-10c7-4c33-ae64-${String(index).padStart(12, '0')}}`
const paper = '<BackgroundColor red="248" green="250" blue="251" alpha="255"/>'
const frameColor = '<FrameColor red="24" green="46" blue="60" alpha="255"/>'

export function qgisLayout(
  a: Analysis,
  page: FigureLayout,
  definitions: Map<MapLayer, ProjectLayer>,
  hasRelief = false,
) {
  const {
    width,
    height,
    frames,
    extent: [xmin, ymin, xmax, ymax],
    u,
    legend,
    ruler,
  } = page
  const result = definitions.get(a.result)!
  let index = 10
  function item(type: number, id: string, box: Box, attrs: string, body: string, identifier?: string) {
    index++
    const key = identifier ?? uuid(index)
    const position = `${box.x},${box.y},mm`
    return `<LayoutItem type="${type}" id="${id}" uuid="${key}" templateUuid="${key}" zValue="${index}" position="${position}" positionOnPage="${position}" size="${box.w},${box.h},mm" visibility="1" opacity="1" referencePoint="0" frame="${type === 65639}" background="${type === 65639}" outlineWidthM="${0.23 * u},mm" ${attrs}>${body}</LayoutItem>`
  }
  const sheet = item(65638, 'page', { x: 0, y: 0, w: width, h: height }, '', '')
  const gridLine = symbol('line', { line_color: rgba(GRID, 0.65), line_width: 0.1, line_style: 'solid' })
  const maps = frames.map((frame) => {
    const key = frame.id === 'map' ? 1 : 2
    // Keep the live annotations inside the same margins as SVG, even after
    // panning a map item in QGIS. Only page geometry enters this expression.
    const gridLabel = `if(if(lower(@grid_axis) = 'x',
      ${a.epsg === 4326 ? 'abs(@grid_number) <= 180 AND ' : ''}abs(@grid_number - x(@map_extent_center)) < @map_extent_width * ${0.5 - (5 * u) / frame.w},
      ${a.epsg === 4326 ? 'abs(@grid_number) <= 90 AND ' : ''}abs(@grid_number - y(@map_extent_center)) < @map_extent_height * ${0.5 - (6 * u) / frame.h}),
      to_string(round(@grid_number, ${a.epsg === 4326 ? 4 : 0})), '')`
    const layers = frame.layers.map((layer) => {
      const entry = definitions.get(layer)!
      return `<Layer name="${qgisLiteral(layer.name)}" source="attachment:${entry.filename}" provider="${entry.provider}">${entry.id}</Layer>`
    })
    if (hasRelief)
      layers.push('<Layer name="Hillshade" source="attachment:hillshade.tif" provider="gdal">pgmaps_relief</Layer>')
    return item(
      65639,
      frame.id,
      frame,
      'keepLayerSet="true" followPreset="false" mapRotation="0"',
      `${frameColor}${paper}<Extent xmin="${xmin}" ymin="${ymin}" xmax="${xmax}" ymax="${ymax}"/><LayerSet>${layers.join('')}</LayerSet>
        <ComposerMapGrid name="${a.epsg === 4326 ? 'Degrees' : 'Metres'}" uuid="${uuid(key + 2)}" show="1" gridStyle="0" intervalX="${page.interval}" intervalY="${page.interval}" unit="0"
         position="3" showAnnotation="1" annotationPrecision="0" annotationFormat="8" annotationExpression="${xml(gridLabel)}" frameAnnotationDistance="${u}" leftAnnotationDirection="1"
         leftAnnotationDisplay="0" bottomAnnotationDisplay="0" topAnnotationDisplay="3" rightAnnotationDisplay="3" leftAnnotationPosition="1" bottomAnnotationPosition="1">
          <lineStyle>${gridLine}</lineStyle>${textStyle(6.25 * u)}</ComposerMapGrid>`,
      uuid(key),
    )
  })
  const shape = (box: Box, color: string, id: string, type = 1, context = false) =>
    item(
      65643,
      id,
      box,
      `shapeType="${type}" cornerRadiusMeasure="0,mm"`,
      symbol('fill', {
        color: rgba(color, context ? 0.13 : 1),
        style: 'solid',
        outline_style: context ? 'solid' : 'no',
        outline_color: rgba(color),
        outline_width: 0.23 * u,
      }),
    )
  const bars = page.bars.map((b, i) => shape(b, b.color, 'bar-' + i))
  function label(id: string, box: Box, value: string, size: number, bold = false, color = INK, align = 1) {
    return item(
      65641,
      id,
      box,
      `labelText="${qgisLiteral(value)}" htmlState="0" marginX="0" marginY="0" valign="128" halign="${align}"`,
      textStyle(size, color, bold),
    )
  }
  const labels = page.labels.map((t) => label(t.id, t, t.text, t.size, t.bold, t.color, t.end ? 2 : 1))
  const arrowX = page.arrowX - 2.25 * u
  const arrow =
    label('grid-north', { x: arrowX, y: page.scaleY - 1.7 * u, w: 4.5 * u, h: 4 * u }, 'N', 6.8 * u, true, INK, 4) +
    shape({ x: arrowX, y: page.scaleY + 2.5 * u, w: 4.5 * u, h: 5.5 * u }, INK, 'north-arrow', 2)
  const km = ruler.meters >= 1000
  const scale =
    a.epsg === 4326
      ? ''
      : item(
          65646,
          'scale',
          { x: page.scaleX, y: page.scaleY, w: ruler.pixels + 9 * u, h: 8 * u },
          `mapUuid="${uuid(1)}" unitType="${km ? 'km' : 'meters'}" unitLabel="${km ? 'km' : 'm'}" style="Single Box" numSegments="2" numSegmentsLeft="0"
      numUnitsPerSegment="${ruler.meters / (km ? 2000 : 2)}" segmentMillimeters="${ruler.pixels / 2}" height="${1.25 * u}" boxContentSpace="0" labelBarSpace="0.5" segmentSizeMode="0" outlineWidth="0.18"`,
          textStyle(6.5 * u),
        )
  const lineHeight = 3 * u
  const gap = legend.row - lineHeight
  const styles = ['title', 'group', 'subgroup', 'symbol', 'symbolLabel'].map(
    (name) =>
      `<style name="${name}" marginLeft="${name === 'symbolLabel' ? 2 * u : 0}" marginTop="${name.startsWith('symbol') ? gap : 0}" alignment="1">${textStyle(legend.size)}</style>`,
  )
  // Single-band QGIS rasters prepend a non-class node ("Band 1").
  const nodes =
    a.result.kind === 'raster'
      ? `<Option type="QString" name="legend/node-order" value="${a.result.key.map((_, i) => i + 1).join(',')}"/>`
      : ''
  // Retain the original labels in the map layer and its standalone QML.
  const displayLabels = legend.entries
    .map((entry, i) =>
      entry.label === a.result.key[i].label
        ? ''
        : `<Option type="QString" name="legend/label-${i + Number(a.result.kind === 'raster')}" value="${qgisLiteral(entry.label).replace(/\n/g, '&#10;')}"/>`,
    )
    .join('')
  const tree = result.tree.replace(
    '/>',
    () =>
      `><customproperties><Option type="Map"><Option type="QString" name="legend/title-style" value="hidden"/>${nodes}${displayLabels}</Option></customproperties></layer-tree-layer>`,
  )
  const key = item(
    65642,
    'legend',
    { ...legend, y: legend.y + gap / 2 },
    `map_uuid="${uuid(1)}" title="" boxSpace="0" symbolWidth="${4 * u}" symbolHeight="${lineHeight}" columnCount="1" resizeToContents="1" rasterBorder="1" rasterBorderWidth="0.09"`,
    `<styles>${styles.join('')}</styles><layer-tree-group>${tree}</layer-tree-group>`,
  )
  const measured =
    page.measuredLegend && a.observations
      ? item(
          65642,
          'observations-key',
          { ...page.measuredLegend, y: page.measuredLegend.y + gap / 2 },
          `map_uuid="${uuid(2)}" title="" boxSpace="0" symbolWidth="${4 * u}" symbolHeight="${lineHeight}" columnCount="1" resizeToContents="1"`,
          `<styles>${styles.join('')}</styles><layer-tree-group>${definitions.get(a.observations)!.tree.replace('/>', '><customproperties><Option type="Map"><Option type="QString" name="legend/title-style" value="hidden"/></Option></customproperties></layer-tree-layer>')}</layer-tree-group>`,
        )
      : ''
  const extras = page.extra.map(({ layer, x, y, name, index }, i) => {
    const entry = layer.key[index]
    const point = layer.kind === 'vector' && layer.geometry === 'point'
    const line = layer.kind === 'vector' && layer.geometry === 'line'
    const size = point ? 2 * u : line ? 0.45 * u : 2.7 * u
    return (
      shape(
        { x: x + (point ? u : 0), y: y - size / 2, w: point ? size : 4 * u, h: size },
        entry.color,
        'extra-mark-' + i,
        point ? 0 : 1,
        layer === a.context && !point && !line,
      ) + label('extra-' + i, { x: x + 6 * u, y: y - 2.2 * u, w: width - x - 10 * u, h: 4.4 * u }, name, legend.size)
    )
  })
  return `<Layout name="Publication map" units="mm" printResolution="${a.options.dpi}" worldFileMap="${uuid(1)}"><PageCollection>${sheet}</PageCollection>
    ${maps.join('')}${bars.join('')}${labels.join('')}${key}${measured}${extras.join('')}${scale}${arrow}
    <customproperties><Option type="Map"><Option name="pgmaps/publication" type="QString" value="${xml(figureTemplate(a.options))}"/></Option></customproperties></Layout>`
}
