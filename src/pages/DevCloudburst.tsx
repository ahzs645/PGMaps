import { useEffect, useRef, useState } from 'react'
import {
  CloudRain,
  CloudRainWind,
  CloudDrizzle,
  Crosshair,
  Images,
  SlidersHorizontal,
  Plus,
  Minus,
  Droplets,
  MapPin,
  Check,
  Mountain,
  Undo2,
  Info,
} from 'lucide-react'
import { AnchoredPopover } from '@/components/ui/anchored-popover'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { SearchInput } from '@/components/ui/map-panels'
import { ToggleRow } from '@/components/ui/toggle-row'
import { Button } from '@/components/ui/button'
import { CloudCanvas, paper, type Report, type Request } from '@/components/map/cloudburst'
import {
  credits,
  defaults,
  destinations,
  galleryPrompt,
  heightLabel,
  home,
  landHint,
  layers,
  nameFor,
  parseView,
  ramp,
  tools,
  viewHash,
  volumeLabel,
  type Command,
  type Options,
} from '@/lib/cloudburst/model'
import './cloudburst.css'

const modes = tools.map((tool, i) => ({ ...tool, icon: [CloudRain, CloudDrizzle, CloudRainWind][i] }))
export default function DevCloudburst() {
  const [initial] = useState(() => parseView(location.hash) ?? home)
  const [options, set] = useState<Options>(defaults)
  const [report, update] = useState<Report>({ loading: true })
  const [request, send] = useState<Request>()
  const [open, show] = useState<'gallery' | 'settings' | 'info'>()
  const [query, search] = useState('')
  const places = destinations(query)
  const [notice, say] = useState('')
  const galleryButton = useRef<HTMLButtonElement>(null)
  const settingsButton = useRef<HTMLButtonElement>(null)
  const infoButton = useRef<HTMLButtonElement>(null)
  const { reading: r, loading, error } = report
  const view = r?.view ?? initial
  const title = nameFor(view)
  const { unit } = options
  function act(action: Command) {
    say('')
    send((prev) => ({ id: (prev?.id ?? 0) + 1, action }))
  }
  useEffect(() => {
    const move = () => {
      const next = parseView(location.hash)
      if (next) act(next)
    }
    window.addEventListener('hashchange', move)
    return () => window.removeEventListener('hashchange', move)
  }, [])
  useEffect(() => {
    if (!loading && r && !error && location.hash !== viewHash(r.view))
      history.replaceState(history.state, '', location.pathname + location.search + viewHash(r.view))
  }, [loading, error, r])
  function locate() {
    if (!navigator.geolocation) return say('Location is unavailable on this device.')
    say('Finding your location…')
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => act({ lat: coords.latitude, lon: coords.longitude, zoom: 15 }),
      () => say('Could not get a location. Check location permission or pick a place in Gallery.'),
      { timeout: 10000, maximumAge: 60000 },
    )
  }
  return (
    <section className="cloudburst" style={{ background: paper }} aria-label="Cloudburst">
      <div className="cb-map">
        <CloudCanvas initial={initial} options={options} request={request} onReport={update} />
      </div>
      <div className="cb-top">
        <div className="cb-heading">
          <h1>Cloudburst</h1>
          <div>
            <MapPin size={14} />
            {title ?? view.lat.toFixed(4) + ', ' + view.lon.toFixed(4)}
          </div>
        </div>
        <div className="cb-controls">
          <Button variant="ghost" size="icon-lg" title="My location" aria-label="My location" onClick={locate}>
            <Crosshair />
          </Button>
          <Button
            ref={galleryButton}
            className="cb-gallery"
            variant="ghost"
            size="lg"
            aria-label="Gallery"
            aria-expanded={open === 'gallery'}
            onClick={() => {
              search('')
              show(open === 'gallery' ? undefined : 'gallery')
            }}
          >
            <Images />
            <span>Gallery</span>
          </Button>
          <Button
            ref={settingsButton}
            variant="ghost"
            size="icon-lg"
            aria-label="Settings"
            title="Settings"
            aria-expanded={open === 'settings'}
            onClick={() => show(open === 'settings' ? undefined : 'settings')}
          >
            <SlidersHorizontal />
          </Button>
        </div>
      </div>
      <AnchoredPopover
        anchorRef={galleryButton}
        width={328}
        align="end"
        role="dialog"
        ariaLabel="Gallery"
        open={open === 'gallery'}
        onClose={() => show(undefined)}
        initialFocus
        className="p-3"
      >
        <h2 className="px-2 pb-2 text-sm font-bold">Gallery</h2>
        <SearchInput
          icon
          aria-label={galleryPrompt}
          placeholder={galleryPrompt}
          value={query}
          onChange={(e) => search(e.target.value)}
          onClear={() => search('')}
        />
        {!places.length && <p className="p-2 text-sm">Try a gallery name or coordinates like 53.915, -122.80.</p>}
        {places.map((place) => (
          <button
            type="button"
            key={place.name}
            aria-pressed={title === place.name}
            onClick={() => {
              show(undefined)
              act(place)
            }}
            className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-muted aria-pressed:bg-secondary"
          >
            <Mountain size={17} className="text-muted-foreground" />
            <span className="flex-1 text-sm font-semibold">
              {place.name}
              <span className="block text-xs font-normal text-muted-foreground">{place.region}</span>
            </span>
            {title === place.name && <Check size={16} />}
          </button>
        ))}
      </AnchoredPopover>
      <AnchoredPopover
        anchorRef={settingsButton}
        align="end"
        width={288}
        role="dialog"
        ariaLabel="Map settings"
        open={open === 'settings'}
        onClose={() => show(undefined)}
        initialFocus
        className="space-y-2 p-4"
      >
        <h2 className="pb-1 text-sm font-bold">Map settings</h2>
        {layers.map(([key, label]) => (
          <ToggleRow
            key={key}
            tone="teal"
            active={options[key]}
            label={label}
            trailing={options[key] && <Check size={16} aria-hidden />}
            onClick={() => set({ ...options, [key]: !options[key] })}
          />
        ))}
        {options.land && <p className="text-xs text-muted-foreground">{landHint}</p>}
        <div className="pt-2 text-xs font-semibold">Elevation</div>
        <SegmentedControl
          label="Elevation"
          options={[
            { value: 'm', label: 'Meters' },
            { value: 'ft', label: 'Feet' },
          ]}
          value={unit}
          onChange={(unit) => set({ ...options, unit })}
        />
      </AnchoredPopover>
      <div className="cb-zoom cb-controls">
        <Button size="icon-lg" variant="ghost" aria-label="Zoom in" onClick={() => act('in')}>
          <Plus />
        </Button>
        <Button size="icon-lg" variant="ghost" aria-label="Zoom out" onClick={() => act('out')}>
          <Minus />
        </Button>
      </div>
      {(loading || error || notice || (r && !r.detail)) && (
        <div className="cb-status rounded-xl shadow-sm" role="status">
          {notice || (loading ? 'Loading terrain…' : error || 'Map detail unavailable. Elevation is still visible.')}
          {notice ? (
            <Button size="xs" variant="ghost" onClick={() => say('')}>
              Dismiss
            </Button>
          ) : (
            !loading && (
              <Button size="xs" variant="ghost" onClick={() => act('retry')}>
                Retry
              </Button>
            )
          )}
        </div>
      )}
      <div className="cb-bottom">
        <div className="cb-scale" role="group" aria-label="Elevation range">
          <strong>Elevation</strong>
          <div className="rounded-full" style={{ background: 'linear-gradient(to right, ' + ramp.join(',') + ')' }} />
          <span>{r ? heightLabel(r.min, unit) : '—'}</span>
          <span>{r ? heightLabel(r.max, unit) : '—'}</span>
        </div>
        <div className="cb-tools">
          <p>{tools.find((t) => t.value === options.tool)?.hint}</p>
          <SegmentedControl
            label="Rain tools"
            options={modes}
            value={options.tool}
            onChange={(tool) => set({ ...options, tool })}
            className="cb-modes"
          />
        </div>
        <div className="cb-water">
          <div>
            <Droplets size={16} />
            <span>{volumeLabel(r?.volume ?? 0, unit)}</span>
          </div>
          <div
            className="cb-meter rounded-full"
            role="meter"
            aria-label="Estimated rainwater remaining"
            aria-valuenow={Math.round((r?.remaining ?? 0) * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="rounded-full" style={{ width: (r?.remaining ?? 0) * 100 + '%' }} />
          </div>
          <button type="button" disabled={!r?.volume} onClick={() => act('drain')} aria-label="Drain rainwater">
            <Undo2 size={14} />
            Drain
          </button>
        </div>
      </div>
      <div className="cb-footer">
        <span>{credits}</span>
        <button
          ref={infoButton}
          type="button"
          aria-label="How to play"
          aria-expanded={open === 'info'}
          onClick={() => show(open === 'info' ? undefined : 'info')}
        >
          <Info size={15} />
          Map guide
        </button>
      </div>
      <AnchoredPopover
        anchorRef={infoButton}
        width={310}
        align="end"
        open={open === 'info'}
        onClose={() => show(undefined)}
        className="space-y-2 p-4 text-sm"
        ariaLabel="Map guide"
        role="dialog"
      >
        <h2 className="font-semibold">Map guide</h2>
        <p>
          Drag to pan with a mouse or one finger. Hold still first to control the rain. Two fingers or Shift-drag always
          pan. Pinch to zoom. Twist, right-drag or drag the compass to rotate. Tap it to face north.
        </p>
        <p>
          Focus the map and hold Space for rain. Use the arrow keys to pan and + or − to zoom. Changing areas resets the
          rain.
        </p>
        <p>Drain clears added rain. Rivers follow mapped channels and keep flowing. Pause currents in Settings.</p>
        <p>Illustrative runoff only. Height is exaggerated. Buildings, drains and soil conditions are not modelled.</p>
        <p className="text-xs">
          Inspired by{' '}
          <a className="underline" href="https://tactile.earth/cloudburst/">
            Tactile Earth
          </a>
          .{' '}
          <a className="underline" href="https://registry.opendata.aws/terrain-tiles/">
            Elevation sources
          </a>{' '}
          ·{' '}
          <a className="underline" href="https://www.openstreetmap.org/copyright">
            OpenStreetMap licence
          </a>
          .
        </p>
      </AnchoredPopover>
    </section>
  )
}
