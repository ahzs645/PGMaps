/** A brief to copy for any agent, and its answer taken back in by pasting it or opening its file. */
import { ClipboardCopy, FileInput } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'

export function AnswerForm({
  brief,
  disabled,
  format,
  add = 'Add research',
  onAnswer,
}: {
  /** Written when it is copied. */
  brief: () => string
  disabled?: boolean
  /** The word the answer names its format by. */
  format: string
  /** What taking the answer in is called. */
  add?: string
  /** Rejects, or throws, with what is wrong with the answer. */
  onAnswer: (text: string) => Promise<void>
}) {
  const [copied, setCopied] = useState('')
  const [pasting, setPasting] = useState(false)
  const [answer, setAnswer] = useState('')
  const [error, setError] = useState('')
  const take = (text: string) => void onAnswer(text).catch((e: Error) => setError(e.message))
  const words = disabled ? '' : brief()
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() =>
            navigator.clipboard.writeText(words).then(
              () => setCopied(words),
              () => setError('The browser did not allow copying.'),
            )
          }
        >
          <ClipboardCopy aria-hidden /> {copied && copied === words ? 'Copied' : 'Copy brief'}
        </Button>
        <Button size="sm" variant="outline" aria-expanded={pasting} onClick={() => setPasting(!pasting)}>
          <FileInput aria-hidden /> {add}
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
              placeholder={`{"format": "${format}", …}`}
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
  )
}
