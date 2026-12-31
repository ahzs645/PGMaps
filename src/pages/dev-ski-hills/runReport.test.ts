import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { reportDate, reportedState, runClosed, runPieces, type RunReport } from './runReport'
import { boundarySigns, hillScale, mostlyInside, runFeatures, signsAt, type SkiHill } from './skiHill'

const read = <T>(file: string) => JSON.parse(readFileSync(new URL(`./data/${file}`, import.meta.url), 'utf8')) as T
const hill = read<SkiHill>('revelstoke.json')
const run = (id: string) => hill.runs.find((r) => r.id === id)!

type Row = RunReport['runs'][number]
const row = (
  name: string,
  state: Row['state'],
  lowM: number | null,
  highM: number | null,
  section: Row['section'] = null,
): Row => ({ name, state, section, lowM, highM })
const report: RunReport = {
  source: '',
  reported: '2026-12-16T02:23',
  read: '',
  runs: [
    row('The Last Spike', 'groomed', 1592, null, 'Upper'),
    row('The Last Spike', 'closed', 794, 1592, 'Mid'),
    row('The Last Spike', 'closed', null, 794, 'Lower'),
    row('Critical Path', 'groomed', 1592, null, 'Upper'),
    row("Fast Fred's", 'closed', 794, 1592),
    row('Ripper Connector', 'groomed', 1592, null),
  ],
}

describe('the resort report', () => {
  it('cuts a run where its state changes and loses none of it', () => {
    const pieces = runPieces(run('the-last-spike'), report)
    for (const { line, state } of pieces) {
      const middle = line[Math.floor(line.length / 2)][2]
      expect(state).toBe(middle > 1592 ? 'groomed' : 'closed')
      expect(line.length).toBeGreaterThan(1)
    }
    const steps = (lines: unknown[][]) => lines.reduce((sum, line) => sum + line.length - 1, 0)
    expect(steps(pieces.map((p) => p.line))).toBe(steps(run('the-last-spike').parts.map((p) => p.line)))
    expect(runClosed(run('the-last-spike'), report)).toBe(false)
    expect(reportedState(run('the-last-spike'), report)).toBe('Groomed above 1,592 m, closed below')
  })

  it('names the sections of a run that has several, as the trail map does', () => {
    const labels = (id: string) => [...new Set(runPieces(run(id), report).map((piece) => piece.label))].sort()
    expect(labels('the-last-spike')).toEqual(['The Last Spike Lower', 'The Last Spike Mid', 'The Last Spike Upper'])
    expect(labels('the-last-spike-lower')).toEqual(['The Last Spike Lower'])
    expect(labels('critical-path')).toEqual(['Critical Path'])
    expect(labels('kill-the-banker')).toEqual(['Kill The Banker'])
  })

  it('finds a run under the name the resort gives it, in its own section', () => {
    expect(reportedState(run('the-last-spike-lower'), report)).toBe('Closed')
    expect(reportedState(run('the-ripper-connector'), report)).toBe('Groomed')
  })

  it('spreads a closure over the whole run, but never an opening', () => {
    expect(runClosed(run('fast-freds'), report)).toBe(true)
    expect(reportedState(run('critical-path'), report)).toBe('Groomed; part not listed')
  })

  it('says nothing of a run that is not listed, or a hill with no report', () => {
    expect(reportedState(run('kill-the-banker'), report)).toBe('Not listed')
    expect(runClosed(run('kill-the-banker'), report)).toBe(false)
    expect(runFeatures(hill).features.some((f) => f.properties?.closed)).toBe(false)
  })

  it('reads the date as the resort wrote it', () => {
    expect(reportDate(report)).toBe('16 Dec 2026')
  })

  it('has a home on the map for nearly every run on file', () => {
    const file = read<RunReport>('revelstoke-report.json')
    const listed = hill.runs.filter((r) => r.name && reportedState(r, file) !== 'Not listed')
    expect(listed.length).toBeGreaterThan(30)
  })
})

describe.each([hill, read<SkiHill>('hart.json')])('the boundary signs', (each) => {
  it('stand outside the boundary, the first four all round it', () => {
    const { features } = boundarySigns(each)
    expect(features.length).toBeGreaterThanOrEqual(8)
    for (const { geometry } of features) {
      const [lng, lat] = geometry.coordinates
      expect(mostlyInside([[lng, lat, 0]], each.boundary)).toBe(false)
    }
    const { zoom } = hillScale(each)
    expect([signsAt(zoom, zoom), signsAt(zoom + 1.5, zoom), signsAt(zoom + 3, zoom)]).toEqual([4, 8, 16])
  })
})
