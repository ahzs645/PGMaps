/** Timber sales as files: a table for a spreadsheet, and a shapefile with the same columns. DOM-free. */
import { toCsv } from '@pgmaps/geo-toolkit/export'
import { blockAreaHa } from '@/lib/forestry/blockSheet/blockFacts'
import { layersFromGeoJson, shapeLayerFromGisLayer } from '@/lib/gis/layers'
import { writeShapefile } from '@/lib/gis/shapefile'
import { offerLabel } from '../../block-planning/sales'
import { VERDICTS } from '../rulings'
import type { SaleRow } from './saleFacts'

const topicsOf = (row: SaleRow, blockId: string, verdict: 'short' | 'settle') =>
  row.open
    .filter((o) => o[verdict].some((b) => b.id === blockId))
    .map((o) => o.label)
    .join('; ')

/** One row a block. Volume is an inventory estimate, so its column says so. */
export function salesCsv(rows: readonly SaleRow[], schedule: string) {
  return toCsv(
    [
      'timber_sale',
      'offer',
      'block',
      'schedule',
      'harvest_year',
      'gross_ha',
      'volume_m3_inventory',
      'rules',
      'falls_short_on',
      'left_to_settle',
    ],
    rows.flatMap((row) =>
      row.blocks.map((b) => ({
        timber_sale: row.sale.name,
        offer: row.sale.offer ? offerLabel(row.sale.offer) : '',
        block: b.name,
        schedule,
        harvest_year: b.year,
        gross_ha: b.hectares.toFixed(2),
        volume_m3_inventory: b.volume ?? '',
        rules: VERDICTS[b.verdict],
        falls_short_on: topicsOf(row, b.id, 'short'),
        left_to_settle: topicsOf(row, b.id, 'settle'),
      })),
    ),
  )
}

/**
 * The parts of a shapefile in longitude and latitude. A shapefile record holds one polygon here, so a
 * block in several pieces is several records, each with its own hectares and its share of the volume:
 * the columns still add up to the sale.
 */
export function salesShapefile(rows: readonly SaleRow[], name: string): Record<string, Uint8Array> {
  const features = rows.flatMap((row) =>
    row.blocks.flatMap((b) => {
      const pieces: GeoJSON.Polygon[] =
        b.geometry.type === 'Polygon'
          ? [b.geometry]
          : b.geometry.coordinates.map((coordinates) => ({ type: 'Polygon', coordinates }))
      const areas = pieces.map(blockAreaHa)
      const total = areas.reduce((sum, a) => sum + a, 0)
      return pieces.map(
        (geometry, i): GeoJSON.Feature => ({
          type: 'Feature',
          geometry,
          properties: {
            LICENCE_ID: row.sale.name,
            BLOCK_ID: b.name,
            CUT_YEAR: b.year,
            GROSS_HA: Number(areas[i].toFixed(2)),
            VOLUME_M3: b.volume === undefined ? null : Math.round((b.volume * areas[i]) / total),
            OFFER_FY: row.sale.offer?.fiscal ?? null,
            OFFER_QTR: row.sale.offer?.quarter ?? null,
            RULES: VERDICTS[b.verdict],
          },
        }),
      )
    }),
  )
  const [layer] = layersFromGeoJson({ type: 'FeatureCollection', features }, { name }).layers
  if (!layer) throw Error('No block in these sales is cut in this schedule.')
  return writeShapefile(shapeLayerFromGisLayer(layer).layer)
}
