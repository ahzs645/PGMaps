import { expect, it } from 'vitest'
import { FIX_POLICIES } from '@/lib/activity/fixPolicy'
import { acceptsFix, validSurvey, type Survey } from '../src/field/survey'
import { applyNotes, entries } from '../src/field/notes'
import { EMPTY_STATE, parseAppState, serializeAppState, type AppState } from '../src/storage/state'

it('accepts exactly the fixes the old fixed rule accepted under the default policy', () => {
  // The rule before the policy: valid point, at most 1 s ahead, 15 s old, accuracy 0–25 m, 5 m from the last.
  const old = (
    last: [number, number] | null,
    fix: { lon: number; lat: number; accuracyM: number | null; at: number },
    now: number,
  ) =>
    Math.abs(fix.lon) <= 180 &&
    Math.abs(fix.lat) < 85 &&
    fix.at <= now + 1000 &&
    now - fix.at <= 15000 &&
    fix.accuracyM != null &&
    fix.accuracyM >= 0 &&
    fix.accuracyM <= 25 &&
    (!last || Math.hypot((fix.lon - last[0]) * 111.195 * Math.cos(0), (fix.lat - last[1]) * 111.195) >= 0.005)
  const now = 100_000
  for (const accuracyM of [null, -1, 0, 10, 25, 25.01, 40])
    for (const age of [-1001, -1000, 0, 15000, 15001])
      for (const step of [0, 0.00004, 0.00005, 0.0001]) {
        const fix = { lon: step, lat: 0, accuracyM, at: now - age }
        const last: [number, number] = [0, 0]
        expect(acceptsFix([last], fix, now), JSON.stringify({ accuracyM, age, step })).toBe(old(last, fix, now))
      }
  expect(acceptsFix([], { lon: 0, lat: 0, accuracyM: 30, at: now }, now, FIX_POLICIES.battery)).toBe(true)
  expect(acceptsFix([[0, 0]], { lon: 0.0001, lat: 0, accuracyM: 5, at: now }, now, FIX_POLICIES.battery)).toBe(false)
})

const track: Survey = {
  id: 'trk-1',
  kind: 'track',
  activity: 'snowshoe',
  at: '2026-12-19T12:00:00.000Z',
  points: [
    [-122.75, 53.91],
    [-122.749, 53.91],
  ],
  fixes: [{ time: '2026-12-19T12:00:00.000Z' }, { time: '2026-12-19T12:01:00.000Z' }],
}

it('keeps a track activity and the activity settings in the state document', () => {
  expect(validSurvey(track)).toBe(true)
  expect(validSurvey({ ...track, activity: 'swim' as never })).toBe(false)
  expect(validSurvey({ ...track, kind: 'line', fixes: undefined, activity: undefined })).toBe(true)
  expect(validSurvey({ ...track, kind: 'line', fixes: undefined })).toBe(false)
  const state: AppState = {
    ...EMPTY_STATE,
    surveys: [track],
    activity: {
      activity: 'ski-tour',
      fixPolicy: 'precise',
      autoPause: true,
      munter: { hike: { rate: 5.5, trips: 3, confidence: 'medium', acceptedAt: '2026-12-19T12:00:00.000Z' } },
    },
  }
  expect(parseAppState(serializeAppState(state))).toEqual(state)
  const odd = JSON.parse(serializeAppState(state))
  odd.activity.fixPolicy = 'turbo'
  expect(parseAppState(JSON.stringify(odd)).activity).toEqual({ ...state.activity, fixPolicy: undefined })
})

it('keeps the recorded activity when the same track comes back in a field-notes file', () => {
  const state: AppState = { ...EMPTY_STATE, surveys: [track] }
  const note = entries(state).get('trk-1')!.note
  const back = applyNotes(state, [{ ...note, title: 'Edited' }], new Map())
  expect(back.surveys![0]).toMatchObject({ title: 'Edited', activity: 'snowshoe' })
})
