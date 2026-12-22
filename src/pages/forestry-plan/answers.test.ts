import { describe, expect, it } from 'vitest'
import { GROUND_CATALOGUE } from '@/lib/legal/groundInstruments'
import { defaults } from '@/lib/legal/library'
import type { GroundFeature, GroundRead } from '@/lib/legal/ground/groundRecord'
import { addBlock, setEntry, setRecordIds } from '../block-planning/edits'
import { emptyPlan } from '../block-planning/plan'
import { shapeSignature } from '../block-planning/records'
import { answersText, blockAnswers, overall, spoken, withRulings, type AnswerInputs } from './answers'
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
    expect(answers).toHaveLength(14)
    expect(answers.filter((a) => a.verdict === 'meets')).toEqual([])
    expect(overall(answers)).toMatchObject({ verdict: 'settle' })
    const failed = factsOf()
    failed.ground!.instruments = failed.ground!.instruments.map((i) => ({ ...i, status: 'failed' as const }))
    expect(on('protected', { facts: failed }).verdict).toBe('settle')
    expect(on('oldGrowth', { facts: failed }).verdict).toBe('settle')
    expect(on('fsp', { facts: failed }).words).toMatch(/have not been read/)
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
    expect(on('protected', { facts }).words).toMatch(/^2\.3 ha is in Test Park\. Logging is not allowed there\.$/)
    expect(on('oldGrowth', { facts }).verdict).toBe('short')
    expect(on('wildlife', { facts }).verdict).toBe('settle')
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
