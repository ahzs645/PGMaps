import { readFileSync } from 'node:fs'
import { gunzipSync } from 'fflate'
import { beforeAll, describe, expect, it } from 'vitest'
import { visitorDirectory } from '../../../scripts/indoor-maps/directory/rooms.mjs'
import { formatMarks, isMark, markKinds, markProblems, readMarks, searchMarks } from './campusMarks'
import { indoors } from './campusJourney'
import { campusStats, type StatsPacket } from './campusStats'
import entrances from './entrances.json'
import { markEnd } from './useMarkEnds'
import { createWalking } from './walking'

const text = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')
const read = (name: string) => JSON.parse(text(name))
const file = text('./campus-marks.json')
const marks = readMarks(JSON.parse(file))
const one = (id: string) => marks.find((mark) => mark.id === id)!
const found = (query: string) => searchMarks(marks, query).map((mark) => mark.id)

describe('the campus marks file', () => {
  it('reads and saves as the same text', () => {
    expect(marks.length).toBeGreaterThan(10)
    expect(JSON.parse(formatMarks(marks))).toEqual(JSON.parse(file))
    expect(formatMarks(marks)).toBe(file)
  })

  it('holds no defibrillator until someone has checked it on site', () => {
    expect(marks.filter((mark) => mark.kind === 'aed')).toEqual([])
  })

  it('names what is wrong with a mark', () => {
    const good = { id: 'atm-1', kind: 'bank-machine', name: 'ATM', floor: '1', building: '07', at: [1, 2] }
    expect(markProblems(good)).toEqual([])
    expect(isMark(good)).toBe(true)
    const wrong: [object, RegExp][] = [
      [{ id: '07-204' }, /id must be/],
      [{ kind: 'toString' }, /kind "toString"/],
      [{ name: ' ' }, /needs a name/],
      [{ floor: '6' }, /no floor "6"/],
      [{ floor: '14-1' }, /not in building 07/],
      [{ building: '14' }, /not in building 14/],
      [{ at: [1] }, /two distances/],
      [{ at: [1, NaN] }, /two distances/],
      [{ room: 'Cashier' }, /room number/],
      [{ note: '' }, /note is empty/],
      [{ colour: 'red' }, /"colour" is not part/],
    ]
    for (const [change, problem] of wrong) {
      const problems = markProblems({ ...good, ...change })
      expect(problems, JSON.stringify(change)).toHaveLength(1)
      expect(problems[0]).toMatch(problem)
    }
    const twice = { format: 'campus-marks', version: 1, marks: [good, good] }
    expect(() => readMarks(twice)).toThrow('atm-1: Another mark has the same id.')
    expect(() => readMarks({ marks: [] })).toThrow('not a campus marks file')
  })
})

describe('finding a mark', () => {
  it('by its name, its kind and the words people use', () => {
    for (const query of ['bank machine', 'ATM', 'bmo', 'cash machine'])
      expect(found(query), query).toEqual(['bank-machine-07'])
    for (const query of ['pay station', 'parking pay', 'pay stations'.slice(0, -1)])
      expect(found(query)).toHaveLength(3)
    expect(found('security')).toEqual(['information-desk-07'])
    expect(found('vending')).toHaveLength(2)
    expect(found('fireplace')).toEqual(['fireplace-07'])
    expect(found('water fountain')).toEqual(['bottle-filler-06'])
    expect(found('naloxone')).toEqual(['naloxone-07-cashier'])
    expect(found('')).toEqual([])
    expect(found('a')).toEqual([])
  })

  it('offers an emergency exit only to someone who asks for one', () => {
    expect(found('exit')).toEqual([])
    expect(found('door')).toEqual([])
    expect(found('emergency exit')).toEqual(['exit-07-south-west', 'exit-07-south-east'])
  })
})

describe('walking to a mark', () => {
  let campus: Parameters<typeof markEnd>[1]
  const packet: StatsPacket = JSON.parse(
    new TextDecoder().decode(gunzipSync(readFileSync(new URL('./campus-stats.bin', import.meta.url)))),
  )
  const stats = campusStats(packet)
  beforeAll(async () => {
    const { directory } = await visitorDirectory()
    campus = {
      directory,
      network: createWalking(read('./trails.json'), read('./campus-paths.json'), read('./approaches.json')),
    } as typeof campus
  })

  it('never leads to an emergency exit, nor lists one as an entrance', () => {
    const exits = marks.filter((mark) => mark.kind === 'emergency-exit')
    expect(exits).toHaveLength(2)
    for (const exit of exits) {
      expect(markEnd(exit, campus, stats)).toBeUndefined()
      const doors = entrances.candidates.filter((door) => door.floor === exit.floor)
      const away = doors.map((door) => Math.hypot(door.x - exit.at[0], door.z - exit.at[1]))
      expect(Math.min(...away)).toBeGreaterThan(5)
    }
  })

  it('ends at a listed place on the same floor, close by, for every other mark', () => {
    const ends = marks
      .filter((mark) => !markKinds[mark.kind].avoid)
      .map((mark) => {
        const end = markEnd(mark, campus, stats)
        expect(end, mark.id).toBeDefined()
        const { place, metres = 0 } = end!
        if (!indoors(place)) throw new Error(mark.id)
        expect(place.floor, mark.id).toBe(mark.floor)
        expect(metres, mark.id).toBeLessThan(30)
        return [mark.id, place.name, Math.round(metres)]
      })
    expect(ends).toContainEqual(['cashier-windows-07', '07-204', 0])
  })

  it('needs no walking network where the mark has a listed room', () => {
    expect(markEnd(one('cashier-windows-07'), campus)?.metres).toBeUndefined()
    expect(markEnd(one('bank-machine-07'), campus)).toBeUndefined()
  })
})
