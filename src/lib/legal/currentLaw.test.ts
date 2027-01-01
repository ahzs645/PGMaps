import { ancientForest, scanPacket, scanProof } from '../../../scripts/legal-rules/scan-review'
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parsePack, type Pack } from '../../../packages/legal-rules/src/contract'
import {
  acceptOrders,
  assumedCurrentSchema,
  assumptionOf,
  parseCurrentChecks,
  REPEALED,
  UNSIGNED_SCAN,
  windowOf,
  type CurrentChecks,
  type EndedPart,
} from '../../../packages/legal-rules/src/currentChecks'
import { releaseAssumption, releaseWindow } from '../../../packages/legal-rules/src/releaseWindow'
import { RANGE_RELEASE } from '../../pages/block-planning/review/rangeReview'
import { covers, PROFILE_RELEASES } from './review/releaseHistory'
import {
  refreshPlan,
  currentReleases,
  decideCheck,
  releaseSources,
  WHOLE_SOURCE,
  type SourceReading,
} from './currentLaw'
import type { RuleQuotesFile } from './ruleQuotes'

const root = new URL('../../../packages/legal-rules/', import.meta.url)
const read = (path: string) => JSON.parse(readFileSync(new URL(path, root), 'utf8'))
const packs: Pack[] = readdirSync(new URL('packs/', root))
  .filter((n) => n.endsWith('.json'))
  .map((n) => parsePack(read('packs/' + n)))
const catalogue = read('catalogue/sources.json').sources
const quotes: RuleQuotesFile = read('catalogue/rule-quotes.json')
const assumed = assumedCurrentSchema.parse(read('catalogue/assumed-current.json'))
const record = parseCurrentChecks(read('catalogue/current-checks.json'))

// An invented release resting on one regulation section and one order.
const pack = parsePack({
  format: 'pgmaps-legal-pack/v1',
  id: 'test.release',
  version: '1.0.0',
  title: 'Test release',
  description: 'Invented for the current-law check.',
  coverage: { from: '2026-11-17', through: '2026-11-27' },
  sources: [
    { id: 'reg', title: 'Regulation', url: 'https://example.test/reg', asOf: '2026-11-17' },
    { id: 'order', title: 'Order', url: 'https://example.test/order.pdf', asOf: '2026-11-17' },
    { id: 'letter', title: 'Letter', url: 'https://example.test/letter.pdf', asOf: '2026-11-17' },
  ],
  facts: [{ id: 'a', label: 'A?', type: 'boolean' }],
  parameters: [],
  rules: [
    {
      id: 'r',
      title: 'Rule',
      source: 'reg',
      provision: '14(1)',
      when: [[{ fact: 'a', op: 'eq', value: true }]],
      finding: 'Review it.',
      actions: [],
    },
    {
      id: 'o',
      title: 'Order rule',
      source: 'order',
      provision: 'Objective 1',
      when: [[{ fact: 'a', op: 'eq', value: true }]],
      finding: 'Review it.',
      actions: [],
    },
  ],
})
const testCatalogue = [
  { id: 'test.reg', url: 'https://example.test/reg', kind: 'regulation', civix: {} },
  { id: 'test.order', url: 'https://example.test/order.pdf', kind: 'regional_order' },
  { id: 'test.letter', url: 'https://example.test/letter.pdf', kind: 'guidance' },
]
const noQuotes = { format: 'x', notice: '', rules: {}, releases: {} } as unknown as RuleQuotesFile
const empty: CurrentChecks = { format: 'pgmaps-current-law-checks/v1', about: '', checks: [] }
const regReading = (live = 'aaaaaaaaaaaaaaaa', changes: Record<string, string[]> = {}): SourceReading => ({
  printedCurrentTo: '2026-11-17',
  xmlSha256: 'b'.repeat(64),
  pointInTimeSha256: 'c'.repeat(64),
  sections: {
    '14': { live, stored: 'aaaaaaaaaaaaaaaa' },
    '15': { live: 'dddddddddddddddd', stored: 'eeeeeeeeeeeeeeee' },
  },
  pointInTimeChanges: changes,
})
const orderReading = (sha = 'f'.repeat(64)): SourceReading => ({
  url: 'https://example.test/order.pdf',
  pdfSha256: sha,
  bytes: 1000,
  textLayer: false,
  quotes: 2,
  quotesFound: 0,
  missing: [],
})
const decide = (readings: Record<string, SourceReading>, previous = empty, on = '2026-11-28') =>
  decideCheck({ on, releases: [pack], catalogue: testCatalogue, quotes: noQuotes, readings, previous })

