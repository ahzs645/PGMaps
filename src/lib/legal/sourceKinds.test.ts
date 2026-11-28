import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parsePack, type Pack } from '../../../packages/legal-rules/src/contract'
import profile from '../../../packages/legal-rules/forestry-profile.json'
import { RANGE_RELEASE } from '../../pages/block-planning/review/rangeReview'
import { GUIDANCE_FORMS, hasOrderText, isLaw, SOURCE_GROUP, SOURCE_KINDS, type SourceKind } from './sourceKinds'

const root = new URL('../../../packages/legal-rules/', import.meta.url)
const read = (path: string) => JSON.parse(readFileSync(new URL(path, root), 'utf8'))
interface CatalogueEntry {
  id: string
  kind: string
  title: string
  form?: string
  issuer?: string
  binding?: boolean
}
const catalogue = read('catalogue/sources.json').sources as CatalogueEntry[]
const packs: Pack[] = readdirSync(new URL('packs/', root))
  .filter((n) => n.endsWith('.json'))
  .map((n) => parsePack(read('packs/' + n)))
/**
 * A pack's source is read against the catalogue by the source file it was built from, its citation id
 * and URL together: the Prince George TSA order and its implementation policy share one PDF.
 */
const sourceFiles = readdirSync(new URL('sources/bc/', root)).map(
  (n) => read('sources/bc/' + n) as { catalogue: string; citation: { id: string; url: string } },
)
/** A dated release cites a past version of the law, which the version index ties to its catalogue source. */
const pastVersions = new Map(
  (read('catalogue/generated/versions/index.json').versions as { url: string; sourceId: string }[]).map((v) => [
    v.url,
    v.sourceId,
  ]),
)
const catalogueOf = (pack: Pack, sourceId: string) => {
  const cited = pack.sources.find((s) => s.id === sourceId)!
  const file = sourceFiles.find((f) => f.citation.id === cited.id && f.citation.url === cited.url)
  const id = file?.catalogue ?? pastVersions.get(cited.url)
  return catalogue.find((c) => c.id === id)
}

/**
 * Rules shipped before the owner's decision of 28 November 2026 that rest on policy or a letter. A kept
 * release is never changed, so these stay as they were shipped, for reviews saved with them; every
 * release in use has moved them to `context` (old growth 1.3.0, crown grazing 1.4.0), which the next
 * test checks. Nothing may be added to this list, and an entry goes when its kept release is removed.
 */
const SHIPPED_BEFORE_THE_DECISION = [
  'bc.crown-grazing@1.0.0:lease-review-with-lessee',
  'bc.crown-grazing@1.0.0:lease-conflict',
  'bc.crown-grazing@1.1.0:lease-review-with-lessee',
  'bc.crown-grazing@1.1.0:lease-conflict',
  'bc.crown-grazing@1.2.0:lease-review-with-lessee',
  'bc.crown-grazing@1.2.0:lease-conflict',
  'bc.crown-grazing@1.3.0:lease-review-with-lessee',
  'bc.crown-grazing@1.3.0:lease-conflict',
  'bc.omineca.old-growth@1.0.0:cofa',
  'bc.omineca.old-growth@1.0.0:cofa-variance',
  'bc.omineca.old-growth@1.0.0:cofa-summary',
  'bc.omineca.old-growth@1.1.0:cofa',
  'bc.omineca.old-growth@1.1.0:cofa#variance',
  'bc.omineca.old-growth@1.1.0:cofa-summary',
  'bc.omineca.old-growth@1.2.0:cofa',
  'bc.omineca.old-growth@1.2.0:cofa#variance',
  'bc.omineca.old-growth@1.2.0:cofa-summary',
]

describe('source kinds', () => {
  it('gives every catalogue source a kind, grouped as an Act, a regulation, an order or policy and letters', () => {
    expect(catalogue.filter((s) => !SOURCE_KINDS.includes(s.kind as SourceKind)).map((s) => s.id)).toEqual([])
    const groups = new Set(catalogue.map((s) => SOURCE_GROUP[s.kind as SourceKind]))
    expect([...groups].sort()).toEqual(['act', 'order', 'policy', 'regulation'])
    expect(hasOrderText('provincial_order')).toBe(true)
    expect(isLaw('guidance')).toBe(false)
    expect(isLaw('regional_order')).toBe(true)
  })

  it('says what each piece of policy or letter is and which office issued it, and that it binds nobody', () => {
    const wrong: string[] = []
    for (const s of catalogue) {
      if (s.kind !== 'guidance') {
        if (s.form || s.issuer) wrong.push(`${s.id} is law but has a form or issuer`)
        continue
      }
      if (!GUIDANCE_FORMS.includes(s.form as (typeof GUIDANCE_FORMS)[number])) wrong.push(`${s.id}: form ${s.form}`)
      if (s.binding !== false) wrong.push(`${s.id} is not marked as binding nobody`)
      // An office, never a person: it names a ministry, a body or a role.
      if (
        !/Ministry|Minister|Branch|Region|District|Director|manager|Working Group|Land and Water/i.test(s.issuer ?? '')
      )
        wrong.push(`${s.id}: issuer "${s.issuer ?? ''}" names no office`)
    }
    expect(wrong).toEqual([])
  })

  it('never rests a shipped rule or exception on policy or a letter, which appear only beside a finding', () => {
    const found: string[] = []
    for (const p of packs)
      for (const r of p.rules) {
        if (!isLaw(catalogueOf(p, r.source)?.kind)) found.push(`${p.id}@${p.version}:${r.id}`)
        for (const x of r.exceptions ?? [])
          if (!isLaw(catalogueOf(p, x.source)?.kind)) found.push(`${p.id}@${p.version}:${r.id}#${x.id}`)
      }
    expect(found.sort()).toEqual([...SHIPPED_BEFORE_THE_DECISION].sort())
  })

  it('rests no rule of a release in use on policy or a letter', () => {
    const inUse = new Set([...profile.blockReleases, ...profile.crossingReleases, ...profile.releases, RANGE_RELEASE])
    expect(SHIPPED_BEFORE_THE_DECISION.filter((key) => inUse.has(key.split(':')[0]))).toEqual([])
    for (const key of inUse)
      expect(
        packs.some((p) => `${p.id}@${p.version}` === key),
        key,
      ).toBe(true)
  })

  it('reads the 2004 grazing policy only beside crown grazing 1.4.0’s lease findings', () => {
    const pack = packs.find((p) => p.id === 'bc.crown-grazing' && p.version === '1.4.0')!
    const beside = pack.rules.flatMap((r) => (r.context ?? []).map((c) => [r.id, catalogueOf(pack, c.source)?.id]))
    expect(beside).toEqual([
      ['lease-terms', 'bc.lwbc.grazing-policy.2004'],
      ['lease-clause', 'bc.lwbc.grazing-policy.2004'],
    ])
  })

  it('reads the district managers’ letter and the old growth protocol only beside old growth 1.3.0’s findings', () => {
    const pack = packs.find((p) => p.id === 'bc.omineca.old-growth' && p.version === '1.3.0')!
    const beside = pack.rules.flatMap((r) => (r.context ?? []).map((c) => catalogueOf(pack, c.source)))
    expect(new Set(beside.map((c) => c?.id))).toEqual(new Set(['bc.pgtsa.loe.2022', 'bc.cef.old-growth-protocol.2017']))
    expect(beside.every((c) => c?.kind === 'guidance')).toBe(true)
  })
})
