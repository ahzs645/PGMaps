import { ArrowLeft, ChevronRight, ExternalLink, MapPin } from 'lucide-react'
import { TrailProfile } from '@/components/map/TrailProfile'
import { fetchBytes } from '@/lib/fetchJson'
import archive from '@/lib/library/bc-hikes.zip?url'
import {
  HIKE_FILTERS,
  HIKE_NOTICE,
  hikeFacts,
  hikeIdentity,
  saveHikes,
  type Hike,
  type HikeFilters,
} from '@/lib/library/hikes'
import { useHikes } from '@/lib/library/hooks/useHikes'
import type { LibraryContent } from '@/lib/library/model'
import type { TrailBrowserProps } from './library-trails'
import { Button } from './button'
import { CheckboxField, FORM_INPUT_CLASS, StyledSelect } from './form-field'
import { InlineAlert } from './map-panels'

const load = async (signal: AbortSignal) => (await fetchBytes(archive, signal)).bytes
type Props = Pick<TrailBrowserProps, 'store' | 'run' | 'busy' | 'preview' | 'tools'> & {
  back(): void
  edit(item: LibraryContent): void
  saved: TrailBrowserProps['show']
}

export function HikeBrowser({ store, run, busy, back, preview, tools, edit, saved }: Props) {
  const state = useHikes(load)
  const { guide, detail, rows, total, choices, includePlaces, items } = state
  const navigation = (
    <Button
      size="xs"
      variant="ghost"
      disabled={busy}
      onClick={() => {
        if (detail) state.choose()
        else back()
      }}
    >
      <ArrowLeft />
      {detail ? 'Results' : 'My trails'}
    </Button>
  )
  if (!guide)
    return (
      <div className="space-y-2 text-xs">
        {navigation}
        {state.error ? (
          <>
            <InlineAlert tone="error">{state.error}</InlineAlert>
            <Button size="sm" onClick={state.retry}>
              Try again
            </Button>
          </>
        ) : (
          <p role="status">Loading BC hikes…</p>
        )}
      </div>
    )

  function save(selection: Hike[]) {
    if (!guide) return
    void run(async () => {
      const result = await saveHikes(store, guide, selection, includePlaces)
      saved(result.items, result.list.name)
      return result.message
    })
  }
  const credit = (
    <div className="space-y-1 break-words border-t border-border pt-2 text-2xs text-muted-foreground">
      <p>
        {guide.index.credit} · {guide.index.date}
      </p>
      <details>
        <summary className="cursor-pointer">Elevation data</summary>
        {guide.index.terrain}
      </details>
    </div>
  )
  if (detail) {
    const { h, profile, via, places, url } = detail
    const facts = hikeFacts(h)
    return (
      <div className="space-y-3 text-xs">
        {navigation}
        <div>
          <p className="text-muted-foreground">{h.area}</p>
          <h3 className="break-words text-base font-semibold">{h.title}</h3>
          <p>
            {h.kind} · {h.shape}
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-3">
          {facts.stats.map(([label, value]) => (
            <div key={label}>
              <dt className="text-2xs text-muted-foreground">{label}</dt>
              <dd className="font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <div>
          <p>{facts.effort}</p>
          <p>
            {facts.grade} · {h.road}% road
          </p>
          {h.uphill && <p className="font-semibold">Grouse Grind is uphill only. Do not descend the Grind.</p>}
          {h.returnBy && <p className="mt-1 font-medium">One way. Check the return via {h.returnBy}.</p>}
        </div>
        <div>
          <p className="mb-1 font-medium">Elevation · terrain estimate</p>
          <TrailProfile distance={h.metres} samples={profile} />
        </div>
        <p className="text-muted-foreground">{HIKE_NOTICE}</p>
        <CheckboxField label="Include start and places" checked={includePlaces} onCheckedChange={state.setPlaces} />
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" disabled={busy} onClick={() => save([h])}>
            Save hike
          </Button>
          <Button size="sm" variant="outline" onClick={() => preview(items, h.title)}>
            Show on map
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !!h.returnBy || h.uphill}
            onClick={() => edit(detail.items[0])}
          >
            Edit a copy
          </Button>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={!state.compare.includes(h) && state.compare.length >= 3}
          onClick={() => {
            state.compareToggle(h)
            state.choose()
          }}
        >
          {state.compare.includes(h) ? 'Remove from comparison' : 'Compare hike'}
        </Button>
        <p className="text-2xs text-muted-foreground">
          Save to export GPX or download an offline map. Map tiles are separate.
        </p>
        <div>
          <h4 className="font-medium">Along the way</h4>
          {places.map(([kind, name, km], i) => (
            <button
              type="button"
              key={i}
              className="flex w-full items-center gap-2 rounded-md py-1.5 text-left hover:bg-accent"
              onClick={() => tools.focus([{ ...detail.items[i + 1], id: 'preview-' + (i + 1) }])}
            >
              <MapPin className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 break-words">
                {name}
                <span className="block text-2xs text-muted-foreground">{kind}</span>
              </span>
              {km != null && <span className="tabular-nums">{km} km</span>}
            </button>
          ))}
          {via.length > 0 && <p className="mt-1 text-muted-foreground">Via {via.join(', ')}</p>}
        </div>
        {choices.length > 1 && (
          <div className="space-y-2 border-t border-border pt-2">
            <p className="font-medium">{h.area}</p>
            <div className="flex flex-wrap gap-1.5">
              <Button size="xs" variant="outline" disabled={busy} onClick={() => state.browse(h.slug)}>
                Browse area
              </Button>
              <Button size="xs" variant="outline" disabled={busy} onClick={() => save(choices)}>
                Save all {choices.length} hikes
              </Button>
            </div>
          </div>
        )}
        <a href={url} className="inline-flex items-center gap-1 underline" target="_blank" rel="noopener noreferrer">
          Area on Hiker Atlas <ExternalLink className="size-3" />
        </a>
        {credit}
      </div>
    )
  }
  return (
    <div className="space-y-2.5 text-xs">
      {navigation}
      <div>
        <h3 className="text-base font-semibold">{state.area ?? 'Discover BC hikes'}</h3>
        <p className="text-muted-foreground">
          Hiker Atlas · {guide.areas.size} areas · {guide.index.date}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          size="xs"
          variant="outline"
          onClick={() =>
            void state.locate(
              () =>
                new Promise((resolve, reject) =>
                  navigator.geolocation.getCurrentPosition(
                    (p) => resolve([p.coords.longitude, p.coords.latitude]),
                    reject,
                    { timeout: 15000, maximumAge: 30000 },
                  ),
                ),
            )
          }
        >
          Near me
        </Button>
        <Button size="xs" variant="outline" onClick={() => void state.locate(tools.bounds)}>
          Search this map
        </Button>
      </div>
      {state.status && <p role="status">{state.status}</p>}
      {!!state.compare.length && (
        <div className="space-y-1 rounded-lg border border-border p-2">
          <p className="font-semibold">Compare hikes · {state.compare.length} of 3</p>
          <div className="flex divide-x divide-border">
            {state.comparison.map(({ h, values }) => (
              <div key={hikeIdentity(h)} className="min-w-0 flex-1 break-words px-1 tabular-nums">
                <button
                  type="button"
                  className="mb-1 h-12 w-full overflow-auto text-left font-semibold underline"
                  onClick={() => state.choose(h)}
                >
                  {h.title}
                </button>
                {values.map((v, i) => (
                  <p key={i}>{v}</p>
                ))}
                <Button size="xs" variant="ghost" onClick={() => state.compareToggle(h)}>
                  Remove
                </Button>
              </div>
            ))}
          </div>
          <Button
            size="xs"
            variant="outline"
            onClick={() =>
              preview(
                state.compare.map((h) => guide.detail(h).items[0]),
                'Comparison',
              )
            }
          >
            Show together on map
          </Button>
        </div>
      )}
      <input
        type="search"
        className={FORM_INPUT_CLASS}
        placeholder="Hike, area, trailhead or Hiker Atlas link"
        aria-label="Search BC hikes"
        value={state.query}
        onChange={(e) => state.search(e.target.value)}
      />
      <div className="grid grid-cols-2 gap-1.5">
        {(Object.keys(HIKE_FILTERS) as (keyof HikeFilters)[]).map((k) => (
          <StyledSelect
            key={k}
            aria-label={'Hike ' + k}
            value={state.filters[k]}
            onChange={(e) => state.filter(k, e.target.value)}
          >
            {HIKE_FILTERS[k].map((label) => (
              <option key={label}>{label}</option>
            ))}
          </StyledSelect>
        ))}
        <Button size="xs" variant="ghost" onClick={() => state.browse()}>
          Reset all
        </Button>
      </div>
      <p role="status" className="font-medium">
        {total === 1 ? '1 hike' : total + ' hikes'}
        {!total && ' · Try another name or filter.'}
      </p>
      <ul className="divide-y divide-border">
        {rows.map((h) => (
          <li key={hikeIdentity(h)}>
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-md p-2 text-left hover:bg-accent"
              onClick={() => {
                const next = state.choose(h)
                if (next) preview(includePlaces ? next.items : next.items.slice(0, 1), h.title)
              }}
            >
              <span className="min-w-0 flex-1 break-words">
                <span className="block text-2xs text-muted-foreground">{h.area}</span>
                <span className="block font-semibold">{h.title}</span>
                <span className="block text-muted-foreground">{state.caption(h)}</span>
              </span>
              <ChevronRight className="size-4 shrink-0" />
            </button>
          </li>
        ))}
      </ul>
      {total > rows.length && (
        <Button variant="outline" size="sm" onClick={state.more}>
          Show more · {rows.length} of {total}
        </Button>
      )}
      {credit}
    </div>
  )
}