describe('what a current release rests on', () => {
  it('counts complete dependencies once and excludes a missing or mixed source', () => {
    const current = currentReleases(packs, [...PROFILE_RELEASES, RANGE_RELEASE])
    const gaps = current.filter((p) => !covers(p, '2026-12-12'))
    const plan = refreshPlan(gaps, catalogue, quotes)
    expect(new Set(plan.sources.map((s) => s.id)).size).toBe(plan.sources.length)
    for (const row of plan.releases.filter((r) => r.priorityOnly))
      expect(row.required.every((id) => plan.prioritySources.some((v) => v === id))).toBe(true)
    const known = refreshPlan([pack], testCatalogue, noQuotes)
    expect(known.priorityRules).toBe(0)
    expect(known.sources.map((s) => s.id)).toEqual(['test.reg', 'test.order'])
    expect(known.sources[0].sections).toEqual(['14'])
    expect(refreshPlan([pack], [], noQuotes).releases[0].priorityOnly).toBe(false)
  })
  it('reads the cited sections of a statute, the orders whole and policy as context', () => {
    const rests = releaseSources(pack, testCatalogue, noQuotes)
    expect([...rests.statutes]).toEqual([['test.reg', new Set(['14'])]])
    expect([...rests.orders]).toEqual(['test.order'])
    expect([...rests.context]).toEqual(['test.letter'])
    expect(rests.uncatalogued).toEqual([])
  })

  it('takes the profile’s current release of each instrument, never a dated one', () => {
    const current = currentReleases(packs, [...PROFILE_RELEASES, RANGE_RELEASE])
    expect(current.every((p) => !p.historical)).toBe(true)
    expect(current.map((p) => `${p.id}@${p.version}`)).toContain('bc.forest-permits@1.5.0')
    expect(current.map((p) => p.id)).not.toContain(undefined)
    expect(new Set(current.map((p) => p.id)).size).toBe(current.length)
  })
})

