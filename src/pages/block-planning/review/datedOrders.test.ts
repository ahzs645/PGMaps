import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import profile from '../../../../packages/legal-rules/forestry-profile.json'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { parsePack, releaseKey, type Pack, type Scalar } from '../../../../packages/legal-rules/src/contract'
import { readsPastText, textWindow, type LawHistory } from '../../../lib/legal/lawVersions'
import { carryAnswers, releasesOn } from '@/lib/legal/review/releaseHistory'

const root = new URL('../../../../packages/legal-rules/', import.meta.url)
const read = (file: string) => JSON.parse(readFileSync(new URL(file, root), 'utf8'))
const library = readdirSync(new URL('packs/', root))
  .filter((file) => file.endsWith('.json'))
  .map((file) => parsePack(read('packs/' + file)))
const selected = (id: string, date: string) => {
  const key = releasesOn(date, profile.blockReleases, library).find((entry) => entry.startsWith(id + '@'))
  return library.find((pack) => releaseKey(pack) === key)!
}
const run = (pack: Pack, date: string, answers: Record<string, Scalar>) =>
  assess(
    date,
    [pack],
    [
      {
        format: 'pgmaps-legal-facts/v1',
        pack: pack.id,
        version: pack.version,
        source: 'Historical boundary test',
        facts: Object.entries(answers).map(([id, value]) => ({ id, value })),
      },
    ],
  ).releases[0]
const raised = (pack: Pack, date: string, answers: Record<string, Scalar>) =>
  run(pack, date, answers)
    .findings.filter((finding) => finding.status === 'review_required')
    .map((finding) => finding.rule)

describe('dated Mackenzie biodiversity', () => {
  const id = 'bc.mackenzie.biodiversity'

  it('starts the original order on its first Gazette date, not the date signed', () => {
    const before = selected(id, '2008-04-30')
    expect(before.version).toBe('1.2.0')
    expect(
      run(before, '2008-04-30', { applies: true, 'old-margin': -1 }).findings.every(
        (finding) => finding.status === 'outside_source_window',
      ),
    ).toBe(true)
    const on = selected(id, '2008-05-01')
    expect(on.version).toBe('1.2.20080501')
    expect(on.sources.map((source) => source.id)).toEqual(['order'])
    expect(on.rules.find((rule) => rule.id === 'old-shortfall')?.provision).toBe('Objective 2')
    expect(on.facts.find((fact) => fact.id === 'applies')?.label).toContain('Category A')
    expect(raised(on, '2008-05-01', { applies: true, 'old-margin': -1 })).toContain('old-shortfall')
    expect(raised(on, '2008-05-01', { applies: false, 'old-margin': -1 })).toEqual([])
  })

  it('switches Table 2 at Gazette commencement, not on the amendment signature date', () => {
    const before = selected(id, '2010-10-06')
    expect(before.version).toBe('1.2.20080501')
    expect(raised(before, '2010-10-06', { applies: true, 'old-margin': -1 })).toContain('old-shortfall')
    const on = selected(id, '2010-10-07')
    expect(on.version).toBe('1.2.20101007')
    expect(raised(on, '2010-10-07', { applies: true, 'old-margin': -1 })).toContain('old-shortfall')
    expect(on.rules.find((rule) => rule.id === 'old-shortfall')?.source).toBe('amendment')
    // The dated marker also recognizes a release containing fixed order PDFs only.
    expect(readsPastText(on, new Set())).toBe(true)
  })

  it('does not transfer modern answers to the historical map and table, or vice versa', () => {
    const old = selected(id, '2010-10-06')
    const updated = selected(id, '2010-10-07')
    for (const [from, to] of [
      [old, updated],
      [updated, old],
    ]) {
      const key = releaseKey(from)
      const review = {
        selected: [key],
        date: from.coverage.from,
        sets: {
          [key]: {
            format: 'pgmaps-legal-facts/v1' as const,
            pack: from.id,
            version: from.version,
            source: 'Recorded evidence for a different table and map',
            facts: [
              { id: 'applies', value: true },
              { id: 'old-margin', value: -12 },
              { id: 'interior-margin', value: -8 },
              { id: 'younger-share', value: 17 },
              { id: 'conservation-benefit', value: true },
              { id: 'wildlands', value: true },
            ],
          },
        },
      }
      expect(carryAnswers(review, from, to).sets[releaseKey(to)]?.facts).toEqual([])
    }
  })

  it('still asks the order’s applicability before raising a shortfall on an earlier review', () => {
    const pack = selected(id, '2017-06-01')
    expect(raised(pack, '2017-06-01', { applies: true, 'old-margin': -1 })).toContain('old-shortfall')
    expect(raised(pack, '2017-06-01', { applies: false, 'old-margin': -1 })).not.toContain('old-shortfall')
  })
})

