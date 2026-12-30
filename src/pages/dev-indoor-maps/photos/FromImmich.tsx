/**
 * Photos to bring in from somebody's own Immich (`immich.ts`): those taken on campus first, by day, with the ones that
 * are in the library already marked. What is chosen goes the way of every photo that is added.
 */
import { memo, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Check, KeyRound, MapPin, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { FORM_ROW_INPUT_CLASS, FormField, FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StyledSelect } from '@/components/ui/styled-select'
import { cn } from '@/lib/utils'
import {
  atCampus,
  broughtIn,
  findImmich,
  immich,
  keepKey,
  keptKey,
  NoKey,
  showsPlace,
  sourceOf,
  type Immich,
  type ImmichNote,
  type ImmichPhoto,
  type Shows,
} from './immich'
import type { Source } from './importFiles'
import type { LibraryPhoto } from './library'

/** Photos drawn at first, and with each “Show more”. */
const SHOWN = 480
type Where = 'campus' | 'all'
type Here = 'new' | 'here' | 'all'
const day = (time?: string) =>
  time
    ? new Date(`${time.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-CA', { dateStyle: 'medium', timeZone: 'UTC' })
    : 'No date'
const count = (n: number) => n.toLocaleString()

/** Its small picture, asked for with the key once it is about to be seen, so not by an address in an `<img>` alone. */
const Tile = memo(function Tile({
  photo,
  note,
  door,
  chosen,
  inLibrary,
  onPress,
}: {
  photo: ImmichPhoto
  note?: ImmichNote
  door: Immich
  chosen: boolean
  inLibrary: boolean
  onPress: (id: string, range: boolean) => void
}) {
  const box = useRef<HTMLButtonElement>(null)
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const element = box.current
    if (!element) return
    const stop = new AbortController()
    let made: string | undefined
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        observer.disconnect()
        door.picture(photo.id, 'small', stop.signal).then(
          (blob) => {
            if (!stop.signal.aborted) setUrl((made = URL.createObjectURL(blob)))
          },
          () => undefined,
        )
      },
      { rootMargin: '400px' },
    )
    observer.observe(element)
    return () => {
      observer.disconnect()
      stop.abort()
      if (made) URL.revokeObjectURL(made)
    }
  }, [photo.id, door])
  const about = [day(photo.time), photo.time?.slice(11, 16), note?.where].filter(Boolean).join(', ')
  return (
    <button
      ref={box}
      type="button"
      aria-pressed={inLibrary ? undefined : chosen}
      aria-label={`${photo.name}, ${about}${inLibrary ? '. In the library: open it' : ''}`}
      title={`${photo.name}\n${about}${inLibrary ? '\nIn the library. Click to open it.' : ''}`}
      className={cn(
        'relative aspect-square overflow-hidden rounded-md bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring',
        chosen && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
      )}
      onClick={(event) => onPress(photo.id, event.shiftKey)}
    >
      {url && (
        <img src={url} alt="" draggable={false} className={cn('size-full object-cover', inLibrary && 'opacity-50')} />
      )}
      {chosen && (
        <span className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">
          <Check className="size-3.5" />
        </span>
      )}
      {inLibrary && (
        <span className="absolute inset-x-1 bottom-1 truncate rounded bg-background/90 px-1 py-0.5 text-2xs font-medium">
          In the library
        </span>
      )}
      {!inLibrary && (note?.camera || photo.lat !== undefined) && (
        <span
          className="absolute bottom-1 left-1 rounded bg-background/90 p-0.5"
          title={note?.camera ? 'Its place was found from the photo' : 'It has its place from GPS'}
        >
          <MapPin className="size-3" />
        </span>
      )}
    </button>
  )
})

function KeyForm({ trouble, onKey }: { trouble?: string; onKey: (key: string) => void }) {
  const [typed, setTyped] = useState('')
  return (
    <form
      className="mx-auto max-w-md space-y-3 py-6"
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        if (typed.trim()) onKey(typed.trim())
      }}
    >
      <FormField label="Your Immich key">
        <input
          type="password"
          className={FORM_INPUT_CLASS}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          autoFocus
        />
      </FormField>
      <p className="text-xs text-muted-foreground">
        In Immich: Account settings, API keys, New API key. It only needs asset.read, asset.view and asset.download. The
        key stays in this browser. The photo server passes it on to Immich and does not keep it.
      </p>
      {trouble && (
        <p role="alert" className="text-sm text-destructive">
          {trouble}
        </p>
      )}
      <Button type="submit" disabled={!typed.trim()}>
        <KeyRound /> Connect
      </Button>
    </form>
  )
}

const NO_NOTES: ReadonlyMap<string, ImmichNote> = new Map()
const NONE: ReadonlySet<string> = new Set()

export function FromImmich({
  library,
  disabled,
  onBring,
  onOpen,
  onClose,
}: {
  library: readonly LibraryPhoto[]
  /** Photos are being read. */
  disabled: boolean
  onBring: (sources: Source[]) => void
  onOpen: (id: string) => void
  onClose: () => void
}) {
  /** Nothing while it is looked for, and null where there is none. */
  const [at, setAt] = useState<string | null>()
  const [key, setKey] = useState(keptKey)
  const [trouble, setTrouble] = useState<string>()
  const [photos, setPhotos] = useState<readonly ImmichPhoto[]>([])
  const [reading, setReading] = useState(true)
  const [notes, setNotes] = useState(NO_NOTES)
  const [where, setWhere] = useState<Where>('campus')
  const [here, setHere] = useState<Here>('new')
  const [shows, setShows] = useState<Shows>('best')
  const [typed, setTyped] = useState('')
  const [found, setFound] = useState<{ words: string; ids: readonly string[] }>()
  const [chosen, setChosen] = useState(NONE)
  const [most, setMost] = useState(SHOWN)
  const last = useRef<string>(undefined)
  const door = useMemo(() => (at && key ? immich(at, key) : undefined), [at, key])

  useEffect(() => {
    let live = true
    void findImmich().then((found) => live && setAt(found ?? null))
    return () => {
      live = false
    }
  }, [])
  useEffect(() => {
    if (!door) return
    const stop = new AbortController()
    const run = async () => {
      setPhotos([])
      setReading(true)
      setTrouble(undefined)
      const [notes] = await Promise.all([
        door.notes(stop.signal),
        door.photos((more) => !stop.signal.aborted && setPhotos((was) => [...was, ...more]), stop.signal),
      ])
      setNotes(notes)
      keepKey(key)
      setReading(false)
    }
    run().catch((error: unknown) => {
      if (stop.signal.aborted) return
      setReading(false)
      setTrouble(error instanceof Error ? error.message : 'Immich did not answer.')
      if (!(error instanceof NoKey)) return
      keepKey('')
      setKey('')
    })
    return () => stop.abort()
  }, [door, key])

  const kept = useMemo(() => broughtIn(photos, library), [photos, library])
  const shown = useMemo(() => {
    const fits = (photo: ImmichPhoto) =>
      (where === 'all' || atCampus(photo, notes)) &&
      (here === 'all' || kept.has(photo.id) === (here === 'here')) &&
      showsPlace(notes.get(photo.id), shows)
    if (found) {
      const byId = new Map(photos.map((photo) => [photo.id, photo]))
      return found.ids.flatMap((id) => byId.get(id) ?? []).filter(fits)
    }
    return photos.filter(fits).sort((a, b) => (b.time ?? '').localeCompare(a.time ?? ''))
  }, [photos, notes, where, here, shows, found, kept])
  const groups = useMemo(() => {
    const some = shown.slice(0, most)
    if (found) return [{ title: `Most like “${found.words}”`, photos: some }]
    const days = new Map<string, ImmichPhoto[]>()
    for (const photo of some) {
      const title = day(photo.time)
      const list = days.get(title)
      if (list) list.push(photo)
      else days.set(title, [photo])
    }
    return [...days].map(([title, photos]) => ({ title, photos }))
  }, [shown, most, found])
  const free = useMemo(() => shown.filter(({ id }) => !kept.has(id)), [shown, kept])
  const placed = useMemo(() => free.filter(({ id, lat }) => lat !== undefined || notes.get(id)?.camera), [free, notes])
  const bring = photos.filter(({ id }) => chosen.has(id) && !kept.has(id))
  const counts = useMemo(
    () => ({ campus: photos.filter((photo) => atCampus(photo, notes)).length, all: photos.length }),
    [photos, notes],
  )

  const choose = (list: readonly ImmichPhoto[], on: boolean) =>
    setChosen((was) => {
      const next = new Set(was)
      for (const { id } of list)
        if (on) next.add(id)
        else next.delete(id)
      return next
    })
  const press = useRef<(id: string, range: boolean) => void>(undefined)
  useEffect(() => {
    press.current = (id, range) => {
      const mine = kept.get(id)
      if (mine) return onOpen(mine)
      const on = !chosen.has(id)
      const [a, b] = [last.current, id].map((one) => free.findIndex((photo) => photo.id === one))
      choose(range && a >= 0 ? free.slice(Math.min(a, b), Math.max(a, b) + 1) : free.filter((p) => p.id === id), on)
      last.current = id
    }
  })
  const [onPress] = useState(() => (id: string, range: boolean) => press.current?.(id, range))

  async function search(event: FormEvent) {
    event.preventDefault()
    const words = typed.trim()
    if (!words || !door) return setFound(undefined)
    try {
      setFound({ words, ids: await door.search(words) })
      setMost(SHOWN)
    } catch (error) {
      setTrouble(error instanceof Error ? error.message : 'Immich did not answer.')
    }
  }
  const change =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value)
      setMost(SHOWN)
    }

  return (
    <DialogShell
      title="From Immich"
      subtitle="Choose photos from your own Immich. They stay there; the library gets a copy."
      onClose={onClose}
      contentProps={{ 'data-testid': 'from-immich' }}
      toolbar={
        door && (
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl<Where>
              label="Where they were taken"
              size="sm"
              value={where}
              onChange={change(setWhere)}
              options={[
                { value: 'campus', label: `At UNBC ${count(counts.campus)}` },
                { value: 'all', label: `Everywhere ${count(counts.all)}` },
              ]}
            />
            <SegmentedControl<Here>
              label="Whether they are in the library"
              size="sm"
              value={here}
              onChange={change(setHere)}
              options={[
                { value: 'new', label: 'Not here yet' },
                { value: 'here', label: `In the library ${count(kept.size)}` },
                { value: 'all', label: 'Both' },
              ]}
            />
            {notes.size > 0 && (
              <StyledSelect
                aria-label="What they show"
                className="h-8 w-56 text-xs"
                value={shows}
                onChange={(event) => change(setShows)(event.target.value as Shows)}
              >
                <option value="best">Clear places, one of each view</option>
                <option value="place">Clear places, all shots</option>
                <option value="area">Crowds and close-ups too</option>
                <option value="all">Everything</option>
              </StyledSelect>
            )}
            <form className="ml-auto flex items-center gap-1" onSubmit={(event) => void search(event)}>
              <input
                type="search"
                aria-label="Search by what they show"
                placeholder="What it shows: stairs, atrium…"
                className={cn(FORM_ROW_INPUT_CLASS, 'w-56')}
                value={typed}
                onChange={(event) => {
                  setTyped(event.target.value)
                  if (!event.target.value) setFound(undefined)
                }}
              />
              <Button type="submit" size="icon" variant="outline" aria-label="Search">
                <Search />
              </Button>
            </form>
          </div>
        )
      }
      footer={
        door && (
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            <p role="status" className="mr-auto text-xs text-muted-foreground">
              {reading
                ? `Reading Immich: ${count(photos.length)} photos so far…`
                : bring.length
                  ? `${count(bring.length)} chosen. Those that have a place go on the map there; the others are looked up among the photos here.`
                  : `${count(shown.length)} shown.`}
            </p>
            {chosen.size > 0 && (
              <Button variant="outline" onClick={() => setChosen(NONE)}>
                Choose none
              </Button>
            )}
            {placed.length > 0 && placed.length < free.length && (
              <Button variant="outline" disabled={reading} onClick={() => choose(placed, true)}>
                <MapPin /> Choose the {count(placed.length)} that have a place
              </Button>
            )}
            {free.length > 0 && (
              <Button variant="outline" disabled={reading} onClick={() => choose(free, true)}>
                Choose all {count(free.length)}
              </Button>
            )}
            <Button
              disabled={!bring.length || disabled}
              onClick={() => onBring(bring.map((photo) => sourceOf(photo, door, notes.get(photo.id))))}
            >
              Bring in {bring.length ? count(bring.length) : ''}
            </Button>
          </div>
        )
      }
    >
      {at === undefined ? (
        <p role="status" className="py-6 text-center text-sm">
          Looking for Immich…
        </p>
      ) : at === null ? (
        <p className="py-6 text-center text-sm">
          No Immich is set up here. Whoever runs the photo server can add its address: see “Photos from Immich” in
          docs/photo-library-server.md.
        </p>
      ) : !door ? (
        <KeyForm trouble={trouble} onKey={setKey} />
      ) : (
        <div className="space-y-4">
          {trouble && (
            <p role="alert" className="text-sm text-destructive">
              {trouble}
            </p>
          )}
          {groups.map(({ title, photos }) => {
            const some = photos.filter(({ id }) => !kept.has(id))
            const all = some.length > 0 && some.every(({ id }) => chosen.has(id))
            return (
              <section
                key={title}
                className="space-y-1.5 [contain-intrinsic-size:auto_14rem] [content-visibility:auto]"
                aria-label={title}
              >
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-medium">{title}</h3>
                  <span className="text-xs text-muted-foreground">{count(photos.length)}</span>
                  {some.length > 0 && (
                    <Button size="xs" variant="ghost" onClick={() => choose(some, !all)}>
                      {all ? 'None of these' : 'All of these'}
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2 p-0.5">
                  {photos.map((photo) => (
                    <Tile
                      key={photo.id}
                      photo={photo}
                      note={notes.get(photo.id)}
                      door={door}
                      chosen={chosen.has(photo.id)}
                      inLibrary={kept.has(photo.id)}
                      onPress={onPress}
                    />
                  ))}
                </div>
              </section>
            )
          })}
          {!reading && !shown.length && <p className="py-6 text-center text-sm">No photos like that.</p>}
          {shown.length > most && (
            <Button variant="outline" onClick={() => setMost(most + SHOWN)}>
              Show more ({count(shown.length - most)} left)
            </Button>
          )}
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              keepKey('')
              setKey('')
            }}
          >
            <KeyRound /> Use another key
          </Button>
        </div>
      )}
    </DialogShell>
  )
}
