import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import {
  calculateFomDates,
  FOM_DATE_CHECKS,
  restoreFomDateEvidence,
  withFomDateSource,
  type FomDateFact,
} from '@/lib/legal/review/fomDates'

interface FomDateEvidenceProps {
  fact: FomDateFact
  saved?: string
  onRecord: (value: number | boolean | null, evidence: string) => void
}

export function FomDateEvidence({ fact, saved, onRecord }: FomDateEvidenceProps) {
  const [{ dates, source }, setDraft] = useState(() => restoreFomDateEvidence(fact, saved))
  const check = FOM_DATE_CHECKS[fact]
  const result = calculateFomDates(fact, dates)
  const canRecord = result.status === 'ready' || result.status === 'conflict'
  const dateField = (key: keyof typeof dates, label: string) => (
    <FormField label={label}>
      <input
        type="date"
        className={FORM_INPUT_CLASS}
        value={dates[key]}
        onChange={(event) => setDraft({ dates: { ...dates, [key]: event.target.value }, source })}
      />
    </FormField>
  )

  return (
    <DisclosureRow
      title={fact === 'bcts-fom-after-expiry' ? 'Compare FOM expiry dates' : 'Use dates from the records'}
      summary={saved ? 'Date evidence saved' : undefined}
      contentClassName="text-xs"
    >
      {saved && <p className="text-muted-foreground">{saved}</p>}
      <p className="text-muted-foreground">{check.help}</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {dateField('start', check.start)}
        {dateField('end', check.end)}
        {'compareStart' in check && dateField('portalStart', `${check.compareStart} (optional)`)}
        {'compareEnd' in check && dateField('portalEnd', `${check.compareEnd} (optional)`)}
        {fact === 'bcts-fom-after-expiry' && (
          <>
            {dateField('noticeExpiry', 'Notice expiry date (optional)')}
            {dateField('portalExpiry', 'Portal expiry date (optional)')}
          </>
        )}
      </div>
      <FormField
        label="Source reference"
        description="Give the notice, application or activity record and the portal project ID if used."
      >
        <input
          type="text"
          className={FORM_INPUT_CLASS}
          value={source}
          onChange={(event) => setDraft({ dates, source: event.target.value })}
        />
      </FormField>
      <p aria-live="polite">{result.message}</p>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={!canRecord || !source.trim()}
        onClick={() => {
          if (canRecord && source.trim())
            onRecord(result.status === 'ready' ? result.value : null, withFomDateSource(result.evidence, source))
        }}
      >
        {result.status === 'conflict' ? 'Record date conflict' : 'Use calculated answer'}
      </Button>
    </DisclosureRow>
  )
}
