import { DisclosureRow } from '@/components/ui/disclosure'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { pitEvidence, pitEvidencePrefix, pitRecordSources } from '../gravelPit'
import { pitHitGroups } from '../pit/ground'
import { PIT_CHECK_LABELS, pitSourceNote } from '../pit/types'
import type { LegalCase } from '../reviewFile'

export function PitRecords({
  legalCase,
  onReference,
  onAnswer,
}: {
  legalCase: LegalCase
  onReference: (key: string, value: string) => void
  onAnswer: (key: string, value: string) => void
}) {
  const evidence = pitEvidence(legalCase)
  const prefix = pitEvidencePrefix(legalCase)
  return (
    <div className="space-y-4 text-xs" data-testid="pit-records">
      <p>{evidence.ownership}</p>
      <section className="space-y-1" aria-label="Project checks">
        <h4 className="text-sm font-semibold">Project checks</h4>
        <p className="text-muted-foreground">{pitSourceNote(legalCase.review.date)}</p>
        {evidence.checks.map((check) => (
          <div key={check.id} data-pit-check={check.id} data-status={check.status}>
            <DisclosureRow title={check.title} summary={PIT_CHECK_LABELS[check.status]}>
              <p>{check.detail}</p>
              {check.inputs?.map((input) =>
                input.type === 'choice' ? (
                  <SelectField
                    key={input.id}
                    label={input.label}
                    value={evidence.answers[input.id] ?? ''}
                    onValueChange={(value) => onAnswer(prefix + input.id, value)}
                  >
                    <option value="">Unanswered</option>
                    {input.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </SelectField>
                ) : (
                  <FormField key={input.id} label={input.label} description={input.unit}>
                    <input
                      aria-label={input.label}
                      className={FORM_INPUT_CLASS}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      value={evidence.answers[input.id] ?? ''}
                      onChange={(e) => onAnswer(prefix + input.id, e.target.value)}
                    />
                  </FormField>
                ),
              )}
              {check.record && <p className="text-muted-foreground">{check.record.request}</p>}
              <ul className="space-y-0.5">
                {check.sources.map((source) => (
                  <li key={source.label + source.url}>
                    <a className="underline" href={source.url} target="_blank" rel="noreferrer">
                      {source.label}
                    </a>
                  </li>
                ))}
              </ul>
            </DisclosureRow>
          </div>
        ))}
      </section>
      <section className="space-y-1" aria-label="Mapped evidence">
        <h4 className="text-sm font-semibold">Mapped evidence</h4>
        {evidence.readOn && (
          <p>
            Read on {evidence.readOn}
            {evidence.asOf && ` for ${evidence.asOf} where layer dates allow`}.
          </p>
        )}
        {evidence.layers.map((layer) => (
          <div key={layer.url} data-layer-url={layer.url} data-layer-status={layer.status}>
            <DisclosureRow
              title={layer.title}
              summary={layer.hits.length ? `${layer.status} · ${layer.hits.length}` : layer.status}
            >
              <a className="underline" href={layer.url} target="_blank" rel="noreferrer">
                BC Data Catalogue · {layer.title}
              </a>
              <p>{layer.status}</p>
              {layer.message && <p>{layer.message}</p>}
              {pitHitGroups(layer.hits).map((group) => (
                <div key={group.label}>
                  {group.label && <p className="font-medium">{group.label}</p>}
                  <ul>
                    {group.hits.map((hit, i) => (
                      <li key={i}>
                        {hit.id} · {hit.description}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </DisclosureRow>
          </div>
        ))}
      </section>
      <section className="space-y-2" aria-label="Supporting records">
        <h4 className="text-sm font-semibold">Title and permit records · {evidence.outstanding} still needed</h4>
        <p>Record the document reference, dates, and the area and activities it covers.</p>
        <ul className="flex flex-wrap gap-x-3 gap-y-1">
          {pitRecordSources.map((s) => (
            <li key={s.url}>
              <a className="underline" href={s.url} target="_blank" rel="noreferrer">
                {s.label}
              </a>
            </li>
          ))}
        </ul>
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
      </section>
      {evidence.otherReferences.length > 0 && (
        <DisclosureRow title="Other references saved for this footprint and date">
          <ul>
            {evidence.otherReferences.map((r) => (
              <li key={r.id}>
                {r.id} · {r.reference}
              </li>
            ))}
          </ul>
        </DisclosureRow>
      )}
    </div>
  )
}
