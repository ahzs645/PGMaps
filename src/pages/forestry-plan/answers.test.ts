import { describe, expect, it } from 'vitest'
import { GROUND_CATALOGUE } from '@/lib/legal/groundInstruments'
import { defaults } from '@/lib/legal/library'
import { releaseKey } from '../../../packages/legal-rules/src/contract'
import plan11 from '../../../packages/legal-rules/catalogue/fsp/bc.fsp.11.json'
import plan24 from '../../../packages/legal-rules/catalogue/fsp/bc.fsp.24.json'
import { parseFspText } from '@/lib/legal/fspText'
import { newReviewCase } from '@/lib/legal/review/scopes'
import type { GroundFeature, GroundRead } from '@/lib/legal/ground/groundRecord'
import { addBlock, addSchedule, addShape, setEntry, setRecordIds } from '../block-planning/edits'
import { emptyPlan } from '../block-planning/plan'
import { shapeSignature } from '../block-planning/records'
import { answersText, blockAnswers, overall, withoutKnown, spoken, withRulings, type AnswerInputs } from './answers'
import { FACTS_VERSION, type BlockFacts } from './auto/facts'
import { USUAL } from '@/lib/forestry/myDefaults/defaults'
import { automaticNotes, netArea } from './auto/notes'
import type { Ruling, Topic } from './rulings'
import { selection, type Note } from './selection'

// About 23 ha.
const geometry: GeoJSON.Polygon = {
  type: 'Polygon',
  coordinates: [
    [
      [-122.5, 54],
      [-122.492, 54],
      [-122.492, 54.004],
      [-122.5, 54.004],
      [-122.5, 54],
    ],
  ],
}
const made = addBlock(emptyPlan(2026), 'Ridge', geometry)
const plan = setEntry(made.plan, made.plan.reviewSchedule, made.id, { year: 2030 })
const { pick, hectares } = selection(plan, made.id, plan.reviewSchedule)!
const feature = (name: string, share = 100, extra: Partial<GroundFeature> = {}): GroundFeature => ({
  id: name,
  name,
  details: [],
  identifiers: [],
  overlapHa: (hectares * share) / 100,
  sharePercent: share,
  ...extra,
})
const fdu = (id: string, share = 100, ends = '2030-01-01') =>
  feature('Unit', share, {
    details: ['Status: APPROVED', `Term ends: ${ends}, as read`],
    identifiers: [
      { label: 'FSP', value: id },
      { label: 'FDU', value: '1' },
      { label: 'Amendment', value: '3' },
    ],
  })
/** Every layer read, with only what a test puts on the block. */
function groundOf(on: Record<string, GroundFeature[]>): GroundRead {
  return {
    block: made.id,
    schedule: plan.reviewSchedule,
    shape: 'shape-1',
    footprint: shapeSignature(geometry),
    readOn: '2026-12-21',
    footprintHa: hectares,
    catalogue: 'test',
    instruments: GROUND_CATALOGUE.instruments.map(({ id }) => ({
      instrument: id,
      status: 'read',
      features: on[id] ?? [],
      coveredHa: Math.max(0, ...(on[id] ?? []).map((f) => f.overlapHa)),
    })),
    context: ['treaty-lands', 'indian-reserves', 'national-parks', 'landscape-units'].map((layer) => ({
      layer,
      status: 'read',
      features: [],
      coveredHa: 0,
    })),
  }
}
const factsOf = (on: Record<string, GroundFeature[]> = {}, extra: Partial<BlockFacts> = {}): BlockFacts => ({
  version: FACTS_VERSION,
  blockId: made.id,
  footprint: shapeSignature(geometry),
  readOn: '2026-12-21',
  hectares,
  place: { region: 'Omineca', tsa: 'Prince George TSA' },
  ground: groundOf(on),
  neighbours: [],
  published: [],
  treated: [],
  land: { forestHa: hectares, mappedHa: hectares },
  basins: [{ name: 'Test Creek', ha: 5000, blockHa: hectares, history: [] }],
  missing: [],
  ...extra,
})
const answer = (input: Partial<AnswerInputs> = {}) =>
  blockAnswers({ plan, blockId: made.id, scheduleId: plan.reviewSchedule, library: defaults, ...input })
