import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parsePack, type Pack } from '../../../packages/legal-rules/src/contract'
import { citedSpan, findSection, quoteFound, type LawSource } from './lawText'
import { orderProvision, orderQuoteFound, parseOrderText, type OrderText } from './orderText'
import { orderRefs, parseProvision } from './provisions'
import { exceptionKey, MAX_RULE_QUOTE_CHARS, quotesFor, type RuleQuotesFile } from './ruleQuotes'
import { hasOrderText } from './sourceKinds'

const root = new URL('../../../packages/legal-rules/', import.meta.url)
const read = (path: string) => JSON.parse(readFileSync(new URL(path, root), 'utf8'))
const catalogue = read('catalogue/sources.json').sources as { id: string; url: string; kind: string }[]
const byUrl = new Map<string, string>()
for (const s of catalogue) if (!byUrl.has(s.url)) byUrl.set(s.url, s.id)
const isOrder = (id: string) => hasOrderText(catalogue.find((s) => s.id === id)?.kind)
const statutes = new Map<string, LawSource>(
  readdirSync(new URL('catalogue/generated/', root))
    .filter((n) => n.endsWith('.sections.json'))
    .map((n) => [n.replace('.sections.json', ''), read('catalogue/generated/' + n)]),
)
// Whole past versions: a dated release cites one by its consolidation's address.
const versions = read('catalogue/generated/versions/index.json').versions as {
  key: string
  sourceId: string
  url: string
}[]
for (const v of versions) statutes.set(v.key, read(`catalogue/generated/versions/${v.key}.sections.json`))
const versionByUrl = new Map(versions.map((v) => [v.url, v]))
const orders = new Map<string, OrderText>(
  readdirSync(new URL('catalogue/orders/', root))
    .filter((n) => n.endsWith('.json'))
    .map((n) => [n.replace('.json', ''), parseOrderText(read('catalogue/orders/' + n))]),
)
const packs: Pack[] = readdirSync(new URL('packs/', root))
  .filter((n) => n.endsWith('.json'))
  .map((n) => parsePack(read('packs/' + n)))
const quotes: RuleQuotesFile = read('catalogue/rule-quotes.json')
/**
 * The text a release reads a catalogue source in: the past version it cites, or the current text.
 * A source a release cites by a version's address resolves to that version for every citation of it.
 */
function textsOf(p: Pack) {
  const cited = new Map<string, string>()
  for (const s of p.sources) {
    const v = versionByUrl.get(s.url)
    if (v) cited.set(v.sourceId, v.key)
  }
  return (id: string) => cited.get(id) ?? id
}
const sourceOf = (p: Pack, sourceId: string) => {
  const url = p.sources.find((s) => s.id === sourceId)!.url
  return versionByUrl.get(url)?.sourceId ?? byUrl.get(url)
}

describe('rule quotes', () => {
  it('gives every shipped rule, and every exception a rule lists, at least one quote', () => {
    const missing = packs.flatMap((p) =>
      p.rules
        .flatMap((r) => [r.id, ...(r.exceptions ?? []).map((x) => exceptionKey(r.id, x.id))])
        .filter((key) => !quotesFor(quotes, p.id, key, p.version).length)
        .map((key) => `${p.id}:${key}`),
    )
    expect(missing).toEqual([])
  })

  it('prints every quote word for word in the stored law or the order', () => {
    const wrong: string[] = []
    for (const [pack, rules] of Object.entries(quotes.rules))
      for (const [rule, list] of Object.entries(rules))
        for (const q of list) {
          const at = `${pack}:${rule} ${q.source} ${q.provision}`
          if (q.quote.length > MAX_RULE_QUOTE_CHARS) wrong.push(`${at}: longer than ${MAX_RULE_QUOTE_CHARS}`)
          const law = statutes.get(q.source)
          const order = orders.get(q.source)
          if (law) {
            const section = findSection(law, q.provision)
            if (!section) wrong.push(`${at}: no such section`)
            else if (!quoteFound(section, q.quote)) wrong.push(`${at}: the stored text no longer prints "${q.quote}"`)
          } else if (order) {
            const p = orderProvision(order, q.provision)
            if (!p) wrong.push(`${at}: no such provision`)
            else if (!orderQuoteFound(p, q.quote)) wrong.push(`${at}: not among the transcribed quotes`)
          } else wrong.push(`${at}: PGMaps keeps no text for ${q.source}`)
        }
    expect(wrong).toEqual([])
  })

  it('prints every quote of a release in the text that release cites, past versions included', () => {
    const wrong: string[] = []
    for (const p of packs) {
      const textOf = textsOf(p)
      for (const r of p.rules)
        for (const key of [r.id, ...(r.exceptions ?? []).map((x) => exceptionKey(r.id, x.id))])
          for (const q of quotesFor(quotes, p.id, key, p.version)) {
            const law = statutes.get(textOf(q.source))
            const at = `${p.id}@${p.version}:${key} ${textOf(q.source)} ${q.provision}`
            if (q.quote.length > MAX_RULE_QUOTE_CHARS) wrong.push(`${at}: longer than ${MAX_RULE_QUOTE_CHARS}`)
            if (!law) {
              const order = orders.get(q.source)
              const provision = order && orderProvision(order, q.provision)
              if (!provision || !orderQuoteFound(provision, q.quote)) wrong.push(`${at}: quote not in the stored order`)
              continue
            }
            const section = findSection(law, q.provision)
            if (!section) wrong.push(`${at}: no such section`)
            else if (!quoteFound(section, q.quote)) wrong.push(`${at}: the text does not print "${q.quote}"`)
          }
    }
    expect(wrong).toEqual([])
  })

  it('keeps release quotes only for a shipped release, under a rule it has', () => {
    const wrong = Object.entries(quotes.releases ?? {}).flatMap(([key, rules]) => {
      const p = packs.find((x) => `${x.id}@${x.version}` === key)
      if (!p) return [`${key} is not shipped`]
      return Object.keys(rules)
        .filter(
          (id) =>
            !p.rules.some((r) => r.id === id || (r.exceptions ?? []).some((x) => exceptionKey(r.id, x.id) === id)),
        )
        .map((id) => `${key}:${id} is not a rule of the release`)
    })
    expect(wrong).toEqual([])
  })
})

