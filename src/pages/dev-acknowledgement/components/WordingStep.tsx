import type { ReactNode } from 'react'
import { SelectField } from '@/components/ui/form-field'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import type { AcknowledgementPurpose } from '@/lib/acknowledgement/engine'
import type { BuilderLocation } from '../builder'
import type { OrgRecord } from '../organizations'
import { findNationProfile, type NationRegistryEntry } from '../organizations/nations'
import type { RelationshipGraph } from '../types'
import { DraftEditor } from './DraftEditor'
import { EvidenceLinks } from './EvidenceLinks'
import { LanguageReferences } from './LanguageReferences'
import { NationGuidance, NationWebsite } from './NationGuidance'
import type { LocationReview } from './ReviewStep'
import { TemplatePrompts } from './TemplatePrompts'
import { WordingOptionsControls, type WordingOptionsControlsProps } from './WordingOptionsControls'

type SourceLink = { title: string; url: string }

function PurposeControls({
  purpose,
  onPurposeChange,
  locations,
  venueId,
  selectedVenueId,
  onVenueChange,
}: {
  purpose: AcknowledgementPurpose
  onPurposeChange: (purpose: AcknowledgementPurpose) => void
  locations: BuilderLocation[]
  venueId: string | null
  selectedVenueId: string | undefined
  onVenueChange: (id: string) => void
}) {
  const venueGone = venueId && !locations.some((location) => location.id === venueId)
  return (
    <div className="space-y-2">
      <SelectField
        label="What is this acknowledgment for?"
        aria-label="Acknowledgment purpose"
        value={purpose}
        onChange={(event) => onPurposeChange(event.target.value as AcknowledgementPurpose)}
        description={
          purpose === 'venue'
            ? 'Only the chosen venue contributes to this draft.'
            : 'Each location keeps its own Nations, treaty context and territorial wording.'
        }
      >
        <option value="venue">One event venue</option>
        <option value="operations">Work or operations at these locations</option>
        <option value="distributed">Participants joining from different locations</option>
      </SelectField>
      {purpose === 'venue' && locations.length > 1 && (
        <SelectField
          label="Event venue"
          aria-label="Event venue"
          value={selectedVenueId ?? ''}
          onChange={(event) => onVenueChange(event.target.value)}
        >
          {venueGone && <option value={venueId}>Choose a venue</option>}
          {locations.map((location) => (
            <option key={location.id} value={location.id}>
              {location.result.fullAddress}
            </option>
          ))}
        </SelectField>
      )}
    </div>
  )
}

const Links = ({ sources }: { sources: SourceLink[] }) => (
  <ul className="space-y-1">
    {sources.map((source) => (
      <li key={source.url}>
        <ExternalLink href={source.url}>{source.title}</ExternalLink>
      </li>
    ))}
  </ul>
)

function NationsSay({ org, reviews }: { org: OrgRecord | null; reviews: LocationReview[] }) {
  const named = org
    ? org.acknowledges.map((name) => ({ id: undefined, names: [name] }))
    : reviews.flatMap((item) =>
        item.selected.map(({ id, preferredName, name }) => ({ id, names: [preferredName, name] })),
      )
  const profiles = [...new Set(named.map(findNationProfile))].filter((item): item is NationRegistryEntry =>
    Boolean(item?.website || item?.guidance),
  )
  if (!profiles.length) return null
  // Nations with something to say about acknowledgment first; the rest are a place to ask.
  profiles.sort((a, b) => Number(Boolean(b.guidance)) - Number(Boolean(a.guidance)))
  return (
    <section className="space-y-2 rounded-md border bg-card p-3" aria-labelledby="ack-nations-say">
      <h2 id="ack-nations-say" className="text-sm font-semibold">
        What the Nations say
      </h2>
      <p className="text-xs leading-5 text-muted-foreground">
        {profiles[0].guidance
          ? 'Quoted from each Nation. Follow its wording over the draft’s where they differ.'
          : 'No guidance on acknowledgment is on record for these Nations. Their own sites are the place to check.'}
      </p>
      {profiles.map((profile) => (
        <div key={profile.canonical} className="space-y-2 border-t pt-2">
          <p className="break-words text-xs font-semibold">{profile.canonical}</p>
          <NationGuidance profile={profile} />
          <NationWebsite profile={profile} />
        </div>
      ))}
    </section>
  )
}

export function WordingStep({
  text,
  onTextChange,
  suggestion,
  context,
  edited,
  onReplace,
  canCopy,
  notice,
  onUseNames,
  org,
  graph,
  reviews,
  savedSources,
  currentSources,
  purposeControls,
  options,
}: {
  text: string
  onTextChange: (value: string) => void
  suggestion: string
  context: string
  edited: boolean
  onReplace: () => void
  canCopy: boolean
  notice?: string
  /** Writes a sentence that only recognizes the selected names, when nothing supports more. */
  onUseNames?: () => void
  org: OrgRecord | null
  graph: RelationshipGraph | null
  reviews: LocationReview[]
  /** Sources stored with an edited or recovered draft; null while the draft is live. */
  savedSources: SourceLink[] | null
  currentSources: SourceLink[]
  /** Null for organization and regional drafts, which no venue decides. */
  purposeControls: Parameters<typeof PurposeControls>[0] | null
  options: WordingOptionsControlsProps
}) {
  let sources: ReactNode
  if (savedSources) {
    sources = (
      <>
        <p className="text-xs leading-5 text-muted-foreground">
          {savedSources.length
            ? 'Saved with this wording. What you added may need its own sources.'
            : 'No source links were saved with this wording.'}
        </p>
        <Links sources={savedSources} />
      </>
    )
  } else if (org) {
    sources = <Links sources={currentSources} />
  } else {
    sources = reviews.map((item) => (
      <div key={item.location.id} className="space-y-1 border-t pt-2 first:border-t-0 first:pt-0">
        <p className="break-words text-xs font-medium">{item.location.result.fullAddress}</p>
        <p className="text-xs">
          {item.selected.map((candidate) => candidate.preferredName).join(', ') || 'No Nations selected'}
        </p>
        <EvidenceLinks location={item.location} graph={graph} />
      </div>
    ))
  }
  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <DraftEditor
        text={text}
        onChange={onTextChange}
        suggestion={suggestion}
        context={context}
        edited={edited}
        onReplace={onReplace}
        canCopy={canCopy}
        notice={
          notice && (
            <>
              {notice} {onUseNames && <TextButton onClick={onUseNames}>Write a names-only sentence</TextButton>}
            </>
          )
        }
        purposeControls={purposeControls && <PurposeControls {...purposeControls} />}
      >
        <WordingOptionsControls {...options} />
      </DraftEditor>
      <aside className="min-w-0 space-y-3">
        <section className="space-y-2 rounded-md border bg-card p-3" aria-labelledby="ack-draft-sources">
          <h2 id="ack-draft-sources" className="text-sm font-semibold">
            Sources for this draft
          </h2>
          {sources}
          {!savedSources && !org && !reviews.length && (
            <p className="text-xs text-muted-foreground">Add a location to see its sources.</p>
          )}
        </section>
        <NationsSay org={org} reviews={reviews} />
        <TemplatePrompts />
        <LanguageReferences />
      </aside>
    </div>
  )
}
