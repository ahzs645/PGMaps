/** The notes on the photo beside the model: the bar to draw them with, and the notes as they lie over each picture. */
import { useRef, useState, type ReactNode } from 'react'
import { NotesToolbar, type NoteTool } from '@/components/notes/NotesToolbar'
import { Button } from '@/components/ui/button'
import { PictureNotes } from '@/components/notes/PictureNotes'
import type { PicturePoint } from '@/components/notes/pictureNoteShapes'
import { MAP_NOTE_COLORS } from '@/lib/fieldNotes/mapNotes'
import { MAX_PHOTO_NOTES, MAX_POINTS, onlyOf, shareOf, talkOf, type PhotoNote, type Share } from './fixes'
import { FixTalk } from './FixTalk'
import type { Correction } from './useCorrection'

/**
 * Whether one is commenting, and the note whose words are open. The page has them, as the sidebar opens both too. While
 * one is, nothing that is done to the pictures turns or moves the photo.
 */
export interface Marking {
  open: boolean
  note?: string
}

const NONE: readonly PhotoNote[] = []

export function useBesideNotes({
  correction,
  marking,
  onMarking,
  shape,
  toWhole = (at) => at,
  toSeen = (at) => at,
  spotsOf,
}: {
  correction: Correction
  marking: Marking
  onMarking: (marking: Marking) => void
  /** Width over height of what is shown. */
  shape: number
  /** Of a panorama only a part is seen: a place in that as one in the whole picture, and back. */
  toWhole?: (at: Share) => Share
  toSeen?: (at: Share) => Share | undefined
  /** Where places of what is shown are on the model, and the camera they were found with. */
  spotsOf: (points: readonly Share[]) => Pick<PhotoNote, 'spots' | 'camera'>
}): { bar: ReactNode; over: (on: 'photo' | 'model') => ReactNode; drawing: boolean } {
  const { fix, change, remove } = correction
  // To comment is to mark a spot, so the pen is in hand from the start.
  const [tool, setTool] = useState<NoteTool>('sketch')
  const [color, setColor] = useState<string>(MAP_NOTE_COLORS[0])
  const [arrow, setArrow] = useState(true)
  const [visible, setVisible] = useState(true)
  /** Of the two pictures, the one whose note was pressed. */
  const [side, setSide] = useState<'photo' | 'model'>('photo')
  const focusRef = useRef<string | null>(null)
  /** The note just drawn. It asks for its own words, and for no reply to them yet. */
  const [fresh, setFresh] = useState<string>()
  const notes = fix?.notes ?? NONE
  // An open note is read or written in, and not drawn over.
  const inHand = marking.open && !marking.note ? tool : null
  const seen = visible
    ? notes.flatMap((note, i) => {
        const points = note.points.map(toSeen)
        // One that is partly behind the one who looks round has no whole shape to draw.
        return points.every((point) => point !== undefined)
          ? [{ ...note, points, number: i + 1, replies: talkOf(fix!, note.id).length }]
          : []
      })
    : []
  const draw = (on: 'photo' | 'model', kind: PhotoNote['kind'], drawn: PicturePoint[]) => {
    if (notes.length >= MAX_PHOTO_NOTES) return
    const points = drawn.slice(0, MAX_POINTS)
    const note: PhotoNote = {
      id: crypto.randomUUID(),
      kind,
      points: points.map((point) => shareOf(toWhole(point))),
      text: '',
      color,
      ...(kind === 'line' && arrow && { arrow: true }),
      createdAt: new Date().toISOString(),
      on,
      ...spotsOf(points),
    }
    change({ notes: [...notes, note] })
    focusRef.current = note.id
    setFresh(note.id)
    setSide(on)
    onMarking({ open: true, note: note.id })
  }
  return {
    drawing: !!inHand,
    bar: marking.open && (
      <NotesToolbar
        on="photo"
        className="w-fit"
        closeWords="Done"
        tool={inHand}
        onTool={(next) => {
          setTool(next)
          // Something is drawn to be seen.
          if (next) setVisible(true)
          onMarking({ open: true })
        }}
        color={color}
        onColor={setColor}
        arrow={arrow}
        onArrow={setArrow}
        visible={visible}
        onVisible={setVisible}
        count={notes.length}
        disabled={notes.length >= MAX_PHOTO_NOTES}
        onClose={() => {
          setTool('sketch')
          onMarking({ open: false })
        }}
      />
    ),
    over: (on) => (
      <PictureNotes
        notes={seen}
        shape={shape}
        tool={inHand}
        color={color}
        arrow={arrow}
        selected={marking.note}
        editing={side === on}
        focusRef={focusRef}
        onSelect={(note) => {
          setSide(on)
          setFresh(undefined)
          onMarking({ ...marking, note })
        }}
        onDraw={(kind, points) => draw(on, kind, points)}
        onChange={(id, patch) =>
          change({ notes: notes.map((note) => (note.id === id ? { ...note, ...patch } : note)) })
        }
        onRemove={(id) => {
          const note = notes.find((one) => one.id === id)
          if (fix && note && onlyOf(fix, note)) remove()
          else change({ notes: notes.filter((one) => one !== note) })
        }}
        onToolDone={() => setTool(null)}
        under={(note) =>
          note === fresh && !!fix && !talkOf(fix, note).length ? (
            <Button
              size="sm"
              title="Ctrl or ⌘ and Enter"
              onClick={() => {
                setFresh(undefined)
                onMarking({ open: true })
              }}
            >
              Done
            </Button>
          ) : (
            fix && <FixTalk key={note} talk={talkOf(fix, note)} note={note} correction={correction} />
          )
        }
      />
    ),
  }
}
