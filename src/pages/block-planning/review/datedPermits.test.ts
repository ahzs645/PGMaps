import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import profile from '../../../../packages/legal-rules/forestry-profile.json'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { parsePack, releaseKey, type Pack, type Scalar } from '../../../../packages/legal-rules/src/contract'
import type { ReviewCase } from '../plan'
import { changeReviewDate, releasesOn } from '@/lib/legal/review/releaseHistory'

const root = new URL('../../../../packages/legal-rules/', import.meta.url)
const read = (file: string) => JSON.parse(readFileSync(new URL(file, root), 'utf8'))
const library = readdirSync(new URL('packs/', root))
  .filter((file) => file.endsWith('.json'))
  .map((file) => parsePack(read('packs/' + file)))
const selected = (date: string, id = 'bc.forest-permits', releases = profile.blockReleases) => {
  const key = releasesOn(date, releases, library).find((entry) => entry.startsWith(id + '@'))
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
        source: 'Historical permit boundary test',
        facts: Object.entries(answers).map(([id, value]) => ({ id, value })),
      },
    ],
  ).releases[0]
const rule = (pack: Pack, id: string) => pack.rules.find((entry) => entry.id === id)!
const tenure = 'A forest licence, tree farm licence, community forest agreement, timber licence or major licence to cut'

