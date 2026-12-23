/**
 * A plain answer to each legal question about one block: does it meet the rule, does it fall short,
 * is something still to settle, or does the rule not reach it. Worked out from the reviewer's own
 * answers first, then the plan, then the records read automatically (`auto/facts.ts`). Never stored:
 * evaluated again every time, so an answer always describes the plan as it stands.
 *
 * Only the reviewer's own words are kept (`Ruling`). They replace the answer shown until the ground
 * or the answer under them changes, and then they ask to be looked at again.
 *
 * An answer names what it rests on and what it assumes. A record that was not read gives no answer:
 * it is something to settle, never "none".
 *
 * DOM- and network-free.
 */
import type { Pack, Scalar } from '../../../packages/legal-rules/src/contract'
import type { FspText } from '@/lib/legal/fspText'
import { GROUND_CATALOGUE } from '@/lib/legal/groundInstruments'
import { plansInForce, unitsFromGroundRead } from '@/lib/legal/ground/fspUnits'
import type { GroundInstrumentRead, GroundRead } from '@/lib/legal/ground/groundRecord'
import { LAND } from '@/lib/legal/ground/landCandidates'
import { USUAL, type Assumptions } from '@/lib/forestry/myDefaults/defaults'
import { bctsPlanOf } from '../block-planning/acquire/channels'
import { recordIdsOf } from '../block-planning/acquire/record'
import { isMapEvidence } from '@/lib/legal/ground/caseOffers'
import { unreviewedCandidates } from '../block-planning/crossings/candidates'
import { assessCase, crossingRollup } from '../block-planning/crossings/standing'
import { groundReadCurrent, groundReadOf } from '../block-planning/ground/record'
import type { Plan, ReviewCase } from '../block-planning/plan'
import { shapeSignature } from '../block-planning/records'
import {
  basinLimit,
  ecaPercent,
  grownFrom,
  isYoung,
  leaveUntil,
  MAX_VIEWPOINTS,
  overLimit,
  sizeLimit,
  type BlockFacts,
  type Neighbour,
  type TreatedStand,
} from './auto/facts'
import { BIG_TREED, DEFERRALS, RAREST } from './auto/deferrals'
import type { WaterBody } from './auto/water'
import type { HazardForm } from '@/lib/forestry/fireHazard/form'
import { isUnsoldBcts, LEAST_OVERLAP_HA, PUBLISHED } from './auto/published'
import { basinCuts, type NetArea } from './auto/notes'
import { commitmentsOf, textIdFor } from './commitments'
import { hazardAnswer } from './hazardAnswer'
import type { LawSection } from './law'
import { waterAnswer } from './waterAnswer'
import { TOPICS, topicIds, VERDICTS, type Ruling, type Topic, type Verdict } from './rulings'
import { selection, type Check, type Note } from './selection'
import * as say from './wording'
import { ha, joined, n1, pct, sentence } from './wording'

export interface Answer {
  topic: Topic
  verdict: Verdict
  /** The answer, in one or two plain sentences. */
  words: string
  /** More of what was found, where the words above leave it to a table or the information button. */
  more?: string
  /** What to do about it, when something is needed. */
  next?: string
  /** What the answer takes for granted. */
  assumes?: string
  /** The rule it answers. */
  law?: string
  /** The reviewer's answers in the legal review, or maps and measurements nobody has confirmed. */
  from: 'review' | 'maps'
  /** The mapped ground it falls short on, by instrument or layer: taking it out of the block mends it. */
  closed?: string[]
  /** Where to settle it. */
  open?: { review: LawSection } | { check: Check }
  /** Someone else may hold the right to cut here, which is settled before anything else matters. */
  contested?: true
  /** For streams and wetlands: each one whose zones reach the block. */
  water?: WaterBody[]
  /** For fire hazard: the form, as far as it can be scored from maps. */
  hazard?: HazardForm
  /** For the stewardship plan: each commitment that bears on the block. */
  commitments?: Commitment[]
  /** For the stewardship plan: the one the answer goes by, once it is known. */
  plan?: { id: string; amendment?: string; /** Several are in force here and no one has said which. */ guessed?: true }
  /** For the stewardship plan: the plans that could apply, when several do. */
  plans?: { id: string; amendment?: string }[]
}
export interface Commitment {
  id: string
  heading: string
  page: number
  url: string
  verdict: Verdict
  words: string
}

export type Given = Answer & {
  ruling?: Ruling
  /** The reviewer's answer was given for other ground, or over a different result. */
  stale?: boolean
  /** A planner knows it from the office, so it is kept aside and not counted. */
  known?: true
}
/** What a planner already knows about the unit before they draw a block. */
const KNOWN: readonly Topic[] = ['fsp', 'other']
/** Keeps those answers aside, unless the block falls short of one or its ground changed since it was answered. */
export const withoutKnown = (answers: Given[]): Given[] =>
  answers.map((a) =>
    KNOWN.includes(a.topic) && !a.stale && spoken(a).verdict !== 'short' ? { ...a, known: true as const } : a,
  )

export interface AnswerInputs {
  plan: Plan
  blockId: string
  scheduleId: string
  library: Pack[]
  /** The block's own facts, and those of every other block, for watersheds they share. */
  facts?: BlockFacts
  allFacts?: readonly BlockFacts[]
  /** Checks that still describe this block, worked out or saved. */
  notes?: readonly Note[]
  /** Gaps between plan blocks, in metres. */
  gap?: (a: string, b: string) => number
  net?: NetArea | null
  hasRoad?: boolean
  /** The road has a width, its own or the reviewer's usual one. */
  hasWidth?: boolean
  /** Plan texts that have loaded, by plan number. */
  texts?: readonly FspText[]
  /** What to take for granted, where the reviewer set their own. */
  assume?: Assumptions
  /** The plan the reviewer usually works under, used where several cover the block. */
  usualFsp?: string
  /** Count proposed big-treed old growth as something to settle, as the reviewer's defaults ask. */
  bigTreed?: boolean
}

/** Instruments the answers on land, parks, old growth, wildlife, water, views and the plan speak for. */
const SPOKEN_FOR = new Set([
  'private-land',
  'federal-land',
  'parcel-owner-unsettled',
  'tree-farm-licence',
  'woodlot-licence',
  'community-forest',
  'first-nations-woodland-licence',
  'park',
  'ecological-reserve',
  'protected-area',
  'special-purpose-area',
  'recreation-site',
  'ogma',
  'pg-cofa',
  'pg-non-legal-ogma-2009',
  'uwr-no-harvest',
  'uwr-conditional',
  'uwr-uncoded',
  'wha-no-harvest',
  'wha-conditional',
  'wha-uncoded',
  'federal-critical-habitat',
  'community-watershed',
  'fisheries-sensitive-watershed',
  'visual-quality-objective',
  'scenic-area',
  'fsp-forest-development-unit',
])
/** Everything else on the map that can bear on a harvest. A new catalogue entry lands here by itself. */
const OTHERS = GROUND_CATALOGUE.instruments.filter((i) => i.reach.harvest.state !== 'no-reach' && !SPOKEN_FOR.has(i.id))

/** What the surveys of a young opening found, said beside its size. */
const heightText = ({ trees }: Pick<Neighbour, 'trees'>) =>
  trees
    ? `, trees ${n1(trees.height)} m tall in ${trees.surveyed}${trees.projected ? `, likely 3 m by ${trees.from}` : ''}`
    : ''

