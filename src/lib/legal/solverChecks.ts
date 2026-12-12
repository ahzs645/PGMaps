/**
 * Whole-pack questions a solver can answer, written as SMT-LIB so any solver can decide them and
 * a proof-producing one (Axeyum, cvc5) can certify the answer. This module only writes the queries
 * and reads the answers; `scripts/legal-rules/check-solver.mts` runs them.
 *
 * A pack's predicates compare one fact with a constant or a parameter, so a release compiles to
 * QF_LRA: a boolean fact is a Bool, a number fact a Real within its min and max, and a choice fact
 * one Bool per choice with exactly one true. The engine is three-valued (an unanswered fact makes a
 * test unknown); these questions ask about fully answered cases, which is where a rule's meaning is
 * fixed. The questions, per release:
 *
 *   fires        Can the rule raise a finding at all?  scope ∧ when
 *   quiet        Can the rule ever leave a case unflagged?  ¬(scope ∧ when)
 *   sensitive    Can changing just one named fact flip the trigger, or flip a claimed exception
 *                while the trigger remains true in both cases?
 *   supportable  Can each exception's own conditions hold while the rule fires?  scope ∧ when ∧ exception
 *   swallowed    Does a by-law exception hold in every case the rule fires?  scope ∧ when ∧ ¬exception
 *   changed      Between a release and the one before it, does some answered case flip the rule?
 *                (scope ∧ when) ≠ (scope′ ∧ when′); the witness is a case that flips.
 *
 * `unsat` for `fires` or `supportable`, or for `swallowed` (always excused), is a fault to read.
 * `changed` is a change log for the reviewer, with a concrete case, not a fault.
 */
import type { Expression, Fact, Pack, Predicate, Rule, Scalar } from '../../../packages/legal-rules/src/contract'

export type Question = 'fires' | 'quiet' | 'sensitive' | 'supportable' | 'swallowed' | 'changed'

export interface SolverQuery {
  /** `<pack>@<version>:<rule>[:exception:<id>]:<question>`, or for `changed` the later release. */
  key: string
  question: Question
  pack: string
  version: string
  /** For `changed`, the release compared against. */
  previous?: string
  rule: string
  /** For sensitivity, the only input allowed to differ between the two cases. */
  fact?: string
  exception?: string
  provisions: string[]
  /** `sat` is the expected answer when the rule is sound: a case exists. */
  expect: 'sat' | 'unsat'
  smt: string
  /** The SMT symbols of the facts the query mentions, for reading a witness. */
  symbols: { fact: string; symbol: string; choice?: string; type: Fact['type'] }[]
}

const sym = (fact: string) => fact
const choiceSym = (fact: string, i: number) => `${fact}__c${i}`

export function real(n: number): string {
  if (!Number.isFinite(n)) throw Error('Not a finite number: ' + n)
  const abs = Math.abs(n)
  const text = Number.isInteger(abs) ? abs.toFixed(1) : String(abs)
  if (/e/i.test(text)) throw Error('Number out of range for SMT-LIB decimal: ' + n)
  return n < 0 ? `(- ${text})` : text
}

