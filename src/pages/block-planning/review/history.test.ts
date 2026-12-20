import { describe, expect, it } from 'vitest'
import { parseFspText } from '@/lib/legal/fspText'
import plan24 from '../../../../packages/legal-rules/catalogue/fsp/bc.fsp.24.json'
import { readPacks } from '../../../../scripts/legal-rules/read-packs'
import { samplePlan, parsePlan } from '../plan'
import { saveHistory, removeBlock, removeSchedule } from '../edits'
import {
  datedRevisions,
  chronology,
  historyCurrent,
  newEvent,
  reconstruct,
  selectedRelease,
  snapshotSchema,
  type Phase,
  type Snapshot,
} from './history'

const library = readPacks()
const plan = samplePlan()
const event = (phase: Phase, date: string) => newEvent(plan, plan.blocks[0], phase, date, library)
const survey: Snapshot = {
  source: 'Archive',
  method: 'One unit',
  observed: '2021-12-31',
  available: '2022-02-01',
  unit: 'A6',
  old: 275,
  interior: 85,
  cflb: 1000,
  patches: [25, 25, 25, 25],
}
const early = { ...event('planning', '2022-02-01'), snapshot: survey }
const late = {
  ...event('approval', '2024-07-26'),
  snapshot: { ...survey, observed: '2024-01-01', available: '2024-07-26', patches: [20, 10, 30, 40] } as Snapshot,
}
describe('historical events', () => {
  it('withholds future and undated FSP revisions including an approval recorded after the start', () => {
    const text = parseFspText(plan24)
    expect(datedRevisions(text, '2025-03-13').map((r) => r.amendment)).not.toContain(26)
    expect(datedRevisions(text, '2025-03-14').map((r) => r.amendment)).toContain(26)
    expect(datedRevisions({ ...text, revisions: [{ ...text.revisions[0], dates: [] }] }, '2026-01-01')).toEqual([])
  })
  it('keeps each event independent and preserves source gaps', () => {
    expect(selectedRelease(event('start', '2024-05-01'), 'bc.fppr', library)).toBeUndefined()
    expect(selectedRelease(late, 'bc.fppr', library)?.version).toBe('1.4.20240715')
    expect(chronology([late, event('start', '2024-05-01')])).toHaveLength(1)
    expect(chronology([early, late])).toEqual([])
    expect(() => event('end', '2024-02-31')).toThrow()
  })
  it('round trips, isolates schedule and geometry, and leaves other plan inputs alone', () => {
    const saved = saveHistory(saveHistory(plan, early), late)
    expect(saved.blocks).toBe(plan.blocks)
    expect(saved.schedules).toBe(plan.schedules)
    const opened = parsePlan(JSON.parse(JSON.stringify(saved)))
    expect(opened.history).toEqual([early, late])
    expect(removeBlock(opened, early.block).history).toEqual([])
    expect(removeSchedule(opened, early.schedule).history).toEqual([])
    expect(historyCurrent({ ...opened, area: { ...opened.area, ndu: '' } }, early)).toBe(false)
    expect(() => parsePlan({ ...opened, history: [early, early] })).toThrow()
  })
  it('guards availability, uses the required old share for B, and compares like methods', () => {
    const view = (day: string, events = [early, late]) => reconstruct(events, day, plan.area.district, plan.area.ndu)
    expect(view('2022-01-31').old).toBeUndefined()
    expect(view('2022-02-01')).toMatchObject({ excluded: 1, required: 290, requiredInterior: 116, delta: null })
    expect(view('2024-07-26').delta).toBe(-40)
    expect(
      view('2024-07-26', [early, { ...late, snapshot: { ...late.snapshot, method: 'Different' } }]).delta,
    ).toBeNull()
    expect(view('2024-07-26', [{ ...early, snapshot: { ...survey, patches: [0, 0, 0, 0] } }]).young).toBeNull()
    expect(() => snapshotSchema.parse({ ...survey, interior: 350 })).toThrow()
    expect(() => snapshotSchema.parse({ ...survey, available: '2014-01-01' })).toThrow()
  })
})
