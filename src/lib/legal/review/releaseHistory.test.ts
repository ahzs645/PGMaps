import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import profile from '../../../../packages/legal-rules/forestry-profile.json'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { parsePack, releaseKey, type Pack } from '../../../../packages/legal-rules/src/contract'
import { dateStanding, releaseWindow } from '../../../../packages/legal-rules/src/releaseWindow'
import type { ReviewCase } from './reviewCase'
import { instrumentOf } from './caseEdits'
import { assumptionLine, dateGaps, lawAssumptions } from './questions'
import {
  carryAnswers,
  changeReviewDate,
  currentReleases,
  dateCoverage,
  dateCoverageText,
  moveToRelease,
  overlappingWindows,
  PROFILE_RELEASES,
  releaseLines,
  releaseOn,
  releasesOn,
} from './releaseHistory'

const dir = new URL('../../../../packages/legal-rules/packs/', import.meta.url)
const library: Pack[] = readdirSync(dir)
  .filter((n) => n.endsWith('.json'))
  .map((n) => parsePack(JSON.parse(readFileSync(new URL(n, dir), 'utf8'))))
const byKey = (key: string) => library.find((p) => releaseKey(p) === key)!

describe('the profile’s release history', () => {
  it('ships every release it lists, one line per instrument, the current release first', () => {
    for (const key of PROFILE_RELEASES) expect(byKey(key), key).toBeDefined()
    for (const line of releaseLines(PROFILE_RELEASES)) {
      const [current, ...older] = line.keys.map(byKey)
      for (const p of older) expect(p.coverage.through < current.coverage.from, releaseKey(p)).toBe(true)
    }
  })

  it('lists no two releases of an instrument whose windows overlap', () => {
    expect(overlappingWindows(PROFILE_RELEASES, library)).toEqual([])
  })

  it('reads an older profile, one release per instrument, as before', () => {
    const old = ['bc.fppr@1.3.0', 'bc.land-status@1.1.0']
    expect(currentReleases(old)).toEqual(old)
    expect(releasesOn('2019-01-01', old, library)).toEqual(old)
  })

  it('starts a new case on the current releases only', () => {
    const selected = currentReleases(profile.blockReleases)
    expect(new Set(selected.map(instrumentOf)).size).toBe(selected.length)
    expect(selected).toContain('bc.fppr@1.5.0')
    expect(selected).not.toContain('bc.fppr@1.3.2014063001')
  })
})

