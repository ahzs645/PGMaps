import { expect, it } from 'vitest'
import { instructionRef, resumeInstruction } from './instructionLink'
import { tripGuide } from './tripGuide'
import {
  estimateWalk,
  guideAtPace,
  timeBreakdown,
  transferSeconds,
  walkingMinutes,
} from '../../lib/routeTools/indoorTiming'

it('resumes a matching step, preserving old links and dropping a stale instruction', () => {
  const guide = tripGuide([
    { message: 'Start', floor: '1' },
    { message: 'Take the lift up to Floor 3', floor: '1' },
    { message: 'Arrive', floor: '3' },
  ])
  const ref = instructionRef(guide, 1)
  expect(resumeInstruction(guide, 1, ref)).toBe(1)
  expect(resumeInstruction(guide, 1)).toBe(1)
  const other = { ...guide[1], lift: 'Another car' }
  expect(resumeInstruction([guide[0], other, guide[2]], 1, ref)).toBeUndefined()
  expect(resumeInstruction(guide, 2, ref)).toBeUndefined()
  expect(resumeInstruction(guide, 5)).toBeUndefined()
  expect(resumeInstruction([guide[0], { ...guide[1], title: 'Turn right' }, guide[2]], 1, ref)).toBeUndefined()
})
it('changes the walking allowance only, without changing the step, bookmark or boarding wait', () => {
  const original = tripGuide([
    { message: 'Start', floor: '1', metres: 216 },
    { message: 'Take the lift up to Floor 3', floor: '1' },
    { message: 'Arrive', floor: '3' },
  ])
  const slower = guideAtPace(original, true)
  expect(slower[0].left.minutes).toBe(5)
  expect(original[0].left.minutes).toBe(4)
  expect(slower[1].left.transfer).toBe(50)
  expect(instructionRef(slower, 1)).toBe(instructionRef(original, 1))
  expect(timeBreakdown(slower[0].left, true)).toContain('4 min 30 s walking at 48 m/min · 50 s')
  for (const distance of [3, 72, 150, 1200])
    expect(walkingMinutes(distance, 0, true)).toBeGreaterThanOrEqual(walkingMinutes(distance))
})

it('counts boarding once per lift ride, including the basement and facility levels', () => {
  const ride = (storey: string, to: string) => ({ move: 'lift', storey, to })
  expect(
    transferSeconds([
      ride('1', '2'),
      ride('2', '3'),
      { move: 'right' },
      ride('3', 'B'),
      { move: 'stairs', storey: '14-2', to: '14-3' },
    ]),
  ).toEqual([45, 5, 0, 55, 10])
  expect(
    transferSeconds([
      { ...ride('1', '2'), lift: 'A' },
      { ...ride('2', '3'), lift: 'B' },
    ]),
  ).toEqual([45, 45])
  expect(estimateWalk(3).time).toBe('under 5 s')
  expect(estimateWalk(3, 0, true).time).toBe('under 5 s')
  expect(estimateWalk(15).time).toBe('15 s')
  expect(walkingMinutes(3)).toBe(1)
  expect(walkingMinutes(72)).toBe(1)
  const guide = tripGuide([
    { message: 'Start', floor: '1', metres: 72 },
    { message: 'Take the lift up to Floor 3', floor: '1' },
    { message: 'Arrive', floor: '3' },
  ])
  expect(guide[0].left.minutes).toBe(2)
})
