import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import profile from '../../../../packages/legal-rules/forestry-profile.json'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { parsePack, releaseKey, type Pack } from '../../../../packages/legal-rules/src/contract'
import type { ReviewCase } from '../plan'
import { instrumentOf } from './caseEdits'
import { dateGaps } from './questions'
import {
  carryAnswers,
  changeReviewDate,
  currentReleases,
  overlappingWindows,
  PROFILE_RELEASES,
  releaseLines,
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
    expect(selected).toContain('bc.fppr@1.3.0')
    expect(selected).not.toContain('bc.fppr@1.3.20140630')
  })
})

describe('choosing a release by the review date', () => {
  it('picks the release whose window holds the date', () => {
    const on = releasesOn('2016-11-16', profile.blockReleases, library)
    expect(on).toContain('bc.fppr@1.3.20140630')
    expect(on).toContain('bc.land-status@1.1.20160229')
    for (const key of on) {
      const p = byKey(key)
      // A release whose window misses the date is only ever the current one, kept to report the gap.
      if (p.coverage.from > '2016-11-16' || p.coverage.through < '2016-11-16')
        expect(currentReleases(profile.blockReleases)).toContain(key)
    }
  })

  it('keeps a date no stored text covers outside every window, never moved to another release', () => {
    // The FPPR's riparian table changed between the 2017 and 2018 consolidations on a date the
    // point-in-time record does not give: no release of the FPPR pack covers 2018.
    const on = releasesOn('2018-08-02', profile.blockReleases, library)
    expect(on).toContain('bc.fppr@1.3.0')
    const report = assess(
      '2018-08-02',
      on.map(byKey),
      on.map((k) => ({
        format: 'pgmaps-legal-facts/v1' as const,
        pack: byKey(k).id,
        version: byKey(k).version,
        source: 't',
        facts: [],
      })),
    )
    expect(dateGaps('2018-08-02', report.releases).map((g) => releaseKey(g.pack))).toContain('bc.fppr@1.3.0')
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
      'bc.fppr@1.3.0': {
        format: 'pgmaps-legal-facts/v1',
        pack: 'bc.fppr',
        version: '1.3.0',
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
    expect(moved.selected).toContain('bc.fppr@1.3.20140630')
    expect(moved.selected).not.toContain('bc.fppr@1.3.0')
    expect(moved.sets['bc.fppr@1.3.20140630'].facts).toEqual(start.sets['bc.fppr@1.3.0'].facts)
    // The answers stay where they were given, so going back finds them.
    expect(moved.sets['bc.fppr@1.3.0']).toEqual(start.sets['bc.fppr@1.3.0'])
    const back = changeReviewDate(moved, profile.assessmentDate, profile.blockReleases, library)
    expect(back.selected).toContain('bc.fppr@1.3.0')
  })

  it('keeps a release the reviewer chose that the profile does not list', () => {
    const chosen = { ...start, selected: [...start.selected.filter((k) => !k.startsWith('bc.fppr@')), 'bc.fppr@1.2.0'] }
    expect(changeReviewDate(chosen, '2016-11-16', profile.blockReleases, library).selected).toContain('bc.fppr@1.2.0')
  })

  it('carries no claim to a rule or exception the other release lacks', () => {
    const from = byKey('bc.fppr@1.3.0')
    const to = byKey('bc.fppr@1.3.20140630')
    const claimed: ReviewCase = {
      ...start,
      sets: {
        'bc.fppr@1.3.0': {
          ...start.sets['bc.fppr@1.3.0'],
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
})
