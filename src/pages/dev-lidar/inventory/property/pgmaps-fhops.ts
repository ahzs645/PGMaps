// FHOPS 1.2.1 tree inventory, based on the tested PGMaps Quesnel export adapter.
// https://github.com/UBC-FRESH/fhops/blob/5b7ad285700313ea49eeb16e848b3cbebb8761c1/docs/reference/tree_inventory.rst
import { strToU8 } from 'fflate'
import { exampleShape, examples } from './grid'
import type { Inventory } from './inventory'

const block = 'Q-All'
const source = 'PGMaps.Quesnel.2024'
const sampleDem =
  'https://nrs.objectstore.gov.bc.ca/gdwuts/093/093b/2024/dem/bc_093b096_xli1m_utm10_20240508_20240509.tif'
const quesnel = examples.find((site) => site.value === 'quesnel')!

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}
function code(s: string) {
  check(typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(s), 'Invalid ID or code: ' + s)
  return s
}
function positive(n: number) {
  check(Number.isFinite(n) && n > 0, 'Expected a positive measurement')
  return n
}

export function fhopsFiles(data: Inventory): Record<string, Uint8Array> {
  const { s, shape, settings } = data
  // This pilot is for the complete bundled Quesnel surface. No cropped,
  // estimated or local raster, or inventory with a species override.
  if (
    s.estimated ||
    settings.species ||
    !s.sources.includes(sampleDem) ||
    JSON.stringify(shape) !== JSON.stringify(exampleShape(quesnel))
  )
    return {}
  const generated = new Date()
  const inventoryId = 'Quesnel-All-' + generated.getTime()
  const seen = new Set<string>()
  const rows = data.cells.flatMap((c) =>
    c.trees.map((t) => {
      const [x, y] = t.xy
      check(t.cell === c.id && t.key === 'T' + t.pixel, 'Cell or pixel key mismatch')
      check(
        Number.isSafeInteger(t.pixel) &&
          t.pixel >= 0 &&
          t.pixel < s.width * s.height &&
          x === s.x + (t.pixel % s.width) + 0.5 &&
          y === s.y - Math.floor(t.pixel / s.width) - 0.5,
        'Coordinates do not match the PGMaps metre grid',
      )
      check(Math.abs(x) > 180 && Math.abs(y) > 90, 'Coordinates resemble longitude/latitude')
      // The metre-cell centre is invariant to cropping or reordering, unlike PGMaps' local pixel index.
      const id = [source, block, Math.floor(x), Math.floor(y)].join(':')
      check(!seen.has(id), 'Duplicate tree ' + id)
      seen.add(id)
      const dbh = positive(t.dbh),
        h = positive(t.h)
      const species = code(t.species || 'UNK')
      const ground = s.ground?.[t.pixel]
      const mark = {
        tree_id: id,
        pg_key: t.key,
        pixel: t.pixel,
        cell: c.id,
        stand: c.stand,
        x_m: x,
        y_m: y,
        dbh_cm: dbh,
        height_m: h,
        species_code: species,
        zone: t.zone,
        crown_area_m2: t.area,
        cell_support: c.support,
        outside: c.outside,
        extrapolated: t.extrapolated,
        dbh_basis: 'modelled',
        height_basis: 'canopy peak',
        species_basis: t.species ? 'stand proxy' : 'unknown',
        zone_basis: settings.zone ? 'settings override' : t.zone ? 'stand proxy' : 'unknown',
        confidence_basis: 'unknown, zero placeholder',
        field_reference: null,
        original: { dbh_cm: t.dbh, height_m: t.h, species: t.species },
      }
      // Every text field in CSV is restricted to the ID/code alphabet, plus adapter-generated colons.
      const csv = [id, block, x, y, species, dbh, h, 'other', 0, Number.isFinite(ground) ? ground : '', source].join(
        ',',
      )
      return { mark, csv }
    }),
  )
  if (!rows.length) return {}
  rows.sort((a, b) => (a.mark.tree_id < b.mark.tree_id ? -1 : 1))
  const csv =
    [
      'tree_id,block_id,x_m,y_m,species_code,dbh_cm,height_m,status,confidence,elevation_m,source_id',
      ...rows.map((r) => r.csv),
    ].join('\n') + '\n'
  const metadata = {
    schema_version: 'fhops.tree.inventory.v1',
    inventory_id: inventoryId,
    source_id: source,
    producer: 'PGMaps property inventory adapter',
    generated_utc: generated.toISOString(),
    method: 'Mapped canopy peaks only. See provenance.json for measurement sources.',
    crs: 'EPSG:3005',
    units: { x_y: 'm', elevation: 'm', dbh: 'cm', height: 'm', crown_radius: 'm' },
    review_status: 'not_reviewed',
    block_ids: [block],
    tree_count: rows.length,
    caveats: [
      'Peak locations are raster cell centres. DBH is modelled. Species may be a proxy.',
      'An unknown status is other. A missing confidence is encoded as zero. See provenance.json.',
      'Review candidates and model-expanded cohorts are excluded. No harvest marking is inferred.',
      'PGMaps bucking and FHOPS reference volumes are separate estimates.',
    ],
  }
  const provenance = {
    inventory_id: inventoryId,
    source_id: source,
    block_id: block,
    crs: 'EPSG:3005',
    review_status: metadata.review_status,
    trees: rows.map((r) => r.mark),
  }
  return {
    'fhops/inventory.csv': strToU8(csv),
    'fhops/inventory.meta.json': strToU8(JSON.stringify(metadata, null, 2) + '\n'),
    'fhops/provenance.json': strToU8(JSON.stringify(provenance, null, 2) + '\n'),
  }
}
