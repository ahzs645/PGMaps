/**
 * Any source saved for GIS: its windows over an area clipped to it, each a GeoTIFF of the source's
 * own cell type on its own grid, beside an ArcGIS colour map and a QGIS style in the plan's colours,
 * with one README naming the source, its licence and what the cells mean. DOM and network free: the
 * GeoTIFF writer and reader are passed in; the caller zips and saves the files.
 */
import { styleColourMap, styleQgis } from './style'
import type { RasterSource, RasterStyle } from './types'
import { formatDescription, type RasterFormatId, type RasterKind, formatFor } from '@/lib/geotiff/tiffFormats'
import type { TiffCodecs } from '@/lib/geotiff/writeGeoTiff'
import {
  clipWindow,
  SAVE_NODATA,
  windowCellSizeM,
  windowGeoTiff,
  windowGeoTiffAs,
  type ClipShape,
  type RasterWindow,
} from './window'

/** What a source's cells are, for choosing its file format: canopy heights, classes, or other values. */
export function rasterKindOf(source: Pick<RasterSource, 'theme' | 'values'>): RasterKind {
  if (source.theme === 'canopy-height') return 'height'
  if (source.values?.unit === 'class' || source.theme === 'land-cover') return 'classes'
  return 'values'
}

export interface RasterFileNote {
  stem: string
  name: string
  epsg: number
  width: number
  height: number
  cellSizeM: [number, number]
  overview: number
  cells: number
  year?: number
}

/** A file name from a source and an area: letters, digits, dashes and underscores. */
export function rasterFileStem(source: Pick<RasterSource, 'id' | 'label'>, name: string) {
  // A source of the person's is named by its label; its id carries a stamp.
  const sourceName = source.id.startsWith('my:') ? source.label.replace(/\.tiff?$/i, '') : source.id
  const clean = (text: string) =>
    text
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
  return `${clean(sourceName).slice(0, 40) || 'raster'}_${clean(name).slice(0, 60) || 'area'}`
}

const cellText = ([x, y]: readonly [number, number]) =>
  Math.abs(x - y) < 0.05 * Math.max(x, y) ? `${x.toFixed(1)} m` : `${x.toFixed(1)} x ${y.toFixed(1)} m`

const CRS_TEXT: Record<number, string> = {
  4326: 'EPSG:4326 (WGS 84 longitude and latitude)',
  3857: 'EPSG:3857 (WGS 84 / Pseudo-Mercator)',
  3005: 'EPSG:3005 (NAD83 / BC Albers)',
}
const crsText = (epsg: number) =>
  CRS_TEXT[epsg] ??
  (epsg >= 32601 && epsg <= 32660 ? `EPSG:${epsg} (WGS 84 / UTM zone ${epsg - 32600}N)` : `EPSG:${epsg}`)

/** The files for one area: each window clipped, written, and its colour files beside it. */
export async function rasterGisFiles({
  source,
  style,
  windows,
  area,
  year,
  write,
  read,
  format,
  codecs,
}: {
  source: RasterSource
  style: RasterStyle
  windows: readonly RasterWindow[]
  area: { name: string; shape: ClipShape }
  year?: number
  /** The file format chosen (`tiffFormats.ts`); uncompressed when left out. */
  format?: RasterFormatId
  /** Encoders the format needs from outside the writer (ZSTD), loaded by the caller. */
  codecs?: TiffCodecs
  write: Parameters<typeof windowGeoTiff>[3]['write']
  read: Parameters<typeof windowGeoTiff>[3]['read']
}) {
  const type = source.values?.type ?? 'uint8'
  const nodata = SAVE_NODATA[type]
  const files: Record<string, Uint8Array | string> = {}
  const notes: RasterFileNote[] = []
  const lat = (() => {
    const s = area.shape
    const first =
      s.type === 'Corridor' ? s.line[0] : s.type === 'Polygon' ? s.coordinates[0][0] : s.coordinates[0][0][0]
    return first[1]
  })()
  const maxCell = type === 'uint8' ? 254 : type === 'uint16' ? 65_534 : 255
  for (const [i, window] of windows.entries()) {
    const { cells } = clipWindow(window, area.shape, nodata)
    if (!cells) continue
    // The colour files list the cells the file holds, not every value its type could.
    let top = 0
    for (let k = 0; k < window.data.length; k++) {
      const v = window.data[k]
      if (v !== nodata && v > top) top = v
    }
    const listed = Math.min(maxCell, Math.ceil(top))
    const base = rasterFileStem(source, `${area.name}${year ? `-${year}` : ''}`)
    const stem = windows.length > 1 ? `${base}-${i + 1}` : base
    files[`${stem}.tif`] = format
      ? windowGeoTiffAs(
          window,
          type,
          nodata,
          formatFor(rasterKindOf(source), format),
          {
            description: source.label,
            ...(source.values?.unit && source.values.unit !== 'class' ? { unit: source.values.unit } : {}),
            ...(source.values?.scale !== undefined ? { scale: source.values.scale } : {}),
            ...(source.values?.offset !== undefined ? { offset: source.values.offset } : {}),
          },
          codecs,
        )
      : new Uint8Array(await windowGeoTiff(window, type, nodata, { write, read }))
    if (type !== 'float32') files[`${stem}.clr`] = styleColourMap(style, source.values, listed + 1)
    files[`${stem}.qml`] = styleQgis(style, source.values, Math.max(listed, 1))
    notes.push({
      stem,
      name: area.name,
      epsg: window.epsg,
      width: window.width,
      height: window.height,
      cellSizeM: windowCellSizeM(window, lat),
      overview: window.overview,
      cells,
      ...(year ? { year } : {}),
    })
  }
  return { files, notes }
}

