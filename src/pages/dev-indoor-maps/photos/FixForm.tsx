/** What is wrong with a photo's match, and the talk about it between people and whoever puts it right. */
import { useState } from 'react'
import { Check, Flag, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { SelectField } from '@/components/ui/form-field'
import { TextButton } from '@/components/ui/text-button'
import { cn } from '@/lib/utils'
import { fixAbouts, fixStates, talkOf, type FixAbout, type FixState } from './fixes'
import { FixTalk } from './FixTalk'
import type { Correction } from './useCorrection'

export function FixForm({
  correction,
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
  const { fix, change, remove } = correction
  /** The note whose talk is open. */
  const [replying, setReplying] = useState<string>()
  const draw = onDraw && (
    <Button size="sm" variant="outline" onClick={onDraw}>
      Draw on the photo
    </Button>
  )
  if (!fix)
    return (
      <div className="space-y-2">
        <FixTalk talk={[]} correction={correction} asks={ASKS} />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => change({ state: 'open' })}>
            <Flag /> Needs correction
          </Button>
          {draw}
        </div>
        <p className="text-xs text-muted-foreground">
          Say what is off, or draw it. It goes on the list of corrections, and whoever works on it, a person or an AI
          agent, answers here.
        </p>
      </div>
    )
  const notes = fix.notes ?? []
  const talk = talkOf(fix, null)
  const settle = fix.state === 'look' && (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" onClick={() => change({ state: 'done' })}>
        <Check /> It is right now
      </Button>
      <Button size="sm" variant="outline" onClick={() => change({ state: 'open' })}>
        <RotateCcw /> Still wrong
      </Button>
    </div>
  )
  return (
    <div
      className={cn(
        wide ? 'grid gap-3 md:h-full md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_minmax(0,1fr)]' : 'space-y-2',
      )}
    >
      <div className={cn('grid gap-2', wide ? 'content-start' : 'grid-cols-2')}>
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
      <div className={cn('space-y-2', wide && 'md:h-full md:min-h-0')}>
        <FixTalk low={wide} talk={talk} correction={correction} asks={talk.length ? 'Add a comment' : ASKS} />
        {!wide && settle}
      </div>
      <div className={cn('space-y-2', wide && 'md:min-h-0 md:overflow-y-auto')}>
        {wide && settle}
        {!!notes.length && (
          <ol className="space-y-2 text-xs" aria-label="Notes on the picture">
            {notes.map(({ id: note, text, color, kind }, i) => {
              const replies = talkOf(fix, note)
              return (
                <li key={note} className="space-y-1.5">
                  <div className="flex items-start gap-1.5">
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
                    <TextButton
                      className="ml-auto shrink-0"
                      aria-expanded={replying === note}
                      aria-label={`Reply to note ${i + 1}`}
                      onClick={() => setReplying(replying === note ? undefined : note)}
                    >
                      {replies.length ? `${replies.length} ${replies.length === 1 ? 'reply' : 'replies'}` : 'Reply'}
                    </TextButton>
                  </div>
                  {replying === note && (
                    <div className="border-l pl-2">
                      <FixTalk talk={replies} note={note} correction={correction} asks="Reply to this note" />
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {draw}
          <ConfirmRemoveButton
            label="Remove this correction"
            question="Remove the correction?"
            detail="Its comments and the notes on the picture go with it. The photo stays."
            onConfirm={remove}
          >
            Remove correction
          </ConfirmRemoveButton>
        </div>
      </div>
    </div>
  )
}
const ASKS = 'What is off, and how it should be'
const NAMES = { sketch: 'Drawn by hand', pin: 'Pin', line: 'Line', area: 'Area' } as const
