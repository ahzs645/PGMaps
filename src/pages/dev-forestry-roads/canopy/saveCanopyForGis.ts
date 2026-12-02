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
  ethGeoTiffMetadata,
  CHM_EXPORT_MAX_PIXELS,
  type ChmExportArea,
  type ChmExportFileNote,
} from '@/lib/forestry/canopy/chmExport'
import { chmImageryDates } from '@/lib/forestry/canopy/chmView'
import {
  ETH_MAX_LEVEL,
  ethCell,
  ethCellDeg,
  ethCellSizeM,
  ethExportLevel,
  readEthWindow,
} from '@/lib/forestry/canopy/ethTiles'
import { readMetaChm, type LonLatBounds } from '@/lib/forestry/canopy/metaChm'
import { saveFileAs, type SaveFileResult } from '@/lib/saveFile'
import { openChmTiff } from './chmFiles'
import { readEthTile } from './ethFiles'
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
  source = 'meta-chm-v2',
  areas,
  classes,
  classesNote,
  zipName,
  onProgress,
}: {
  /** Meta CHM v2 on its Mercator grid, or ETH 2020 on its lon/lat grid. */
  source?: 'meta-chm-v2' | 'eth-2020'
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
    const level =
      source === 'eth-2020' ? ethExportLevel(bounds, CHM_EXPORT_MAX_PIXELS) && { overview: 0 } : chmExportLevel(bounds)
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
        const read = source === 'eth-2020' ? await readEth(bounds, area) : await readMeta(bounds, area, level.overview)
        const prefix = source === 'eth-2020' ? 'eth-2020' : 'chm-v2'
        let stem = chmFileStem(area.name, prefix)
        for (let n = 2; stems.has(stem); n++) stem = `${chmFileStem(area.name, prefix)}-${n}`
        stems.add(stem)
        const tiff = writeArrayBuffer(read.data, read.metadata) as ArrayBuffer
        zip[`${stem}.tif`] = [new Uint8Array(tiff), { level: 6 }]
        zip[`${stem}.clr`] = strToU8(chmColourMap(classes))
        zip[`${stem}.qml`] = strToU8(chmQgisStyle(classes))
        const imagery = source === 'eth-2020' ? null : dates ? chmImageryDates(bounds, dates) : null
        files.push({
          stem,
          name: area.name,
          width: read.width,
          height: read.height,
          cellSizeM: read.cellSizeM,
          overview: read.overview,
          cells: read.cells,
          ...(source === 'eth-2020' ? { imagery: '2020' } : imagery ? { imagery: canopyYears(imagery) } : {}),
        })
      }
      onProgress?.(plans.length, plans.length)
      zip['README.txt'] = strToU8(chmExportReadme(files, { classesNote, source }))
      return new Blob([zipSync(zip, { level: 0 })], { type: 'application/zip' })
    },
  })
  return { save, files }
}

/** One area of Meta CHM v2, clipped: the window at `overview`, on the source's Mercator grid. */
async function readMeta(bounds: LonLatBounds, area: ChmExportArea, overview: number) {
  const grid = await readMetaChm(bounds, openChmTiff, { overview, maxPixels: CHM_EXPORT_MAX_PIXELS })
  const { cells } = clipCanopyGrid(grid, area.shape)
  return {
    data: grid.data,
    metadata: chmGeoTiffMetadata(grid),
    width: grid.width,
    height: grid.height,
    cellSizeM: [grid.cellM, grid.cellM] as [number, number],
    overview,
    cells,
  }
}

/** One area of ETH 2020, clipped: the finest level that fits, on ETH's own lon/lat grid. */
async function readEth(bounds: LonLatBounds, area: ChmExportArea) {
  const size = ethExportLevel(bounds, CHM_EXPORT_MAX_PIXELS)!
  const window = await readEthWindow(bounds, size.level, readEthTile())
  const cellSizeM = ethCellSizeM(window.level, (bounds[1] + bounds[3]) / 2)
  const { cells } = clipCanopyGrid(
    {
      width: window.width,
      height: window.height,
      data: window.data,
      cellOf: (lon, lat) => {
        const [c, r] = ethCell(lon, lat, window.level)
        return [c - window.col0, r - window.row0]
      },
      cellSizeM,
    },
    area.shape,
  )
  return {
    data: window.data,
    metadata: ethGeoTiffMetadata({ ...window, cellDeg: ethCellDeg(window.level) }),
    width: window.width,
    height: window.height,
    cellSizeM,
    overview: ETH_MAX_LEVEL - window.level,
    cells,
  }
}
