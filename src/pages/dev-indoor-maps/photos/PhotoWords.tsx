/** What is known of a photo in words, and its floor, each kept as the field is left. */
import { useId, useState } from 'react'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { TextButton } from '@/components/ui/text-button'
import { levelName, levels, type LibraryPhoto, type PhotoLevel } from './library'

type Words = 'title' | 'building' | 'set' | 'taken' | 'credit' | 'notes'
const fields: [Words, string][] = [
  ['title', 'What it shows'],
  ['building', 'Building'],
  ['taken', 'Taken'],
  ['set', 'Collection'],
  ['credit', 'Credit and permission'],
  ['notes', 'Notes'],
]

/** Give it the photo's id as its key: what is typed is of that photo. */
export function PhotoWords({
  photo,
  hint,
  busy,
  onChange,
}: {
  photo: LibraryPhoto
  /** The floor that the phone's height suggests. */
  hint?: { level: PhotoLevel; from: number }
  busy: boolean
  onChange: (patch: Partial<LibraryPhoto>) => void
}) {
  const id = useId()
  const [edited, setEdited] = useState<Partial<Record<Words, string>>>({})
  return (
    <>
      <SelectField
        label="Floor"
        value={photo.level ?? ''}
        disabled={busy}
        onChange={(event) => onChange({ level: (event.target.value || undefined) as PhotoLevel | undefined })}
      >
        <option value="">Not known</option>
        {levels.map((level) => (
          <option key={level} value={level}>
            {levelName(level)}
          </option>
        ))}
      </SelectField>
      {hint && !busy && (
        <p className="text-xs text-muted-foreground">
          The phone’s height suggests {levelName(hint.level)}, beside {hint.from} photos taken near it.{' '}
          <TextButton onClick={() => onChange({ level: hint.level })}>Use it</TextButton>
        </p>
      )}
      {fields.map(([key, label]) => {
        const Input = key === 'notes' ? 'textarea' : 'input'
        return (
          <FormField key={key} label={label} htmlFor={`${id}-${key}`}>
            <Input
              id={`${id}-${key}`}
              className={FORM_INPUT_CLASS}
              disabled={busy}
              value={edited[key] ?? photo[key] ?? ''}
              onChange={(event) => setEdited({ ...edited, [key]: event.target.value })}
              onBlur={() => {
                const text = edited[key]?.trim()
                if (text === undefined) return
                setEdited({ ...edited, [key]: undefined })
                if (text !== (photo[key] ?? '')) onChange({ [key]: text || undefined })
              }}
            />
          </FormField>
        )
      })}
    </>
  )
}