/** The share of a view that can look altered, by objective: the ranges the legal review checks against. */
const ALTERED: [RegExp, number][] = [
  [/^(?:P$|preservation)/i, 0],
  [/^(?:PR$|partial)/i, 7],
  [/^(?:R$|retention)/i, 1.5],
  [/^(?:MM$|maximum)/i, 30],
  [/^(?:M$|modification)/i, 18],
]
/** Land a provincial licence does not reach, by the context layer that maps it. */
const OUTSIDE: Record<string, string> = {
  'treaty-lands': 'treaty land',
  'indian-reserves': 'an Indian reserve',
  'national-parks': 'a national park',
}
const OBJECTIVES: Record<string, string> = {
  P: 'Preservation',
  R: 'Retention',
  PR: 'Partial retention',
  M: 'Modification',
  MM: 'Maximum modification',
}

function reviewed(review: ReviewCase | undefined, library: Pack[]) {
  const facts = new Map<string, Scalar>()
  const raised = new Map<string, string>()
  if (review) {
    for (const [release, set] of Object.entries(review.sets))
      if (review.selected.includes(release))
        // One taken from the maps is no one's judgement: the answer goes on resting on the maps themselves.
        for (const f of set.facts)
          if (f.value !== null && !isMapEvidence(f.evidence)) facts.set(set.pack + ':' + f.id, f.value)
    try {
      for (const r of assessCase(review, library).report.releases)
        for (const f of r.findings) if (f.status === 'review_required') raised.set(r.pack.id + ':' + f.rule, f.title)
    } catch {
      // Review says so itself. The answers fall back to the maps.
    }
  }
  return { fact: (id: string) => facts.get(id), raised }
}

