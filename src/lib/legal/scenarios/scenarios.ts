/**
 * Example scenarios: cases a person can load to see the shared legal review work, in the legal
 * rules workbench (`/dev/legal-rules`) and in the legal review tool (`/dev/forestry/legal-review`).
 * Both read this one list, so a scenario reviews the same way in either place.
 *
 * Three kinds:
 *
 * - **Back-test** scenarios come from the public cases of the dated back-test
 *   (`docs/research/point-in-time-backtest-2026-11-28.md`, **Public cases**): Dry Creek and Lhtako
 *   Dene from the Forest Practices Board, and the back-test's own replay shape. The 22 harvested
 *   blocks of that back-test stay out of the repository; nothing here is taken from them.
 * - **Date checks** replay the recorded start dates of public RESULTS openings with no answers,
 *   to show which releases cover a date and which say so instead.
 * - **Worked examples** are invented blocks, a crossing, a view and a road, made to show one
 *   instrument's findings each. Their shapes are illustrative squares near Prince George.
 *
 * A scenario holds answers per instrument, never per release: `scenarioReview` picks each
 * instrument's release for the date (`releasesOn`, as a new case does) and keeps only the answers
 * that release asks in the same terms. Every answer is the scenario's, marked as such: a scenario
 * decides nothing, and `scenarios.test.ts` holds each one's "what to look for" to the evaluator.
 * DOM- and network-free.
 */
import type { Polygon } from 'geojson'
import type { Claim, FactSet, Pack, Scalar } from '../../../../packages/legal-rules/src/contract'
import { accepts, releaseKey } from '../../../../packages/legal-rules/src/contract'
import type { statusLabels } from '../../../../packages/legal-rules/engine/explain'
import { changeReviewDate, releasesOn } from '../review/releaseHistory'
import type { ReviewCase } from '../review/reviewCase'
import { REVIEW_SCOPES, type ReviewScopeId } from '../review/scopes'

export type ScenarioKind = 'backtest' | 'dates' | 'example'
export type FindingStatus = keyof typeof statusLabels

/** A date the scenario can be reviewed on, with what it is. */
export interface ScenarioDate {
  label: string
  date: string
}

/** One thing to look for: a rule of an instrument, on a date, and the status it reads. */
export interface ScenarioExpectation {
  date: string
  instrument: string
  rule: string
  status: FindingStatus
  /** When a claim is made: where the exception stands. */
  exception?: import('../../../../packages/legal-rules/engine/evaluate').ExceptionStanding
  /** What it shows, in a sentence. */
  note: string
}

export interface LegalScenario {
  id: string
  kind: ScenarioKind
  title: string
  scope: ReviewScopeId
  /** The date the scenario opens on. */
  date: string
  /** Other dates worth reviewing it on (a permit's issue date, a harvest's start). */
  dates?: ScenarioDate[]
  summary: string
  /** Where its figures come from, and what is invented. */
  provenance: string
  link?: { label: string; url: string }
  /** Answers by instrument id, then fact id. */
  answers: Record<string, Record<string, Scalar>>
  /** Evidence notes by instrument, then fact id; absent, the answer reads as the scenario's. */
  evidence?: Record<string, Record<string, string>>
  claims?: Record<string, Claim[]>
  expect: ScenarioExpectation[]
  /** Illustrative only: never the block's place. */
  shape?: Polygon
}

export const SCENARIO_KINDS: Record<ScenarioKind, { label: string; description: string }> = {
  backtest: {
    label: 'Back-test cases',
    description:
      'Public cases from the dated back-test of 28 November 2026, reviewed on their own dates. The 22 harvested blocks of that run stay outside the repository.',
  },
  dates: {
    label: 'Date checks',
    description:
      'Recorded start dates of public RESULTS openings, with no answers: which releases cover each date, and which say they do not.',
  },
  example: {
    label: 'Worked examples',
    description:
      'Invented cases, one instrument each, to show a finding being raised and traced to its provision. Shapes are illustrative squares near Prince George.',
  },
}

