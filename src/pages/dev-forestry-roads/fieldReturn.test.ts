import { it, expect } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { parseFieldReview } from './fieldReview'
import { readFieldReturn } from './fieldReturn'

function returned(id: string, image?: number) {
  const xml = `<kml><Placemark id="obs-${id}"><name>${id}</name><ExtendedData><Data name="obs_id"><value>${id}</value></Data><Data name="position"><value>GPS</value></Data><Data name="photo"><value>photos/p.jpg</value></Data></ExtendedData><Point><coordinates>-122,54</coordinates></Point></Placemark></kml>`
  if (!image) return new File([xml], 'return.kml')
  return new File(
    [
      new Uint8Array(
        zipSync({
          'doc.kml': strToU8(xml),
          'photos/p.jpg': new Uint8Array([255, 216, 255, image]),
          'notes.txt': strToU8('crew'),
        }),
      ),
    ],
    'return.kmz',
  )
}
it('adds a photo to a prior KML-only return and retains separate same-name files across project reloads', async () => {
  const first = await readFieldReturn(undefined, returned('1'))
  const state = { issues: [], observations: first.read.added }
  const retry = await readFieldReturn(state, returned('1', 1))
  expect(retry.read.duplicates).toBe(1)
  expect(retry.separateFiles).toBe(1)
  expect(retry.photos.get(first.read.added[0].id)).toBe('data:image/jpeg;base64,/9j/AQ==')
  const next = await readFieldReturn(state, returned('2', 2))
  expect(next.read.added).toHaveLength(1)
  const merged = [...first.read.added, ...next.read.added].map((o) => ({
    ...o,
    photoData: retry.photos.get(o.id) ?? next.photos.get(o.id),
  }))
  const saved = parseFieldReview(JSON.parse(JSON.stringify({ issues: [], observations: merged })))
  expect(saved.observations.map((o) => o.photoData)).toEqual([
    'data:image/jpeg;base64,/9j/AQ==',
    'data:image/jpeg;base64,/9j/Ag==',
  ])
  const again = await readFieldReturn(saved, returned('1', 3))
  expect(again.photos.size).toBe(0)
  expect(again.separateFiles).toBe(2)
  expect(() =>
    parseFieldReview({ ...saved, observations: [{ ...merged[0], photoData: 'data:text/html;base64,QQ==' }] }),
  ).toThrow()
})
