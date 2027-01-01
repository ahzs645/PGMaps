import { downloadBlob } from '@/lib/download'
import type { Figure } from './figure'
import { figureTemplate } from './model'

export const FORMATS = {
  qgz: 'Editable QGIS project (.qgz)',
  svg: 'Vector figure (.svg)',
  png: 'High-resolution image (.png)',
  pdf: 'Vector PDF (embedded fonts)',
  'pdf-raster': 'Print PDF (raster)',
  qpt: 'QGIS print layout (.qpt)',
  json: 'PGMaps template (.json)',
  data: 'Analysis data',
  zip: 'Project, styles & data (.zip)',
} as const
export type ExportFormat = keyof typeof FORMATS

/** Canvas encoders default to 96 dpi. Replace or insert the physical pixel-size chunk without resampling. */
export function pngWithDpi(png: Uint8Array, dpi: number) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  let start = 8
  while (start + 12 <= png.length) {
    const type = view.getUint32(start + 4)
    if (type === 0x70485973 || type === 0x49444154) break // pHYs or IDAT
    start += view.getUint32(start) + 12
  }
  if (start + 12 > png.length) throw Error('The browser did not return a valid PNG.')
  const after = view.getUint32(start + 4) === 0x70485973 ? start + view.getUint32(start) + 12 : start
  const chunk = new Uint8Array(21)
  const header = new DataView(chunk.buffer)
  header.setUint32(0, 9)
  header.setUint32(4, 0x70485973)
  header.setUint32(8, Math.round(dpi / 0.0254))
  header.setUint32(12, Math.round(dpi / 0.0254))
  chunk[16] = 1
  let crc = -1
  for (const byte of chunk.subarray(4, 17)) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  header.setUint32(17, ~crc)
  const out = new Uint8Array(png.length + chunk.length - (after - start))
  out.set(png.subarray(0, start))
  out.set(chunk, start)
  out.set(png.subarray(after), start + chunk.length)
  return out
}

export async function exportFile(figure: Figure, format: ExportFormat): Promise<{ blob: Blob; extension: string }> {
  const { analysis: a, page, svg } = figure
  const { width, height } = figure
  const make = (data: BlobPart, type: string, extension: string = format) => ({
    blob: new Blob([data], { type }),
    extension,
  })
  if (format === 'svg') return make(svg, 'image/svg+xml')
  if (format === 'json') return make(figureTemplate(a.options), 'application/json')
  if (format === 'pdf') {
    const { vectorPdf } = await import('./pdf')
    return {
      blob: await vectorPdf(svg, width, height, a.options.title, figure.study?.attribution ?? a.caption),
      extension: 'pdf',
    }
  }
  if (format === 'png' || format === 'pdf-raster') {
    const { rasterizeChart } = await import('@pgmaps/geo-toolkit/visualizations/react')
    const png = await rasterizeChart(
      { blob: make(svg, 'image/svg+xml').blob, width, height },
      'image/png',
      a.options.dpi / 25.4,
    )
    const bytes = new Uint8Array(await png.arrayBuffer())
    if (format === 'png') return make(pngWithDpi(bytes, a.options.dpi), 'image/png')
    const { jsPDF } = await import('jspdf')
    const pdf = new jsPDF({
      unit: 'mm',
      orientation: width > height ? 'landscape' : 'portrait',
      format: [width, height],
      compress: true,
    })
    pdf.setProperties({ title: a.options.title, subject: figure.study?.attribution ?? a.caption, creator: 'PGMaps' })
    pdf.addImage(bytes, 'PNG', 0, 0, width, height, undefined, 'FAST')
    return { blob: pdf.output('blob'), extension: 'pdf' }
  }
  const { qgisProject, qgisFiles, dataFile } = await import('./qgis')
  if (format === 'data') {
    const data = dataFile(a, a.result)
    return typeof data === 'string' ? make(data, 'application/geo+json', 'geojson') : make(data, 'image/tiff', 'tif')
  }
  if (format === 'qpt') return make(qgisFiles(a, page, figure).qpt, 'application/xml')
  if (format === 'qgz') return make(new Uint8Array(await qgisProject(a, page, figure)), 'application/octet-stream')
  const { publicationArchive } = await import('./archive')
  return make(new Uint8Array(await publicationArchive(figure)), 'application/zip')
}

export async function downloadFigure(figure: Figure, format: ExportFormat, signal?: AbortSignal) {
  const { blob, extension } = await exportFile(figure, format)
  if (signal?.aborted) throw Error('Export cancelled.')
  const { title, method, design } = figure.analysis.options
  const base =
    title
      .trim()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 72) || 'publication'
  const filename = `${base}-${design === 'map' ? method : design}.${extension}`
  downloadBlob(blob, filename)
  return { filename, bytes: blob.size }
}
