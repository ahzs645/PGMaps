/**
 * The notes bar: a tool, its colour, the arrow option for lines, and showing or hiding every note. The road designer
 * draws on its plan with it and the campus photo map on a photo.
 */
import type { ReactNode } from 'react'
import { Eye, EyeOff, Hexagon, MapPin, MoveUpRight, PenLine, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { MapNoteKind } from '@/lib/fieldNotes/mapNotes'
import { cn } from '@/lib/utils'
import { NoteColors } from './NoteFields'

export type NoteTool = MapNoteKind | null

const TOOLS: { tool: MapNoteKind; label: string; hint: (on: string) => string; icon: typeof PenLine }[] = [
  {
    tool: 'sketch',
    label: 'Pen',
    hint: (on) => (on === 'photo' ? 'Click a spot, or draw round it.' : `Drag on the ${on} to draw.`),
    icon: PenLine,
  },
  { tool: 'pin', label: 'Pin', hint: () => 'Click where the pin goes.', icon: MapPin },
  { tool: 'line', label: 'Line', hint: () => 'Click points; double-click or Enter to finish.', icon: MoveUpRight },
  { tool: 'area', label: 'Area', hint: () => 'Click corners; double-click or Enter to finish.', icon: Hexagon },
]

export function NotesToolbar({
  on = 'map',
  tool,
  onTool,
  color,
  onColor,
  arrow,
  onArrow,
  visible,
  onVisible,
  count,
  exchange,
  onClose,
  closeWords,
  disabled,
  className,
}: {
  /** What is drawn on. */
  on?: 'map' | 'photo'
  tool: NoteTool
  onTool: (tool: NoteTool) => void
  color: string
  onColor: (color: string) => void
  arrow: boolean
  onArrow: (arrow: boolean) => void
  visible: boolean
  onVisible: (visible: boolean) => void
  count: number
  exchange?: ReactNode
  onClose: () => void
  /** Words on the button that closes the bar, where that is the way out of a mode. A cross without. */
  closeWords?: string
  disabled?: boolean
  className?: string
}) {
  return (
    <div
      role="toolbar"
      aria-label={on === 'map' ? 'Map notes' : 'Photo notes'}
      className={cn(
        'pointer-events-auto flex max-w-full flex-wrap items-center gap-1 rounded-md border bg-background/95 p-1 text-xs shadow-sm backdrop-blur-sm',
        className,
      )}
      data-map-export-ignore
    >
      {/* How to use a tool is its button's title, so picking one does not grow the bar a line. */}
      {TOOLS.map(({ tool: entry, label, hint, icon: Icon }) => (
        <Button
          key={entry}
          size="xs"
          variant="ghost"
          className={cn('gap-1', tool === entry && 'bg-accent text-accent-foreground')}
          title={`${label} · ${hint(on)} Esc to stop.`}
          aria-pressed={tool === entry}
          disabled={disabled}
          onClick={() => onTool(tool === entry ? null : entry)}
        >
          <Icon className="size-3.5" />
          {label}
        </Button>
      ))}
      <span aria-hidden className="mx-0.5 h-5 w-px bg-border" />
      <NoteColors value={color} onChange={onColor} />
      {tool === 'line' && (
        <label className="ml-1 flex items-center gap-1">
          <input type="checkbox" checked={arrow} onChange={(event) => onArrow(event.target.checked)} />
          Arrow
        </label>
      )}
      <span aria-hidden className="mx-0.5 h-5 w-px bg-border" />
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={`${visible ? 'Hide' : 'Show'} ${on} notes`}
        title={`${visible ? 'Hide' : 'Show'} ${count} note${count === 1 ? '' : 's'}`}
        aria-pressed={!visible}
        onClick={() => onVisible(!visible)}
      >
        {visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
      </Button>
      {exchange}
      {closeWords ? (
        <Button size="xs" variant="outline" onClick={onClose}>
          {closeWords}
        </Button>
      ) : (
        <Button size="icon-xs" variant="ghost" aria-label="Close notes bar" onClick={onClose}>
          <X className="size-3.5" />
        </Button>
      )}
    </div>
  )
}