describe('a current-law check', () => {
  it('confirms a release whose cited section and order are unchanged, and records only the cited section', () => {
    const check = decide({ 'test.reg': regReading(), 'test.order': orderReading() })
    expect(check.releases['test.release@1.0.0']).toEqual({ confirmed: true })
    expect(check.sources['test.reg']).toMatchObject({ sections: { '14': 'aaaaaaaaaaaaaaaa' } })
    expect(check.context).toEqual(['test.letter'])
    // Section 15 changed, but nothing cites it.
    expect(Object.keys((check.sources['test.reg'] as { sections: object }).sections)).toEqual(['14'])
  })

  it('does not confirm when a cited section prints differently, or a source was not read', () => {
    expect(decide({ 'test.reg': regReading('9999999999999999'), 'test.order': orderReading() }).releases).toEqual({
      'test.release@1.0.0': { confirmed: false, why: ['test.reg s. 14 no longer prints the stored text.'] },
    })
    const unread = decide({ 'test.reg': { error: 'HTTP 503' }, 'test.order': orderReading() })
    expect(unread.releases['test.release@1.0.0']).toEqual({
      confirmed: false,
      why: ['test.reg was not read: HTTP 503.'],
    })
    expect(unread.sources['test.reg']).toEqual({ notRead: 'HTTP 503' })
  })

  it('names the rules resting on a repealed section or part, from the day it was repealed', () => {
    const reading = regReading('9999999999999999', { '2026-11-28': ['14'] })
    const sections = (s: object) => ({
      'test.reg': { ...reading, sections: { '14': { live: '9999999999999999', stored: 'aaaaaaaaaaaaaaaa', ...s } } },
      'test.order': orderReading(),
    })
    const result = (s: object) => decide(sections(s), empty, '2026-12-01').releases['test.release@1.0.0']
    expect(result({ repealed: true })).toEqual({
      confirmed: false,
      why: [`test.reg s. 14 ${REPEALED}`],
      ended: [{ law: 'test.reg', part: 's. 14', on: '2026-11-28', rules: ['r'] }],
    })
    // The rule cites 14(1): repealing it ends the rule, repealing (2) or a paragraph of (1) does not.
    expect(result({ repealedParts: ['(1)'] })).toMatchObject({ ended: [{ part: 's. 14(1)', rules: ['r'] }] })
    for (const part of ['(2)', '(1)(b)', '(10)']) expect(result({ repealedParts: [part] })).not.toHaveProperty('ended')
  })

  it('confirms a scanned order the owner accepts only while its PDF is the same file', () => {
    const scan = (sha?: string) => ({
      'test.reg': regReading(),
      'test.order': { ...orderReading(sha), textLayer: true, quotes: 6, quotesFound: 0 } as SourceReading,
    })
    const first = decide(scan())
    const next = (sha?: string) =>
      decideCheck({
        on: '2026-11-29',
        releases: [pack],
        catalogue: testCatalogue,
        quotes: noQuotes,
        readings: scan(sha),
        previous: { ...empty, checks: [first] },
        acceptedOrders: ['test.order'],
      })
    expect(next().releases['test.release@1.0.0']).toEqual({ confirmed: true })
    expect(next().sources['test.order']).toMatchObject({ accepted: true, quotesFound: 0 })
    expect(next('0'.repeat(64)).releases['test.release@1.0.0'].confirmed).toBe(false)
  })

  it('does not confirm when the point-in-time record lists a change to a cited section since the window ended', () => {
    const later = decide({ 'test.reg': regReading(undefined, { '2026-11-28': ['14'] }), 'test.order': orderReading() })
    expect(later.releases['test.release@1.0.0'].confirmed).toBe(false)
    const unnamed = decide({ 'test.reg': regReading(undefined, { '2026-11-28': ['*'] }), 'test.order': orderReading() })
    expect(unnamed.releases['test.release@1.0.0'].confirmed).toBe(false)
    // A change before the window ended was in the text the release was read from; one to another section is not its.
    const earlier = decide({
      'test.reg': regReading(undefined, { '2026-01-01': ['14'], '2026-11-28': ['15'] }),
      'test.order': orderReading(),
    })
    expect(earlier.releases['test.release@1.0.0']).toEqual({ confirmed: true })
  })

  it('does not confirm an order whose signed PDF is not the file an earlier check read', () => {
    const first = decide({ 'test.reg': regReading(), 'test.order': orderReading() })
    const previous = { ...empty, checks: [first] }
    const next = decide(
      { 'test.reg': regReading(), 'test.order': orderReading('0'.repeat(64)) },
      previous,
      '2026-11-29',
    )
    expect(next.releases['test.release@1.0.0']).toEqual({
      confirmed: false,
      why: ['test.order: the signed PDF is not the file read at the check of 2026-11-28.'],
    })
  })

  it('does not promote insufficient order text just by re-reading a failed receipt’s PDF', () => {
    const reading = { ...orderReading(), textLayer: true, quotes: 6, quotesFound: 0 }
    const readings = { 'test.reg': regReading(), 'test.order': reading }
    const release = 'test.release@1.0.0'
    const first = decide(readings)
    expect(first.releases[release].confirmed).toBe(false)
    const repeated = decide(readings, { ...empty, checks: [first] }, '2026-11-29')
    expect(repeated.releases[release]).toEqual(first.releases[release])
    expect(repeated.releases[release]).toEqual({
      confirmed: false,
      why: ["test.order: the PDF's text prints 0 of its transcription's 6 quotes."],
    })
  })

  it('checks nothing for a release already covering the day', () => {
    expect(decide({}, empty, '2026-11-27').releases).toEqual({})
  })
})

