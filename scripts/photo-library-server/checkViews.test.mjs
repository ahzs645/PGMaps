import { expect, it } from 'vitest'
import { byFloor, inParts, isGuessed } from './checkViews.mjs'

const camera = {}
it('holds only flat photos with a camera and a known floor against the model, floor by floor', () => {
  const photos = [
    { id: 'a', level: '2', camera },
    { id: 'b', level: 'outdoors', camera },
    { id: 'c', level: '1', camera },
    { id: 'pano', level: 'outdoors', camera, pano: true },
    { id: 'nowhere', level: '1' },
    { id: 'inside', level: 'indoors', camera },
    { id: 'unknown', camera },
    { id: 'd', level: '2', camera },
  ]
  const ids = (floors) => byFloor(photos, floors).map(([floor, list]) => [floor, ...list.map(({ id }) => id)])
  expect(ids()).toEqual([['1', 'c'], ['2', 'a', 'd'], ['outdoors', 'b']]) // prettier-ignore
  expect(ids(['2'])).toEqual([['2', 'a', 'd']])
})

it('gives a guessed camera no say on the model', () => {
  expect(isGuessed({ how: 'Recorded by the phone' })).toBe(true)
  expect(isGuessed({ how: 'Set between the photos taken just before and after it' })).toBe(true)
  expect(isGuessed({ how: 'Solved with the whole walk' })).toBe(false)
  expect(isGuessed({})).toBe(false)
})

it('parts a long list without losing a photo', () => {
  expect(inParts([1, 2, 3, 4, 5, 6, 7], 3)).toEqual([[1, 2], [3, 4, 5], [6, 7]]) // prettier-ignore
  expect(inParts([1, 2], 3)).toEqual([[1, 2]])
})
