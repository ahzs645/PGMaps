import { useRef, useState, type ReactNode, type Ref } from 'react'
import { flushSync } from 'react-dom'
import { Button } from '@/components/ui/button'
import { DisclosureCard, DisclosureRow } from '@/components/ui/disclosure'
import { CheckboxField, FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { insetBox } from '@/components/ui/inset-box'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import type { AcknowledgementPurpose } from '@/lib/acknowledgement/engine'
import { cn } from '@/lib/utils'
import type { BuilderLocation } from '../builder'
import { useCopyText } from '../hooks/useCopyText'
import type { SpeakerPerspective, WordingMode, WordingOptions } from '../types'

const PURPOSES: { value: AcknowledgementPurpose; label: string }[] = [
  { value: 'venue', label: 'In person' },
  { value: 'distributed', label: 'Online' },
  { value: 'operations', label: 'Website or email' },
]
const PERSPECTIVES: { value: SpeakerPerspective; label: string }[] = [
  { value: 'collective', label: 'We' },
  { value: 'individual', label: 'I' },
  { value: 'organization', label: 'Organization' },
]
const OPENINGS: { value: WordingMode; label: string }[] = [
  { value: 'event', label: 'Grateful' },
  { value: 'formal', label: 'Formal' },
  { value: 'short', label: 'Plain' },
]

export type WordingSettings = {
  purpose: AcknowledgementPurpose
  venueId: string | null
  wordingMode: WordingMode
  perspective: SpeakerPerspective
  organizationName: string
  scope: 'specific' | 'regional'
  regionName: string
  wordingOptions: Pick<WordingOptions, 'includeTreatyContext' | 'includePeopleGroupContext'>
}
type Change = (values: Partial<WordingSettings>) => void

const Labelled = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="space-y-1">
    <div className="text-xs font-medium">{label}</div>
    {children}
  </div>
)

/** What the draft is for, asked first because it decides which places it covers. */
function PurposeControls({
  settings,
  onChange,
  locations,
}: {
  settings: WordingSettings
  onChange: Change
  locations: BuilderLocation[]
}) {
  const { purpose, venueId } = settings
  const several = locations.length > 1
  return (
    <div className="space-y-2">
      <SegmentedControl
        label="What is it for?"
        value={purpose}
        options={PURPOSES}
        onChange={(value) => onChange({ purpose: value })}
      />
      {several && purpose === 'venue' && (
        <>
          <SelectField
            label="Where people will gather"
            aria-label="Where people will gather"
            value={venueId ?? locations[0].id}
            onChange={(event) => onChange({ venueId: event.target.value })}
          >
            {venueId && !locations.some((item) => item.id === venueId) && (
              <option value={venueId}>Choose a place</option>
            )}
            {locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.result.fullAddress}
              </option>
            ))}
          </SelectField>
          <p className="text-xs leading-5 text-muted-foreground">
            This draft leaves out your other {locations.length === 2 ? 'place' : `${locations.length - 1} places`}.{' '}
            <TextButton onClick={() => onChange({ purpose: 'distributed' })}>
              People join from all {locations.length}
            </TextButton>
          </p>
        </>
      )}
    </div>
  )
}

