import { describe, expect, it } from 'vitest'
import { checkMarks, formatMarks, markProblems, readMarks, type CampusMark } from './campusMarks'
import {
  addMark,
  changeMarks,
  copyMark,
  editMark,
  markChanges,
  moveMark,
  onTriangles,
  ontoMarks,
  placeProblems,
  redoesMarks,
  redoMarks,
  removeMark,
  revertMark,
  startMarks,
  takeMarks,
  undoesMarks,
  undoMarks,
  type PlaceChecks,
} from './marksDraft'

// Made up. None of these are on campus.
const atm: CampusMark = {
  id: 'bank-machine-07',
  kind: 'bank-machine',
  name: 'Bank machine',
  floor: '1',
  building: '07',
  at: [10, 20],
  room: '07-101',
}
const water: CampusMark = {
  id: 'water-05',
  kind: 'water',
  name: 'Bottle filler',
  floor: '2',
  building: '05',
  at: [1, 2],
}
const rack: CampusMark = {
  id: 'bike-rack-outdoors',
  kind: 'bike-rack',
  name: 'Bikes',
  floor: 'outdoors',
  at: [-122.81, 53.89],
}
const file = [atm, water, rack]

describe('changing the places', () => {
  it('adds one named after its kind, with an id of its own', () => {
    const { marks, id } = addMark(file, 'bank-machine', { floor: '1', building: '07', at: [3.14159, -0.001] })
    expect(id).toBe('bank-machine-07-2')
    expect(marks.at(-1)).toEqual({ ...atm, id, at: [3.14, 0], room: undefined })
    expect(marks.flatMap(markProblems)).toEqual([])
    const sport = addMark(file, 'aed', { floor: '14-2', building: '07', at: [1, 1] })
    expect(sport.marks.at(-1)).toMatchObject({ id: 'aed-14', building: '14' })
    const outside = addMark(file, 'bike-rack', { floor: 'outdoors', building: '07', at: [-122.812345678, 53.89] })
    expect(outside.marks.at(-1)).toEqual({
      ...rack,
      id: 'bike-rack-outdoors-2',
      name: 'Bike rack',
      at: [-122.8123457, 53.89],
    })
  })

  it('leaves out what is emptied, and lets the kind name what nobody named', () => {
    const [plain] = editMark(file, atm.id, { room: ' ', note: '' })
    expect('room' in plain || 'note' in plain).toBe(false)
    expect(editMark(file, atm.id, { kind: 'food' })[0].name).toBe('Food and coffee')
    expect(editMark(file, rack.id, { kind: 'bus-stop' })[2].name).toBe('Bikes')
  })

  it('keeps the way a sign faces while it is a sign outdoors', () => {
    const sign: CampusMark = { ...rack, id: 'sign-outdoors', kind: 'sign' }
    const turned = editMark([sign], sign.id, { faces: 0, bothSides: true })
    expect(turned).toEqual([{ ...sign, faces: 0, bothSides: true }])
    expect(markChanges([sign], turned)[0].parts).toBe('way it faces and sides to read')
    expect(editMark(turned, sign.id, { faces: undefined })).toEqual([sign])
    expect(editMark(turned, sign.id, { kind: 'directory' })[0]).toMatchObject({ faces: 0 })
    expect('faces' in editMark(turned, sign.id, { kind: 'bike-rack' })[0]).toBe(false)
    const shaped = editMark(turned, sign.id, { shape: 'board' })
    expect(markChanges(turned, shaped)[0].parts).toBe('look in 3D')
    expect('shape' in editMark(shaped, sign.id, { kind: 'bike-rack' })[0]).toBe(false)
    expect('faces' in moveMark(turned, sign.id, { floor: '1', building: '07', at: [1, 2] })[0]).toBe(false)
  })

  it('keeps the colours, the height and the front of a fire hydrant on one outdoors only', () => {
    const plain: CampusMark = { ...rack, id: 'hydrant-outdoors', kind: 'hydrant' }
    const looks = { paint: 'yellow', height: 0.9, faces: 90 } as const
    const own = editMark([plain], plain.id, looks)
    expect(own[0]).toMatchObject(looks)
    expect(markChanges([plain], own)[0].parts).toBe('way it faces, colours and height')
    for (const next of [
      editMark(own, plain.id, { kind: 'bike-rack' }),
      moveMark(own, plain.id, { floor: '1', building: '07', at: [1, 2] }),
    ])
      for (const key of Object.keys(looks)) expect(key in next[0], key).toBe(false)
    const sign = editMark(own, plain.id, { kind: 'sign' })[0]
    expect([sign.faces, sign.paint, sign.height]).toEqual([90, undefined, undefined])
  })

  it('keeps the look and the number of a help phone on one outdoors only', () => {
    const plain: CampusMark = { ...rack, id: 'phone-outdoors', kind: 'emergency-phone' }
    const looks = { paint: 'olive', booth: 8, faces: 90 } as const
    const own = editMark([plain], plain.id, looks)
    expect(own[0]).toMatchObject(looks)
    expect(markChanges([plain], own)[0].parts).toBe('way it faces, colours and number inside')
    const hydrant = editMark(own, plain.id, { kind: 'hydrant' })[0]
    expect([hydrant.faces, hydrant.paint, hydrant.booth]).toEqual([90, undefined, undefined])
    const inside = moveMark(own, plain.id, { floor: '1', building: '07', at: [1, 2] })[0]
    for (const key of Object.keys(looks)) expect(key in inside, key).toBe(false)
  })

  it('keeps a flag on a flagpole outdoors only', () => {
    const pole: CampusMark = { ...rack, id: 'flagpole-outdoors', kind: 'flagpole' }
    const flown = editMark([pole], pole.id, { flag: 'canada' })
    expect(markChanges([pole], flown)[0].parts).toBe('flag')
    expect(editMark(flown, pole.id, { flag: undefined })).toEqual([pole])
    expect('flag' in editMark(flown, pole.id, { kind: 'sign' })[0]).toBe(false)
    expect('flag' in moveMark(flown, pole.id, { floor: '1', building: '07', at: [1, 2] })[0]).toBe(false)
  })

  it('moves between floors without the room, and outdoors without the building', () => {
    expect(moveMark(file, atm.id, { floor: '1', building: '07', at: [11, 20] })[0]).toEqual({ ...atm, at: [11, 20] })
    const [up] = moveMark(file, atm.id, { floor: '2', building: '06', at: [10, 20] })
    expect(up).toMatchObject({ floor: '2', building: '06' })
    expect('room' in up).toBe(false)
    const [out] = moveMark(file, atm.id, { floor: 'outdoors', at: [-122.81, 53.89] })
    expect(markProblems(out)).toEqual([])
    expect('building' in out).toBe(false)
  })

  it('copies one beside the first, not yet checked', () => {
    const { marks, id } = copyMark(editMark(file, atm.id, { checked: '2026-01-02' }), atm.id, { ...atm, at: [11, 20] })
    expect(marks.map((mark) => mark.id)).toEqual([atm.id, id, water.id, rack.id])
    expect(marks[1]).toEqual({ ...atm, id, at: [11, 20] })
  })

  it('takes steps back and does them again, by name', () => {
    let history = startMarks(file)
    expect(undoesMarks(history)).toBeUndefined()
    history = changeMarks(history, moveMark(file, atm.id, { ...atm, at: [11, 20] }))
    expect(undoesMarks(history)).toBe('move Bank machine')
    // Typing a name is one step.
    for (const name of ['C', 'Ca', 'Cash'])
      history = changeMarks(history, editMark(history.now, atm.id, { name }), 'name')
    expect(undoesMarks(history)).toBe('change name')
    expect(history.past).toHaveLength(2)
    history = undoMarks(history)
    expect(redoesMarks(history)).toBe('change name')
    expect(undoMarks(undoMarks(history)).now).toBe(file)
    expect(redoMarks(history).now[0].name).toBe('Cash')
    // Nothing changed, so there is no step.
    expect(changeMarks(history, [...history.now])).toBe(history)
    expect(undoesMarks(changeMarks(history, removeMark(history.now, water.id)))).toBe('remove Bottle filler')
    expect(undoesMarks(changeMarks(startMarks(file), []))).toBe('change 3 places')
  })
})