const on = (topic: Topic, input: Partial<AnswerInputs> = {}) => answer(input).find((a) => a.topic === topic)!

describe('plain answers for a block', () => {
  it('never answers a rule from a record that was not read', () => {
    const answers = answer()
    expect(answers).toHaveLength(18)
    expect(answers.filter((a) => a.verdict === 'meets')).toEqual([])
    expect(overall(answers)).toMatchObject({ verdict: 'settle' })
    const failed = factsOf()
    failed.ground!.instruments = failed.ground!.instruments.map((i) => ({ ...i, status: 'failed' as const }))
    expect(on('protected', { facts: failed }).verdict).toBe('settle')
    expect(on('oldGrowth', { facts: failed }).verdict).toBe('settle')
    expect(on('fsp', { facts: failed }).words).toMatch(/have not been read/)
  })

  it('adds proposed deferrals to old growth, and lets them be taken out where nothing legal is mapped', () => {
    const deferrals = { ha: 1.5, checkedHa: 0.5, kinds: [{ what: 'big-treed old growth', ha: 1.5 }] }
    expect(on('oldGrowth', { facts: factsOf() })).toMatchObject({
      verdict: 'settle',
      words: expect.stringContaining('have not been read'),
    })
    expect(on('oldGrowth', { facts: factsOf({}, { deferrals: { ha: 0, checkedHa: 0, kinds: [] } }) })).toMatchObject({
      verdict: 'meets',
      words: 'No old growth area or proposed deferral is mapped on the block.',
    })
    // Planners still log in big-treed ground, so it is said and not counted, unless asked for.
    const mentioned = on('oldGrowth', { facts: factsOf({}, { deferrals }) })
    expect(mentioned.verdict).toBe('meets')
    expect(mentioned.words).toMatch(
      /No old growth area, ancient forest or remnant.*is big-treed old growth, which is not counted/,
    )
    const found = on('oldGrowth', { facts: factsOf({}, { deferrals }), bigTreed: true })
    expect(found).toMatchObject({ verdict: 'settle', closed: ['old-growth-deferrals'] })
    expect(found.words).toContain('is proposed for old growth deferral as big-treed old growth')
    const both = { ...deferrals, ha: 2, kinds: [...deferrals.kinds, { what: 'ancient forest', ha: 0.8 }] }
    const ancient = on('oldGrowth', { facts: factsOf({}, { deferrals: both }) })
    expect(ancient).toMatchObject({ verdict: 'settle', closed: ['ancient-and-remnant-deferrals'] })
    expect(ancient.words).toMatch(
      /0\.8 ha .*as ancient forest\..*1\.5 ha .*is big-treed old growth, which is not counted/,
    )
  })

  it('keeps what a planner already knows aside, but never when the block falls short of it', () => {
    // This block has no plan mapped over it, which it falls short on, so that one stays in the list.
    const given = withoutKnown(answer({ facts: factsOf() }))
    expect(given.find((a) => a.topic === 'fsp')).toMatchObject({ verdict: 'short' })
    expect(given.filter((a) => a.known).map((a) => a.topic)).toEqual(['other'])
    const counted = (list: typeof given) => Number(/(\d+) things? (is|are) left/.exec(overall(list).brief)?.[1] ?? 0)
    const settled = given.filter((a) => a.known && a.verdict === 'settle').length
    expect(counted(answer({ facts: factsOf() })) - counted(given)).toBe(settled)
    const fsp = given.find((a) => a.topic === 'fsp')!
    expect(withoutKnown([{ ...fsp, verdict: 'settle' }])[0].known).toBe(true)
    expect(withoutKnown([{ ...fsp, verdict: 'settle', stale: true }])[0].known).toBeUndefined()
    // Nothing else left is not the same as every rule met.
    expect(overall(withoutKnown([{ ...fsp, verdict: 'settle' }])).words).toMatch(
      /Still for you to settle: forest stewardship plan/,
    )
  })

  it('names the blocks whose cuts a watershed figure leaves out', () => {
    const second = addBlock(plan, 'Valley', geometry)
    const both = setEntry(second.plan, plan.reviewSchedule, second.id, { year: 2031 })
    const facts = factsOf()
    expect(on('water', { plan: both, facts, allFacts: [facts] }).words).toContain(
      'Valley has not been checked, so its cut is not counted.',
    )
    const other = { ...facts, blockId: second.id }
    expect(on('water', { plan: both, facts, allFacts: [facts, other] }).words).not.toContain('not counted')
  })

  it('takes a read kept in Review only for the boundary it was read for', () => {
    const cutShape = plan.blocks.find((b) => b.id === made.id)!.shapes[0]
    const half: GeoJSON.Polygon = {
      type: 'Polygon',
      coordinates: [geometry.coordinates[0].map(([lng, lat]) => [lng === -122.492 ? -122.496 : lng, lat])],
    }
    const smaller = addShape(plan, made.id, 'Smaller', half)
    const other = addSchedule(smaller.plan, { kind: 'copy', name: 'Smaller', from: plan.reviewSchedule })
    const shaped = setEntry(other.plan, other.id, made.id, { year: 2030, shape: smaller.id })
    const parked = { ...groundOf({ park: [feature('A park')] }), shape: cutShape.id }
    const kept = { ...shaped, groundReads: [parked] }
    const facts = { ...factsOf(), footprint: shapeSignature(half) }
    const landOf = (scheduleId: string) =>
      blockAnswers({ plan: kept, blockId: made.id, scheduleId, library: defaults, facts: facts }).find(
        (a) => a.topic === 'protected',
      )!.verdict
    expect(landOf(plan.reviewSchedule)).not.toBe('meets')
    expect(landOf(other.id)).toBe('meets')
  })

  it('names whatever else is mapped, so nothing found goes unsaid', () => {
    expect(on('other', { facts: factsOf() }).verdict).toBe('meets')
    const facts = factsOf({
      'land-act-s17': [feature('Designated', 64)],
      'range-tenure': [feature('Agreement')],
      'land-act-application': [feature('Asked for')],
    })
    expect(on('other', { facts })).toMatchObject({ verdict: 'settle', open: { review: 'ground' } })
    expect(on('other', { facts }).words).toBe(
      'Also mapped here: Range Act agreement (100% of the block) and Land Act §17 designated use area (64% of the block).',
    )
    // Every instrument that can bear on a harvest reaches an answer.
    for (const { id, reach } of GROUND_CATALOGUE.instruments)
      if (reach.harvest.state !== 'no-reach' && id !== 'fsp-forest-development-unit')
        expect(answer({ facts: factsOf({ [id]: [feature('Found')] }) }), id).not.toEqual(answer({ facts: factsOf() }))
  })

  it('answers what clear maps settle, and says no plan covers the block', () => {
    const facts = factsOf()
    expect(on('land', { facts })).toMatchObject({ verdict: 'meets', from: 'maps' })
    expect(on('size', { facts }).words).toMatch(/under the 60 ha limit in the Omineca region/)
    expect(on('beside', { facts }).verdict).toBe('meets')
    expect(on('views', { facts }).verdict).toBe('none')
    expect(on('water', { facts }).verdict).toBe('none')
    expect(on('fsp', { facts }).verdict).toBe('short')
    expect(overall(answer({ facts })).words).toMatch(/^Not yet\. The block falls short on forest stewardship plan\./)
  })

  it('names each kind of land in a mixed block, and how much is left as Crown', () => {
    const share = (percent: number) => Number(((hectares * percent) / 100).toFixed(1))
    const mixed = on('land', { facts: factsOf({ 'private-land': [feature('Private · Subdivision', 90.2)] }) })
    expect(mixed.verdict).toBe('settle')
    expect(mixed.words).toBe(
      `A mix: ${share(90.2)} ha private land (90.2%) and ${share(9.8)} ha provincial Crown land (9.8%).`,
    )
    expect(mixed.next).toMatch(/^Split the block where the ownership changes/)
    expect(mixed.assumes).toMatch(/counts as provincial Crown land.*title search/)

    const three = factsOf({
      'private-land': [feature('Local Government · Subdivision', 20)],
      'federal-land': [feature('Federal · Subdivision', 30)],
      'parcel-owner-unsettled': [feature('Unclassified · Subdivision', 10)],
      'tree-farm-licence': [feature('TFL 30', 40)],
    })
    expect(on('land', { facts: three }).words).toBe(
      `A mix: ${share(20)} ha local government land (20%), ${share(30)} ha federal land (30%), ` +
        `${share(10)} ha land with no clear owner on record (10%) and ${share(40)} ha provincial Crown land (40%). ` +
        `TFL 30 covers ${share(40)} ha (40%).`,
    )
  })

  it('calls a wholly private block that, and never takes unread ownership for Crown land', () => {
    const whole = { 'private-land': [feature('Private · Subdivision', 99.8)] }
    expect(on('land', { facts: factsOf(whole) }).words).toBe('All private land.')
    const part = factsOf({ 'private-land': [feature('Private · Subdivision', 60)] })
    part.ground!.instruments.find((i) => i.instrument === 'federal-land')!.status = 'failed'
    const words = on('land', { facts: part }).words
    expect(words).toMatch(/land not read in full yet \(40%\)/)
    expect(words).not.toMatch(/Crown/)
  })

  it('counts young openings beside the block towards the size limit', () => {
    const facts = factsOf({}, { neighbours: [{ year: 2018, ha: 45, metres: 20 }] })
    expect(on('beside', { facts })).toMatchObject({ verdict: 'short' })
    expect(on('beside', { facts }).assumes).toMatch(/20 years/)
    // Too old by 2030, or too far away.
    for (const other of [
      { year: 2010, ha: 45, metres: 20 },
      { year: 2018, ha: 45, metres: 300 },
    ])
      expect(on('beside', { facts: factsOf({}, { neighbours: [other] }) }).verdict).toBe('meets')
  })

  it('goes by what surveys found in the openings beside it', () => {
    const opening = { year: 2018, ha: 45, metres: 20 }
    const tall = { surveyed: 2028, height: 3.2, from: 2028 }
    expect(on('beside', { facts: factsOf({}, { neighbours: [{ ...opening, trees: tall }] }) })).toMatchObject({
      verdict: 'meets',
      words: expect.stringMatching(/Surveys found trees 3 m tall in it\.$/),
    })
    const short = { surveyed: 2026, height: 1.8, from: 2033, projected: true as const }
    expect(on('beside', { facts: factsOf({}, { neighbours: [{ ...opening, trees: short }] }) })).toMatchObject({
      verdict: 'short',
      words: expect.stringMatching(/20 m away, trees 1\.8 m tall in 2026, likely 3 m by 2033\)/),
    })
  })

  it('says whose block is on the ground, and offers to take it out', () => {
    const theirs = {
      company: 'Canadian Forest Products',
      name: 'WIL1',
      final: true,
      year: 2026,
      ha: 27,
      metres: 0,
      overlapHa: hectares / 2,
      outline: geometry,
    }
    const read = (...published: (typeof theirs & { permit?: string })[]) => factsOf({}, { published })
    expect(on('published', { facts: read() })).toMatchObject({
      verdict: 'meets',
      words: 'No other company has published a block or holds a cutting permit on this ground.',
    })
    expect(on('published', { facts: read(theirs) })).toMatchObject({
      verdict: 'settle',
      words: expect.stringMatching(/\(50%\) is also in Canadian Forest Products block WIL1, to start in 2026\.$/),
      closed: ['published-blocks'],
    })
    expect(on('published', { facts: read({ ...theirs, permit: 'N9Z cutting permit A1' }) }).words).toMatch(
      /block WIL1, under N9Z cutting permit A1, to start in 2026\.$/,
    )
    const permitted = { ...theirs, company: undefined, permit: 'licence A12345' }
    expect(on('published', { facts: factsOf({}, { published: [permitted] }) })).toMatchObject({
      words: expect.stringMatching(/is also in block WIL1, under licence A12345, to start in 2026\.$/),
      next: 'Settle with the holder of licence A12345 who cuts it, or take that ground out.',
    })
    const near = { ...theirs, overlapHa: 0, metres: 40, final: false }
    expect(on('published', { facts: read(near) })).toMatchObject({
      verdict: 'meets',
      words: expect.stringMatching(
        /Within 100 m: Canadian Forest Products block WIL1 \(proposed\).*it counts as an opening/,
      ),
    })
    // A timber sales office's own published block, on its own ground.
    const own = read({ ...theirs, company: 'BC Timber Sales, Prince George' })
    expect(on('published', { facts: { ...own, place: { ...own.place, operatingArea: 'Wansa' } } }).verdict).toBe(
      'meets',
    )
    expect(on('published', { facts: own }).verdict).toBe('settle')
    // Said before anything else, and never as “nothing falls short”.
    expect(overall([on('published', { facts: read(theirs) }), on('size', { facts: read() })]).words).toMatch(
      /^Someone else may have the right to cut here\. Settle that first, under Other companies’ blocks\./,
    )
  })
  it('never says the old forest target is met, only that it is not worked out', () => {
    const { assumes } = on('oldGrowth', { facts: factsOf({}, { deferrals: { ha: 0, checkedHa: 0, kinds: [] } }) })
    expect(assumes).toMatch(/is not worked out here/)
    expect(assumes).not.toMatch(/is met elsewhere/)
  })
  it('counts ground logged already and drawn into the block again once', () => {
    const inside = { year: 2018, ha: 20, metres: 0 }
    const size = (insideHa?: number) => {
      const { words } = on('beside', { facts: factsOf({}, { neighbours: [{ ...inside, insideHa }] }) })
      return Number(/that is ([\d,.]+) ha/.exec(words)?.[1])
    }
    expect(size() - size(5)).toBeCloseTo(5, 1)
    const old = factsOf({}, { neighbours: [{ year: 1960, ha: 20, metres: 0, insideHa: 5 }] })
    expect(on('beside', { facts: old }).words).toMatch(/5 ha of this block was logged in 1960\./)
  })

  it('asks for a later cut only while a fertilized stand is to be left', () => {
    const treated = (until: string) =>
      factsOf({}, { treated: [{ what: 'fertilized', done: 2024, until, overlapHa: 5 }] })
    expect(on('treated', { facts: treated('2031-10-30') })).toMatchObject({
      verdict: 'settle',
      words: expect.stringMatching(
        /fertilized in 2024, to be left until 2031-10-30\. This schedule cuts it in 2030\.$/,
      ),
      next: 'Cut it after 2031, or ask the district first.',
    })
    expect(on('treated', { facts: treated('2029-10-30') }).verdict).toBe('meets')
    expect(on('treated', { facts: factsOf() }).verdict).toBe('meets')
  })

  it('answers from the reviewer’s own numbers, and says so', () => {
    const facts = factsOf(
      {},
      {
        neighbours: [
          { year: 2018, ha: 45, metres: 20 },
          { year: 2025, ha: 45, metres: 300 },
        ],
        basins: [
          { name: 'Test Creek', ha: 1000, blockHa: 0, history: [{ year: 2020, fire: false, ha: 400, under: 0 }] },
        ],
      },
    )
    const quick = { beside: 100, greenUp: 10, recovery: 20 }
    expect(on('beside', { facts, assume: quick })).toMatchObject({
      verdict: 'meets',
      assumes: expect.stringMatching(/within 100 m.*under 10 years/),
    })
    expect(on('beside', { facts, assume: { ...quick, beside: 300 } })).toMatchObject({ verdict: 'short' })
    expect(on('water', { facts }).words).toMatch(/30(\.0)?% of Test Creek/)
    expect(on('water', { facts, assume: quick })).toMatchObject({
      words: expect.stringMatching(/20(\.0)?% of Test Creek/),
      assumes: expect.stringMatching(/over 20 years/),
    })
  })

  it('takes the reviewer’s usual plan only where it is one of several mapped', () => {
    const on_ = (ids: string[], usualFsp?: string) =>
      on('fsp', { facts: factsOf({ 'fsp-forest-development-unit': ids.map((id) => fdu(id)) }), usualFsp })
    expect(on_(['9999', '9998'], '9998')).toMatchObject({
      words: expect.stringMatching(/^FSP 9998, amendment 3 covers the whole block/),
      assumes: 'You work under FSP 9998 here, as in your defaults.',
    })
    expect(on_(['9999', '9998'], '7').plans).toHaveLength(2)
    expect(on_(['9999', '9998'], '7').words).toMatch(/Your usual plan, FSP 7, is not mapped over it\.$/)
    expect(on_(['9999'], '7').words).toMatch(/^FSP 9999/)
    expect(on_(['9999'], '7').assumes).toMatch(/FSP 7, is not mapped/)
  })

  it('names closed ground', () => {
    const facts = factsOf({
      park: [feature('Test Park', 10)],
      ogma: [feature('OGMA 1', 5)],
      'uwr-conditional': [feature('u-7-1')],
    })
    expect(on('protected', { facts }).words).toBe('2.3 ha (10%) in Test Park. Logging is not allowed there.')
    expect(on('oldGrowth', { facts }).words).toBe('1.2 ha (5%) in legal old growth area 1, set aside from harvest.')
    expect(on('oldGrowth', { facts }).verdict).toBe('short')
    expect(on('wildlife', { facts }).verdict).toBe('settle')
  })

  it('names every area on its own, with its size, and what the maps could not say', () => {
    const f = (id: string, name: string, share: number, extra = {}) => feature(name, share, { id, ...extra })
    const facts = factsOf({
      park: [f('Protected land EAGLE BAY PARK', 'PROVINCIAL PARK · Class A', 10)],
      'recreation-site': [feature('Bear Lake · Recreation Site', 5)],
      ogma: [f('OGMA PRG_DPG_15', 'Not named in the layer', 20)],
      'pg-cofa': [f('Non-legal OGMA PRG_COFA_7', 'Not named in the layer', 30)],
      'wha-no-harvest': [f('WHA 7-004', 'Data sensitive', 10)],
      'uwr-conditional': [f('UWR u-7-002 15', 'M-ODHE', 40), f('UWR u-7-009 1', 'M-ALAM;M-ODVI', 20)],
      'federal-critical-habitat': [f('Critical habitat 9', 'Woodland Caribou', 100)],
    })
    expect(on('protected', { facts }).words).toBe(
      '2.3 ha (10%) in Eagle Bay Park. Logging is not allowed there. ' +
        'Also 1.2 ha (5%) in Bear Lake · Recreation Site, which can restrict logging.',
    )
    expect(on('oldGrowth', { facts }).words).toBe(
      '4.7 ha (20%) in legal old growth area PRG_DPG_15, set aside from harvest. ' +
        'Also 7 ha (30%) in candidate old forest area PRG_COFA_7.',
    )
    const { verdict, words } = on('wildlife', { facts })
    expect(verdict).toBe('short')
    expect(words).toMatch(/^2\.3 ha \(10%\) in unnamed species habitat \(WHA 7-004\), where no harvest is allowed\./)
    expect(words).toContain('(40%) in mule deer habitat (UWR u-7-002 15)')
    expect(words).toContain(
      '(20%) in moose and white-tailed deer habitat (UWR u-7-009 1), where harvest has conditions',
    )
    expect(words).toContain('federal critical habitat for Woodland Caribou')
    // A layer that failed is said, and never leaves the rest standing as a clear answer.
    facts.ground!.instruments.find((i) => i.instrument === 'recreation-site')!.status = 'failed'
    expect(on('protected', { facts }).words).toMatch(/could not be read, so there may be more\.$/)
    const clear = factsOf()
    clear.ground!.instruments.find((i) => i.instrument === 'federal-critical-habitat')!.status = 'failed'
    clear.ground!.instruments.find((i) => i.instrument === 'pg-cofa')!.status = 'failed'
    expect(on('wildlife', { facts: clear }).verdict).toBe('settle')
    expect(on('oldGrowth', { facts: clear }).verdict).toBe('settle')
  })

  it('holds a view to the strictest of several objectives, and counts every viewpoint', () => {
    const vqo = (code: string, share: number) => feature(code, share, { details: ['Established VQO: ' + code] })
    const seen = (n: number, share?: number) => ({
      name: 'Viewpoint ' + n,
      kind: 'viewpoint',
      lng: 0,
      lat: 0,
      metres: n * 1000,
      seen: share,
    })
    const mixed = { 'visual-quality-objective': [vqo('M', 60), vqo('PR', 40)] }
    const facts = factsOf(mixed, { viewpoints: [seen(1, 10), seen(2, 30), seen(3, 0), seen(4)] })
    expect(on('views', { facts }).words).toBe(
      'The objective is modification on 14 ha (60%) and partial retention on 9.3 ha (40%). ' +
        'The strictest, partial retention, is used here. ' +
        'Seen from 2 of the 3 provincial viewpoints within 10 km: ' +
        'Viewpoint 2 (30% of it, 2 km away) and Viewpoint 1 (10% of it, 1 km away). 1 viewpoint could not be tested.',
    )
    const hidden = (rows: ReturnType<typeof seen>[]) => on('views', { facts: factsOf(mixed, { viewpoints: rows }) })
    expect(hidden([seen(1, 0), seen(2, 0)]).verdict).toBe('meets')
    // Hidden from the ones tested says nothing of the one that was not.
    expect(hidden([seen(1, 0), seen(2)]).verdict).toBe('settle')
    expect(hidden([]).words).toMatch(/No provincial viewpoint is mapped within 10 km\.$/)
  })

  it('gives the size and year of each young opening beside the block', () => {
    const facts = factsOf(
      {},
      {
        neighbours: [
          { year: 2018, ha: 45, metres: 20 },
          { year: 2024, ha: 5, metres: 60 },
          { year: 1990, ha: 30, metres: 0 },
        ],
      },
    )
    expect(on('beside', { facts }).words).toMatch(
      /^2 young openings beside it: one cut in 2018 \(45 ha, 20 m away\) and one cut in 2024 \(5 ha, 60 m away\)\. Together with this block’s /,
    )
    const old = factsOf({}, { neighbours: [{ year: 1990, ha: 30, metres: 0 }] })
    expect(on('beside', { facts: old }).words).toMatch(
      /The one beside it was cut in 1990, 40 years before this block\.$/,
    )
  })

  it('judges a stewardship plan by its term, its ground and the reviewer', () => {
    const one = (features: GroundFeature[], at = plan) =>
      on('fsp', { plan: at, facts: factsOf({ 'fsp-forest-development-unit': features }) })
    expect(one([fdu('9999')])).toMatchObject({ verdict: 'settle' })
    expect(one([fdu('9999')]).words).toMatch(/^FSP 9999, amendment 3 covers the whole block\./)
    expect(one([fdu('9999', 80)])).toMatchObject({ verdict: 'short' })
    expect(one([fdu('9999', 100, '2020-01-01')]).words).toMatch(/^No approved stewardship plan in force/)
    expect(
      one([fdu('9999'), fdu('9998')])
        .plans?.map((p) => p.id)
        .sort(),
    ).toEqual(['9998', '9999'])
    const stated = setRecordIds(plan, made.id, {
      fsp: { id: '9998', amendment: '3', basis: 'fdu-layer', statedOn: '2026-12-21' },
    })
    expect(one([fdu('9999'), fdu('9998')], stated).words).toMatch(/^FSP 9998, amendment 3 covers the whole block/)
  })

  it('works out the net area from the road’s own width', () => {
    const road = {
      name: 'Main',
      project: 'Access',
      geometry: {
        type: 'LineString' as const,
        coordinates: [
          [-122.51, 54.002],
          [-122.48, 54.002],
        ],
      },
    }
    const across = 524
    expect(netArea(geometry, road)).toBeNull()
    // A road with no width takes the reviewer's usual one, and says so.
    const guessed = netArea(geometry, road, 16)!
    expect(guessed).toMatchObject({ width: 16, usual: true, netHa: netArea(geometry, { ...road, width: 16 })!.netHa })
    expect(on('access', { hasRoad: true, net: guessed }).assumes).toMatch(/16 m is used, as in your defaults/)
    expect(netArea(geometry, { ...road, width: 10 }, 16)!.usual).toBeUndefined()
    for (const width of [10, 40]) {
      const net = netArea(geometry, { ...road, width })!
      expect(net.accessHa).toBeCloseTo((across * width) / 10_000, 1)
      expect(net.accessHa + net.netHa).toBeCloseTo(net.grossHa, 3)
      expect(on('access', { hasRoad: true, net }).verdict).toBe(width === 10 ? 'meets' : 'short')
    }
    const rows: Note[] = [{ tool: 'road-design', pick, date: 'today', summary: 'Main', road: { ...road, width: 10 } }]
    expect(automaticNotes(plan, rows, [], USUAL).map((n) => [n.tool, n.auto])).toEqual([
      ['standards-unit-builder', true],
    ])
  })

  it('lays the reviewer’s answer over the one worked out until something under it changes', () => {
    const facts = factsOf()
    const answers = answer({ facts })
    const ruling: Ruling = {
      blockId: made.id,
      topic: 'fsp',
      verdict: 'meets',
      words: 'Covered by our plan, amendment pending on the map.',
      date: '2026-12-21',
      footprint: shapeSignature(geometry),
      replaced: 'short',
    }
    const given = withRulings(answers, [ruling], made.id, ruling.footprint)
    const mine = given.find((a) => a.topic === 'fsp')!
    expect(spoken(mine)).toEqual({ verdict: 'meets', words: ruling.words })
    expect(mine.stale).toBe(false)
    expect(overall(given).verdict).toBe('settle')
    expect(answersText(given, 'Proposed')).toMatch(/Forest stewardship plan: Meets\. Covered by our plan.*your answer/)
    expect(withRulings(answers, [ruling], made.id, 'moved').find((a) => a.topic === 'fsp')!.stale).toBe(true)
    expect(
      withRulings(answers, [{ ...ruling, replaced: 'settle' }], made.id, ruling.footprint).some((a) => a.stale),
    ).toBe(true)
  })
})

