import { describe, expect, it } from 'vitest'
import type { PlanDisplaySettings } from './planDisplay'
import { PLAN_DISPLAY_FILE_SCHEMA, planDisplayFile, readPlanDisplayFile } from './planDisplayFile'

const source: PlanDisplaySettings = {
  classes: [
    { id: 'main', name: 'Mainline', alignmentIds: ['a'] },
    { id: 'spur', name: 'Spur', alignmentIds: ['b'] },
  ],
  configurations: [
    {
      id: 'c1',
      name: 'Field',
      styles: { selected: { centreline: { color: '#112233', widthM: 5 } } },
      classStyles: {
        spur: { labels: false, nonSelected: { centreline: { dash: 'dashed' } }, labelFormat: { sizePt: 9 } },
      },
      labels: { background: 'halo' },
    },
  ],
  activeId: 'c1',
}

let n = 0
const ids = () => `new-${++n}`

describe('plan display files', () => {
  it('names classes and never carries roads or ids', () => {
    const file = planDisplayFile(source)
    expect(file.schema).toBe(PLAN_DISPLAY_FILE_SCHEMA)
    expect(file.classes).toEqual(['Mainline', 'Spur'])
    expect(JSON.stringify(file)).not.toMatch(/"a"|"b"|alignmentIds|"c1"|activeId/)
    expect(file.configurations[0].classStyles).toHaveProperty('Spur')
  })

  it('adds the configurations, matching class looks by name and adding a class it lacks', () => {
    n = 0
    const target: PlanDisplaySettings = {
      classes: [{ id: 'x', name: 'spur', alignmentIds: ['r1'] }],
      configurations: [{ id: 'mine', name: 'Field', labels: { sizePt: 8 } }],
      activeId: 'mine',
    }
    const file = JSON.parse(
      JSON.stringify(
        planDisplayFile({
          ...source,
          configurations: [
            {
              ...source.configurations![0],
              classStyles: { ...source.configurations![0].classStyles, main: { labels: false } },
            },
          ],
        }),
      ),
    )
    const read = readPlanDisplayFile(file, target, ['r1'], ids)
    // The project's own configuration and active choice are untouched.
    expect(read.settings.activeId).toBe('mine')
    expect(read.settings.configurations![0]).toEqual(target.configurations![0])
    const added = read.settings.configurations![1]
    expect(added.name).toBe('Field (2)')
    expect(read.added).toEqual(['Field (2)'])
    // "Spur" is the project's "spur"; "Mainline" is added with no roads.
    expect(added.classStyles?.x).toMatchObject({ labels: false, labelFormat: { sizePt: 9 } })
    const mainline = read.settings.classes!.find((c) => c.name === 'Mainline')!
    expect(mainline.alignmentIds).toEqual([])
    expect(added.classStyles?.[mainline.id]).toEqual({ labels: false })
    expect(read.settings.classes!.find((c) => c.id === 'x')!.alignmentIds).toEqual(['r1'])
    expect(read.notes.join(' ')).toMatch(/Mainline.*no roads/)
    expect(read.notes.join(' ')).toMatch(/Field \(2\)/)
    expect(added.styles?.selected?.centreline).toEqual({ color: '#112233', widthM: 5 })
  })

  it('refuses a file that does not read, as the project file would', () => {
    expect(() => readPlanDisplayFile({ schema: 'other' }, undefined, [], ids)).toThrow(/not a plan display file/)
    expect(() =>
      readPlanDisplayFile(
        { schema: PLAN_DISPLAY_FILE_SCHEMA, classes: [], configurations: [{ name: 'X', labels: { sizePt: 'big' } }] },
        undefined,
        [],
        ids,
      ),
    ).toThrow()
    const full: PlanDisplaySettings = {
      configurations: Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, name: `C${i}` })),
    }
    expect(() => readPlanDisplayFile(planDisplayFile(source), full, [], ids)).toThrow(/at most 20/)
  })
})