describe('choosing a release by the review date', () => {
  it('picks the release whose window holds the date', () => {
    const on = releasesOn('2016-11-16', profile.blockReleases, library)
    expect(on).toContain('bc.fppr@1.3.2014063001')
    expect(on).toContain('bc.land-status@1.1.20160229')
    for (const key of on) {
      const p = byKey(key)
      // A release whose window misses the date is only ever the current one, kept to report the gap.
      if (p.coverage.from > '2016-11-16' || p.coverage.through < '2016-11-16')
        expect(currentReleases(profile.blockReleases)).toContain(key)
    }
  })

  const nextDay = (date: string, delta: number) =>
    new Date(Date.parse(date) + delta * 86_400_000).toISOString().slice(0, 10)
  const boundaries = (['blockReleases', 'crossingReleases', 'releases'] as const).flatMap((scope) =>
    releaseLines(profile[scope]).flatMap((line) => {
      const versions = line.keys.map(byKey).sort((a, b) => a.coverage.from.localeCompare(b.coverage.from))
      return versions.map((pack, i) => ({ scope, line, pack, previous: versions[i - 1], next: versions[i + 1] }))
    }),
  )

  it.each(boundaries)(
    'checks both edges of $scope $pack.id@$pack.version and neighboring days',
    ({ line, pack, previous, next }) => {
      const { from, through } = pack.coverage
      expect(releaseOn(from, line, library)).toBe(releaseKey(pack))
      expect(releaseOn(through, line, library)).toBe(releaseKey(pack))
      const preceding = nextDay(from, -1)
      const following = nextDay(through, 1)
      expect(releaseOn(preceding, line, library)).toBe(
        previous?.coverage.through === preceding ? releaseKey(previous) : line.keys[0],
      )
      expect(releaseOn(following, line, library)).toBe(
        next?.coverage.from === following ? releaseKey(next) : line.keys[0],
      )
    },
  )

  it('assesses permit and FOP rules past their last check only as a stated assumption', () => {
    const selected = currentReleases(profile.blockReleases)
    const sample = selected.filter((key) => ['bc.forest-permits', 'bc.forest-operations'].includes(instrumentOf(key)))
    const packs = sample.map(byKey)
    expect(packs).toHaveLength(2)
    for (const pack of packs) {
      const date = nextDay(releaseWindow(pack).through, 1)
      const report = assess(date, [pack], [])
      const since = releaseWindow(pack).through
      expect(dateGaps(date, report.releases)).toEqual([])
      expect(report.releases[0].findings.length).toBeGreaterThan(0)
      expect(report.releases[0].findings.some((f) => f.status === 'outside_source_window')).toBe(false)
      // The record carries the assumption, and the day before it carries none.
      expect(report.releases[0]).toMatchObject({ assumedCurrent: { since } })
      expect(assess(since, [pack], []).releases[0]).not.toHaveProperty('assumedCurrent')
      expect(assumptionLine(lawAssumptions(date, [pack]))).toContain(`last checked: ${pack.title}, ${since}.`)
      expect(lawAssumptions(since, [pack])).toEqual([])
    }
  })

  it('keeps a date no stored text covers outside every window, never moved to another release', () => {
    // The 1999 Code regime remains outside all FRPA practice releases.
    const on = releasesOn('1999-06-15', profile.blockReleases, library)
    expect(on).toContain('bc.fppr@1.5.0')
    const report = assess(
      '1999-06-15',
      on.map(byKey),
      on.map((k) => ({
        format: 'pgmaps-legal-facts/v1' as const,
        pack: byKey(k).id,
        version: byKey(k).version,
        source: 't',
        facts: [],
      })),
    )
    expect(dateGaps('1999-06-15', report.releases).map((g) => releaseKey(g.pack))).toContain('bc.fppr@1.5.0')
  })

  it('leaves a forest operations plan rule out of a date before the regime existed', () => {
    const p = byKey(
      releasesOn('2019-06-01', profile.blockReleases, library).find((k) => k.startsWith('bc.forest-operations@'))!,
    )
    expect(p.rules).toEqual([])
    expect(p.coverage.from <= '2019-06-01' && '2019-06-01' <= p.coverage.through).toBe(true)
  })
})