export function blockAnswers(input: AnswerInputs): Answer[] {
  const { plan, blockId, scheduleId, library, facts, notes = [], net, hasRoad, hasWidth, assume = USUAL } = input
  const chosen = selection(plan, blockId, scheduleId)
  if (!chosen) return []
  const { fact, raised } = reviewed(plan.reviews[blockId], library)
  // A read kept under the schedule in review serves this one only where both cut the same boundary.
  const footprint = shapeSignature(chosen.shape.geometry)
  const kept = [scheduleId, plan.reviewSchedule]
    .map((id) => groundReadOf(plan, blockId, id))
    .find((read) => read && read.footprint === footprint && groundReadCurrent(plan, read))
  const ground = kept ?? facts?.ground
  const at = (id: string) => ground?.instruments.find((i) => i.instrument === id)
  const year = chosen.year
  const gross = chosen.hectares
  const areaNet = (fact('bc.fppr:nar') as number | undefined) ?? net?.netHa
  const region = (fact('bc.fppr:region') as string | undefined) ?? facts?.place?.region
  const limit = sizeLimit(region)
  const answers: Answer[] = []
  const add = (topic: Topic, answer: Omit<Answer, 'topic' | 'from'> & { from?: Answer['from'] }) =>
    answers.push({ topic, from: 'maps', ...answer })

  const GROUND = { review: 'ground' } as const
  /** Instruments that lie on the block, those that could not be read, and the hectares they cover. */
  const lie = (ids: string[]) => {
    const rows = ids.flatMap((id) => at(id) ?? [])
    return {
      on: rows.filter((r) => r.features.length),
      unread: !ground || rows.length < ids.length || rows.some((r) => r.status !== 'read'),
    }
  }
  const unread = (what: string): Omit<Answer, 'topic' | 'from'> => ({
    verdict: 'settle',
    words: `${what} not been read for this block yet.`,
    next: 'Check the block above, or look in Review.',
    open: GROUND,
  })
  const areas = (rows: GroundInstrumentRead[], label: Parameters<typeof say.areasOf>[1], link?: string) =>
    say.listed(say.areasOf(rows, label), gross, link)
  const named = (f: { name: string; id: string }) => f.name || f.id
  const measured = (part: number) => say.measure(part, gross)
  /** Said beside what was found, when a layer that could add to it was not read in full. */
  const more = (...reads: { unread: boolean }[]) =>
    reads.some((r) => r.unread) ? ' Some of these records could not be read, so there may be more.' : ''

  // Land
  {
    const context = ground?.context ?? []
    const other = context.filter(
      (c) => ['treaty-lands', 'indian-reserves', 'national-parks'].includes(c.layer) && c.features.length,
    )
    const contextRead = ['treaty-lands', 'indian-reserves', 'national-parks'].every((id) =>
      context.some((c) => c.layer === id && c.status === 'read'),
    )
    const owned = lie(['private-land', 'federal-land', 'parcel-owner-unsettled'])
    const held = lie(['tree-farm-licence', 'woodlot-licence', 'community-forest', 'first-nations-woodland-licence'])
    const readAll = !owned.unread && contextRead
    const mix = say.landMix(
      owned.on.map((row) => ({
        what:
          row.instrument === 'private-land'
            ? say.privateLand(row)
            : row.instrument === 'federal-land'
              ? 'federal land'
              : 'land with no clear owner on record',
        ha: row.coveredHa,
      })),
      gross,
      readAll ? 'provincial Crown land' : 'land not read in full yet',
    )
    const licences = say.areasOf(held.on, say.licenceName)
    const oneLicence = licences.length === 1 && say.isWhole(licences[0].ha, gross)
    // The licence areas are read on their own, so which part of a mix they cover is not known.
    const inside = licences.length
      ? ' ' + say.sentence(joined(licences.map((l) => `${l.what} covers ${say.measure(l.ha, gross)}`))) + '.'
      : ''
    const said = fact('bc.land-status:land')
    const law = 'Forest Act and Forest and Range Practices Act, s. 1'
    const open = { review: 'block' } as const
    if (said === 'Crown land')
      add('land', { verdict: 'meets', words: 'Crown land, as you answered.', from: 'review', law, open })
    else if (said)
      add('land', {
        verdict: 'settle',
        words: `${String(said)}, as you answered.${said === LAND.both && owned.on.length ? ' On the maps, a' + mix.words.slice(1) : ''} Some or all of the forest practices rules may not reach it.`,
        next: 'Confirm who can authorize the harvest.',
        from: 'review',
        law,
        open,
      })
    else if (other.length)
      add('land', {
        verdict: 'short',
        // These can overlap each other and the parcels, so each is given alone and no remainder is worked out.
        words: `${joined(
          other.map(
            (c) =>
              `${say.measure(c.coveredHa, gross)} is ${OUTSIDE[c.layer]} (${say.some([...new Set(c.features.map(named))], 3)})`,
          ),
        )}. A provincial licence does not cover it.`,
        next: 'Move the boundary off that land.',
        closed: other.map((c) => c.layer),
        law,
        open: GROUND,
      })
    else if (owned.on.length)
      add('land', {
        verdict: 'settle',
        words: mix.words + inside,
        next: mix.mixed
          ? 'Split the block where the ownership changes, or confirm the right to harvest each part.'
          : 'Confirm ownership and the right to harvest.',
        assumes:
          (mix.mixed && readAll ? 'Ground with no such parcel mapped counts as provincial Crown land. ' : '') +
          'Maps are not title. A title search settles ownership.',
        law,
        open,
      })
    else if (held.on.length)
      add('land', {
        verdict: 'settle',
        words:
          (readAll ? 'No private or federal land is mapped here.' : 'Land ownership has not been read in full yet.') +
          (oneLicence ? ` The whole block is inside ${licences[0].what}.` : inside) +
          ' Normally only that licence’s holder can harvest inside it.' +
          more({ unread: held.unread }),
        contested: true,
        next: 'Say whose licence you are working under.',
        law,
        open,
      })
    else if (owned.unread || held.unread || !contextRead) add('land', unread('Land ownership has'))
    else
      add('land', {
        verdict: 'meets',
        words: 'Provincial Crown land, with no private land, reserve or area licence mapped on it.',
        assumes: 'Maps are not title. A title search settles ownership.',
        law,
        open: GROUND,
      })
  }

  // Parks and reserves
  {
    const closed = lie(['park', 'ecological-reserve'])
    const other = lie(['protected-area', 'special-purpose-area', 'recreation-site'])
    const law = 'Park Act and Ecological Reserve Act'
    if (closed.on.length)
      add('protected', {
        verdict: 'short',
        words:
          `${areas(closed.on, say.protectedName)}. Logging is not allowed there.` +
          (other.on.length ? ` Also ${areas(other.on, say.protectedName)}, which can restrict logging.` : '') +
          more(closed, other),
        next: 'Take that ground out of the block.',
        closed: closed.on.map((r) => r.instrument),
        law,
        open: GROUND,
      })
    else if (other.on.length)
      add('protected', {
        verdict: 'settle',
        words: `${areas(other.on, say.protectedName)}, which can restrict logging.` + more(closed, other),
        next: 'Read its terms before going further.',
        law,
        open: GROUND,
      })
    else if (closed.unread || other.unread) add('protected', unread('Parks and reserves have'))
    else add('protected', { verdict: 'meets', words: 'No park or reserve is mapped on the block.', law, open: GROUND })
  }

  // Old growth
  {
    const legal = lie(['ogma'])
    const candidate = lie(['pg-cofa', 'pg-non-legal-ogma-2009'])
    const law = 'Land use objectives, carried out through the stewardship plan'
    const units = ground?.context?.find((c) => c.layer === 'landscape-units')?.features.map(named) ?? []
    const unit = say.some([...new Set(units)], 3)
    // Many districts still harvest big-treed old growth, so on its own it is only mentioned.
    const { bigTreed } = input
    const kinds = facts?.deferrals?.kinds.filter((k) => k.ha >= LEAST_OVERLAP_HA) ?? []
    const counted = bigTreed ? kinds : kinds.filter((k) => k.what !== BIG_TREED)
    const aside = kinds.find((k) => !counted.includes(k))
    const total =
      counted.length === kinds.length
        ? facts?.deferrals?.ha
        : Math.min(
            facts!.deferrals!.ha,
            counted.reduce((sum, k) => sum + k.ha, 0),
          )
    const proposed = counted.length ? facts?.deferrals : undefined
    const deferred =
      proposed && `${measured(total!)} is proposed for old growth deferral as ${joined(counted.map((k) => k.what))}`
    const big = aside ? ` ${sentence(measured(aside.ha))} is ${BIG_TREED}, which is not counted.` : ''
    const checked =
      proposed && proposed.checkedHa >= LEAST_OVERLAP_HA
        ? ` A field check has confirmed ${ha(proposed.checkedHa)} of it as old growth.`
        : ''
    if (legal.on.length)
      add('oldGrowth', {
        verdict: 'short',
        words:
          `${areas(legal.on, say.oldGrowthName, 'in legal old growth area')}, set aside from harvest.` +
          (candidate.on.length
            ? ` Also ${areas(candidate.on, say.oldGrowthName, 'in candidate old forest area')}.`
            : '') +
          (deferred ? ` Also ${deferred}.` : '') +
          big +
          more(legal, candidate),
        next: 'Take it out, or show the order or your stewardship plan allows this cut.',
        closed: ['ogma'],
        law,
        open: GROUND,
      })
    else if (candidate.on.length)
      add('oldGrowth', {
        verdict: 'settle',
        words:
          `${areas(candidate.on, say.oldGrowthName, 'in candidate old forest area')}.` +
          (deferred ? ` Also ${deferred}.` : '') +
          big +
          more(legal, candidate),
        next: 'Check whether that ground counts towards the old forest you must keep.',
        law,
        open: GROUND,
      })
    else if (legal.unread || candidate.unread) add('oldGrowth', unread('Old growth areas have'))
    else if (deferred)
      add('oldGrowth', {
        verdict: 'settle',
        words: `No legal old growth area is mapped here, but ${deferred}.${checked}${big}`,
        next: 'Ask the district whether that ground is still deferred, or take it out.',
        assumes:
          'The map shows what was proposed in 2021 and field checks since. It does not say which deferrals are in force.',
        closed: [bigTreed ? DEFERRALS : RAREST],
      })
    else if (!facts?.deferrals)
      add('oldGrowth', {
        verdict: 'settle',
        words:
          'No legal old growth area is mapped here, but proposed deferral areas have not been read for this block yet.',
        next: 'Check the block above.',
        law,
        open: GROUND,
      })
    else
      add('oldGrowth', {
        verdict: 'meets',
        words:
          (big ? 'No old growth area, ancient forest or remnant' : 'No old growth area or proposed deferral') +
          ' is mapped on the block.' +
          big,
        assumes: `Only mapped areas are checked. Whether ${unit ? `the ${unit} landscape unit${new Set(units).size > 1 ? 's' : ''}` : 'the landscape unit'} keeps enough old forest is not worked out here. It is counted across the unit, and your stewardship plan says how it is met.`,
        law,
        open: GROUND,
      })
  }

  // Wildlife
  {
    const closed = lie(['uwr-no-harvest', 'wha-no-harvest'])
    const terms = lie(['uwr-conditional', 'uwr-uncoded', 'wha-conditional', 'wha-uncoded'])
    const federal = lie(['federal-critical-habitat'])
    const law = 'Government Actions Regulation orders'
    const coded = terms.on.filter((r) => r.instrument.endsWith('-conditional'))
    const uncoded = terms.on.filter((r) => r.instrument.endsWith('-uncoded'))
    const conditions = [
      coded.length && `${areas(coded, say.habitatName)}, where harvest has conditions`,
      uncoded.length && `${areas(uncoded, say.habitatName)}, where the map does not say what harvest is allowed`,
    ]
      .filter(Boolean)
      .join('. ')
    const critical = federal.on.length ? `${areas(federal.on, named, 'is federal critical habitat for')}` : ''
    if (closed.on.length)
      add('wildlife', {
        verdict: 'short',
        words:
          `${areas(closed.on, say.habitatName)}, where no harvest is allowed.` +
          (conditions ? ` Also ${conditions}.` : '') +
          (critical ? ` Also ${critical}.` : '') +
          more(closed, terms, federal),
        next: 'Take that ground out, or get an exemption.',
        closed: closed.on.map((r) => r.instrument),
        law,
        open: GROUND,
      })
    else if (terms.on.length)
      add('wildlife', {
        verdict: 'settle',
        words: conditions + '.' + (critical ? ` Also ${critical}.` : '') + more(closed, terms, federal),
        next: 'Read the order’s conditions and set the design to them.',
        law,
        open: GROUND,
      })
    else if (closed.unread || terms.unread) add('wildlife', unread('Wildlife areas have'))
    else if (federal.on.length)
      add('wildlife', {
        verdict: 'settle',
        words: `No provincial habitat order is mapped here, but ${critical}.` + more(federal),
        next: 'Ask the district how critical habitat affects this permit.',
        law: 'Species at Risk Act',
        open: GROUND,
      })
    else if (federal.unread) add('wildlife', unread('Federal critical habitat has'))
    else
      add('wildlife', {
        verdict: 'meets',
        words: 'No wildlife habitat order or federal critical habitat is mapped on the block.',
        law,
        open: GROUND,
      })
  }

  // Streams, wetlands and lakes
  add(
    'riparian',
    facts?.water
      ? waterAnswer(facts.water, gross, facts.relief)
      : { ...unread('Streams, wetlands and lakes have'), next: 'Check the block above.', open: undefined },
  )

  // Size
  {
    const law = 'Forest Planning and Practices Regulation, s. 64'
    const size = areaNet ?? gross
    const what = areaNet === undefined ? 'before roads come out' : `net of roads (${ha(gross)} before)`
    const own = fact('bc.fppr:nar') !== undefined && fact('bc.fppr:region') !== undefined
    const open = { review: 'block' } as const
    if (fact('bc.fppr:minor') === true)
      add('size', {
        verdict: 'none',
        words: 'You hold a minor tenure, which has no size limit.',
        from: 'review',
        law,
        open,
      })
    else if (!limit)
      add('size', {
        verdict: 'settle',
        words: 'The size limit depends on the forest region, which is not known yet.',
        next: 'Check the block above, or choose the region in Review.',
        law,
        open,
      })
    else if (size <= limit)
      add('size', {
        verdict: 'meets',
        words: `${ha(size)} ${what}, under the ${limit} ha limit in the ${region} region.`,
        from: own ? 'review' : 'maps',
        law,
        open,
      })
    else
      add('size', {
        verdict: 'short',
        words: `${ha(size)} ${what}, over the ${limit} ha limit in the ${region} region.`,
        next: 'Make it smaller. Larger is allowed for salvage, for a design that copies a natural disturbance, where 40% of the basal area stays, or where no point is far from standing trees.',
        from: own ? 'review' : 'maps',
        law,
        open,
      })
  }

  // Other companies' blocks
  {
    const published = facts?.published
    if (!published)
      add('published', {
        ...unread('Forest operations maps and cutting permits have'),
        next: 'Check the block above.',
        open: undefined,
      })
    else {
      const over = published.filter((b) => b.overlapHa >= LEAST_OVERLAP_HA)
      // The ground here is worked by a timber sales office, so its own published block is no surprise.
      const own = over.filter((b) => isUnsoldBcts(b) && facts.place?.operatingArea !== undefined)
      const others = over.filter((b) => !own.includes(b))
      const beside = published.filter((b) => b.overlapHa < LEAST_OVERLAP_HA && b.metres <= assume.beside)
      const block = (b: (typeof published)[number]) =>
        `${b.name}${b.final ? '' : ' (proposed)'}${b.permit ? `, under ${b.permit}` : ''}${b.year ? `, to start in ${b.year}` : ''}`
      const named = (b: (typeof published)[number]) => (b.company ? `${b.company} block ` : 'block ') + block(b)
      const holders = [...new Set(others.map((b) => b.company ?? `the holder of ${b.permit}`))]
      const next = beside.length
        ? ` Within ${assume.beside} m: ${say.some(
            beside.map((b) => `${named(b)} (${ha(b.ha)})`),
            3,
          )}. Cut first, ${beside.length === 1 ? 'it counts as an opening' : 'they count as openings'} beside this block.`
        : ''
      const already = own.length ? ` ${joined(own.map((b) => `${b.company} has published ${block(b)} here`))}.` : ''
      add('published', {
        // The planner may work for that company, so this is theirs to settle and not a failure.
        verdict: others.length ? 'settle' : 'meets',
        ...(others.length ? { contested: true as const } : {}),
        words:
          (others.length
            ? say.sentence(joined(others.map((b) => `${measured(b.overlapHa)} is also in ${named(b)}`))) + '.'
            : 'No other company has published a block or holds a cutting permit on this ground.') +
          already +
          next,
        ...(others.length
          ? { next: `Settle with ${joined(holders)} who cuts it, or take that ground out.`, closed: [PUBLISHED] }
          : {}),
        assumes:
          'From Forest Operations Maps and issued cutting permits. A block planned but not published is on neither. Licences to clear ground for other uses, and permits more than five years old, are left out.',
      })
    }
  }

  // Treated stands
  {
    const law = 'Guidance from the province’s silviculture investments map, not a legal limit'
    const treated = facts?.treated
    const leave = leaveUntil(treated)
    const what = (t: TreatedStand) =>
      `${measured(t.overlapHa)} ${t.what}${t.done ? ` in ${t.done}` : ''}` +
      (t.until ? `, to be left until ${t.until}` : '')
    if (!treated) add('treated', { ...unread('Treated stands have'), next: 'Check the block above.', open: undefined })
    else if (!treated.length)
      add('treated', { verdict: 'meets', words: 'No stand treated at public cost since 2011 is mapped here.', law })
    else {
      const early = leave && year !== null && year <= leave.year
      const asked = treated.find((t) => t.asks)?.asks
      add('treated', {
        verdict: early || asked ? 'settle' : 'meets',
        words:
          say.sentence(say.some(treated.map(what), 3)) +
          '.' +
          (early ? ` This schedule cuts it in ${year}.` : '') +
          (asked ? ` ${asked}` : ''),
        ...(early
          ? { next: `Cut it after ${leave.year}, or ask the district first.` }
          : asked
            ? { next: 'Check the stand against that before cutting it.' }
            : {}),
        law,
      })
    }
  }

  // Openings beside it
  {
    const law = 'Forest Planning and Practices Regulation, s. 65'
    const open = { review: 'block' } as const
    const said = fact('bc.fppr:adjacency')
    const assumes = `Openings within ${assume.beside} m count as beside it, and those under ${assume.greenUp} years old as not grown up, unless their surveys say when three quarters of them had trees 3 m tall. A new survey can change this.`
    if (said === false)
      add('beside', {
        verdict: 'meets',
        words: 'No harvested block is beside it, as you answered.',
        from: 'review',
        law,
        open,
      })
    else if (year === null)
      add('beside', { verdict: 'none', words: 'The block is not cut in this schedule.', law, open })
    else if (!facts?.neighbours)
      add('beside', {
        verdict: 'settle',
        words: 'Neighbouring cutblocks have not been read yet.',
        next: 'Check the block above.',
        law,
        open,
      })
    else {
      const near = facts.neighbours.filter((o) => o.metres <= assume.beside)
      const mapped = near.filter((o) => isYoung(o, year, assume.greenUp))
      const grown = near.filter((o) => year >= grownFrom(o, assume.greenUp))
      const planned = plan.blocks.flatMap((b) => {
        if (b.id === blockId) return []
        const other = selection(plan, b.id, scheduleId)!
        const near = (input.gap?.(blockId, b.id) ?? Infinity) <= assume.beside
        return near && other.year !== null && isYoung({ year: other.year }, year, assume.greenUp)
          ? [{ year: other.year, ha: other.hectares, name: b.name }]
          : []
      })
      // Ground logged already and drawn into the block again is one opening's, not two.
      const shared = mapped.reduce((sum, o) => sum + (o.insideHa ?? 0), 0)
      const total = [...mapped, ...planned].reduce((sum, o) => sum + o.ha, 0) + (areaNet ?? gross) - shared
      const count = mapped.length + planned.length
      const each = say.some(
        [
          ...planned.map((b) => ({ ...b, what: `${b.name} in this plan (${ha(b.ha)}, ${b.year})` })),
          ...mapped.map((o) => ({
            ...o,
            what: `one cut in ${o.year} (${ha(o.ha)}, ${o.insideHa ? `${ha(o.insideHa)} of it inside this block` : `${Math.round(o.metres)} m away`}${heightText(o)})`,
          })),
        ]
          .sort((a, b) => b.ha - a.ha)
          .map((o) => o.what),
        4,
      )
      const again = grown.filter((o) => o.insideHa)
      const recut = again.length
        ? ` ${sentence(joined(again.slice(0, 3).map((o) => `${ha(o.insideHa!)} of this block was logged in ${o.year}`)))}.`
        : ''
      const youngest = Math.max(...grown.map((o) => o.year))
      const seen = grown.filter((o) => o.trees && !o.trees.projected).length
      if (!count)
        add('beside', {
          verdict: 'meets',
          words:
            'No young opening is beside the block.' +
            (grown.length
              ? recut +
                ` ${grown.length === 1 ? 'The one' : `The youngest of the ${grown.length}`} beside it was cut in ${youngest}, ${year - youngest} years before this block.` +
                (seen
                  ? ` Surveys found trees 3 m tall in ${seen === grown.length ? (seen === 1 ? 'it' : 'all of them') : seen + ' of them'}.`
                  : '')
              : ''),
          assumes,
          law,
          open,
        })
      else if (!limit)
        add('beside', {
          verdict: 'settle',
          words: `${count} young ${count === 1 ? 'opening is' : 'openings are'} ${shared ? 'on or beside it' : 'beside it'}: ${each}. The limit depends on the forest region.`,
          assumes,
          law,
          open,
        })
      else
        add('beside', {
          verdict: total <= limit ? 'meets' : 'short',
          words: `${count} young ${count === 1 ? 'opening' : 'openings'} ${shared ? 'on or beside it' : 'beside it'}: ${each}. Together with this block’s ${ha(areaNet ?? gross)} that is ${ha(total)}, ${total <= limit ? 'within' : 'over'} the ${limit} ha limit.`,
          ...(total > limit
            ? {
                next: shared
                  ? 'Draw the ground already logged out of the block, then check again.'
                  : 'Wait until they grow up, make the block smaller, or show with a survey that they already have.',
              }
            : {}),
          assumes,
          law,
          open,
        })
    }
  }

  // Roads
  {
    const law = 'Forest Planning and Practices Regulation, s. 36'
    const open = { check: 'standards-unit-builder' } as const
    if (!hasRoad)
      add('access', {
        verdict: 'settle',
        words: 'No road is saved for this block, so the ground it takes is not known.',
        next: 'Design the road, or choose one from the project.',
        law,
        open: { check: 'road-design' },
      })
    else if (net) {
      const share = (100 * net.accessHa) / net.grossHa
      add('access', {
        verdict: share <= 7 ? 'meets' : 'short',
        words: `The road takes ${n2(net.accessHa)} ha, ${pct(share)} of the block at ${net.width} m wide. The limit is 7%, or ${n2(net.grossHa * 0.07)} ha.`,
        ...(share > 7
          ? {
              next: 'Shorten or narrow the road. More is allowed only when nothing else is practicable or the road serves timber beyond.',
            }
          : {}),
        assumes:
          (net.usual ? `The road has no width of its own, so ${net.width} m is used, as in your defaults. ` : '') +
          'Landings and pits also count towards the 7%. Add them if they stay after logging.',
        law,
        open,
      })
    } else
      add('access', {
        verdict: 'settle',
        words: hasWidth
          ? 'The road could not be measured inside the block. It may stop short of the boundary.'
          : 'The road has no width yet, so the ground it takes is not known.',
        next: hasWidth ? 'Open Net area to see why.' : 'Enter the road’s width under Roads.',
        law,
        open,
      })
  }

  // Wildlife trees
  {
    const left = fact('bc.fppr:retention-block') as number | undefined
    const period = fact('bc.fppr:retention-period') as number | undefined
    const enough = left !== undefined && left >= 3.5 && (period === undefined || period >= 7)
    add('retention', {
      verdict: left === undefined ? 'settle' : enough ? 'meets' : 'short',
      words:
        left === undefined
          ? `Leave at least ${n2(gross * 0.035)} ha of wildlife trees for this block (3.5%), and 7% across the blocks you finish in a year.`
          : `${pct(left)} of the block is left as wildlife trees; the least is 3.5%.` +
            (period === undefined ? '' : ` ${pct(period)} across the blocks you finish in the year; the least is 7%.`),
      ...(left === undefined
        ? { next: 'Mark the patches you will leave, then enter their share in Review.' }
        : enough
          ? {}
          : { next: 'Leave more trees standing.' }),
      ...(enough && period === undefined ? { assumes: 'The blocks you finish that year reach 7% together.' } : {}),
      from: left === undefined ? 'maps' : 'review',
      law: 'Forest Planning and Practices Regulation, s. 66',
      open: { review: 'block' },
    })
  }

  // Watershed
  {
    const law = 'Watershed orders and stewardship plan'
    const open = { check: 'eca' } as const
    const community = lie(['community-watershed'])
    const sensitive = lie(['fisheries-sensitive-watershed'])
    if (year === null) add('water', { verdict: 'none', words: 'The block is not cut in this schedule.', law, open })
    else if (!facts?.basins?.length)
      add('water', {
        verdict: 'settle',
        words: 'The watersheds this block is in have not been measured yet.',
        next: 'Check the block above.',
        law,
        open,
      })
    else {
      const rows = facts.basins.map((basin) => {
        const every = [facts, ...(input.allFacts ?? []).filter((f) => f !== facts)]
        const cuts = basinCuts(plan, scheduleId, every, basin)
        const percent = ecaPercent(basin, year, cuts, assume.recovery)
        const others = cuts.filter((c) => c.blockId !== blockId)
        return {
          basin,
          percent,
          before: ecaPercent(basin, year, [], assume.recovery),
          own: percent - ecaPercent(basin, year, others, assume.recovery),
          limit: basinLimit(basin),
        }
      })
      const over = rows.filter((r) => r.limit?.comparable && overLimit(r.limit, r.percent))
      const under = rows.filter((r) => r.limit?.comparable && !over.includes(r))
      const forestOnly = rows.filter((r) => r.limit && !r.limit.comparable)
      // Most assessment watersheds have no name on record, so their size is what tells two apart.
      const basinName = ({ name, ha }: (typeof rows)[number]['basin']) =>
        name === 'Assessment watershed'
          ? `the ${Math.round(ha).toLocaleString('en-CA')} ha assessment watershed here`
          : name.replace(/^Assessment watershed · (.+)$/, 'the $1 assessment watershed')
      const tell = (r: (typeof rows)[number]) =>
        `${pct(r.percent)} of ${basinName(r.basin)} would count as clearcut in ${year}` +
        (r.limit
          ? `, against a limit of ${r.limit.limit}%`
          : rows.some((o) => o.limit)
            ? ', with no limit on record'
            : '') +
        `, up from ${pct(r.before)} without this plan. This block adds ${r.own < 0.05 ? 'under 0.1%' : pct(r.own)}`
      const apart = plan.blocks.filter((b) => {
        const other = b.id === blockId ? undefined : selection(plan, b.id, scheduleId)
        return (
          other &&
          other.year !== null &&
          !input.allFacts?.some(
            (f) => f.basins && f.blockId === b.id && f.footprint === shapeSignature(other.shape.geometry),
          )
        )
      })
      const uncounted = apart.length
        ? ` ${say.some(
            apart.map((b) => b.name),
            3,
          )} ${apart.length === 1 ? 'has' : 'have'} not been checked, so ${apart.length === 1 ? 'its cut is' : 'their cuts are'} not counted.`
        : ''
      const assumes = `Cut and burned ground is taken to recover in a straight line over ${assume.recovery} years, over the whole basin.`
      const incomplete = facts.missing.some((m) => m.part === 'basins')
      if (over.length)
        add('water', {
          verdict: 'short',
          words: [...over, ...rows.filter((r) => !over.includes(r))].map(tell).join('. ') + '.' + uncounted,
          next: 'Cut later or smaller, or have a hydrologist measure it.',
          assumes,
          law,
          open,
        })
      else if (forestOnly.length || incomplete || (sensitive.on.length && !under.length))
        add('water', {
          verdict: 'settle',
          words: rows.map(tell).join('. ') + '.' + uncounted,
          next: forestOnly.length
            ? 'That limit counts forest land only. Have it measured that way.'
            : incomplete
              ? 'Some watershed boundaries could not be read. Check the block again.'
              : `The block is in the ${say.some(
                  sensitive.on.flatMap((r) => r.features.map(named)),
                  3,
                )} fisheries sensitive watershed. Check its order for a limit.`,
          assumes,
          law,
          open,
        })
      else if (under.length)
        add('water', { verdict: 'meets', words: rows.map(tell).join('. ') + '.' + uncounted, assumes, law, open })
      else if (community.on.length)
        add('water', {
          verdict: 'settle',
          words: `${areas(community.on, named)} community watershed. ${rows.map(tell).join('. ')}.${uncounted}`,
          next: 'Check your plan’s commitments for drinking water.',
          assumes,
          law,
          open,
        })
      else
        add('water', {
          verdict: sensitive.unread || community.unread ? 'settle' : 'none',
          words:
            (sensitive.unread || community.unread
              ? 'Watershed orders have not been read in full yet. '
              : `No order limits clearing in ${rows.length === 1 ? 'this watershed' : 'these watersheds'}. `) +
            rows.map(tell).join('. ') +
            '.' +
            uncounted,
          ...(sensitive.unread || community.unread ? { next: 'Check the block again.' } : {}),
          assumes,
          law,
          open,
        })
    }
  }

  // Streams
  {
    const rollup = crossingRollup(plan, blockId, scheduleId, library)
    const waiting = unreviewedCandidates(plan, blockId, scheduleId).length
    const waits = rollup.crossings.filter((c) => c.standing !== 'clear' && c.standing !== 'raised')
    const unanswered = say.some(
      waits.map((c) => c.record.label + (c.openQuestions ? ` (${count(c.openQuestions, 'question')} open)` : '')),
      4,
    )
    const found = waiting ? ` ${waiting} more found where the road meets mapped streams.` : ''
    const law = 'Water Sustainability Act and Forest Planning and Practices Regulation, ss. 55 and 56'
    const open = { review: 'crossings' } as const
    if (rollup.standing === 'clear' && !waiting)
      add('streams', {
        verdict: 'meets',
        words: `${rollup.crossings.length} ${rollup.crossings.length === 1 ? 'crossing' : 'crossings'} reviewed, with nothing left to fix.`,
        from: 'review',
        law,
        open,
      })
    else if (rollup.standing === 'raised')
      add('streams', {
        verdict: 'short',
        words: `${joined(rollup.worst.map((c) => c.record.label))} ${rollup.worst.length === 1 ? 'needs' : 'need'} an approval or a change.${unanswered && ` Not answered yet: ${unanswered}.`}${found}`,
        next: say.some([...new Set(rollup.worst.flatMap((c) => c.raised.map((r) => r.finding.title)))], 3) + '.',
        from: 'review',
        law,
        open,
      })
    else
      add('streams', {
        verdict: 'settle',
        words: rollup.standing
          ? `${count(rollup.crossings.length, 'crossing')} listed.${unanswered && ` Not answered yet: ${unanswered}.`}${found}`
          : waiting
            ? `${waiting} found where the road meets mapped streams.`
            : 'No stream crossing has been looked up for this block and its road.',
        next: rollup.standing || waiting ? 'Answer the questions for each crossing.' : 'Find crossings in Review.',
        law,
        open,
      })
  }

  // Views
  {
    const law = 'Forest Planning and Practices Regulation, ss. 1.1 and 9.2'
    const open = { check: 'visual-quality' } as const
    const vqo = lie(['visual-quality-objective'])
    const scenic = lie(['scenic-area'])
    // A block can lie across several objectives. The strictest one is what its view is held to.
    const codeOf = (f: { details: string[] }) =>
      f.details
        .find((d) => d.startsWith('Established VQO: '))
        ?.slice(17)
        .trim() ?? ''
    const allowed = (name: string) => ALTERED.find(([test]) => test.test(name))?.[1]
    const mapped = say.areasOf(vqo.on, (f) => OBJECTIVES[codeOf(f)] ?? codeOf(f)).filter((a) => a.what)
    const strictest = [...mapped].sort((a, b) => (allowed(a.what) ?? 100) - (allowed(b.what) ?? 100))[0]?.what
    const answered = fact('bc.omineca.visual-quality:vqo') as string | undefined
    const objective = answered ?? strictest
    const most = objective ? allowed(objective) : undefined
    const oneObjective = mapped.length === 1 && say.isWhole(mapped[0].ha, gross)
    const states = answered
      ? `The objective is ${answered.toLowerCase()}, as you answered.`
      : !mapped.length
        ? `${areas(scenic.on, () => 'a scenic area')} with no objective set.`
        : oneObjective
          ? `The objective is ${mapped[0].what.toLowerCase()} on the whole block.`
          : `The objective is ${joined(mapped.map((a) => `${a.what.toLowerCase()} on ${say.measure(a.ha, gross)}`))}.` +
            (mapped.length > 1 ? ` The strictest, ${strictest!.toLowerCase()}, is used here.` : '')
    const measured = notes.find((n) => n.tool === 'visual-quality' && !n.auto)?.summary
    const own = fact('bc.omineca.visual-quality:perspective') as number | undefined
    const altered = own ?? Number(measured?.match(/([\d.]+)% cumulative perspective alteration/)?.[1] ?? NaN)
    const tested = facts?.viewpoints?.filter((v) => v.seen !== undefined) ?? []
    const seen = tested.filter((v) => v.seen! > 0).sort((a, b) => b.seen! - a.seen!)
    const untested = (facts?.viewpoints?.length ?? 0) - tested.length
    // Only the nearest are read, so a full list may not be all there are.
    const which =
      (facts?.viewpoints?.length ?? 0) >= MAX_VIEWPOINTS
        ? 'nearest provincial viewpoints'
        : 'provincial viewpoints within 10 km'
    const left = untested ? ` ${count(untested, 'viewpoint')} could not be tested.` : ''
    const from = !facts?.viewpoints
      ? 'Provincial viewpoints have not been read yet.'
      : !facts.viewpoints.length
        ? 'No provincial viewpoint is mapped within 10 km.'
        : !tested.length
          ? `The ${facts.viewpoints.length} ${which} could not be tested.`
          : seen.length
            ? `Seen from ${seen.length} of the ${tested.length} ${which}: ${say.some(
                seen.map((v) => `${v.name} (${Math.round(v.seen!)}% of it, ${n1(v.metres / 1000)} km away)`),
                3,
              )}.${left}`
            : `Hidden by the ground from ${tested.length === 1 ? 'the one tested' : `all ${tested.length} tested`} of the ${which}.${left}`
    if (objective === 'None established' || (!vqo.unread && !vqo.on.length && !scenic.unread && !scenic.on.length))
      add('views', {
        verdict: 'none',
        words: 'No visual quality objective is mapped on the block.',
        from: objective ? 'review' : 'maps',
        law,
        open,
      })
    else if (objective && most !== undefined && Number.isFinite(altered))
      add('views', {
        verdict: altered <= most ? 'meets' : 'short',
        words: `${pct(altered)} of the view would look altered. ${objective} allows up to ${most}%.${answered || oneObjective ? '' : ' ' + states}`,
        ...(altered > most ? { next: 'Reshape the block, leave trees in the view, or cut in stages.' } : {}),
        from: own === undefined ? 'maps' : 'review',
        law,
        open,
      })
    else if (objective && tested.length && !seen.length && !untested)
      add('views', {
        verdict: 'meets',
        words: `${states} ${from}`,
        assumes: 'Only provincial viewpoints were tested. A highway, lake or community may matter too.',
        law,
        open,
      })
    else if (objective || scenic.on.length)
      add('views', {
        verdict: 'settle',
        words: `${states} ${from}`,
        next: 'Measure the view in Visual quality.',
        law,
        open,
      })
    else add('views', { ...unread('Visual objectives have'), law })
  }

  // Fire hazard after logging
  add(
    'hazard',
    year === null
      ? { verdict: 'none', words: 'The block is not cut in this schedule.' }
      : facts?.hazard
        ? hazardAnswer(facts, gross)
        : { ...unread('What the fire hazard form asks for has'), next: 'Check the block above.', open: undefined },
  )

  // Whatever else is mapped on the block, so nothing found goes unsaid
  {
    const law = 'Each order or tenure has its own terms'
    const rows = lie(OTHERS.map((i) => i.id))
    const label = (r: GroundInstrumentRead) => {
      const name = OTHERS.find((i) => i.id === r.instrument)!.label.replace(/ \(.*\)$/, '')
      const share = (100 * r.coveredHa) / gross
      if (share >= 0.05) return `${name} (${pct(Math.min(100, share))} of the block)`
      const near = r.near
      return near?.insideM
        ? `${name} (${Math.round(near.insideM).toLocaleString('en-CA')} m inside the block)`
        : near?.insideCount
          ? `${name} (${near.insideCount} inside the block)`
          : near?.nearM || near?.nearCount
            ? `${name} (within ${near.metres} m of the block)`
            : name
    }
    if (rows.on.length)
      add('other', {
        verdict: 'settle',
        words:
          `Also mapped here: ${joined([...rows.on].sort((a, b) => b.coveredHa - a.coveredHa).map(label))}.` +
          more(rows),
        next: 'See in Review what each one asks of a harvest.',
        law,
        open: GROUND,
      })
    else if (rows.unread) add('other', unread('Other orders and interests have'))
    else
      add('other', {
        verdict: 'meets',
        words: 'Nothing else that can limit logging is mapped on the block.',
        assumes: 'Orders and interests that are not on the public maps can still apply.',
        law,
        open: GROUND,
      })
  }

  answers.push(fspAnswer(input, ground, fact, answers))

  // Permits
  {
    // A block in a timber sale needs no cutting permit: Forest Act s. 52.02 lists the licences that do.
    const tenure = fact('bc.forest-permits:tenure')
    const bcts =
      tenure === undefined
        ? plan.blocks.find((b) => b.id === blockId)?.sale !== undefined
        : tenure === 'BC Timber Sales, under a timber sale licence'
    const steps: [string, string][] = [
      [bcts ? 'bcts-fom-notice' : 'fom-published', 'a forest operations map out for public review'],
      ['site-plan', 'a site plan'],
      ...(bcts ? [] : ([['cutting-permit', 'a cutting permit']] as [string, string][])),
    ]
    const left = steps.filter(([id]) => fact('bc.forest-permits:' + id) !== true).map(([, name]) => name)
    add('permits', {
      verdict: left.length ? 'settle' : 'meets',
      words: left.length
        ? `Before logging you still need ${joined(left)}.` +
          (bcts ? ' A timber sale licence needs no cutting permit.' : '')
        : `The operations map${bcts ? ' and site plan are' : ', site plan and cutting permit are'} in place, as you answered.`,
      ...(left.length ? { next: 'Mark each one in Review once you have it.' } : {}),
      from: left.length === steps.length ? 'maps' : 'review',
      law: `Forest and Range Practices Act, ss. 10 and ${bcts ? '15.2' : '15.1'}, and Forest Act, s. 52.02`,
      open: { review: 'block' },
    })
  }

  // Rules raised by the reviewer's own answers that no topic above speaks for.
  for (const [topic, id] of [
    ['size', 'bc.fppr:limit-40'],
    ['size', 'bc.fppr:limit-60'],
    ['retention', 'bc.fppr:retention-block'],
    ['retention', 'bc.fppr:retention-period'],
  ] as const)
    if (raised.has(id)) {
      const answer = answers.find((a) => a.topic === topic)!
      if (answer.verdict !== 'short')
        Object.assign(answer, {
          verdict: 'short',
          words: `Your answers in Review do not meet this rule: ${raised.get(id)}. ${answer.words}`,
          from: 'review',
        })
    }
  return topicIds.flatMap((id) => answers.find((a) => a.topic === id) ?? [])
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
const n2 = (value: number) => Number(value.toFixed(2)).toLocaleString('en-CA')

const FSP_FACTS = ['soils', 'timber', 'wildlife', 'water', 'landscape', 'stand', 'visual', 'heritage', 'other'] as const

function fspAnswer(
  { plan, blockId, facts, texts = [], usualFsp }: AnswerInputs,
  ground: GroundRead | undefined,
  fact: (id: string) => Scalar | undefined,
  answers: Answer[],
): Answer {
  const base = {
    topic: 'fsp' as const,
    law: 'Forest and Range Practices Act, ss. 3 and 21',
    open: { review: 'fsp' as const },
  }
  const stated = recordIdsOf(plan, blockId).fsp
  const units = plansInForce(ground)
  const ids = [...new Set((units ?? []).map((u) => u.fspId))]
  if (!stated && !units)
    return {
      ...base,
      from: 'maps',
      verdict: 'settle',
      words: 'Stewardship plans have not been read for this block yet.',
      next: 'Check the block above.',
    }
  const lapsed = [
    ...new Set(
      (unitsFromGroundRead(ground) ?? [])
        .filter((u) => !u.sliver)
        .map(
          (u) =>
            `FSP ${u.fspId} (${u.status === 'APPROVED' ? 'its term has ended' : (u.status ?? 'status not recorded').toLowerCase()})`,
        ),
    ),
  ]
  if (!stated && !ids.length)
    return {
      ...base,
      from: 'maps',
      verdict: 'short',
      words:
        'No approved stewardship plan in force is mapped over this block.' +
        (lapsed.length ? ` Mapped, but not in force: ${say.some(lapsed, 3)}.` : ''),
      next: 'A plan has to cover it before a permit. The map can be out of date, so check with the district.',
    }
  const coverOf = (fspId: string) =>
    Math.min(
      100,
      (units ?? []).filter((u) => u.fspId === fspId).reduce((sum, u) => sum + (u.sharePercent ?? 0), 0),
    )
  // BC Timber Sales works under its own plan in its operating areas.
  const own = facts?.place?.operatingArea ? ids.filter((id) => bctsPlanOf(id)) : []
  const usual = !stated && ids.length > 1 && usualFsp && ids.includes(usualFsp) ? usualFsp : undefined
  const id = stated?.id ?? (ids.length === 1 ? ids[0] : (usual ?? (own.length === 1 ? own[0] : undefined)))
  // The plan usually worked under is not here: worth a look before the other plan's commitments are.
  const elsewhere =
    !stated && usualFsp && !ids.includes(usualFsp) ? ` Your usual plan, FSP ${usualFsp}, is not mapped over it.` : ''
  if (!id) {
    const plans = ids.map((fspId) => ({ id: fspId, amendment: units!.find((u) => u.fspId === fspId)?.amendment }))
    return {
      ...base,
      from: 'maps',
      verdict: 'settle',
      words: `${plans.length} plans in force cover this block: ${joined(ids.map((i) => `FSP ${i} (${pct(coverOf(i))} of it)`))}.${elsewhere}`,
      next: 'Choose the one you are working under.',
      plans,
    }
  }
  const mine = (units ?? []).filter((u) => u.fspId === id)
  const amendment = stated?.amendment ?? mine[0]?.amendment
  const share = coverOf(id)
  const goesBy = { id, amendment, ...(!stated && ids.length > 1 ? { guessed: true as const } : {}) }
  const name = 'FSP ' + id + (amendment ? ', amendment ' + amendment : '')
  const chose = usual ? `You work under FSP ${usual} here, as in your defaults.` : elsewhere.trim() || undefined
  const covers = !mine.length
    ? 'is the plan you stated. It is not mapped over this block'
    : share >= 99.5
      ? 'covers the whole block'
      : `covers ${pct(share)} of the block`
  // The reviewer's own answers to what the plan asks come first.
  const said = FSP_FACTS.map((k) => fact('bc.forest-permits:fsp-' + k))
  const from = stated || said.some((v) => v !== undefined) ? ('review' as const) : ('maps' as const)
  if (said.some((v) => String(v ?? '').includes('falls short')))
    return {
      ...base,
      plan: goesBy,
      from: 'review',
      verdict: 'short',
      words: `${name} ${covers}, but you answered that the design falls short of one of its commitments.`,
      next: 'Change the design, or amend the plan.',
    }
  if (said.every((v) => v !== undefined))
    return {
      ...base,
      plan: goesBy,
      from: 'review',
      verdict: mine.length && share < 99.5 ? 'short' : 'meets',
      words: `${name} ${covers}, and you answered that the design carries out every commitment that bears on it.`,
    }
  if (mine.length && share < 99.5)
    return {
      ...base,
      plan: goesBy,
      from,
      verdict: 'short',
      words: `${name} ${covers}. The other ${pct(100 - share)} is outside it.`,
      assumes: chose,
      next: 'Pull the boundary inside the plan’s unit, or amend the plan.',
    }
  const text = texts.find((t) => t.fspId === textIdFor(id))
  const { list, held } = text
    ? commitmentsOf(text, amendment, mine, { answers, ground }, id)
    : { list: [], held: undefined }
  const commitments = list.length ? list : undefined
  // Where the text in force is not published, the last one held is worked from, and the answer says so.
  const other = text && text.fspId !== id
  const earlier = held !== undefined && (other || String(held) !== amendment)
  const readFrom = !earlier
    ? ''
    : other
      ? ` Read from FSP ${text.fspId}, the plan it appears to replace.`
      : ` Read from amendment ${held}, the latest PGMaps has.`
  const assumes =
    [
      earlier &&
        (other
          ? `FSP ${id} keeps what FSP ${text.fspId} says. Its own text is not published.`
          : `Amendment ${amendment ?? 'in force'} keeps what amendment ${held} says.`),
      chose,
    ]
      .filter(Boolean)
      .join(' ') || undefined
  const short = commitments?.filter((c) => c.verdict === 'short') ?? []
  const left = commitments?.filter((c) => c.verdict === 'settle') ?? []
  const answered = !commitments
    ? ''
    : left.length === commitments.length
      ? `${commitments.length} of its commitments bear on the block and still have to be read against it.`
      : `${commitments.length - left.length} of the ${commitments.length} commitments that bear on the block are answered below.`
  // Another plan's text is something to read, never a finding: it may say what this plan does not.
  if (short.length && !other)
    return {
      ...base,
      plan: goesBy,
      from,
      verdict: 'short',
      words: `${name} ${covers}, but the block falls short of ${short.length === 1 ? 'one of its commitments' : short.length + ' of its commitments'}: ${joined(short.map((c) => c.id))}.${readFrom}`,
      next: 'Change the design, or amend the plan.',
      assumes,
      commitments,
    }
  if (commitments && !left.length && mine.length && !other)
    return {
      ...base,
      plan: goesBy,
      from,
      verdict: 'meets',
      words: `${name} ${covers}, and the block fits the ${commitments.length} commitments PGMaps can check.${readFrom}`,
      assumes: ['Commitments PGMaps has not transcribed are carried out too.', assumes].filter(Boolean).join(' '),
      commitments,
    }
  return {
    ...base,
    plan: goesBy,
    from,
    verdict: 'settle',
    words:
      `${name} ${covers}. ` +
      (!commitments
        ? 'Its commitments are not in PGMaps, so they still have to be read against the block.'
        : answered + readFrom),
    next: !commitments
      ? 'Ask its holder or the district for the plan, then read its results and strategies.'
      : `Read the ${left.length === 1 ? 'commitment' : left.length + ' commitments'} left in ${name} and say how the block carries ${left.length === 1 ? 'it' : 'them'} out.`,
    assumes,
    commitments,
  }
}

/** The reviewer's own answers laid over the ones worked out. */
export function withRulings(
  answers: Answer[],
  rulings: readonly Ruling[],
  blockId: string,
  footprint: string,
): Given[] {
  return answers.map((answer) => {
    const ruling = rulings.find((r) => r.blockId === blockId && r.topic === answer.topic)
    if (!ruling) return answer
    return { ...answer, ruling, stale: ruling.footprint !== footprint || ruling.replaced !== answer.verdict }
  })
}
/** What an answer says now: the reviewer's words when they gave them. */
export const spoken = (a: Given) =>
  a.ruling ? { verdict: a.ruling.verdict, words: a.ruling.words } : { verdict: a.verdict, words: a.words }

/** The block's answer in words. `brief` counts what is left to settle, without naming it. */
export function overall(answers: Given[]): { verdict: Verdict; words: string; brief: string } {
  const said = answers.filter((a) => !a.known).map((a) => ({ label: TOPICS[a.topic], ...spoken(a) }))
  const aside = answers.filter((a) => a.known && spoken(a).verdict === 'settle')
  const short = said.filter((a) => a.verdict === 'short')
  const left = said.filter((a) => a.verdict === 'settle')
  if (short.length) {
    const words =
      `Not yet. The block falls short on ${joined(short.map((a) => a.label.toLowerCase()))}.` +
      (left.length ? ` ${left.length} more to settle.` : '')
    return { verdict: 'short', words, brief: words }
  }
  // A block in someone else's licence has nothing to be proud of yet, so that is said first.
  const contested = answers.filter((a) => a.contested && !a.ruling && !a.known && a.verdict === 'settle')
  if (contested.length) {
    const rest = left.length - contested.length
    const brief = `Someone else may have the right to cut here. Settle that first, under ${joined(contested.map((a) => TOPICS[a.topic]))}.`
    return {
      verdict: 'settle',
      words: brief + (rest ? ` ${rest} more to settle.` : ''),
      brief: brief + (rest ? ` ${rest} more to settle.` : ''),
    }
  }
  if (left.length) {
    const brief = `Nothing falls short so far. ${left.length} ${left.length === 1 ? 'thing is' : 'things are'} left to settle`
    return {
      verdict: 'settle',
      words: `${brief}: ${joined(left.map((a) => a.label.toLowerCase()))}.`,
      brief: brief + '.',
    }
  }
  if (aside.length) {
    const brief = 'Nothing falls short, and nothing is left to settle in what is counted here.'
    return {
      verdict: 'meets',
      words: `${brief} Still for you to settle: ${joined(aside.map((a) => TOPICS[a.topic].toLowerCase()))}.`,
      brief,
    }
  }
  const words = 'Yes. The block meets every rule checked here.'
  return { verdict: 'meets', words, brief: words }
}

/** The answers as text, for a download or a report. */
export function answersText(answers: Given[], schedule: string) {
  const total = overall(answers)
  return [
    'Does it meet the rules? · ' + schedule,
    total.words,
    ...answers.map((a) => {
      const { verdict, words } = spoken(a)
      const who = a.ruling
        ? `your answer, ${a.ruling.date}`
        : a.from === 'review'
          ? 'from your review'
          : 'from maps, not confirmed'
      const todo = a.ruling
        ? ''
        : (a.more ? ' ' + a.more : '') +
          (a.next ? ' Next: ' + a.next : '') +
          (a.assumes ? ' Assumes: ' + a.assumes : '')
      return `${TOPICS[a.topic]}: ${VERDICTS[verdict]}. ${words}${todo} (${who}${a.law ? '. ' + a.law : ''})`
    }),
  ].join('\n')
}
