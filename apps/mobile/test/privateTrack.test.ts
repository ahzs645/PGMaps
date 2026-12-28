import { expect, it, vi } from 'vitest'
import { PRIVATE_COPY, SHARE_ALL, metresBetween } from '@/lib/share/privacy'
import type { Survey } from '../src/field/survey'
import { EMPTY_STATE, parseAppState, serializeAppState } from '../src/storage/state'

vi.mock('@expo/ui', () => ({}))
vi.mock('react-native', () => ({}))
vi.mock('expo-symbols', () => ({}))
vi.mock('../src/components/native/RowIcon', () => ({}))
vi.mock('../src/components/native/Supporting', () => ({}))
const { privateTrack } = await import('../src/library/SharePrivacy')

const at = (i: number) => new Date(Date.UTC(2026, 6, 1, 8, i)).toISOString()
/** About 67 m between fixes, going north. */
const track = (n: number): Survey => ({
  kind: 'track',
  at: at(0),
  title: 'Home to the lake',
  note: 'left the key under the mat',
  points: Array.from({ length: n }, (_, i): [number, number] => [-122.7, 53.9 + i * 0.0006]),
  fixes: Array.from({ length: n }, (_, i) => ({ time: at(i) })),
})

it('shares a track as it is until a person asks for a private copy', () => {
  const full = track(40)
  expect(privateTrack(full, SHARE_ALL)).toBe(full)
})

it('trims a private track to whole fixes and keeps the original', () => {
  const full = track(40)
  const shared = privateTrack(full, PRIVATE_COPY)
  expect(shared.note).toBe('')
  expect(shared.fixes).toHaveLength(shared.points.length)
  expect(shared.at).toBe(shared.fixes![0].time)
  expect(shared.at).not.toBe(full.at)
  expect(metresBetween(full.points[0], shared.points[0])).toBeGreaterThanOrEqual(200)
  expect(metresBetween(full.points[39], shared.points[shared.points.length - 1])).toBeGreaterThanOrEqual(200)
  expect(full.points).toHaveLength(40)
  expect(full.note).toContain('key')
  expect(() => privateTrack(track(5), PRIVATE_COPY)).toThrow('too short')
})

it('keeps the choice on the phone, and off reads back as no choice', () => {
  const kept = parseAppState(serializeAppState({ ...EMPTY_STATE, sharePrivacy: PRIVATE_COPY }))
  expect(kept.sharePrivacy).toEqual(PRIVATE_COPY)
  const off = parseAppState(serializeAppState({ ...EMPTY_STATE, sharePrivacy: SHARE_ALL }))
  expect(off.sharePrivacy).toBeUndefined()
})
