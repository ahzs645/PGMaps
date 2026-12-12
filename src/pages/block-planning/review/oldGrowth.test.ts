import { describe, expect, it } from 'vitest'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { parsePack, type Scalar } from '../../../../packages/legal-rules/src/contract'
import profile from '../../../../packages/legal-rules/forestry-profile.json'
import raw from '../../../../packages/legal-rules/packs/bc-omineca-old-growth.json'
import saved from '../../../../packages/legal-rules/packs/bc-omineca-old-growth-v1.1.0.json'
import kept from '../../../../packages/legal-rules/packs/bc-omineca-old-growth-v1.2.0.json'
import { findingCounts, questions } from '@/lib/legal/review/questions'
import { ruleTopic } from '@/lib/legal/review/topics'

const pack = parsePack(raw)
const earlier = parsePack(saved)
const previous = parsePack(kept)
const run = (p: typeof pack, answers: Record<string, Scalar>, date = '2026-11-27') =>
  assess(
    date,
    [p],
    [
      {
        format: 'pgmaps-legal-facts/v1',
        pack: p.id,
        version: p.version,
        source: 'test',
        facts: Object.entries(answers).map(([id, value]) => ({ id, value })),
      },
    ],
  ).releases[0]
const raised = (p: typeof pack, answers: Record<string, Scalar>, date?: string) =>
  run(p, answers, date)
    .findings.filter((f) => f.status === 'review_required')
    .map((f) => f.rule)

describe('old growth 1.2.0', () => {
  it('is kept for reviews saved with it, and covered the date its orders were transcribed', () => {
    expect(previous.version).toBe('1.2.0')
    expect(previous.coverage).toEqual({ from: '2026-11-17', through: '2026-11-27' })
    expect(earlier.coverage.through).toBe('2026-11-17')
  })

  it('raises a legal OGMA under an order it does not transcribe, citing Land Act §93.4, where 1.1.0 raised nothing', () => {
    const other = { 'ogma-order': 'Another order' }
    expect(raised(earlier, other, '2026-11-17')).toEqual([])
    expect(raised(previous, other)).toEqual(['ogma-other-order'])
    expect(raised(pack, other)).toEqual(['ogma-other-order'])
    const rule = pack.rules.find((r) => r.id === 'ogma-other-order')!
    expect(pack.sources.find((s) => s.id === rule.source)?.url).toContain('96245_01')
    expect(rule.provision).toBe('93.4(1)')
    expect(rule.finding).toMatch(/order’s own text, which decides/)
    expect(rule.finding).not.toMatch(/compl/i)
    expect(ruleTopic(pack, rule).id).not.toMatch(/^section-/)
    // An order the release holds keeps its own rules and does not raise the general one.
    expect(raised(pack, { 'ogma-order': 'No legal OGMA' })).not.toContain('ogma-other-order')
  })

  it('assesses a review dated today, where 1.1.0 assessed none of its rules', () => {
    expect(findingCounts(run(earlier, {}, '2026-11-27').findings).outsideDates).toBe(earlier.rules.length)
    expect(findingCounts(run(previous, {}).findings).outsideDates).toBe(0)
  })
})

