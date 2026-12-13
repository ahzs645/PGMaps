/**
 * Where a pack's numeric thresholds put their boundary value, against the words the law prints
 * around that number. A rule compares a fact with a number (`gt 60`, `lt 50`), and the law says
 * "exceeds 60 hectares" or "less than 50 hectares". Both place the exact boundary value on one side.
 * When they disagree, or the law places it on neither side, a person reads it and records the
 * reading in `packages/legal-rules/catalogue/threshold-readings.json`.
 *
 * Two shapes are checked:
 * * a threshold: every comparison of one fact with one number in a rule's `scope` or `when`, or in an
 *   exception's `when`. Tiers ("10% of an OGMA under 50 ha, 5% of one over 50 ha") are the same fact
 *   compared with the same number in different alternatives, so they are read together.
 * * a class table: a list of size classes with inclusive and exclusive limits (Table 7's patch sizes),
 *   which should cover its range without a gap or an overlap.
 *
 * This reads numbers and comparator words. It never decides what a provision means; it only finds
 * where the pack and the printed words disagree about the boundary value. DOM-free.
 */
import type { Expression, Pack } from '../../../packages/legal-rules/src/contract'
import { z } from 'zod'
import { fold } from './lawText'

export type Comparison = 'lt' | 'lte' | 'gt' | 'gte'
/**
 * Which side the boundary value itself falls on. `lt 50` and `gte 50` both put 50 `above`; `gt 50`
 * and `lte 50` put it `below`. `gap`: the value is on neither side (`lt 50` with `gt 50`);
 * `overlap`: on both (`lte 50` with `gte 50`); `mixed`: anything else.
 */
export type Placement = 'below' | 'above' | 'gap' | 'overlap' | 'mixed'

const COMPARISONS = new Set<string>(['lt', 'lte', 'gt', 'gte'])
const placementOf = (op: Comparison): 'below' | 'above' => (op === 'gt' || op === 'lte' ? 'below' : 'above')
const inclusive = (op: Comparison) => op === 'lte' || op === 'gte'

/** One placement from several comparisons: agreement, or what their disagreement amounts to. */
export function combine(items: { placement: 'below' | 'above'; inclusive: boolean }[]): Placement | null {
  if (!items.length) return null
  const sides = new Set(items.map((i) => i.placement))
  if (sides.size === 1) return items[0].placement
  if (items.every((i) => !i.inclusive)) return 'gap'
  if (items.every((i) => i.inclusive)) return 'overlap'
  return 'mixed'
}

export interface ThresholdUse {
  pack: string
  version: string
  rule: string
  /** `scope`, `when` or `exception:<id>`. */
  where: string
  fact: string
  value: number
  parameter?: string
  unit?: string
  comparisons: Comparison[]
  /** True when the fact is compared with the value on both sides, in different alternatives. */
  tiered: boolean
  /** Every class whose row supplies this particular width, from the matching alternatives. */
  riparianClasses?: string[]
  placement: Placement
}