/** For a comparison, values of shared facts must be acceptable to both releases. */
export class Domain {
  readonly facts = new Map<string, Fact>()
  constructor(...packs: Pack[]) {
    for (const p of packs)
      for (const f of p.facts) {
        const had = this.facts.get(f.id)
        if (!had) this.facts.set(f.id, { ...f, choices: f.choices && [...f.choices] })
        else {
          if (had.type !== f.type || had.unit !== f.unit)
            throw Error(`Fact ${f.id} changes type or unit between releases.`)
          if (had.choices) had.choices = had.choices.filter((c) => f.choices!.includes(c))
          if (f.min !== undefined) had.min = Math.max(had.min ?? f.min, f.min)
          if (f.max !== undefined) had.max = Math.min(had.max ?? f.max, f.max)
        }
      }
  }
  declare(used: Set<string>): string[] {
    const lines: string[] = []
    for (const id of [...used].sort()) {
      const f = this.facts.get(id)
      if (!f) throw Error('Unknown fact: ' + id)
      if (f.type === 'boolean') lines.push(`(declare-const ${sym(id)} Bool)`)
      else if (f.type === 'number') {
        lines.push(`(declare-const ${sym(id)} Real)`)
        if (f.min !== undefined) lines.push(`(assert (<= ${real(f.min)} ${sym(id)}))`)
        if (f.max !== undefined) lines.push(`(assert (<= ${sym(id)} ${real(f.max)}))`)
      } else if (f.type === 'choice') {
        const names = f.choices!.map((_, i) => choiceSym(id, i))
        if (!names.length) {
          // Two releases with disjoint choice lists have no common answered case for this fact.
          lines.push('(assert false)')
          continue
        }
        for (const n of names) lines.push(`(declare-const ${n} Bool)`)
        // Exactly one choice, in core SMT-LIB so every solver reads it.
        lines.push(names.length === 1 ? `(assert ${names[0]})` : `(assert (or ${names.join(' ')}))`)
        for (let i = 0; i < names.length; i++)
          for (let j = i + 1; j < names.length; j++) lines.push(`(assert (not (and ${names[i]} ${names[j]})))`)
      } else throw Error(`Fact ${id} is ${f.type}; no rule may test it.`)
    }
    return lines
  }
  symbols(used: Set<string>): SolverQuery['symbols'] {
    return [...used].sort().flatMap((id): SolverQuery['symbols'] => {
      const f = this.facts.get(id)!
      return f.type === 'choice'
        ? f.choices!.map((c, i) => ({ fact: id, symbol: choiceSym(id, i), choice: c, type: f.type }))
        : [{ fact: id, symbol: sym(id), type: f.type }]
    })
  }
  atom(p: Pack, c: Predicate): string {
    const f = this.facts.get(c.fact)
    if (!f) throw Error('Unknown fact: ' + c.fact)
    const rhs = operandOf(p, c)
    const one = (v: Scalar): string => {
      if (f.type === 'boolean') {
        if (typeof v !== 'boolean') throw Error(`${c.fact} is boolean; compared with ${JSON.stringify(v)}`)
        if (c.op !== 'eq' && c.op !== 'ne' && c.op !== 'in') throw Error(`${c.fact} is boolean; op ${c.op}`)
        return v ? sym(c.fact) : `(not ${sym(c.fact)})`
      }
      if (f.type === 'choice') {
        const i = f.choices!.indexOf(String(v))
        // An option removed between releases is outside the shared domain.
        return i < 0 ? 'false' : choiceSym(c.fact, i)
      }
      if (typeof v !== 'number') throw Error(`${c.fact} is a number; compared with ${JSON.stringify(v)}`)
      const op = { eq: '=', ne: '=', gt: '>', gte: '>=', lt: '<', lte: '<=', in: '=' }[c.op]
      return `(${op} ${sym(c.fact)} ${real(v)})`
    }
    if (c.op === 'in') {
      const values = Array.isArray(rhs) ? rhs : [rhs]
      return values.length === 1 ? one(values[0]) : `(or ${values.map(one).join(' ')})`
    }
    if (Array.isArray(rhs)) throw Error(`${c.fact}: a list needs op "in"`)
    return c.op === 'ne' ? `(not ${one(rhs)})` : one(rhs)
  }
  expr(p: Pack, e: Expression | undefined, used: Set<string>): string {
    if (!e) return 'true'
    const groups = e.map((g) => {
      for (const c of g) used.add(c.fact)
      const atoms = g.map((c) => this.atom(p, c))
      return atoms.length === 1 ? atoms[0] : `(and ${atoms.join(' ')})`
    })
    return groups.length === 1 ? groups[0] : `(or ${groups.join(' ')})`
  }
}

function operandOf(p: Pack, c: Predicate): Scalar | Scalar[] {
  const rhs = c.value
  if (typeof rhs !== 'object' || Array.isArray(rhs)) return rhs
  const parameter = p.parameters.find((v) => v.id === rhs.parameter)
  if (!parameter) throw Error('Unknown parameter: ' + rhs.parameter)
  return parameter.value
}

function script(header: string[], declarations: string[], assertion: string): string {
  return [
    ...header.map((h) => '; ' + h),
    '(set-logic QF_LRA)',
    ...declarations,
    `(assert ${assertion})`,
    '(check-sat)',
    '',
  ].join('\n')
}

const cite = (p: Pack, sourceId: string, provision: string) =>
  `${p.sources.find((s) => s.id === sourceId)?.title ?? sourceId} ${provision}`

// Pack ids cannot contain underscores. This extra symbol has its own bounds or choice constraints.
export const alternativeFact = (id: string) => id + '__other'