/** The README beside the files. */
export function rasterReadme(
  source: RasterSource,
  notes: readonly RasterFileNote[],
  { classesNote, format }: { classesNote: string; format?: RasterFormatId },
) {
  const type = source.values?.type ?? 'uint8'
  const unit = source.values?.unit ?? ''
  const scaled = source.values?.scale !== undefined || source.values?.offset !== undefined
  const lines = [
    `${source.label}, saved from PGMaps`,
    '',
    'Files',
    ...notes.map(
      (f) =>
        `  ${f.stem}.tif  ${f.name}${f.year ? ` (${f.year})` : ''}: ${f.width} x ${f.height} cells of about ${cellText(f.cellSizeM)}` +
        `${f.overview ? ` (overview ${f.overview}: the source halved ${f.overview} time${f.overview > 1 ? 's' : ''} to fit)` : ' (full resolution)'}` +
        `, ${((f.cells * f.cellSizeM[0] * f.cellSizeM[1]) / 10_000).toFixed(2)} ha inside the area, ${crsText(f.epsg)}.`,
    ),
    '',
    'What the cells are',
    `  ${source.detail}.`,
    `  ${type === 'float32' ? 'Decimal' : 'Whole'} numbers${unit && unit !== 'class' ? ` in ${unit}` : ' (class codes; the .qml names them)'}, as the source gives them: never corrected.`,
    ...(scaled
      ? [
          `  A cell's ${unit} is cell x ${source.values?.scale ?? 1} + ${source.values?.offset ?? 0} (so ${1 * (source.values?.scale ?? 1) + (source.values?.offset ?? 0)} is stored as 1).`,
        ]
      : []),
    ...(source.values?.nodata?.length ? [`  ${source.values.nodata.join(', ')}: no data in the source.`] : []),
    `  ${SAVE_NODATA[type]} is no data: outside the area you chose.`,
    ...(format ? [`  Saved as GeoTIFF, ${formatDescription(rasterKindOf(source), format)}.`] : []),
    "  Each file is on the source's own grid and CRS, never resampled. ArcGIS Pro and QGIS draw it in place;",
    '  project it with nearest-neighbour resampling if you need its cells in EPSG:3005.',
    '',
    'Colours',
    `  ${classesNote}`,
    ...(type === 'float32'
      ? []
      : [
          '  ArcGIS Pro: the .clr colour map beside each GeoTIFF is the plan’s colours. If the layer opens grey,',
          '  Symbology > Primary symbology: Colormap (or Unique Values) > import the .clr.',
        ]),
    '  QGIS: the .qml beside each GeoTIFF is loaded as the layer’s style when it is added.',
    '',
    'Source',
    `  ${source.credit}.`,
    `  Licence: ${source.licence}.${source.commercial === false ? ' Not for commercial use.' : ''}`,
    `  ${source.page}`,
    '  Keep this credit with any map made from these files. Satellite and model products are evidence for',
    '  review, not an inventory: check them against BC LiDAR and VRI before an operational decision.',
    '',
  ]
  return lines.join('\r\n')
}
