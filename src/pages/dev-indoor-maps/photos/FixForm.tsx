/**
 * What is wrong with a photo's match, as one conversation: the marks on the picture and the comments in the order they
 * were made, a box to add to them, and under it what is off and how far it is.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Check, Flag, PenLine, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { StyledSelect } from '@/components/ui/styled-select'
import { TextButton } from '@/components/ui/text-button'
import { cn } from '@/lib/utils'
import { fixAbouts, fixStates, talkOf, type FixAbout, type FixState, type PhotoFix } from './fixes'
import { Comment, FixTalk, SayBox } from './FixTalk'
import type { Correction } from './useCorrection'

const NAMES = { sketch: 'Drawing', pin: 'Pin', line: 'Line', area: 'Area' } as const

/** One mark on the picture: its number, its words, and what was answered to them. */
function Mark({
  note: { id, text, color, kind },
  number,
  fix,
  correction,
  onOpen,
}: {
  note: NonNullable<PhotoFix['notes']>[number]
  number: number
  fix: PhotoFix
  correction: Correction
  /** Opens it on the picture. */
  onOpen?: () => void
}) {
  const [replying, setReplying] = useState(false)
  const replies = talkOf(fix, id)
  const open = replying || !!replies.length
  const mayReply = !open && !!text
  return (
    <div className="space-y-2 rounded-md border p-2 text-xs">
      <div className="flex items-start gap-2">
        <span
          className="grid h-4 min-w-4 shrink-0 place-items-center rounded-sm px-0.5 text-2xs font-medium text-white tabular-nums"
          style={{ backgroundColor: color }}
        >
          {number}
        </span>
        <p className={cn('min-w-0 flex-1 whitespace-pre-wrap break-words', !text && 'text-muted-foreground')}>
          {text || `${NAMES[kind]} on the picture, without words`}
        </p>
      </div>
      {(onOpen || mayReply) && (
        <div className="flex gap-3 pl-6">
          {onOpen && <TextButton onClick={onOpen}>{text ? 'Show on the picture' : 'Say what is off'}</TextButton>}
          {mayReply && (
            <TextButton aria-label={`Reply to mark ${number}`} onClick={() => setReplying(true)}>
              Reply
            </TextButton>
          )}
        </div>
      )}
      {open && (
        <div className="border-l pl-2">
          <FixTalk talk={replies} note={id} correction={correction} />
        </div>
      )}
    </div>
  )
}

/** A setting with its name before it, on one line. */
function Setting<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: Readonly<Record<T, string>>
  onChange: (value: T) => void
}) {
  const id = useId()
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <label htmlFor={id} className="w-16 shrink-0 text-xs text-muted-foreground">
        {label}
      </label>
      <StyledSelect
        id={id}
        className={cn(FORM_INPUT_CLASS, 'h-8 min-w-0 flex-1 py-1 md:text-xs')}
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
      >
        {(Object.entries(options) as [T, string][]).map(([one, name]) => (
          <option key={one} value={one}>
            {name}
          </option>
        ))}
      </StyledSelect>
    </div>
  )
}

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
  const { id: photo, fix, change, resay, remove } = correction
  const thread: { id: string; at: string; shown: ReactNode }[] = !fix
    ? []
    : [
        ...(fix.notes ?? []).map((note, i) => ({
          id: note.id,
          at: note.createdAt,
          shown: (
            <Mark
              note={note}
              number={i + 1}
              fix={fix}
              correction={correction}
              onOpen={onNote && (() => onNote(note.id))}
            />
          ),
        })),
        ...talkOf(fix, null).map((comment) => ({
          id: comment.id,
          at: comment.at,
          shown: <Comment comment={comment} onChange={(words) => resay(comment.id, words)} />,
        })),
      ].sort((a, b) => a.at.localeCompare(b.at))
  const { length } = thread
  const list = useRef<HTMLOListElement>(null)
  // The last word is what is looked for.
  useEffect(() => {
    if (wide) list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [wide, length, photo])
  return (
    <div className={wide ? 'grid gap-3 md:h-full md:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]' : 'space-y-3'}>
      {!!length && (
        <ol
          ref={list}
          aria-label="Comments and marks"
          className={cn('space-y-2', wide && 'md:min-h-0 md:overflow-y-auto')}
        >
          {thread.map(({ id, shown }) => (
            <li key={id}>{shown}</li>
          ))}
        </ol>
      )}
      <div className={cn('space-y-3', wide && !length && 'md:col-span-2')}>
        {fix?.state === 'look' && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => change({ state: 'done' })}>
              <Check /> It is right now
            </Button>
            <Button size="sm" variant="outline" onClick={() => change({ state: 'open' })}>
              <RotateCcw /> Still wrong
            </Button>
          </div>
        )}
        <SayBox
          correction={correction}
          asks={length ? 'Add a comment' : 'What is off, and how it should be'}
          button="Comment"
        >
          {onDraw && (
            <Button size="sm" variant="outline" onClick={onDraw}>
              <PenLine /> Mark it
            </Button>
          )}
        </SayBox>
        {fix ? (
          <div className={cn('flex gap-2 border-t pt-3', wide ? 'flex-wrap items-center' : 'flex-col')}>
            <Setting<FixAbout>
              label="What is off"
              value={fix.about}
              options={fixAbouts}
              onChange={(about) => change({ about })}
            />
            <div className="flex min-w-0 flex-1 items-center gap-1">
              <Setting<FixState>
                label="State"
                value={fix.state}
                options={fixStates}
                onChange={(state) => change({ state })}
              />
              <ConfirmRemoveButton
                label="Remove all of this"
                question="Remove the correction?"
                detail="Its comments and the marks on the picture go with it. The photo stays."
                onConfirm={remove}
              />
            </div>
          </div>
        ) : (
          <div className="space-y-2 text-xs text-muted-foreground">
            <p>A person or an AI agent works through what is said here, and answers here.</p>
            <TextButton className="inline-flex items-center gap-1" onClick={() => change({ state: 'open' })}>
              <Flag className="size-3.5" /> Only say that it needs correction
            </TextButton>
          </div>
        )}
      </div>
    </div>
  )
}
