import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { citedSpan, findSection, type LawSource } from './lawText'
import {
  fspPageUrl,
  fspProvisionFor,
  fspStatedText,
  fspUnitOf,
  parseFspText,
  stockingRowsFor,
  stockingVariants,
  type FspText,
} from './fspText'
import { parseProvision } from './provisions'

const root = new URL('../../../packages/legal-rules/', import.meta.url)
const read = (path: string) => JSON.parse(readFileSync(new URL(path, root), 'utf8'))
const files = readdirSync(new URL('catalogue/fsp/', root)).filter((f) => f.endsWith('.json'))
const texts = files.map((f) => [f, parseFspText(read('catalogue/fsp/' + f))] as const)
const vocabulary = (read('catalogue/topics.json').topics as { id: string }[]).map((t) => t.id)

describe('forest stewardship plan texts', () => {
  it('are named by their plan and hold every provision on a page of its PDF', () => {
    expect(texts.length).toBeGreaterThan(0)
    for (const [file, t] of texts) expect(file).toBe(`bc.fsp.${t.fspId}.json`)
  })

  it('tag provisions only from the shared topic vocabulary', () => {
    const wrong = texts.flatMap(([, t]) =>
      t.revisions.flatMap((r) =>
        r.text === 'catalogued'
          ? r.provisions.flatMap((p) => p.topics.filter((x) => !vocabulary.includes(x)).map((x) => `${p.id}: ${x}`))
          : [],
      ),
    )
    expect(wrong).toEqual([])
  })

  it('resolve the section each provision implements to one in force in the stored text', () => {
    const wrong: string[] = []
    for (const [, t] of texts)
      for (const r of t.revisions)
        if (r.text === 'catalogued')
          for (const p of r.provisions) {
            if (!p.implements) continue
            const law = read(`catalogue/generated/${p.implements.source}.sections.json`) as LawSource
            for (const ref of parseProvision(p.implements.provision, p.implements.source)) {
              if (ref.kind !== 'section') continue
              const s = findSection(law, ref.section)
              if (!s || s.repealed || (ref.sub && !citedSpan(s, ref.sub)))
                wrong.push(`${p.id}: ${p.implements.provision}`)
            }
          }
    expect(wrong).toEqual([])
  })

  it('keep no holder, licensee or official name and no licence number', () => {
    for (const f of files) {
      const raw = readFileSync(new URL('catalogue/fsp/' + f, root), 'utf8')
      // Forest licence numbers (A12345) and the names the FSP 24 documents print.
      expect(raw).not.toMatch(/\bA\d{5}\b/)
      expect(raw).not.toMatch(/Tse-khene|Canadian Forest Products|Canfor|Dunkley|Hoekstra|Desmond/i)
    }
  })

  it('map the layer’s unit ids to the plan’s own unit numbers, amendment 25 out of order', () => {
    const t = texts.find(([, x]) => x.fspId === '24')![1]
    expect(fspUnitOf(t, 22370)).toBe(1)
    expect(fspUnitOf(t, '25018')).toBe(3)
    expect(fspUnitOf(t, 1)).toBeUndefined()
  })

  it('say what is held for the amendment a reviewer states, never more', () => {
    const t = texts.find(([, x]) => x.fspId === '24')![1]
    expect(fspStatedText(t, '26')).toEqual({ state: 'catalogued', amendment: 26 })
    expect(fspStatedText(t, '27')).toEqual({ state: 'not-catalogued', amendment: 27 })
    expect(fspStatedText(t, '3')).toEqual({ state: 'not-listed', amendment: 3 })
    expect(fspStatedText(t, ' ')).toEqual({ state: 'unstated' })
  })

  it('give a unit only the provisions that speak for it', () => {
    const t = texts.find(([, x]) => x.fspId === '24')![1] as FspText
    const a26 = t.revisions.find((r) => r.amendment === 26)!
    if (a26.text !== 'catalogued') throw Error('amendment 26 is catalogued')
    const ids = (units: number[]) => a26.provisions.filter((p) => fspProvisionFor(p, units)).map((p) => p.id)
    expect(ids([6])).toContain('6.2 FDU 6')
    expect(ids([6])).not.toContain('6.2')
    expect(ids([3])).toContain('7.2.1')
    expect(ids([1])).not.toContain('7.2.1')
    expect(fspPageUrl(a26.document, 37)).toMatch(/\.pdf#page=37$/)
  })

  it('refuses a quote of 125 characters or more and a page past the PDF', () => {
    const base = read('catalogue/fsp/bc.fsp.24.json')
    const bad = structuredClone(base)
    bad.revisions[1].provisions[0].quotes = ['x'.repeat(125)]
    expect(() => parseFspText(bad)).toThrow(/under 125/)
    const page = structuredClone(base)
    page.revisions[1].provisions[0].page = 58
    expect(() => parseFspText(page)).toThrow(/not in the PDF/)
  })

  it('rest every card on a quote of its own provision, or of the one it names, and never call a step done', () => {
    const t = texts.find(([, x]) => x.fspId === '24')![1]
    const a26 = t.revisions.find((r) => r.amendment === 26)!
    if (a26.text !== 'catalogued') throw Error('amendment 26 is catalogued')
    const cards = a26.provisions.flatMap((p) => p.cards ?? [])
    expect(cards.length).toBeGreaterThan(5)
    const words = JSON.stringify(cards)
    expect(words).not.toMatch(/\b(complies|compliant|was done|has been done|met the)\b/i)
    const base = read('catalogue/fsp/bc.fsp.24.json')
    const bad = structuredClone(base)
    const measure = bad.revisions[1].provisions.find((p: { cards?: unknown[] }) => p.cards?.length)
    measure.cards[0].action.quote = 'words the plan never printed'
    expect(() => parseFspText(bad)).toThrow(/own quotes/)
  })

  it('hold the stocking tables row by row, Table 6 for FDU 3 only', () => {
    const t = texts.find(([, x]) => x.fspId === '24')![1]
    const a26 = t.revisions.find((r) => r.amendment === 26)!
    if (a26.text !== 'catalogued') throw Error('amendment 26 is catalogued')
    const t5 = a26.provisions.find((p) => p.id === 'Table 5')!
    const t6 = a26.provisions.find((p) => p.id === 'Table 6')!
    expect(t5.fdus).toBe('all')
    expect(t6.fdus).toEqual([3])
    expect(t5.table!.rows.length).toBeGreaterThan(100)
    expect(t6.table!.hasHeightOverBrush).toBe(false)
    expect(stockingVariants(t6.table!)).toContain('SBS mk1')
    const mk1 = stockingRowsFor(t6.table!, 'SBS', 'mk1')
    expect(mk1.every((r) => r.preferred.length > 0 && r.tss)).toBe(true)
    expect(JSON.stringify(t6)).not.toMatch(/Dunkley/i)
  })
})
