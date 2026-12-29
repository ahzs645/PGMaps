/** One thing seen in photos: what it is, whether the map has it, where it is, and the photos that show it. */
import { useId, type ReactNode } from 'react'
import { ArrowLeft, Focus, MapPin, Spline } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { KeyValueRows, SidebarSection } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { canFinishSketch } from '@/lib/geo/mapSketch'
import { levelName, levels, type LibraryPhoto, type PhotoLevel } from './library'
import { kinds, LINES, thingStates, type Thing, type ThingKind, type ThingState } from './things'

/** What the next click on the map is for. */
export type Picking = { what: 'photo' | 'thing' } | { what: 'line'; points: [number, number][] }

export function ThingForm({
  thing,
  photos,
  urls,
  picking,
  onPicking,
  onChange,
  onPhoto,
  onFind,
  onBack,
  children,
}: {
  thing: Thing
  /** The library's photos, to show the ones of this thing. */
  photos: readonly LibraryPhoto[]
  urls: ReadonlyMap<string, string>
  picking?: Picking
  onPicking: (picking?: Picking) => void
  onChange: (patch: Partial<Thing>) => void
  onPhoto: (id: string) => void
  /** Looks through all the photos for the ones that show it. None while it has no place, or no floor is known. */
  onFind?: () => void
  onBack: () => void
  /** What can be done with it: add it, or remove it. */
  children: ReactNode
}) {
  const id = useId()
  const line = picking?.what === 'line' ? picking.points : undefined
  const pointing = picking?.what === 'thing'
  const seen = thing.photos.map((ref) => ({ ref, photo: photos.find((photo) => photo.id === ref) }))
  return (
    <>
      <SidebarSection className="space-y-2">
        <TextButton onClick={onBack} className="inline-flex items-center gap-1">
          <ArrowLeft className="size-4" /> Back
        </TextButton>
        <div className="grid grid-cols-2 gap-2">
          <SelectField
            label="What it is"
            value={thing.kind}
            onChange={(event) => onChange({ kind: event.target.value as ThingKind })}
          >
            {Object.entries(kinds).map(([kind, name]) => (
              <option key={kind} value={kind}>
                {name}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="On the map?"
            value={thing.state}
            onChange={(event) => onChange({ state: event.target.value as ThingState })}
          >
            {Object.entries(thingStates).map(([state, name]) => (
              <option key={state} value={state}>
                {name}
              </option>
            ))}
          </SelectField>
        </div>
        <FormField label="In a few words" htmlFor={`${id}-title`}>
          <input
            id={`${id}-title`}
            className={FORM_INPUT_CLASS}
            placeholder={`${kinds[thing.kind]} to…`}
            value={thing.title ?? ''}
            onChange={(event) => onChange({ title: event.target.value || undefined })}
          />
        </FormField>
        <div className="space-y-1">
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={pointing ? 'default' : 'outline'}
              aria-pressed={pointing}
              onClick={() => onPicking(pointing ? undefined : { what: 'thing' })}
            >
              <MapPin />{' '}
              {pointing ? 'Click the map' : thing.line ? 'Make it a point' : thing.at ? 'Move' : 'Place on the map'}
            </Button>
            {line ? (
              <>
                <Button
                  size="sm"
                  disabled={!canFinishSketch('line', line)}
                  onClick={() => {
                    onChange({ line, at: undefined })
                    onPicking()
                  }}
                >
                  Finish line
                </Button>
                <Button size="sm" variant="outline" onClick={() => onPicking()}>
                  Cancel
                </Button>
              </>
            ) : (
              LINES.includes(thing.kind) && (
                <Button size="sm" variant="outline" onClick={() => onPicking({ what: 'line', points: [] })}>
                  <Spline /> {thing.line ? 'Draw it again' : 'Draw a line'}
                </Button>
              )
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {line
              ? 'Click along it on the map. Double-click to finish.'
              : thing.line
                ? 'It is a line on the map.'
                : thing.at
                  ? pointing
                    ? 'Click the map or drag the pin to where it is.'
                    : 'Drag the pin to move it.'
                  : 'It has no place yet.'}
          </p>
        </div>
        <SelectField
          label="Floor"
          value={thing.level ?? ''}
          onChange={(event) => onChange({ level: (event.target.value || undefined) as PhotoLevel | undefined })}
        >
          <option value="">Not known</option>
          {levels.map((level) => (
            <option key={level} value={level}>
              {levelName(level)}
            </option>
          ))}
        </SelectField>
        <FormField label="Notes" htmlFor={`${id}-notes`}>
          <textarea
            id={`${id}-notes`}
            className={FORM_INPUT_CLASS}
            value={thing.notes ?? ''}
            onChange={(event) => onChange({ notes: event.target.value || undefined })}
          />
        </FormField>
        {children}
      </SidebarSection>
      {thing.facts && (
        <SidebarSection title="Facts">
          <KeyValueRows
            variant="divided"
            rows={Object.entries(thing.facts).map(([name, value]) => ({
              key: name,
              label: name.replace(/_/g, ' '),
              value: typeof value === 'boolean' ? (value ? 'yes' : 'no') : String(value),
            }))}
          />
        </SidebarSection>
      )}
      <SidebarSection title={`Seen in · ${seen.length}`} className="space-y-2">
        {onFind && (
          <Button size="sm" variant="outline" onClick={onFind}>
            <Focus /> Find every photo that shows it
          </Button>
        )}
        <ul className="grid grid-cols-3 gap-2">
          {seen.map(({ ref, photo }) => {
            const url = urls.get(ref)
            return (
              <li key={ref} className="min-w-0 space-y-1 text-xs">
                {photo ? (
                  <button
                    type="button"
                    className="block w-full rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => onPhoto(ref)}
                  >
                    {url ? (
                      <img src={url} alt="" className="h-20 w-full rounded object-cover" />
                    ) : (
                      <span className="block h-20 w-full rounded bg-muted" />
                    )}
                    <span className="block truncate">{photo.title ?? photo.name}</span>
                  </button>
                ) : (
                  <span className="block break-words text-muted-foreground">{ref} (not in this library)</span>
                )}
                {seen.length > 1 && (
                  <TextButton
                    aria-label={`Take ${photo?.name ?? ref} off this`}
                    onClick={() => onChange({ photos: thing.photos.filter((one) => one !== ref) })}
                  >
                    Take off
                  </TextButton>
                )}
              </li>
            )
          })}
        </ul>
        {!seen.length && <p className="text-xs text-muted-foreground">No photo is linked to it.</p>}
      </SidebarSection>
    </>
  )
}