function Adjustments({
  settings,
  onChange,
  hasFacts,
}: {
  settings: WordingSettings
  onChange: Change
  hasFacts: boolean
}) {
  const { purpose, wordingMode, perspective, organizationName, scope, regionName, wordingOptions } = settings
  const inputClass = cn(FORM_INPUT_CLASS, 'w-full')
  return (
    <div className="space-y-3">
      <Labelled label="Who is speaking">
        <SegmentedControl
          label="Who is speaking"
          value={perspective}
          options={PERSPECTIVES}
          onChange={(value) => onChange({ perspective: value })}
        />
      </Labelled>
      {perspective === 'organization' && (
        <FormField label="Organization name" htmlFor="ack-organization-name">
          <input
            id="ack-organization-name"
            value={organizationName}
            onChange={(event) => onChange({ organizationName: event.target.value })}
            placeholder="UNBC"
            className={inputClass}
          />
        </FormField>
      )}
      {purpose === 'venue' && (
        <Labelled label="Opening">
          <SegmentedControl
            label="Opening"
            value={wordingMode}
            options={OPENINGS}
            onChange={(value) => onChange({ wordingMode: value })}
          />
        </Labelled>
      )}
      {hasFacts && scope === 'specific' && (
        <div className="space-y-2">
          <CheckboxField
            label="Name the treaty"
            description="Where the source does, such as Treaty 8 territory."
            checked={wordingOptions.includeTreatyContext}
            onCheckedChange={(checked) =>
              onChange({ wordingOptions: { ...wordingOptions, includeTreatyContext: checked === true } })
            }
          />
          <CheckboxField
            label="Name the wider people"
            description="Where it is on record, such as Dakelh or Dane-zaa."
            checked={wordingOptions.includePeopleGroupContext}
            onCheckedChange={(checked) =>
              onChange({ wordingOptions: { ...wordingOptions, includePeopleGroupContext: checked === true } })
            }
          />
        </div>
      )}
      <CheckboxField
        label="Speak for a whole region instead"
        description="For work across B.C. or a large part of it. It names no Nation, so prefer places where you can."
        checked={scope === 'regional'}
        onCheckedChange={(checked) => onChange({ scope: checked === true ? 'regional' : 'specific' })}
      />
      {scope === 'regional' && (
        <FormField label="Region name" htmlFor="ack-region-name">
          <input
            id="ack-region-name"
            value={regionName}
            onChange={(event) => onChange({ regionName: event.target.value })}
            placeholder="British Columbia"
            className={inputClass}
          />
        </FormField>
      )}
    </div>
  )
}

type OwnWordsValue = { why: string; action: string }