/** A small square near Prince George, `i` steps along a row: illustrative, never a block's place. */
function square(i: number): Polygon {
  const lon = -122.95 + (i % 4) * 0.09
  const lat = 53.98 - Math.floor(i / 4) * 0.06
  const d = 0.018
  return {
    type: 'Polygon',
    coordinates: [
      [
        [lon, lat],
        [lon + d * 1.6, lat],
        [lon + d * 1.6, lat - d],
        [lon, lat - d],
        [lon, lat],
      ],
    ],
  }
}

const FPB_DRY_CREEK = 'https://www.bcfpb.ca/wp-content/uploads/2016/12/IRC203-Dry-Creek.pdf#page=11'
const FPB_LHTAKO = 'https://www.bcfpb.ca/wp-content/uploads/2017/07/IRC207-Lhtako-Dene-Closing-Letter.pdf#page=3'
const RESULTS = 'https://catalogue.data.gov.bc.ca/dataset/results-openings-svw'
const BACKTEST_DOC = 'docs/research/point-in-time-backtest-2026-11-28.md'

/** Crown land, no area-based licence: what an ordinary block on a forest licence answers first. */
const CROWN_LAND = { land: 'Crown land', 'licence-area': 'None of these' }
const FOREST_LICENCE =
  'A forest licence, tree farm licence, community forest agreement, timber licence or major licence to cut'

