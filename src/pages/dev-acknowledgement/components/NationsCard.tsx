import type { ReactNode } from 'react'
import { InlineAlert } from '@/components/ui/map-panels'
import { EmptyHint } from '@/components/ui/result-list'
import { TextButton } from '@/components/ui/text-button'
import type { BuilderLocation } from '../builder'
import type { OrgRecord } from '../organizations'
import type { CandidateNation, RelationshipGraph, SourceKey } from '../types'
import { CandidateNations } from './CandidateNations'
import { LocalStatements } from './LocalStatements'

export type LocationReview = {
  location: BuilderLocation
  candidates: CandidateNation[]
  selected: CandidateNation[]
  ready: boolean
}

/** Who is named at one place, who says so, and the words they were named in. */
export function NationsCard({
  review: { location, candidates, selected },
  graph,
  enabledSources,
  onSelect,
  onQuote,
  onRetry,
}: {
  review: LocationReview
  graph: RelationshipGraph | null
  enabledSources: Record<SourceKey, boolean>
  onSelect: (ids: string[]) => void
  onQuote: (org: OrgRecord) => void
  onRetry: () => void
}) {
  const selectedIds = selected.map((item) => item.id)
  const loading = location.status === 'loading'
  const failed = Object.values(location.lookups).some((item) => item.status === 'error')
  const unavailable = !loading && location.selectedIds?.some((id) => !candidates.some((item) => item.id === id))
  let intro: ReactNode = 'Each name says who gives it. Untick any that should not be in your draft.'
  if (!selected.length && candidates.length)
    intro = location.selectedIds
      ? 'Nobody is ticked. Tick the Nations your draft should name.'
      : 'No source names the Nations for this exact place, so none is ticked for you. These names come from wider areas and nearby places: check them, then tick the ones to recognize.'
  return (
    <section
      className="min-w-0 space-y-2 rounded-md border bg-card p-4"
      aria-label={`Nations: ${location.result.fullAddress}`}
    >
      <h2 className="break-words text-sm font-semibold">Nations named for {location.result.fullAddress}</h2>
      {loading && <InlineAlert loading>Checking who names whom here…</InlineAlert>}
      {!loading && candidates.length > 0 && <p className="text-xs leading-5 text-muted-foreground">{intro}</p>}
      {!loading && !candidates.length && (
        <EmptyHint>
          No Nations came from the sources that are on. That is a gap in the sources, not a sign that no Nation has a
          relationship with this place.
        </EmptyHint>
      )}
      {failed && (
        <div role="status">
          <InlineAlert tone="warning">
            Some sources could not be read. What was found is shown.{' '}
            <TextButton onClick={onRetry}>Try again</TextButton>
          </InlineAlert>
        </div>
      )}
      {unavailable && (
        <InlineAlert tone="warning">
          Some Nations you chose earlier are not in the sources that are on. Turn their sources on below, or{' '}
          <TextButton onClick={() => onSelect(selectedIds)}>keep only the ones shown</TextButton>.
        </InlineAlert>
      )}
      <CandidateNations
        location={location}
        graph={graph}
        candidates={candidates}
        selectedIds={selectedIds}
        enabledSources={enabledSources}
        disabled={loading}
        onToggle={(id) =>
          onSelect(selectedIds.includes(id) ? selectedIds.filter((value) => value !== id) : [...selectedIds, id])
        }
      />
      <LocalStatements location={location} open={!selected.length} onQuote={onQuote} />
    </section>
  )
}
