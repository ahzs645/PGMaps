import { useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Button } from '@/components/ui/button'
import { DisclosureCard } from '@/components/ui/disclosure'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { insetBox } from '@/components/ui/inset-box'
import { InlineAlert } from '@/components/ui/map-panels'
import { cn } from '@/lib/utils'
import { useCopyText } from '../hooks/useCopyText'

export function DraftEditor({
  text,
  onChange,
  suggestion,
  context,
  edited,
  onReplace,
  children,
  purposeControls,
  canCopy,
  notice,
}: {
  text: string
  onChange: (value: string) => void
  suggestion: string
  context: string
  edited: boolean
  onReplace: () => void
  purposeControls?: ReactNode
  children: ReactNode
  canCopy: boolean
  notice?: ReactNode
}) {
  const { copy, message } = useCopyText()
  const [reading, setReading] = useState(false)
  const [keepSuggestion, setKeepSuggestion] = useState<string | null>(null)
  return (
    <section className="min-w-0 space-y-3 rounded-md border bg-card p-4">
      <div>
        <h2 className="text-sm font-semibold">Your draft acknowledgment</h2>
        <p className="mt-1 break-words text-xs leading-5 text-muted-foreground">{context}</p>
      </div>
      {notice && (
        <div role="status">
          <InlineAlert tone="warning">{notice}</InlineAlert>
        </div>
      )}
      {reading ? (
        <div
          aria-label="Reading view"
          className={cn(
            insetBox({ padding: 'lg', tone: 'background' }),
            'whitespace-pre-wrap break-words text-2xl leading-relaxed',
          )}
        >
          {text || 'Choose a location and review Nations to begin.'}
        </div>
      ) : (
        <textarea
          id="acknowledgement-draft"
          aria-label="Draft acknowledgment"
          value={text}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Choose a location and review Nations, or write your own sourced acknowledgment here."
          className={cn(FORM_INPUT_CLASS, 'min-h-44 w-full resize-y p-3 text-base leading-7')}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" touchSize="lg" disabled={!text.trim() || !canCopy} onClick={() => void copy(text)}>
          Copy draft
        </Button>
        <Button
          variant="outline"
          size="sm"
          touchSize="lg"
          aria-pressed={reading}
          onClick={() => setReading((value) => !value)}
        >
          {reading ? 'Edit draft' : 'Reading view'}
        </Button>
        <Button
          variant="outline"
          size="sm"
          touchSize="lg"
          onClick={() => {
            // Keep selection inside the user's gesture, including on mobile Safari.
            flushSync(() => setReading(false))
            const input = document.getElementById('acknowledgement-draft') as HTMLTextAreaElement | null
            input?.focus()
            input?.select()
          }}
        >
          Select text
        </Button>
      </div>
      <p role="status" aria-live="polite" className="text-xs empty:hidden">
        {message}
      </p>
      {edited && suggestion !== text && (
        <DisclosureCard
          key={suggestion}
          title="Your wording is kept. A generated suggestion is available."
          open={keepSuggestion !== suggestion}
          onOpenChange={(open) => setKeepSuggestion(open ? null : suggestion)}
        >
          <p className="whitespace-pre-wrap text-sm leading-6">
            {suggestion || 'Complete the location review to generate a new suggestion.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              touchSize="lg"
              disabled={!suggestion}
              onClick={() => {
                onReplace()
                setKeepSuggestion(null)
              }}
            >
              Replace with suggestion
            </Button>
            <Button variant="outline" size="sm" touchSize="lg" onClick={() => setKeepSuggestion(suggestion)}>
              Keep my wording
            </Button>
          </div>
        </DisclosureCard>
      )}
      {purposeControls}
      <DisclosureCard title="Voice, occasion and scope" defaultOpen={false}>
        {children}
      </DisclosureCard>
      <p className="text-xs leading-5 text-muted-foreground">
        Check names and local guidance before using this draft. Say why the acknowledgment matters to you, and name one
        thing you will do.
      </p>
    </section>
  )
}
