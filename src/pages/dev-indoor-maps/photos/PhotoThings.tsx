/** The things seen in one photo: the ones on its list, ones near it that it may show too, and a way to add more. */
import { useMemo } from 'react'
import { ListTodo, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import type { LibraryPhoto } from './library'
import { nearbyThings, thingName, thingStates, type Thing, type ThingState } from './things'

export function PhotoThings({
  photo,
  things,
  onAdd,
  onOpen,
  onChange,
}: {
  photo: LibraryPhoto
  things: readonly Thing[]
  onAdd: () => void
  onOpen: (id: string) => void
  onChange: (thing: Thing) => void
}) {
  const seen = useMemo(() => things.filter(({ photos }) => photos.includes(photo.id)), [things, photo.id])
  const near = useMemo(() => nearbyThings(photo, things), [photo, things])
  return (
    <SidebarSection title={`Seen in this photo · ${seen.length}`} icon={ListTodo} className="space-y-2">
      {!!seen.length && (
        <ul className="space-y-2">
          {seen.map((thing) => (
            <li key={thing.id} className="grid grid-cols-[minmax(0,1fr)_7.5rem] items-center gap-2 text-sm">
              <TextButton className="truncate text-left" onClick={() => onOpen(thing.id)}>
                {thingName(thing)}
              </TextButton>
              <SelectField
                label={`Is ${thingName(thing)} on the map?`}
                hideLabel
                value={thing.state}
                onChange={(event) => onChange({ ...thing, state: event.target.value as ThingState })}
              >
                {Object.entries(thingStates).map(([state, name]) => (
                  <option key={state} value={state}>
                    {name}
                  </option>
                ))}
              </SelectField>
            </li>
          ))}
        </ul>
      )}
      <Button size="sm" variant="outline" onClick={onAdd}>
        <Plus /> Something is missing here
      </Button>
      {!!near.length && (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">Near here, from other photos. Is it in this one too?</p>
          <ul className="space-y-1">
            {near.map(({ thing, metres }) => (
              <li key={thing.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0 truncate">
                  {thingName(thing)} <span className="text-muted-foreground">· {Math.round(metres)} m</span>
                </span>
                <Button
                  size="xs"
                  variant="outline"
                  aria-label={`It is here: ${thingName(thing)}`}
                  onClick={() => onChange({ ...thing, photos: [...thing.photos, photo.id] })}
                >
                  It is here
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </SidebarSection>
  )
}