describe('a stewardship plan whose own text is not published', () => {
  const texts = [plan11, plan24].map(parseFspText)
  const under = (id: string, amendment: string, fduId = '1') => {
    const unit = fdu(id)
    unit.identifiers[1].value = fduId
    unit.identifiers[2].value = amendment
    return on('fsp', { texts, facts: factsOf({ 'fsp-forest-development-unit': [unit] }) })
  }
  it('is read from the last one published, and says so', () => {
    const later = under('24', '27')
    expect(later.words).toContain('Read from amendment 26, the latest PGMaps has.')
    expect(later.assumes).toBe('Amendment 27 keeps what amendment 26 says.')
    expect(later.commitments?.length).toBeGreaterThan(0)

    const replaced = under('1067', '1', '25432')
    expect(replaced.words).toMatch(/^FSP 1067, amendment 1 covers.*Read from FSP 11, the plan it appears to replace\.$/)
    expect(replaced.assumes).toMatch(/Its own text is not published/)
    expect(replaced.commitments?.length).toBeGreaterThan(0)
    // Another plan's text is something to read, never a finding.
    expect(replaced.verdict).toBe('settle')
    // Unit A is held to the landscape order, which the timber licence units are not.
    const ids = (fduId: string) => under('1067', '1', fduId).commitments?.map((c) => c.id) ?? []
    expect(ids('25430').length).toBeGreaterThan(ids('25432').length)
    // Unit B is not in the text held.
    expect(ids('25434')).toEqual([])
  })
  it('adds nothing where the text in force is held, and asks for one where none is', () => {
    expect(under('24', '26')).toMatchObject({ words: expect.not.stringContaining('Read from'), assumes: undefined })
    expect(under('10', '26').next).toMatch(/^Ask its holder or the district/)
  })
})

