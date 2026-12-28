import { describe, expect, it, vi } from 'vitest'
import type { PlanBlock } from '@/components/forestry/PlanBlockOffer'
import { planBlockSite } from './planBlockSite'
import type { LibraryEntry } from './projectLibrary'
import { findHeldPlanProject, startsItself } from './useHeldPlanProject'

const at = (x: number): PlanBlock =>
  ({
    projectId: 'p',
    blockId: 'b',
    name: 'Bench',
    schedule: 'Proposed',
    year: 2030,
    shape: 'As proposed',
    hectares: 10,
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [x, 53.9],
          [x + 0.005, 53.9],
          [x + 0.005, 53.905],
          [x, 53.905],
          [x, 53.9],
        ],
      ],
    },
  }) as PlanBlock
const entry = (id: string, name: string, updatedAt: number, blocks = 1) =>
  ({ id, name, updatedAt, blocks }) as LibraryEntry
const project = (block: PlanBlock) => ({ context: planBlockSite(block, []).context }) as never

describe('the road project already started for a plan block', () => {
  const block = at(-122.5)
  it('finds the newest one on the same ground, whatever it is called', async () => {
    const library = [entry('old', 'Bench · 2030 · Proposed', 1), entry('renamed', 'My access', 2)]
    const read = vi.fn(async () => project(block))
    expect((await findHeldPlanProject(block, library, read))?.id).toBe('old')
    expect((await findHeldPlanProject(block, library.slice(1), read))?.id).toBe('renamed')
  })
  it('passes over other ground, unreadable projects and an empty library', async () => {
    const library = [entry('elsewhere', 'Bench · 2030 · Proposed', 2), entry('broken', 'Bench · 2030 · Proposed', 1)]
    const read = async (id: string) => {
      if (id === 'broken') throw Error('unreadable')
      return project(at(-121))
    }
    expect(await findHeldPlanProject(block, library, read)).toBeNull()
    expect(await findHeldPlanProject(block, [], read)).toBeNull()
  })
})

describe('starting a road project as the designer opens', () => {
  it('waits for a press once the library names the block, even for another year', () => {
    const block = at(-122.5)
    expect(startsItself(block, [])).toBe(true)
    expect(startsItself(block, [entry('other', 'Bench road · 2030 · Proposed', 1)])).toBe(true)
    expect(startsItself(block, [entry('earlier', 'Bench · 2027 · Proposed', 1)])).toBe(false)
  })
})