describe('dated block crossing authority', () => {
  const id = 'bc.block-crossings'

  it('assesses section 11 from the first stored whole consolidation, with an honest earlier gap', () => {
    const before = selected(id, '2016-09-06')
    expect(run(before, '2016-09-06', { 'stream-changes': true }).findings[0]?.status).toBe('outside_source_window')
    const on = selected(id, '2016-09-07')
    expect(on.version).toBe('1.1.20160907')
    expect(raised(on, '2016-09-07', { 'stream-changes': true })).toEqual(['crossing-authority'])
    expect(raised(on, '2016-09-07', { 'stream-changes': false })).toEqual([])
    expect(on.sources[0].url).toContain('/consol30/consol30/')
  })

  it('continues across the last archive date and hands over to the existing current release without overlap', () => {
    for (const date of ['2026-07-08', '2026-11-16']) {
      const pack = selected(id, date)
      expect(pack.version).toBe('1.1.20160907')
      expect(raised(pack, date, { 'stream-changes': true })).toEqual(['crossing-authority'])
    }
    expect(selected(id, '2026-11-17').version).toBe('1.1.0')
  })
})

describe('dated old growth orders', () => {
  const id = 'bc.omineca.old-growth'

  it('keeps an earlier date outside coverage until the Land Act whole text is indexed', () => {
    const before = selected(id, '2014-05-29')
    expect(before.version).toBe('1.4.0')
    expect(
      run(before, '2014-05-29', { 'ogma-order': 'Another order' }).findings.every(
        (finding) => finding.status === 'outside_source_window',
      ),
    ).toBe(true)
    const on = selected(id, '2014-05-30')
    expect(on.version).toBe('1.4.20140530')
    expect(raised(on, '2014-05-30', { 'ogma-order': 'Another order' })).toContain('ogma-other-order')
    expect(on.sources.find((source) => source.id === 'land-act')?.url).toContain('/consol26/consol26/')
  })

  it('assesses the existing orders while leaving the later COFA rule and questions absent', () => {
    for (const date of ['2015-06-01', '2022-12-20']) {
      const pack = selected(id, date)
      expect(pack.rules.some((rule) => rule.id === 'cofa-old-forest')).toBe(false)
      expect(pack.facts.some((fact) => fact.id === 'cofa')).toBe(false)
      expect(pack.sources.some((source) => source.id === 'pgtsa-loe')).toBe(false)
      expect(raised(pack, date, { 'ogma-order': 'Another order', 'pg-tsa': true })).toContain('ogma-other-order')
      expect(raised(pack, date, { 'pg-tsa': true })).not.toContain('cofa-old-forest')
    }
  })

  it('introduces COFA on the letter’s date, retaining the order as the legal citation and the letter as context', () => {
    const pack = selected(id, '2022-12-21')
    expect(pack.version).toBe('1.4.20221221')
    expect(raised(pack, '2022-12-21', { 'pg-tsa': true, cofa: true })).toContain('cofa-old-forest')
    const rule = pack.rules.find((item) => item.id === 'cofa-old-forest')!
    expect(pack.sources.find((source) => source.id === rule.source)?.url).toContain('princegeorge_tsa_fpc_20oct2004')
    expect(rule.context?.map((context) => context.source)).toEqual(['pgtsa-loe', 'pgtsa-loe', 'pgtsa-loe'])
    for (const context of rule.context ?? [])
      expect(pack.sources.some((source) => source.id === context.source)).toBe(true)
    expect(pack.rules.some((item) => item.source === 'pgtsa-loe')).toBe(false)
  })

  it('keeps the December 2017 protocol out of earlier reviews and preserves it as later context', () => {
    const before = selected(id, '2017-12-31')
    expect(before.sources.some((source) => source.id === 'og-protocol')).toBe(false)
    expect(before.rules.flatMap((rule) => rule.context ?? []).some((context) => context.source === 'og-protocol')).toBe(
      false,
    )
    const after = selected(id, '2018-01-01')
    expect(after.version).toBe('1.4.20180101')
    expect(
      after.rules.find((rule) => rule.id === 'ogma-other-order')?.context?.map((context) => context.source),
    ).toEqual(['og-protocol'])
    expect(after.sources.some((source) => source.id === 'og-protocol')).toBe(true)
    expect(after.rules.some((rule) => rule.source === 'og-protocol')).toBe(false)
  })
})

describe('whole text confirmations for unchanged cited sections', () => {
  it('extends section coverage without making a mutable current URL a stored historical citation', () => {
    const versions = read('catalogue/generated/versions/index.json').versions as { sourceId: string; url: string }[]
    for (const [id, at, section] of [
      ['bc.water-sustainability-act', '2016-09-07', '11'],
      ['bc.land-act', '2014-05-30', '93.4'],
    ]) {
      const history = read(`catalogue/generated/history/${id}.history.json`) as LawHistory
      const row = history.consolidations.find((item) => item.collection === 'current-confirmation-2026-11-24')
      expect(row, id).toBeDefined()
      expect(row?.xmlSha256).toMatch(/^[a-f0-9]{64}$/)
      expect(textWindow(history, at, [section]).through).toBe('2026-11-24')
      expect(
        versions.filter((version) => version.sourceId === id).some((version) => version.url === row?.documentUrl),
      ).toBe(false)
    }
  })
})