describe('old growth 1.4.0', () => {
  it('is the block profile’s release, and covers the date the Robson Valley and provincial orders were transcribed', () => {
    expect(profile.blockReleases).toContain('bc.omineca.old-growth@1.4.0')
    expect(pack.version).toBe('1.4.0')
    expect(pack.coverage.from <= profile.assessmentDate).toBe(true)
    expect(pack.coverage).toEqual({ from: '2026-11-17', through: '2026-11-28' })
    expect(findingCounts(run(pack, {}, '2026-11-28').findings).outsideDates).toBe(0)
  })

  it('uses the smaller Mackenzie ceiling from 50 ha onwards and permits equality at each ceiling', () => {
    const over = (area: number, disturbed: number) =>
      raised(pack, {
        'ogma-order': 'Mackenzie spatial order (2010)',
        'ogma-area': area,
        'ogma-disturbed-percent': (disturbed * 100) / area,
        'ogma-disturbed-ha': disturbed,
      }).includes('mackenzie-ceiling')
    expect(over(40, 4)).toBe(false)
    expect(over(40, 4.01)).toBe(true)
    expect(over(50, 2.5)).toBe(false)
    expect(over(50, 2.51)).toBe(true)
    expect(over(1000, 40)).toBe(false)
    expect(over(1000, 40.01)).toBe(true)
  })

  const kinbasket = 'Robson Valley: East or West Kinbasket, Hugh Allan, Foster or Dawson (2005 order)'
  const north =
    'Robson Valley: Crescent Spur, Lower Morkill/Cushing, Forgetmenot, Upper Morkill, North Trench or Goat (2006 order)'
  const kiwa = 'Robson Valley: Kiwa-Tete or Canoe (2006 order)'

  it('reads a Robson Valley OGMA by its own order, not as another order', () => {
    for (const [order, prefix] of [
      [kinbasket, 'rv-kinbasket'],
      [north, 'rv-north'],
      [kiwa, 'rv-kiwa-canoe'],
    ] as const) {
      expect(raised(pack, { 'ogma-order': order, 'ogma-forest-health': false })).toEqual([`${prefix}-cutting`])
      expect(raised(pack, { 'ogma-order': order, 'ogma-road': true, 'ogma-road-alternative': true })).toEqual([
        `${prefix}-road`,
      ])
      // More than 10% of an OGMA under 50 ha, or more than 5% of one over 50 ha, is notified and evaluated.
      const removal = (area: number, percent: number) =>
        raised(pack, {
          'ogma-order': order,
          'ogma-forest-health': true,
          'ogma-area': area,
          'ogma-removal-percent': percent,
        })
      expect(removal(50, 12)).toEqual([`${prefix}-boundary`])
      expect(removal(50, 4)).toEqual([`${prefix}-boundary`])
      expect(removal(49.99, 8)).toEqual([])
      expect(removal(50.01, 8)).toEqual([`${prefix}-removal`])
      expect(removal(30, 12)).toEqual([`${prefix}-removal`])
      expect(removal(30, 8)).toEqual([])
      expect(removal(80, 6)).toEqual([`${prefix}-removal`])
      expect(removal(80, 5)).toEqual([])
      const rule = pack.rules.find((r) => r.id === `${prefix}-removal`)!
      expect(rule.finding).not.toMatch(/compl/i)
      expect(rule.context?.map((c) => c.provision)).toEqual(['5.4'])
    }
    expect(raised(pack, { 'ogma-order': kinbasket, 'ogma-forest-health': false })).not.toContain('ogma-other-order')
  })

  it('raises the provincial non-spatial order only where no later order sets old forest objectives', () => {
    const answers = { 'nsog-listed': true, 'nsog-cuts-old': true, 'nsog-at-or-below': true }
    expect(raised(pack, { ...answers, 'nsog-later-order': false })).toEqual(['nsog-old-retention'])
    expect(raised(pack, { ...answers, 'nsog-later-order': true })).toEqual([])
    expect(raised(pack, { ...answers, 'nsog-listed': false, 'nsog-later-order': false })).toEqual([])
    const rule = pack.rules.find((r) => r.id === 'nsog-old-retention')!
    expect(rule.finding).not.toMatch(/compl|applies to the block/i)
    // The order's own exclusions are exceptions that hold by law; its approvals are decisions.
    const kinds = Object.fromEntries((rule.exceptions ?? []).map((x) => [x.id, x.kind]))
    expect(kinds).toMatchObject({
      woodlot: 'by-law',
      'small-community-forest': 'by-law',
      'earlier-plan': 'by-law',
      'category-a': 'by-law',
      'recruitment-strategy': 'decision',
      'draft-ogmas': 'decision',
    })
  })

  it('reads a COFA against the 2004 order, with the district managers’ letter beside it and not as its basis', () => {
    expect(raised(pack, { 'pg-tsa': true, cofa: true })).toEqual(['cofa-old-forest'])
    const rule = pack.rules.find((r) => r.id === 'cofa-old-forest')!
    expect(pack.sources.find((s) => s.id === rule.source)?.url).toContain('princegeorge_tsa_fpc_20oct2004')
    expect(rule.exceptions).toBeUndefined()
    expect(rule.context?.map((c) => c.source)).toEqual(['pgtsa-loe', 'pgtsa-loe', 'pgtsa-loe'])
    expect(pack.rules.some((r) => r.id === 'cofa' || r.id === 'cofa-summary')).toBe(false)
    expect(raised(previous, { cofa: true, 'cofa-summary': false })).toEqual(['cofa', 'cofa-summary'])
  })

  it('asks first which district or TSA the block is in, and the Mugaha, Obo–Fox and COFA questions only there', () => {
    const open = (answers: Record<string, Scalar>) =>
      questions(pack, run(pack, answers).facts, run(pack, answers).findings, new Set())
        .filter((q) => q.state === 'open')
        .map((q) => q.fact.id)
    // With nothing answered, the district and the TSA are asked; the areas inside them are not.
    const first = open({})
    expect(first).toEqual(expect.arrayContaining(['mackenzie-district', 'pg-tsa']))
    for (const id of ['mugaha', 'obo-fox', 'cofa', 'mugaha-share', 'weissener']) expect(first).not.toContain(id)
    // A Prince George block: the COFA question, never Mugaha or Obo–Fox.
    const pg = open({ 'mackenzie-district': false, 'pg-tsa': true })
    expect(pg).toContain('cofa')
    for (const id of ['mugaha', 'obo-fox']) expect(pg).not.toContain(id)
    // A Mackenzie block: Mugaha and Obo–Fox, never the COFA.
    const mk = open({ 'mackenzie-district': true, 'pg-tsa': false })
    expect(mk).toEqual(expect.arrayContaining(['mugaha', 'obo-fox']))
    expect(mk).not.toContain('cofa')
    // Outside both, the gates settle every one of those rules as not applying, and nothing is raised.
    const outside = run(pack, { 'mackenzie-district': false, 'pg-tsa': false })
    const gated = ['cofa-old-forest', 'mugaha-share', 'mugaha-reserve', 'obo-fox-retention', 'weissener']
    for (const id of gated) expect(outside.findings.find((f) => f.rule === id)?.status, id).toBe('outside_scope')
    // A yes to the area itself still raises its rules, as before.
    expect(raised(pack, { 'mackenzie-district': true, 'obo-fox': true })).toContain('obo-fox-retention')
    expect(raised(pack, { 'mackenzie-district': false, 'obo-fox': true })).not.toContain('obo-fox-retention')
    // The gates are this release's alone; 1.2.0 is kept as it was.
    expect(previous.facts.some((f) => f.id === 'mackenzie-district' || f.id === 'pg-tsa')).toBe(false)
  })

  it('files every new rule under a topic', () => {
    for (const r of pack.rules) expect(ruleTopic(pack, r).id, r.id).not.toMatch(/^section-/)
  })
})
