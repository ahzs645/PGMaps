/** What a person writes and picks for one note: its words, its colour, a line's arrow, and taking it away. */
import type { RefObject } from 'react'
import { Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { MAP_NOTE_COLORS, MAX_NOTE_TEXT, type MapNote } from '@/lib/fieldNotes/mapNotes'
import { cn } from '@/lib/utils'

export function NoteColors({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Note colour" className="flex items-center gap-1">
      {MAP_NOTE_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={value === color}
          aria-label={`Colour ${color}`}
          className={cn(
            'size-5 rounded-full border-2 border-background shadow-[0_0_0_1px_rgb(0_0_0/0.2)]',
            value === color && 'ring-2 ring-ring ring-offset-1',
          )}
          style={{ backgroundColor: color }}
          onClick={() => onChange(color)}
        />
      ))}
    </div>
  )
}

type Fields = Pick<MapNote, 'text' | 'color' | 'arrow'>

export function NoteFields({
  note,
  focusRef,
  disabled,
  testId,
  onChange,
  onRemove,
}: {
  note: Fields & Pick<MapNote, 'id' | 'kind'>
  /**
   * The id of a note just drawn, whose words are asked for at once. The card mounts in a portal, where `autoFocus` does
   * not fire, so the field takes the focus itself and clears this.
   */
  focusRef: RefObject<string | null>
  disabled?: boolean
  testId?: string
  onChange: (patch: Partial<Fields>) => void
  onRemove: () => void
}) {
  return (
    <div className="space-y-2" data-testid={testId}>
      <textarea
        aria-label="Note text"
        className="min-h-16 w-full resize-y rounded-md border border-input bg-background px-2 py-1.5 text-base md:text-xs"
        placeholder="Write a note…"
        maxLength={MAX_NOTE_TEXT}
        ref={(field) => {
          if (!field || focusRef.current !== note.id) return
          focusRef.current = null
          requestAnimationFrame(() => field.focus({ preventScroll: true }))
        }}
        disabled={disabled}
        value={note.text}
        onChange={(event) => onChange({ text: event.target.value })}
      />
      <div className="flex items-center justify-between gap-2">
        <NoteColors value={note.color} onChange={(color) => onChange({ color })} />
        {/* What was written is nowhere else, so it is not lost to one press. */}
        {note.text.trim() ? (
          <ConfirmRemoveButton
            label="Delete note"
            question="Delete this note?"
            detail="Its words go with it."
            disabled={disabled}
            onConfirm={onRemove}
          />
        ) : (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Delete note"
            title="Delete note"
            disabled={disabled}
            onClick={onRemove}
          >
            <Trash2 className="size-3.5" />
          </Button>
        )}
      </div>
      {note.kind === 'line' && (
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={!!note.arrow}
            disabled={disabled}
            onChange={(event) => onChange({ arrow: event.target.checked || undefined })}
          />
          Arrow at the end
        </label>
      )}
    </div>
  )
}
