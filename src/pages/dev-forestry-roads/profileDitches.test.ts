import { describe, expect, it } from 'vitest'
import { ditchDetail, ditchEndLabels, ditchFlow, ditchGradeLabel, ditchStretches, ditchTips } from './profileDitches'
import { formatStationLabel } from './roadStationing'

const station = (chainage: number) => formatStationLabel(chainage, null)
const line = (levels: (number | null)[], step = 10) => levels.map((design, i) => ({ x: i * step, design }))
const none = (n: number) => line(Array.from({ length: n }, () => null))

describe('ditch stretches', () => {
  it('end where the ditch does, one for each run of stations', () => {
    const ditches = ditchStretches(line([null, 10, 9.8, 9.6, null, 9, 8.9]), none(7))
    expect(ditches.map((d) => [d.side, d.start, d.end, d.startLevel, d.endLevel])).toEqual([
      ['left', 10, 30, 10, 9.6],
      ['left', 50, 60, 9, 8.9],
    ])
    expect(ditches[0].pieces).toHaveLength(1)
    expect(ditches[0].pieces[0].gradePercent).toBeCloseTo(-2, 9)
    expect(ditches[0].low).toBeNull()
  })

  it('split where the bottom bends, and name a low point inside', () => {
    const [ditch] = ditchStretches(line([10, 9.8, 9.6, 9.9, 10.2]), none(5))
    expect(ditch.pieces.map((p) => [p.start, p.end, Number(p.gradePercent.toFixed(6))])).toEqual([
      [0, 20, -2],
      [20, 40, 3],
    ])
    expect(ditch.low).toEqual({ x: 20, level: 9.6 })
    const detail = ditchDetail(ditch, station)
    expect(detail).toContain('0+000.0 (10.00 m) to 0+040.0 (10.20 m)')
    expect(detail).toContain('−2.00% to 0+020.0, water runs ahead; +3.00% to 0+040.0, water runs back')
    expect(detail).toContain('Low point inside the ditch at 0+020.0 (9.60 m)')
  })

  it('keep one grade over bends of a few centimetres', () => {
    expect(ditchStretches(line([10, 9.83, 9.6]), none(3))[0].pieces).toHaveLength(1)
  })

  it('join both sides only where they are one line', () => {
    const both = ditchStretches(line([10, 9.8, null]), line([10, 9.802, null]))
    expect(both.map((d) => d.side)).toEqual(['both'])
    const apart = ditchStretches(line([10, 9.8, null]), line([10, 9.8, 9.6]))
    expect(apart.map((d) => d.side)).toEqual(['left', 'right'])
  })

  it('call a dip of a few centimetres no low point', () => {
    expect(ditchStretches(line([10, 9.99, 10.2]), none(3))[0].low).toBeNull()
  })

  it('tell of both sides where they share a line for part of the way', () => {
    const shared = ditchTips(ditchStretches(line([null, 9.8, 9.6]), line([10, 9.8, 9.6])), station)
    expect(shared.get('left-10')).toMatch(/^Left ditch bottom[^]*\nRight ditch bottom/)
    expect(shared.get('right-0')).toMatch(/^Right ditch bottom[^]*\nLeft ditch bottom/)
    const apart = ditchTips(ditchStretches(line([9, 8.8, 8.6]), line([10, 9.8, 9.6])), station)
    expect(apart.get('left-0')).not.toContain('Right')
  })

  it('hold a ditch at one station, which has no grade', () => {
    const [ditch] = ditchStretches(line([null, 9, null]), none(3))
    expect(ditch).toMatchObject({ start: 10, end: 10, pieces: [], low: null })
    expect(ditchDetail(ditch, station)).toBe('Left ditch at one calculated station, 0+010.0 (9.00 m).')
  })
})

describe('ditch labels', () => {
  it('point the way water runs on the drawn profile, and nowhere when level', () => {
    expect(ditchGradeLabel('left', -1.54)).toBe('L −1.54% →')
    expect(ditchGradeLabel('both', 2)).toBe('L+R +2.00% ←')
    expect(ditchGradeLabel('right', 0.004)).toBe('R 0.00%')
    expect([ditchFlow(-1), ditchFlow(1), ditchFlow(-0.004)]).toEqual(['ahead', 'back', 'level'])
  })

  it('give an end its station and level, then its level alone', () => {
    expect(ditchEndLabels(180, 643.451, station)).toEqual(['0+180.0 · 643.45', '643.45'])
  })
})
