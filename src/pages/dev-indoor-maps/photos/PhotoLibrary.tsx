/**
 * The campus photo map (`?view=photos`): every photo in the library where it was taken and the way it looks, with ways
 * to add more and to place them. The library is the person's own and stays in this browser until they save it.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { ArrowLeft, Download, Images, Plus, Sparkles } from 'lucide-react'
import { MapSectionLayout, MAP_SIDEBAR_CLASS } from '@/components/layout/MapSectionLayout'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FileButton } from '@/components/ui/file-button'
import { FileDropTarget } from '@/components/ui/file-drop-target'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, MapSidebarShell, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { useRead } from '@/lib/state/web/hooks'
import { photoModel } from '../campusPhotoScene'
import { picturePixels } from '../campusPhotoFile'
import { groundAtom } from '../state/web'
import { cameraFromAlike, findAlike, type Alike } from './alike'
import { LIBRARY_FILES } from './importFiles'
import {
  eyeHeight,
  filtered,
  levelName,
  levels,
  noFilter,
  sideOf,
  sides,
  stateOf,
  states,
  type LibraryPhoto,
  type PhotoState,
} from './library'
import { photoFile } from './libraryStore'
import { PhotoDetails } from './PhotoDetails'
import { colourings, PhotoLibraryMap, type Colouring } from './PhotoLibraryMap'
import { usePhotoLibrary } from './usePhotoLibrary'

const BY_HAND = 'Placed by hand'
/** Degrees across, for a photo whose lens is not known. */
const LENS = 65

const intoView = (row: HTMLElement | null) => row?.scrollIntoView({ block: 'center' })
const stateOrder = Object.keys(states) as PhotoState[]
const Dot = ({ colour }: { colour: string }) => (
  <span aria-hidden className="inline-block size-2 shrink-0 rounded-full" style={{ backgroundColor: colour }} />
)
const bySide = [
  { value: '', label: 'All' },
  { value: 'outdoors', label: 'Outdoors' },
  { value: 'indoors', label: 'Indoors' },
]