describe('changing the date of a case', () => {
  const start: ReviewCase = {
    selected: currentReleases(profile.blockReleases),
    date: profile.assessmentDate,
    sets: {
      'bc.fppr@1.5.0': {
        format: 'pgmaps-legal-facts/v1',
        pack: 'bc.fppr',
        version: '1.5.0',
        source: 'Entered in the block planner',
        facts: [
          { id: 'applicable', value: true, evidence: 'Entered' },
          { id: 'nar', value: 75, evidence: 'Measured' },
        ],
      },
    },
  }

  it('moves each listed instrument to the release for the date and carries the answers it asks the same way', () => {
    const moved = changeReviewDate(start, '2016-11-16', profile.blockReleases, library)
    expect(moved.date).toBe('2016-11-16')
    expect(moved.selected).toContain('bc.fppr@1.3.2014063001')
    expect(moved.selected).not.toContain('bc.fppr@1.5.0')
    expect(moved.sets['bc.fppr@1.3.2014063001'].facts).toEqual(start.sets['bc.fppr@1.5.0'].facts)
    // The answers stay where they were given, so going back finds them.
    expect(moved.sets['bc.fppr@1.5.0']).toEqual(start.sets['bc.fppr@1.5.0'])
    const back = changeReviewDate(moved, profile.assessmentDate, profile.blockReleases, library)
    expect(back.selected).toContain('bc.fppr@1.5.0')
  })

  it('keeps a release the reviewer chose that the profile does not list', () => {
    const chosen = { ...start, selected: [...start.selected.filter((k) => !k.startsWith('bc.fppr@')), 'bc.fppr@1.2.0'] }
    expect(changeReviewDate(chosen, '2016-11-16', profile.blockReleases, library).selected).toContain('bc.fppr@1.2.0')
  })

  it('does not carry an answer to a question with changed wording or linkage, even with the same answer type', () => {
    const from = byKey('bc.fppr@1.5.0')
    for (const field of ['label', 'sameAs'] as const) {
      const to = structuredClone(byKey('bc.fppr@1.3.2014063001'))
      const question = to.facts.find((f) => f.id === 'applicable')!
      if (field === 'label') question.label = 'Does the earlier definition make the regulation applicable here?'
      else question.sameAs = 'bc.land-status:woodlot-holder'
      const carried = carryAnswers(start, from, to)
      expect(carried.sets[releaseKey(to)].facts).toEqual([{ id: 'nar', value: 75, evidence: 'Measured' }])
      expect(carried.sets[releaseKey(from)]).toEqual(start.sets[releaseKey(from)])
    }
  })

  it('keeps an explicit historical answer and every current answer through a date round trip', () => {
    const old = structuredClone(byKey('bc.fppr@1.3.2014063001'))
    old.facts.find((f) => f.id === 'applicable')!.label =
      'Was this person an agreement holder under the earlier definition?'
    const oldKey = releaseKey(old)
    const prior: ReviewCase = {
      ...start,
      sets: {
        ...start.sets,
        [oldKey]: {
          format: 'pgmaps-legal-facts/v1',
          pack: old.id,
          version: old.version,
          source: 'Earlier review',
          facts: [{ id: 'applicable', value: false, evidence: 'Earlier title and licence checked' }],
        },
      },
    }
    const versions = library.map((p) => (releaseKey(p) === oldKey ? old : p))
    const moved = changeReviewDate(prior, '2016-11-16', profile.blockReleases, versions)
    expect(moved.sets[oldKey].facts).toEqual([
      { id: 'applicable', value: false, evidence: 'Earlier title and licence checked' },
      { id: 'nar', value: 75, evidence: 'Measured' },
    ])
    const back = changeReviewDate(moved, profile.assessmentDate, profile.blockReleases, versions)
    expect(back.sets['bc.fppr@1.5.0']).toEqual(start.sets['bc.fppr@1.5.0'])
    expect(back.sets[oldKey]).toEqual(moved.sets[oldKey])
  })

  it('carries no claim to a rule or exception the other release lacks', () => {
    const from = byKey('bc.fppr@1.5.0')
    const to = byKey('bc.fppr@1.3.2014063001')
    const claimed: ReviewCase = {
      ...start,
      sets: {
        'bc.fppr@1.5.0': {
          ...start.sets['bc.fppr@1.5.0'],
          claims: [
            { rule: 'limit-60', exception: 'fop-exemption' },
            { rule: 'adjacency', exception: from.rules.find((r) => r.id === 'adjacency')!.exceptions![0].id },
          ],
        },
      },
    }
    const carried = carryAnswers(claimed, from, to).sets[releaseKey(to)].claims ?? []
    expect(carried.map((c) => c.exception)).not.toContain('fop-exemption')
    for (const c of carried)
      expect(to.rules.find((r) => r.id === c.rule)?.exceptions?.some((x) => x.id === c.exception)).toBe(true)
  })

  it('carries only unchanged exception terms and leaves existing historical claims untouched', () => {
    const from = byKey('bc.fppr@1.5.0')
    const to = byKey('bc.fppr@1.3.2014063001')
    const claim = { rule: 'adjacency', exception: 'fsp-result', rationale: 'The approved plan result' }
    const claimed: ReviewCase = {
      ...start,
      sets: { ...start.sets, [releaseKey(from)]: { ...start.sets[releaseKey(from)], claims: [claim] } },
    }
    expect(carryAnswers(claimed, from, to).sets[releaseKey(to)].claims).toEqual([claim])
    const checked = {
      ...claimed,
      sets: {
        ...claimed.sets,
        [releaseKey(from)]: { ...claimed.sets[releaseKey(from)], claims: [{ ...claim, reviewedFor: claimed.date }] },
      },
    }
    expect(carryAnswers(checked, from, to).sets[releaseKey(to)].claims).toEqual([claim])
    expect(checked.sets[releaseKey(from)].claims).toEqual([{ ...claim, reviewedFor: checked.date }])
    for (const field of ['label', 'provision', 'kind', 'decidedBy', 'scope', 'parameter'] as const) {
      const changed = structuredClone(to)
      const rule = changed.rules.find((r) => r.id === claim.rule)!
      const exception = rule.exceptions!.find((e) => e.id === claim.exception)!
      if (field === 'kind') exception.kind = 'by-law'
      else if (field === 'scope') rule.scope = [[{ fact: 'applicable', op: 'eq', value: false }]]
      else if (field === 'parameter') changed.parameters.find((p) => p.id === 'limit-60')!.value = 50
      else exception[field] = 'Different historical terms'
      const carried = carryAnswers(claimed, from, changed)
      expect(carried.sets[releaseKey(changed)].claims, field).toBeUndefined()
      expect(carried.sets[releaseKey(from)].claims).toEqual([claim])
      const earlierClaim = { ...claim, rationale: 'Already reviewed against the earlier text' }
      const withEarlier = {
        ...claimed,
        sets: {
          ...claimed.sets,
          [releaseKey(changed)]: { ...carried.sets[releaseKey(changed)], claims: [earlierClaim] },
        },
      }
      expect(carryAnswers(withEarlier, from, changed).sets[releaseKey(changed)].claims).toEqual([earlierClaim])
    }
  })
})

