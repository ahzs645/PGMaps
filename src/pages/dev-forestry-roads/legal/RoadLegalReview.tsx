import { useState } from 'react'
import { CaseReview, useLibrary } from '@/components/legal/CaseReview'
import { OfferHint } from '@/components/legal/OfferHint'
import { StyledSelect } from '@/components/ui/form-field'
import { hashKey } from '@/lib/hashKey'
import { defaults } from '@/lib/legal/library'
import { setFact } from '@/lib/legal/review/caseEdits'
import { releaseKey } from '../../../../packages/legal-rules/src/contract'
import type { CrossingRegister } from '../crossingRegister'
import type { RoadWorkspace } from '../useRoadWorkspace'
import {
  CROSSING_INSTRUMENTS,
  crossingCase,
  crossingCases,
  ENTERED_IN,
  ROAD_INSTRUMENTS,
  ROAD_MEASURES,
  roadCase,
  roadLegalMeasurements,
  roadOffers,
  withCrossingCase,
  withRoadCase,
} from './roadLegal'

/** The road's case and the chosen crossing's, each through the shared review. */
export default function RoadLegalReview({
  workspace,
  register,
  drainageStale,
}: {
  workspace: RoadWorkspace
  register: CrossingRegister
  drainageStale: boolean
}) {
  const { project, alignment, analysis, updateAlignment } = workspace
  const library = useLibrary(defaults)
  const record = alignment.legal
  const footprint = hashKey(JSON.stringify([alignment.points, alignment.curveDesign, alignment.mappedRoad]))
  const road = roadCase(record, undefined, library)
  const measurements = roadLegalMeasurements({
    analysis,
    context: project.context,
    register,
    drainage: {
      record: project.drainage?.records.find((r) => r.alignmentId === alignment.id),
      stale: drainageStale,
    },
  })
  const roadPack = library.find((p) => ROAD_INSTRUMENTS.includes(p.id) && road.selected.includes(releaseKey(p)))
  const offers = roadPack ? roadOffers(alignment) : []
  const setRoad = (review: typeof road) => updateAlignment((a) => ({ ...a, legal: withRoadCase(a.legal, review) }))
  const crossings = crossingCases(record, register)
  const [chosen, setChosen] = useState<string>(crossings.rows[0]?.row.id ?? '')
  const current = crossings.rows.find((c) => c.row.id === chosen)?.row ?? crossings.rows[0]?.row
  return (
    <div className="space-y-3" data-testid="road-legal-review">
      <section className="space-y-1">
        <h4 className="text-xs font-semibold">The road · {alignment.name}</h4>
        <CaseReview
          library={library}
          instruments={[...ROAD_INSTRUMENTS]}
          review={road}
          onChange={setRoad}
          measurements={measurements}
          measures={ROAD_MEASURES}
          enteredIn={ENTERED_IN}
          caseLabel="Whole road"
          approvalFootprint={footprint}
          hints={Object.fromEntries(
            offers.map((offer) => [
              offer.fact,
              <OfferHint
                key={offer.fact}
                testId={`road-legal-offer-${offer.fact}`}
                shown={offer.value ? 'Yes' : 'No'}
                basis={offer.basis}
                answered={
                  road.sets[releaseKey(roadPack!)]?.facts.find((f) => f.id === offer.fact)?.value === offer.value
                }
                onUse={() => setRoad(setFact(road, roadPack!, offer.fact, offer.value, offer.basis, ENTERED_IN))}
              />,
            ]),
          )}
          testId="road-legal-road"
        />
      </section>
      <section className="space-y-1">
        <h4 className="text-xs font-semibold">Stream crossings</h4>
        {crossings.rows.length ? (
          <>
            <StyledSelect
              aria-label="Crossing reviewed"
              className="h-7 w-full text-xs"
              value={current?.id ?? ''}
              onValueChange={setChosen}
              options={crossings.rows.map(({ row, kept }) => ({
                value: row.id,
                label: `${row.name} · ${Math.round(row.chainage)} m${kept ? ' · recorded' : ''}`,
              }))}
            />
            {current && (
              <CaseReview
                key={current.id}
                library={library}
                instruments={[...CROSSING_INSTRUMENTS]}
                review={crossingCase(record, current.id, library)}
                onChange={(review) =>
                  updateAlignment((a) => ({ ...a, legal: withCrossingCase(a.legal, current.id, review) }))
                }
                measurements={[]}
                measures={[]}
                enteredIn={ENTERED_IN}
                caseLabel="Whole crossing"
                approvalFootprint={`${footprint}:${current.id}:${current.chainage}`}
                testId="road-legal-crossing"
              />
            )}
          </>
        ) : (
          <p className="text-xs text-muted-foreground">No mapped stream crosses the road.</p>
        )}
        {crossings.modelledOnly > 0 && (
          <p className="text-2xs text-muted-foreground">
            {crossings.modelledOnly} modelled crossing{crossings.modelledOnly === 1 ? ' has' : 's have'} no mapped
            stream: add the stream to review it here, since a modelled flow line&apos;s place changes with each run.
          </p>
        )}
        {crossings.offRoad.length > 0 && (
          <p className="text-2xs text-muted-foreground" data-testid="road-legal-off-road">
            {crossings.offRoad.length} recorded crossing review{crossings.offRoad.length === 1 ? ' is' : 's are'} for a
            crossing no longer on this road; kept with the road, never moved to another crossing.
          </p>
        )}
      </section>
    </div>
  )
}
