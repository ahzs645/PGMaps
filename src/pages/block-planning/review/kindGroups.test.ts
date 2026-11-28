import { describe, expect, it } from 'vitest'
import landRaw from '../../../../packages/legal-rules/packs/bc-land-status.json'
import oldGrowthRaw from '../../../../packages/legal-rules/packs/bc-omineca-old-growth.json'
import grazingRaw from '../../../../packages/legal-rules/packs/bc-crown-grazing.json'
import grazing130Raw from '../../../../packages/legal-rules/packs/bc-crown-grazing-v1.3.0.json'
import fpprRaw from '../../../../packages/legal-rules/packs/bc-fppr.json'
import waterRaw from '../../../../packages/legal-rules/packs/bc-water-crossings.json'
import profile from '../../../../packages/legal-rules/forestry-profile.json'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { parsePack, type Pack, type Scalar } from '../../../../packages/legal-rules/src/contract'
import { defaults } from '../../legal-workbench/registry'
import { findingCounts, questions } from './questions'
import { kindGroups, ruleGroup } from './kindGroups'

const land = parsePack(landRaw)
const oldGrowth = parsePack(oldGrowthRaw)
const grazing = parsePack(grazingRaw)
const grazing130 = parsePack(grazing130Raw)
const fppr = parsePack(fpprRaw)

function review(packs: Pack[], answers: Record<string, Record<string, Scalar>> = {}) {
  const sets = packs.map((p) => ({
    format: 'pgmaps-legal-facts/v1' as const,
    pack: p.id,
    version: p.version,
    source: 'test',
    facts: Object.entries(answers[p.id] ?? {}).map(([id, value]) => ({ id, value })),
  }))
  return assess(profile.assessmentDate, packs, sets).releases.map((r) => ({
    pack: r.pack,
    findings: r.findings,
    questions: questions(r.pack, r.facts, r.findings, new Set()),
  }))
}
const headings = (groups: ReturnType<typeof kindGroups>) => groups.map((g) => g.label)
const rulesUnder = (groups: ReturnType<typeof kindGroups>, label: string, pack: string) =>
  groups
    .find((g) => g.label === label)
    ?.releases.filter((r) => r.pack.id === pack)
    .flatMap((r) => r.sections.flatMap((s) => s.findings.map((f) => f.rule)))
    .sort() ?? []

describe('a review grouped by kind of instrument', () => {
  it('puts Acts, Regulations, Orders and Policy and letters in that order, leaving out an empty one', () => {
    const groups = kindGroups(review([oldGrowth, fppr, land]))
    expect(headings(groups)).toEqual(['Acts', 'Regulations', 'Orders', 'Policy and letters'])
    expect(headings(kindGroups(review([fppr])))).toEqual(['Regulations'])
  })

  it('splits a release that cites several kinds of source, and asks a shared question once, under the first', () => {
    const groups = kindGroups(review([land]), 'Whole block')
    expect(headings(groups)).toEqual(['Acts', 'Regulations'])
    expect(rulesUnder(groups, 'Regulations', 'bc.land-status')).toEqual(['woodlot-wlppr'])
    expect(rulesUnder(groups, 'Acts', 'bc.land-status')).toContain('frpa-no-reach')
    const [acts, regulations] = groups
    expect(acts.releases[0]).toMatchObject({ first: true, alsoUnder: ['regulation'] })
    expect(regulations.releases[0]).toMatchObject({ first: false, alsoUnder: ['act'] })
    const asked = (g: (typeof groups)[number]) => g.releases.flatMap((r) => r.sections.flatMap((s) => s.questions))
    // The land question is read by FRPA's reach and the WLPPR's: asked under Acts only.
    expect(asked(acts).map((q) => q.fact.id)).toContain('land')
    expect(asked(regulations).map((q) => q.fact.id)).not.toContain('land')
  })

  it('keeps a question the release asks across provisions under its whole case, on its first heading', () => {
    const water = parsePack(waterRaw)
    const groups = kindGroups(review([water], { 'bc.water-crossings': { 'stream-changes': true } }), 'Whole crossing')
    expect(headings(groups)).toEqual(['Acts', 'Regulations'])
    const whole = groups[0].releases[0].sections.find((s) => s.topic.id === 'whole')
    expect(whole?.topic.label).toBe('Whole crossing')
    expect(whole?.questions.map((q) => q.fact.id)).toContain('stream-changes')
    const later = groups[1].releases[0].sections.flatMap((s) => s.questions.map((q) => q.fact.id))
    expect(later).not.toContain('stream-changes')
  })

  it('keeps every finding once, so a release’s counts mean what they meant', () => {
    const releases = review([land, oldGrowth, fppr], { 'bc.land-status': { land: 'Private land' } })
    const groups = kindGroups(releases)
    for (const { pack, findings } of releases) {
      const placed = groups.flatMap((g) =>
        g.releases.filter((r) => r.pack === pack).flatMap((r) => r.sections.flatMap((s) => s.findings)),
      )
      expect(placed.map((f) => f.rule).sort()).toEqual(findings.map((f) => f.rule).sort())
      expect(findingCounts(placed)).toEqual(findingCounts(findings))
    }
  })

  it('raises no finding under Policy and letters for a release in use, and shows each letter beside its finding', () => {
    const groups = kindGroups(review([oldGrowth, grazing]))
    const policy = groups.find((g) => g.group === 'policy')!
    expect(policy.releases).toEqual([])
    const beside = policy.beside.map((b) => [b.pack.id, b.finding.rule, b.findingGroup])
    expect(beside).toContainEqual(['bc.omineca.old-growth', 'cofa-old-forest', 'order'])
    expect(beside).toContainEqual(['bc.crown-grazing', 'lease-clause', 'act'])
    // Only the context a rule carries; the rule's own source is law.
    for (const b of policy.beside)
      expect(ruleGroup(b.pack, b.pack.rules.find((r) => r.id === b.finding.rule)!)).not.toBe('policy')
    // An OGMA under another order rests on the Land Act, the rest of old growth on its orders.
    expect(rulesUnder(groups, 'Acts', 'bc.omineca.old-growth')).toEqual(['ogma-other-order'])
  })

  it('keeps a kept release’s rule on policy under Policy and letters, where it was shipped', () => {
    const groups = kindGroups(review([grazing130]))
    expect(rulesUnder(groups, 'Policy and letters', 'bc.crown-grazing')).toEqual([
      'lease-conflict',
      'lease-review-with-lessee',
    ])
  })

  it('gives every rule of every built-in release a catalogued kind', () => {
    const uncatalogued = defaults.flatMap((p) =>
      p.rules.filter((r) => ruleGroup(p, r) === 'uncatalogued').map((r) => `${p.id}@${p.version}:${r.id}`),
    )
    expect(uncatalogued).toEqual([])
    const installed: Pack = { ...fppr, sources: fppr.sources.map((s) => ({ ...s, url: 'https://example.org/x' })) }
    expect(ruleGroup(installed, installed.rules[0])).toBe('uncatalogued')
  })
})