describe('the window a check gives', () => {
  const confirmed = (on: string, ok = true): CurrentChecks['checks'][number] => ({
    on,
    sources: {},
    context: [],
    releases: { 'test.release@1.0.0': ok ? { confirmed: true } : { confirmed: false, why: ['changed'] } },
  })
  it('extends a current release to the last day a check confirmed it', () => {
    const checks = {
      ...empty,
      checks: [confirmed('2026-11-28'), confirmed('2026-12-05'), confirmed('2026-12-12', false)],
    }
    expect(windowOf(pack, checks)).toEqual({ from: '2026-11-17', through: '2026-12-05', checkedOn: '2026-12-05' })
    expect(windowOf(pack, empty)).toEqual({ from: '2026-11-17', through: '2026-11-27' })
  })
  it('never moves a dated release, which reads a past text', () => {
    const dated = { ...pack, historical: { baseVersion: '1.0.0' } }
    expect(windowOf(dated, { ...empty, checks: [confirmed('2026-11-28')] })).toEqual({
      from: '2026-11-17',
      through: '2026-11-27',
    })
  })
  it('refuses checks out of date order', () => {
    expect(() => parseCurrentChecks({ ...empty, checks: [confirmed('2026-11-29'), confirmed('2026-11-28')] })).toThrow()
  })
})

describe('assuming the law unchanged after the last check', () => {
  const key = 'test.release@1.0.0'
  const check = (on: string, why?: string[], ended?: EndedPart[]) => ({
    on,
    sources: {},
    context: [],
    releases: {
      [key]: why ? { confirmed: false as const, why, ...(ended ? { ended } : {}) } : { confirmed: true as const },
    },
  })
  const listed = { releases: [key], withdrawn: [] }
  const assume = (...checks: ReturnType<typeof check>[]) => assumptionOf(pack, { ...empty, checks }, listed)
  const changed = 'test.reg s. 14 no longer prints the stored text.'
  const repeal = { law: 'Regulation', part: 's. 14', on: '2026-12-10', rules: ['r'] }

  it('holds from the last confirmed day, and only for a listed current release', () => {
    expect(assume(check('2026-12-05'))).toEqual({ since: '2026-12-05', changed: [], ended: [] })
    expect(assumptionOf(pack, empty, { releases: [], withdrawn: [] })).toBeNull()
    expect(assumptionOf({ ...pack, historical: { baseVersion: '1.0.0' } }, empty, listed)).toBeNull()
  })
  it('goes on past a reworded text and says so, until a later check confirms the release', () => {
    expect(assume(check('2026-12-05'), check('2026-12-12', [changed]), check('2026-12-19', [changed]))).toEqual({
      since: '2026-12-05',
      changed: [changed],
      ended: [],
    })
    expect(assume(check('2026-12-12', [changed]), check('2026-12-19'))).toEqual({
      since: '2026-12-19',
      changed: [],
      ended: [],
    })
  })
  it('carries a repealed part from the earliest day found, and a source not read says nothing', () => {
    const why = [`test.reg s. 14 ${REPEALED}`, 'test.order was not read: 503.']
    const found = assume(
      check('2026-12-05'),
      check('2026-12-12', why, [repeal]),
      check('2026-12-19', why, [{ ...repeal, on: '2026-12-19' }]),
    )
    expect(found).toEqual({ since: '2026-12-05', changed: [], ended: [repeal] })
  })
  it('carries an order the owner records as withdrawn', () => {
    const order = { law: 'Order', part: 'the whole order', on: '2027-01-10', rules: ['o'] }
    const withdrawn = [{ ...order, release: key, basis: 'Cancellation notice.' }]
    expect(assumptionOf(pack, empty, { releases: [key], withdrawn })?.ended).toEqual([order])
  })
  it('takes an accepted scan as in place, but not a different file', () => {
    const waits = `test.order: ${UNSIGNED_SCAN}`
    const other = 'test.order: the signed PDF is not the file read at the check of 2026-12-05.'
    const read = (...why: string[]) =>
      acceptOrders({ ...empty, checks: [check('2026-12-12', why)] }, ['test.order']).checks[0].releases[key].confirmed
    expect(read(waits)).toBe(true)
    expect(read(waits, other)).toBe(false)
    expect(read(waits, changed)).toBe(false)
  })
  it('lists exactly the current releases, each still read as unchanged', () => {
    const current = currentReleases(packs, [...PROFILE_RELEASES, RANGE_RELEASE])
    expect([...assumed.releases].sort()).toEqual(current.map((p) => `${p.id}@${p.version}`).sort())
    for (const p of current) expect(releaseAssumption(p), `${p.id}@${p.version}`).not.toBeNull()
  })
  it('names real releases and rules for a withdrawn order', () => {
    for (const w of assumed.withdrawn) {
      const release = packs.find((p) => `${p.id}@${p.version}` === w.release)
      expect(w.rules.length, w.release).toBeGreaterThan(0)
      for (const id of w.rules)
        expect(
          release?.rules.some((r) => r.id === id),
          id,
        ).toBe(true)
    }
  })
  it('reads old growth on the 2009 order as in place, with the record itself left as the check wrote it', () => {
    const old = packs.find((p) => p.id === 'bc.omineca.old-growth' && p.version === '1.4.0')!
    expect(assumed.acceptedOrders.map((o) => o.source)).toEqual([ancientForest])
    expect(record.checks.find((c) => c.on === '2026-12-22')!.releases['bc.omineca.old-growth@1.4.0'].confirmed).toBe(
      false,
    )
    expect(releaseWindow(old).through >= '2026-12-22').toBe(true)
  })
})

