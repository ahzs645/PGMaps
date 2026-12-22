/**
 * The finding of a check in a few words, read from the record the plan keeps, so one worked out here
 * and one saved from a tool are said the same way. The whole record stays a press away.
 *
 * DOM- and network-free.
 */
import type { Note } from './selection'

export interface Brief {
  /** The finding on the Block section, beside the check's name. */
  line: string
  /** The figure alone, for a table with a column for each check. */
  cell: string
}

/** Each check's record, and what it says in short. The first pattern that reads is used. */
const FINDINGS: Record<Note['tool'], [RegExp, (m: RegExpExecArray) => Brief][]> = {
  'road-design': [
    [
      /^Road project .+? · active route (.+?) · ([\d.,]+) m/,
      (m) => ({ line: `${m[1]} · ${m[2]} m`, cell: m[2] + ' m' }),
    ],
    [/^(.+?) · ([\d.,]+) m$/, (m) => ({ line: m[0], cell: m[2] + ' m' })],
  ],
  'standards-unit-builder': [
    [/^Productive ([\d.]+) ha of/, (m) => ({ line: `${one(m[1])} ha productive`, cell: one(m[1]) + ' ha' })],
  ],
  'timber-volume': [[/^([\d,]+) m³ over /, (m) => ({ line: m[1] + ' m³', cell: m[1] + ' m³' })]],
  'thlb-impact': [
    [/^About ([\d.]+) of ([\d.]+) ha likely/, (m) => ({ line: `About ${m[1]} of ${m[2]} ha`, cell: m[1] + ' ha' })],
    [/^([\d.]+) ha known THLB/, (m) => ({ line: `${one(m[1])} ha of THLB`, cell: one(m[1]) + ' ha' })],
    [/^THLB unknown/, () => ({ line: 'Not known', cell: 'Not known' })],
  ],
  eca: [
    [/(\d{4}) ECA ([\d.]+%) → ([\d.]+%)/, (m) => ({ line: `${m[1]} ECA ${m[2]} → ${m[3]}`, cell: m[3] })],
    [
      /[\d.]+% ECA in \d{4}/,
      (m) => {
        // A block can lie in several basins. The one closest to a limit is the most cleared.
        const basins = [...m.input.matchAll(/([\d.]+)% ECA in (\d{4})/g)].sort((a, b) => Number(b[1]) - Number(a[1]))
        const [, percent, year] = basins[0]
        return {
          line: `${year} ECA ${percent}%` + (basins.length > 1 ? `, the highest of ${basins.length} basins` : ''),
          cell: percent + '%',
        }
      },
    ],
  ],
  'fuel-types': [
    [
      /^(\S+) ([\d.]+) ha(.*?)(?: · |$)/,
      (m) => {
        const others = m[3].split(', ').length - 1
        const more = others ? ` and ${others} other ${others === 1 ? 'type' : 'types'}` : ''
        return { line: `${m[1]} ${one(m[2])} ha${more}`, cell: m[1] }
      },
    ],
  ],
  'visual-quality': [
    [
      /([\d.]+)% cumulative perspective alteration/,
      (m) => ({ line: one(m[1]) + '% of the view altered', cell: one(m[1]) + '%' }),
    ],
    [/^Seen from (\d+ of \d+) /, (m) => ({ line: `Seen from ${m[1]} viewpoints`, cell: m[1] })],
    [/^No visual quality objective/, () => ({ line: 'No objective here', cell: 'None' })],
  ],
  impact: [
    [
      /([\d.]+) → ([\d.]+) ha young forest/,
      (m) => {
        const added = Number(m[2]) - Number(m[1])
        return { line: m[0], cell: `${added < 0 ? '−' : '+'}${one(String(Math.abs(added)))} ha` }
      },
    ],
  ],
}
const one = (n: string) => Number(Number(n).toFixed(1)).toString()

/** A record no pattern reads gives its first part, and a table says only that it is there. */
export function brief(note: Pick<Note, 'tool' | 'summary'>): Brief {
  for (const [pattern, say] of FINDINGS[note.tool]) {
    const found = pattern.exec(note.summary)
    if (found) return say(found)
  }
  return { line: note.summary.split(' · ')[0], cell: 'Done' }
}

/** A record's parts, one for each line of its explanation. */
export const partsOf = (summary: string) => summary.split(' · ')