/** Every comparison of a numeric fact with a number, grouped by expression, fact and value. */
export function thresholdUses(pack: Pack): ThresholdUse[] {
  const out: ThresholdUse[] = []
  for (const rule of pack.rules) {
    const expressions: [string, Expression | undefined][] = [
      ['scope', rule.scope],
      ['when', rule.when],
      ...(rule.exceptions ?? []).map((x): [string, Expression | undefined] => [`exception:${x.id}`, x.when]),
    ]
    for (const [where, expression] of expressions) {
      if (!expression) continue
      const groups = new Map<string, { op: Comparison; alternative: number; parameter?: string; value: number }[]>()
      expression.forEach((alternative, index) => {
        for (const c of alternative) {
          if (!COMPARISONS.has(c.op)) continue
          const named = typeof c.value === 'object' && c.value !== null && 'parameter' in c.value
          const parameter = named ? (c.value as { parameter: string }).parameter : undefined
          const value = named ? pack.parameters.find((p) => p.id === parameter)?.value : c.value
          if (typeof value !== 'number') continue
          const key = `${c.fact}@${value}`
          groups.set(key, [
            ...(groups.get(key) ?? []),
            { op: c.op as Comparison, alternative: index, parameter, value },
          ])
        }
      })
      for (const [key, list] of groups) {
        const fact = key.slice(0, key.lastIndexOf('@'))
        const comparisons = [...new Set(list.map((c) => c.op))].sort() as Comparison[]
        const below = list.filter((c) => c.op === 'lt' || c.op === 'lte')
        const above = list.filter((c) => c.op === 'gt' || c.op === 'gte')
        const parameter = list.find((c) => c.parameter)?.parameter
        const width = pack.id === 'bc.fppr' && /^width-4[789]-/.test(rule.id) && where === 'when'
        const classes = width
          ? list.map((c) => {
              const cls = expression[c.alternative].find((t) => t.fact === 'riparian-class' && t.op === 'eq')
              return typeof cls?.value === 'string' ? cls.value : ''
            })
          : undefined
        out.push({
          ...(classes ? { riparianClasses: classes } : {}),
          pack: pack.id,
          version: pack.version,
          rule: rule.id,
          where,
          fact,
          value: list[0].value,
          ...(parameter ? { parameter } : {}),
          unit: pack.parameters.find((p) => p.id === parameter)?.unit ?? pack.facts.find((f) => f.id === fact)?.unit,
          comparisons,
          tiered: below.some((b) => above.some((a) => a.alternative !== b.alternative)),
          placement: combine(comparisons.map((op) => ({ placement: placementOf(op), inclusive: inclusive(op) })))!,
        })
      }
    }
  }
  return out
}

/** Comparator words, read as the comparison they print. */
const BEFORE: [RegExp, Comparison][] = [
  [
    /(?:less than or equal to|≤|<=|not more than|no more than|not exceeding|does not exceed|do not exceed|up to|at most|a maximum of|maximum of|within|not later than|no later than)$/,
    'lte',
  ],
  [
    /(?:greater than or equal to|≥|>=|a minimum equivalent diameter of|at least|not less than|no less than|a minimum of|minimum of|not earlier than|no earlier than)$/,
    'gte',
  ],
  [/(?:less than|under|below|fewer than|smaller than|lower than|<)$/, 'lt'],
  [/(?:more than|over|greater than|exceeds|exceeding|exceed|above|larger than|in excess of|>)$/, 'gt'],
]
/**
 * A list whose chapeau carries the comparator: "must not cause ... to exceed the following
 * limits: (a) if the standards unit is ... sensitive soils, 5% of the area". The items of
 * such a list are read with the chapeau's comparator, as long as no other list opens between.
 */
const CHAPEAU =
  /((?:less than or equal to|not more than|no more than|not exceeding|does not exceed|do not exceed|at most|greater than or equal to|at least|not less than|no less than|less than|more than|greater than|exceeds?|exceeding|in excess of)) the following[^:.;]{0,40}:([^:]*)$/
/** Numbers the law may spell out. */
const WORDS: Record<number, string> = {
  1: 'one',
  2: 'two',
  3: 'three',
  4: 'four',
  5: 'five',
  6: 'six',
  7: 'seven',
  8: 'eight',
  9: 'nine',
  10: 'ten',
  11: 'eleven',
  12: 'twelve',
  14: 'fourteen',
  15: 'fifteen',
  20: 'twenty',
  21: 'twenty-one',
  30: 'thirty',
  40: 'forty',
  45: 'forty-five',
  50: 'fifty',
  60: 'sixty',
  90: 'ninety',
  100: 'one hundred',
  120: 'one hundred and twenty',
}
const AFTER: [RegExp, Comparison][] = [
  [/^(?:or less|or fewer|or smaller|or lower|or under|and under|and below)\b/, 'lte'],
  [/^(?:or more|or greater|or larger|or higher|or over|and over|and above)\b/, 'gte'],
]
const UNITS: Record<string, string> = {
  mm: String.raw`(?:millimetres?|millimeters?|mm)\b`,
  ha: String.raw`(?:hectares?|ha)\b`,
  '%': String.raw`(?:%|per ?cent)`,
  days: String.raw`(?:calendar |business )?days?\b`,
  m: String.raw`(?:metres?|meters?|m)\b`,
  km: String.raw`(?:kilometres?|km)\b`,
  years: String.raw`years?\b`,
  months: String.raw`months?\b`,
}