describe('what the library holds round a date', () => {
  const block = profile.blockReleases
  const chosenOn = (date: string, instrument: string) =>
    releasesOn(date, block, library).find((k) => instrumentOf(k) === instrument)

  it('says the release in use holds the date', () => {
    const key = chosenOn('2016-11-16', 'bc.fppr')
    expect(dateCoverage('2016-11-16', 'bc.fppr', key, block, library)).toEqual({ kind: 'covered', pack: byKey(key!) })
  })

  it('names the earliest stored text for a date before every release', () => {
    const date = '2003-06-01'
    const coverage = dateCoverage(date, 'bc.fppr', chosenOn(date, 'bc.fppr'), block, library)
    const earliest = releaseLines(block)
      .find((l) => l.instrument === 'bc.fppr')!
      .keys.map((k) => releaseWindow(byKey(k)).from)
      .sort()[0]
    expect(coverage).toEqual({ kind: 'before', earliest })
    expect(dateCoverageText(coverage, date)).toContain(`the earliest starts ${earliest}`)
  })

  it('offers the listed release that holds the date when the case uses another', () => {
    const date = '2016-11-16'
    const current = releaseLines(block).find((l) => l.instrument === 'bc.fppr')!.keys[0]
    const coverage = dateCoverage(date, 'bc.fppr', current, block, library)
    expect(coverage.kind).toBe('other')
    if (coverage.kind !== 'other') return
    expect(releaseKey(coverage.holds)).toBe(chosenOn(date, 'bc.fppr'))
    // Moving there carries the answers asked the same way, and leaves the old set where it was.
    const review: ReviewCase = {
      selected: [current],
      date,
      sets: {
        [current]: {
          format: 'pgmaps-legal-facts/v1',
          pack: 'bc.fppr',
          version: byKey(current).version,
          source: 'test',
          facts: [{ id: 'applicable', value: true, evidence: 'test' }],
        },
      },
    }
    const moved = moveToRelease(review, coverage.holds, library)
    expect(moved.selected).toEqual([releaseKey(coverage.holds)])
    expect(moved.sets[releaseKey(coverage.holds)].facts.map((f) => f.id)).toContain('applicable')
    expect(moved.sets[current]).toBe(review.sets[current])
  })

  it('says a date after every window rests on an assumption, never that a release holds it', () => {
    const date = '2031-01-01'
    const chosen = chosenOn(date, 'bc.fppr')
    const coverage = dateCoverage(date, 'bc.fppr', chosen, block, library)
    const text = dateCoverageText(coverage, date)
    expect(text).toContain(`last checked on ${releaseWindow(byKey(chosen!)).through} and is assumed unchanged since`)
    expect(text).not.toContain('holds')
  })

  it('never assumes a dated or superseded release forward', () => {
    for (const p of library) {
      if (currentReleases(PROFILE_RELEASES).includes(releaseKey(p)) || p.id === 'bc.crown-grazing') continue
      expect(dateStanding(p, '2031-01-01'), releaseKey(p)).toBe('after')
    }
  })

  it('reads an instrument the case does not use as unused', () => {
    expect(dateCoverage('2020-01-01', 'bc.fppr', undefined, block, library)).toEqual({ kind: 'unused' })
  })
})