describe('what has changed', () => {
  it('is added, moved, edited or removed, and each can be put back', () => {
    const added = addMark(file, 'aed', { floor: '3', building: '04', at: [5, 5] })
    let now = moveMark(added.marks, atm.id, { ...atm, at: [12, 20] })
    now = editMark(now, rack.id, { name: 'Covered bikes', checked: '2026-02-03' })
    now = removeMark(now, water.id)
    const changes = markChanges(file, now)
    expect(changes.map(({ id, did, parts }) => [id, did, parts])).toEqual([
      [atm.id, 'moved', 'position'],
      [water.id, 'removed', ''],
      [rack.id, 'edited', 'name and last checked'],
      [added.id, 'added', ''],
    ])
    for (const { id } of changes) now = revertMark(now, file, id)
    expect(now).toEqual(file)
  })

  it('goes onto a newer file, and says what both changed', () => {
    const now = removeMark(editMark(file, atm.id, { name: 'Cash' }), water.id)
    const newer = [
      { ...atm, name: 'ABM' },
      { ...water, note: 'Beside the stairs' },
      { ...rack, name: 'Racks' },
    ]
    const { marks, both } = ontoMarks(file, now, newer)
    expect(marks).toEqual([{ ...atm, name: 'Cash' }, newer[2]])
    expect(both).toEqual([atm.id, water.id])
    // Saved elsewhere already.
    expect(ontoMarks(file, now, now)).toEqual({ marks: now, both: [] })
    const extra = addMark(file, 'aed', { floor: '3', building: '04', at: [5, 5] })
    expect(ontoMarks(file, extra.marks, newer).marks).toHaveLength(4)
  })
})

