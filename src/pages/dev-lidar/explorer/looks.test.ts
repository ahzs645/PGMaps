import { expect, it, onTestFinished, vi } from 'vitest'
import type { Cloud } from './cloud'
import { keepLook, keptLook, LOOKS, lookOf } from './looks'
import { HOME, readView, viewHash } from './viewState'

const cloud: Cloud = {
  id: '13-21',
  label: 'BC core 13-21',
  crs: 3157,
  size: 50,
  sourceCount: 2,
  source: 'fixture',
  ids: Uint32Array.of(1, 2),
  origin: [0, 0],
  heightRange: [0, 5],
  positions: Float32Array.of(0, 0, 0, 5, 5, 5),
  models: [{ id: 'sat', label: 'A', instance: Int32Array.of(1, -1) }],
}

function storage() {
  const kept = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  })
  onTestFinished(() => void vi.unstubAllGlobals())
  return kept
}

it('puts every look in a shared link and finds it again', () => {
  const { state } = readView(cloud, '')
  expect(lookOf(state)?.id).toBe('points')
  for (const look of LOOKS) {
    const again = readView(cloud, viewHash(cloud, { ...state, ...look.state }, HOME, null)).state
    expect(again).toMatchObject(look.state)
    expect(lookOf(again)).toBe(look)
  }
  expect(lookOf({ ...state, size: 3 })).toBeUndefined()
})

it('keeps links from before there were flat tiles', () => {
  expect(readView(cloud, '#plot=13-21&fill=1').state).toMatchObject({ fill: 'round', growth: 1, outline: false })
  expect(readView(cloud, '#plot=13-21&fill=flat&grow=99').state).toMatchObject({ fill: 'flat', growth: 1 })
})

it('opens the next plot in the look picked last, unless its link says how it looks', () => {
  const kept = storage()
  expect(keptLook('#plot=13-21')).toBeUndefined()
  keepLook('blocks')
  expect(keptLook('#plot=20-10&trees=all,1,3')).toMatchObject({ fill: 'flat', outline: true })
  expect(keptLook('#v=1&plot=13-21')).toBeUndefined()
  expect(keptLook('#plot=13-21&shape=circle')).toBeUndefined()
  for (const key of kept.keys()) kept.set(key, 'constructor')
  expect(keptLook('#plot=13-21')).toBeUndefined()
  vi.stubGlobal('localStorage', undefined)
  expect(() => keepLook('fine')).not.toThrow()
  expect(keptLook('#plot=13-21')).toBeUndefined()
})
