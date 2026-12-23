import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { DisclosureCard, DisclosureRow } from '@/components/ui/disclosure'
import { CheckboxField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { EmptyHint } from '@/components/ui/result-list'
import { ExternalLink } from '@/components/ui/text-button'
import type { CandidateNation, SourceKey } from '../types'
import { sourceMeta } from '../data'
import { findNationProfile } from '../organizations/nations'
import { NationGuidance, NationWebsite } from './NationGuidance'

type Group = 'documented' | 'published' | 'context' | 'consultation'
const GROUPS: ReadonlyArray<{ id: Group; title: string; note: string }> = [
  {
    id: 'documented',
    title: 'Documented for this area',
    note: 'From a reviewed record or the local government’s own statement. Check which of these Nations hold this place.',
  },
  {
    id: 'published',
    title: 'Named in statements nearby',
    note: 'Organizations here name these Nations for their own sites. That corroborates; it does not decide this place.',
  },
  {
    id: 'context',
    title: 'Map overlaps and nearby communities',
    note: 'Reference maps, treaty and reserve records, and the nearest community office. None of them establishes territory.',
  },
  {
    id: 'consultation',
    title: 'Provincial consultation contacts',
    note: 'Who the Province would write to about a 15 km square. Often dozens of names; not whose territory it is.',
  },
]
const groupOf = ({ sources }: CandidateNation): Group =>
  sources.verified
    ? 'documented'
    : sources.published
      ? 'published'
      : sources.nativeLand || sources.treaty || sources.reserve || sources.local
        ? 'context'
        : 'consultation'

const standing = (candidate: CandidateNation) =>
  candidate.sources.verified
    ? candidate.confidence === 'strong'
      ? candidate.recognitionOnly
        ? 'Recognized in the statement, which does not say this is its territory'
        : 'Documented place relationship'
      : 'Reviewed context: confirm for this place'
    : candidate.sources.published
      ? 'Named by organizations here: review needed'
      : candidate.sources.nativeLand
        ? 'Map overlap: review needed'
        : candidate.sources.cad && groupOf(candidate) === 'consultation'
          ? 'Consultation contact: review needed'
          : 'Reference context: review needed'

export function CandidateNations({
  candidates,
  selectedIds,
  enabledSources,
  onToggle,
  selectionDisabledReason,
  renderEvidence,
  children,
}: {
  candidates: CandidateNation[]
  selectedIds: string[]
  enabledSources: Record<SourceKey, boolean>
  onToggle: (id: string) => void
  selectionDisabledReason?: string
  renderEvidence?: (id: string) => ReactNode
  /** What the selection rests on, shown between it and the other names. */
  children?: ReactNode
}) {
  const inputPrefix = useId()
  const pendingFocus = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (!pendingFocus.current) return
    document.getElementById(pendingFocus.current)?.focus({ preventScroll: true })
    pendingFocus.current = null
  }, [selectedIds])
  // Untouched groups open by themselves only while nothing is selected.
  const [opened, setOpened] = useState<Partial<Record<Group, boolean>>>({})
  const selected = candidates.filter((item) => selectedIds.includes(item.id))
  const additional = candidates.filter((item) => !selectedIds.includes(item.id))
  const isOpen = (group: Group) => opened[group] ?? (group !== 'consultation' && selected.length === 0)

  const row = (candidate: CandidateNation) => {
    const profile = findNationProfile({ id: candidate.id, names: [candidate.preferredName, candidate.name] })
    return (
      <li key={candidate.id} className="space-y-2 border-t py-3 first:border-t-0">
        <CheckboxField
          id={`${inputPrefix}-${candidate.id}`}
          checked={selectedIds.includes(candidate.id)}
          disabled={Boolean(selectionDisabledReason)}
          aria-label={`Include ${candidate.name}`}
          label={<span className="break-words text-sm font-medium">{candidate.name}</span>}
          inputClassName="size-4 touch:size-5"
          onCheckedChange={() => {
            // Keep the moved row in view for undo, with the keyboard still on it.
            pendingFocus.current = `${inputPrefix}-${candidate.id}`
            setOpened((value) => ({ ...value, [groupOf(candidate)]: true }))
            onToggle(candidate.id)
          }}
        />
        <div className="space-y-2 pl-6">
          <p className="text-xs text-muted-foreground">{standing(candidate)}</p>
          <div className="flex flex-wrap gap-1">
            {(Object.keys(candidate.sources) as SourceKey[])
              .filter((source) => enabledSources[source])
              .map((source) => (
                <Badge key={source} size="xs" tone={source === 'verified' ? 'success' : 'neutral'}>
                  {sourceMeta[source].label}
                </Badge>
              ))}
          </div>
          {candidate.pronunciation?.phonetic && (
            <p className="text-xs">
              Say it roughly: <span className="font-medium">{candidate.pronunciation.phonetic}</span>
            </p>
          )}
          {candidate.sources.verified && renderEvidence?.(candidate.id)}
          {profile && <NationWebsite profile={profile} />}
          {profile && selectedIds.includes(candidate.id) && <NationGuidance profile={profile} />}
          <DisclosureRow title="Source details" className="text-xs">
            <div className="space-y-2 text-xs leading-5">
              <p className="text-muted-foreground">{candidate.notes}</p>
              {(Object.keys(candidate.sources) as SourceKey[])
                .filter((source) => enabledSources[source])
                .map((source) => (
                  <p key={source} className="break-words">
                    <strong>{sourceMeta[source].label}:</strong> {candidate.sources[source]}
                  </p>
                ))}
              {candidate.pronunciation && (
                <p className="text-muted-foreground">
                  {candidate.pronunciation.caveat}{' '}
                  <ExternalLink href={candidate.pronunciation.sourceUrl}>
                    {candidate.pronunciation.sourceLabel}
                  </ExternalLink>
                </p>
              )}
              {candidate.sources.nativeLand && (
                <ExternalLink href="https://native-land.ca/">Native Land Digital and its sources</ExternalLink>
              )}
            </div>
          </DisclosureRow>
        </div>
      </li>
    )
  }
  return (
    <div className="space-y-3">
      <section className="rounded-md border bg-card p-4" aria-labelledby={`${inputPrefix}-selected`}>
        <h2 id={`${inputPrefix}-selected`} className="text-sm font-semibold">
          Selected Nations ({selected.length})
        </h2>
        {selectionDisabledReason && <InlineAlert className="mt-2">{selectionDisabledReason}</InlineAlert>}
        {selected.length > 0 && <ul className="mt-1">{selected.map(row)}</ul>}
        {!selected.length && candidates.length > 0 && !selectionDisabledReason && (
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Nothing is selected for you here, because no source documents a relationship with this exact place. Review
            the names below.
          </p>
        )}
        {!candidates.length && !selectionDisabledReason && (
          <EmptyHint className="mt-2">
            No Nations came from the sources that are on. Switch on more sources or check the address. An empty result
            does not mean there are no Indigenous relationships with this place.
          </EmptyHint>
        )}
      </section>
      {children}
      {GROUPS.map(({ id, title, note }) => {
        const items = additional.filter((item) => groupOf(item) === id)
        return (
          items.length > 0 && (
            <DisclosureCard
              key={id}
              title={`${title} (${items.length})`}
              open={isOpen(id)}
              onOpenChange={(open) => setOpened((value) => ({ ...value, [id]: open }))}
            >
              <p className="leading-5 text-muted-foreground">{note}</p>
              <ul>{items.map(row)}</ul>
            </DisclosureCard>
          )
        )
      })}
    </div>
  )
}