describe('files', () => {
  it('keeps the date and the places outdoors when saved and read again', () => {
    const marks = editMark(file, rack.id, { checked: '2026-02-03' })
    const text = formatMarks(marks)
    expect(text).toContain('"at": [-122.81, 53.89]')
    expect(text).toContain('"checked": "2026-02-03"')
    expect(readMarks(JSON.parse(text))).toEqual(marks)
  })

  it('names each item that cannot be read, and keeps the rest', () => {
    const wrong = [
      { ...rack, id: 'a', at: [53.89, -122.81] },
      { ...rack, id: 'b', building: '07' },
      { ...atm, id: 'c', floor: 'outdoors' },
      { ...atm, id: 'd', checked: '2026-02-30' },
      { ...atm, id: 'e', checked: 'May' },
      7,
    ]
    const { marks, faults } = checkMarks({ format: 'campus-marks', version: 1, marks: [atm, ...wrong] })
    expect(marks).toEqual([atm])
    expect(faults.map(({ mark, message }) => mark + ': ' + message)).toEqual([
      'a: The position must be a longitude and a latitude on campus.',
      'b: A place outdoors has no building.',
      'c: A place outdoors has no building.',
      'c: A place outdoors has no room.',
      'c: The position must be a longitude and a latitude on campus.',
      'd: The day it was last checked is not a date: 2026-02-30.',
      'e: The day it was last checked must be a date like 2027-01-31.',
      'Mark 7: It is not a mark.',
    ])
  })

  it('takes another file over the places here, and leaves the others', () => {
    const extra = { ...water, id: 'water-05-2', at: [4, 4] as [number, number] }
    const taken = takeMarks(file, [{ ...atm, name: 'Cash' }, extra])
    expect(taken).toMatchObject({ added: 1, changed: 1, left: 2 })
    expect(taken.marks.map((mark) => mark.name)).toEqual(['Cash', 'Bottle filler', 'Bikes', 'Bottle filler'])
  })
})

describe('what looks wrong', () => {
  const checks: PlaceChecks = { hasRoom: (room) => room === '07-101', covers: () => true, today: '2026-06-15' }
  const said = (marks: CampusMark[], more: Partial<PlaceChecks> = {}) =>
    placeProblems(marks, { ...checks, ...more }).map(({ id, message, fix }) => [id, message, !!fix])

  it('is nothing for places in order', () => expect(said(file)).toEqual([]))

  it('is the same spot on the same floor', () => {
    const near = { ...atm, id: 'near', at: [10.1, 20.1] as [number, number] }
    expect(said([atm, near])).toEqual([['near', 'It is at the same spot as Bank machine.', false]])
    expect(said([atm, { ...near, floor: '2' }, { ...near, id: 'far', at: [11, 20] }])).toEqual([])
    const bikes = { ...rack, id: 'bikes', at: [-122.810003, 53.890001] as [number, number] }
    expect(said([rack, bikes])).toHaveLength(1)
    expect(said([rack, { ...bikes, at: [-122.8101, 53.89] }])).toEqual([])
  })

  it('is a place off its floor, or in a room that is not there', () => {
    expect(said([atm], { covers: () => false })).toEqual([[atm.id, 'It is outside the floor’s drawing.', false]])
    expect(said([atm], { covers: () => undefined })).toEqual([])
    expect(said([{ ...atm, room: '07-999' }])).toEqual([[atm.id, 'There is no room 07-999 on this floor.', false]])
  })

  it('is a date over a year old, and only where there is a date', () => {
    expect(said([{ ...atm, checked: '2025-06-14' }])[0][1]).toBe('Nobody has checked it since 2025-06-14.')
    expect(said([{ ...atm, checked: '2025-06-15' }])).toEqual([])
    expect(said([{ ...atm, checked: '2026-07-01' }])).toHaveLength(1)
  })

  it('has to be put right only where the file would not open again', () => {
    expect(said([{ ...atm, name: ' ' }])).toEqual([[atm.id, 'It needs a name.', true]])
  })

  it('finds a point on a drawing’s floor, not on its walls', () => {
    const floor = [0, 0, 0, 4, 0, 0, 0, 0, 4]
    expect(onTriangles([1, 1], floor)).toBe(true)
    expect(onTriangles([3, 3], floor)).toBe(false)
    expect(onTriangles([1, 0], [0, 0, 0, 2, 0, 0, 2, 3, 0], [0, 1, 2])).toBe(false)
  })
})
