/**
 * What PGMaps can say of each commitment in a stewardship plan, for one block. The plan's results and
 * strategies are read by what they ask, one rule each below; one that no rule speaks for is left for the
 * reader. The plan's own words and pages are in `packages/legal-rules/catalogue/fsp/`.
 *
 * DOM- and network-free.
 */
import type { FspProvision, FspText } from '@/lib/legal/fspText'
import { fspDocumentOf, fspPageUrl, fspProvisionFor, fspStatedText, fspUnitOf } from '@/lib/legal/fspText'
import type { FspUnit } from '@/lib/legal/ground/fspUnits'
import type { GroundRead } from '@/lib/legal/ground/groundRecord'
import type { Answer, Commitment } from './answers'
import { TOPICS, type Topic } from './rulings'
import { joined } from './wording'

type Said = Pick<Commitment, 'verdict' | 'words'>
interface Block {
  answers: readonly Answer[]
  ground?: GroundRead
}

/** The commitment asks what the block's own answers already settle: the worst of them stands. */
function same(topics: Topic[], { answers }: Block): Said | undefined {
  const held = topics.flatMap((t) => answers.find((a) => a.topic === t) ?? [])
  const worst = (['short', 'settle', 'meets', 'none'] as const).find((v) => held.some((a) => a.verdict === v))
  return worst && { verdict: worst, words: 'See ' + joined(held.map((a) => TOPICS[a.topic].toLowerCase())) + '.' }
}

const settle = (words: string): Said => ({ verdict: 'settle', words })

/** Each kind of commitment PGMaps reads, in the order they are tried. */
const READINGS: { asks: (p: FspProvision) => boolean; answer: (block: Block, p: FspProvision) => Said | undefined }[] =
  [
    // The regulation's own limits on opening size and what is cut beside it.
    { asks: (p) => /ss\. 64 and 65/.test(p.heading), answer: (b) => same(['size', 'beside'], b) },
    // The regulation's own limits on ground disturbed and lost to roads.
    { asks: (p) => /ss\. 35 and 36/.test(p.heading), answer: (b) => same(['access'], b) },
    {
      asks: (p) => /exempt from specifying/.test(p.heading),
      answer: () => ({ verdict: 'none', words: 'The law lets the plan set nothing here.' }),
    },
    {
      // No more than 7% in permanent roads and landings, inside these areas only.
      asks: (p) => /^agriculture development areas/i.test(p.heading),
      answer: (b) => {
        const row = b.ground?.instruments.find((r) => r.instrument === 'omineca-ada-sra')
        if (row?.status !== 'read') return settle('Whether the block is in one of these areas has not been read.')
        return row.features.length ? same(['access'], b) : { verdict: 'none', words: 'The block is not in one.' }
      },
    },
    {
      asks: (p) => /another holder’s plan adopted/.test(p.heading),
      answer: () => settle('It follows another holder’s plan. Ask for that plan’s text.'),
    },
    {
      asks: (p) => p.topics.includes('landscape-biodiversity'),
      answer: (_, p) =>
        settle(
          'Measured over the whole reporting unit, not one block.' +
            (/patch|early seral|young/i.test(p.heading) ? ' Compare patches shows the trend.' : ''),
        ),
    },
    {
      // A clear map does not carry out a wildlife commitment, but closed habitat breaks one.
      asks: (p) => p.topics.includes('wildlife'),
      answer: (b) =>
        b.answers.some((a) => a.topic === 'wildlife' && a.verdict === 'short') ? same(['wildlife'], b) : undefined,
    },
  ]

function read(p: FspProvision, block: Block): Said {
  for (const { asks, answer } of READINGS) {
    const said = asks(p) && answer(block, p)
    if (said) return said
  }
  return settle('Read this one and say how the block carries it out.')
}

/**
 * A plan whose own text is not published, read by the last published one for the same ground. FSP 1067
 * starts the day before FSP 11's term ends. Its units carry the names of FSP 11's, and all but A and B have
 * the same mapped areas (read 22 December 2026). `units` pairs each with FSP 11's number for it. Unit B
 * came in with FSP 11's amendment 61, which the text held does not number, so nothing is read for it.
 */
const LAST_PUBLISHED: Record<string, { fspId: string; units: Record<string, number | null> }> = {
  '1067': { fspId: '11', units: { 25430: 1, 25433: 2, 25431: 3, 25432: 4, 25434: null } },
}
/** The plan whose text speaks for this one: its own, or the one it is read from. */
export const textIdFor = (planId: string) => LAST_PUBLISHED[planId]?.fspId ?? planId

/** The amendment's own text, or else the latest one before it that has been transcribed. */
export function heldText(text: FspText, amendment: string | undefined, planId = text.fspId) {
  // Another plan's amendment numbers say nothing of this one's, so its latest text is the one to read.
  if (planId !== text.fspId) return text.revisions.flatMap((r) => (r.text === 'catalogued' ? [r] : [])).at(-1)
  const which = fspStatedText(text, amendment)
  if (which.state === 'unstated') return
  return text.revisions
    .flatMap((r) => (r.text === 'catalogued' && r.amendment <= which.amendment ? [r] : []))
    .sort((a, b) => b.amendment - a.amendment)[0]
}

/** The plan's own numbers for the units mapped over the block. */
export const unitNumbers = (text: FspText, units: readonly FspUnit[], planId = text.fspId) =>
  units.flatMap((u) => {
    if (u.fspId !== planId) return []
    const last = LAST_PUBLISHED[planId]
    return (last ? last.units[u.fduId ?? ''] : fspUnitOf(text, u.fduId)) ?? []
  })

/** Each result or strategy that speaks for the block's unit, answered where the block's own answers settle it. */
export function commitmentsOf(
  text: FspText,
  amendment: string | undefined,
  units: readonly FspUnit[],
  block: Block,
  planId = text.fspId,
): { list: Commitment[]; held?: number } {
  const revision = heldText(text, amendment, planId)
  if (!revision) return { list: [] }
  const numbers = unitNumbers(text, units, planId)
  // Another plan's text says nothing of a unit it does not have.
  if (planId !== text.fspId && !numbers.length) return { list: [] }
  const list = revision.provisions
    .filter((p) => p.kind === 'result-or-strategy' && fspProvisionFor(p, numbers))
    .map((p) => ({
      id: p.id,
      heading: p.heading,
      page: p.page,
      url: fspPageUrl(fspDocumentOf(revision, p), p.page),
      ...read(p, block),
    }))
  return { list, held: revision.amendment }
}
