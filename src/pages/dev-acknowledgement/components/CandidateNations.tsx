import { useId, useLayoutEffect, useRef, useState } from 'react'
import { DisclosureRow } from '@/components/ui/disclosure'
import { CheckboxField } from '@/components/ui/form-field'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import type { BuilderLocation } from '../builder'
import { sourceMeta } from '../data'
import { findNationProfile } from '../organizations/nations'
import { reasonFor } from '../reasons'
import type { CandidateNation, RelationshipGraph, SourceKey } from '../types'
import { NationLogo } from './NationLogo'

type Group = 'documented' | 'published' | 'context' | 'consultation'
const GROUPS: ReadonlyArray<{ id: Group; title: string; note?: string }> = [
  { id: 'documented', title: 'Named for the area' },
  { id: 'published', title: 'Named by organizations nearby' },
  {
    id: 'context',
    title: 'Only on a map or nearby',
    note: 'Reference maps, treaty and reserve records, and the nearest community office. None of them says whose territory this is.',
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

/** One Nation: its tick, its name and who names it. Everything else waits behind "Sources". */
function NationRow({
  id,
  candidate,
  location,
  graph,
  checked,
  disabled,
  enabledSources,
  onToggle,
}: {
  id: string
  candidate: CandidateNation
  location: BuilderLocation
  graph: RelationshipGraph | null
  checked: boolean
  disabled: boolean
  enabledSources: Record<SourceKey, boolean>
  onToggle: () => void
}) {
  const [open, setOpen] = useState(false)
  const profile = findNationProfile({ id: candidate.id, names: [candidate.preferredName, candidate.name] })
  const refs = new Set(
    location.match?.relationships
      .filter((relation) => relation.nationIds.includes(candidate.id))
      .flatMap((relation) => relation.sourceRefs) ?? [],
  )
  const said = candidate.pronunciation?.phonetic
  return (
    <li className="border-t py-2 first:border-t-0">
      <div className="flex min-w-0 items-start gap-3">
        <CheckboxField
          id={id}
          checked={checked}
          disabled={disabled}
          aria-label={`Include ${candidate.name}`}
          label={<span className="break-words text-sm font-medium">{candidate.name}</span>}
          description={reasonFor(candidate, location, graph)}
          inputClassName="size-4 touch:size-5"
          onCheckedChange={onToggle}
          className="min-w-0 flex-1"
        />
        <TextButton
          className="shrink-0 text-xs"
          aria-expanded={open}
          aria-controls={`${id}-sources`}
          aria-label={`Sources: ${candidate.name}`}
          onClick={() => setOpen(!open)}
        >
          Sources
        </TextButton>
      </div>
      {open && (
        <div id={`${id}-sources`} className="ml-6 mt-1.5 space-y-1.5 text-xs leading-5">
          {profile && <NationLogo profile={profile} />}
          {profile?.website && <ExternalLink href={profile.website}>{profile.canonical} website</ExternalLink>}
          {graph?.sources
            .filter((source) => refs.has(source.id))
            .map((source) => (
              <p key={source.id}>
                <ExternalLink href={source.url} className="break-words">
                  {source.title}
                </ExternalLink>
              </p>
            ))}
          {(Object.keys(candidate.sources) as SourceKey[])
            .filter((source) => source !== 'verified' && enabledSources[source])
            .map((source) => (
              <p key={source} className="break-words">
                <strong>{sourceMeta[source].label}:</strong> {candidate.sources[source]}
              </p>
            ))}
          {said && candidate.pronunciation && (
            <p>
              Said roughly “{said}”. Check with the Nation:{' '}
              <ExternalLink href={candidate.pronunciation.sourceUrl}>
                {candidate.pronunciation.sourceLabel}
              </ExternalLink>
            </p>
          )}
        </div>
      )}
    </li>
  )
}

export function CandidateNations({
  location,
  graph,
  candidates,
  selectedIds,
  enabledSources,
  disabled,
  onToggle,
}: {
  location: BuilderLocation
  graph: RelationshipGraph | null
  candidates: CandidateNation[]
  selectedIds: string[]
  enabledSources: Record<SourceKey, boolean>
  disabled: boolean
  onToggle: (id: string) => void
}) {
  const prefix = useId()
  const pendingFocus = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (!pendingFocus.current) return
    document.getElementById(pendingFocus.current)?.focus({ preventScroll: true })
    pendingFocus.current = null
  }, [selectedIds])
  // Untouched groups open by themselves only while nothing is ticked, and only the ones someone wrote down.
  const [opened, setOpened] = useState<Partial<Record<Group, boolean>>>({})
  const isOpen = (group: Group) =>
    opened[group] ?? (!selectedIds.length && (group === 'documented' || group === 'published'))
  const row = (candidate: CandidateNation) => (
    <NationRow
      key={candidate.id}
      id={`${prefix}-${candidate.id}`}
      candidate={candidate}
      location={location}
      graph={graph}
      checked={selectedIds.includes(candidate.id)}
      disabled={disabled}
      enabledSources={enabledSources}
      onToggle={() => {
        // The row moves between lists: keep its group open for undo, with the keyboard still on it.
        pendingFocus.current = `${prefix}-${candidate.id}`
        setOpened((value) => ({ ...value, [groupOf(candidate)]: true }))
        onToggle(candidate.id)
      }}
    />
  )
  const selected = candidates.filter((item) => selectedIds.includes(item.id))
  const rest = candidates.filter((item) => !selectedIds.includes(item.id))
  return (
    <>
      {selected.length > 0 && <ul aria-label="In your draft">{selected.map(row)}</ul>}
      <div className="divide-y border-t empty:hidden">
        {GROUPS.map(({ id, title, note }) => {
          const items = rest.filter((item) => groupOf(item) === id)
          if (!items.length) return null
          return (
            <DisclosureRow
              key={id}
              title={`${selected.length && id === 'documented' ? 'Also named for the area' : title} (${items.length})`}
              open={isOpen(id)}
              onOpenChange={(open) => setOpened((value) => ({ ...value, [id]: open }))}
              className="py-1 text-xs font-medium"
              contentClassName="font-normal"
            >
              {note && <p className="leading-5 text-muted-foreground">{note}</p>}
              <ul>{items.map(row)}</ul>
            </DisclosureRow>
          )
        })}
      </div>
    </>
  )
}
