/**
 * A review's questions and findings under four headings by the kind of instrument each rule rests
 * on: Acts, Regulations, Orders, and Policy and letters (the owner's decision of 28 November 2026).
 * Within a heading they are grouped by release and provision as before (`topics.ts`).
 *
 * A rule's kind is its cited source's, read from the catalogue every time (`sourceKinds.ts`), never
 * stored. A release that cites several kinds of source (land status cites FRPA, the Forest Act, the
 * PMFLA and the WLPPR) has its rules under more than one heading. A question goes under the first
 * heading among the rules that ask it, so it is asked once, and one the release asks across
 * provisions stays under its whole case there. Policy and letters raise no finding
 * (`sourceKinds.test.ts`): under that heading each rule's `context` is shown beside the finding it
 * informs, with the heading that finding sits under. A rule of a kept release shipped before that
 * decision may still rest on policy; it stays under Policy and letters, where it was shipped.
 *
 * DOM- and network-free.
 */
import catalogue from '../../../../packages/legal-rules/catalogue/sources.json'
import versionIndex from '../../../../packages/legal-rules/catalogue/generated/versions/index.json'
import type { Pack } from '../../../../packages/legal-rules/src/contract'
import { contextBeside, type ShownContext } from '@/lib/legal/readingAids'
import {
  kindByUrl,
  packSourceGroup,
  SOURCE_GROUP_LABEL,
  SOURCE_GROUP_ORDER,
  type SourceGroup,
  type SourceKind,
} from '@/lib/legal/sourceKinds'
import type { Finding, Question } from './questions'
import { groupQuestions, topicSections, WHOLE_CASE, type TopicSection } from './topics'

/** A heading: one of the four kinds, or a source the catalogue does not hold (an installed release's). */
export type ReviewGroup = SourceGroup | 'uncatalogued'
export const REVIEW_GROUP_ORDER: readonly ReviewGroup[] = [...SOURCE_GROUP_ORDER, 'uncatalogued']
export const REVIEW_GROUP_LABEL: Record<ReviewGroup, string> = {
  ...SOURCE_GROUP_LABEL,
  uncatalogued: 'Sources not in the catalogue',
}

type KindOf = (url: string | undefined) => SourceKind | undefined
const catalogueKind: KindOf = kindByUrl(catalogue.sources, versionIndex.versions)

/** The heading a rule falls under, from the source its provision cites. */
export function ruleGroup(pack: Pack, rule: Pack['rules'][number], kindOf: KindOf = catalogueKind): ReviewGroup {
  return packSourceGroup(pack, rule.source, kindOf) ?? 'uncatalogued'
}

export interface ReleaseUnderGroup {
  pack: Pack
  /** Whether this is the release's first heading, where its summary and notices are shown. */
  first: boolean
  /** The headings the release's other rules are under, in order. */
  alsoUnder: ReviewGroup[]
  sections: TopicSection[]
}

/** A piece of policy or a letter shown beside the finding it informs, never one of its own. */
export interface BesideItem {
  pack: Pack
  finding: Finding
  /** The release's own context or a reading aid's (`readingAids.ts`). */
  context: ShownContext
  source: ShownContext['source']
  /** The heading the finding itself is under. */
  findingGroup: ReviewGroup
}

export interface KindGroup {
  group: ReviewGroup
  label: string
  releases: ReleaseUnderGroup[]
  /** Under Policy and letters only: each rule's context beside its finding. */
  beside: BesideItem[]
}

const rank = (g: ReviewGroup) => REVIEW_GROUP_ORDER.indexOf(g)

/**
 * The review's releases, in review order, under the headings of the rules they hold. A heading with
 * nothing under it is left out.
 */
export function kindGroups(
  releases: { pack: Pack; questions: Question[]; findings: Finding[] }[],
  caseLabel = WHOLE_CASE.label,
  /** `date`: the review's, for the reading aids beside a finding; none without it. */
  { kindOf = catalogueKind, date }: { kindOf?: KindOf; date?: string } = {},
): KindGroup[] {
  const groups = new Map<ReviewGroup, KindGroup>(
    REVIEW_GROUP_ORDER.map((g) => [g, { group: g, label: REVIEW_GROUP_LABEL[g], releases: [], beside: [] }]),
  )
  for (const { pack, questions, findings } of releases) {
    const of = new Map(pack.rules.map((r) => [r.id, ruleGroup(pack, r, kindOf)] as const))
    const present = [...new Set(of.values())].sort((a, b) => rank(a) - rank(b))
    const home = present[0] ?? 'act'
    // A question goes under the first heading among the rules that ask it.
    const questionGroup = (q: Question) =>
      q.rules
        .map((id) => of.get(id))
        .filter((g): g is ReviewGroup => !!g)
        .sort((a, b) => rank(a) - rank(b))[0] ?? home
    const shown = present.length ? present : [home]
    // A question the release's whole case holds (its rules span provisions) stays there under its heading.
    const shared = new Set(
      groupQuestions(pack, questions, caseLabel)
        .filter((g) => g.topic.id === WHOLE_CASE.id)
        .flatMap((g) => g.questions.map((q) => q.fact.id)),
    )
    for (const group of shown) {
      const subset: Pack = { ...pack, rules: pack.rules.filter((r) => of.get(r.id) === group) }
      groups.get(group)!.releases.push({
        pack,
        first: group === shown[0],
        alsoUnder: shown.filter((g) => g !== group),
        sections: topicSections(
          subset,
          questions.filter((q) => questionGroup(q) === group),
          findings.filter((f) => of.get(f.rule) === group),
          caseLabel,
          shared,
        ),
      })
    }
    for (const finding of findings) {
      const rule = pack.rules.find((r) => r.id === finding.rule)
      for (const context of rule ? contextBeside(pack, rule, date) : [])
        groups.get('policy')!.beside.push({
          pack,
          finding,
          context,
          source: context.source,
          findingGroup: of.get(finding.rule) ?? home,
        })
    }
  }
  return [...groups.values()].filter((g) => g.releases.length || g.beside.length)
}

/** Whether a finding is one a reviewer acts on now: raised, or waiting on an answer. */
export const isActive = (f: Finding) => f.status === 'review_required' || f.status === 'missing_evidence'
