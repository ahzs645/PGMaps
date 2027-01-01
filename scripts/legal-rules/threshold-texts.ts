/**
 * Reads what the threshold check compares (`src/lib/legal/thresholds.ts`): every shipped and dated
 * release, the text each rule cites (the stored statute section, a dated release's past version, or
 * the order's transcribed provision) with the rule's quotes, every size-class table in the rule
 * data, and the readings kept in `catalogue/threshold-readings.json`. Shared by
 * `check-thresholds.ts` and `src/lib/legal/thresholds.test.ts`. Node only.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parsePack, type Pack } from '../../packages/legal-rules/src/contract'
import { citedSpan, findSection, sectionText, type LawSection, type LawSource } from '../../src/lib/legal/lawText'
import { orderProvision, parseOrderText, type OrderText } from '../../src/lib/legal/orderText'
import { orderRefs, parseProvision } from '../../src/lib/legal/provisions'
import { exceptionKey, quotesFor, type RuleQuotesFile } from '../../src/lib/legal/ruleQuotes'
import {
  classTableProblems,
  type ClassLimit,
  type ThresholdReadingsFile,
  type ThresholdUse,
} from '../../src/lib/legal/thresholds'

export const legalRoot = fileURLToPath(new URL('../../packages/legal-rules/', import.meta.url))
const read = (path: string) => JSON.parse(readFileSync(join(legalRoot, path), 'utf8'))
export const READINGS_PATH = join(legalRoot, 'catalogue/threshold-readings.json')

export function loadThresholdInputs() {
  const catalogue = read('catalogue/sources.json').sources as { id: string; url: string }[]
  const byUrl = new Map<string, string>()
  for (const s of catalogue) if (!byUrl.has(s.url)) byUrl.set(s.url, s.id)
  const statutes = new Map<string, LawSource>(
    readdirSync(join(legalRoot, 'catalogue/generated/'))
      .filter((n) => n.endsWith('.sections.json'))
      .map((n) => [n.replace('.sections.json', ''), read('catalogue/generated/' + n)]),
  )
  const versions = read('catalogue/generated/versions/index.json').versions as { key: string; url: string }[]
  for (const v of versions) statutes.set(v.key, read(`catalogue/generated/versions/${v.key}.sections.json`))
  const versionByUrl = new Map(versions.map((v) => [v.url, v.key]))
  const orders = new Map<string, OrderText>(
    readdirSync(join(legalRoot, 'catalogue/orders/'))
      .filter((n) => n.endsWith('.json'))
      .map((n) => [n.replace('.json', ''), parseOrderText(read('catalogue/orders/' + n))]),
  )
  const quotes: RuleQuotesFile = read('catalogue/rule-quotes.json')
  const packs: Pack[] = ['packs/', 'dated/']
    .flatMap((dir) =>
      readdirSync(join(legalRoot, dir))
        .filter((n) => n.endsWith('.json'))
        .map((n) => read(dir + n)),
    )
    .filter((raw) => raw?.format === 'pgmaps-legal-pack/v1')
    .map((raw) => parsePack(raw))

  /** The text of one citation: a pack source id and its provision string. */
  function cited(pack: Pack, sourceId: string, provision: string): string[] {
    const url = pack.sources.find((s) => s.id === sourceId)?.url
    if (!url) return []
    const textId = versionByUrl.get(url) ?? byUrl.get(url)
    const law = textId ? statutes.get(textId) : undefined
    if (law)
      return parseProvision(provision, textId).flatMap((ref) => {
        if (ref.kind !== 'section') return []
        const other = ref.source && ref.source !== textId ? statutes.get(ref.source) : law
        const section = other && findSection(other, ref.section)
        return section ? passages(section, citedSpan(section, ref.sub)) : []
      })
    const order = textId ? orders.get(textId) : undefined
    if (!order) return []
    // A provision's quotes are lines of one passage: read them joined, so words split across lines meet.
    return orderRefs(provision).flatMap((ref) => {
      const p = orderProvision(order, ref.provision)
      return p ? [p.quotes.join(' ')] : []
    })
  }

  /** Everything a threshold's rule or exception cites, with its quotes. */
  function textFor(use: ThresholdUse): string[] {
    const pack = packs.find((p) => p.id === use.pack && p.version === use.version)!
    const rule = pack.rules.find((r) => r.id === use.rule)!
    const exceptionId = use.where.startsWith('exception:') ? use.where.slice('exception:'.length) : undefined
    const exception = exceptionId ? rule.exceptions?.find((x) => x.id === exceptionId) : undefined
    const key = exception ? exceptionKey(rule.id, exception.id) : rule.id
    const own = exception
      ? cited(pack, exception.source, exception.provision)
      : cited(pack, rule.source, rule.provision)
    // FPPR s. 65(2)(b) incorporates s. 64(1). Read that subsection in this
    // release's edition. A percent under s. 64(3) must never supply a hectare limit.
    if (pack.id === 'bc.fppr' && !exception && use.where === 'when') {
      const linkedSize =
        rule.id === 'adjacency' &&
        use.fact === 'combined-area' &&
        own.some((t) => /cutblock size set out in section 64\s*\(1\)/i.test(t))
      const sizeException =
        rule.id === 'size-exception' &&
        use.fact === 'nar' &&
        rule.provision.startsWith('64(2)') &&
        own.some((t) => /subsection \(1\) does not apply/i.test(t))
      if (linkedSize || sizeException) own.push(...cited(pack, rule.source, '64(1)'))
      if (
        rule.id === 'adjacency' &&
        use.fact === 'basal-retained' &&
        own.some((t) => /section 64 \(2\), \(3\) or \(4\)/.test(t))
      )
        own.push(...cited(pack, rule.source, '64(3)'))
    }
    return [...own, ...quotesFor(quotes, pack.id, key, pack.version).map((q) => q.quote)]
  }

  return {
    packs,
    textFor,
    classTables: classTables(),
    readings: read('catalogue/threshold-readings.json') as ThresholdReadingsFile,
  }
}

