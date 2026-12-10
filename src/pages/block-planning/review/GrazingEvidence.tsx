import { Button } from '@/components/ui/button'
import { CalculationTable } from '@/components/ui/calculation-results'
import { InlineAlert } from '@/components/ui/map-panels'
import type { Pack } from '../../../../packages/legal-rules/src/contract'
import type { Block, MappedEvidence, Plan } from '../plan'
import { grazingEvidenceReadAtom, type GrazingReadState } from '../state/grazing'
import { usePanelRead } from '@/lib/state/web/hooks'
import {
  featureMeasure,
  formatHa,
  GROUP_LABELS,
  layerSummary,
  MAPPED_LAYER_INFO,
  mappedCurrent,
  measureLabel,
  NEAR_FOOTPRINT_METRES,
} from './grazingEvidence'
import { RANGE_INSTRUMENT, rangeReviewFor } from './rangeReview'

const IDLE: GrazingReadState = { status: 'idle' }

/**
 * Mapped evidence for the grazing review: on the reviewer's click, the ADA/SRA, range tenure,
 * Tantalis grazing and range plan layers read against the block shape the review is for, kept on the review
 * (`RangeReview.mapped`) with the footprint it was read for. Candidates to weigh beside the facts;
 * it answers none of them and never reaches the rule evaluation.
 */
export function GrazingEvidence({
  plan,
  block,
  schedule,
  library,
}: {
  plan: Plan
  block: Block
  schedule: string
  library: Pack[]
}) {
  const { state, start, cancel } = usePanelRead(grazingEvidenceReadAtom, IDLE)

  const { record } = rangeReviewFor(plan, block, schedule)
  const saved = plan.rangeReviews?.find((r) => r.block === block.id && r.schedule === schedule)
  const mapped: MappedEvidence | undefined = record.mapped ?? saved?.mapped
  const current = Boolean(record.mapped && mappedCurrent(record))
  const facts = library.find((p) => p.id === RANGE_INSTRUMENT)?.facts ?? []
  const factLabel = (id: string) => facts.find((f) => f.id === id)?.label

  return (
    <div className="space-y-2" data-testid="block-planning-grazing-evidence">
      <p className="text-xs font-medium">Mapped evidence</p>
      <p className="text-2xs text-muted-foreground">
        Reads DataBC’s agriculture development and settlement reserve areas, range tenures, Tantalis grazing tenures and
        Land Act §15–17 designations, and the public parts of the range plan (pastures, range developments and natural
        range barriers) against this block shape. Developments and barriers are measured inside the shape and within{' '}
        {NEAR_FOOTPRINT_METRES} m of its edge. What is found is a candidate to weigh when answering the facts below; it
        answers none of them, and what is not mapped can still be on the ground. The orders’ maps are a visual
        representation, not for legal purposes.
      </p>
      {state.status === 'reading' ? (
        <div className="flex items-center gap-2">
          <InlineAlert loading>
            {state.layer ? `Reading ${MAPPED_LAYER_INFO[state.layer].title.toLowerCase()}…` : 'Starting the read…'}
          </InlineAlert>
          <Button size="sm" variant="outline" onClick={cancel}>
            Cancel
          </Button>
        </div>
      ) : (
        <Button size="sm" variant="outline" onClick={() => start({ plan, block, schedule })}>
          {mapped ? 'Read them again' : 'Read mapped tenures and areas'}
        </Button>
      )}
      {state.status === 'failed' && <InlineAlert tone="error">{state.error}</InlineAlert>}
      {mapped && !current && (
        <InlineAlert tone="warning">
          The block shape changed since this read ({mapped.readOn}). Read it again before relying on it.
        </InlineAlert>
      )}
      {mapped &&
        mapped.layers.map((layer) => {
          const info = MAPPED_LAYER_INFO[layer.layer]
          const label = factLabel(info.fact)
          const also = info.alsoFact ? (factLabel(info.alsoFact) ?? `the fact ${info.alsoFact}`) : null
          return (
            <div key={layer.layer} className="space-y-1" data-testid={`grazing-evidence-${layer.layer}`}>
              {layer.features.length ? (
                <CalculationTable
                  caption={`${info.title} · read ${mapped.readOn} · ${formatHa(mapped.footprintHa)} ha footprint`}
                  rows={layer.features}
                  rowKey={(f) => `${f.group}:${f.id}:${f.name}`}
                  columns={[
                    { label: 'Feature', render: (f) => f.id },
                    { label: 'As DataBC names it', render: (f) => `${f.name} (${GROUP_LABELS[f.group]})` },
                    { label: measureLabel(layer.layer), render: (f) => featureMeasure(f, layer.marginM) },
                    { label: 'Details', render: (f) => f.details.join(' · ') },
                  ]}
                />
              ) : (
                <p className="text-xs">
                  <span className="font-medium">{info.title}:</span> {layerSummary(layer)}
                </p>
              )}
              {layer.status === 'truncated' && <InlineAlert tone="warning">{layerSummary(layer)}</InlineAlert>}
              {layer.features.length > 0 && layer.status !== 'truncated' && (
                <p className="text-2xs text-muted-foreground">{layerSummary(layer)}</p>
              )}
              <p className="text-2xs text-muted-foreground">
                Informs {label ? `“${label}”` : `the fact ${info.fact}`}
                {also ? ` and “${also}”` : ''}. {info.informs}
              </p>
            </div>
          )
        })}
    </div>
  )
}