/** The ways the law may print a number: 1000, 1,000 or 1 000; 0.5 or .5. */
function numberPattern(value: number) {
  const [whole, fraction] = String(value).split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '[, ]?')
  const lead = whole === '0' && fraction ? '0?' : grouped
  const digits = `(?<![\\d.,])\\$?${lead}${fraction ? '\\.' + fraction : ''}(?![\\d]|[.,]\\d)`
  const word = WORDS[value]
  return word ? `(?:${digits}|(?<![a-z-])${word}(?![a-z-]))` : digits
}

export interface Printed {
  /** The words read, as printed (folded). */
  phrase: string
  comparison: Comparison
}

/**
 * Comparator words printed with this number: "less than 50 hectares", "50 hectares or greater",
 * "exceeds 60 ha". With a known unit the number must carry it, so "5%" is not read for 5 hectares.
 */
export function printedComparisons(text: string, value: number, unit?: string): Printed[] {
  const t = fold(text).toLowerCase()
  const unitWords = unit ? UNITS[unit] : undefined
  const found: Printed[] = []
  // Mackenzie spatial order s. 3. The introductory ceiling governs both
  // subparagraphs, but never the hectares that select the size band.
  const ceiling = t.match(
    /disturbance to the gross area of the ogma area does not exceed: a\. (\d+)% in ogmas less than (\d+) hectares; or, b\. (\d+)% or (\d+) hectares, whichever is less, in ogmas of \2 hectares or greater\b/,
  )
  if (ceiling) {
    const limits = unit === '%' ? [ceiling[1], ceiling[3]] : unit === 'ha' ? [ceiling[4]] : []
    if (limits.includes(String(value))) found.push({ phrase: ceiling[0], comparison: 'lte' })
  }
  const re = new RegExp(numberPattern(value), 'g')
  for (const m of t.matchAll(re)) {
    const start = m.index ?? 0
    const end = start + m[0].length
    let rest = t.slice(end)
    if (unitWords) {
      const u = rest.match(new RegExp(String.raw`^\s*${unitWords}`))
      // A table cell may print its unit in the column heading: "Basal Area to be Retained (%) | ... ; ≥ 20 |".
      const cell =
        !u &&
        /[≥≤<>]=?\s*$/.test(t.slice(Math.max(0, start - 3), start)) &&
        (/^\s*(?:\||;|$)/.test(rest) ||
          (unit === '%' && t.includes('riparian management zone (%)') && /^\s+s[1-6] stream\b/.test(rest)))
      if (!u && !cell) continue
      if (u) rest = rest.slice(u[0].length)
    }
    // The woodlot default is printed in a child clause under the maximum, or the
    // least-of minimum. Keep both the subject and fallback wording in the test.
    if (unit === '%') {
      const lead = t.slice(0, start).trim()
      if (
        /maximum amount of (?:the total area within a cutblock|the woodlot licence area).*occupied by permanent access structures is$/.test(
          lead,
        ) &&
        /^, if there is no amount specified in paragraph \(a\)/.test(rest)
      )
        found.push({ phrase: t, comparison: 'lte' })
      if (
        lead.endsWith('occupied by wildlife tree retention areas is no less than the least of the following:') &&
        /^ of the woodlot licence area\b/.test(rest)
      )
        found.push({ phrase: t, comparison: 'gte' })
    }
    const before = t.slice(Math.max(0, start - 60), start).replace(/\s+$/, '')
    const pre = BEFORE.find(([words]) => words.test(before))
    if (pre) found.push({ phrase: t.slice(Math.max(0, start - 40), end + 20).trim(), comparison: pre[1] })
    else {
      const chapeau = t.slice(0, start).match(CHAPEAU)
      const opener = chapeau && BEFORE.find(([words]) => words.test(chapeau[1]))
      if (opener)
        found.push({
          phrase: `${chapeau![1]} the following …: … ${t.slice(start, end + 20).trim()}`,
          comparison: opener[1],
        })
    }
    const post = AFTER.find(([words]) => words.test(rest.trimStart().replace(/^in size\s+/, '')))
    if (post) found.push({ phrase: t.slice(Math.max(0, start - 20), end + 40).trim(), comparison: post[1] })
  }
  return found
}

