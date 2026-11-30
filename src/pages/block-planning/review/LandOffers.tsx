import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { releaseKey, type Pack } from '../../../../packages/legal-rules/src/contract'
import type { Plan, ReviewCase } from '../plan'
import { groundReadCurrent, groundReadDate, groundReadOf, groundReadServes } from '../ground/record'
import { setFact } from '@/lib/legal/review/caseEdits'
import { landCandidates, LAND_STATUS_INSTRUMENT, MINERAL_TENURE_INSTRUMENT, type LandOffer } from './landCandidates'
import { MACKENZIE_INSTRUMENT, orderAreaCandidates } from './orderAreaCandidates'
import { mackenzieNeedsOriginalRecords, MACKENZIE_ORIGINAL_RECORDS } from '../oldForest/mackenzieEvidence'

const READ_FIRST =
  'Read On this ground, below, for mapped private and federal parcels, reserves, national parks, treaty land, licence areas and mineral tenures.'
const READ_AREAS_FIRST =
  'Read On this ground, below, for the landscape units, legal objectives, legal OGMAs and candidate old forest areas mapped on the block.'

/** A mapped candidate with **Use**, which answers the question and records what the answer rests on. */
function OfferLine({
  testId,
  readOn,
  shown,
  basis,
  answered,
  onUse,
  notes,
}: {
  testId: string
  readOn: string
  shown?: string
  basis?: string
  answered: boolean
  onUse: () => void
  notes: string[]
}) {
  return (
    <span className="block space-y-1" data-testid={testId}>
      {shown !== undefined && (
        <span className="flex flex-wrap items-center gap-2">
          <span>
            Mapped ({readOn}): <strong>{shown}</strong>. {basis}.
          </span>
          {answered ? (
            <span className="text-muted-foreground">Answered</span>
          ) : (
            <Button size="sm" variant="outline" onClick={onUse}>
              Use
            </Button>
          )}
        </span>
      )}
      {notes.map((n) => (
        <span key={n} className="block text-muted-foreground">
          {n}
        </span>
      ))}
    </span>
  )
}

/**
 * The land status and mineral title questions' hints, and those of the questions asking whether an
 * order covering part of the region reaches the block: what the block's current ground read offers,
 * each with **Use**, which answers the question and records what the answer rests on. Nothing is
 * answered without it.
 */
