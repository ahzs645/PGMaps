import { expect, it } from 'vitest'
import { applyNotes, entries } from '../src/field/notes'
import { EMPTY_STATE, parseAppState, serializeAppState, type AppState } from '../src/storage/state'
import { readNotes, serializeNotes, photoData } from '@/lib/fieldNotes/notebook'

const date = '2026-10-10T10:00:00Z'
const local: AppState = {
  ...EMPTY_STATE,
  observations: [
    {
      id: 'spot',
      note: 'Old',
      coordinate: [2, 3],
      recordedAt: date,
      issueId: 'plan-id',
      checkId: 'local-check',
      source: 'map',
    },
  ],
  surveys: [
    {
      at: date,
      points: [
        [1, 2],
        [2, 3],
      ],
      kind: 'line',
    },
  ],
}

it('updates a returned note and old measurement without duplicates or leaked pack links', () => {
  const [point, line] = [...entries(local).values()].map((n) => n.note)
  const image = photoData(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR42mNkAAAAAgABSK+kcQAAAABJRU5ErkJggg==',
  )
  const text = serializeNotes([
    { ...point, note: 'Edited' },
    { ...line, image, caption: 'Road', ink: [[[0.1, 0.9]]], title: 'Overlook', note: 'Next visit' },
  ])
  expect(text).not.toContain('local-check')
  const incoming = readNotes(text)
  const photos = new Map([[line.id, 'fresh.png']])
  const edited = applyNotes(local, incoming, photos)
  const loaded = parseAppState(serializeAppState(edited))
  expect(loaded.observations).toEqual([{ ...local.observations[0], note: 'Edited' }])
  expect(loaded.surveys).toHaveLength(1)
  expect(loaded.surveys?.[0]).toMatchObject({
    photo: 'fresh.png',
    ink: [[[0.1, 0.9]]],
    caption: 'Road',
    note: 'Next visit',
  })
  expect(serializeAppState(edited)).not.toContain('base64')
  expect(applyNotes(loaded, incoming, photos)).toEqual(edited)
  expect(applyNotes(EMPTY_STATE, incoming, photos).observations[0].issueId).toBeNull()
  expect(() => applyNotes(local, incoming, new Map())).toThrow(/photo/)
  expect(() => applyNotes(local, [{ ...line, id: point.id }], new Map())).toThrow(/shape/)
})
it('keeps unmentioned items and refuses bad photo references on restore', () => {
  const line = [...entries(local).values()][1].note
  expect(applyNotes(local, [line], new Map()).observations).toEqual(local.observations)
  expect(() => parseAppState(JSON.stringify({ ...local, surveys: [{ ...line, photo: '../outside.jpg' }] }))).toThrow()
})

it('keeps all photos by local file reference, including form revisions and ink, after restart', () => {
  const image = photoData(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR42mNkAAAAAgABSK+kcQAAAABJRU5ErkJggg==',
  )
  const form = {
    id: 'site',
    version: 2,
    title: 'Site',
    fields: [{ id: 'pass', label: 'Pass', type: 'yesno' as const, required: true }],
  }
  const alignment = {
    grid: 'deadbeef',
    radial: 0.04,
    eye: [2, 3, 100] as [number, number, number],
    pitch: -12,
    bearing: 205,
    roll: -3,
    fov: 45,
    opacity: 20,
    openings: true,
    field: false,
  }
  const submission = { form, answers: { pass: false } }
  const [point] = [...entries(local).values()].map((v) => v.note)
  const notes = readNotes(
    serializeNotes([
      {
        ...point,
        image,
        alignment,
        capture: { point: [-1, 2], fov: 35 },
        morePhotos: [
          {
            image,
            alignment: { ...alignment, roll: 12 },
            capture: { heading: 210 },
            caption: 'West',
            ink: [{ kind: 'pin', text: 'Bank', points: [[0.1, 0.5]], color: '#123456' }],
          },
        ],
        submission,
      },
    ]),
  )
  const data = applyNotes(
    { ...local, forms: [form] },
    notes,
    new Map([
      ['spot', 'a.jpg'],
      ['spot:0', 'b.jpg'],
    ]),
  )
  const text = serializeAppState(data)
  expect(text).not.toContain('data:image')
  const saved = parseAppState(text)
  expect(saved.forms).toEqual([form])
  expect(entries(saved).get('spot')).toMatchObject({
    note: { submission, alignment, capture: { point: [-1, 2], fov: 35 } },
    photo: 'a.jpg',
    morePhotos: [
      {
        photo: 'b.jpg',
        capture: { heading: 210 },
        alignment: { ...alignment, roll: 12 },
        caption: 'West',
        ink: [{ kind: 'pin', text: 'Bank' }],
      },
    ],
  })
  expect(() => parseAppState(text.replace('b.jpg', '../outside.jpg'))).toThrow()
  expect(() => applyNotes(local, notes, new Map([['spot', 'a.jpg']]))).toThrow(/photo/)
})

import { receiverFix } from '../src/location/receiver'
import { toField, mergePlan } from '@/lib/fieldNotes/roadExchange'
import { readRevisions, writeRevision } from '@/lib/fieldNotes/revisions'
import { fromRows } from '@/lib/fieldNotes/forms'

it('uses recent GPSD fixes with measured error and rejects unknown or stale data', () => {
  const now = Date.parse(date)
  const msg = { class: 'TPV', mode: 3, time: date, lon: 1, lat: 2, epx: 3, epy: 4, altMSL: 95 }
  expect(receiverFix(JSON.stringify(msg), now)).toMatchObject({ accuracyM: 5, altitudeM: 95 })
  for (const change of [{ class: 'SKY' }, { eph: 30 }, { lat: 200 }, { epx: null }, { mode: 1 }, { time: 'bad' }])
    expect(receiverFix(JSON.stringify({ ...msg, ...change }), now)).toBeNull()
  expect(receiverFix(JSON.stringify(msg), now + 15001)).toBeNull()
})
it('round trips conditional answers and map sketches through a mobile team copy and a road project', () => {
  const form = fromRows('site', 'Site', 'a | Check | yesno*\nb | Details | text* | | a=Yes')
  const rows = toField(
    mergePlan(
      [],
      [
        {
          kind: 'line',
          id: 'a',
          note: 'line',
          at: date,
          points: [
            [0, 1],
            [1, 2],
          ],
          sketch: true,
          submission: { form, answers: { a: false } },
        },
      ],
    ),
  )
  const state = parseAppState(serializeAppState(applyNotes(EMPTY_STATE, rows, new Map())))
  const notes = Array.from(entries(state).values(), (v) => v.note)
  const history = readRevisions(writeRevision(notes, [], new Date(date).toISOString()))
  expect(history[0].notes).toEqual(rows)
})
