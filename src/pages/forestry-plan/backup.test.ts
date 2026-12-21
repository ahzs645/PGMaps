import { describe, expect, it } from 'vitest'
import { setEntry } from '../block-planning/edits'
import { emptyPlan } from '../block-planning/plan'
import { readProjectFile, writeProjectFile, type ProjectFile } from './backup'
import { practicePlan } from './scenarios'
import {
  currentNotes,
  impactRevision,
  resolvePick,
  roadRevision,
  routeRevisionFor,
  selection,
  type Note,
} from './selection'

const plan = practicePlan('princeGeorge')
const block = plan.blocks[0]
const { pick } = selection(plan, block.id, 'deferred')!
const observation = { pick, summary: 'Synthetic estimate', date: '21/12/2026, 08:30' }
const road = {
  name: 'Forest access',
  project: 'Access study',
  geometry: {
    type: 'LineString' as const,
    coordinates: [
      [-122.766, 53.992],
      [-122.769, 53.991],
    ],
  },
}
const rows: Note[] = [
  { ...observation, tool: 'road-design', road },
  { ...observation, tool: 'visual-quality', routeRevision: roadRevision(road) },
  { ...observation, tool: 'impact', landscape: impactRevision(plan, pick.scheduleId) },
  { ...observation, tool: 'eca' },
  { ...observation, tool: 'timber-volume' },
  { ...observation, tool: 'thlb-impact' },
]
const project: ProjectFile = { name: 'Prince George – test', plan, rows, pick }
const file = { ...project, format: 'pgmaps-forestry-project/v1' }

