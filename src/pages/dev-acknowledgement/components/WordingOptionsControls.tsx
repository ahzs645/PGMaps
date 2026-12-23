import type { ReactNode } from 'react'
import { CheckboxField, FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { cn } from '@/lib/utils'
import { wordingModeLabels } from '../data'
import type { SpeakerPerspective, WordingMode, WordingOptions } from '../types'

/** The boolean wording options that the context checkboxes toggle. */
export type WordingToggle = 'includeTreatyContext' | 'includePeopleGroupContext'

/** Whether to name the specific Nation(s) or fall back to a region-wide statement. */
export type AcknowledgementScope = 'specific' | 'regional'

const MODES = (['short', 'formal', 'event', 'institutional'] as WordingMode[]).map((value) => ({
  value,
  label: wordingModeLabels[value],
}))
const PERSPECTIVES: { value: SpeakerPerspective; label: string }[] = [
  { value: 'collective', label: 'We' },
  { value: 'individual', label: 'I' },
  { value: 'organization', label: 'Organization' },
]
const SCOPES: { value: AcknowledgementScope; label: string }[] = [
  { value: 'specific', label: 'Specific' },
  { value: 'regional', label: 'Regional' },
]
const CONTEXT: ReadonlyArray<[WordingToggle, string, string]> = [
  ['includeTreatyContext', 'Treaty context', 'Name the treaty when the source does, such as Treaty 8 territory.'],
  [
    'includePeopleGroupContext',
    'People-group context',
    'Name connected peoples when recorded, such as Dakelh or Dane-zaa.',
  ],
]

export type WordingOptionsControlsProps = {
  wordingMode: WordingMode
  onWordingModeChange: (mode: WordingMode) => void
  scope: AcknowledgementScope
  onScopeChange: (scope: AcknowledgementScope) => void
  regionName: string
  onRegionNameChange: (value: string) => void
  wordingOptions?: WordingOptions
  onToggleOption?: (option: WordingToggle) => void
  /** Leave out where the speaker is already fixed (an organization's own draft). */
  voice?: {
    perspective: SpeakerPerspective
    onPerspectiveChange: (perspective: SpeakerPerspective) => void
    organizationName: string
    onOrganizationNameChange: (value: string) => void
  }
}

const Labelled = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="space-y-1">
    <div className="text-xs font-medium">{label}</div>
    {children}
  </div>
)

/** Shared occasion / voice / scope / context controls used by the Wording step and the organization preview. */
export function WordingOptionsControls({
  wordingMode,
  onWordingModeChange,
  scope,
  onScopeChange,
  regionName,
  onRegionNameChange,
  wordingOptions,
  onToggleOption,
  voice,
}: WordingOptionsControlsProps) {
  const inputClass = cn(FORM_INPUT_CLASS, 'w-full')
  return (
    <div className="space-y-3">
      <Labelled label="Occasion">
        <SegmentedControl label="Occasion" value={wordingMode} options={MODES} onChange={onWordingModeChange} />
      </Labelled>
      {voice && (
        <Labelled label="Voice">
          <SegmentedControl
            label="Voice"
            value={voice.perspective}
            options={PERSPECTIVES}
            onChange={voice.onPerspectiveChange}
          />
        </Labelled>
      )}
      {voice?.perspective === 'organization' && (
        <FormField label="Organization name" htmlFor="ack-organization-name">
          <input
            id="ack-organization-name"
            value={voice.organizationName}
            onChange={(event) => voice.onOrganizationNameChange(event.target.value)}
            placeholder="UNBC"
            className={inputClass}
          />
        </FormField>
      )}
      <Labelled label="Scope">
        <SegmentedControl label="Scope" value={scope} options={SCOPES} onChange={onScopeChange} />
      </Labelled>
      {scope === 'regional' && (
        <FormField label="Region name" htmlFor="ack-region-name">
          <input
            id="ack-region-name"
            value={regionName}
            onChange={(event) => onRegionNameChange(event.target.value)}
            placeholder="British Columbia"
            className={inputClass}
          />
        </FormField>
      )}
      {wordingOptions && onToggleOption && scope !== 'regional' && (
        <div className="space-y-2">
          {CONTEXT.map(([option, label, description]) => (
            <CheckboxField
              key={option}
              label={label}
              description={description}
              checked={wordingOptions[option]}
              onCheckedChange={() => onToggleOption(option)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
