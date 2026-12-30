/** One or two amounts of money and a button: recording a booking, or a price somebody saw. */
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'

export function AmountForm({
  fields,
  action,
  onSave,
  onClose,
}: {
  fields: { label: string; value: number | '' }[]
  action: string
  /** Rejects with what is wrong, which the form then says. */
  onSave: (amounts: number[]) => Promise<unknown>
  onClose: () => void
}) {
  const [texts, setTexts] = useState(() => fields.map(({ value }) => String(value)))
  const [error, setError] = useState('')
  return (
    <form
      className="space-y-3 pt-2"
      onSubmit={(event) => {
        event.preventDefault()
        onSave(texts.map(Number)).then(onClose, (e: Error) => setError(e.message))
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        {fields.map(({ label }, index) => (
          <FormField key={label} label={label} error={index ? undefined : error || undefined}>
            <input
              type="number"
              step="any"
              min={0}
              required
              autoFocus={!index}
              className={FORM_INPUT_CLASS}
              value={texts[index]}
              onChange={(event) => setTexts(texts.map((text, i) => (i === index ? event.target.value : text)))}
            />
          </FormField>
        ))}
      </div>
      <div className="flex gap-2">
        <Button size="sm" type="submit">
          {action}
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
