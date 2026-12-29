/** The shift log as a page to print: what is open, what is out, and who did what when. */
import type { Block, CellInput, Document, ThemeInput } from 'document-kit'
import { b, br, heading, none, p, REPORT_MUTED, REPORT_THEME, t, table } from '@/lib/documentKit/blocks'
import type { RiskLevel } from '@pgmaps/geo-toolkit/calculations/watch'
import { levelWords, type TwinSite } from './model'
import type { Paper } from './paper'
import { localDayOf } from '@/lib/localDay'

export interface LogEntry {
  id: number
  /** When it was done, by the clock on the wall. */
  at: string
  who: string
  site: TwinSite['id']
  /** Where the replay's clock stood, in hours from its now. */
  time: number
  kind: 'decision' | 'request' | 'reply' | 'mission' | 'field' | 'note'
  text: string
  condition?: string
  mission?: string
}
export const wallTime = (at: string) =>
  new Date(at).toLocaleTimeString('en-CA', { hour: '2-digit', minute: '2-digit', hour12: false })
export const wallDate = (at: string | Date) =>
  new Date(at).toLocaleDateString('en-CA', { day: 'numeric', month: 'short', year: 'numeric' })

/** The name of this computer's time zone, such as PST. */
const zone = (at: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZoneName: 'short' })
    .formatToParts(at)
    .find(({ type }) => type === 'timeZoneName')?.value ?? ''

export interface Handover {
  who: string
  place: string
  /** Rows ready to print, worst first. */
  open: { what: string; level: RiskLevel; reading: string; next: string; state: string }[]
  out: { what: string; when: string; state: string }[]
  asked: { what: string; to: string; state: string }[]
  entries: { when: string; place: string; who: string; text: string }[]
  /** The day each place here replays, since the readings are from then. */
  days: string[]
}

const RULE = { style: 'single', width: 0.5, color: 'd4d7db' } as const
const NO_RULE = { style: 'none' } as const
/** A plain sheet: large light figures, small quiet labels and hairlines, no boxes. */
const theme: ThemeInput = {
  ...REPORT_THEME,
  headings: [
    { size: 28, bold: false, before: 0, after: 2 },
    { size: 12, bold: true, before: 20, after: 5 },
  ],
  table: {
    size: 9,
    headerFill: '',
    headerAlign: 'left',
    headerText: { bold: false, color: REPORT_MUTED, size: 8 },
    outerBorder: NO_RULE,
    innerBorder: RULE,
    cellPadding: { top: 5, bottom: 5, left: 0, right: 10 },
  },
}
const levelInk: Record<RiskLevel, string> = { high: 'b42318', medium: '93500a', low: '475467' }

export function shiftDocument(log: Handover, at = new Date()): Document {
  const section = (title: string, head: string[], rows: CellInput[][], widths: number[], empty: string) => [
    heading(2, title),
    rows.length ? { ...table(head, rows, widths), cantSplit: true, borders: { insideVertical: NO_RULE } } : none(empty),
  ]
  /** A row across the page with no lines but the one over it. */
  const across = (cells: CellInput[], over = true): Block => ({
    type: 'table',
    columnWidths: cells.map(() => 1),
    borders: {
      top: over ? RULE : NO_RULE,
      bottom: NO_RULE,
      left: NO_RULE,
      right: NO_RULE,
      insideHorizontal: NO_RULE,
      insideVertical: NO_RULE,
    },
    rows: [{ cells }],
  })
  const count = (n: number, label: string): CellInput => ({
    content: [t(String(n), { size: 24 }), br, t(label, { color: REPORT_MUTED, size: 8.5 })],
    padding: { top: 8, bottom: 4 },
  })
  return {
    metadata: { title: 'Shift log' },
    theme,
    sections: [
      {
        body: [
          p([
            t('DEMONSTRATION. Readings replay public records; missions, requests and replies are simulated.', {
              color: REPORT_MUTED,
              size: 8.5,
            }),
          ]),
          heading(1, 'Shift log'),
          p(
            [
              b(log.place),
              t(`   ${wallDate(at)}, ${wallTime(at.toISOString())} ${zone(at)}   On shift: ${log.who || 'not named'}`, {
                color: REPORT_MUTED,
              }),
            ],
            { spacing: { after: 3 } },
          ),
          p(
            [
              t(`Replayed: ${log.days.join('; ')}. Readings are as at each replay's now.`, {
                color: REPORT_MUTED,
                size: 8.5,
              }),
            ],
            {
              spacing: { after: 12 },
            },
          ),
          across([
            count(log.open.length, 'Still open'),
            count(log.out.length, 'Out or planned'),
            count(log.asked.length, 'Asked for'),
            count(log.entries.length, 'Log entries'),
          ]),
          ...section(
            'Still open',
            ['Condition', 'Reading', 'What is next', 'Where it stands'],
            log.open.map((row) => [
              row.what,
              [b(levelWords[row.level], { color: levelInk[row.level] }), br, t(row.reading)],
              row.next,
              row.state,
            ]),
            [32, 24, 26, 18],
            'Nothing is open.',
          ),
          ...section(
            'People and aircraft out or planned',
            ['Mission', 'When', 'Where it stands'],
            log.out.map((row) => [row.what, row.when, row.state]),
            [50, 26, 24],
            'Nobody is out.',
          ),
          ...section(
            'Asked for',
            ['Request', 'Of', 'Where it stands'],
            log.asked.map((row) => [row.what, row.to, row.state]),
            [50, 26, 24],
            'Nothing has been asked for.',
          ),
          ...section(
            'What was done',
            ['Time', 'Place', 'Who', 'What'],
            log.entries.map((row) => [row.when, row.place, row.who, row.text]),
            [9, 19, 20, 52],
            'Nothing has been logged.',
          ),
          { type: 'spacer', height: 44 },
          across([
            { content: t('Handed over by', { color: REPORT_MUTED, size: 8.5 }) },
            { content: t('Taken over by', { color: REPORT_MUTED, size: 8.5 }) },
          ]),
        ],
      },
    ],
  }
}
export async function shiftPdf(log: Handover, paper: Paper): Promise<Blob> {
  const { kitDocumentPdf } = await import('@/branding/kitDocumentFiles')
  const { bytes } = await kitDocumentPdf(shiftDocument(log), localDayOf(), {
    dark: paper === 'dark',
  })
  return new Blob([bytes as BlobPart], { type: 'application/pdf' })
}
