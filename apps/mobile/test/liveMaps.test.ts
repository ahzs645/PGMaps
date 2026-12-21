import { parcelTileURL, parcelManifestURL, validateParcelManifest, type ParcelManifest } from '@/maps/parcelmap/release'
import { readPmtilesHeader, PMTILES_HEADER_BYTES } from '../src/basemap/pmtilesHeader'
import { readCityCadastre, cadastreZones } from '@/maps/bcassessment/bylaws/cadastre'
import { expect, it } from 'vitest'
import { featureDetails, resultSubtitle } from '@/lib/mapApps/featureDetails'
import { MAP_APPS } from '@/lib/mapApps/catalogue'
import { defaultChoice, mapColours } from '@/lib/mapApps/colours'
import { displayedColumns, resultTable, tableSelection } from '@/lib/mapApps/resultTable'
import { readDataset } from '../src/maps/datasets'

// Opt in only. Read the real published inputs sequentially, including gzipped data, never in CI.
it.skipIf(process.env.PGMAPS_LIVE_MAPS !== '1')(
  'reads each published map source',
  async () => {
    for (const { id } of MAP_APPS) {
      const c = new AbortController()
      const timer = setTimeout(() => c.abort(), 45000)
      try {
        if (id === 'parcelmap') {
          const manifest = await fetch(parcelManifestURL, { signal: c.signal })
          expect(manifest.ok).toBe(true)
          const release = validateParcelManifest((await manifest.json()) as ParcelManifest)
          const reply = await fetch(parcelTileURL, {
            signal: c.signal,
            headers: { Range: 'bytes=0-' + (PMTILES_HEADER_BYTES - 1) },
          })
          expect(reply.status).toBe(206)
          expect(readPmtilesHeader(new Uint8Array(await reply.arrayBuffer())).tileType).toBe('mvt')
          console.log(id, release.featureCount, 'candidate parcels · vector tiles')
          continue
        }
        const { places, note } = await readDataset(id, c.signal)
        console.log(id, places.length, note?.slice(0, 48) ?? '')
        expect.soft(places.length, id).toBeGreaterThan(0)
        for (const p of new Map(places.map((p) => [p.layer, p])).values()) {
          const details = featureDetails(id, p)
          expect.soft(details.title, id).toBeTruthy()
          expect.soft(resultSubtitle(id, p), id).toBeTruthy()
        }
        const colours = mapColours(id, places, defaultChoice(id, places))
        expect
          .soft(
            colours.bins.reduce((sum, b) => sum + b.count, 0),
            id + ' legend count',
          )
          .toBe(places.length)
        expect
          .soft(
            colours.keys.every((k) => !!k.label && !!k.color),
            id + ' legend and paint',
          )
          .toBe(true)
        console.log(id, 'legend', colours.bins.length, 'classes', [...new Set(colours.bins.map((k) => k.symbol))])
        const table = resultTable(places, places, colours)
        const columns = displayedColumns(table)
        expect.soft(new Set(columns.map((column) => column.id)).size, id + ' column IDs').toBe(columns.length)
        expect.soft(table.rows.length, id + ' table rows').toBe(places.length)
        expect
          .soft(
            table.rows.every((row, i) => row.place === places[i] && row.cells.length === columns.length),
            id + ' selectable rows',
          )
          .toBe(true)
        for (const layer of table.layers) {
          const selected = tableSelection(table, '', layer)
          expect.soft(selected[0]?.place, id + ' layer ' + layer).toBe(places.find((place) => place.layer === layer))
        }
        expect
          .soft(
            places.every((p) => typeof p.title === 'string' && p.detail.every((d) => typeof d === 'string')),
            id + ' labels',
          )
          .toBe(true)
        if (id !== 'projects')
          expect
            .soft(
              places.some((p) => !!p.geometry),
              id,
            )
            .toBe(true)
        if (id === 'explorer') expect.soft(note).toBeUndefined()
      } catch (e) {
        console.warn(id, String(e).slice(0, 180))
        expect.soft(false, id).toBe(true)
      } finally {
        clearTimeout(timer)
      }
    }
  },
  300000,
)

it.skipIf(process.env.PGMAPS_LIVE_MAPS !== '1')(
  'checks the City parcel service and zoning attribute',
  async () => {
    const parcels = await readCityCadastre('013661442', AbortSignal.timeout(15000))
    expect(parcels.length).toBeGreaterThan(0)
    expect(cadastreZones(parcels).length).toBeGreaterThan(0)
  },
  20000,
)