export const SCENARIOS: LegalScenario[] = [
  {
    id: 'dry-creek',
    kind: 'backtest',
    title: 'Dry Creek: a 363 ha block on its recorded dates',
    scope: 'block',
    date: '2014-09-17',
    dates: [
      { label: 'Recorded start', date: '2013-06-24' },
      { label: 'Recorded end', date: '2014-09-17' },
    ],
    summary:
      'A large salvage-era cutblock the Forest Practices Board reported on. Its recorded start falls before the first stored FPPR window; on its end date the 40 ha size rule is raised, and the claimed salvage exception stays a claim.',
    provenance:
      'Region and dates from the Board report and the public RESULTS opening. 362.9 ha is the sum of two mapped standards-unit net areas, a sensitivity input only: the operative net area to be reforested was not verified.',
    link: { label: 'FPB/IRC/203, pp. 9–10', url: FPB_DRY_CREEK },
    answers: {
      'bc.fppr': { applicable: true, holder: true, minor: false, region: 'Kootenay Boundary', nar: 362.9 },
    },
    evidence: {
      'bc.fppr': {
        nar: 'Sensitivity input: two RESULTS standards units, 335.1 + 27.8 ha; not the verified NAR',
        region: 'Forest Practices Board report FPB/IRC/203',
      },
    },
    claims: {
      'bc.fppr': [
        {
          rule: 'limit-40',
          exception: 'salvage-or-natural',
          rationale:
            'The Board found stand-level design support but could not establish the landscape-level pattern the exception needs.',
        },
      ],
    },
    expect: [
      {
        date: '2014-09-17',
        instrument: 'bc.fppr',
        rule: 'limit-40',
        status: 'review_required',
        exception: 'proposed',
        note: 'On the recorded end the 40 ha size rule is raised; the salvage claim is kept beside it and clears nothing.',
      },
      {
        date: '2013-06-24',
        instrument: 'bc.fppr',
        rule: 'limit-40',
        status: 'outside_source_window',
        note: 'The recorded start is before the first stored FPPR window: not assessed, never "not applying".',
      },
    ],
  },
  {
    id: 'lhtako-dene',
    kind: 'backtest',
    title: 'Lhtako Dene: a size exception that needs a recorded approval',
    scope: 'block',
    date: '2017-07-01',
    summary:
      'A Cariboo block relying on an approved landscape-biodiversity strategy in the forest stewardship plan. The 60 ha size rule is raised; the exception reads decided only because an approval date is on file before the review date.',
    provenance:
      'The path is from the Board’s closure letter. The 75 ha net area, the review date and the approval date are invented to exercise the route; the letter gives neither.',
    link: { label: 'IRC-207 closure letter, p. 3', url: FPB_LHTAKO },
    answers: {
      'bc.fppr': { applicable: true, holder: true, minor: false, region: 'Cariboo', nar: 75 },
    },
    evidence: { 'bc.fppr': { nar: 'Invented for the scenario' } },
    claims: {
      'bc.fppr': [
        {
          rule: 'limit-60',
          exception: 'fsp-result',
          rationale: 'An approved landscape-level biodiversity strategy, as the Board describes.',
          decision: { by: 'Recorded plan approval (illustrative)', date: '2017-06-01' },
        },
      ],
    },
    expect: [
      {
        date: '2017-07-01',
        instrument: 'bc.fppr',
        rule: 'limit-60',
        status: 'review_required',
        exception: 'decided',
        note: 'Raised, with the approval recorded before the review date: the exception reads decided.',
      },
    ],
  },
  {
    id: 'backtest-replay',
    kind: 'backtest',
    title: 'The back-test’s replay: one block, its permit and harvest dates',
    scope: 'block',
    date: '2016-11-16',
    dates: [
      { label: 'Permit issued', date: '1999-06-01' },
      { label: 'Harvest started', date: '2016-11-16' },
      { label: 'Back-test baseline', date: '2026-11-17' },
    ],
    summary:
      'The shape the dated back-test replays each harvested block in: the same answers reviewed on the permit’s issue date, the harvest’s start and the baseline. A 1999 permit predates FRPA and is not assessed; the harvest date picks the 2014–2017 FPPR release.',
    provenance: `Invented answers in the back-test's format (an Omineca block of 75 ha), as its regression test uses; see ${BACKTEST_DOC}.`,
    answers: {
      'bc.fppr': { applicable: true, holder: true, minor: false, region: 'Omineca', nar: 75 },
      'bc.land-status': CROWN_LAND,
    },
    evidence: { 'bc.fppr': { nar: 'Invented net area for the replay' } },
    expect: [
      {
        date: '2016-11-16',
        instrument: 'bc.fppr',
        rule: 'limit-60',
        status: 'review_required',
        note: 'On the harvest date the dated FPPR release raises the 60 ha size rule.',
      },
      {
        date: '1999-06-01',
        instrument: 'bc.fppr',
        rule: 'limit-60',
        status: 'outside_source_window',
        note: 'A Forest Practices Code permit date: no release holds it, so the rule is not assessed.',
      },
      {
        date: '2026-11-17',
        instrument: 'bc.fppr',
        rule: 'limit-60',
        status: 'review_required',
        note: 'The baseline reads the same finding under the current release.',
      },
    ],
  },
  {
    id: 'results-dates',
    kind: 'dates',
    title: 'Public RESULTS openings: three recorded start dates',
    scope: 'block',
    date: '2018-10-01',
    dates: [
      { label: 'February 2018 start', date: '2018-02-10' },
      { label: 'October 2018 start', date: '2018-10-01' },
      { label: 'June 2024 start', date: '2024-06-10' },
    ],
    summary:
      'No answers at all: each date shows which releases hold it. In 2018 the dated FPPR releases cover the date and every rule waits on evidence; in June 2024 no stored FPPR release holds the date, so its rules read not assessed.',
    provenance:
      'Three recorded disturbance start dates from a bounded spot check of public RESULTS openings near Prince George. No opening, geometry or record is kept; the dates are not proof of harvest.',
    link: { label: 'DataBC RESULTS – Openings', url: RESULTS },
    answers: {},
    expect: [
      {
        date: '2018-10-01',
        instrument: 'bc.fppr',
        rule: 'limit-60',
        status: 'missing_evidence',
        note: 'Covered by the June 2018 FPPR release: the size rule waits on answers.',
      },
      {
        date: '2018-02-10',
        instrument: 'bc.fppr',
        rule: 'limit-60',
        status: 'missing_evidence',
        note: 'Covered by the January–June 2018 release read from the complete 2018 edition.',
      },
      {
        date: '2024-06-10',
        instrument: 'bc.fppr',
        rule: 'limit-60',
        status: 'outside_source_window',
        note: 'No stored FPPR release holds June 2024: not assessed, and said so.',
      },
    ],
  },
  {
    id: 'omineca-block',
    kind: 'example',
    title: 'Omineca block over 60 ha',
    scope: 'block',
    date: '2026-11-17',
    summary:
      'An ordinary block on Crown land under a forest licence, with a stewardship plan in its term and a cutting permit. Everything settles except the cutblock size: 63 ha is over the Omineca’s 60 ha.',
    provenance: 'Invented; the 63 ha net area is the pack authoring guide’s worked example.',
    answers: {
      'bc.land-status': CROWN_LAND,
      'bc.fppr': { applicable: true, holder: true, minor: false, region: 'Omineca', nar: 63 },
      'bc.forest-permits': {
        tenure: FOREST_LICENCE,
        'landscape-area': 'No',
        fdu: true,
        'fsp-standing': 'It is in its term',
        'site-plan': true,
        'cutting-permit': true,
        spa: false,
      },
      'bc.omineca.old-growth': {
        'ogma-order': 'No legal OGMA',
        'pg-tsa': true,
        cofa: false,
        'mackenzie-district': false,
        'nsog-listed': false,
      },
      'bc.omineca.visual-quality': { vqo: 'None established', 'scenic-no-vqo': false },
      'bc.block-crossings': { 'stream-changes': false },
    },
    expect: [
      {
        date: '2026-11-17',
        instrument: 'bc.fppr',
        rule: 'limit-60',
        status: 'review_required',
        note: '63 ha against the 60 ha limit: raised for review, with the exceptions the law lists beside it.',
      },
      {
        date: '2026-11-17',
        instrument: 'bc.omineca.old-growth',
        rule: 'cofa-old-forest',
        status: 'condition_not_triggered',
        note: 'No candidate old forest area is overlapped, so the COFA expectation is not triggered.',
      },
    ],
    shape: square(0),
  },
  {
    id: 'ogma-road',
    kind: 'example',
    title: 'A block and its road in a Dome–Slim old growth management area',
    scope: 'block',
    date: '2026-11-17',
    summary:
      'A 40 ha block that cuts into a legal OGMA of the 2002 Dome and Slim order, with no insect or disease need, and builds its road there although a route outside exists. The order allows neither.',
    provenance: 'Invented answers; the order and its condition are the stored transcription.',
    answers: {
      'bc.land-status': CROWN_LAND,
      'bc.fppr': { applicable: true, holder: true, minor: false, region: 'Omineca', nar: 40 },
      'bc.omineca.old-growth': {
        'ogma-order': 'Dome or Slim landscape unit (2002 order)',
        'ogma-forest-health': false,
        'ogma-road': true,
        'ogma-road-alternative': true,
        'pg-tsa': true,
        cofa: false,
        'mackenzie-district': false,
        'nsog-listed': false,
      },
    },
    expect: [
      {
        date: '2026-11-17',
        instrument: 'bc.fppr',
        rule: 'limit-60',
        status: 'condition_not_triggered',
        note: '40 ha is within the Omineca’s 60 ha, so the size rule settles.',
      },
      {
        date: '2026-11-17',
        instrument: 'bc.omineca.old-growth',
        rule: 'dome-slim-cutting',
        status: 'review_required',
        note: 'Cutting in the OGMA with no forest health need: raised under the 2002 order.',
      },
      {
        date: '2026-11-17',
        instrument: 'bc.omineca.old-growth',
        rule: 'dome-slim-road',
        status: 'review_required',
        note: 'A road in the OGMA where another practicable route exists: raised.',
      },
    ],
    shape: square(1),
  },
  {
    id: 'woodlot-private',
    kind: 'example',
    title: 'Private land inside a woodlot licence',
    scope: 'block',
    date: '2026-11-17',
    summary:
      'A block on the private land of a woodlot licence area, harvested by the holder. Land status routes the forest practices to the Woodlot Licence Planning and Practices Regulation, and says which findings are not the land’s.',
    provenance: 'Invented answers.',
    answers: {
      'bc.land-status': {
        land: 'Private land',
        'licence-area': 'A woodlot licence',
        'woodlot-holder': true,
        'managed-forest': false,
        'timber-reserved': false,
        'adjacent-crown': true,
      },
    },
    expect: [
      {
        date: '2026-11-17',
        instrument: 'bc.land-status',
        rule: 'woodlot-wlppr',
        status: 'review_required',
        note: 'The holder harvests in its woodlot licence area: the WLPPR governs, not the FPPR.',
      },
      {
        date: '2026-11-17',
        instrument: 'bc.land-status',
        rule: 'frpa-reach',
        status: 'review_required',
        note: 'Private land in a woodlot licence area is still reached by FRPA’s forest practices.',
      },
    ],
    shape: square(2),
  },
  {
    id: 'fish-culvert',
    kind: 'example',
    title: 'A culvert on a fish stream without fish passage',
    scope: 'crossing',
    date: '2026-11-17',
    summary:
      'A forest licence holder builds a road culvert on a fish-bearing stream, relying on the Water Sustainability Regulation’s FRPA route, but the culvert will not pass fish. Both crossing instruments raise findings.',
    provenance: 'Invented answers.',
    answers: {
      'bc.water-crossings': {
        'stream-changes': true,
        'route-forest': true,
        'forest-holder': true,
        'frpa-compliant': false,
        'engineer-required': false,
        'officer-terms': false,
      },
      'bc.fppr-crossings': {
        'authorized-person': true,
        builds: true,
        maintains: true,
        'built-as': 'A road',
        'is-stream': true,
        'listed-species': true,
        'activity-passage-effect': true,
        'built-after-1995': true,
        'crossing-passage-effect': true,
        'temporary-road-work': false,
        structure: 'Culvert',
      },
    },
    expect: [
      {
        date: '2026-11-17',
        instrument: 'bc.water-crossings',
        rule: 'forest-route',
        status: 'review_required',
        note: 'The §39(2) forest route needs FRPA compliance; the answers say the culvert falls short.',
      },
      {
        date: '2026-11-17',
        instrument: 'bc.fppr-crossings',
        rule: 'fish-passage-crossing',
        status: 'review_required',
        note: 'A crossing built after 1995 on a fish stream must not impede fish passage (FPPR §56(2)).',
      },
    ],
    shape: square(3),
  },
  {
    id: 'view-partial-retention',
    kind: 'example',
    title: 'A view over Partial retention, measured at 9.4%',
    scope: 'view',
    date: '2026-11-17',
    summary:
      'A block seen from a significant viewpoint in a Prince George District scenic area with a Partial retention objective. 9.4% alteration in perspective view is above the category’s 7% upper bound.',
    provenance: 'Invented measurement; the ranges are the order’s, read from the pack’s parameters.',
    answers: {
      'bc.omineca.visual-quality': {
        vqo: 'Partial retention',
        'vqo-order': 'Prince George District order (2005)',
        'scenic-no-vqo': false,
        perspective: 9.4,
      },
    },
    expect: [
      {
        date: '2026-11-17',
        instrument: 'bc.omineca.visual-quality',
        rule: 'over-partial-retention',
        status: 'review_required',
        note: '9.4% is above Partial retention’s 7%: raised against the measured perspective figure.',
      },
      {
        date: '2026-11-17',
        instrument: 'bc.omineca.visual-quality',
        rule: 'over-retention',
        status: 'outside_scope',
        note: 'The Retention range is not this view’s objective, so its rule is outside scope.',
      },
    ],
    shape: square(4),
  },
  {
    id: 'road-riparian',
    kind: 'example',
    title: 'A designed road along a riparian management area',
    scope: 'road',
    date: '2026-11-17',
    summary:
      'A new forest road with 120 m inside riparian management areas away from crossings, where a route outside them was available, and three cross-drain candidates left without a culvert.',
    provenance: 'Invented answers in the form the road designer measures them.',
    answers: {
      'bc.fppr-roads': {
        'authorized-person': true,
        'constructs-road': true,
        'rma-alongside': 120,
        'rma-higher-sediment': false,
        'rma-no-option': false,
        'rma-fill': false,
        'unrelieved-cross-drains': 3,
        'drainage-altered': false,
        'community-watershed': false,
      },
    },
    expect: [
      {
        date: '2026-11-17',
        instrument: 'bc.fppr-roads',
        rule: 'road-in-rma',
        status: 'review_required',
        note: '120 m inside riparian management areas with a route outside available (FPPR s. 50).',
      },
      {
        date: '2026-11-17',
        instrument: 'bc.fppr-roads',
        rule: 'surface-drainage',
        status: 'review_required',
        note: 'Three cross-drain candidates left without a culvert: natural drainage may change (s. 39).',
      },
    ],
    shape: square(5),
  },
]

