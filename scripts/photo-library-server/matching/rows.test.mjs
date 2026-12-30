import { expect, it } from 'vitest'
import { rowsOf, summed, sure, withCameras } from './rows.mjs'

const camera = { lng: -122.8, lat: 53.9 }
it('takes two ways that agree, or one that is strong, and neither far from where the phone was', () => {
  expect(sure({ camera, score: 40, photos: 35, model: 40, apart: 0.5 })).toBe(true)
  expect(sure({ camera, score: 40, photos: 35, model: 40, apart: 9 })).toBe(false)
  expect(sure({ camera, score: 80, photos: 80, model: null, apart: null, off: null })).toBe(true)
  expect(sure({ camera, score: 80, off: 200 })).toBe(false)
  expect(sure({ fail: 'no match' })).toBe(false)
  expect(sure({ camera, score: 150, ahead: 0.3 })).toBe(false)
  expect(sure({ camera: { ...camera, roll: 175 }, score: 80, ahead: 20 })).toBe(false)
})

it('sends a photo with what is known of it only', () => {
  const [spotted, bare] = rowsOf([
    { note: { id: 'a', level: '2' }, asset: { exifInfo: { latitude: 53.9, longitude: -122.8 } } },
    { note: { id: 'b' }, asset: {} },
  ])
  expect(spotted).toEqual({ id: 'a', file: 'a.jpg', inside: true, spot: { lng: -122.8, lat: 53.9 } })
  expect(bare).toEqual({ id: 'b', file: 'b.jpg' })
})

it('notes the cameras found, and which photos were tried', () => {
  const results = { a: { camera, level: '2', score: 90, secs: 3 }, b: { fail: 'no match', secs: 1 } }
  const notes = [{ id: 'a', level: '1' }, { id: 'b' }, { id: 'c' }]
  expect(withCameras(notes, results)).toEqual([
    { id: 'a', level: '2', tried: true, camera },
    { id: 'b', tried: true },
    { id: 'c' },
  ])
  expect(summed(results)).toMatch(/^1 of 2 .* 0 more .* 2\.0 s each/)
})
