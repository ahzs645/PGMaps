/**
 * Asks a person where a photo was taken, one photo after another (`handPlacing.ts`): name the place or click it on the
 * map, say which way it looks if that is known, and go on to the next.
 */
import { useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, Check, HelpCircle, MapPin, Sparkles } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import {
  SearchComboboxInput,
  SearchResultContent,
  SearchResultList,
  useSearchCombobox,
} from '@/components/ui/search-combobox'
import { TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { useRead } from '@/lib/state/web/hooks'
import { campusAtom, campusSiteAtom, marksAtom } from '../state/web'
import { atNamed, findPlaces, type HandDraft, type NamedPlace } from './handPlacing'
import { compass, compassOf, levelName, levels, states, stateOf, type LibraryPhoto, type PhotoLevel } from './library'
import { joinLink, serverAt } from './photoServer'

const toTop = (row: HTMLElement | null) => row?.scrollIntoView({ block: 'nearest' })

export function PlaceByHand({
  photo,
  draft,
  named,
  url,
  urls,
  left,
  areas,
  withAreas,
  othersToo,
  placed,
  comparing,
  busy,
  stepper,
  backTo,
  onBack,
  onAreas,
  onOthers,
  onDraft,
  onSave,
  onSkip,
  onCannot,
  onOpen,
  onChoose,
}: {
  /** The photo asked about. None when every photo is done. */
  photo?: LibraryPhoto
  draft?: HandDraft
  /** The place that was picked by name, until the dot is moved. */
  named?: NamedPlace
  url?: string
  urls: ReadonlyMap<string, string>
  /** Photos that wait. None when only this one is asked about. */
  left?: number
  /** Photos of which only the area is known. */
  areas: number
  withAreas: boolean
  /** Whether the other photos stay on the map. */
  othersToo: boolean
  /** What was placed since the page was opened, the last first. */
  placed: readonly LibraryPhoto[]
  /** The matcher's second look at those. */
  comparing: ReactNode
  busy: boolean
  stepper: ReactNode
  backTo: string
  onBack: () => void
  onAreas: (on: boolean) => void
  onOthers: (on: boolean) => void
  onDraft: (draft: HandDraft, named?: NamedPlace) => void
  onSave: () => void
  onSkip?: () => void
  /** Nobody can tell where it was taken, or that is taken back. */
  onCannot: () => void
  /** Opens the photo itself. */
  onOpen: () => void
  onChoose: (id: string) => void
}) {
  const id = useId()
  const search = useRef<HTMLInputElement>(null)
  const { data: campus, error } = useRead(campusAtom)
  const { data: marks } = useRead(marksAtom)
  const { data: site } = useRead(campusSiteAtom)
  /** What is typed goes with its photo. */
  const [typed, setTyped] = useState({ of: '', text: '' })
  const query = typed.of === photo?.id ? typed.text : ''
  const found = useMemo(() => findPlaces({ campus, marks, site }, query), [campus, marks, site, query])
  const combobox = useSearchCombobox({
    items: found,
    resetKey: query,
    onPick: (place) => {
      if (!draft) return
      onDraft(atNamed(draft, place), place)
      setTyped({ of: '', text: '' })
    },
  })
  const single = left === undefined
  function save(event: FormEvent) {
    event.preventDefault()
    if (!draft?.at) return
    onSave()
    // The next one can be typed at once. On a phone that would bring the keyboard up over the photo.
    if (!single && window.matchMedia?.('(pointer: fine)').matches) search.current?.focus()
  }
  return (
    <>
      {/* The next photo is in view again after the buttons under the last. */}
      <span key={photo?.id} ref={toTop} />
      <SidebarSection className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <TextButton onClick={onBack} className="inline-flex items-center gap-1">
            <ArrowLeft className="size-4" /> {backTo}
          </TextButton>
          {/* On a phone the buttons under the form are below the screen while the map is in use. */}
          {photo && (
            <Button
              type="submit"
              form={`${id}-form`}
              size="xs"
              touchSize="default"
              className="ml-auto md:hidden"
              disabled={busy || !draft?.at}
              aria-label={single ? 'Save' : 'Save and next'}
            >
              <Check /> Save
            </Button>
          )}
          {stepper}
        </div>
        {photo && draft ? (
          <>
            {url ? (
              <button
                type="button"
                onClick={onOpen}
                aria-label="Open the photo"
                className="block w-full overflow-hidden rounded border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <img src={url} alt={photo.title ?? photo.name} className="max-h-40 w-full object-contain md:max-h-72" />
              </button>
            ) : (
              <p className="text-xs text-muted-foreground">
                Its picture is not kept here. Add the photo file to see it.
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {[photo.name, photo.taken].filter(Boolean).join(' · ')}
              {stateOf(photo) === 'cannot' && ` · ${states.cannot}`}
            </p>
          </>
        ) : (
          <p className="text-sm">Every photo has a place, or was said to have none.</p>
        )}
      </SidebarSection>
      {photo && draft && (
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
          <ToggleRow label="Other photos on the map" active={othersToo} onClick={() => onOthers(!othersToo)} />
          <form id={`${id}-form`} className="space-y-2" onSubmit={save}>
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
                <option value="">Not known</option>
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
            <FormField label="What it shows (optional)" htmlFor={`${id}-title`}>
              <input
                id={`${id}-title`}
                className={FORM_INPUT_CLASS}
                value={draft.title ?? ''}
                disabled={busy}
                onChange={(event) => onDraft({ ...draft, title: event.target.value }, named)}
              />
            </FormField>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" disabled={busy || !draft.at}>
                <Check /> {single ? 'Save' : 'Save and next'}
              </Button>
              {onSkip && (
                <Button type="button" size="sm" variant="outline" onClick={onSkip}>
                  Skip
                </Button>
              )}
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCannot}>
                <HelpCircle /> {photo.cannotPlace ? 'It can be placed' : 'Cannot be placed'}
              </Button>
            </div>
          </form>
        </SidebarSection>
      )}
      {!!placed.length && (
        <SidebarSection title={`Placed now · ${placed.length}`} icon={Sparkles} className="space-y-2">
          {comparing}
          <div className="max-h-60 overflow-y-auto">
            {placed.map((one) => (
              <ResultRow
                key={one.id}
                title={one.title ?? one.name}
                meta={[one.level && levelName(one.level), states[stateOf(one)]].filter(Boolean).join(' · ')}
                leading={
                  urls.has(one.id) && (
                    <img src={urls.get(one.id)} alt="" loading="lazy" className="h-10 w-14 rounded object-cover" />
                  )
                }
                selected={one.id === photo?.id}
                onClick={() => onChoose(one.id)}
              />
            ))}
          </div>
        </SidebarSection>
      )}
      {!single && (
        <SidebarSection className="space-y-2">
          {!!areas && (
            <ToggleRow
              label="Ask about the ones with only an area too"
              description={`${areas} photos`}
              active={withAreas}
              onClick={() => onAreas(!withAreas)}
            />
          )}
          {serverAt && !!left && (
            <CopyButton
              text={joinLink(serverAt, true)}
              className={buttonVariants({ variant: 'outline', size: 'xs' })}
              title="Opens these photos for someone else on the same network, who may know the places"
            >
              Copy link for someone who may know them
            </CopyButton>
          )}
        </SidebarSection>
      )}
    </>
  )
}
