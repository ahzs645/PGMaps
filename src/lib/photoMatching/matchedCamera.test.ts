import { describe, expect, it } from 'vitest'
import { cameraFile, parseMatchedCamera, readCameraFile } from './matchedCamera'

const view = {
  name: 'test.jpg',
  pose: { lng: 0, lat: 0, altitudeMeters: 1.7, bearing: 0, pitch: -5, roll: 2, hfov: 90 },
}

describe('Radial terms in camera cases', () => {
  it('leaves the plain camera format intact, including for explicitly zero terms', () => {
    const text = cameraFile([view])
    expect(cameraFile([{ ...view, pose: { ...view.pose, k1: 0, k2: 0 } }])).toBe(text)
    expect(text).not.toContain('"k1"')
    expect(text).not.toContain('"k2"')
  })

  it('preserves signed coefficients by camera, with zero for an omitted term', () => {
    const radial = [{ k1: -0.22, k2: 0.04 }, { k1: 0.13 }, { k2: -0.005 }]
    const cases = radial.map((lens, index) => ({ name: index + '.jpg', pose: { ...view.pose, ...lens } }))
    expect(readCameraFile(cameraFile(cases))).toMatchObject([
      { k1: -0.22, k2: 0.04, photoName: '0.jpg', trusted: false },
      { k1: 0.13, k2: 0, photoName: '1.jpg' },
      { k1: 0, k2: -0.005, photoName: '2.jpg' },
    ])
    expect(parseMatchedCamera(JSON.stringify({ ...view.pose, alt: 12, k2: 0.01 }))).toMatchObject({ k1: 0, k2: 0.01 })
  })

  it('rejects malformed or non-finite lens values on input and output', () => {
    for (const term of ['k1', 'k2']) {
      for (const value of ['null', '"0"', 'true', '1e999']) {
        const text = cameraFile([view]).replace('"hfov":', '"' + term + '": ' + value + ', "hfov":')
        expect(() => readCameraFile(text)).toThrow(/radial/)
      }
      for (const invalid of [NaN, Infinity, -Infinity]) {
        const bad = { ...view.pose, [term]: invalid }
        expect(() => cameraFile([{ name: view.name, pose: bad }])).toThrow(/radial/)
      }
    }
  })
})
