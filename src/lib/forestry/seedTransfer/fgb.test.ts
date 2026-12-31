// The reader against FlatGeobuf files GDAL wrote (`scripts/forestry/seed-transfer/make-fgb-fixtures.py`):
// synthetic rows, an independent writer, Hilbert-sorted with a three-level packed R-tree.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { levelBounds, queryFgb, readHeader, searchIndex, type ReadRange } from './fgb'
import { pointInPolygons } from '@/lib/geo/pointInRing'

function fileRanges(name: string) {
  const bytes = new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)))
  const asked: [number, number][] = []
  const read: ReadRange = async (start, end) => {
    asked.push([start, end])
    return bytes.slice(start, Math.min(end, bytes.length))
  }
  return { bytes, read, asked }
}

const box = (x: number) => ({ minX: x - 1, minY: -1, maxX: x + 1, maxY: 1 })

describe('FlatGeobuf reader', () => {
  it('lays out the packed R-tree levels as flatgeobuf does', () => {
    expect(levelBounds(39, 16)).toEqual([
      [4, 43],
      [1, 4],
      [0, 1],
    ])
    expect(levelBounds(1, 16)).toEqual([
      [1, 2],
      [0, 1],
    ])
  })

  it('reads the header GDAL wrote', async () => {
    const { read } = fileRanges('cbst-table.fgb')
    const header = await readHeader(read)
    expect(header.featuresCount).toBe(39)
    expect(header.indexNodeSize).toBe(16)
    expect(header.geometryType).toBe(1)
    expect(header.columns.map((c) => c.name)).toEqual([
      'BECvar_site',
      'BECvar_seed',
      'HTp_pred',
      'Sp_suit_site',
      'Seedlot',
      'Rank',
      'Score',
    ])
  })

  it('finds one variant’s rows by its box and reads every attribute type', async () => {
    const { read } = fileRanges('cbst-table.fgb')
    const rows = await queryFgb(read, box(10))
    expect(rows).toHaveLength(13)
    expect(new Set(rows.map((row) => row.properties.BECvar_site))).toEqual(new Set(['BBBb']))
    const s7 = rows.find((row) => row.properties.BECvar_seed === 'S7')!
    expect(s7.properties).toMatchObject({ HTp_pred: '0.9600', Seedlot: '2006', Rank: 6, Score: 1.5 })
    expect(s7.point).toEqual([10, 0])
    // Every seed once.
    expect(new Set(rows.map((row) => row.properties.BECvar_seed)).size).toBe(13)
  })

  it('returns nothing for a box no feature meets', async () => {
    const { read } = fileRanges('cbst-table.fgb')
    expect(await queryFgb(read, box(55))).toEqual([])
  })

  it('reads only the index nodes the search needs', async () => {
    const { read, asked, bytes } = fileRanges('cbst-table.fgb')
    const header = await readHeader(read)
    asked.length = 0
    const offsets = await searchIndex(read, header, box(0))
    expect(offsets).toHaveLength(13)
    const indexBytes = asked.reduce((sum, [a, b]) => sum + (b - a), 0)
    expect(indexBytes).toBeLessThan(header.featuresStart - header.indexStart)
    expect(header.featuresStart).toBeLessThan(bytes.length)
  })

  it('reads polygons with holes and multipolygon parts', async () => {
    const { read } = fileRanges('bec-polygons.fgb')
    const all = await queryFgb(read, { minX: -180, minY: -90, maxX: 180, maxY: 90 })
    const byLabel = new Map(all.map((f) => [f.properties.map_label, f]))
    expect([...byLabel.keys()].sort()).toEqual(['CWHxm1', 'SBSdw3', 'SBSmh'])
    expect(byLabel.get('SBSmh')!.polygons).toHaveLength(1)
    expect(byLabel.get('SBSmh')!.polygons[0]).toHaveLength(2)
    expect(byLabel.get('SBSdw3')!.polygons).toHaveLength(2)
    const sbs = byLabel.get('SBSmh')!.polygons
    expect(pointInPolygons(-122.8, 54.2, sbs)).toBe(true)
    expect(pointInPolygons(-122.5, 54.5, sbs)).toBe(false) // in the hole
    expect(pointInPolygons(-122.5, 54.5, byLabel.get('SBSdw3')!.polygons)).toBe(true)
    expect(pointInPolygons(-119.5, 54.5, byLabel.get('SBSdw3')!.polygons)).toBe(true)
  })

  it('refuses a file that is not FlatGeobuf', async () => {
    const read: ReadRange = async () => new TextEncoder().encode('<!doctype html>')
    await expect(readHeader(read)).rejects.toThrow(/Not a FlatGeobuf/)
  })
})
