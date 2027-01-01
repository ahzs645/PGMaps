import type { Figure } from './figure'
import JSZip from 'jszip'
import { encodeMetricGeoTiff } from '@/lib/geo/metricGeoTiff'
import type { Analysis, MapLayer } from './analysis'
import type { FigureLayout } from './layout'
import { qgisFields } from './qgisFields'
import { qgisLayout } from './qgisLayout'
import { figureTemplate } from './model'
import { qgisStyle, version } from './qgisStyle'
import { qgisLiteral } from './xml'

export interface ProjectLayer {
  id: string
  filename: string
  provider: 'ogr' | 'gdal'
  tree: string
  definition: string
  qml: string
}

export function dataFile(a: Analysis, layer: MapLayer) {
  if (layer.kind === 'vector')
    return JSON.stringify({ type: 'FeatureCollection', features: qgisFields(layer).features() })
  const { values, ...grid } = layer.grid
  return encodeMetricGeoTiff(
    { ...grid, crs: `EPSG:${a.epsg}` },
    values,
    JSON.stringify({ name: layer.name, caption: a.caption, options: a.options }),
    'PGMaps publication',
    Number.NaN,
  )
}

function spatialRef(epsg: number) {
  // QGIS 3 reads an authority id when the srsid is positive. WGS84 UTM
  // zones 1–60N / 1–60S occupy 3085–3144 / 3151–3210 in its SRS table.
  const srsid = epsg === 4326 ? 3452 : epsg === 3005 ? 970 : (epsg < 32700 ? 3084 : 3150) + (epsg % 100)
  return `<spatialrefsys><srsid>${srsid}</srsid><srid>${epsg}</srid><authid>EPSG:${epsg}</authid></spatialrefsys>`
}

function definition(layer: MapLayer, a: Analysis, page: FigureLayout): ProjectLayer {
  const name = layer === a.result ? 'result' : layer === a.context ? 'context' : 'observations'
  const id = 'pgmaps_' + name
  const vector = layer.kind === 'vector'
  const filename = name + (vector ? '.geojson' : '.tif')
  const provider = vector ? 'ogr' : 'gdal'
  const checked = page.frames[page.frames.length - 1].layers.includes(layer)
  const tree = `<layer-tree-layer id="${id}" source="attachment:${filename}" name="${qgisLiteral(layer.name)}" providerKey="${provider}" expanded="1" checked="Qt::${checked ? 'Checked' : 'Unchecked'}"/>`
  const style = qgisStyle(
    vector ? { ...layer, ...qgisFields(layer).rendering } : layer,
    page.u,
    layer === a.context,
    a.options.method === 'kde',
  )
  const flags = vector
    ? `geometry="${{ point: 'Point', fill: 'Polygon', line: 'Line' }[layer.geometry]}" labelsEnabled="${Number(Boolean(layer.labelField))}" simplifyDrawingHints="0"`
    : ''
  const definition = `<maplayer type="${layer.kind}" styleCategories="AllStyleCategories" ${flags}>
    <id>${id}</id><srs>${spatialRef(vector ? 4326 : a.epsg)}</srs><datasource>attachment:${filename}</datasource><layername>${qgisLiteral(layer.name)}</layername><provider encoding="UTF-8">${provider}</provider>
    ${style}<layerOpacity>1</layerOpacity></maplayer>`
  const qml = `<qgis version="${version}" styleCategories="Symbology|Labeling" ${flags}>${style}</qgis>`
  return { id, filename, provider, tree, definition, qml }
}

/** The study artwork is a snapshot. The separate Publication map retains live data,
 * native legend, labels, classes and linked scale bar for later editing. */
function studyLayout(figure: Figure) {
  const { width, height } = figure
  const base = `position="0,0,mm" positionOnPage="0,0,mm" size="${width},${height},mm" visibility="1" opacity="1" referencePoint="0" frame="false" background="false"`
  return `<Layout name="Research figure" units="mm" printResolution="${figure.analysis.options.dpi}">
    <PageCollection><LayoutItem type="65638" id="sheet" uuid="{3b09d052-adec-4e97-b3ce-44848e795036}" ${base}/></PageCollection>
    <LayoutItem type="65640" id="research-artwork" uuid="{a098d826-f162-415a-9978-3c186ec4bc69}" zValue="1" ${base}
      file="attachment:research.svg" mode="0" pictureWidth="${width}" pictureHeight="${height}" resizeMode="0" anchorPoint="0"/>
  </Layout>`
}