describe('the recorded checks', () => {
  const byKey = new Map(packs.map((p) => [`${p.id}@${p.version}`, p]))
  it('name only current releases in the library', () => {
    for (const check of record.checks)
      for (const key of Object.keys(check.releases)) {
        expect(byKey.has(key), key).toBe(true)
        expect(byKey.get(key)!.historical, key).toBeUndefined()
      }
  })
  it('confirm a release only with every source it rests on read, each cited section among those recorded', () => {
    for (const check of record.checks)
      for (const [key, result] of Object.entries(check.releases)) {
        if (!result.confirmed) continue
        const rests = releaseSources(byKey.get(key)!, catalogue, quotes)
        expect(rests.uncatalogued, key).toEqual([])
        for (const [id, sections] of rests.statutes) {
          const s = check.sources[id]
          expect(s && 'sections' in s, `${key}: ${id}`).toBe(true)
          if (!sections.has(WHOLE_SOURCE))
            for (const n of sections)
              expect((s as { sections: Record<string, string> }).sections[n], `${key}: ${id} s. ${n}`).toBeTruthy()
        }
        for (const id of rests.orders)
          expect(check.sources[id] && 'pdfSha256' in check.sources[id], `${key}: ${id}`).toBe(true)
      }
  })
  it('let every current release of the profile assess the day of the last check', () => {
    const last = record.checks.at(-1)
    if (!last) return
    for (const p of currentReleases(packs, [...PROFILE_RELEASES, RANGE_RELEASE]))
      if (p.coverage.through < last.on && last.releases[`${p.id}@${p.version}`]?.confirmed)
        expect(covers(p, last.on), `${p.id}@${p.version}`).toBe(true)
    expect(releaseWindow(byKey.get('bc.forest-permits@1.5.0')!).through >= '2026-11-27').toBe(true)
  })
})

