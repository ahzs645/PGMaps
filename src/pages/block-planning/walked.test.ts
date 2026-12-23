import { expect, it } from 'vitest'
import { closeWalked } from './walked'
import { readPlanFiles } from './readFiles'
import { importBlocks } from './imports'
import { emptyPlan } from './fieldPlan'

const lines = (...paths: number[][][]) => ({
  type: 'FeatureCollection' as const,
  features: paths.map((coordinates) => ({
    type: 'Feature' as const,
    properties: { name: 'Edge' },
    geometry: { type: 'LineString' as const, coordinates },
  })),
})
const loop = [
  [-122.5, 54],
  [-122.49, 54],
  [-122.49, 54.005],
  [-122.5, 54.005],
  [-122.5, 54.0002],
]

it('closes a walked boundary whose ends nearly meet, and says how far apart they were', () => {
  const { collection, closed, widestGap, open } = closeWalked(lines(loop))
  expect([closed, open]).toEqual([1, 0])
  expect(widestGap).toBeGreaterThan(20)
  expect(widestGap).toBeLessThan(25)
  expect(collection.features[0].geometry).toEqual({ type: 'Polygon', coordinates: [[...loop, loop[0]]] })
})

it('leaves a line that does not come back as a line', () => {
  const { collection, closed, open } = closeWalked(lines(loop.slice(0, 4), loop.slice(0, 2)))
  expect([closed, open]).toEqual([0, 2])
  expect(collection.features.every((f) => f.geometry.type === 'LineString')).toBe(true)
})

const gpx = `<gpx xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="54" lon="-122.5"><name>Truck</name></wpt><trk><name>North block</name><trkseg>${loop
  .map(([lon, lat]) => `<trkpt lat="${lat}" lon="${lon}"/>`)
  .join('')}</trkseg></trk></gpx>`
it('reads a GPS track as a block, with its name', async () => {
  const read = await readPlanFiles([new File([gpx], 'walk.gpx')], true)
  expect([read.closed, read.left]).toEqual([1, 1])
  const { plan, added } = importBlocks(emptyPlan(), read.data, read.name)
  expect(added).toHaveLength(1)
  expect(plan.blocks[0].name).toBe('North block')
})

const kml = `<kml><Placemark><name>Hill 4</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${[...loop, loop[0]]
  .map((c) => c.join(','))
  .join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></kml>`
it('reads a Google Earth polygon as a block', async () => {
  const read = await readPlanFiles([new File([kml], 'hill.kml')], true)
  const { plan } = importBlocks(emptyPlan(), read.data, read.name)
  expect(plan.blocks.map((b) => b.name)).toEqual(['Hill 4'])
})
