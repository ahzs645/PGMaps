/** Something else to find out for this trip: a brief for any agent, and its answer taken in as a decision with options. */
import { ClipboardCopy, FileInput } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import type { TripOptions } from '@/lib/tripOptions/model'
import { RESEARCH_TOPICS, addResearch, readResearchText, researchBrief } from '@/lib/tripOptions/research'
import { YOU, type Edit } from './shared'

export function ResearchSection({
  trip,
  edit,
  onAdded,
}: {
  trip: TripOptions
  edit: Edit
  onAdded: (id: string) => void
}) {
  const [topic, setTopic] = useState('')
  const [copied, setCopied] = useState(false)
  const [pasting, setPasting] = useState(false)
  const [answer, setAnswer] = useState('')
  const [error, setError] = useState('')
  const take = (text: string) => {
    let id = ''
    // Read inside the edit's promise, so text that is no research shows as an error and not as a crash.
    edit((now) => {
      const added = addResearch(now, readResearchText(text), YOU)
      id = added.decision
      return added.trip
    }).then(
      () => onAdded(id),
      (e: Error) => setError(e.message),
    )
  }
  return (
    <SidebarSection
      title="Find out something else"
      subtitle="Copy a brief with this trip’s dates, people, stays and money for any AI agent, then bring its answer back."
    >
      <div className="space-y-3">
        <FormField label="What to look into">
          <input
            className={FORM_INPUT_CLASS}
            value={topic}
            maxLength={300}
            list="research-topics"
            placeholder="eSIMs, insurance, rail passes…"
            onChange={(event) => {
              setTopic(event.target.value)
              setCopied(false)
            }}
          />
          <datalist id="research-topics">
            {RESEARCH_TOPICS.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </FormField>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={!topic.trim()}
            onClick={() =>
              navigator.clipboard.writeText(researchBrief(trip, topic)).then(
                () => setCopied(true),
                () => setError('The browser did not allow copying.'),
              )
            }
          >
            <ClipboardCopy aria-hidden /> {copied ? 'Copied' : 'Copy brief'}
          </Button>
          <Button size="sm" variant="outline" aria-expanded={pasting} onClick={() => setPasting(!pasting)}>
            <FileInput aria-hidden /> Add research
          </Button>
        </div>
        {pasting && (
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault()
              take(answer)
            }}
          >
            <FormField label="The agent’s answer">
              <textarea
                className={FORM_INPUT_CLASS}
                rows={5}
                value={answer}
                placeholder='{"format": "trip-research", …}'
                onChange={(event) => setAnswer(event.target.value)}
              />
            </FormField>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" type="submit" disabled={!answer.trim()}>
                Add
              </Button>
              <label className="cursor-pointer text-xs underline underline-offset-2 focus-within:ring-2">
                or open a file
                <input
                  type="file"
                  accept=".json,.md,.txt"
                  className="sr-only"
                  onChange={(event) => void event.target.files?.[0]?.text().then(take)}
                />
              </label>
            </div>
          </form>
        )}
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
      </div>
    </SidebarSection>
  )
}