/**
 * FPPR ss. 47–49 specify minima in the opening sentence, then three columns of metres.
 * The two 2018 PDF extractions interleave the heading. Require its exact known shape
 * and the same order in the opening sentence. A number elsewhere in the row cannot match.
 */
function widthMinimum(use: ThresholdUse, texts: string[]): Printed[] {
  const classes = use.riparianClasses
  if (!classes?.length || use.unit !== 'm' || use.comparisons.join() !== 'lt') return []
  const column = ['riparian-area-width', 'riparian-reserve-width', 'riparian-management-width'].indexOf(use.fact)
  if (column < 0) return []
  const headers = [
    'Riparian Class Riparian Management Area (metres) Riparian Reserve Zone (metres) Riparian Management Zone (metres)',
    'Riparian Riparian Riparian Reserve Riparian Class Management Area Management Zone Zone (metres) (metres)',
  ]
  for (const input of texts) {
    const text = fold(input.replace(/[;|]/g, ' '))
    if (
      !text.includes(
        'the minimum riparian management area width, riparian reserve zone width and riparian management zone width',
      )
    )
      continue
    const header = headers.find((h) => text.includes('are as follows: ' + h + ' '))
    if (!header) continue
    const cells = text
      .slice(text.indexOf(header) + header.length)
      .trim()
      .split(' ')
    const rows = new Map<string, string[]>()
    for (let i = 0; i < cells.length; i += 4) {
      const name = cells[i],
        values = cells.slice(i + 1, i + 4)
      if (
        !/^[SLW]\d(?:-[AB])?$/.test(name) ||
        rows.has(name) ||
        values.length !== 3 ||
        values.some((v) => !/^\d+$/.test(v))
      )
        return []
      rows.set(name, values)
    }
    if (classes.every((c) => rows.get(c)?.[column] === String(use.value))) return [{ phrase: input, comparison: 'gte' }]
  }
  return []
}

/** Where the printed words put the boundary value; null when the number is not printed with comparator words. */
export function printedPlacement(printed: Printed[]): Placement | null {
  return combine(printed.map((p) => ({ placement: placementOf(p.comparison), inclusive: inclusive(p.comparison) })))
}

export interface ThresholdVerdict extends ThresholdUse {
  printed: Placement | null
  phrases: string[]
  /** Pack and words agree on one side. */
  agrees: boolean
  reason?: string
}

const SIDE = { below: 'the lower side', above: 'the upper side' } as const
/** Says why a threshold needs a reading, or nothing when the pack and the words agree. */
export function judge(use: ThresholdUse, texts: string[]): ThresholdVerdict {
  // In s. 86.1(3) the combined area has a separate comparator and a separate fact.
  const single =
    use.pack === 'bc.fppr-reporting' && use.where === 'exception:small-cutblock' && use.fact === 'reporting-cutblock-ha'
  const passages = single ? texts.flatMap((t) => fold(t).match(/a cutblock of less than 1 ha unless/gi) ?? []) : texts
  const printed = use.riparianClasses
    ? widthMinimum(use, texts)
    : passages.flatMap((t) => printedComparisons(t, use.value, use.unit))
  const words = printedPlacement(printed)
  const phrases = [...new Set(printed.map((p) => p.phrase))]
  const v = use.value
  const pack = use.placement
  const agrees = (pack === 'below' || pack === 'above') && pack === words
  let reason: string | undefined
  if (agrees) reason = undefined
  else if (words === null) reason = `The cited text does not print ${v} with comparator words.`
  else if (pack === 'gap' && words === 'gap')
    reason = `The words leave exactly ${v} on neither side, and the rule copies that: at ${v} it cannot trigger.`
  else if (pack === 'gap')
    reason = `The rule leaves exactly ${v} on neither side; the words put it on ${SIDE[words as 'below']}.`
  else if (words === 'gap' && use.tiered)
    reason = `The words leave exactly ${v} on neither side; the rule puts it on ${SIDE[pack as 'below']}.`
  else if (words === 'gap' || words === 'overlap' || words === 'mixed')
    reason = `The cited text prints ${v} with comparators pointing both ways; read which one this rule's fact follows.`
  else if (pack === 'overlap' || pack === 'mixed')
    reason = `The rule's comparisons with ${v} put it on both sides or read inconsistently.`
  else reason = `The rule puts exactly ${v} on ${SIDE[pack]}; the words put it on ${SIDE[words]}.`
  return { ...use, printed: words, phrases, agrees, ...(reason ? { reason } : {}) }
}