describe('portable forestry project', () => {
  it('reopens every kept result and road with only project data, independent of the browser library', () => {
    const local = { ...project, id: 'local-only', modified: 999, otherProjects: ['Private name'] }
    const json = writeProjectFile(local)
    expect(json).not.toContain('local-only')
    expect(json).not.toContain('Private name')
    const reopened = readProjectFile(JSON.parse(json))
    expect(reopened).toEqual(project)
    expect(resolvePick(reopened.plan, reopened.pick)?.year).toBe(2036)
    expect(currentNotes(reopened.rows, reopened.plan, pick)).toEqual(rows)
    expect(reopened.rows[0].road?.geometry).not.toBe(road.geometry)
  })

  it('carries road widths and the reviewer’s own answers', () => {
    const wide = { ...road, width: 18.5, widthFrom: 'design' as const, clearing: 24 }
    const answer = {
      blockId: block.id,
      topic: 'views' as const,
      verdict: 'meets' as const,
      words: 'Screened by the retained strip.',
      date: '2026-12-21',
      footprint: 'Polygon:5:0123abcd',
      replaced: 'settle' as const,
    }
    const kept: ProjectFile = {
      ...project,
      rows: [
        { ...observation, tool: 'road-design', road: wide },
        {
          ...observation,
          tool: 'standards-unit-builder',
          routeRevision: routeRevisionFor('standards-unit-builder', wide),
        },
      ],
      answers: [answer],
    }
    const reopened = readProjectFile(JSON.parse(writeProjectFile(kept)))
    expect(reopened).toEqual(kept)
    expect(currentNotes(reopened.rows, reopened.plan, pick)).toHaveLength(2)
    const refuse = (change: object) => expect(() => readProjectFile({ ...file, ...change })).toThrow()
    refuse({ answers: [answer, answer] })
    refuse({ answers: [{ ...answer, topic: 'weather' }] })
    refuse({ answers: [{ ...answer, footprint: '' }] })
    refuse({ roads: [{ ...wide, width: 900 }] })
  })

  it('carries roads that wait for a block, and refuses the same road twice', () => {
    const waiting = { ...project, roads: [{ ...road, name: 'Spur' }] }
    expect(readProjectFile(JSON.parse(writeProjectFile(waiting)))).toEqual(waiting)
    expect(() => readProjectFile({ ...file, roads: [road, road] })).toThrow()
  })

  it('retains earlier revisions without assigning a stale check to the new cut', () => {
    const updated = setEntry(plan, 'proposed', block.id, { year: 2033 })
    const revised = selection(updated, block.id, 'deferred')!.pick
    const newest: Note = { ...observation, summary: 'Later cut', tool: 'eca', pick: revised }
    const roundTrip = readProjectFile(
      JSON.parse(writeProjectFile({ ...project, plan: updated, pick: revised, rows: [...rows, newest] })),
    )
    expect(roundTrip.rows).toHaveLength(7)
    expect(currentNotes(roundTrip.rows, roundTrip.plan, revised)).toEqual([newest])
  })

  it('supports empty work and an uncut selection, but rejects an uncut check', () => {
    const blank = { name: 'Untouched plan', plan: emptyPlan(2026), rows: [] }
    expect(readProjectFile(JSON.parse(writeProjectFile(blank)))).toEqual(blank)
    const uncut = selection(plan, block.id, 'none')!.pick
    expect(readProjectFile({ ...file, pick: uncut }).pick).toEqual(uncut)
    expect(() => readProjectFile({ ...file, rows: [{ ...rows[0], pick: uncut }] })).toThrow(/revision/)
  })

  it('preserves more than 60 observations, including checks on removed proposals', () => {
    const earlier = Array.from({ length: 80 }, (_, i) => ({ ...rows[0], pick: { ...pick, blockId: 'retired-' + i } }))
    const restored = readProjectFile(JSON.parse(writeProjectFile({ ...project, rows: earlier })))
    expect(restored.rows).toEqual(earlier)
    expect(currentNotes(restored.rows, restored.plan, pick)).toEqual([])
  })

  it('rejects the wrong file, corrupt plan, silent data loss or invalid project metadata', () => {
    expect(() => readProjectFile(plan)).toThrow()
    expect(() => readProjectFile({ ...file, format: 'pgmaps-forestry-project/v2' })).toThrow(/backup/)
    expect(() => readProjectFile({ ...file, plan: { ...plan, blocks: [{ ...block, shapes: [] }] } })).toThrow(/shapes/)
    expect(() => readProjectFile({ ...file, plan: { ...plan, crossings: [null] } })).toThrow(/review/)
    expect(() => readProjectFile({ ...file, name: '   ' })).toThrow(/name/)
    expect(() => writeProjectFile({ ...project, name: 'x'.repeat(101) })).toThrow(/name/)
    expect(() => readProjectFile({ ...file, rows: [rows[0], rows[0]] })).toThrow(/Duplicate/)
    expect(() => readProjectFile({ ...file, pick: { ...pick, revision: 'not json' } })).toThrow(/revision/)
    expect(() =>
      readProjectFile({ ...file, pick: { ...pick, revision: pick.revision.replace('Polygon:', 'LineString:') } }),
    ).toThrow(/revision/)
  })

  it.each([
    { tool: 'unknown' },
    { tool: 'eca', extra: 'wrong' },
    { tool: 'impact', landscape: 'bad key' },
    { tool: 'visual-quality', routeRevision: 'Polygon:123:deadbeef' },
    { tool: 'eca', routeRevision: roadRevision(road) },
    { tool: 'timber-volume', road },
    { tool: 'thlb-impact', landscape: 'deadbeef' },
    { tool: 'road-design', date: 42 },
    { tool: 'road-design', summary: '' },
    { tool: 'road-design', road: { ...road, geometry: { type: 'Point', coordinates: [-123, 53] } } },
    { tool: 'road-design', road: { ...road, geometry: { type: 'LineString', coordinates: [[-123, 53]] } } },
    {
      tool: 'road-design',
      road: {
        ...road,
        geometry: {
          type: 'LineString',
          coordinates: [
            [-123, 53],
            [-123, 53],
          ],
        },
      },
    },
    {
      tool: 'road-design',
      road: {
        ...road,
        geometry: {
          type: 'LineString',
          coordinates: [
            [-123, 53],
            [-123, 93],
          ],
        },
      },
    },
  ])('rejects malformed or misplaced $tool data', (row) => {
    expect(() => readProjectFile({ ...file, rows: [{ ...observation, ...row }] })).toThrow(/Saved check 1/)
  })
})