describe('dated forest permits', () => {
  it('selects the earlier law on each boundary without silently extending a missing whole-text interval', () => {
    for (const [date, version] of [
      ['2014-05-30', '1.4.20140530'],
      ['2021-03-10', '1.4.20140530'],
      ['2021-03-11', '1.4.20210311'],
      ['2023-06-25', '1.4.20210311'],
      ['2023-06-26', '1.4.20230626'],
      ['2023-07-14', '1.4.20230626'],
      ['2023-07-15', '1.4.20230715'],
      ['2024-03-31', '1.4.20230715'],
      ['2024-07-15', '1.5.20240715'],
      ['2025-12-31', '1.5.20240715'],
      ['2026-01-01', '1.5.20260101'],
      ['2026-02-10', '1.5.20260101'],
      ['2026-05-20', '1.5.20260101'],
      ['2026-05-21', '1.5.20260521'],
      ['2026-11-16', '1.5.20260521'],
      ['2026-11-17', '1.5.0'],
    ])
      expect(selected(date).version, date).toBe(version)
    for (const date of ['2014-05-29', '2024-04-01', '2024-07-14']) {
      const pack = selected(date)
      expect(pack.version, date).toBe('1.5.0')
      expect(
        run(pack, date, { tenure, fdu: false }).findings.every((entry) => entry.status === 'outside_source_window'),
        date,
      ).toBe(true)
    }
  })

  it('screens May contract logging under its own plan date and map duty rather than the ordinary permit rule', () => {
    const cla = 'BC Timber Sales, under a contract logging authorization'
    const before = selected('2026-05-20')
    expect(before.facts.find((f) => f.id === 'tenure')?.choices).not.toContain(cla)
    expect(before.rules.some((r) => r.id.startsWith('cla-'))).toBe(false)
    const after = selected('2026-05-21')
    expect(after.facts.find((f) => f.id === 'tenure')?.choices).toContain(cla)
    const answers = {
      tenure: cla,
      'landscape-area': 'Yes',
      'fop-held': false,
      'cla-operational-plan': false,
      'cla-plan-dated': false,
      'cla-map-duty': true,
      'cla-map-published': false,
    }
    const active = (fields: Record<string, Scalar>) =>
      run(after, '2026-05-21', fields)
        .findings.filter((f) => f.status === 'review_required')
        .map((f) => f.rule)
    expect(active(answers)).toEqual(['cla-operational-plan', 'cla-plan-dated', 'cla-fom-publication'])
    expect(active({ ...answers, 'cla-map-duty': false })).toEqual(['cla-operational-plan', 'cla-plan-dated'])
    expect(active({ ...answers, tenure })).toContain('fop')
    expect(active({ ...answers, tenure }).some((id) => id.startsWith('cla-'))).toBe(false)
  })

  it('asks no FOM, new cutting permit or FOP questions before their provisions commenced', () => {
    for (const date of ['2016-11-16', '2021-03-11', '2023-07-14', '2023-07-15', '2024-03-31']) {
      const pack = selected(date)
      expect(
        pack.rules.map((entry) => entry.id),
        date,
      ).not.toEqual(expect.arrayContaining(['fom', 'fom-review', 'fom-window']))
      for (const id of ['fom', 'fom-review', 'fom-window', 'permit-refusal', 'fop', 'cutting-permit'])
        expect(
          pack.rules.some((entry) => entry.id === id),
          `${date}: ${id}`,
        ).toBe(false)
      expect(pack.rules.some((entry) => entry.id.startsWith('bcts-fom'))).toBe(false)
      for (const id of ['fom-published', 'fom-report', 'fom-review-days', 'fom-years', 'fop-held', 'cutting-permit'])
        expect(
          pack.facts.some((entry) => entry.id === id),
          `${date}: ${id}`,
        ).toBe(false)
      // The linked landscape question remains metadata, but it cannot exclude older FSP duties.
      expect(
        pack.rules
          .flatMap((entry) => entry.scope?.flat() ?? [])
          .some((condition) => condition.fact === 'landscape-area'),
      ).toBe(false)
    }
    const after = selected('2024-07-15')
    expect(after.rules.map((entry) => entry.id)).toEqual(
      expect.arrayContaining(['fom', 'fom-review', 'fom-window', 'fop', 'cutting-permit']),
    )
    expect(
      run(after, '2024-07-15', { tenure, 'landscape-area': 'No', 'fom-published': false }).findings.find(
        (entry) => entry.rule === 'fom',
      )?.status,
    ).toBe('review_required')
  })

  it('replays the BCTS map rules on all covered modern dates', () => {
    for (const date of ['2024-07-15', '2026-01-01', '2026-05-21', '2026-11-17']) {
      const pack = selected(date)
      const results = run(pack, date, {
        tenure: 'BC Timber Sales, under a timber sale licence',
        'landscape-area': 'No',
        'fom-report': false,
        'fom-years': 3.08,
        'bcts-fom-notice': true,
        'bcts-fom-review-days': 30,
        'bcts-fom-after-expiry': false,
      }).findings
      expect(results.find((r) => r.rule === 'fom')?.status, date).toBe('outside_scope')
      expect(results.find((r) => r.rule === 'bcts-fom-review')?.status, date).toBe('condition_not_triggered')
      expect(results.find((r) => r.rule === 'bcts-fom-window')?.status, date).toBe('condition_not_triggered')
    }
  })

  it('uses the former section 21 duty and replacement exception on an older block date', () => {
    const pack = selected('2017-11-16')
    expect(rule(pack, 'fsp-results').provision).toBe('21(1)–(3)')
    expect(rule(pack, 'fsp-results').exceptions?.[0].provision).toBe('21(2), (2.1), (2.2)')
    const answers = {
      tenure,
      fdu: true,
      'fsp-standing': 'It is in its term',
      'fsp-landscape': 'Yes, and the design falls short of it',
    }
    const finding = run(pack, '2017-11-16', answers).findings.find((entry) => entry.rule === 'fsp-results')
    expect(finding?.status).toBe('review_required')
    expect(finding?.provision).toBe('21(1)–(3)')
    expect(rule(pack, 'fsp-results').actions[0].description).not.toContain('20.23')
    expect(pack.facts.find((entry) => entry.id === 'fsp-replacement')?.label).not.toContain('forest operations plan')
    expect(rule(selected('2024-07-15'), 'fsp-results').provision).toBe('20.22(1)–(3), 20.23')
  })

  it('shows an older FDU failure without applying the later permit-application prohibition', () => {
    const pack = selected('2020-01-01')
    const finding = run(pack, '2020-01-01', { tenure, fdu: false }).findings.find((entry) => entry.rule === 'fdu')
    expect(finding?.status).toBe('review_required')
    expect(rule(pack, 'fdu').finding).toContain('Before harvesting timber or constructing roads')
    expect(rule(pack, 'fdu').finding).not.toContain('apply for a cutting')
  })

  it('keeps the community salvage site-plan exception until repeal and starts special purpose areas on commencement', () => {
    const before = selected('2023-07-14')
    const after = selected('2023-07-15')
    expect(rule(before, 'site-plan').exceptions?.find((entry) => entry.id === 'fppr-33-cutblock')?.label).toContain(
      'community salvage licence',
    )
    expect(rule(after, 'site-plan').exceptions?.find((entry) => entry.id === 'fppr-33-cutblock')?.label).not.toContain(
      'community salvage licence',
    )
    expect(before.rules.some((entry) => entry.id === 'spa-licence')).toBe(false)
    expect(before.facts.some((entry) => entry.id === 'spa')).toBe(false)
    const report = run(after, '2023-07-15', { spa: true, 'spa-new-road': true })
    expect(report.findings.filter((entry) => entry.status === 'review_required').map((entry) => entry.rule)).toEqual(
      expect.arrayContaining(['spa-licence', 'spa-road']),
    )
  })

  it('requires a fresh answer to the former-law FSP question while retaining the independently stated design shortfall', () => {
    const current = selected(profile.assessmentDate)
    const review: ReviewCase = {
      selected: [releaseKey(current)],
      date: profile.assessmentDate,
      sets: {
        [releaseKey(current)]: {
          format: 'pgmaps-legal-facts/v1',
          pack: current.id,
          version: current.version,
          source: 'Entered review',
          facts: [
            { id: 'tenure', value: tenure },
            { id: 'fdu', value: true },
            { id: 'fsp-standing', value: 'It is in its term' },
            { id: 'fsp-landscape', value: 'Yes, and the design falls short of it' },
            { id: 'fsp-replacement', value: true },
          ],
        },
      },
    }
    const moved = changeReviewDate(review, '2017-11-16', profile.blockReleases, library)
    const historical = selected('2017-11-16')
    const facts = moved.sets[releaseKey(historical)].facts
    expect(facts.map((entry) => entry.id)).toEqual(['fdu', 'fsp-landscape'])
    expect(moved.sets[releaseKey(current)]).toEqual(review.sets[releaseKey(current)])
  })

  it('keeps the independent 60 ha cutblock finding assessable on an older block date', () => {
    const date = '2017-11-16'
    const pack = selected(date, 'bc.fppr')
    const result = run(pack, date, { applicable: true, holder: true, minor: false, region: 'Omineca', nar: 75 })
    expect(result.findings.find((entry) => entry.rule === 'limit-60')?.status).toBe('review_required')
    expect(selected(date).version).toBe('1.4.20140530')
  })

  it('does not treat an unqualified replacement answer as clearing a plan preserved by section 20.23', () => {
    const current = selected(profile.assessmentDate)
    const review: ReviewCase = {
      selected: [releaseKey(current)],
      date: profile.assessmentDate,
      sets: {
        [releaseKey(current)]: {
          format: 'pgmaps-legal-facts/v1',
          pack: current.id,
          version: current.version,
          source: 'Entered review',
          facts: [{ id: 'fsp-replacement', value: true }],
          claims: [{ rule: 'fsp-results', exception: 'replaced' }],
        },
      },
    }
    const moved = changeReviewDate(review, '2024-07-15', profile.blockReleases, library)
    const historical = selected('2024-07-15')
    expect(moved.sets[releaseKey(historical)].facts).toEqual([])
    expect(moved.sets[releaseKey(historical)].claims).toBeUndefined()
    const replacement = rule(historical, 'fsp-results').exceptions?.find((entry) => entry.id === 'replaced')
    expect(replacement?.provision).toBe('20.22(4), 20.23')
    expect(replacement?.evidence).toEqual(
      expect.arrayContaining([
        'The applicable plan at that date and why §20.23 does not preserve the earlier provision for these activities',
      ]),
    )
    expect(rule(historical, 'fsp-results').actions[0].description).toContain(
      'A later amendment or replacement alone does not displace',
    )
  })

  it('asks the former licence and agreement types and applies their earlier FSP duties', () => {
    const before = selected('2023-07-14')
    const after = selected('2023-07-15')
    const later = selected('2024-07-15')
    for (const value of ['A community salvage licence', 'A pulpwood agreement']) {
      expect(before.facts.find((entry) => entry.id === 'tenure')?.choices).toContain(value)
      expect(
        run(before, '2023-07-14', { tenure: value, fdu: false }).findings.find((entry) => entry.rule === 'fdu')?.status,
      ).toBe('review_required')
    }
    expect(after.facts.find((entry) => entry.id === 'tenure')?.choices).toContain('A pulpwood agreement')
    expect(after.facts.find((entry) => entry.id === 'tenure')?.choices).not.toContain('A community salvage licence')
    expect(later.facts.find((entry) => entry.id === 'tenure')?.choices).not.toContain('A pulpwood agreement')
    // The historical answer types are not inferred from the current catch-all choice.
    const current = selected(profile.assessmentDate)
    const review: ReviewCase = {
      selected: [releaseKey(current)],
      date: profile.assessmentDate,
      sets: {
        [releaseKey(current)]: {
          format: 'pgmaps-legal-facts/v1',
          pack: current.id,
          version: current.version,
          source: 'Entered review',
          facts: [{ id: 'tenure', value: 'Another licence or permit' }],
        },
      },
    }
    const moved = changeReviewDate(review, '2023-07-14', profile.blockReleases, library)
    expect(moved.sets[releaseKey(before)].facts).toEqual([])
  })
})