export interface ClassLimit {
  key: string
  minInclusive?: number
  minExclusive?: number
  maxInclusive?: number
  maxExclusive?: number
}
export interface ClassBoundaryProblem {
  kind: 'gap' | 'overlap'
  /** The two classes either side, in order. */
  between: [string, string]
  from: number
  to: number
  /** Whether each end belongs to the problem range. */
  fromIncluded: boolean
  toIncluded: boolean
}

/** Gaps and overlaps between consecutive classes of a size table, sorted by their lower limit. */
export function classTableProblems(limits: ClassLimit[]): ClassBoundaryProblem[] {
  const low = (l: ClassLimit) => l.minInclusive ?? l.minExclusive ?? -Infinity
  const sorted = [...limits].sort((a, b) => low(a) - low(b))
  const out: ClassBoundaryProblem[] = []
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1]
    const b = sorted[i]
    const top = a.maxInclusive ?? a.maxExclusive ?? Infinity
    const topIn = a.maxInclusive !== undefined
    const bottom = b.minInclusive ?? b.minExclusive ?? -Infinity
    const bottomIn = b.minInclusive !== undefined
    const between: [string, string] = [a.key, b.key]
    if (top < bottom || (top === bottom && !topIn && !bottomIn))
      out.push({ kind: 'gap', between, from: top, to: bottom, fromIncluded: !topIn, toIncluded: !bottomIn })
    else if (top > bottom || (top === bottom && topIn && bottomIn))
      out.push({ kind: 'overlap', between, from: bottom, to: top, fromIncluded: bottomIn, toIncluded: topIn })
  }
  return out
}

/** The key a reading is kept under: one per instrument, rule, place, fact and value, across releases. */
export const thresholdKey = (u: Pick<ThresholdUse, 'pack' | 'rule' | 'where' | 'fact' | 'value'>) =>
  `${u.pack}:${u.rule}:${u.where}:${u.fact}@${u.value}`

/** The parts of a threshold key; `where` may itself hold a colon (`exception:<id>`). */
export function parseKey(key: string): Pick<ThresholdUse, 'pack' | 'rule' | 'where' | 'fact' | 'value'> {
  const m = key.match(/^([^:]+):([^:]+):((?:exception:)?[^:]+):([^@]+)@(-?[\d.]+)$/)
  if (!m) throw new Error(`Not a threshold key: ${key}`)
  return { pack: m[1], rule: m[2], where: m[3], fact: m[4], value: Number(m[5]) }
}

/**
 * One finding: a threshold and what the check found for it. A threshold whose words changed between
 * releases (FPPR s. 52(1) printed ">20" until 2018, then "≥ 20") raises one finding per reading of them.
 */
export const findingKey = (
  v: Pick<ThresholdVerdict, 'pack' | 'rule' | 'where' | 'fact' | 'value' | 'placement' | 'printed'>,
) => `${thresholdKey(v)} rule:${v.placement} words:${v.printed}`

export interface ThresholdReading {
  key: string
  /** Suggested treatment only. Never used by the rule evaluator or as a reviewer decision. */
  proposal?: string
  /** What the check found when the reading was recorded; a different finding reopens it. */
  rule: Placement
  words: Placement | null
  status: 'open' | 'read'
  /** Why it was raised. */
  note: string
  /** The reviewer's reading: which side the value falls on, and why. Required once `read`. */
  reading?: string
  readBy?: string
  readOn?: string
}
export interface ClassTableReading {
  key: string
  status: 'open' | 'read'
  note: string
  reading?: string
  readBy?: string
  readOn?: string
}
export function thresholdTreatment(row: ThresholdReading | ClassTableReading) {
  if (row.status === 'read' && row.reading?.trim() && row.readBy?.trim() && z.iso.date().safeParse(row.readOn).success)
    return { level: 'reviewed', detail: row.reading } as const
  if ('words' in row && row.words !== 'gap' && row.rule !== 'gap' && row.proposal?.trim())
    return { level: 'provisional', detail: row.proposal } as const
  return { level: 'unresolved', detail: ('proposal' in row && row.proposal) || row.note } as const
}

