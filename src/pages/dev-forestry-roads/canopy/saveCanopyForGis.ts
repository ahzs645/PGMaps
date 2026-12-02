/**
 * Saves Meta CHM v2 over areas for GIS (`chmExport.ts`): each area read from the same files the plan
 * draws (`chmFiles.ts`), clipped to its shape, written as a GeoTIFF with an ArcGIS colour map and a
 * QGIS style beside it, all in one ZIP with a README. The save dialog opens first, in the click, and
 * the files are read once a place is chosen. Browser only.
 */
import { strToU8, zipSync, type Zippable } from 'fflate'
import type { RasterClass } from '@/lib/forestry/blockSheet/styles'
import {
  chmColourMap,
  chmExportBounds,
  chmExportLevel,
  chmExportReadme,
  chmFileStem,
  chmGeoTiffMetadata,
  chmQgisStyle,
  clipCanopyGrid,
  CHM_EXPORT_MAX_PIXELS,
  type ChmExportArea,
  type ChmExportFileNote,
} from '@/lib/forestry/canopy/chmExport'
import { chmImageryDates } from '@/lib/forestry/canopy/chmView'
import { readMetaChm } from '@/lib/forestry/canopy/metaChm'
import { saveFileAs, type SaveFileResult } from '@/lib/saveFile'
import { openChmTiff } from './chmFiles'
import { loadDates, type CanopyDates } from './useCanopyHeight'

export const canopyYears = (d: Pick<CanopyDates, 'from' | 'to'>) => {
  const [a, b] = [d.from.slice(0, 4), d.to.slice(0, 4)]
  return a === b ? a : `${a}–${b}`
}

export interface CanopySaveResult {
  save: SaveFileResult
  files: ChmExportFileNote[]
}

/**
 * Reads, clips and zips `areas`, after the person has chosen where the ZIP goes. `classesNote` says in
 * the README which colours the files carry. Refuses an area too large even for the coarsest overview.
 */
export async function saveCanopyForGis({
  areas,
  classes,
  classesNote,
  zipName,
  onProgress,
}: {
  areas: readonly ChmExportArea[]
  classes: readonly RasterClass[]
  classesNote: string
  zipName: string
  onProgress?: (done: number, total: number) => void
}): Promise<CanopySaveResult> {
  if (!areas.length) throw Error('Choose an area to save.')
  // Checked before the dialog opens, so a refusal never follows a chosen place.
  const plans = areas.map((area) => {
    const bounds = chmExportBounds(area.shape)
    const level = chmExportLevel(bounds)
    if (!level) throw Error(`${area.name} is too large to save; choose a smaller area.`)
    return { area, bounds, level }
  })
  const files: ChmExportFileNote[] = []
  const save = await saveFileAs({
    suggestedName: zipName,
    type: { mime: 'application/zip', extension: 'zip', description: 'ZIP archive' },
    rememberFolderAs: 'pgmaps-canopy-height',
    content: async () => {
      const { writeArrayBuffer } = await import('geotiff')
      const dates = await loadDates().catch(() => null)
      const zip: Zippable = {}
      const stems = new Set<string>()
      for (const [index, { area, bounds, level }] of plans.entries()) {
        onProgress?.(index, plans.length)
        const grid = await readMetaChm(bounds, openChmTiff, {
          overview: level.overview,
          maxPixels: CHM_EXPORT_MAX_PIXELS,
        })
        const { cells } = clipCanopyGrid(grid, area.shape)
        let stem = chmFileStem(area.name)
        for (let n = 2; stems.has(stem); n++) stem = `${chmFileStem(area.name)}-${n}`
        stems.add(stem)
        const tiff = writeArrayBuffer(grid.data, chmGeoTiffMetadata(grid)) as ArrayBuffer
        zip[`${stem}.tif`] = [new Uint8Array(tiff), { level: 6 }]
        zip[`${stem}.clr`] = strToU8(chmColourMap(classes))
        zip[`${stem}.qml`] = strToU8(chmQgisStyle(classes))
        const imagery = dates ? chmImageryDates(bounds, dates) : null
        files.push({
          stem,
          name: area.name,
          width: grid.width,
          height: grid.height,
          cellM: grid.cellM,
          overview: level.overview,
          cells,
          ...(imagery ? { imagery: canopyYears(imagery) } : {}),
        })
      }
      onProgress?.(plans.length, plans.length)
      zip['README.txt'] = strToU8(chmExportReadme(files, { classesNote }))
      return new Blob([zipSync(zip, { level: 0 })], { type: 'application/zip' })
    },
  })
  return { save, files }
}
