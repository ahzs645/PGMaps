import { expect, it } from 'vitest'
import raw from '../campus-marks.json'
import { readMarks } from '../campusMarks'
import { lampGlasses, lights } from '../outdoorPieces'
import { BARE_HEIGHT, isPhone } from '../phonePieces'
import { frameLamps, LAMP_FIELDS, lampsBeside, lampsBurn, lampStrength, LOW_LAMP, streetLamps } from './lamps'

const lamps = streetLamps({ at: () => 760 })

it('has the glass of every lamp over its own ground', () => {
  expect(lamps.length).toBe(LAMP_FIELDS * lampGlasses.length)
  expect(lampGlasses.length).toBeGreaterThan(lights.length)
  for (let i = 0; i < lamps.length; i += LAMP_FIELDS) {
    expect(lamps[i + 1] - 760).toBeCloseTo(lamps[i + 3], 3)
    expect(lamps[i + 3]).toBeGreaterThan(3)
    expect(lamps[i + 3]).toBeLessThan(18.5)
  }
  expect(streetLamps({ at: () => NaN })).toHaveLength(0)
})

it('has a small lamp under the roof of each help phone that has its lit band', () => {
  const phones = readMarks(raw).filter(isPhone)
  const lit = phones.filter(({ paint }) => paint !== 'bare')
  const more = streetLamps({ at: () => 760 }, phones).subarray(lamps.length)
  expect(more).toHaveLength(LAMP_FIELDS * lit.length)
  for (let i = 3; i < more.length; i += LAMP_FIELDS) {
    expect(more[i]).toBeGreaterThan(1.7)
    expect(more[i]).toBeLessThan(BARE_HEIGHT)
    expect(more[i]).toBeLessThan(LOW_LAMP)
    expect(lampStrength(more[i])).toBeLessThan(lampStrength(LOW_LAMP) / 4)
  }
})

it('comes on as the sun sets', () => {
  expect([20, 1, -1, -3, -40].map(lampsBurn)).toEqual([0, 0, 0.5, 1, 1])
})

it('gives a lamp up only once it is dark', () => {
  let was = new Map<number, number>()
  for (let step = 0; step < 400; step++) {
    const beside = lampsBeside(lamps, [-60 + step * 0.5, 762, 40], 90, 8)
    const now = new Map(beside.map(({ at, share }) => [at, share]))
    expect(beside).toHaveLength(8)
    if (step)
      for (const at of new Set([...was.keys(), ...now.keys()]))
        expect(Math.abs((was.get(at) ?? 0) - (now.get(at) ?? 0))).toBeLessThan(0.11)
    was = now
  }
})

it('gives an engine at most four lamps that shine down', () => {
  const sent = frameLamps(lamps, { eye: [0, 762, 0], bearing: 0, pitch: 0 }, 1, (at) => at)
  expect(sent).toHaveLength(48)
  expect([...sent.subarray(3, 6)]).toEqual([0, -1, 0])
})
