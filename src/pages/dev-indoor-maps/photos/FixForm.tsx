/** What is wrong with a photo's match, in a person's words, and what was done about it. */
import { useId } from 'react'
import { Check, Flag, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { TextButton } from '@/components/ui/text-button'
import { cn } from '@/lib/utils'
import { fixAbouts, fixStates, type FixAbout, type FixState } from './fixes'
import type { Correction } from './useCorrection'

export function FixForm({
  correction: { fix, change, remove },
  onNote,
  onDraw,
  wide = false,
}: {
  correction: Correction
  /** Opens a note on the picture, where the picture with the notes is there. */
  onNote?: (id: string) => void
  /** Opens the picture to draw on. */
  onDraw?: () => void
  /** Side by side under the picture, and not one over the other in the sidebar. */
  wide?: boolean
}) {
  const id = useId()
  const draw = onDraw && (
    <Button size="sm" variant="outline" onClick={onDraw}>
      Draw on the photo
    </Button>
  )
  if (!fix)
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => change({ state: 'open' })}>
            <Flag /> Needs correction
          </Button>
          {draw}
        </div>
        <p className="text-xs text-muted-foreground">
          Say what is off, or draw it. It goes on the list of corrections, for a person or an AI agent to work through.
        </p>
      </div>
    )
  const notes = fix.notes ?? []
  return (
    <div className={cn(wide ? 'grid gap-2 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_minmax(0,1fr)]' : 'space-y-2')}>
      <div className={cn('grid gap-2', !wide && 'grid-cols-2')}>
        <SelectField
          label="State"
          value={fix.state}
          onChange={(event) => change({ state: event.target.value as FixState })}
        >
          {Object.entries(fixStates).map(([state, name]) => (
            <option key={state} value={state}>
              {name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="What is off"
          value={fix.about}
          onChange={(event) => change({ about: event.target.value as FixAbout })}
        >
          {Object.entries(fixAbouts).map(([about, name]) => (
            <option key={about} value={about}>
              {name}
            </option>
          ))}
        </SelectField>
      </div>
      <FormField label="Comment" htmlFor={`${id}-text`}>
        <textarea
          id={`${id}-text`}
          className={cn(FORM_INPUT_CLASS, 'min-h-16')}
          placeholder="What is off, and how it should be"
          maxLength={4000}
          value={fix.text ?? ''}
          onChange={(event) => change({ text: event.target.value })}
        />
      </FormField>
      <div className="space-y-2">
        {fix.answer && (
          <div className="space-y-1 rounded-md border p-2 text-xs" role="note" aria-label="What was done">
            <p className="font-medium">What was done</p>
            <p className="whitespace-pre-wrap">{fix.answer}</p>
          </div>
        )}
        {fix.state === 'look' && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => change({ state: 'done' })}>
              <Check /> It is right now
            </Button>
            <Button size="sm" variant="outline" onClick={() => change({ state: 'open' })}>
              <RotateCcw /> Still wrong
            </Button>
          </div>
        )}
        {!!notes.length && (
          <ol className="space-y-1 text-xs" aria-label="Notes on the picture">
            {notes.map(({ id: note, text, color, kind }, i) => (
              <li key={note} className="flex items-start gap-1.5">
                <span
                  className="grid h-4 min-w-4 shrink-0 place-items-center rounded-sm px-0.5 text-2xs font-medium text-white tabular-nums"
                  style={{ backgroundColor: color }}
                >
                  {i + 1}
                </span>
                {onNote ? (
                  <TextButton className="min-w-0 truncate text-left" onClick={() => onNote(note)}>
                    {text || NAMES[kind]}
                  </TextButton>
                ) : (
                  <span className="min-w-0 break-words">{text || NAMES[kind]}</span>
                )}
              </li>
            ))}
          </ol>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {draw}
          <ConfirmRemoveButton
            label="Remove this correction"
            question="Remove the correction?"
            detail="Its comment and the notes on the picture go with it. The photo stays."
            onConfirm={remove}
          >
            Remove correction
          </ConfirmRemoveButton>
        </div>
      </div>
    </div>
  )
}
const NAMES = { sketch: 'Drawn by hand', pin: 'Pin', line: 'Line', area: 'Area' } as const
