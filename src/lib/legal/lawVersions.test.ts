import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parsePack, type Pack } from '../../../packages/legal-rules/src/contract'
import type { LawSource } from './lawText'
import { early2018FpprPracticeWindow, readsPastText, textWindow, type LawHistory } from './lawVersions'
import { parseProvision } from './provisions'
import { exceptionKey, quotesFor, type RuleQuotesFile } from './ruleQuotes'

const root = new URL('../../../packages/legal-rules/', import.meta.url)
const read = (path: string) => JSON.parse(readFileSync(new URL(path, root), 'utf8'))
const catalogue = read('catalogue/sources.json').sources as {
  id: string
  url: string
  kind: string
  civix?: unknown
  signedOn?: string
  effectiveOn?: string
}[]
const index = read('catalogue/generated/versions/index.json').versions as {
  key: string
  sourceId: string
  url: string
  consolidation: { collection: string; date: string }
  inForce: { from: string; through: string }
}[]
const history = (id: string): LawHistory => read(`catalogue/generated/history/${id}.history.json`)
const packs: Pack[] = readdirSync(new URL('packs/', root))
  .filter((n) => n.endsWith('.json'))
  .map((n) => parsePack(read('packs/' + n)))
const quotes: RuleQuotesFile = read('catalogue/rule-quotes.json')
const byUrl = new Map(catalogue.map((s) => [s.url, s]))
const versionByUrl = new Map(index.map((v) => [v.url, v]))
const fingerprint = (blocks: { text: string }[]) =>
  createHash('sha256')
    .update(blocks.map((b) => b.text).join(' '))
    .digest('hex')
    .slice(0, 16)

describe('stored past versions', () => {
  it('extends only the FPPR sections verified across the February PDF and November XML', () => {
    const h = history('bc.fppr')
    const date = '2026-02-10'
    expect(textWindow(h, date).through).toBe('2026-02-10')
    expect(textWindow(h, date, ['14', '33', '34.2', '34.5']).through).toBe('2026-11-17')
    expect(textWindow(h, date, ['14', '64']).through).toBe('2026-02-10')
    expect(
      textWindow(
        { ...h, pointInTime: { ...h.pointInTime, changes: { ...h.pointInTime.changes, '2026-06-01': ['14'] } } },
        date,
        ['14'],
      ).through,
    ).toBe('2026-02-10')
  })

  it('lists every stored version, each the consolidation its history read, word for word', () => {
    const files = readdirSync(new URL('catalogue/generated/versions/', root)).filter((n) =>
      n.endsWith('.sections.json'),
    )
    expect(files.map((n) => n.replace('.sections.json', '')).sort()).toEqual(index.map((v) => v.key).sort())
    for (const v of index) {
      const text: LawSource & {
        version: { xmlSha256?: string; pdfSha256?: string; inForce: { from: string; through: string } }
      } = read(`catalogue/generated/versions/${v.key}.sections.json`)
      const row = history(v.sourceId).consolidations.find((r) => r.collection === v.consolidation.collection)
      const checksum = row?.pdfSha256 ?? row?.xmlSha256
      expect(checksum, v.key).toMatch(/^[a-f0-9]{64}$/)
      expect(checksum, v.key).toBe(text.version.pdfSha256 ?? text.version.xmlSha256)
      expect(text.officialUrl, v.key).toBe(row?.documentUrl)
      expect(Object.fromEntries(text.sections.map((s) => [s.number, fingerprint(s.blocks)]))).toEqual(row?.sections)
      // Named by the dates its whole text was in force.
      const whole = textWindow(history(v.sourceId), v.consolidation.date, undefined, v.consolidation.collection)
      const baseKey = `${v.sourceId}.${whole.from}_${whole.through}`
      const sibling = index.find((item) => item.key === baseKey)
      const parallelPdf = row?.method === 'point-in-time-pdf' && sibling?.url !== v.url
      expect([v.key, v.inForce]).toEqual([
        parallelPdf ? `${baseKey}-pit-pdf` : baseKey,
        { from: whole.from, through: whole.through },
      ])
    }
  })
})

/** The sections a release cites in one catalogue source: its rules, their exceptions and their quotes. */
function citedSections(p: Pack, sourceId: string) {
  const out = new Set<string>()
  const of = (id: string) => {
    const url = p.sources.find((s) => s.id === id)!.url
    return versionByUrl.get(url)?.sourceId ?? byUrl.get(url)?.id
  }
  for (const r of p.rules) {
    for (const c of [r, ...(r.exceptions ?? [])]) {
      const from = of(c.source)
      for (const ref of parseProvision(c.provision, from))
        if (ref.kind === 'section' && (ref.source ?? from) === sourceId) out.add(ref.section)
    }
    for (const key of [r.id, ...(r.exceptions ?? []).map((x) => exceptionKey(r.id, x.id))])
      for (const q of quotesFor(quotes, p.id, key, p.version)) if (q.source === sourceId) out.add(q.provision)
  }
  return [...out]
}

