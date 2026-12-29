/**
 * Reads a typed drill log off a page: its words, each with its place, into beds from one depth to another
 * (`docs/drillhole-explorer.md`, "Scanned logs"). The words come from the PDF's own text or from reading the
 * picture. Nothing here is certain, so every row that does not follow the one above says so.
 */

import { groupOf } from './formations'
import type { HoleToPack } from './publicWells'

/** A word and its box, in any unit, down from the page's top left. */
export interface Word {
  text: string
  left: number
  right: number
  top: number
  bottom: number
  /** 0 to 1, how sure the reading is. Left out for the PDF's own text. */
  sure?: number
}

export interface ReadRow {
  from: number
  to: number
  text: string
  /** What to check by eye, empty when nothing looks wrong. */
  doubt: string
}

export interface ReadPage {
  rows: ReadRow[]
  /** The hole's name as printed, or ''. */
  hole: string
  /** What the page says its depths are in, null when it does not say. */
  units: 'm' | 'ft' | null
}

const UNSURE = 0.7
/** Depths this close are the same one. */
const SAME = 0.011
/** No log here goes deeper, in either unit. */
const DEEPEST = 9999
const MOST_WORDS = 40

/** The letters most often read in place of digits. */
const asDigits = (text: string) => text.replace(/[oO]/g, '0').replace(/[lI|]/g, '1')

const NUMBER = /^\d{1,4}(?:[.,]\d{1,2})?$/

