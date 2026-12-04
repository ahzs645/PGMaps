import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { rerunDatedBacktest } from '../../../scripts/legal-rules/backtest-dates'
import { parsePack, releaseKey } from '../../../packages/legal-rules/src/contract'

const dir = new URL('../../../packages/legal-rules/packs/', import.meta.url)
const library = readdirSync(dir)
  .filter((n) => n.endsWith('.json'))
  .map((n) => parsePack(JSON.parse(readFileSync(new URL(n, dir), 'utf8'))))
const fppr = library.find((p) => p.id === 'bc.fppr' && p.version === '1.4.0')!
const synthetic = () => ({
  format: 'pgmaps-dated-backtest/v1',
  cases: [
    {
      caseNumber: 1,
      dates: { permit: '1999-06-01', harvest: '2016-11-16' },
      passes: {
        record: {
          block: {
            selected: [releaseKey(fppr)],
            date: '2026-11-17',
            sets: {
              [releaseKey(fppr)]: {
                format: 'pgmaps-legal-facts/v1',
                pack: fppr.id,
                version: fppr.version,
                source: 'Synthetic regression, not a harvested block',
                facts: [
                  { id: 'applicable', value: true },
                  { id: 'holder', value: true },
                  { id: 'minor', value: false },
                  { id: 'region', value: 'Omineca' },
                  { id: 'nar', value: 75, evidence: 'Invented net area for testing' },
                ],
              },
            },
          },
        },
      },
    },
  ],
})