export const scenarioById = (id: string) => SCENARIOS.find((s) => s.id === id)

/** Every date a scenario can be read on, its opening date first. */
export function scenarioDates(s: LegalScenario): ScenarioDate[] {
  const listed = s.dates ?? []
  return listed.some((d) => d.date === s.date) ? listed : [{ label: 'Scenario date', date: s.date }, ...listed]
}

export interface ScenarioReview {
  review: ReviewCase
  /** Answers the chosen releases do not ask in these terms, as `instrument fact` lines. */
  dropped: string[]
}

/** The fact set a scenario gives one release: only the facts it asks, only values it accepts. */
function scenarioSet(s: LegalScenario, pack: Pack, dropped: string[]): FactSet | undefined {
  const answers = s.answers[pack.id] ?? {}
  const facts: FactSet['facts'] = []
  for (const [id, value] of Object.entries(answers)) {
    const fact = pack.facts.find((f) => f.id === id)
    if (!fact || !accepts(fact, value)) {
      dropped.push(`${pack.id} ${id}`)
      continue
    }
    facts.push({ id, value, evidence: s.evidence?.[pack.id]?.[id] ?? `Scenario answer: ${s.title}` })
  }
  const claims = (s.claims?.[pack.id] ?? []).filter((c) =>
    pack.rules.some((r) => r.id === c.rule && r.exceptions?.some((x) => x.id === c.exception)),
  )
  if (!facts.length && !claims.length) return undefined
  return {
    format: 'pgmaps-legal-facts/v1',
    pack: pack.id,
    version: pack.version,
    source: `Example scenario: ${s.title}`,
    facts,
    ...(claims.length ? { claims } : {}),
  }
}

