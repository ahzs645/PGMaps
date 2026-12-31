/** Asks where one photo was taken: a place by its name, or a click on the map, then its floor and the way it looks. */
import { useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { MapPin } from 'lucide-react'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import {
  SearchComboboxInput,
  SearchResultContent,
  SearchResultList,
  useSearchCombobox,
} from '@/components/ui/search-combobox'
import { useRead } from '@/lib/state/web/hooks'
import { campusAtom, campusSiteAtom, marksAtom } from '../state/web'
import { atNamed, findPlaces, type HandDraft, type NamedPlace } from './handPlacing'
import { compass, compassOf, levelName, levels, type LibraryPhoto, type PhotoLevel } from './library'
import type { Answer } from './usePlacing'

export function PlaceForm({
  id,
  photo,
  answer: { draft, named },
  busy,
  goesOn,
  showTitle = true,
  allowUnplaced = false,
  requireDirection = false,
  lead,
  children,
  onDraft,
  onSave,
}: {
  /** The form's own id, for a button that is outside it. */
  id: string
  photo: LibraryPhoto
  answer: Answer
  busy: boolean
  /** The next photo comes after this one. */
  goesOn: boolean
  showTitle?: boolean
  allowUnplaced?: boolean
  requireDirection?: boolean
  /** Between the place and the rest. */
  lead?: ReactNode
  /** Its buttons. */
  children: ReactNode
  onDraft: (draft: HandDraft, named?: NamedPlace) => void
  onSave: () => void
}) {
  const title = useId()
  const search = useRef<HTMLInputElement>(null)
  const { data: campus, error } = useRead(campusAtom)
  const { data: marks } = useRead(marksAtom)
  const { data: site } = useRead(campusSiteAtom)
  /** What is typed goes with its photo. */
  const [typed, setTyped] = useState({ of: '', text: '' })
  const query = typed.of === photo.id ? typed.text : ''
  const found = useMemo(() => findPlaces({ campus, marks, site }, query), [campus, marks, site, query])
  const combobox = useSearchCombobox({
    items: found,
    resetKey: query,
    onPick: (place) => {
      onDraft(atNamed(draft, place), place)
      setTyped({ of: '', text: '' })
    },
  })
  function save() {
    if ((!draft.at && !allowUnplaced) || busy) return
    onSave()
    // The next one can be typed at once. On a phone that would bring the keyboard up over the photo.
    if (goesOn && window.matchMedia?.('(pointer: fine)').matches) search.current?.focus()
  }
  return (
    <SidebarSection title="Where was it taken?" icon={MapPin} className="space-y-2">
      <SearchComboboxInput
        ref={search}
        combobox={combobox}
        icon
        value={query}
        placeholder="Room, building, garden, parking…"
        aria-label="Search for the place"
        disabled={busy}
        onChange={(event) => setTyped({ of: photo.id, text: event.target.value })}
        onClear={() => setTyped({ of: '', text: '' })}
        onKeyDown={(event) => {
          // Enter picks the place, and Enter again keeps it.
          if (event.key !== 'Enter' || event.defaultPrevented || query) return
          event.preventDefault()
          save()
        }}
      />
      {query.trim().length > 1 && (
        <SearchResultList
          combobox={combobox}
          aria-label="Places"
          className="max-h-60 overflow-y-auto rounded-md border"
          optionClassName={({ active }) =>
            `flex cursor-pointer items-center gap-2 px-2 py-1.5 ${active ? 'bg-accent' : ''}`
          }
          getKey={(place) => place.id}
          renderOption={(place) => <SearchResultContent title={place.name} detail={place.detail} />}
          empty={
            <p className="p-2 text-xs text-muted-foreground">
              {error
                ? 'The rooms could not be read. Click the map instead.'
                : campus
                  ? 'No place by that name. Click the map instead.'
                  : 'Reading the rooms…'}
            </p>
          }
        />
      )}
      <p role="status" className="text-xs text-muted-foreground">
        {!draft.at
          ? 'Or click the map where it was taken.'
          : named
            ? `${named.name}. Drag the red dot to put it closer.`
            : 'On the map. Click again or drag the red dot to move it.'}
      </p>
      {lead}
      <form
        id={id}
        className="space-y-2"
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          save()
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          <SelectField
            label="Floor"
            value={draft.level ?? ''}
            disabled={busy}
            onChange={(event) =>
              onDraft(
                { ...draft, level: (event.target.value || undefined) as PhotoLevel | undefined, levelSaid: true },
                named,
              )
            }
          >
            <option value="">Not known</option>
            {levels.map((level) => (
              <option key={level} value={level}>
                {levelName(level)}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Looks"
            value={draft.bearing === undefined ? '' : String(compassOf(draft.bearing))}
            disabled={busy || !draft.at}
            onChange={({ target: { value } }) =>
              onDraft({ ...draft, bearing: value ? Number(value) * 45 : undefined }, named)
            }
          >
            {!requireDirection && <option value="">Not known</option>}
            {compass.map((name, i) => (
              <option key={name} value={String(i)}>
                {name[0].toUpperCase() + name.slice(1)}
              </option>
            ))}
          </SelectField>
        </div>
        {draft.bearing !== undefined && (
          <p className="text-xs text-muted-foreground">Drag the white dot to turn it exactly.</p>
        )}
        {showTitle && (
          <FormField label="What it shows (optional)" htmlFor={title}>
            <input
              id={title}
              className={FORM_INPUT_CLASS}
              value={draft.title ?? ''}
              disabled={busy}
              onChange={(event) => onDraft({ ...draft, title: event.target.value }, named)}
            />
          </FormField>
        )}
        <div className="flex flex-wrap gap-2">{children}</div>
      </form>
    </SidebarSection>
  )
}
