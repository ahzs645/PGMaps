/** The photos that show one spot of the model: how sharp each is there, from how far, and when. */
import { useMemo, useState } from 'react'
import { ArrowLeft, Focus, ListTodo, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { TextButton } from '@/components/ui/text-button'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { instantOf, levelName, stateOf, states, type LibraryPhoto } from './library'
import type { Found } from './PhotoModel'
import { DETAIL, SHAPE, type AskedSpot, type Sighting } from './sight'
import { thingName, thingStates, type Thing } from './things'

const orders = { best: 'Clearest first', near: 'Nearest first', new: 'Newest first', old: 'Oldest first' } as const
type Order = keyof typeof orders
/** Metres of the model that a small picture shows round the spot. */
const ROUND = 5
/** At the least this share of the photo, or it is a blur. */
const LEAST_CROP = 0.16
const BOX = { width: 80, height: 64 }

export const yearOf = ({ time, taken }: Pick<LibraryPhoto, 'time' | 'taken'>) => /\d{4}/.exec(time ?? taken ?? '')?.[0]

const clearness = (sharp: number) =>
  sharp >= DETAIL ? 'Fine detail' : sharp >= SHAPE ? 'Its shape and parts' : 'From afar'

/** The part of a photo round the spot, with the spot marked. */
export function Crop({ sighting: { photo, x, y, metre }, url }: { sighting: Sighting; url?: string }) {
  const [width, height] = [photo.width ?? 3, photo.height ?? 4]
  const share = Math.min(1, Math.max(photo.pano ? LEAST_CROP / 2 : LEAST_CROP, ROUND * metre))
  const wide = BOX.width / share
  const high = (wide * height) / width
  const left = Math.min(0, Math.max(BOX.width - wide, BOX.width / 2 - x * wide))
  const top =
    high < BOX.height ? (BOX.height - high) / 2 : Math.min(0, Math.max(BOX.height - high, BOX.height / 2 - y * high))
  return (
    <span className="relative block shrink-0 overflow-hidden rounded bg-muted" style={BOX}>
      {url && (
        <img
          src={url}
          alt=""
          loading="lazy"
          className="absolute max-w-none"
          style={{ width: wide, height: high, left, top }}
        />
      )}
      <span
        aria-hidden
        className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-fuchsia-500 shadow-[0_0_0_1px_white]"
        style={{ left: left + x * wide, top: top + y * high }}
      />
    </span>
  )
}

export function SpotPhotos({
  spot,
  found: { sightings, waits },
  thing,
  things,
  urls,
  open,
  backTo,
  onBack,
  onChoose,
  onAbout,
  onThing,
  onMissing,
  onAddToThing,
}: {
  spot: AskedSpot
  found: Found
  /** The thing whose photos these are, where it was not a click on the model. */
  thing?: Thing
  /** What is on the to-do list near the spot. */
  things: readonly Thing[]
  urls: ReadonlyMap<string, string>
  /** The photo that is open beside the model. */
  open?: LibraryPhoto
  backTo: string
  onBack: () => void
  /** Opens a photo, with the ones to step through. */
  onChoose: (id: string) => void
  /** Shows all that is known of the open photo. */
  onAbout: () => void
  onThing: (id: string) => void
  /** Puts something at the spot on the to-do list. */
  onMissing: () => void
  /** Puts photos on the thing's own list. */
  onAddToThing: (ids: string[]) => void
}) {
  const [order, setOrder] = useState<Order>('best')
  const [year, setYear] = useState('')
  // The list starts at its top, and follows the photos that are gone through after that.
  const [first] = useState(open?.id)
  const years = useMemo(() => {
    const count = new Map<string, number>()
    for (const { photo } of sightings) {
      const one = yearOf(photo)
      if (one) count.set(one, (count.get(one) ?? 0) + 1)
    }
    return [...count].sort()
  }, [sightings])
  const shown = useMemo(() => {
    const list = years.some(([one]) => one === year)
      ? sightings.filter(({ photo }) => yearOf(photo) === year)
      : sightings
    if (order === 'best') return list
    const when = ({ photo }: Sighting) => instantOf(photo) ?? Date.parse(yearOf(photo) ?? '1970')
    return [...list].sort((a, b) =>
      order === 'near' ? a.far - b.far : order === 'new' ? when(b) - when(a) : when(a) - when(b),
    )
  }, [sightings, years, year, order])
  const more = thing ? sightings.filter(({ photo }) => !thing.photos.includes(photo.id)) : []
  return (
    <>
      <SidebarSection className="space-y-2">
        <TextButton onClick={onBack} className="inline-flex items-center gap-1">
          <ArrowLeft className="size-4" /> {backTo}
        </TextButton>
        <p className="text-sm font-medium">
          {thing ? `Photos that show “${thingName(thing)}”` : 'Photos of this spot'}
        </p>
        <p role="status" className="text-xs text-muted-foreground">
          {waits ??
            (sightings.length
              ? `${sightings.length === 1 ? 'One photo shows' : `${sightings.length} photos show`} it with nothing of the model between.`
              : `No placed photo ${spot.floor ? `of ${levelName(spot.floor)}` : 'from outdoors'} shows it. Photos with only the phone’s own place are not counted.`)}
        </p>
        <div className="flex flex-wrap gap-2">
          {open && (
            <Button size="sm" variant="outline" onClick={onAbout}>
              About the open photo
            </Button>
          )}
          {thing && !waits && !!more.length && (
            <Button size="sm" variant="outline" onClick={() => onAddToThing(more.map(({ photo }) => photo.id))}>
              <Plus /> Add {more.length} to its photos
            </Button>
          )}
          {!thing && (
            <Button size="sm" variant="outline" onClick={onMissing}>
              <Plus /> Something is missing here
            </Button>
          )}
        </div>
      </SidebarSection>
      {!!things.length && (
        <SidebarSection title={`On the to-do list near it · ${things.length}`} icon={ListTodo}>
          <ul className="space-y-1 text-sm">
            {things.map((one) => (
              <li key={one.id} className="flex items-center justify-between gap-2">
                <TextButton className="truncate text-left" onClick={() => onThing(one.id)}>
                  {thingName(one)}
                </TextButton>
                <span className="shrink-0 text-xs text-muted-foreground">{thingStates[one.state]}</span>
              </li>
            ))}
          </ul>
        </SidebarSection>
      )}
      {!!sightings.length && (
        <SidebarSection title={`Photos · ${shown.length}`} icon={Focus} className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <SelectField label="Order" value={order} onChange={(event) => setOrder(event.target.value as Order)}>
              {Object.entries(orders).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </SelectField>
            {years.length > 1 && (
              <SelectField label="Year" value={year} onChange={(event) => setYear(event.target.value)}>
                <option value="">All</option>
                {years.map(([one, count]) => (
                  <option key={one} value={one}>
                    {one} ({count})
                  </option>
                ))}
              </SelectField>
            )}
          </div>
          <div className="-mx-3">
            <VirtualResultList
              items={shown}
              getKey={({ photo }) => photo.id}
              estimateSize={88}
              label="Photos of this spot"
              revealKey={open && open.id !== first ? open.id : null}
            >
              {(sighting) => {
                const { photo, far, sharp } = sighting
                return (
                  <ResultRow
                    selected={photo.id === open?.id}
                    title={clearness(sharp)}
                    subtitle={`${far < 10 ? far.toFixed(1) : Math.round(far)} m away · ${sharp >= 100 ? (1000 / sharp).toFixed(0) + ' mm' : (100 / sharp).toFixed(1) + ' cm'} a pixel`}
                    meta={[photo.pano && '360°', photo.taken?.slice(0, 10), states[stateOf(photo)]]
                      .filter(Boolean)
                      .join(' · ')}
                    leading={<Crop sighting={sighting} url={urls.get(photo.id)} />}
                    aria-label={`${photo.title ?? photo.name}, ${Math.round(far)} metres away`}
                    onClick={() => onChoose(photo.id)}
                  />
                )
              }}
            </VirtualResultList>
          </div>
        </SidebarSection>
      )}
    </>
  )
}