/** The person's own sentences: asked for, never written for them. */
function OwnWords({
  value: { why, action },
  onChange,
  onAdd,
}: {
  value: OwnWordsValue
  onChange: (value: OwnWordsValue) => void
  onAdd: (text: string) => void
}) {
  const added = [why, action]
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => (/[.!?…”"]$/.test(item) ? item : `${item}.`))
    .join(' ')
  const field = (id: string, label: string, placeholder: string, value: string, set: (value: string) => void) => (
    <FormField label={label} htmlFor={id}>
      <textarea
        id={id}
        rows={2}
        value={value}
        placeholder={placeholder}
        onChange={(event) => set(event.target.value)}
        className={cn(FORM_INPUT_CLASS, 'w-full resize-y p-2 text-sm leading-6')}
      />
    </FormField>
  )
  return (
    <div className="space-y-2">
      <p className="leading-5 text-muted-foreground">
        The draft only says whose land it is. These are the parts only you can write; leave either one empty.
      </p>
      {field('ack-why', 'Why it matters here, today', 'We are here to plan the creek restoration…', why, (text) =>
        onChange({ why: text, action }),
      )}
      {field('ack-action', 'One thing you will do', 'This spring we will…', action, (text) =>
        onChange({ why, action: text }),
      )}
      <Button
        variant="outline"
        size="sm"
        touchSize="lg"
        disabled={!added}
        onClick={() => {
          onAdd(added)
          onChange({ why: '', action: '' })
        }}
      >
        Add to the draft
      </Button>
    </div>
  )
}

export function DraftCard({
  headingRef,
  text,
  onChange,
  suggestion,
  edited,
  onReplace,
  placeholder,
  notice,
  offers,
  afterCopy,
  ownWords,
  onOwnWords,
  settings,
  onSettingsChange,
  locations,
  hasFacts,
}: {
  headingRef: Ref<HTMLHeadingElement>
  text: string
  onChange: (value: string) => void
  suggestion: string
  edited: boolean
  onReplace: () => void
  placeholder: string
  notice?: { tone: 'info' | 'warning'; text: string } | null
  /** Ways forward when no wording can be suggested. */
  offers?: ReactNode
  /** Where to go once the words are copied. */
  afterCopy?: ReactNode
  ownWords: OwnWordsValue
  onOwnWords: (value: OwnWordsValue) => void
  settings: WordingSettings
  onSettingsChange: Change
  locations: BuilderLocation[]
  hasFacts: boolean
}) {
  const { copy, message } = useCopyText()
  const [copied, setCopied] = useState(false)
  const [reading, setReading] = useState(false)
  const [dismissed, setDismissed] = useState<string | null>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  return (
    <section className="min-w-0 space-y-3 rounded-md border bg-card p-4" aria-labelledby="ack-draft">
      <h2 id="ack-draft" ref={headingRef} tabIndex={-1} className="scroll-mt-20 text-sm font-semibold outline-none">
        Your draft
      </h2>
      {locations.length > 0 && settings.scope === 'specific' && (
        <PurposeControls settings={settings} onChange={onSettingsChange} locations={locations} />
      )}
      {offers}
      {reading ? (
        <div
          aria-label="Reading view"
          role="region"
          className={cn(
            insetBox({ padding: 'lg', tone: 'background' }),
            'whitespace-pre-wrap break-words text-2xl leading-relaxed',
          )}
        >
          {text || placeholder}
        </div>
      ) : (
        <textarea
          ref={inputRef}
          id="acknowledgement-draft"
          aria-label="Draft acknowledgment"
          value={text}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className={cn(FORM_INPUT_CLASS, '[field-sizing:content] min-h-28 w-full resize-y p-3 text-base leading-7')}
        />
      )}
      {notice && (
        <div role="status">
          <InlineAlert tone={notice.tone}>{notice.text}</InlineAlert>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          touchSize="lg"
          disabled={!text.trim()}
          onClick={() => {
            setCopied(true)
            void copy(text)
          }}
        >
          Copy draft
        </Button>
        <Button
          variant="outline"
          size="sm"
          touchSize="lg"
          disabled={!text.trim()}
          aria-pressed={reading}
          onClick={() => setReading((value) => !value)}
        >
          {reading ? 'Edit' : 'Large text to read from'}
        </Button>
      </div>
      <p role="status" aria-live="polite" className="text-xs empty:hidden">
        {message}{' '}
        {message.startsWith('Copy was') && (
          <TextButton
            onClick={() => {
              // Keep selection inside the user's gesture, including on mobile Safari.
              flushSync(() => setReading(false))
              inputRef.current?.focus()
              inputRef.current?.select()
            }}
          >
            Select the text
          </TextButton>
        )}
      </p>
      {copied && afterCopy}
      {edited && suggestion && suggestion !== text && (
        <DisclosureCard
          key={suggestion}
          title="Your wording is kept. The suggested one is:"
          open={dismissed !== suggestion}
          onOpenChange={(open) => setDismissed(open ? null : suggestion)}
        >
          <p className="whitespace-pre-wrap text-sm leading-6">{suggestion}</p>
          <Button variant="outline" size="sm" touchSize="lg" onClick={onReplace}>
            Replace mine with this
          </Button>
        </DisclosureCard>
      )}
      <div className="divide-y border-t text-xs">
        <DisclosureRow title="Add your own words" className="py-1">
          <OwnWords
            value={ownWords}
            onChange={onOwnWords}
            onAdd={(added) => onChange(text.trim() ? `${text.trimEnd()}\n\n${added}` : added)}
          />
        </DisclosureRow>
        <DisclosureRow title="Adjust the wording" className="py-1">
          <Adjustments settings={settings} onChange={onSettingsChange} hasFacts={hasFacts} />
        </DisclosureRow>
      </div>
    </section>
  )
}
