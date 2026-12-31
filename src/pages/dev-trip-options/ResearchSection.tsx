/** Something else to find out for this trip: a brief for any agent, and its answer taken in as a decision with options. */
import { useState } from 'react'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import type { TripOptions } from '@/lib/tripOptions/model'
import { RESEARCH_TOPICS, addResearch, readResearchText, researchBrief } from '@/lib/tripOptions/research'
import { AnswerForm } from './AnswerForm'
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
            onChange={(event) => setTopic(event.target.value)}
          />
          <datalist id="research-topics">
            {RESEARCH_TOPICS.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </FormField>
        <AnswerForm
          format="trip-research"
          brief={() => researchBrief(trip, topic)}
          disabled={!topic.trim()}
          onAnswer={async (text) => {
            let id = ''
            // Read inside the edit's promise, so text that is no research shows as an error and not as a crash.
            await edit((now) => {
              const added = addResearch(now, readResearchText(text), YOU)
              id = added.decision
              return added.trip
            })
            onAdded(id)
          }}
        />
      </div>
    </SidebarSection>
  )
}
