import { expect, it } from 'vitest'
import { areaOf, arrivalFix, foundFix } from './arrivals'
import { readFix } from './fixes'
import type { LibraryPhoto } from './library'

const known: LibraryPhoto = { id: 'k', name: 'IMG_2.jpg', title: 'The Agora' }

it('has a photo that was placed by itself looked at, and asks for help with the others', () => {
  const placed = arrivalFix({}, { from: known, alike: known }, '2026-12-29T12:00:00.000Z')
  expect(placed).toMatchObject({ state: 'look', about: 'camera' })
  expect(placed.answer).toContain('“The Agora”')
  expect(readFix(placed)).toEqual(placed)
  const lost = arrivalFix({}, {}, 'now')
  expect(lost).toMatchObject({ state: 'open', about: 'camera' })
  expect(lost.text).toContain('no place yet')
  expect(arrivalFix({ spot: { lng: -122.8, lat: 53.9 } }, { alike: known }, 'now').text).toContain(
    'about where it was taken, which can be metres out, and looks like “The Agora”',
  )
})

it('has one of a list that was found looked at, with what was asked of it before', () => {
  expect(foundFix(undefined, known, 'now')).toMatchObject({ state: 'look', about: 'camera', asked: 'now' })
  const again = foundFix(
    { state: 'open', about: 'camera', asked: 'then', text: 'It faces the wrong way' },
    known,
    'now',
  )
  expect(again).toMatchObject({ state: 'look', asked: 'then', text: 'It faces the wrong way' })
  expect(again.answer).toContain('“The Agora”')
  expect(readFix(again)).toEqual(again)
})

it('puts one that is only like another near that one, unless it has a place', () => {
  const other = { ...known, spot: { lng: -122.81, lat: 53.89 } }
  expect(areaOf({}, [{ photo: other, shared: 40 }])).toEqual({ spot: other.spot })
  expect(areaOf({}, [{ photo: other, shared: 9 }])).toBeUndefined()
  expect(areaOf({ spot: { lng: 1, lat: 2 } }, [{ photo: other, shared: 40 }])).toBeUndefined()
  expect(areaOf({}, [])).toBeUndefined()
})
