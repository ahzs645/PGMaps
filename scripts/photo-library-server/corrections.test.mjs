import { describe, expect, it } from 'vitest'
import { answered, asked } from './correctionFacts.ts'
import { inRepository } from './corrections.mjs'

const camera = { lng: -122.8138, lat: 53.8925, altitudeMeters: 762, bearing: 10, pitch: 0, roll: 0, hfov: 66 }
const note = { id: 'n', kind: 'pin', points: [[0.5, 0.5]], text: 'A sign is missing', color: '#e11d48', createdAt: 'x', spots: [[-122.8138, 53.8926, 763]], camera } // prettier-ignore
const photo = { id: 'a', name: 'a.jpg', camera, check: 'good', points: { pairs: [] }, fix: { state: 'open', about: 'model', text: 'See the note', asked: 'x', notes: [note] } } // prettier-ignore
const beside = { id: 'b', name: 'b.jpg', check: 'good', camera: { ...camera, lng: camera.lng + 3 / 65_526.8 } }

describe('the corrections an agent works through', () => {
  it('has the notes with their places, and the photos around', () => {
    const facts = asked(photo, [photo, beside])
    expect(facts).toMatchObject({ whatIsOff: 'The model of the campus', comment: 'See the note' })
    expect(facts.notes[0]).toMatchObject({ number: 1, placesOnTheModel: note.spots, cameraMovedSince: false })
    expect(facts.around).toMatchObject([{ id: 'b', metres: 3, looks: 'looks the same way' }])
    const moved = asked({ ...photo, camera: { ...camera, bearing: 40 } }, [])
    expect(moved.notes[0].cameraMovedSince).toBe(true)
  })

  it('answers for a person to look at, and never says itself that it is right', () => {
    const next = answered(photo, { text: ' Added the sign ' }, 'now')
    expect(next).toMatchObject({
      changed: 'now',
      camera,
      check: 'good',
      fix: { state: 'look', answer: 'Added the sign' },
    })
    expect(next.fix.notes).toEqual([note])
    expect(() => answered(photo, { text: 'x', state: 'done' }, 'now')).toThrow(/look/)
    expect(() => answered(photo, {}, 'now')).toThrow(/--text/)
    expect(() => answered(beside, { text: 'x' }, 'now')).toThrow(/Nobody asked/)
  })

  it('moves a camera to a rough match, and not one that a person checked', () => {
    const to = { ...camera, bearing: 12, shiftY: 0.1, note: 'mine' }
    const next = answered(photo, { text: 'Turned 2°', camera: to }, 'now')
    expect(next).toMatchObject({ check: 'rough', camera: { bearing: 12, shiftY: 0.1 } })
    expect(next.camera).not.toHaveProperty('note')
    expect(next).not.toHaveProperty('points')
    expect(() => answered(photo, { text: 'x', camera: { lng: 1 } }, 'now')).toThrow(/all numbers/)
    expect(() => answered({ ...photo, check: 'checked' }, { text: 'x', camera: to }, 'now')).toThrow(/checked/)
  })

  it('writes no photo into the repository', () => {
    expect(inRepository('docs/x')).toBe(true)
    expect(inRepository('.')).toBe(true)
    expect(inRepository('/tmp/corrections')).toBe(false)
  })
})