/** A depth and whether it was read as printed, or null. */
function depthOf(text: string): { value: number; mended: boolean } | null {
  const bare = text.replace(/^[«"'([]+|[)\]"'»:;.,m]+$/g, '')
  const mended = !NUMBER.test(bare)
  const digits = mended && /\d/.test(bare) ? asDigits(bare) : bare
  if (!NUMBER.test(digits)) return null
  const value = Number(digits.replace(',', '.'))
  return value <= DEEPEST ? { value, mended } : null
}

/** Words on one line, left to right, the lines from the top. */
export function linesOf(words: readonly Word[]): Word[][] {
  const lines: { words: Word[]; middle: number; height: number }[] = []
  for (const word of [...words].sort((a, b) => a.top + a.bottom - b.top - b.bottom)) {
    if (!word.text.trim()) continue
    const middle = (word.top + word.bottom) / 2
    const height = word.bottom - word.top
    const line = lines.at(-1)
    if (line && Math.abs(middle - line.middle) < Math.max(height, line.height) / 2) line.words.push(word)
    else lines.push({ words: [word], middle, height })
  }
  return lines.map((line) => line.words.sort((a, b) => a.left - b.left))
}

interface Pair {
  line: number
  /** Where the words after it start. */
  after: number
  from: number
  to: number
  left: number
  right: number
  unsure: boolean
}

const isDash = (text: string) => /^(?:[-–—~]|to)$/i.test(text)

/** Two depths side by side, the second deeper. */
function pairsOf(lines: readonly Word[][]): Pair[] {
  const pairs: Pair[] = []
  lines.forEach((words, line) => {
    for (let at = 0; at + 1 < words.length; at++) {
      const from = depthOf(words[at].text)
      const next = isDash(words[at + 1].text) ? at + 2 : at + 1
      const to = from && next < words.length ? depthOf(words[next].text) : null
      if (!from || !to || to.value <= from.value) continue
      const weak = [words[at], words[next]].some(({ sure }) => sure !== undefined && sure < UNSURE)
      pairs.push({
        line,
        after: next + 1,
        from: from.value,
        to: to.value,
        left: words[at].left,
        right: words[at].right,
        unsure: from.mended || to.mended || weak,
      })
      at = next
    }
  })
  return pairs
}

/** How far apart depths in one column start or end, as a share of the page's width. */
const SAME_COLUMN = 0.03
/** The share of a column's depths that need a name beside them for it to be the rock's. */
const LEAST_NAMED = 0.4

const isName = (text = '') => letters(text) >= 3 && !/\d/.test(text)

const letters = (text: string) => (text.match(/[a-z]/gi) ?? []).length

/** The words after a pair, up to another column's depths. */
function textAfter(words: readonly Word[], start: number, stops: ReadonlySet<Word>): string {
  const kept: string[] = []
  for (let at = start; at < words.length; at++) {
    if (stops.has(words[at])) break
    kept.push(words[at].text)
  }
  return kept.join(' ').trim()
}

/** The beds logged on a page: the first column of depths with names beside them. */
export function rowsOf(words: readonly Word[]): ReadRow[] {
  const lines = linesOf(words)
  const pairs = pairsOf(lines)
  if (!pairs.length) return []
  const wide = Math.max(...words.map(({ right }) => right)) - Math.min(...words.map(({ left }) => left))
  const columns: Pair[][] = []
  for (const pair of [...pairs].sort((a, b) => a.right - b.right)) {
    const column = columns.at(-1)
    const last = column?.at(-1)
    // Lined up on the decimal point or on the left.
    if (last && Math.min(pair.right - last.right, Math.abs(pair.left - last.left)) < wide * SAME_COLUMN)
      column!.push(pair)
    else columns.push([pair])
  }
  const starts = new Map(pairs.map((pair) => [pair, startOf(lines, pair)]))
  // From the left: rock is logged before the samples and assays taken from it.
  const scored = columns.map((column) => {
    const others = new Set(pairs.filter((pair) => !column.includes(pair)).map((pair) => starts.get(pair)!))
    const rows = column
      .sort((a, b) => a.line - b.line)
      .map((pair) => ({
        pair,
        text: textAfter(lines[pair.line], pair.after, others),
      }))
    // Samples have a tag or a length after their depths where rock has its name.
    const told = rows.filter(({ pair }) => isName(lines[pair.line][pair.after]?.text)).length
    return { rows, others, told }
  })
  const best = scored.find(({ rows, told }) => told > 0 && told >= rows.length * LEAST_NAMED)
  if (!best) return []

  const beds: ReadRow[] = []
  best.rows.forEach(({ pair, text }, at) => {
    const last = beds.at(-1)
    // A note of a stretch within the bed above.
    if (last && pair.from >= last.from - SAME && pair.to <= last.to + SAME) return
    const until = best.rows[at + 1]?.pair.line ?? lines.length
    let told = text
    for (let line = pair.line + 1; line < until && letters(told) < 4; line++)
      told = textAfter(lines[line], 0, best.others)
    const doubts = [
      pair.unsure && 'depths hard to read',
      last && pair.from > last.to + SAME && `nothing from ${last.to}`,
      last && pair.from < last.to - SAME && 'overlaps the row above',
      letters(told) < 3 && 'no words',
    ].filter(Boolean)
    beds.push({
      from: pair.from,
      to: pair.to,
      text: told.split(/\s+/).slice(0, MOST_WORDS).join(' '),
      doubt: doubts.join(', '),
    })
  })
  return beds
}

const startOf = (lines: readonly Word[][], { line, right }: Pair) => lines[line].find((word) => word.right === right)!

const HOLE =
  /\b(?:drill\s*)?hole\s*(?:no\.?|number|name|id|#)?\s*[:#.]?\s*([A-Z]{0,5}-?\d[\w-]*(?:-[\w]+)*|[A-Z]{1,5}[- ]?\d[\w-]*)/i

export function readLogPage(words: readonly Word[]): ReadPage {
  const text = linesOf(words)
    .map((line) => line.map((word) => word.text).join(' '))
    .join('\n')
  const feet = /\b(?:feet|ft\.?|footage)\b/i.test(text)
  const metres = /\b(?:met(?:re|er)s?)\b/i.test(text)
  return {
    rows: rowsOf(words),
    hole: HOLE.exec(text)?.[1] ?? '',
    units: feet === metres ? null : feet ? 'ft' : 'm',
  }
}

/** A log that runs over several pages: a bed carried over is one bed, not two. */
export function joinPages(pages: readonly (readonly ReadRow[])[]): ReadRow[] {
  const joined: ReadRow[] = []
  for (const row of pages.flat()) {
    const last = joined.at(-1)
    if (last && Math.abs(last.from - row.from) < SAME && Math.abs(last.to - row.to) < SAME) continue
    joined.push(row)
  }
  return joined
}

const FEET = 0.3048
const round = (value: number) => Math.round(value * 100) / 100

/** A hole as typed and corrected by the person, its depths still in the log's units. */
export interface HoleDraft {
  name: string
  lon: number
  lat: number
  /** Metres, null where not given. */
  elevation: number | null
  azimuth: number | null
  dip: number | null
  units: 'm' | 'ft'
  rows: readonly { from: number; to: number; text: string }[]
}

/** Why the rows cannot be a log, or null. */
export function rowsProblem(rows: HoleDraft['rows']): string | null {
  if (!rows.length) return 'There are no rows yet.'
  const sorted = [...rows].sort((a, b) => a.from - b.from)
  for (const [at, { from, to }] of sorted.entries()) {
    if (![from, to].every(Number.isFinite)) return 'Every row needs a depth from and to.'
    if (from < 0 || to <= from) return `The row from ${from} to ${to} does not go down.`
    if (at && from < sorted[at - 1].to - SAME) return `The rows overlap at ${from}.`
  }
  return null
}

/** The hole for a package, in metres. A dip is stored below level whichever way it was written. */
export function draftToPack({ units, rows, dip, ...hole }: HoleDraft): HoleToPack {
  const metres = (depth: number) => round(units === 'ft' ? depth * FEET : depth)
  const log = [...rows]
    .sort((a, b) => a.from - b.from)
    .map(({ from, to, text }) => ({ from: metres(from), to: metres(to), unit: text.trim(), group: groupOf(text) }))
  return { ...hole, dip: dip === null ? null : -Math.abs(dip), depth: log.at(-1)?.to ?? 0, log }
}