describe('what a failed answer can take out, and what came from the maps', () => {
  it('names the ground to take out', () => {
    const facts = factsOf({ 'uwr-no-harvest': [feature('u-7-001', 30)] })
    expect(on('wildlife', { facts })).toMatchObject({ verdict: 'short', closed: ['uwr-no-harvest'] })
    expect(on('wildlife', { facts: factsOf() }).closed).toBeUndefined()
  })
  it('does not call an answer filled in from the maps the reviewer’s own', () => {
    const review = newReviewCase('block')
    const pack = defaults.find((p) => p.id === 'bc.forest-permits' && review.selected.includes(releaseKey(p)))!
    const at = (evidence: string) => {
      const facts = pack.facts
        .filter((f) => f.id.startsWith('fsp-'))
        .map((f) => ({ id: f.id, value: 'Yes, and the design falls short of it', evidence }))
      const reviews = { [made.id]: { ...review, sets: { [releaseKey(pack)]: { pack: pack.id, facts } } } }
      return on('fsp', {
        plan: { ...plan, reviews: reviews as unknown as typeof plan.reviews },
        facts: factsOf({ 'fsp-forest-development-unit': [fdu('9999')] }),
      }).verdict
    }
    expect([at('Read the plan myself'), at('Mapped on 2026-12-21: the layer')]).toEqual(['short', 'settle'])
  })
})
