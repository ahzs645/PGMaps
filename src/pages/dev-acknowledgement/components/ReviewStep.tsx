import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { DisclosureCard } from '@/components/ui/disclosure'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, KeyValueRows } from '@/components/ui/map-panels'
import { EmptyHint } from '@/components/ui/result-list'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { compareNationSets } from '@/lib/acknowledgement/engine'
import type { BuilderLocation } from '../builder'
import type { OrgRecord } from '../organizations'
import type { CandidateNation, RelationshipGraph, SourceKey } from '../types'
import { CandidateNations } from './CandidateNations'
import { EvidenceLinks } from './EvidenceLinks'
import { LocalStatements } from './LocalStatements'

export type LocationReview = {
  location: BuilderLocation
  candidates: CandidateNation[]
  selected: CandidateNation[]
  ready: boolean
}

export function ReviewStep({
  reviews,
  active,
  graph,
  org,
  enabledSources,
  onSelectLocation,
  onSelectNations,
  onUseLocations,
  onRetry,
  sidebar,
}: {
  reviews: LocationReview[]
  active: LocationReview | undefined
  graph: RelationshipGraph | null
  org: OrgRecord | null
  enabledSources: Record<SourceKey, boolean>
  onSelectLocation: (id: string) => void
  onSelectNations: (ids: string[]) => void
  onUseLocations: () => void
  onRetry: () => void
  sidebar: ReactNode
}) {
  const location = active?.location
  const selectedIds = active?.selected.map((item) => item.id) ?? []
  const failed = location && Object.values(location.lookups).some((item) => item.status === 'error')
  const unavailable = location?.selectedIds?.some((id) => !active!.candidates.some((candidate) => candidate.id === id))
  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-3">
        <section className="space-y-2 rounded-md border bg-card p-4">
          <h2 className="text-sm font-semibold">Review each location</h2>
          {reviews.length > 0 ? (
            <>
              <p role="status" className="text-xs text-muted-foreground">
                {reviews.filter((item) => item.ready).length} of {reviews.length} locations ready.
              </p>
              <SelectField
                label="Reviewing location"
                value={location?.id ?? ''}
                onChange={(event) => onSelectLocation(event.target.value)}
              >
                {reviews.map((item, index) => (
                  <option key={item.location.id} value={item.location.id}>
                    {index + 1}. {item.location.result.fullAddress}
                  </option>
                ))}
              </SelectField>
            </>
          ) : (
            <EmptyHint>Add a location first, in step 1.</EmptyHint>
          )}
          {location?.status === 'loading' && <InlineAlert loading>Checking the sources for this location…</InlineAlert>}
          {failed && (
            <div role="status">
              <InlineAlert tone="warning">
                Some sources could not be read. What was found is shown below.{' '}
                <TextButton onClick={onRetry}>Retry sources</TextButton>
              </InlineAlert>
            </div>
          )}
          {unavailable && (
            <InlineAlert tone="warning">
              Some saved Nation selections are not in the sources that are on. Switch their sources on, or{' '}
              <TextButton onClick={() => onSelectNations(selectedIds)}>
                use only the currently available selections
              </TextButton>
              .
            </InlineAlert>
          )}
        </section>
        {org && (
          <InlineAlert title={`Your draft uses the names ${org.name} gives`}>
            <p>The locations below are for comparison.</p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <Button variant="outline" size="xs" touchSize="sm" onClick={onUseLocations}>
                Use individual location selections instead
              </Button>
              <ExternalLink href={org.sourceUrl}>Organization source</ExternalLink>
            </div>
          </InlineAlert>
        )}
        {active && location && (
          <>
            <CandidateNations
              key={location.id}
              candidates={active.candidates}
              selectedIds={selectedIds}
              enabledSources={enabledSources}
              onToggle={(id) =>
                onSelectNations(
                  selectedIds.includes(id) ? selectedIds.filter((value) => value !== id) : [...selectedIds, id],
                )
              }
              selectionDisabledReason={
                org
                  ? 'Organization wording uses its own list of names.'
                  : location.status === 'loading'
                    ? 'Wait for the source checks to finish.'
                    : undefined
              }
              renderEvidence={(id) => <EvidenceLinks location={location} graph={graph} nationId={id} />}
            >
              <LocalStatements location={location} />
            </CandidateNations>
            {org && (
              <DisclosureCard title="Compare the organization with this location">
                <KeyValueRows
                  rows={(() => {
                    const names = reviews.flatMap((item) => item.selected.map((candidate) => candidate.preferredName))
                    const { matched, missed, extra } = compareNationSets(org.acknowledges, [...new Set(names)])
                    return [
                      { label: 'Named by both', value: matched.join(', ') || 'None' },
                      { label: 'Only by the organization', value: missed.join(', ') || 'None' },
                      { label: 'Only at your locations', value: extra.join(', ') || 'None' },
                    ]
                  })()}
                />
              </DisclosureCard>
            )}
          </>
        )}
      </div>
      <aside className="min-w-0 space-y-3">{sidebar}</aside>
    </div>
  )
}