describe('citations', () => {
  /**
   * Every provision a pack rule or a ground screen cites, with the catalogue id it is read against
   * and the text it is read in (a dated release's past version, else the current text).
   */
  const citations: { at: string; source: string; provision: string; textOf: (id: string) => string }[] = []
  const current = (id: string) => id
  for (const p of packs) {
    const textOf = textsOf(p)
    for (const r of p.rules) {
      const source = sourceOf(p, r.source)
      if (source) citations.push({ at: `${p.id}@${p.version}:${r.id}`, source, provision: r.provision, textOf })
      for (const x of r.exceptions ?? []) {
        const from = sourceOf(p, x.source)
        const at = `${p.id}@${p.version}:${exceptionKey(r.id, x.id)}`
        if (from) citations.push({ at, source: from, provision: x.provision, textOf })
      }
    }
  }
  const ground = read('ground/instruments.json').instruments as unknown[]
  const walk = (o: unknown, at: string): void => {
    if (Array.isArray(o)) o.forEach((x) => walk(x, at))
    else if (o && typeof o === 'object') {
      const c = o as { source?: string; provision?: string; id?: string }
      if (typeof c.source === 'string' && typeof c.provision === 'string')
        citations.push({ at, source: c.source, provision: c.provision, textOf: current })
      for (const v of Object.values(o)) walk(v, at)
    }
  }
  for (const i of ground as { id: string }[]) walk(i, `ground:${i.id}`)

  it('resolves every cited section of a stored statute or regulation to one in force', () => {
    const wrong: string[] = []
    for (const c of citations) {
      if (isOrder(c.source)) continue
      for (const ref of parseProvision(c.provision, c.source)) {
        if (ref.kind !== 'section') continue
        const id = c.textOf(ref.source ?? c.source)
        const law = statutes.get(id)
        if (!law) continue
        const section = findSection(law, ref.section)
        const where = `${c.at}: ${id} s. ${ref.section}${ref.sub} (cited as "${c.provision}")`
        if (!section) wrong.push(`${where} is not in the stored text`)
        else if (section.repealed) wrong.push(`${where} is repealed`)
        else if (ref.sub && !citedSpan(section, ref.sub)) wrong.push(`${where}: no such subsection or paragraph`)
      }
    }
    expect(wrong).toEqual([])
  })

  it('resolves every cited provision of a transcribed order', () => {
    const wrong: string[] = []
    for (const c of citations) {
      const order = orders.get(c.source)
      if (!order) continue
      // A provision cited by the order's own id needs no further reading.
      if (orderProvision(order, c.provision)) continue
      for (const ref of orderRefs(c.provision))
        if (!ref.other && !orderProvision(order, ref.provision))
          wrong.push(`${c.at}: ${c.source} ${ref.provision} (cited as "${c.provision}") is not transcribed`)
    }
    expect(wrong).toEqual([])
  })
})