/**
 * The scenario as a review case on `date` (its own date by default): each instrument its scope
 * reviews takes the release holding the date, with the scenario's answers that release asks.
 */
export function scenarioReview(s: LegalScenario, library: readonly Pack[], date = s.date): ScenarioReview {
  const selected = releasesOn(date, REVIEW_SCOPES[s.scope].releases, library)
  const dropped: string[] = []
  const sets: ReviewCase['sets'] = {}
  for (const key of selected) {
    const pack = library.find((p) => releaseKey(p) === key)
    if (!pack) continue
    const set = scenarioSet(s, pack, dropped)
    if (set) sets[key] = set
  }
  return { review: { selected, date, sets }, dropped }
}

/**
 * A case moved to another of the scenario's dates. When the case still holds the scenario's own
 * answers it is rebuilt from the scenario, so every release asks its own questions; otherwise its
 * answers are carried as any date change carries them (`changeReviewDate`).
 */
export function replayOn(
  s: LegalScenario,
  review: ReviewCase,
  date: string,
  library: readonly Pack[],
  untouched: boolean,
): ReviewCase {
  if (untouched) return scenarioReview(s, library, date).review
  return changeReviewDate(review, date, REVIEW_SCOPES[s.scope].releases, library)
}

/** Status words for a scenario's expectations, as the review prints them. */
export const EXPECT_WORDS: Record<FindingStatus, string> = {
  review_required: 'Raised for review',
  condition_not_triggered: 'Not triggered',
  outside_scope: 'Outside rule scope',
  missing_evidence: 'Waiting on an answer',
  outside_source_window: 'Not assessed on this date',
}