export interface ThresholdReadingsFile {
  format: 'pgmaps-threshold-readings/v1'
  notice: string
  thresholds: ThresholdReading[]
  classTables: ClassTableReading[]
}

export const classProblemKey = (table: string, p: ClassBoundaryProblem) =>
  `${table}:${p.between[0]}|${p.between[1]}:${p.kind}`

/**
 * What the readings file still lacks or no longer needs: thresholds and class-table problems with no
 * reading, readings whose finding changed, and readings nothing raises any more.
 */
export function compareReadings(
  verdicts: ThresholdVerdict[],
  tables: { table: string; problems: ClassBoundaryProblem[] }[],
  file: ThresholdReadingsFile,
) {
  const problems: string[] = []
  const seen = new Set<string>()
  const validate = (key: string, r: ClassTableReading) => {
    if (seen.has(key)) problems.push(`${key}: duplicate reading.`)
    seen.add(key)
    if (r.status !== 'open' && r.status !== 'read') problems.push(`${key}: invalid review status.`)
    if (r.status === 'read' && (!r.reading?.trim() || !r.readBy?.trim() || !z.iso.date().safeParse(r.readOn).success))
      problems.push(`${key}: a read entry needs reading, readBy and readOn.`)
  }
  const raised = new Map<string, ThresholdVerdict>()
  for (const v of verdicts) if (!v.agrees && !raised.has(findingKey(v))) raised.set(findingKey(v), v)
  const kept = new Set(
    file.thresholds.map((r) => findingKey({ ...parseKey(r.key), placement: r.rule, printed: r.words })),
  )
  for (const [key, v] of raised) if (!kept.has(key)) problems.push(`${key}: no reading. ${v.reason}`)
  for (const r of file.thresholds) {
    const key = findingKey({ ...parseKey(r.key), placement: r.rule, printed: r.words })
    if (!raised.has(key))
      problems.push(`${key}: a reading nothing raises any more; remove it, or re-seed if the finding changed.`)
    validate(key, r)
  }
  const tableKeys = new Set(tables.flatMap((t) => t.problems.map((p) => classProblemKey(t.table, p))))
  const keptTables = new Set(file.classTables.map((r) => r.key))
  for (const key of tableKeys) if (!keptTables.has(key)) problems.push(`${key}: no reading.`)
  for (const r of file.classTables) {
    if (!tableKeys.has(r.key)) problems.push(`${r.key}: a reading nothing raises any more; remove it.`)
    validate(r.key, r)
  }
  return problems
}

/**
 * Units a rule compares across. A number fact compared with a number must carry a unit, and a
 * parameter must carry the fact's unit (a 5% parameter against a hectare fact is a unit bug, the
 * $3,000-for-$300,000 kind). The words check above then requires that unit beside the printed number.
 */
export function unitProblems(p: Pack): string[] {
  const problems: string[] = []
  const check = (rule: string, where: string, e: Expression | undefined) => {
    for (const group of e ?? [])
      for (const c of group) {
        const fact = p.facts.find((f) => f.id === c.fact)
        if (fact?.type !== 'number') continue
        const rhs = c.value
        const parameter =
          typeof rhs === 'object' && !Array.isArray(rhs) ? p.parameters.find((x) => x.id === rhs.parameter) : undefined
        if (!fact.unit)
          problems.push(`${p.id}@${p.version} ${rule} ${where}: ${fact.id} is compared with a number but has no unit.`)
        else if (parameter && parameter.unit !== fact.unit)
          problems.push(
            `${p.id}@${p.version} ${rule} ${where}: ${fact.id} is in ${fact.unit}, parameter ${parameter.id} in ${parameter.unit ?? 'no unit'}.`,
          )
      }
  }
  for (const r of p.rules) {
    check(r.id, 'scope', r.scope)
    check(r.id, 'when', r.when)
    for (const x of r.exceptions ?? []) check(r.id, `exception:${x.id}`, x.when)
  }
  return problems
}