/**
 * The cited blocks of a section, each read after the opening words of the blocks it sits under, so
 * "must ensure that the size … does not exceed" reaches "(b) 60 hectares". Only the cited
 * subsection when the citation names one, so a number elsewhere in the section is not read.
 */
function passages(section: LawSection, span: [number, number] | null): string[] {
  const [first, last] = span ?? [0, section.blocks.length - 1]
  const out: string[] = []
  for (let i = first; i <= last; i++) {
    const chain = [section.blocks[i].text]
    let depth = section.blocks[i].depth
    for (let j = i - 1; j >= 0 && depth > 0; j--)
      if (section.blocks[j].depth < depth) {
        chain.unshift(section.blocks[j].text)
        depth = section.blocks[j].depth
      }
    out.push(chain.join(' '))
  }
  return out.length ? out : [sectionText(section)]
}

/** Every list of size classes in the rule data: objects with a key and inclusive or exclusive limits. */
function classTables() {
  const out: { table: string; limits: ClassLimit[] }[] = []
  const isLimit = (x: unknown): x is ClassLimit =>
    typeof x === 'object' &&
    x !== null &&
    typeof (x as ClassLimit).key === 'string' &&
    ['minInclusive', 'minExclusive', 'maxInclusive', 'maxExclusive'].some((k) => k in x)
  const walk = (value: unknown, path: string) => {
    if (Array.isArray(value)) {
      if (value.length > 1 && value.every(isLimit)) out.push({ table: path, limits: value })
      else value.forEach((v, i) => walk(v, `${path}[${i}]`))
    } else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(v, `${path}.${k}`)
  }
  const visit = (dir: string) => {
    for (const name of readdirSync(join(legalRoot, dir))) {
      const rel = `${dir}${name}`
      if (statSync(join(legalRoot, rel)).isDirectory()) visit(rel + '/')
      else if (name.endsWith('.json')) walk(read(rel), rel)
    }
  }
  visit('rules/')
  return out.map((t) => ({ ...t, problems: classTableProblems(t.limits) }))
}
