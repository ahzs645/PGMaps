/** Notes on a decision, or on the whole trip, by whoever left them. */
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { addNote, optionName, removeNote } from '@/lib/tripOptions/edits'
import { MAX_NOTE_LENGTH, type TripOptions } from '@/lib/tripOptions/model'
import { findOption, tripDecisions } from '@/lib/tripOptions/resolve'
import { YOU, type Edit } from './shared'

export function NoteList({ trip, about, edit }: { trip: TripOptions; about?: string; edit: Edit }) {
  const [text, setText] = useState('')
  const decisions = tripDecisions(trip)
  const notes = trip.work.notes.filter((note) => !about || note.about?.split('/')[0] === about)
  const subject = (where?: string) => {
    if (!where) return ''
    const [id, optionId] = where.split('/')
    const decision = decisions.find((item) => item.id === id)
    const option = findOption(decision, optionId)
    return [about ? '' : decision?.title, option && optionName(option)].filter(Boolean).join(': ')
  }
  return (
    <div className="space-y-3 text-xs">
      {!!notes.length && (
        <ul className="space-y-3">
          {[...notes].reverse().map((note) => (
            <li key={note.id} className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-muted-foreground">
                  {[
                    note.by,
                    new Date(note.at).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' }),
                    subject(note.about),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                <p className="leading-5 break-words whitespace-pre-wrap">{note.text}</p>
              </div>
              <ConfirmRemoveButton
                label="Remove note"
                question="Remove this note?"
                onConfirm={() => void edit((t) => removeNote(t, note.id, YOU))}
              />
            </li>
          ))}
        </ul>
      )}
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault()
          void edit((t) => addNote(t, text, about, YOU)).then(() => setText(''))
        }}
      >
        <textarea
          aria-label="New note"
          placeholder="Write a note"
          rows={2}
          maxLength={MAX_NOTE_LENGTH}
          className={FORM_INPUT_CLASS}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Button size="sm" variant="outline" type="submit" disabled={!text.trim()}>
          Add note
        </Button>
      </form>
    </div>
  )
}
