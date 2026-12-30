/** One photo of the library: its picture, what is known of it, and the ways to place it. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Columns2, Flag, Footprints, MapPin, Maximize2, ScanLine, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { KeyValueRows, SidebarSection } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import type { Alike } from './alike'
import type { BesidePlace } from './BesideModel'
import { FixForm } from './FixForm'
import {
  compass,
  compassOf,
  levelName,
  levels,
  standAt,
  stateOf,
  states,
  type LibraryPhoto,
  type PhotoLevel,
} from './library'
import { PhotoThings } from './PhotoThings'
import type { Thing } from './things'
import type { Correction } from './useCorrection'

type Words = 'title' | 'building' | 'set' | 'taken' | 'credit' | 'notes'
const fields: [Words, string][] = [
  ['title', 'What it shows'],
  ['building', 'Building'],
  ['taken', 'Taken'],
  ['set', 'Collection'],
  ['credit', 'Credit and permission'],
  ['notes', 'Notes'],
]

const toTop = (row: HTMLElement | null) => row?.scrollIntoView({ block: 'nearest' })

export function PhotoDetails({
  photo,
  over,
  url,
  busy,
  stepper,
  hint,
  things,
  correction,
  onDraw,
  onNote,
  writing,
  beside,
  placing,
  alike,
  looking,
  placed,
  trying,
  backTo,
  onBack,
  onChange,
  onChecked,
  onPlacing,
  onByHand,
  onBeside,
  onMissing,
  onThing,
  onThingChange,
  onLook,
  onStop,
  onUse,
  onOpen,
  onRemove,
}: {
  photo: LibraryPhoto
  /** Metres over the ground, where that was measured. */
  over?: number
  url?: string
  busy: boolean
  /** The way to the photos before and after it. */
  stepper: ReactNode
  /** The floor that the phone's height suggests. */
  hint?: { level: PhotoLevel; from: number }
  /** Everything seen in any photo. */
  things: readonly Thing[]
  /** What is said to be wrong with its match. */
  correction: Correction
  /** Opens the picture to draw on, or one of the notes on it. None while there is no picture. */
  onDraw?: () => void
  onNote?: (id: string) => void
  /** The picture is open to be drawn on in the pane, so the comment that goes with it is brought into view here. */
  writing: boolean
  /** Where the model is open beside it. */
  beside: BesidePlace | false
  placing: boolean
  /** Photos found that show the same things. */
  alike?: readonly Alike[]
  /** How far the search has come, from 0 to 1. */
  looking?: number
  /** How many photos it can be compared with. */
  placed: number
  /** The photo alike whose camera is being worked out. */
  trying?: string
  /** What `onBack` goes back to. */
  backTo: string
  onBack: () => void
  onChange: (patch: Partial<LibraryPhoto>) => void
  /** Ticks "I checked this place", or takes the tick back. */
  onChecked: () => void
  onPlacing: (on: boolean) => void
  /** Asks where one without a camera was taken. */
  onByHand: () => void
  /** Opens it beside the model there, or closes that. */
  onBeside: (place?: BesidePlace) => void
  /** Starts something new for the to-do list. */
  onMissing: () => void
  onThing: (id: string) => void
  onThingChange: (thing: Thing) => void
  onLook: () => void
  onStop: () => void
  onUse: (alike: Alike) => void
  /** Opens the photo itself. */
  onOpen: () => void
  onRemove: () => void
}) {
  const form = useRef<HTMLDivElement>(null)
  // On a phone it is in the sheet, which stays as it is.
  const besideMap = useMediaQuery('(min-width: 768px)')
  useEffect(() => {
    if (writing && besideMap) form.current?.scrollIntoView({ block: 'start' })
  }, [writing, besideMap])
  const { camera, phone } = photo
  const state = stateOf(photo)
  const checked = photo.check === 'checked' && !!camera
  const [edited, setEdited] = useState<Partial<Record<Words, string>>>({})
  const at = standAt(photo)
  return (
    <>
      <SidebarSection className="space-y-2">
        {/* The list may have been scrolled down. */}
        <div ref={toTop} className="flex items-center justify-between gap-2">
          <TextButton onClick={onBack} className="inline-flex items-center gap-1">
            <ArrowLeft className="size-4" /> {backTo}
          </TextButton>
          {stepper}
        </div>
        {url && (
          <button
            type="button"
            onClick={onOpen}
            aria-label="Open the photo"
            className="block w-full overflow-hidden rounded border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <img src={url} alt={photo.title ?? photo.name} className="max-h-60 w-full object-contain" />
          </button>
        )}
        <p className="text-sm font-medium">{photo.title ?? photo.name}</p>
        <KeyValueRows
          rows={[
            { label: 'File', value: photo.name },
            photo.time ? { label: 'Taken at', value: photo.time.slice(0, 19).replace('T', ' ') } : null,
            { label: 'Place', value: states[state] },
            photo.how && (camera || photo.spot) ? { label: 'Found by', value: photo.how } : null,
            camera
              ? {
                  label: photo.pano ? 'Middle of the picture' : 'Looks',
                  value: `${compass[compassOf(camera.bearing)]}, ${Math.round(camera.bearing)}°`,
                }
              : null,
            phone?.error !== undefined ? { label: 'Phone’s place', value: `within about ${phone.error} m` } : null,
            camera
              ? {
                  label: 'Height',
                  value:
                    `${over === undefined ? 'about ' : ''}${camera.altitudeMeters.toFixed(over === undefined ? 0 : 1)} m above sea level` +
                    (over === undefined ? '' : `, ${over.toFixed(1)} m above the ground`),
                }
              : null,
            camera
              ? {
                  label: 'Lens',
                  value: photo.pano
                    ? 'All round, 360°'
                    : `${Math.round(camera.hfov)}° across${camera.shiftX || camera.shiftY ? ', cropped or straightened' : ''}`,
                }
              : null,
          ]}
        />
        {!url && (
          <p className="text-xs text-muted-foreground">Its picture is not kept here. Add the photo file to see it.</p>
        )}
      </SidebarSection>
      <SidebarSection title="Place" icon={MapPin} className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {camera ? (
            <Button
              size="sm"
              variant={placing ? 'default' : 'outline'}
              aria-pressed={placing}
              disabled={busy || checked}
              onClick={() => onPlacing(!placing)}
            >
              <MapPin /> {placing ? 'Pick on the map' : 'Move'}
            </Button>
          ) : (
            <Button size="sm" variant="outline" disabled={busy} onClick={onByHand}>
              <MapPin /> Place by hand
            </Button>
          )}
          {url && !photo.pano && (
            <Button size="sm" variant="outline" asChild>
              <Link to={`?view=photo&photos=${photo.id}`}>
                <ScanLine /> Match to the model
              </Link>
            </Button>
          )}
          {camera && (
            <Button
              size="sm"
              variant={beside ? 'default' : 'outline'}
              aria-pressed={!!beside}
              onClick={() => onBeside(beside ? undefined : 'pane')}
            >
              <Columns2 /> Beside the model
            </Button>
          )}
          {(url || camera) && (
            <Button size="sm" variant="outline" onClick={() => onBeside('window')}>
              <Maximize2 /> Full screen
            </Button>
          )}
          {at && (
            <Button size="sm" variant="outline" asChild>
              <Link to={`?view=walk&at=${at}`}>
                <Footprints /> Stand here
              </Link>
            </Button>
          )}
        </div>
        {camera && !checked && (
          <p className="text-xs text-muted-foreground">
            Drag the red dot to move it, or the white one to turn it
            {photo.pano && '. The white dot is the middle of the picture'}.
          </p>
        )}
        {camera && <ToggleRow label="I checked this place" active={checked} disabled={busy} onClick={onChecked} />}
      </SidebarSection>
      <SidebarSection title="Correction" icon={Flag}>
        <div ref={form} className="scroll-mt-12">
          <FixForm correction={correction} onDraw={onDraw} onNote={onNote} />
        </div>
      </SidebarSection>
      <PhotoThings photo={photo} things={things} onAdd={onMissing} onOpen={onThing} onChange={onThingChange} />
      {url && !checked && !photo.pano && (
        <SidebarSection title="Find it by photos alike" icon={Sparkles} className="space-y-2">
          {looking !== undefined ? (
            <div className="flex items-center justify-between gap-2">
              <p role="status" className="text-xs">
                Comparing… {Math.round(looking * 100)}%
              </p>
              <Button size="xs" variant="outline" onClick={onStop}>
                Stop
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="outline" disabled={busy || !placed} onClick={onLook}>
              Compare with {placed} placed {placed === 1 ? 'photo' : 'photos'}
            </Button>
          )}
          {alike && !alike.length && <p className="text-xs">No photo here shows the same things.</p>}
          {!!alike?.length && (
            <ul className="space-y-2">
              {alike.map((one) => (
                <AlikeRow key={one.photo.id} alike={one} trying={trying} onUse={() => onUse(one)} />
              ))}
            </ul>
          )}
        </SidebarSection>
      )}
      <SidebarSection title="About it" className="space-y-2">
        <SelectField
          label="Floor"
          value={photo.level ?? ''}
          disabled={busy}
          onChange={(event) => onChange({ level: (event.target.value || undefined) as PhotoLevel | undefined })}
        >
          <option value="">Not known</option>
          {levels.map((level) => (
            <option key={level} value={level}>
              {levelName(level)}
            </option>
          ))}
        </SelectField>
        {hint && !busy && (
          <p className="text-xs text-muted-foreground">
            The phone’s height suggests {levelName(hint.level)}, beside {hint.from} photos taken near it.{' '}
            <TextButton onClick={() => onChange({ level: hint.level })}>Use it</TextButton>
          </p>
        )}
        {fields.map(([key, label]) => {
          const Input = key === 'notes' ? 'textarea' : 'input'
          return (
            <FormField key={key} label={label} htmlFor={`photo-${key}`}>
              <Input
                id={`photo-${key}`}
                className={FORM_INPUT_CLASS}
                disabled={busy}
                value={edited[key] ?? photo[key] ?? ''}
                onChange={(event) => setEdited({ ...edited, [key]: event.target.value })}
                onBlur={() => {
                  const text = edited[key]?.trim()
                  if (text === undefined) return
                  setEdited({ ...edited, [key]: undefined })
                  if (text !== (photo[key] ?? '')) onChange({ [key]: text || undefined })
                }}
              />
            </FormField>
          )
        })}
        <ConfirmRemoveButton
          label="Remove this photo from the library"
          disabled={busy}
          question="Remove this photo?"
          detail="Its place and notes go with it."
          onConfirm={onRemove}
        >
          Remove photo
        </ConfirmRemoveButton>
      </SidebarSection>
    </>
  )
}

function AlikeRow({ alike: { photo, shared }, trying, onUse }: { alike: Alike; trying?: string; onUse: () => void }) {
  return (
    <li className="flex items-center justify-between gap-2 text-xs">
      <span className="min-w-0">
        <span className="line-clamp-2">{photo.title ?? photo.name}</span>
        <span className="text-muted-foreground">
          {shared} points in both{photo.level && ' · ' + levelName(photo.level)}
        </span>
      </span>
      <Button size="xs" variant="outline" disabled={!!trying} onClick={onUse}>
        {trying === photo.id ? 'Working…' : 'Use its place'}
      </Button>
    </li>
  )
}
