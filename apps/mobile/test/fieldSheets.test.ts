import { PDFDocument, degrees } from 'pdf-lib'
import { it, expect } from 'vitest'
import { addMapViewports, WEB_MERCATOR_WKT, type MapViewport } from '@/lib/geoPdf/writeViewport'
import { checkSize, inspectSheets, boundsOf, onSheet, sheetLabel, validSheet } from '../src/field/sheets'
import { gridLabel, positionFromInput, type Position } from '../src/field/coordinates'
import { sheetStyle } from '../src/field/sheetStyle'
import { parseAppState, EMPTY_STATE } from '../src/storage/state'
import { makeObservation } from '../src/observations/model'
import { observationsKml } from '../src/observations/exportKml'

const viewport: MapViewport = {
  bbox: [40, 100, 360, 500],
  page: 0,
  corners: [
    [-122.76, 53.921],
    [-122.74, 53.921],
    [-122.74, 53.907],
    [-122.76, 53.907],
  ],
  wkt: WEB_MERCATOR_WKT,
}
async function document(pages = 1, rotate = 0) {
  const pdf = await PDFDocument.create()
  for (let i = 0; i < pages; i++) pdf.addPage([400, 600]).setRotation(degrees(rotate))
  return pdf.save()
}
it('reads the web writer’s sheet series, keeps the registered area and restores a local map by id', async () => {
  const result = await inspectSheets(await addMapViewports(await document(2), [viewport, { ...viewport, page: 1 }]))
  expect(result.pages.map((p) => p.registration.page)).toEqual([1, 2])
  const p = result.pages[0]
  expect(p.box).toEqual([0.1, 1 / 6, 0.8, 2 / 3])
  expect(p.height * p.width).toBeLessThanOrEqual(9000000)
  const sheet = {
    ...p.registration,
    id: '4715609e-a086-4986-a238-82c5b87019d1',
    name: 'Synthetic grid',
    addedAt: '2026-01-01',
    bytes: 256,
  }
  expect(validSheet(sheet)).toBe(true)
  expect(validSheet({ ...sheet, id: '../../bad' })).toBe(false)
  expect(boundsOf(sheet.corners)[0]).toBeCloseTo(-122.76, 5)
  expect(onSheet(sheet, [-122.75, 53.914])).toBe(true)
  expect(onSheet(sheet, [-122.8, 53.914])).toBe(false)
  const basemap = { kind: 'pdf', id: sheet.id }
  const restore = (sheets: unknown[]) => parseAppState(JSON.stringify({ ...EMPTY_STATE, basemap, sheets }))
  expect(restore([sheet]).basemap).toEqual(basemap)
  expect(sheetLabel(sheet)).toBe('Synthetic grid · p. 1')
  const tiff = { ...sheet, format: 'geotiff' as const, crs: 'EPSG:3005', errorM: 0.13 }
  expect(restore([tiff]).sheets).toEqual([tiff])
  expect(restore([tiff]).basemap).toEqual(basemap)
  expect(sheetLabel(tiff)).toBe('Synthetic grid · GeoTIFF')
  for (const invalid of [{ format: 'unknown' }, { page: 2 }, { errorM: 3.1 }])
    expect(restore([{ ...tiff, ...invalid }]).basemap).toEqual({ kind: 'online' })
  expect(restore([]).basemap).toEqual({ kind: 'online' })
  expect(JSON.stringify(sheetStyle('file:///test.jpg', sheet.corners))).not.toContain('http')
})
it('refuses unsupported layouts, unregistered and oversized files', async () => {
  expect(() => checkSize(32000001)).toThrow(/32 MB/)
  await expect(inspectSheets(await document())).rejects.toThrow()
  await expect(inspectSheets(await document(9))).rejects.toThrow(/8/)
  await expect(inspectSheets(await addMapViewports(await document(1, 90), [viewport]))).rejects.toThrow(/rotated/)
  await expect(
    inspectSheets(await addMapViewports(await document(), [{ ...viewport, bbox: [10, 10, 600, 500] }])),
  ).rejects.toThrow(/cuts off/)
  await expect(
    inspectSheets(
      await addMapViewports(await document(), [
        {
          ...viewport,
          corners: [
            [-122.76, 53.921],
            [-121, 53.9],
            [-122.74, 53.907],
            [-122.76, 53.907],
          ],
        },
      ]),
    ),
  ).rejects.toThrow()
})
it('records a structured category without changing notes or check IDs and shows WGS84 UTM', () => {
  expect(gridLabel([-123, 0])).toContain('10N · 500000 E · 0 N')
  expect(gridLabel([3, -1])).toContain('31S')
  expect(gridLabel([0, 86])).toBeUndefined()
  const o = makeObservation(
    { issueId: null, checkId: null, coordinate: [-123, 0], source: 'map', category: 'Crossing', note: 'Test' },
    'grid',
    new Date(),
  )
  const observations = parseAppState(JSON.stringify({ ...EMPTY_STATE, observations: [o] })).observations
  expect(observations[0]).toEqual(o)
  expect(observationsKml({ observations, issues: [], exportedAt: o.recordedAt })).toContain('Crossing')
})

it('validates typed coordinates and clears GPS accuracy only after a change', () => {
  const fix: Position = { coordinate: [-122.5, 53.5], source: 'gps', accuracyM: 8 }
  expect(positionFromInput(fix)).toBe(fix)
  expect(positionFromInput(fix, { latitude: '53,5', longitude: '−122.50' })).toBe(fix)
  expect(positionFromInput(fix, { latitude: '53.75000004', longitude: '-121' })).toEqual({
    source: 'map',
    coordinate: [-121, 53.75],
  })
  for (const latitude of ['', '85', '90', '53..25', '1e1', 'N54', '-'])
    expect(positionFromInput(fix, { latitude, longitude: '-121' })).toBeUndefined()
  expect(positionFromInput(fix, { latitude: '53.1', longitude: '181' })).toBeUndefined()
})
