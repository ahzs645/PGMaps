import { describe, expect, it } from 'vitest'
import { answered, asked, placedByAgent } from './correctionFacts.ts'
import { inRepository } from './corrections.mjs'

const camera = { lng: -122.8138, lat: 53.8925, altitudeMeters: 762, bearing: 10, pitch: 0, roll: 0, hfov: 66 }
const note = { id: 'n', kind: 'pin', points: [[0.5, 0.5]], text: 'A sign is missing', color: '#e11d48', createdAt: 'x', spots: [[-122.8138, 53.8926, 763]], camera } // prettier-ignore
const photo = { id: 'a', name: 'a.jpg', camera, check: 'good', points: { pairs: [] }, fix: { state: 'open', about: 'model', text: 'See the note', asked: 'x', notes: [note] } } // prettier-ignore
const beside = { id: 'b', name: 'b.jpg', check: 'good', camera: { ...camera, lng: camera.lng + 3 / 65_526.8 } }

describe('the corrections an agent works through', () => {
  it('has the notes with their places, and the photos around', () => {
    const facts = asked(photo, [photo, beside])
    expect(facts).toMatchObject({ whatIsOff: 'The model of the campus', waitsFor: 'agent', comments: [{ by: 'Person', text: 'See the note' }] }) // prettier-ignore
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
      fix: { state: 'look', comments: [{ by: 'agent', text: 'Added the sign', at: 'now' }] },
    })
    expect(next.fix.notes).toEqual([note])
    expect(() => answered(photo, { text: 'x', state: 'done' }, 'now')).toThrow(/look/)
    expect(() => answered(photo, {}, 'now')).toThrow(/--text/)
    expect(() => answered(beside, { text: 'x' }, 'now')).toThrow(/Nobody asked/)
  })

  it('answers under a note, or asks something back', () => {
    const next = answered(photo, { text: 'Which sign?', note: '1', state: 'open', name: 'Claude' }, 'y')
    expect(next.fix).toMatchObject({ state: 'open', comments: [{ note: 'n', name: 'Claude' }] })
    const facts = asked(next, [])
    expect(facts.waitsFor).toBe('person')
    expect(facts.notes[0].replies).toEqual([{ by: 'Claude', who: 'AI agent', at: 'y', text: 'Which sign?' }])
    expect(facts.comments.at(-1)).toMatchObject({ aboutNote: 1, text: 'Which sign?' })
    expect(() => answered(photo, { text: 'x', note: '2' }, 'now')).toThrow(/no note 2/)
  })

  it('moves a camera to a rough match, and not one that a person checked', () => {
    const to = { ...camera, bearing: 12, shiftY: 0.1, note: 'mine' }
    const next = answered(photo, { text: 'Turned 2°', camera: to }, 'now')
    expect(next).toMatchObject({ check: 'rough', camera: { bearing: 12, shiftY: 0.1 } })
    expect(next.camera).not.toHaveProperty('note')
    expect(next.fix.comments.at(-1).moved).toEqual({ from: camera, to: next.camera })
    expect(next).not.toHaveProperty('points')
    expect(() => answered(photo, { text: 'x', camera: { lng: 1 } }, 'now')).toThrow(/all numbers/)
    expect(() => answered({ ...photo, check: 'checked' }, { text: 'x', camera: to }, 'now')).toThrow(/checked/)
  })

  it('gives a photo with no place its floor too', () => {
    const lost = { ...photo, camera: undefined, cannotPlace: true, check: undefined }
    const next = answered(lost, { text: 'In the theatre', camera: { ...camera, level: '2' } }, 'now')
    expect(next).toMatchObject({ camera, level: '2', check: 'rough' })
    expect(next).not.toHaveProperty('cannotPlace')
    expect(placedByAgent(beside, { camera, level: '3', text: 'x' }, 'now').level).toBe('3')
    expect(placedByAgent({ ...beside, level: '1' }, { camera, text: 'x' }, 'now').level).toBe('1')
    expect(() => answered(lost, { text: 'x', camera: { ...camera, level: 'attic' } }, 'now')).toThrow(/level is one of/)
  })

  it('moves a photo nobody asked about, for a person to look at', () => {
    const to = { ...camera, bearing: 12 }
    const next = placedByAgent(beside, { camera: to, text: 'Matched to 80 points', how: 'Solved' }, 'now')
    expect(next).toMatchObject({
      camera: to,
      check: 'rough',
      how: 'Solved',
      changed: 'now',
      fix: {
        state: 'look',
        about: 'camera',
        asked: 'now',
        comments: [{ by: 'agent', moved: { from: beside.camera, to } }],
      },
    })
    expect(() => placedByAgent(beside, { camera: to }, 'now')).toThrow(/text/)
    expect(() => placedByAgent(photo, { camera: to, text: 'x' }, 'now')).toThrow(/Use answer/)
    expect(() => placedByAgent({ ...beside, check: 'checked' }, { camera: to, text: 'x' }, 'now')).toThrow(/checked/)
  })

  it('gives a photo with no place an area, or says why it has none', () => {
    const page = {
      state: 'open',
      about: 'camera',
      asked: 'x',
      text: 'A new photo whose camera was not found by itself.',
    }
    const lost = { id: 'c', name: 'c.jpg', fix: page }
    const spot = { lng: -122.8138, lat: 53.8925 }
    const about = placedByAgent(lost, { spot, level: '2', text: 'In one of two halls' }, 'now')
    expect(about).toMatchObject({
      spot,
      level: '2',
      fix: { state: 'look', comments: [{ text: 'In one of two halls' }] },
    })
    expect(placedByAgent(about, { camera, text: 'x' }, 'later')).not.toHaveProperty('spot')
    // Why is in the record, and what the page asked by itself is settled.
    const none = placedByAgent(lost, { cannotPlace: true, text: 'Only a flower ' }, 'now')
    expect(none).toMatchObject({ cannotPlace: true, how: 'Only a flower', fix: { state: 'done' } })
    expect(placedByAgent({ id: 'd', name: 'd.jpg' }, { cannotPlace: true, text: 'x' }, 'now')).not.toHaveProperty('fix')
    expect(placedByAgent(none, { camera, text: 'x' }, 'now')).not.toHaveProperty('cannotPlace')
    const asked = { ...lost, fix: { ...page, comments: [{ id: 'p', by: 'person', text: 'It is the gym', at: 'y' }] } }
    expect(() => placedByAgent(asked, { cannotPlace: true, text: 'x' }, 'now')).toThrow(/Use answer/)
    expect(() => placedByAgent(beside, { cannotPlace: true, text: 'x' }, 'now')).toThrow(/has a place/)
    expect(() => placedByAgent(about, { spot, text: 'x' }, 'now')).toThrow(/has a place/)
    expect(() => placedByAgent(lost, { spot: { lng: 1 }, text: 'x' }, 'now')).toThrow(/both numbers/)
    expect(() => placedByAgent(lost, { text: 'x' }, 'now')).toThrow(/Give a camera/)
  })

  it('writes no photo into the repository', () => {
    expect(inRepository('docs/x')).toBe(true)
    expect(inRepository('.')).toBe(true)
    expect(inRepository('/tmp/corrections')).toBe(false)
  })
})
