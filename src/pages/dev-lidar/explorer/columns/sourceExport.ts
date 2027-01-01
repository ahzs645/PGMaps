import { csvRows } from '@pgmaps/geo-toolkit/export'
import type { Cloud } from '../cloud'
import { countLegend, type CountScale } from './sourceScale'
import type { SourceVoxelsData } from './sourceGrid'
import { sourceCell } from './sourceScene'

type Source = Pick<Cloud, 'id' | 'source' | 'crs'>
export const productId = ({ id }: Source) => (id === 'nazko' ? '3794' : id)

/** Bound transient strings on the largest source grid and yield during long downloads. */
export async function sourceCsv(cloud: Source, data: SourceVoxelsData, indices: Uint32Array) {
  const header = [
    '3dtrees_dataset',
    'epsg',
    'grid_id',
    'column',
    'row',
    'band',
    'east_center_m',
    'north_center_m',
    'edge_m',
    'lower_m_above_dtm',
    'upper_m_above_dtm',
    'point_count',
    'source_doi',
  ]
  const chunks: BlobPart[] = [header.join(',') + '\r\n']
  const product = productId(cloud)
  for (let start = 0; start < indices.length; start += 4096) {
    const rows: unknown[][] = []
    const end = Math.min(start + 4096, indices.length)
    for (let i = start; i < end; i++) {
      const b = sourceCell(data, indices[i])
      rows.push([
        product,
        cloud.crs,
        b.id,
        b.x,
        b.y,
        b.level,
        b.east,
        b.north,
        data.summary.voxel_size_m[0],
        b.bottom,
        b.top,
        b.count,
        cloud.source,
      ])
    }
    chunks.push(new Blob([csvRows(rows, { quote: 'needed' }), '\r\n']))
    if (end % 16384 === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0))
  }
  return new Blob(chunks, { type: 'text/csv;charset=utf-8' })
}

/** Keep scope, count scale and credit with the PNG, even when viewed outside PGMaps. */
export async function sourcePng(
  snapshot: Blob,
  cloud: Cloud,
  scale: CountScale,
  scope: string,
  filter: string,
  overlay?: string,
) {
  const bitmap = await createImageBitmap(snapshot)
  const canvas = document.createElement('canvas')
  try {
    const unit = Math.max(1, Math.min(bitmap.width / 800, 2))
    canvas.width = Math.max(640, bitmap.width)
    canvas.height = bitmap.height + Math.ceil((overlay ? 166 : 144) * unit)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('Unable to annotate the scene.')
    ctx.fillStyle = '#0b1821'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, (canvas.width - bitmap.width) / 2, 0)
    ctx.translate(0, bitmap.height)
    ctx.scale(unit, unit)
    const width = canvas.width / unit
    const text = (value: string, y: number, bold = false) => {
      ctx.font = (bold ? '600 16px' : '13px') + ' sans-serif'
      ctx.fillStyle = bold ? '#f8fafc' : '#d3e6ed'
      ctx.fillText(value, 20, y, width - 40)
    }
    text(cloud.label + ' · published occupied voxels · EPSG:' + cloud.crs, 21, true)
    text(scope, 43)
    text(filter, 63)
    const ramp = ctx.createLinearGradient(20, 0, 250, 0)
    for (let i = 0; i <= 32; i++) ramp.addColorStop(i / 32, scale.stop(i / 32))
    ctx.fillStyle = ramp
    ctx.fillRect(20, 77, 230, 10)
    ctx.font = '13px sans-serif'
    ctx.fillStyle = '#d3e6ed'
    ctx.fillText(countLegend(scale), 265, 87, width - 285)
    if (overlay) text(overlay, 110)
    text(
      'Liam A.K. Irwin · ' + cloud.source + ' · CC BY 4.0 · 3Dtrees.earth #' + productId(cloud) + ' · PGMaps',
      overlay ? 141 : 119,
    )
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('PNG encoding failed.'))), 'image/png'),
    )
  } finally {
    bitmap.close()
  }
}
