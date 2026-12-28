import { describe, expect, it } from 'vitest'
import { onFloor, readMarks } from './campusMarks'
import file from './campus-marks.json'
import { withoutOver } from './marksOverFloor'

const marks = readMarks(file)
const outdoors = marks.filter((mark) => !onFloor(mark))
const over = (storey: 'B' | '1' | '2' | '3' | '4', chosen?: string) => {
  const kept = new Set(withoutOver(marks, storey, chosen))
  return marks.filter((mark) => !kept.has(mark)).map(({ id }) => id)
}

describe('the outdoor places over an open floor', () => {
  it('leaves out what stands on the deck over Floor 1', () => {
    for (const storey of ['1', 'B'] as const)
      expect(over(storey).sort()).toEqual([
        'artwork-the-16000',
        'bike-rack-04',
        'bike-rack-08',
        'car-charger-03',
        'sign-campus-rules-agora',
        'sign-plaque-library',
      ])
  })
  it('keeps everything beside the higher floors, and the chosen one', () => {
    for (const storey of ['2', '3', '4'] as const) expect(over(storey), storey).toEqual([])
    expect(over('1', 'bike-rack-04')).not.toContain('bike-rack-04')
    expect(outdoors.length).toBeGreaterThan(100)
  })
})