/** Check the full trigger (scope and condition together), then each conditional exception. */
export function releaseQueries(p: Pack): SolverQuery[] {
  const d = new Domain(p)
  const out: SolverQuery[] = []
  for (const r of p.rules) {
    const used = new Set<string>()
    const fires = firesOf(d, p, r, used)
    const ruleCite = cite(p, r.source, r.provision)
    const base = `${p.id}@${p.version}:${r.id}`
    const trigger = {
      pack: p.id,
      version: p.version,
      rule: r.id,
      provisions: [ruleCite],
      expect: 'sat' as const,
    }
    for (const question of ['fires', 'quiet'] as const) {
      const key = `${base}:${question}`
      out.push({
        ...trigger,
        key,
        question,
        smt: script([key, `Provision: ${ruleCite}`], d.declare(used), question === 'fires' ? fires : `(not ${fires})`),
        symbols: d.symbols(used),
      })
    }
    function sensitivity(fact: string, exception?: { id: string; when: Expression; cite: string }) {
      // Rebind every occurrence, including repeated uses across alternatives or in both scope and when.
      // All other symbols are shared, so a satisfying model is a concrete pair differing in one answer.
      const other = alternativeFact(fact)
      d.facts.set(other, { ...d.facts.get(fact)!, id: other })
      const vary = (e: Expression) => e.map((group) => group.map((c) => (c.fact === fact ? { ...c, fact: other } : c)))
      const u = new Set(used)
      const second = firesOf(d, p, { ...r, scope: r.scope && vary(r.scope), when: vary(r.when) }, u)
      const key = `${base}${exception ? ':exception:' + exception.id : ''}:sensitive:${fact}`
      const assertion = exception
        ? `(and ${fires} ${second} ${d.expr(p, exception.when, u)} (not ${d.expr(p, vary(exception.when), u)}))`
        : `(and ${fires} (not ${second}))`
      const provisions = exception ? [ruleCite, exception.cite] : [ruleCite]
      out.push({
        ...trigger,
        key,
        question: 'sensitive',
        fact,
        exception: exception?.id,
        provisions,
        smt: script([key, `Provisions: ${provisions.join('; ')}`], d.declare(u), assertion),
        symbols: d.symbols(u),
      })
    }
    for (const fact of used) sensitivity(fact)
    for (const x of r.exceptions ?? []) {
      if (!x.when) continue
      const u = new Set(used)
      const holds = d.expr(p, x.when, u)
      const xCite = cite(p, x.source, x.provision)
      const key = `${base}:exception:${x.id}`
      for (const fact of new Set(x.when.flat().map((c) => c.fact)))
        sensitivity(fact, { id: x.id, when: x.when, cite: xCite })
      out.push({
        key: `${key}:supportable`,
        question: 'supportable',
        pack: p.id,
        version: p.version,
        rule: r.id,
        exception: x.id,
        provisions: [ruleCite, xCite],
        expect: 'sat',
        smt: script(
          [`${key}: can the exception hold while the rule fires? Expect sat.`, `Provisions: ${ruleCite}; ${xCite}`],
          d.declare(u),
          `(and ${fires} ${holds})`,
        ),
        symbols: d.symbols(u),
      })
      if (x.kind === 'by-law')
        out.push({
          key: `${key}:swallowed`,
          question: 'swallowed',
          pack: p.id,
          version: p.version,
          rule: r.id,
          exception: x.id,
          provisions: [ruleCite, xCite],
          expect: 'sat',
          smt: script(
            [
              `${key}: is there a case where the rule fires and the exception does not hold? Expect sat;`,
              'unsat means the exception excuses every finding the rule raises.',
              `Provisions: ${ruleCite}; ${xCite}`,
            ],
            d.declare(u),
            `(and ${fires} (not ${holds}))`,
          ),
          symbols: d.symbols(u),
        })
    }
  }
  return out
}

/** A fact used by both tests may affect only one output. Keep those checks visible and require
 * a positive witness for that exact release, rule and fact. Never excuse unknown or constant rules. */
export function checkAnswers<T extends SolverQuery & { answer: 'sat' | 'unsat' | 'unknown' }>(answers: T[]) {
  const inputKey = (a: T) => `${a.pack}@${a.version}:${a.rule}:${a.fact}`
  const flips = answers.filter((a) => a.question === 'sensitive' && a.answer === 'sat')
  const flipsClaim = new Set(flips.filter((a) => a.exception).map(inputKey))
  const flipsTrigger = new Set(flips.filter((a) => !a.exception).map(inputKey))
  const exceptionOnly: T[] = []
  const triggerOnly: T[] = []
  const faults: T[] = []
  for (const a of answers) {
    if (a.answer === a.expect || (a.question === 'changed' && a.answer === 'sat')) continue
    if (a.question === 'sensitive' && a.answer === 'unsat') {
      if (!a.exception && flipsClaim.has(inputKey(a))) {
        exceptionOnly.push(a)
        continue
      }
      if (a.exception && flipsTrigger.has(inputKey(a))) {
        triggerOnly.push(a)
        continue
      }
    }
    faults.push(a)
  }
  return { faults, exceptionOnly, triggerOnly }
}

