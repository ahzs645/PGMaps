import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { pitEvidence } from '../gravelPit'
import type { LegalCase } from '../reviewFile'

export function PitRecords({
  legalCase,
  onReference,
}: {
  legalCase: LegalCase
  onReference: (key: string, value: string) => void
}) {
  const evidence = pitEvidence(legalCase)
  return (
    <div className="space-y-3 text-xs" data-testid="pit-records">
      <p>{evidence.ownership}</p>
      {evidence.layers.map((layer) => (
        <div key={layer.url}>
          <a className="underline" href={layer.url} target="_blank" rel="noreferrer">
            {layer.title}
          </a>
          <p>
            {layer.status}
            {evidence.readOn && ` · read ${evidence.readOn}`}
          </p>
          {layer.message && <p>{layer.message}</p>}
          <ul>
            {layer.hits.map((hit, i) => (
              <li key={i}>
                {hit.id} · {hit.description}
              </li>
            ))}
          </ul>
        </div>
      ))}
      <h4 className="font-semibold">Title and permit records · {evidence.outstanding} still needed</h4>
      <p>Record the document reference, dates, and the area and activities it covers.</p>
      {evidence.records.map((r) => (
        <label key={r.key} className="block">
          {r.request}
          <span className="block text-muted-foreground">
            {r.reference.trim() ? 'Reference recorded' : 'Still needed'}
          </span>
          <input
            aria-label={r.request}
            className={FORM_INPUT_CLASS}
            maxLength={2000}
            value={r.reference}
            onChange={(e) => onReference(r.key, e.target.value)}
          />
        </label>
      ))}
    </div>
  )
}