describe('binding order receipts', () => {
  it('requires a separate dated review bound to the exact scan and provision text', () => {
    const text = read('catalogue/orders/' + ancientForest + '.json')
    const sha = 'b'.repeat(64),
      on = '2026-12-12'
    const blank = scanPacket(text, sha)
    expect(() => scanProof(blank, text, sha, on)).toThrow()
    const signed = {
      ...blank,
      reviewedBy: 'Synthetic reviewer',
      reviewedOn: on,
      evidenceReference: 'Test only',
      confirmedAllSix: true,
    }
    const proof = scanProof(signed, text, sha, on)
    expect(JSON.stringify(proof)).not.toContain('Synthetic reviewer')
    expect(() => scanProof(signed, text, sha, '2026-12-11')).toThrow()
    expect(() => scanProof(signed, text, 'c'.repeat(64), on)).toThrow()
    const changed = structuredClone(text)
    changed.provisions[0].quotes[0] += ' changed'
    expect(() => scanProof(signed, changed, sha, on)).toThrow()
    expect(() => scanProof({ ...signed, provisions: changed.provisions }, text, sha, on)).toThrow()
    const testSources = testCatalogue.map((s) => (s.id === 'test.order' ? { ...s, id: ancientForest } : s))
    const scan = { ...orderReading(sha), textLayer: false, quotes: 6, quotesFound: 0 }
    const readings = { 'test.reg': regReading(), [ancientForest]: scan }
    const opts = { on, releases: [pack], catalogue: testSources, quotes: noQuotes, readings, previous: empty }
    const first = decideCheck({ ...opts, on: '2026-12-11' })
    expect(first.releases['test.release@1.0.0'].confirmed).toBe(false)
    const previous = { ...empty, checks: [first] }
    const scanEvidence = { ...proof, url: 'https://example.test/order.pdf' }
    const result = decideCheck({ ...opts, previous, scanProof: scanEvidence })
    expect(result.releases['test.release@1.0.0'].confirmed).toBe(true)
    expect(result.sources[ancientForest]).toMatchObject({
      quotesFound: 0,
      scanReview: { reviewSha256: proof.reviewSha256 },
    })
    expect(decideCheck({ ...opts, previous, scanProof: proof }).releases['test.release@1.0.0'].confirmed).toBe(false)
    expect(
      decideCheck({
        ...opts,
        previous,
        scanProof: scanEvidence,
        readings: { ...readings, [ancientForest]: { ...scan, pdfSha256: 'd'.repeat(64) } },
      }).releases['test.release@1.0.0'].confirmed,
    ).toBe(false)
  })
  it('reads the binding source even when a guidance entry uses the same PDF URL', () => {
    const pg = packs.find((p) => p.id === 'bc.pgtsa.biodiversity' && p.version === '1.3.0')!
    for (const entries of [catalogue, [...catalogue].reverse()]) {
      const rests = releaseSources(pg, entries, quotes)
      expect([...rests.orders]).toEqual(['bc.pgtsa.2004'])
      const check = decideCheck({
        on: '2026-12-11',
        releases: [pg],
        catalogue: entries,
        quotes,
        readings: {},
        previous: empty,
      })
      expect(check.releases['bc.pgtsa.biodiversity@1.3.0'].confirmed).toBe(false)
    }
    const old = record.checks.filter((c) => c.on <= '2026-12-04')
    expect(windowOf(pg, { ...record, checks: old }).through).toBe(pg.coverage.through)
    expect(windowOf(pg, record).through >= '2026-12-11').toBe(true)
  })

  it('rejects an order reading from another URL', () => {
    const check = decide({
      'test.reg': regReading(),
      'test.order': { ...orderReading(), url: 'https://example.test/unrelated' },
    })
    expect(check.releases['test.release@1.0.0'].confirmed).toBe(false)
  })

  it('bases FPPR 1.5.0 on precisely the sections verified for 1.4.0 on December 4', () => {
    const [old, next] = ['1.4.0', '1.5.0'].map(
      (version) => packs.find((p) => p.id === 'bc.fppr' && p.version === version)!,
    )
    const receipt = record.checks.find((c) => c.on === next.coverage.through)!
    expect(receipt.releases['bc.fppr@1.4.0'].confirmed).toBe(true)
    expect(next.sources).toEqual(old.sources)
    const rests = releaseSources(next, catalogue, quotes)
    expect(rests).toEqual(releaseSources(old, catalogue, quotes))
    const fppr = receipt.sources['bc.fppr']
    if (!('sections' in fppr)) throw Error('Missing FPPR receipt')
    for (const n of rests.statutes.get('bc.fppr')!) expect(fppr.sections[n], n).toBeTruthy()
  })
})