export default function PhotoLibrary() {
  const terrain = useRead(groundAtom)
  const ground = terrain.data
  const library = usePhotoLibrary(ground)
  const { photos = [], pictures, urls, reading, notes } = library
  const [params, setParams] = useSearchParams()
  const [filter, setFilter] = useState(noFilter)
  const [colouring, setColouring] = useState<Colouring>('side')
  const [placing, setPlacing] = useState(false)
  const [found, setFound] = useState<ReadonlyMap<string, readonly Alike[]>>(new Map())
  const [looking, setLooking] = useState<number>()
  const [trying, setTrying] = useState<string>()
  const [trouble, setTrouble] = useState('')
  const search = useRef<AbortController>(undefined)
  useEffect(() => () => search.current?.abort(), [])
  const busy = !!reading || !!trying
  const chosen = photos.find(({ id }) => id === params.get('photo'))
  const shown = useMemo(() => filtered(photos, filter), [photos, filter])
  const sets = useMemo(() => [...new Set(photos.flatMap(({ set }) => set ?? []))].sort(), [photos])
  const colours: {
    names: Record<string, string>
    colours: Record<string, string>
    of: (photo: LibraryPhoto) => string
  } = colourings[colouring]
  const inUse = useMemo(() => new Set(photos.map(colours.of)), [photos, colours])
  const counts = useMemo(() => {
    const counted = new Map<PhotoState, number>()
    for (const photo of photos) counted.set(stateOf(photo), (counted.get(stateOf(photo)) ?? 0) + 1)
    return counted
  }, [photos])

  // Back on the list, the photo that was open is in view again.
  const [last, setLast] = useState('')
  function choose(id?: string) {
    if (chosen) setLast(chosen.id)
    setPlacing(false)
    setTrouble('')
    setParams(
      (was) => {
        const next = new URLSearchParams(was)
        if (id) next.set('photo', id)
        else next.delete('photo')
        return next
      },
      { replace: true },
    )
  }
  function place(photo: LibraryPhoto, { lng, lat }: { lng: number; lat: number }) {
    setPlacing(false)
    const altitudeMeters = eyeHeight(photo.level, ground?.([lng, lat]))
    const { camera } = photo
    library.change(photo.id, {
      camera: camera
        ? { ...camera, lng, lat, ...(photo.how === BY_HAND && { altitudeMeters }) }
        : { lng, lat, altitudeMeters, bearing: 0, pitch: 0, roll: 0, hfov: LENS },
      how: BY_HAND,
      check: 'rough',
      points: undefined,
    })
  }

  /** The photos a new one is compared with: those on the list, or all when none there has a place. */
  const withPlace = (list: readonly LibraryPhoto[]) =>
    list.flatMap((photo) => {
      const picture = photo.camera && pictures.get(photo.id)
      return picture ? [{ photo, picture }] : []
    })
  const among = withPlace(shown).length > 1 ? withPlace(shown) : withPlace(photos)
  const lost = photos.filter((photo) => !photo.camera && pictures.has(photo.id))
  async function look(asked: readonly LibraryPhoto[]) {
    const control = new AbortController()
    search.current = control
    setTrouble('')
    setLooking(0)
    try {
      await findAlike(
        asked.map(({ id }) => ({ id, picture: pictures.get(id)! })),
        among,
        {
          found: (id, alike) => setFound((was) => new Map(was).set(id, alike)),
          progress: setLooking,
          signal: control.signal,
        },
      )
    } catch (error) {
      if (!control.signal.aborted)
        setTrouble(error instanceof Error ? error.message : 'The photos could not be compared.')
    } finally {
      setLooking(undefined)
    }
  }
  async function take(photo: LibraryPhoto, { photo: other }: Alike) {
    const picture = pictures.get(photo.id)
    const reference = pictures.get(other.id)
    if (!other.camera) return
    setTrying(other.id)
    setTrouble('')
    try {
      const solved =
        picture && reference && other.level === 'outdoors'
          ? await cameraFromAlike(
              photoModel('main', ground),
              { pixels: await picturePixels(picture), hfov: photo.camera?.hfov },
              { pixels: await picturePixels(reference), camera: other.camera },
              new AbortController().signal,
            ).catch(() => null)
          : null
      library.change(photo.id, {
        camera: solved ?? other.camera,
        level: photo.level ?? other.level,
        building: photo.building ?? other.building,
        how: solved ? 'Worked out from a photo alike' : 'Beside a photo alike',
        check: 'rough',
        points: undefined,
      })
    } finally {
      setTrying(undefined)
    }
  }
  async function openFile(id: string) {
    const file = await photoFile(id).catch(() => undefined)
    if (!file) return setTrouble('The photo could not be opened.')
    // A browser that cannot show the file itself still has the small picture.
    const url = URL.createObjectURL(/hei[cf]/i.test(file.name + file.type) ? (pictures.get(id) ?? file) : file)
    window.open(url, '_blank', 'noopener')
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  const add = (
    <FileButton
      multiple
      variant="default"
      size="sm"
      label="Add photos or a library file"
      accept={LIBRARY_FILES}
      disabled={!library.photos || busy || terrain.loading}
      onFiles={(files) => void library.add(files)}
    >
      <Plus /> Add photos
    </FileButton>
  )
  const status = reading && (
    <p role="status" className="text-xs">
      {reading.of ? `${reading.doing} ${reading.done} of ${reading.of}…` : `${reading.doing} files…`}
    </p>
  )
  const list = (
    <>
      <SidebarSection className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {add}
          {!!photos.length && (
            <ActionMenu
              label="Save the library"
              align="start"
              triggerClassName="inline-flex h-9 w-auto items-center gap-1.5 rounded-md border px-3 text-sm"
              trigger={
                <>
                  <Download className="size-4" /> Save
                </>
              }
              items={[
                {
                  id: 'details',
                  label: 'Places and notes',
                  description: 'One small file. Keep it beside the photos.',
                  onSelect: () => void library.save('details'),
                },
                {
                  id: 'all',
                  label: 'Everything, with the photos',
                  description: 'One archive that opens here again.',
                  onSelect: () => void library.save('all'),
                },
                {
                  id: 'table',
                  label: 'Table for a spreadsheet',
                  description: 'A row a photo. It can be added back.',
                  onSelect: () => void library.save('table'),
                },
              ]}
            />
          )}
        </div>
        {status}
        <p className="text-xs text-muted-foreground">
          Photos stay in this browser and are never uploaded. Save the library to keep it or open it somewhere else.
        </p>
      </SidebarSection>
      {!!notes.length && (
        <InlineAlert tone="warning" title="Adding photos">
          {notes.slice(0, 5).map((note) => (
            <p key={note}>{note}</p>
          ))}
          {notes.length > 5 && <p>And {notes.length - 5} more.</p>}
        </InlineAlert>
      )}
      {library.photos && !photos.length && !reading && (
        <SidebarSection title="Start here" className="space-y-1 text-sm">
          <p>Add photos, a library file, or both. A folder downloaded from Google Drive works as it is.</p>
          <p>A photo with a location goes on the map by itself. Others can be placed by hand or by photos alike.</p>
        </SidebarSection>
      )}
      {!!photos.length && (
        <>
          <SidebarSection className="space-y-2">
            <SearchInput
              icon
              aria-label="Search photos"
              placeholder="Search photos"
              value={filter.text}
              onChange={(event) => setFilter({ ...filter, text: event.target.value })}
              onClear={() => setFilter({ ...filter, text: '' })}
            />
            <SegmentedControl
              label="Taken"
              options={bySide}
              value={filter.side}
              onChange={(side) => setFilter({ ...filter, side, level: '' })}
            />
            <div className="grid grid-cols-2 gap-2">
              <SelectField
                label="Floor"
                value={filter.level}
                disabled={filter.side === 'outdoors'}
                onChange={(event) => setFilter({ ...filter, level: event.target.value })}
              >
                <option value="">All</option>
                {levels
                  .filter((level) => level !== 'outdoors' && photos.some((photo) => photo.level === level))
                  .map((level) => (
                    <option key={level} value={level}>
                      {levelName(level)}
                    </option>
                  ))}
                {!filter.side && photos.some(({ level }) => !level) && <option value="unknown">Not known</option>}
              </SelectField>
              <SelectField
                label="Place"
                value={filter.state}
                onChange={(event) => setFilter({ ...filter, state: event.target.value })}
              >
                <option value="">All</option>
                {stateOrder
                  .filter((state) => counts.has(state))
                  .map((state) => (
                    <option key={state} value={state}>
                      {states[state]} ({counts.get(state)})
                    </option>
                  ))}
              </SelectField>
            </div>
            <SelectField
              label="Colours show"
              value={colouring}
              onChange={(event) => setColouring(event.target.value as Colouring)}
            >
              {Object.entries(colourings).map(([id, { label }]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </SelectField>
            <ul
              aria-label="Colours on the map"
              className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground"
            >
              {Object.entries(colours.names)
                .filter(([value]) => inUse.has(value))
                .map(([value, name]) => (
                  <li key={value} className="inline-flex items-center gap-1">
                    <Dot colour={colours.colours[value]} /> {name}
                  </li>
                ))}
            </ul>
            {sets.length > 1 && (
              <SelectField
                label="Collection"
                value={filter.set}
                onChange={(event) => setFilter({ ...filter, set: event.target.value })}
              >
                <option value="">All</option>
                {sets.map((set) => (
                  <option key={set} value={set}>
                    {set}
                  </option>
                ))}
              </SelectField>
            )}
          </SidebarSection>
          {!!lost.length && !!among.length && (
            <SidebarSection className="space-y-2">
              {looking === undefined ? (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void look(lost)}>
                  <Sparkles /> Look for {lost.length === 1 ? 'the photo' : `the ${lost.length} photos`} without a place
                </Button>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <p role="status" className="text-xs">
                    Comparing with {among.length} photos… {Math.round(looking * 100)}%
                  </p>
                  <Button size="xs" variant="outline" onClick={() => search.current?.abort()}>
                    Stop
                  </Button>
                </div>
              )}
              {trouble && <p className="text-xs">{trouble}</p>}
            </SidebarSection>
          )}
          <SidebarSection title={`Photos · ${shown.length}`} icon={Images}>
            <ul className="-mx-3 divide-y">
              {shown.map((photo) => {
                const state = stateOf(photo)
                const url = urls.get(photo.id)
                return (
                  <li
                    key={photo.id}
                    ref={photo.id === last ? intoView : undefined}
                    className="[contain-intrinsic-size:auto_64px] [content-visibility:auto]"
                  >
                    <ResultRow
                      title={<span className="line-clamp-2 whitespace-normal">{photo.title ?? photo.name}</span>}
                      subtitle={[
                        photo.building,
                        photo.level && (colouring !== 'side' || photo.level !== 'outdoors') && levelName(photo.level),
                        photo.taken,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                      meta={
                        <span className="inline-flex items-center gap-1">
                          <Dot colour={colours.colours[colours.of(photo)]} />
                          {colouring === 'side' && sides[sideOf(photo)] + ' · '}
                          {!photo.camera && found.get(photo.id)?.length ? 'Photos alike found' : states[state]}
                        </span>
                      }
                      leading={
                        url ? (
                          <img src={url} alt="" loading="lazy" className="h-12 w-16 rounded object-cover" />
                        ) : (
                          <span className="block h-12 w-16 rounded bg-muted" />
                        )
                      }
                      onClick={() => choose(photo.id)}
                    />
                  </li>
                )
              })}
            </ul>
            {!shown.length && <TextButton onClick={() => setFilter(noFilter)}>Show all photos</TextButton>}
          </SidebarSection>
          <SidebarSection>
            <ConfirmRemoveButton
              label="Remove the library from this browser"
              question={`Remove all ${photos.length} photos?`}
              detail="Their places and notes go with them. Save the library first to keep it."
              onConfirm={() => library.remove(photos.map(({ id }) => id))}
            >
              Remove library
            </ConfirmRemoveButton>
          </SidebarSection>
        </>
      )}
    </>
  )
  return (
    <MapSectionLayout
      desktopSidebarWidth={340}
      sidebar={
        <MapSidebarShell
          title="Campus photo map"
          icon={Images}
          className={MAP_SIDEBAR_CLASS}
          subtitle="UNBC · Where each photo was taken"
          back={
            <Button variant="ghost" size="icon-xs" asChild>
              <Link to="?" aria-label="Back to campus map">
                <ArrowLeft />
              </Link>
            </Button>
          }
        >
          {chosen ? (
            <>
              {trouble && <InlineAlert tone="warning">{trouble}</InlineAlert>}
              <PhotoDetails
                key={chosen.id}
                photo={chosen}
                url={urls.get(chosen.id)}
                busy={busy}
                placing={placing}
                alike={found.get(chosen.id)}
                looking={looking}
                placed={among.filter(({ photo }) => photo !== chosen).length}
                trying={trying}
                onBack={() => choose()}
                onChange={(patch) => library.change(chosen.id, patch)}
                onPlacing={setPlacing}
                onLook={() => void look([chosen])}
                onStop={() => search.current?.abort()}
                onUse={(alike) => void take(chosen, alike)}
                onOpen={() => void openFile(chosen.id)}
                onRemove={() => {
                  choose()
                  library.remove([chosen.id])
                }}
              />
            </>
          ) : (
            list
          )}
        </MapSidebarShell>
      }
      mobilePeekTitle={chosen ? (chosen.title ?? chosen.name) : 'Campus photo map'}
      mobilePeekSubtitle={
        placing ? 'Tap the map where it was taken' : photos.length ? `${shown.length} photos` : 'Add your photos'
      }
      mobileInitialSheetState={photos.length ? 'collapsed' : 'half'}
    >
      <FileDropTarget
        className="absolute inset-0"
        label="Drop photos or a library file"
        disabled={busy || !library.photos}
        onFiles={(files) => void library.add(files)}
      >
        <PhotoLibraryMap
          photos={shown}
          urls={urls}
          colouring={colouring}
          chosen={chosen}
          placing={placing && !!chosen}
          locked={busy || chosen?.check === 'checked'}
          onChoose={choose}
          onPlace={(at) => chosen && place(chosen, at)}
          onTurn={(bearing) =>
            chosen?.camera &&
            library.change(chosen.id, {
              camera: { ...chosen.camera, bearing },
              how: BY_HAND,
              check: 'rough',
              points: undefined,
            })
          }
        />
      </FileDropTarget>
    </MapSectionLayout>
  )
}
