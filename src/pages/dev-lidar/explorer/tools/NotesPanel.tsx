import { ArrowDown, ArrowUp, Camera, FolderOpen, MapPin, Play, Save, Trash2, Video } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { MapToolPanel } from '@/components/ui/map-tool-panel'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { PlaybackControls } from '@/components/ui/playback-controls'
import { downloadBlob } from '@/lib/download'
import { cn } from '@/lib/utils'
import { num } from '../viewState'
import { NOTE_LIMITS, type Stop } from './notes'
import type { Notes } from './useNotes'

const nameOf = (stop: Stop) => stop.title.trim() || (stop.at ? 'Untitled note' : 'Saved view')
const clock = (ms: number) => num(ms / 1000, 0) + ' s'

function EditStop({ notes, stop, index }: { notes: Notes; stop: Stop; index: number }) {
  const { edit } = notes
  return (
    <div className="space-y-2 border-t px-2 pb-2 pt-2">
      <input
        className={FORM_INPUT_CLASS}
        aria-label="Title"
        placeholder="Title"
        value={stop.title}
        maxLength={NOTE_LIMITS.title}
        onChange={(e) => edit(stop.id, { title: e.target.value })}
      />
      <textarea
        className={cn(FORM_INPUT_CLASS, 'min-h-16 resize-y')}
        aria-label="Text"
        placeholder="What to look at here"
        value={stop.text}
        maxLength={NOTE_LIMITS.text}
        onChange={(e) => edit(stop.id, { text: e.target.value })}
      />
      <NumericRangeField
        label="Stay in the tour"
        min={1}
        max={30}
        step={1}
        display={clock(stop.holdMs)}
        value={stop.holdMs / 1000}
        onChange={(seconds) => edit(stop.id, { holdMs: seconds * 1000 })}
      />
      <div className="flex items-center gap-1">
        <Button size="xs" variant="outline" className="mr-auto" onClick={() => notes.retake(stop.id)}>
          <Camera /> Use this view
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Move up"
          disabled={index === 0}
          onClick={() => notes.move(stop.id, -1)}
        >
          <ArrowUp />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Move down"
          disabled={index === notes.stops.length - 1}
          onClick={() => notes.move(stop.id, 1)}
        >
          <ArrowDown />
        </Button>
        <Button size="icon-xs" variant="ghost" aria-label="Delete" onClick={() => notes.remove(stop.id)}>
          <Trash2 />
        </Button>
      </div>
    </div>
  )
}

/** The notes of a plot in the order of their tour. While it plays, only the words of the stop it is at. */
export function NotesPanel({ notes, plot, onClose }: { notes: Notes; plot: string; onClose: () => void }) {
  const { stops, tour, adding, active } = notes
  const at = stops.findIndex((stop) => stop.id === active)
  const current = stops[at]
  return (
    <MapToolPanel
      title={tour ? 'Tour · ' + (at + 1) + ' of ' + stops.length : 'Notes and tour'}
      icon={tour ? Video : MapPin}
      aria-label="Notes and tour"
      help="A note is pinned to a return and keeps the view it was written in. The tour visits notes and saved views in this order. They are kept in this browser for this plot and are not part of a shared link. Save them to a file to move them or to keep a copy."
      helpLabel="About notes"
      onClose={tour ? notes.stop : onClose}
      closeLabel={tour ? 'End tour' : 'Close notes'}
      hint={
        adding
          ? 'Click the return that the note is about.'
          : !stops.length
            ? 'Pin a note to a return, or keep the view you have now.'
            : undefined
      }
      status={notes.error || undefined}
      statusTone="warning"
      actions={
        tour ? undefined : (
          <>
            {stops.length > 0 && (
              <Button
                size="xs"
                variant="outline"
                className="mr-auto"
                title="Play the tour"
                onClick={() => notes.seek(0, true)}
              >
                <Play /> Play
              </Button>
            )}
            <Button size="xs" variant="outline" title="Keep the view you have now" onClick={() => notes.insert(null)}>
              <Camera /> Add view
            </Button>
            <Button size="xs" aria-pressed={adding} onClick={() => notes.setAdding(!adding)}>
              <MapPin /> {adding ? 'Cancel' : 'Add note'}
            </Button>
          </>
        )
      }
    >
      {tour ? (
        <>
          <div aria-live="polite" className="max-h-40 space-y-1 overflow-y-auto">
            {current && <p className="text-sm font-semibold">{nameOf(current)}</p>}
            {current?.text && <p className="whitespace-pre-wrap text-sm leading-snug">{current.text}</p>}
          </div>
          <PlaybackControls
            mode="continuous"
            label="Tour"
            seekLabel="Tour position"
            playLabel="Play tour"
            pauseLabel="Pause tour"
            value={tour.ms}
            max={tour.durationMs}
            step={100}
            formatValue={clock}
            playing={tour.playing}
            onPlayingChange={(playing) => notes.seek(playing && tour.ms >= tour.durationMs ? 0 : tour.ms, playing)}
            onValueChange={(ms) => notes.seek(ms, false)}
          />
        </>
      ) : (
        <>
          {stops.length > 0 && (
            <ol className="max-h-[min(18rem,40vh)] divide-y overflow-y-auto overscroll-contain rounded-md border">
              {stops.map((stop, i) => (
                <li key={stop.id} className={cn(stop.id === active && 'bg-muted/50')}>
                  <button
                    type="button"
                    className="flex min-h-8 w-full items-center gap-2 px-2 py-1 text-left hover:bg-accent touch:min-h-11"
                    aria-expanded={stop.id === active}
                    onClick={() => notes.show(stop.id === active ? null : stop.id)}
                  >
                    <span className="w-4 shrink-0 text-right tabular-nums text-muted-foreground">{i + 1}</span>
                    {stop.at ? (
                      <MapPin className="size-3.5 shrink-0" aria-label="Pinned note" />
                    ) : (
                      <Camera className="size-3.5 shrink-0" aria-label="View" />
                    )}
                    <span className="min-w-0 truncate font-medium">{nameOf(stop)}</span>
                  </button>
                  {stop.id === active && <EditStop notes={notes} stop={stop} index={i} />}
                </li>
              ))}
            </ol>
          )}
          <div className="flex gap-1">
            <FileButton
              label="Open notes file"
              accept=".json,application/json"
              size="xs"
              variant="ghost"
              onFiles={([file]) => void notes.open(file)}
            >
              <FolderOpen /> Open…
            </FileButton>
            {stops.length > 0 && (
              <Button size="xs" variant="ghost" onClick={() => downloadBlob(notes.file(), plot + '-notes.json')}>
                <Save /> Save to file
              </Button>
            )}
          </div>
        </>
      )}
    </MapToolPanel>
  )
}
