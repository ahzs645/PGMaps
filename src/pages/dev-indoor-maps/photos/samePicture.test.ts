import { describe, expect, it } from 'vitest'
import type { LibraryPhoto } from './library'
import { copiesAmong, larger, oneOfTwo, printOf, samePicture } from './samePicture'

/** A made-up scene, drawn at any size, and a little noise as a bad copy has. */
function scene(kind: number, width: number, height: number, noise = 0) {
  const data = new Uint8ClampedArray(4 * width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [u, v] = [x / width, y / height]
      const light = 120 + 70 * Math.sin(9 * u + kind) * Math.cos(7 * v - kind) + 40 * Math.sin(23 * u * v + 2 * kind)
      const at = 4 * (y * width + x)
      const off = noise * (((x * 7919 + y * 104729) % 17) / 8 - 1)
      data.set([light + off, light * 0.9 + 20 * v + off, light * 0.7 + 30 * u + off, 255], at)
    }
  return { data, width, height }
}

describe('the same picture again', () => {
  const one = printOf(scene(1, 480, 360))
  it('is known in another size and saved badly', () => {
    expect(samePicture(one, printOf(scene(1, 300, 225, 6)))).toBe(true)
  })
  it('is not another picture, or the same one cut to another shape', () => {
    expect(samePicture(one, printOf(scene(1.4, 480, 360)))).toBe(false)
    expect(samePicture(one, printOf(scene(1, 480, 270)))).toBe(false)
  })
  it('is looked for among those that were here, and among the new ones before it', () => {
    const prints = new Map([
      ['old', one],
      ['new a', printOf(scene(1, 300, 225, 4))],
      ['new b', printOf(scene(2, 480, 360))],
      ['new c', printOf(scene(2, 240, 180))],
    ])
    expect(copiesAmong(['new a', 'new b', 'new c'], prints)).toEqual([
      { id: 'new a', of: 'old' },
      { id: 'new c', of: 'new b' },
    ])
  })
})

describe('one photo of two files', () => {
  const camera = { lng: 1, lat: 2, altitudeMeters: 3, bearing: 4, pitch: 0, roll: 0, hfov: 60 }
  const here: LibraryPhoto = { id: 'a', name: 'chat.jpg', hash: 'h1', width: 800, height: 600, title: 'The gate', camera, check: 'good' } // prettier-ignore
  const fresh: LibraryPhoto = { id: 'b', name: 'IMG_1.heic', hash: 'h2', width: 4000, height: 3000, time: '2026-01-02T03:04:05Z', spot: { lng: 9, lat: 9 } } // prettier-ignore
  it('is the one that was here, with what only the new file knows', () => {
    const one = oneOfTwo(here, fresh, false)
    expect(one).toMatchObject({ ...here, time: fresh.time })
    expect(one.spot).toBeUndefined()
    expect(oneOfTwo({ id: 'a', name: 'chat.jpg' }, fresh, false).spot).toEqual(fresh.spot)
  })
  it('can have the new file, at its size unless points are paired on the old one', () => {
    expect(larger(here, fresh)).toBe(5)
    expect(oneOfTwo(here, fresh, true)).toMatchObject({ id: 'a', title: 'The gate', hash: 'h2', width: 4000 })
    const paired = { ...here, points: { pairs: [] } } as unknown as LibraryPhoto
    expect(oneOfTwo(paired, fresh, true)).toMatchObject({ hash: 'h2', width: 800 })
  })
})
