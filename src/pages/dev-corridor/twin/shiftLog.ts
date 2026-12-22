/** The shift log as a page to print: what is open, what is out, and who did what when. */
import type { Document } from 'document-kit'
import { heading, none, p, REPORT_THEME, t, table } from '@/lib/documentKit/blocks'
import type { TwinSite } from './model'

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

export interface Handover {
  who: string
  place: string
  /** Rows ready to print, worst first. */
  open: { what: string; reading: string; next: string; state: string }[]
  out: { what: string; when: string; state: string }[]
  asked: { what: string; to: string; state: string }[]
  entries: { when: string; replay: string; who: string; text: string }[]
}

export function shiftDocument(log: Handover, at = new Date()): Document {
  const section = (title: string, head: string[], rows: string[][], widths: number[], empty: string) => [
    heading(2, title),
    rows.length ? table(head, rows, widths) : none(empty),
  ]
  return {
    metadata: { title: 'Shift log' },
    theme: REPORT_THEME,
    sections: [
      {
        body: [
          p([
            t('DEMONSTRATION. Readings replay public records; missions, requests and replies are simulated.', {
              italic: true,
            }),
          ]),
          heading(1, 'Shift log'),
          p([
            t(
              `${log.place}. Printed ${wallDate(at)} at ${wallTime(at.toISOString())}. On shift: ${log.who || 'not named'}.`,
            ),
          ]),
          ...section(
            'Still open',
            ['Condition', 'Reading', 'What is next', 'Where it stands'],
            log.open.map((row) => [row.what, row.reading, row.next, row.state]),
            [34, 18, 26, 22],
            'Nothing is open.',
          ),
          ...section(
            'People and aircraft out or planned',
            ['Mission', 'When', 'Where it stands'],
            log.out.map((row) => [row.what, row.when, row.state]),
            [46, 27, 27],
            'Nobody is out.',
          ),
          ...section(
            'Asked for',
            ['Request', 'Of', 'Where it stands'],
            log.asked.map((row) => [row.what, row.to, row.state]),
            [46, 27, 27],
            'Nothing has been asked for.',
          ),
          ...section(
            'What was done',
            ['Time', 'Replay clock', 'Who', 'What'],
            log.entries.map((row) => [row.when, row.replay, row.who, row.text]),
            [10, 25, 18, 47],
            'Nothing has been logged.',
          ),
          p([t('Handed over by: ____________________________    Taken over by: ____________________________')], {
            spacing: { before: 28 },
          }),
        ],
      },
    ],
  }
}
export async function shiftPdf(log: Handover): Promise<Blob> {
  const { kitDocumentPdf } = await import('@/branding/kitDocumentFiles')
  const { bytes } = await kitDocumentPdf(shiftDocument(log), new Date().toISOString().slice(0, 10))
  return new Blob([bytes as BlobPart], { type: 'application/pdf' })
}