describe('dated FPPR practice releases', () => {
  it('selects each dated release only on its confirmed dates', () => {
    for (const date of ['2018-06-25', '2018-12-09']) {
      expect(selected(date, 'bc.fppr').version).toBe('1.3.20180625')
      expect(selected(date, 'bc.land-status').version).toBe('1.1.20180625')
      expect(selected(date, 'bc.fppr-crossings', profile.crossingReleases).version).toBe('1.0.20180625')
    }
    expect(selected('2017-12-31', 'bc.fppr').version).toBe('1.3.2014063001')
    for (const date of ['2018-01-01', '2018-06-24']) expect(selected(date, 'bc.fppr').version).toBe('1.3.20180101')
    expect(selected('2018-06-24', 'bc.land-status').version).toBe('1.1.20170307')
    expect(selected('2018-06-24', 'bc.fppr-crossings', profile.crossingReleases).version).toBe('1.0.20160229')
    expect(selected('2018-12-10', 'bc.fppr-crossings', profile.crossingReleases).version).toBe('1.0.20181210')
    for (const date of ['2018-12-10', '2018-12-30']) {
      expect(selected(date, 'bc.fppr').version).toBe('1.3.20181210')
      expect(selected(date, 'bc.land-status').version).toBe('1.1.20181210')
    }
    expect(selected('2018-12-31', 'bc.fppr').version).toBe('1.3.20181231')
    expect(selected('2019-03-31', 'bc.land-status').version).toBe('1.1.20181210')
    expect(selected('2019-04-01', 'bc.land-status').version).toBe('1.1.20190401')
  })

  it('uses at least 20% and 10% for the printed §52(1) table', () => {
    const standing = (date: string, riparianClass: string, pct: number) =>
      run(selected(date, 'bc.fppr'), date, {
        applicable: true,
        'minor-rmz': true,
        'riparian-class': riparianClass,
        'basal-pct': pct,
      }).findings.find((finding) => finding.rule === 'basal-retention')?.status
    for (const date of ['2014-06-30', '2017-12-31', '2018-01-01', '2018-06-24', '2018-06-25', '2018-12-10'])
      for (const [riparian, min] of [
        ['S2', 20],
        ['S4', 10],
        ['W1', 10],
        ['L1-A', 10],
      ] as const) {
        expect(standing(date, riparian, min - 0.1)).toBe('review_required')
        expect(standing(date, riparian, min)).toBe('condition_not_triggered')
        expect(standing(date, riparian, min + 0.1)).toBe('condition_not_triggered')
      }
  })
})
