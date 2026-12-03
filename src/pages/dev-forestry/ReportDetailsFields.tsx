/**
 * The VIA report's own details in Save & export, beside its other options: the office fields the package recipe's
 * parts read and the FS1252 does not print (`reportDetailFields`): the mapping and render sign-off, how the renders
 * were made, and a post-harvest check's record. Kept on the scene with the office information (`reportMetadata`),
 * as the FS1252's fields are; a blank field prints blank and is listed to complete.
 */
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'

import type { FormMetadata } from './pdf/fs1252'
import { reportDetailFields } from './viaReport/reportDetails'

export function ReportDetailsFields({
  parts,
  metadata,
  onMetadata,
}: {
  /** The package recipe's parts. */
  parts: readonly string[]
  metadata: FormMetadata
  onMetadata: (metadata: FormMetadata) => void
}) {
  const fields = reportDetailFields(parts)
  if (!fields.length) return null
  const set = (key: keyof FormMetadata, value: string) => {
    const next = { ...metadata, [key]: value }
    // A cleared field is removed, so the scene is the same as one that never had it.
    if (!value) delete next[key]
    onMetadata(next)
  }
  return (
    <fieldset className="grid min-w-0 gap-1.5" data-testid="via-report-details">
      <legend className="mb-1 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
        Report details
      </legend>
      {fields.map((field) => (
        <FormField key={field.key} label={field.label}>
          {field.long ? (
            <textarea
              className={FORM_INPUT_CLASS}
              rows={2}
              maxLength={2000}
              aria-label={field.label}
              placeholder={field.placeholder}
              value={metadata[field.key as keyof FormMetadata] ?? ''}
              onChange={(event) => set(field.key as keyof FormMetadata, event.target.value)}
            />
          ) : (
            <input
              className={FORM_INPUT_CLASS}
              maxLength={2000}
              aria-label={field.label}
              placeholder={field.placeholder}
              value={metadata[field.key as keyof FormMetadata] ?? ''}
              onChange={(event) => set(field.key as keyof FormMetadata, event.target.value)}
            />
          )}
        </FormField>
      ))}
    </fieldset>
  )
}