function reliefLayer(epsg: number): ProjectLayer {
  const crs = spatialRef(epsg)
  return {
    id: 'pgmaps_relief',
    filename: 'hillshade.tif',
    provider: 'gdal',
    qml: '',
    tree: '<layer-tree-layer id="pgmaps_relief" source="attachment:hillshade.tif" name="Hillshade" providerKey="gdal" checked="Qt::Checked"/>',
    definition: `<maplayer type="raster"><id>pgmaps_relief</id><srs>${crs}</srs><datasource>attachment:hillshade.tif</datasource>
  <layername>Hillshade</layername><provider>gdal</provider><pipe><rasterrenderer type="singlebandgray" grayBand="1" opacity="1" alphaBand="-1" gradient="BlackToWhite">
  <contrastEnhancement><minValue>0</minValue><maxValue>255</maxValue><algorithm>StretchToMinimumMaximum</algorithm></contrastEnhancement></rasterrenderer></pipe></maplayer>`,
  }
}

/** QGIS resolves attachment: names inside the QGZ after copying it to another machine. */
export function qgisFiles(a: Analysis, page: FigureLayout, figure?: Figure) {
  const layers = new Map<MapLayer, ProjectLayer>()
  const ordered = [...page.frames[page.frames.length - 1].layers, a.observations]
  for (const layer of ordered) if (layer && !layers.has(layer)) layers.set(layer, definition(layer, a, page))
  const entries = [...layers.values()]
  if (figure?.relief) entries.push(reliefLayer(a.epsg))
  const qpt = qgisLayout(a, page, layers, !!figure?.relief)
  const [xmin, ymin, xmax, ymax] = page.extent
  const title = qgisLiteral(a.options.title)
  const crs = spatialRef(a.epsg)
  const qgs = `<qgis version="${version}" projectname="${title}"><title>${title}</title>
    <projectCrs>${crs}</projectCrs><layer-tree-group>${entries.map((e) => e.tree).join('')}</layer-tree-group>
    <projectlayers>${entries.map((e) => e.definition).join('')}</projectlayers>
    <layerorder>${entries.map((e) => `<layer id="${e.id}"/>`).join('')}</layerorder>
    <Layouts>${qpt}${figure?.study ? studyLayout(figure) : ''}</Layouts><ProjectViewSettings><DefaultViewExtent xmin="${xmin}" ymin="${ymin}" xmax="${xmax}" ymax="${ymax}">${crs}</DefaultViewExtent></ProjectViewSettings>
    <properties><SpatialRefSys><ProjectionsEnabled type="int">1</ProjectionsEnabled></SpatialRefSys><Paths><Absolute type="bool">false</Absolute></Paths></properties></qgis>`
  return { qpt, qgs, layers }
}

export async function qgisProject(a: Analysis, page: FigureLayout, figure?: Figure) {
  const { qgs, layers } = qgisFiles(a, page, figure)
  const zip = new JSZip()
  zip.file('figure.qgs', qgs)
  if (figure?.study) {
    // Qt's SVG Tiny renderer can lose text strokes in PDF. Approximate the
    // halo with displaced, filled glyphs behind the original foreground.
    const artwork = figure.svg.replace(/<text [^>]*paint-order="stroke"[^>]*>[^<]*<\/text>/g, (label: string) => {
      const color = label.match(/ stroke="([^"]+)"/)?.[1]
      const r = Number(label.match(/ stroke-width="([^"]+)"/)?.[1]) / 2
      if (!color || !Number.isFinite(r)) return label
      const front = label.replace(/ stroke="[^"]+"/, ' stroke="none"')
      const halo = front.replace(/ fill="[^"]+"/, '').replace('<text ', `<text fill="${color}" `)
      const outline = Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4
        return `<g transform="translate(${(r * Math.cos(a)).toFixed(3)} ${(r * Math.sin(a)).toFixed(3)})">${halo}</g>`
      })
      return outline.join('') + front
    })
    zip.file('research.svg', artwork)
    zip.file('caption.txt', figure.study.attribution + '\n')
  }
  if (figure?.relief) zip.file('hillshade.tif', figure.relief.tif)
  zip.file('publication.json', figureTemplate(a.options))
  for (const [layer, entry] of layers) zip.file(entry.filename, dataFile(a, layer))
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}