const dated = packs.filter((p) => readsPastText(p, new Set(versionByUrl.keys())))
const bases = new Map<string, Pack>()
for (const file of readdirSync(new URL('dated/', root)).filter((name) => name.endsWith('.json'))) {
  const spec: { base: string; releases: { version: string }[] } = read(`dated/${file}`)
  const base = parsePack(read(`packs/${spec.base}`))
  for (const release of spec.releases) bases.set(`${base.id}@${release.version}`, base)
}

function datedSections(pack: Pack, sourceId: string) {
  const base = bases.get(`${pack.id}@${pack.version}`)
  if (!base) throw Error(`No base specification for ${pack.id}@${pack.version}`)
  // Check provisions omitted from this dated release against the base it was built from.
  return [...new Set([pack, base].flatMap((p) => citedSections(p, sourceId)))]
}

describe('signed-table reconciliation for the early-2018 FPPR practice release', () => {
  const section52 = (key: string) => {
    const text: LawSource = read(`catalogue/generated/versions/${key}.sections.json`)
    return text.sections.find((s) => s.number === '52')!.blocks.map((b) => b.text)
  }
  const cited = datedSections(dated.find((p) => p.id === 'bc.fppr' && p.version === '1.3.20180101')!, 'bc.fppr')
  const window = (h: LawHistory, sections = cited) => early2018FpprPracticeWindow(h, '2017-12-31', sections, 'loo103')

  it('allows only the six attested table glyphs to differ in the stored section', () => {
    const old = section52('bc.fppr.2017-12-31_2018-06-24')
    const later = section52('bc.fppr.2018-12-10_2021-02-04')
    const table = old.findIndex((b) => b.includes('Basal Area to be Retained Within'))
    expect(table).toBeGreaterThanOrEqual(0)
    expect(old[table].match(/; >(10|20)\b/g)).toHaveLength(6)
    expect(old.map((b, i) => (i === table ? b.replace(/; >(10|20)\b/g, '; ≥$1') : b))).toEqual(later)
    const h = history('bc.fppr')
    expect(textWindow(h, '2017-12-31', cited, 'loo103').through).toBe('2017-12-31')
    expect(window(h).through).toBe('2018-06-24')
  })

  it('fails closed on a real amendment, another cited-section difference or an unknown fingerprint', () => {
    const h = history('bc.fppr')
    h.pointInTime.changes['2018-03-01'] = ['52']
    expect(window(h).through).toBe('2018-02-28')
    delete h.pointInTime.changes['2018-03-01']
    const later = h.consolidations.find((r) => r.collection === 'loo104')!.sections!
    const original = later['64']
    expect(cited).toContain('64')
    later['64'] = 'aaaaaaaaaaaaaaaa'
    expect(window(h).through).toBe('2017-12-31')
    later['64'] = original
    later['52'] = 'aaaaaaaaaaaaaaaa'
    expect(window(h).through).toBe('2017-12-31')
  })
})

describe('dated releases', () => {
  it('ships some', () => expect(dated.length).toBeGreaterThan(0))

  it('reads every statute and regulation in a past version, and an order only from its effective date', () => {
    const wrong: string[] = []
    for (const p of dated)
      for (const s of p.sources) {
        const entry = byUrl.get(s.url)
        if (entry?.civix) wrong.push(`${p.id}@${p.version} reads ${entry.id} as it stands today`)
        const effectiveOn = entry?.effectiveOn ?? entry?.signedOn
        if (effectiveOn && effectiveOn > p.coverage.from)
          wrong.push(`${p.id}@${p.version} starts ${p.coverage.from}, before ${entry?.id} took effect`)
      }
    expect(wrong).toEqual([])
  })

  it('covers only dates on which every section it cites printed the words of the version it reads', () => {
    const wrong: string[] = []
    for (const p of dated)
      for (const s of p.sources) {
        const v = versionByUrl.get(s.url)
        if (!v) continue
        const sections = datedSections(p, v.sourceId)
        // Only this practice release relies on the signed-table reconciliation.
        const window = p.id === 'bc.fppr' && p.version === '1.3.20180101' ? early2018FpprPracticeWindow : textWindow
        const w = window(history(v.sourceId), v.consolidation.date, sections, v.consolidation.collection)
        if (p.coverage.from < w.from || p.coverage.through > w.through)
          wrong.push(
            `${p.id}@${p.version} covers ${p.coverage.from} to ${p.coverage.through}; ${v.key} prints its sections ${w.from} to ${w.through}`,
          )
      }
    expect(wrong).toEqual([])
  })
})