describe('replaying externally held block cases on their recorded dates', () => {
  it('uses the planner’s dated release and keeps an earlier unsupported date unassessed', () => {
    const input = synthetic()
    const before = JSON.stringify(input)
    const result = rerunDatedBacktest(input, library)
    expect(result.recordedDateCount).toBe(2)
    expect(result.missingDates).toEqual([])
    expect(result.rows.every((row) => row.baselineDate === '2026-11-17')).toBe(true)
    const permit = result.rows.find((r) => r.dateKind === 'permit')!.releases[0]
    expect(permit.covered).toBe(false)
    expect(permit.findings.find((f) => f.rule === 'limit-60')?.status).toBe('outside_source_window')
    const harvest = result.rows.find((r) => r.dateKind === 'harvest')!.releases[0]
    expect(harvest.release).toBe('bc.fppr@1.3.2014063001')
    expect(harvest.baselineRelease).toBe(releaseKey(fppr))
    expect(harvest.answeredFacts).toBe(5)
    expect(harvest.findings.find((f) => f.rule === 'limit-60')?.status).toBe('review_required')
    expect(JSON.stringify(input)).toBe(before)
    expect(JSON.stringify(result)).not.toContain('Invented net area for testing')
  })

  it('reports a future decision becoming pending separately from an unchanged raised finding', () => {
    const pack = parsePack({
      format: 'pgmaps-legal-pack/v1',
      id: 'test.dated-backtest',
      version: '1.0.0',
      title: 'Synthetic decision test',
      description: 'Invented rule and approval for the dated replay regression',
      coverage: { from: '2020-01-01', through: '2030-01-01' },
      sources: [{ id: 'law', title: 'Synthetic law', url: 'https://example.com/law', asOf: '2026-01-01' }],
      facts: [{ id: 'trigger', label: 'Synthetic trigger?', type: 'boolean' }],
      parameters: [],
      rules: [
        {
          id: 'raised',
          title: 'Synthetic rule',
          source: 'law',
          provision: '1',
          when: [[{ fact: 'trigger', op: 'eq', value: true }]],
          exceptions: [
            {
              id: 'approval',
              label: 'Synthetic approval',
              source: 'law',
              provision: '2',
              kind: 'decision',
              decidedBy: 'Minister',
            },
          ],
          finding: 'Synthetic finding',
          actions: [],
        },
      ],
    })
    const key = releaseKey(pack)
    const result = rerunDatedBacktest(
      {
        format: 'pgmaps-dated-backtest/v1',
        cases: [
          {
            caseNumber: 1,
            dates: { permit: '2025-06-01', harvest: '2026-02-01' },
            passes: {
              record: {
                block: {
                  selected: [key],
                  date: '2026-06-01',
                  sets: {
                    [key]: {
                      format: 'pgmaps-legal-facts/v1',
                      pack: pack.id,
                      version: pack.version,
                      source: 'Synthetic evidence',
                      facts: [{ id: 'trigger', value: true }],
                      claims: [
                        {
                          rule: 'raised',
                          exception: 'approval',
                          decision: { by: 'Synthetic decision office', date: '2026-02-01' },
                        },
                      ],
                    },
                  },
                },
              },
            },
          },
        ],
      },
      [pack],
    )
    const permit = result.rows.find((row) => row.dateKind === 'permit')!.releases[0]
    expect(permit.findings).toEqual([
      { rule: 'raised', status: 'review_required', exception: { id: 'approval', standing: 'pending' } },
    ])
    expect(permit.changes).toEqual([])
    expect(permit.exceptionChanges).toEqual([
      {
        rule: 'raised',
        from: { id: 'approval', standing: 'decided' },
        to: { id: 'approval', standing: 'pending' },
      },
    ])
    const harvest = result.rows.find((row) => row.dateKind === 'harvest')!.releases[0]
    expect(harvest.findings[0].exception?.standing).toBe('decided')
    expect(harvest.changes).toEqual([])
    expect(harvest.exceptionChanges).toEqual([])
    expect(JSON.stringify(result)).not.toContain('Synthetic decision office')
  })

  it('reports an absent permit date without inventing one, and keeps both passes separate', () => {
    const input = synthetic()
    const record = input.cases[0]
    const changed = {
      ...input,
      cases: [
        {
          ...record,
          dates: { harvest: record.dates.harvest },
          passes: { record: record.passes.record, reviewer: record.passes.record },
        },
      ],
    }
    const result = rerunDatedBacktest(changed, library)
    expect(result.recordedDateCount).toBe(1)
    expect(result.missingDates).toEqual([{ caseNumber: 1, dateKind: 'permit' }])
    expect(result.rows.map((r) => r.pass)).toEqual(['record', 'reviewer'])
  })

  it('reports block and crossing coverage separately for each evidence pass', () => {
    const input = synthetic()
    const { block } = input.cases[0].passes.record
    const changed = {
      ...input,
      cases: [{ ...input.cases[0], passes: { record: { block, crossings: [block, block] }, reviewer: { block } } }],
    }
    const result = rerunDatedBacktest(changed, library)
    expect(result.passCoverage).toEqual({
      record: { cases: 1, blockDates: 2, crossingDates: 4 },
      reviewer: { cases: 1, blockDates: 2, crossingDates: 0 },
    })
    expect(result.rows.filter((row) => row.kind === 'crossing').map((row) => row.ordinal)).toEqual([1, 2, 1, 2])
    expect(() => rerunDatedBacktest(changed, library, { expectOriginalCounts: true })).toThrow(
      /original back-test counts/,
    )
  })

  it('requires the original matrix shape in both passes, not just the right total row count', () => {
    const input = synthetic()
    const { block } = input.cases[0].passes.record
    const complete = {
      ...input,
      cases: Array.from({ length: 22 }, (_, i) => {
        const dates = i === 11 ? { harvest: '2016-11-16' } : { permit: '2016-11-16', harvest: '2016-12-01' }
        const crossings = i === 0 ? [block, block, block] : i < 22 && i !== 11 ? [block] : []
        return { caseNumber: i + 1, dates, passes: { record: { block, crossings }, reviewer: { block, crossings } } }
      }),
    }
    const result = rerunDatedBacktest(complete, library, { expectOriginalCounts: true })
    expect(result.checkedOriginalCounts).toBe(true)
    expect(result.rows).toHaveLength(2 * (43 + 46))
    expect(result.missingDates).toEqual([{ caseNumber: 12, dateKind: 'permit' }])
    // Keep aggregate totals the same while putting two encounters into the wrong case/pass.
    complete.cases[0].passes.reviewer.crossings = [block, block]
    complete.cases[1].passes.reviewer.crossings = [block, block]
    expect(() => rerunDatedBacktest(complete, library, { expectOriginalCounts: true })).toThrow(
      /original back-test counts/,
    )
  })

  it('retains the original baseline releases and reselects supported dates in original-profile mode', () => {
    const input = synthetic()
    const { block } = input.cases[0].passes.record
    const former = [
      'bc.forest-permits@1.3.0',
      'bc.omineca.old-growth@1.2.0',
      'bc.mackenzie.biodiversity@1.1.0',
      'bc.block-crossings@1.0.0',
      'bc.fppr@1.3.0',
    ]
    block.selected = former
    block.sets = Object.fromEntries(
      [
        [
          former[0],
          [
            { id: 'fdu', value: true },
            { id: 'fsp-standing', value: 'It is in its term' },
          ],
        ],
        [
          former[1],
          [
            { id: 'cofa', value: true },
            { id: 'cofa-summary', value: false },
          ],
        ],
      ].map(([key, facts]) => {
        const pack = library.find((p) => releaseKey(p) === key)!
        return [
          key,
          {
            format: 'pgmaps-legal-facts/v1',
            pack: pack.id,
            version: pack.version,
            source: 'An invented historical review',
            facts,
          },
        ]
      }),
    ) as typeof block.sets
    const before = JSON.stringify(input)
    const normal = rerunDatedBacktest(input, library)
    expect(normal.rows[1].releases.map((r) => r.release)).toEqual(block.selected)
    const result = rerunDatedBacktest(input, library, { useOriginalProfile: true })
    expect(result.usedOriginalProfile).toBe(true)
    const permit = result.rows.find((r) => r.dateKind === 'permit')!
    expect(permit.releases.filter((r) => former.includes(r.baselineRelease!)).every((r) => !r.covered)).toBe(true)
    const harvest = result.rows.find((r) => r.dateKind === 'harvest')!
    for (const [index, key] of [
      'bc.forest-permits@1.4.20140530',
      'bc.omineca.old-growth@1.3.20140530',
      'bc.mackenzie.biodiversity@1.2.20101007',
      'bc.block-crossings@1.1.20160907',
      'bc.fppr@1.3.2014063001',
    ].entries()) {
      expect(harvest.releases.find((r) => r.release === key)).toMatchObject({
        baselineRelease: former[index],
        covered: true,
      })
    }
    expect(harvest.releases.find((r) => r.baselineRelease === former[0])?.answeredFacts).toBe(1)
    const oldGrowth = harvest.releases.find((r) => r.baselineRelease === former[1])!
    expect(oldGrowth.changes).toContainEqual({ rule: 'cofa', from: 'review_required', to: 'absent_in_release' })
    expect(JSON.stringify(input)).toBe(before)
  })

  it('keeps a manually selected release even in original-profile mode', () => {
    const input = synthetic()
    input.cases[0].passes.record.block.selected = ['bc.fppr@1.2.0']
    input.cases[0].passes.record.block.sets = {}
    const result = rerunDatedBacktest(input, library, { useOriginalProfile: true })
    expect(result.rows.find((r) => r.dateKind === 'harvest')?.releases[0]).toMatchObject({
      release: 'bc.fppr@1.2.0',
      baselineRelease: 'bc.fppr@1.2.0',
    })
  })

  it('rejects unknown releases and mismatched fact-set keys rather than dropping evidence', () => {
    const unknown = synthetic()
    unknown.cases[0].passes.record.block.selected = ['bc.missing@1.0.0']
    expect(() => rerunDatedBacktest(unknown, library)).toThrow(/unavailable release/)
    const duplicate = synthetic()
    duplicate.cases[0].passes.record.block.selected.push('bc.fppr@1.2.0')
    expect(() => rerunDatedBacktest(duplicate, library)).toThrow(/one release per instrument/)
    const mismatch = synthetic()
    mismatch.cases[0].passes.record.block.sets[releaseKey(fppr)].version = '1.2.0'
    expect(() => rerunDatedBacktest(mismatch, library)).toThrow(/matching stored release/)
  })

  it('fails the CLI without printing identifiers, evidence or private paths from invalid input', () => {
    const directory = mkdtempSync(join(tmpdir(), 'pgmaps-dated-backtest-'))
    try {
      const input = synthetic()
      input.cases[0].passes.record.block.selected = ['synthetic-private-identifier']
      const inputPath = join(directory, 'synthetic-private-path.json')
      const outputPath = join(directory, 'result.json')
      writeFileSync(inputPath, JSON.stringify(input))
      const run = spawnSync(
        process.execPath,
        ['--no-deprecation', '--import', 'tsx', 'scripts/legal-rules/backtest-dates.ts', inputPath, outputPath],
        { cwd: fileURLToPath(new URL('../../../', import.meta.url)), encoding: 'utf8', timeout: 10_000 },
      )
      expect(run.error).toBeUndefined()
      expect(run.status).toBe(1)
      expect(run.stdout).toBe('')
      expect(run.stderr).toBe(
        'Dated back-test failed. Check the external input, installed releases and output path. Private input details were not printed.\n',
      )
      expect(existsSync(outputPath)).toBe(false)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  }, 15_000)
})
