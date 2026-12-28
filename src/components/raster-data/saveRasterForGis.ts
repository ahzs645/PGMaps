/**
 * Saves any raster source over areas for GIS (`src/lib/rasterSources/save.ts`): each area read at the
 * source's own cells where they fit `RASTER_SAVE_MAX_CELLS`, clipped, written with its colour files,
 * and zipped with one README. The save dialog opens in the click; the cells are read after a place is
 * chosen. Browser only.
 */
import { strToU8, zipSync, type Zippable } from 'fflate'
import { readSourceWindows } from '@/lib/rasterSources/read'
import { rasterGisFiles, rasterReadme, type RasterFileNote } from '@/lib/rasterSources/save'
import type { RasterSource, RasterStyle } from '@/lib/rasterSources/types'
import { formatFor, type RasterFormatId } from '@/lib/geotiff/tiffFormats'
import { loadTiffCodecs } from '@/lib/geotiffCodecs'
import { rasterKindOf } from '@/lib/rasterSources/save'
import { shapeBounds, type ClipShape } from '@/lib/rasterSources/window'
import { saveFileAs, type SaveFileResult } from '@/lib/saveFile'
import { rasterDeps } from './rasterDeps'
import { openGeoTiffModule } from '@/lib/geotiff/geotiffModule'

/** The most cells read for one area; a larger one is read from an overview, and the README says so. */
export const RASTER_SAVE_MAX_CELLS = 64_000_000

export interface RasterSaveArea {
  id: string
  name: string
  shape: ClipShape
}

export async function saveRasterForGis({
  source,
  style,
  classesNote,
  areas,
  year,
  files,
  zipName,
  format,
  onProgress,
}: {
  source: RasterSource
  style: RasterStyle
  classesNote: string
  areas: readonly RasterSaveArea[]
  year?: number
  files?: readonly (Blob & { name: string })[]
  zipName: string
  /** The GeoTIFF format chosen; each file is already compressed, so the ZIP only stores it. */
  format?: RasterFormatId
  onProgress?: (done: number, total: number) => void
}): Promise<{ save: SaveFileResult; notes: RasterFileNote[] }> {
  if (!areas.length) throw Error('Choose an area to save.')
  if (source.access.kind === 'none') throw Error(source.unavailable ?? `${source.label} cannot be read here.`)
  const notes: RasterFileNote[] = []
  const save = await saveFileAs({
    suggestedName: zipName,
    type: { mime: 'application/zip', extension: 'zip', description: 'ZIP archive' },
    rememberFolderAs: 'pgmaps-raster-data',
    content: async () => {
      const { writeArrayBuffer, fromArrayBuffer } = await openGeoTiffModule()
      const codecs = format ? await loadTiffCodecs(formatFor(rasterKindOf(source), format)) : undefined
      const zip: Zippable = {}
      for (const [index, area] of areas.entries()) {
        onProgress?.(index, areas.length)
        const windows = await readSourceWindows(
          source,
          shapeBounds(area.shape),
          { maxCells: RASTER_SAVE_MAX_CELLS, year, files },
          rasterDeps(),
        )
        if (!windows.length) continue
        const built = await rasterGisFiles({
          source,
          style,
          windows,
          area,
          year,
          write: writeArrayBuffer as never,
          read: fromArrayBuffer as never,
          format,
          codecs,
        })
        for (const [name, content] of Object.entries(built.files))
          zip[name] =
            typeof content === 'string'
              ? strToU8(content)
              : [content, { level: name.endsWith('.tif') && (!format || format === 'none') ? 6 : 0 }]
        notes.push(...built.notes)
      }
      onProgress?.(areas.length, areas.length)
      if (!notes.length) throw Error(`${source.label} holds no cells over the area chosen.`)
      zip['README.txt'] = strToU8(rasterReadme(source, notes, { classesNote, format }))
      return new Blob([zipSync(zip, { level: 0 })], { type: 'application/zip' })
    },
  })
  return { save, notes }
}
