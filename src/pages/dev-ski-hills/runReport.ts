/**
 * What the resort's own report says of each run, joined to the runs by name. DOM-free.
 *
 * The report is a file read by hand (`scripts/ski-hills/read_report.py`), so it is always shown
 * with its date and never as the state of the hill now. A run it does not list has no state.
 */
import { formatNumber } from '@/lib/format'
import type { GroundPoint } from '@/lib/geo/terrainFraming'
import type { Rating, SkiRun } from './skiHill'

export type RunState = 'closed' | 'marginal' | 'groomed' | 'open'

export interface RunReport {
  source: string
  /** The resort's own time on the report, as `2026-12-16T02:23`. */
  reported: string
  read: string
  /** A long run has a row for each section; null is no limit that way. */
  runs: ReportRow[]
}

interface ReportRow {
  name: string
  state: RunState
  /** What the resort's trail map calls this stretch of a long run. */
  section: 'Upper' | 'Mid' | 'Lower' | null
  lowM: number | null
  highM: number | null
}

export interface RunPiece {
  rating: Rating | null
  line: GroundPoint[]
  state: RunState | null
  conditions?: SkiRun['parts'][number]['conditions']
  /** The name on the map: the run's, and its section where the resort has more than one. */
  label: string
}

const STATE_LABELS: Record<RunState, string> = {
  closed: 'Closed',
  marginal: 'Marginal',
  groomed: 'Groomed',
  open: 'Open',
}

const SECTION = /\s*\((upper|mid|lower)\)$/i

/** "The Last Spike (Lower)" here is "The Last Spike", in its lowest section, there. */
const plain = (name: string) =>
  name
    .replace(SECTION, '')
    .toLowerCase()
    .replace(/^the /, '')
    .replace(/[^a-z0-9]/g, '')

function rowsFor(run: SkiRun, report: RunReport | null) {
  if (!report || !run.name) return []
  const name = plain(run.name)
  return report.runs
    .filter((row) => plain(row.name) === name)
    .sort((a, b) => (b.lowM ?? -Infinity) - (a.lowM ?? -Infinity))
}

/**
 * A run's parts, cut where one section of the report gives way to the next.
 *
 * A run reported once is in that state wherever it overlaps the section, and closed all the way if
 * closed: being wrong that way round is the safe one.
 */
export function runPieces(run: SkiRun, report: RunReport | null): RunPiece[] {
  const name = run.name ?? ''
  if (run.nordicTrail) {
    return run.parts.map(({ rating, line, conditions }) => {
      const status = conditions?.status
      return { rating, line, conditions, state: status === 'open' || status === 'closed' ? status : null, label: name }
    })
  }
  const rows = rowsFor(run, report)
  return run.parts.flatMap(({ rating, line }): RunPiece[] => {
    if (rows.length < 2) {
      const row = rows[0]
      const overlaps = row && line[0][2] > (row.lowM ?? -Infinity) && line[line.length - 1][2] < (row.highM ?? Infinity)
      const state = row && (overlaps || row.state === 'closed') ? row.state : null
      return [{ rating, line, state, label: name }]
    }
    const pieces: RunPiece[] = []
    const add = (from: number, to: number, row: ReportRow | undefined) => {
      if (to <= from) return
      const label = row?.section ? `${name.replace(SECTION, '')} ${row.section}` : name
      pieces.push({ rating, line: line.slice(from, to + 1), state: row?.state ?? null, label })
    }
    let lowest = Infinity
    let from = 0
    let current: ReportRow | undefined
    line.forEach((point, i) => {
      // The lowest so far, so a level stretch at the limit is cut once.
      lowest = Math.min(lowest, point[2])
      const here = rows.find((row) => lowest >= (row.lowM ?? -Infinity))
      if (i && here !== current) {
        add(from, i, current)
        from = i
      }
      current = here
    })
    add(from, line.length - 1, current)
    return pieces
  })
}

/** Reported closed from top to bottom. */
export const runClosed = (run: SkiRun, report: RunReport | null) =>
  runPieces(run, report).every((piece) => piece.state === 'closed')

/** "Closed", or "Groomed above 1,592 m, closed below". */
export function reportedState(run: SkiRun, report: RunReport): string {
  const pieces = runPieces(run, report)
  const bands = rowsFor(run, report)
    .filter((row) => pieces.some((piece) => piece.state === row.state) && run.topM > (row.lowM ?? -Infinity))
    .filter((row, _, all) => all.length === 1 || run.bottomM < (row.highM ?? Infinity))
    .filter((row, i, all) => !i || all[i - 1].state !== row.state)
  if (!bands.length) return 'Not listed'
  const said = bands
    .map((row, i) => {
      const label = i ? STATE_LABELS[row.state].toLowerCase() : STATE_LABELS[row.state]
      if (bands.length === 1) return label
      const next = bands[i + 1]
      return next ? `${label} above ${formatNumber(next.highM ?? 0)} m` : `${label} below`
    })
    .join(', ')
  return pieces.some((piece) => piece.state === null) ? `${said}; part not listed` : said
}

/** "16 Dec 2026". The report's time is the resort's, so no time zone is applied. */
export function reportDate(report: RunReport): string {
  const [year, month, day] = report.reported.slice(0, 10).split('-').map(Number)
  const name = new Intl.DateTimeFormat('en-CA', { month: 'short', timeZone: 'UTC' })
    .format(Date.UTC(year, month - 1, day))
    .replace('.', '')
  return `${day} ${name} ${year}`
}