export function landOfferHints({
  plan,
  block,
  schedule,
  review,
  library,
  onChange,
}: {
  plan: Plan
  block: string
  schedule: string
  review: ReviewCase
  library: Pack[]
  onChange: (review: ReviewCase) => void
}): Partial<Record<string, ReactNode>> {
  const selected = (id: string) => library.find((p) => p.id === id && review.selected.includes(releaseKey(p)))
  const pack = selected(LAND_STATUS_INSTRUMENT)
  const mining = selected(MINERAL_TENURE_INSTRUMENT)
  const read = groundReadOf(plan, block, schedule)
  // A read speaks for the review's date only: one for that date, or today's map for a review dated today or later.
  const current = read && groundReadCurrent(plan, read) && groundReadServes(read, review.date) ? read : undefined
  const stale =
    read && !groundReadCurrent(plan, read)
      ? 'The block shape changed since the ground was read. '
      : read && !current
        ? `The ground was read for ${groundReadDate(read)}; this review is dated ${review.date}. `
        : ''
  const areas = areaHints()
  if (!pack && !mining) return areas
  const candidates = landCandidates(current)
  if (!candidates)
    return {
      ...areas,
      land: stale + READ_FIRST,
      'licence-area': stale + READ_FIRST,
      'mineral-title': stale + READ_FIRST,
    }
  const hint = (fact: LandOffer['fact'], target: Pack) => {
    const answered = review.sets[releaseKey(target)]?.facts.find((f) => f.id === fact)?.value
    const offer = candidates.offers.find((o) => o.fact === fact)
    const notes = candidates.notes.filter((n) =>
      fact === 'mineral-title'
        ? /mineral/i.test(n)
        : fact === 'land'
          ? !/licence|mineral/i.test(n)
          : /licence/i.test(n),
    )
    const shown = typeof offer?.value === 'boolean' ? (offer.value ? 'Yes' : 'No') : offer?.value
    return (
      <OfferLine
        testId={`land-offer-${fact}`}
        readOn={candidates.readOn}
        shown={offer ? shown : undefined}
        basis={offer?.basis}
        answered={answered === offer?.value}
        onUse={() =>
          offer &&
          onChange(setFact(review, target, fact, offer.value, `Mapped on ${candidates.readOn}: ${offer.basis}`))
        }
        notes={notes}
      />
    )
  }
  return {
    ...areas,
    ...(mining
      ? {
          'mineral-title': hint('mineral-title', mining),
          'in-production': 'Mineral Titles Online shows the title, its holder’s work and any Mines Act permit.',
          pit: 'A pit inside the road’s clearing is still a place dug for gravel or rock.',
        }
      : {}),
    ...(pack ? landHints(pack) : {}),
  }
  function landHints(pack: Pack): Partial<Record<string, ReactNode>> {
    return {
      land: hint('land', pack),
      'licence-area': hint('licence-area', pack),
      'managed-forest':
        'Not mapped publicly: the classification is BC Assessment’s, and the commitment the Private Managed Forest Land Council’s. Ask the owner or the council.',
      'timber-reserved': 'In the Crown grant and the title. ParcelMap BC holds no reservation.',
      'adjacent-crown': 'Read the parcels round the block on the map, or the survey plan.',
    }
  }

  /**
   * Whether an order that covers only part of the region reaches the block (`orderAreaCandidates`):
   * the Mackenzie order and its Wildlands units, the old growth release's district and TSA gates, the
   * Obo River and Fox order, Mugaha Marsh, the Prince George COFAs, a legal OGMA's order and the
   * provincial order's listed unit and emphasis, each under the release the review uses.
   */
  function areaHints(): Partial<Record<string, ReactNode>> {
    const area = orderAreaCandidates(current)
    const targets = [
      ['bc.mackenzie.biodiversity', ['applies', 'wildlands']],
      [
        'bc.omineca.old-growth',
        ['mackenzie-district', 'obo-fox', 'mugaha', 'pg-tsa', 'cofa', 'ogma-order', 'nsog-listed', 'nsog-emphasis'],
      ],
    ] as const
    const hints: Partial<Record<string, ReactNode>> = {}
    for (const [instrument, facts] of targets) {
      const target = selected(instrument)
      if (!target) continue
      for (const fact of facts) {
        if (!target.facts.some((f) => f.id === fact)) continue
        if (instrument === MACKENZIE_INSTRUMENT && mackenzieNeedsOriginalRecords(review)) {
          hints[fact] = MACKENZIE_ORIGINAL_RECORDS
          continue
        }
        if (!area) {
          hints[fact] = stale + READ_AREAS_FIRST
          continue
        }
        const offer = area.offers.find((o) => o.instrument === instrument && o.fact === fact)
        const answered = review.sets[releaseKey(target)]?.facts.find((f) => f.id === fact)?.value
        hints[fact] = (
          <OfferLine
            testId={`area-offer-${fact}`}
            readOn={area.readOn}
            shown={offer ? (typeof offer.value === 'string' ? offer.value : offer.value ? 'Yes' : 'No') : undefined}
            basis={offer?.basis}
            answered={offer !== undefined && answered === offer.value}
            onUse={() =>
              offer && onChange(setFact(review, target, fact, offer.value, `Mapped on ${area.readOn}: ${offer.basis}`))
            }
            notes={area.notes[`${instrument}:${fact}`] ?? []}
          />
        )
      }
    }
    return hints
  }
}