const firesOf = (d: Domain, p: Pack, r: Rule, used: Set<string>) =>
  `(and ${d.expr(p, r.scope, used)} ${d.expr(p, r.when, used)})`

/** For each rule in both releases: is there an answered case one raises and the other does not? */
export function changeQueries(previous: Pack, next: Pack): SolverQuery[] {
  const d = new Domain(previous, next)
  return next.rules.flatMap((r): SolverQuery[] => {
    const old = previous.rules.find((o) => o.id === r.id)
    if (!old) return []
    const used = new Set<string>()
    const a = firesOf(d, previous, old, used)
    const b = firesOf(d, next, r, used)
    if (a === b) return []
    const key = `${next.id}@${next.version}:${r.id}:changed`
    const cites = [cite(previous, old.source, old.provision), cite(next, r.source, r.provision)]
    return [
      {
        key,
        question: 'changed',
        pack: next.id,
        version: next.version,
        previous: previous.version,
        rule: r.id,
        provisions: [...new Set(cites)],
        expect: 'unsat',
        smt: script(
          [
            `${key}: does any answered case raise the finding in one of ${previous.version} and ${next.version} only?`,
            'unsat: no flip on shared valid inputs. The releases may accept different inputs.',
            `Provisions: ${[...new Set(cites)].join('; ')}`,
          ],
          d.declare(used),
          `(xor ${a} ${b})`,
        ),
        symbols: d.symbols(used),
      },
    ]
  })
}

/**
 * Each line of releases in the order a reviewer compares them. Authored releases follow version
 * order. A dated release (its patch is a date, `1.3.20140630`, or a date and a sequence,
 * `1.3.2014063001`; or it names `historical.baseVersion`) belongs to the line of its base,
 * ordered by the date its window starts; one that supersedes another for the same window follows it.
 */
export function releaseChains(packs: Pack[]): Pack[][] {
  const dated = (p: Pack) => !!p.historical || p.version.split('.')[2].length >= 8
  const lines = new Map<string, Pack[]>()
  for (const p of packs) {
    const [major, minor] = p.version.split('.')
    const line = dated(p) ? `${p.id}@${p.historical?.baseVersion ?? `${major}.${minor}.0`}:dated` : p.id
    lines.set(line, [...(lines.get(line) ?? []), p])
  }
  const num = (v: string) => v.split('.').map(Number)
  const byVersion = (a: Pack, b: Pack) => {
    const [x, y] = [num(a.version), num(b.version)]
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]
    return 0
  }
  const patch = (p: Pack) => p.version.split('.')[2].padEnd(10, '0')
  return [...lines.values()].map((list) =>
    list.sort((a, b) =>
      !dated(a)
        ? byVersion(a, b)
        : a.coverage.from !== b.coverage.from
          ? a.coverage.from < b.coverage.from
            ? -1
            : 1
          : patch(a) < patch(b)
            ? -1
            : patch(a) > patch(b)
              ? 1
              : 0,
    ),
  )
}

/** Reads `(get-value …)` output into fact answers: `{ "opening-largest": 2.5, "site-class": "S4" }`. */
export function readWitness(output: string, symbols: SolverQuery['symbols']): Record<string, Scalar> {
  const values = new Map<string, string>()
  for (const m of output.matchAll(/\(\s*([A-Za-z][\w.-]*)\s+((?:\([^()]*(?:\([^()]*\)[^()]*)*\))|[^()\s]+)\s*\)/g))
    values.set(m[1], m[2].replace(/\s+/g, ' ').trim())
  const out: Record<string, Scalar> = {}
  for (const s of symbols) {
    const v = values.get(s.symbol)
    if (v === undefined) continue
    if (s.type === 'boolean') out[s.fact] = v === 'true'
    else if (s.type === 'choice') {
      if (v === 'true') out[s.fact] = s.choice!
    } else out[s.fact] = realValue(v)
  }
  return out
}

function realValue(v: string): number {
  const neg = v.match(/^\(- (.+)\)$/)
  if (neg) return -realValue(neg[1])
  const frac = v.match(/^\(\/ (\S+) (\S+)\)$/)
  if (frac) return Number(frac[1]) / Number(frac[2])
  return Number(v)
}
