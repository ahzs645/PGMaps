/** The talk about a photo or about one note on it: what people and agents said, and a box to say more in. */
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { Bot, MapPin, User } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { TextButton } from '@/components/ui/text-button'
import { pgTimeFormatter } from '@/lib/pgTime'
import { cn } from '@/lib/utils'
import { moveWords } from './agentWork'
import { MAX_COMMENT_TEXT, speakers, type FixComment, type Speaker } from './fixes'
import type { Correction } from './useCorrection'

/** What a person calls themselves in comments, kept in this browser. Without one a comment is from a person. */
const NAME = 'pgmaps-comment-name'
const listeners = new Set<() => void>()
const listen = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
function readName() {
  try {
    return localStorage.getItem(NAME) ?? ''
  } catch {
    return ''
  }
}
function keepName(name: string) {
  try {
    if (name) localStorage.setItem(NAME, name)
    else localStorage.removeItem(NAME)
  } catch {
    // Storage is off: comments go without a name.
  }
  for (const listener of listeners) listener()
}
const useName = () => useSyncExternalStore(listen, readName)

/** What was written and not sent, by photo and note, so going to another photo loses none of it. */
const drafts = new Map<string, string>()

const icons: Record<Speaker, typeof Bot> = { person: User, agent: Bot, page: MapPin }
const when = pgTimeFormatter({ dateStyle: 'medium', timeStyle: 'short' })
const sends = (send: () => void) => (event: KeyboardEvent) => {
  if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
  event.preventDefault()
  send()
}

function Comment({ comment, onChange }: { comment: FixComment; onChange: (text: string) => void }) {
  const { by, name, text, at, edited, moved } = comment
  const [words, setWords] = useState<string>()
  const Icon = icons[by]
  const time = Date.parse(at)
  const save = () => {
    if (!words?.trim()) return
    if (words.trim() !== text) onChange(words)
    setWords(undefined)
  }
  return (
    <li className={cn('space-y-1 rounded-md border p-2 text-xs', by !== 'person' && 'bg-muted/50')}>
      <div className="flex flex-wrap items-center gap-x-1.5 text-muted-foreground">
        <Icon aria-hidden className="size-3.5" />
        <span className="font-medium text-foreground">{name ?? speakers[by]}</span>
        {name && by !== 'person' && <span>{speakers[by]}</span>}
        {Number.isFinite(time) && <time dateTime={at}>{when(time)}</time>}
        {edited && <span>edited</span>}
        {by === 'person' && words === undefined && (
          <TextButton className="ml-auto" onClick={() => setWords(text)}>
            Edit
          </TextButton>
        )}
      </div>
      {words === undefined ? (
        <>
          <p className="whitespace-pre-wrap break-words">{text}</p>
          {moved && (
            <p className="text-muted-foreground">
              {moved.from ? `Camera: ${moveWords(moved.from, moved.to)}.` : 'It had no camera before.'}
            </p>
          )}
        </>
      ) : (
        <div className="space-y-1.5">
          <textarea
            aria-label="Edit the comment"
            className={cn(FORM_INPUT_CLASS, 'min-h-16')}
            maxLength={MAX_COMMENT_TEXT}
            value={words}
            onChange={(event) => setWords(event.target.value)}
            onKeyDown={sends(save)}
          />
          <div className="flex items-center gap-1.5">
            <Button size="sm" disabled={!words.trim()} onClick={save}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setWords(undefined)}>
              Cancel
            </Button>
            <ConfirmRemoveButton
              className="ml-auto"
              label="Remove this comment"
              question="Remove this comment?"
              onConfirm={() => onChange('')}
            />
          </div>
        </div>
      )}
    </li>
  )
}

export function FixTalk({
  talk,
  note,
  correction: { id: photo, say, resay },
  asks,
  low = false,
}: {
  /** What was said, the oldest first (`talkOf`). */
  talk: readonly FixComment[]
  /** The note it is about. */
  note?: string
  correction: Correction
  /** What the empty box asks for. */
  asks: string
  /** In a low, wide place: the talk scrolls over the box, which stays in view with its button beside it. */
  low?: boolean
}) {
  const key = `${photo}|${note ?? ''}`
  const [, drawn] = useState(0)
  const [naming, setNaming] = useState(false)
  const name = useName()
  const text = drafts.get(key) ?? ''
  const write = (words: string) => {
    if (words) drafts.set(key, words)
    else drafts.delete(key)
    drawn((n) => n + 1)
  }
  const send = () => {
    if (!text.trim()) return
    say(text, { ...(name && { name }), ...(note && { note }) })
    write('')
  }
  const list = useRef<HTMLOListElement>(null)
  const { length } = talk
  // The last word is what is looked for.
  useEffect(() => {
    if (low) list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [low, length, photo])
  return (
    <div className={cn('space-y-2', low && 'md:flex md:h-full md:flex-col')}>
      {!!talk.length && (
        <ol
          ref={list}
          className={cn('space-y-1.5', low && 'md:min-h-0 md:flex-1 md:overflow-y-auto')}
          aria-label={note ? 'Replies to this note' : 'Comments'}
        >
          {talk.map((comment) => (
            <Comment key={comment.id} comment={comment} onChange={(words) => resay(comment.id, words)} />
          ))}
        </ol>
      )}
      <div className={cn('space-y-2', low && 'md:flex md:items-center md:gap-2 md:space-y-0')}>
        <textarea
          aria-label={note ? 'Reply to this note' : 'Comment'}
          className={cn(FORM_INPUT_CLASS, note ? 'min-h-12' : 'min-h-16', low && 'md:h-10 md:min-h-10 md:flex-1')}
          placeholder={asks}
          maxLength={MAX_COMMENT_TEXT}
          value={text}
          onChange={(event) => write(event.target.value)}
          onKeyDown={sends(send)}
        />
        <div className={cn('flex items-center gap-2', low ? 'shrink-0' : 'flex-wrap')}>
          <Button size="sm" disabled={!text.trim()} title="Ctrl or ⌘ and Enter" onClick={send}>
            {note || talk.length ? 'Reply' : 'Comment'}
          </Button>
          {naming ? (
            <input
              aria-label="Your name on comments"
              className={cn(FORM_INPUT_CLASS, 'w-36 flex-1')}
              placeholder="Your name"
              maxLength={80}
              defaultValue={name}
              // It opens in answer to a press on the name.
              ref={(field) => field?.focus()}
              onBlur={(event) => {
                keepName(event.target.value.trim())
                setNaming(false)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
              }}
            />
          ) : (
            <TextButton className="text-xs" title="Others see it beside your comments" onClick={() => setNaming(true)}>
              {name ? `as ${name}` : 'Add your name'}
            </TextButton>
          )}
        </div>
      </div>
    </div>
  )
}
