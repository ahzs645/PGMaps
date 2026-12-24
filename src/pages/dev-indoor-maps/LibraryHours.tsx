import { InlineAlert } from '@/components/ui/map-panels'
import { ExternalLink } from '@/components/ui/text-button'
import { useRead } from '@/lib/state/web/hooks'
import { OpenNow } from './HoursLine'
import { LIBCAL, type PlaceHours } from './libraryFeed'
import { libraryHoursAtom } from './state/library'
import { asHours, campusClock, comingDays, dayText } from './studyRooms'
import { useMinute } from './useMinute'

const tidy = (words: string) => words.replace(/ [-–] /g, ' to ').replace(/, By/, '; by')

function Week({ place, now }: { place: PlaceHours; now: string }) {
  const today = now.slice(0, 10)
  return (
    <dl className="space-y-1 text-xs">
      {comingDays(place, now).map(({ date, words }) => (
        <div key={date} className="flex justify-between gap-3">
          <dt className="shrink-0 first-letter:uppercase">{dayText(date, today)}</dt>
          <dd className="text-right tabular-nums">{tidy(words)}</dd>
        </div>
      ))}
    </dl>
  )
}

/** The library's hours as it publishes them now. `only` is one place; all of them otherwise. */
export function LibraryHours({ only }: { only?: number }) {
  const { data, error } = useRead(libraryHoursAtom)
  const now = campusClock(useMinute(true))
  if (error && !data)
    return (
      <InlineAlert tone="warning" title="Hours unavailable">
        <ExternalLink href={LIBCAL + '/hours'}>See the library’s hours</ExternalLink>
      </InlineAlert>
    )
  const places = data?.filter(({ id }) => only === undefined || id === only)
  if (!places?.length) return null
  return (
    <div className="space-y-3 rounded-lg border p-3 text-sm">
      {places.map((place) => (
        <details key={place.id} open={only !== undefined}>
          <summary className="cursor-pointer">
            <span className="font-medium">{only === undefined ? place.name : 'Opening hours'}</span>
            <span className="mt-0.5 block">
              {place.days.find(({ date }) => date === now.slice(0, 10))?.spans ? (
                <OpenNow hours={asHours(place)} />
              ) : (
                <span className="text-xs text-muted-foreground">
                  Today: {tidy(comingDays(place, now, 1)[0]?.words ?? 'Not published')}
                </span>
              )}
            </span>
          </summary>
          <div className="pt-2">
            <Week place={place} now={now} />
          </div>
        </details>
      ))}
      <p className="text-xs text-muted-foreground">
        Live from the <ExternalLink href={LIBCAL + '/hours'}>library’s hours page</ExternalLink>
      </p>
    </div>
  )
}
