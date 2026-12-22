import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { ChevronLeft, ChevronRight, ChartNoAxesGantt, Play, Vibrate, VibrateOff, Volume2, VolumeX } from 'lucide-react'
import { mapCornerTargets } from '@pgmaps/geo-toolkit/map/map-corners'
import { MAP_CHROME_SURFACE, MAP_OVERLAY_Z } from '@pgmaps/geo-toolkit/ui/map-overlay'
import { DevLibraryBackLink } from '@/components/dev/PageBackLink'
import { MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { Button, buttonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { Map as PgMap } from '@/components/ui/map'
import { InlineAlert, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { Slider } from '@/components/ui/slider'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useElementSize } from '@/hooks/useElementSize'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { cn } from '@/lib/utils'
import { SOURCES, TIMELINES, type DataKind, type TimelineId } from './dev-timelines/catalogue'
import { hapticWay } from './dev-timelines/haptics'
import { DEFAULT_SETTINGS, KNOBS, Kit, type Setting, type Settings } from './dev-timelines/kit'
import {
  BurnScene,
  CorridorScene,
  DroughtScene,
  ImageryScene,
  MonthsScene,
  YearScene,
  ZoningScene,
  frameView,
} from './dev-timelines/MapScenes'
import { SceneLegend } from './dev-timelines/SceneLegend'
import { TimelineScrubber } from './dev-timelines/TimelineScrubber'
import { useTimelineData } from './dev-timelines/useTimelineData'
import { useWayback } from './dev-timelines/useWayback'
import { createVariant } from './dev-timelines/variants'
import type { Scene, Variant } from './dev-timelines/variants/base'
import { LoadedTrack, OpenYear } from './dev-timelines/variants/imagery'

/** The scene each kind of record was last left on, so its layers keep their picture while hidden. */
type Scenes = { [K in Scene['kind']]?: Extract<Scene, { kind: K }> }
const SCENE_KIND: Record<DataKind, Scene['kind']> = {
  year: 'inspection',
  months: 'months',
  imagery: 'release',
  burn: 'pair',
  corridor: 'corridor',
  drought: 'drought',
  zoning: 'zoning',
}

/** Every timeline scrubber tried for PGMaps, each driving the same live map. Guide: `docs/timelines.md`. */
export default function DevTimelines() {
  useDocumentTitle('Timelines | PGMaps')
  const [params, setParams] = useSearchParams()
  const index = Math.max(
    0,
    TIMELINES.findIndex(({ id }) => id === params.get('timeline')),
  )
  const spec = TIMELINES[index]
  const { kind } = spec
  const choose = useCallback(
    (id: TimelineId) => {
      const next = new URLSearchParams(window.location.search)
      next.set('timeline', id)
      setParams(next, { replace: true })
    },
    [setParams],
  )
  const stepTo = (by: number) => choose(TIMELINES[(index + by + TIMELINES.length) % TIMELINES.length].id)

  const { resolvedTheme, forcedTheme } = useTheme()
  const dark = (forcedTheme ?? resolvedTheme) === 'dark'
  const [kit] = useState(() => new Kit())
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [sound, setSound] = useState(false)
  const [way] = useState(hapticWay)
  const [haptics, setHaptics] = useState(false)
  const compact = useMediaQuery('(max-width: 767px), (max-height: 500px)') && !spec.vertical
  const [demo, setDemo] = useState(0)
  useEffect(() => {
    kit.tune(settings)
  }, [kit, settings])
  useEffect(() => () => kit.setSound(false), [kit])

  const { data, error, loaded, retry } = useTimelineData(kind)
  const [variants] = useState(() => new Map<TimelineId, Variant>())
  const variant = useMemo(() => {
    if (!data) return null
    const kept = variants.get(spec.id) ?? createVariant(kit, spec.id, data)
    if (kept) variants.set(spec.id, kept)
    return kept
  }, [data, kit, spec.id, variants])

  const [scenes, setScenes] = useState<Scenes>({})
  const onScene = useCallback((scene: Scene) => setScenes((all) => ({ ...all, [scene.kind]: scene })), [])
  const sceneOf = <K extends Scene['kind']>(which: K) => (scenes[which] ?? null) as Extract<Scene, { kind: K }> | null

  const [map, setMap] = useState<MapLibreMap | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const panelSize = useElementSize(panel)
  useTimelineHeight(panel, panelSize.height, !spec.vertical)
  const framed = useRef<string | null>(null)
  // The panel has its full height once the scrubber has said where it stands.
  const settled = !!scenes[SCENE_KIND[kind]] && !!variant
  const frame = `${kind} ${spec.vertical ? 'side' : 'foot'}`
  useEffect(() => {
    if (!map || !settled || framed.current === frame) return
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    map.resize()
    frameView(map, kind, spec.vertical ? 0 : insetOf(panel.current!, map), framed.current !== null && !calm)
    framed.current = frame
  }, [map, settled, kind, frame, spec.vertical])

  /** The middle of the map its panel leaves clear: the spot the imagery scrubbers ask about. */
  const clearMiddle = useCallback((over: MapLibreMap): [number, number] => {
    const { clientWidth, clientHeight } = over.getContainer()
    const covered = panel.current ? insetOf(panel.current, over) : 0
    return [clientWidth / 2, Math.max(40, clientHeight - covered) / 2]
  }, [])
  const imagery = useWayback(map, kind === 'imagery', sceneOf('release')?.id ?? null, clearMiddle)
  useEffect(() => {
    if (variant instanceof LoadedTrack || variant instanceof OpenYear) variant.feed(imagery.state)
  }, [variant, imagery.state])

  const pick = (at: number) => variant?.pick?.(at)
  const source = SOURCES[kind]
  const visibleAs = (which: DataKind) => which === kind && !!scenes[SCENE_KIND[which]]
  const layers = loaded.map((entry) => {
    const shared = { dark, visible: visibleAs(entry.kind) }
    switch (entry.kind) {
      case 'year':
        return (
          <YearScene key="year" record={entry.track.record} scene={sceneOf('inspection')} onPick={pick} {...shared} />
        )
      case 'months':
        return <MonthsScene key="months" places={entry.record.places} scene={sceneOf('months')} {...shared} />
      case 'burn':
        return <BurnScene key="burn" grid={entry.grid} scene={sceneOf('pair')} {...shared} />
      case 'corridor':
        return <CorridorScene key="corridor" day={entry.day} scene={sceneOf('corridor')} {...shared} />
      case 'drought':
        return <DroughtScene key="drought" reports={entry.reports} scene={sceneOf('drought')} {...shared} />
      case 'zoning':
        return (
          <ZoningScene key="zoning" exhibits={entry.exhibits} scene={sceneOf('zoning')} onPick={pick} {...shared} />
        )
      case 'imagery':
        return <ImageryScene key="imagery" handoffs={imagery.handoffs} />
    }
  })

  const sidebar = (
    <MapSidebarShell
      title="Timelines"
      subtitle={`${TIMELINES.length} scrubbers, each driving the map`}
      icon={ChartNoAxesGantt}
      back={<DevLibraryBackLink className="mb-0" />}
      hideTitleOnMobile
    >
      <SidebarSection title={spec.name}>
        <div className="space-y-2 text-sm leading-6">
          <p>{spec.how}</p>
          <p className="text-muted-foreground">{spec.why}</p>
          <p className="text-muted-foreground">
            <span className="font-medium text-foreground">Where it fits: </span>
            {spec.suits}
          </p>
          <p className="text-muted-foreground">
            <span className="font-medium text-foreground">{source.status}: </span>
            {source.text}
          </p>
        </div>
      </SidebarSection>
      <Tuning id={spec.id} knobs={spec.knobs} labels={spec.knobLabels} settings={settings} onChange={setSettings} />
      <SidebarSection title="All timelines">
        <ul className="-mx-2">
          {TIMELINES.map((entry) => {
            const on = entry.id === spec.id
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  aria-current={on || undefined}
                  onClick={() => choose(entry.id)}
                  className={cn(
                    'w-full rounded-md px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring',
                    on && 'bg-muted',
                  )}
                >
                  <span className={cn('block text-sm', on ? 'font-semibold' : 'font-medium')}>{entry.name}</span>
                  <span className="block text-xs text-muted-foreground">{entry.brief}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </SidebarSection>
    </MapSidebarShell>
  )

  return (
    <MapSectionLayout
      sidebar={sidebar}
      mobileInitialSheetState="collapsed"
      mobilePeekTitle={spec.name}
      mobilePeekSubtitle="How it works, tuning and the full list"
    >
      <div className="absolute inset-0">
        {/* The side rail takes a column of its own, so the map's buttons and credits stay in view. */}
        <div className={cn('absolute inset-0', spec.vertical && 'right-48 workspace-desktop:right-64')}>
          <PgMap
            center={[-122.76, 53.92]}
            zoom={10.6}
            onMapCreate={(created) => {
              setMap(created)
              return () => setMap(null)
            }}
          >
            {layers}
          </PgMap>
          <SceneLegend kind={kind} seasons={spec.id === 'year-grid'} dark={dark} />
        </div>
        {kind === 'imagery' && (
          <div
            aria-hidden
            className="pointer-events-none absolute left-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1.5px_rgb(0_0_0/0.6),inset_0_0_0_1.5px_rgb(0_0_0/0.6)]"
            style={{
              top: `calc((100% - var(--map-mobile-sheet-visible-height, 0px) - var(--map-safe-bottom-offset, 0px) - ${panelSize.height}px - 0.5rem) / 2)`,
            }}
          />
        )}
        <section
          ref={panel}
          aria-label={`${spec.name} timeline`}
          data-testid="timeline-panel"
          className={cn(
            'absolute flex flex-col',
            spec.vertical
              ? 'bottom-[calc(var(--map-mobile-sheet-visible-height,0px)_+_var(--map-safe-bottom-offset,0px))] right-0 top-0 w-48 border-l border-border bg-background/95 pt-[var(--map-mobile-toolbar-height,0px)] workspace-desktop:w-64'
              : cn(
                  MAP_CHROME_SURFACE.panel,
                  'inset-x-2 bottom-[calc(var(--map-mobile-sheet-visible-height,0px)_+_var(--map-safe-bottom-offset,0px)_+_0.5rem)] mx-auto max-w-[64rem]',
                ),
            MAP_OVERLAY_Z.passiveOverlay,
          )}
        >
          <div className={cn('flex items-center gap-1 px-1.5', compact ? 'py-0.5' : 'flex-wrap py-1.5')}>
            <div className={cn('flex min-w-0 items-center gap-1', spec.vertical && 'w-full')}>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                touchSize="sm"
                aria-label="Previous timeline"
                onClick={() => stepTo(-1)}
              >
                <ChevronLeft aria-hidden />
              </Button>
              <h2 className="min-w-0 truncate text-sm font-semibold">{spec.name}</h2>
              <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                {index + 1}/{TIMELINES.length}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                touchSize="sm"
                aria-label="Next timeline"
                onClick={() => stepTo(1)}
              >
                <ChevronRight aria-hidden />
              </Button>
            </div>
            <div className="ml-auto flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                touchSize="sm"
                aria-label="Show me"
                disabled={!variant}
                onClick={() => setDemo((n) => n + 1)}
              >
                <Play aria-hidden /> {!compact && 'Show me'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                touchSize="sm"
                aria-pressed={sound}
                aria-label="Click sound"
                title="Click sound"
                onClick={() => {
                  kit.setSound(!sound)
                  setSound(!sound)
                }}
              >
                {sound ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />}
              </Button>
              {way && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  touchSize="sm"
                  aria-pressed={haptics}
                  aria-label="Haptics"
                  title="Haptics"
                  className="relative"
                  onClick={() => {
                    if (way === 'motor' && !haptics) navigator.vibrate(16)
                    setHaptics(!haptics)
                  }}
                >
                  {haptics ? <Vibrate aria-hidden /> : <VibrateOff aria-hidden />}
                  {way === 'switch' && <TapSwitch />}
                </Button>
              )}
            </div>
          </div>
          {variant ? (
            <TimelineScrubber
              kit={kit}
              spec={spec}
              variant={variant}
              demo={demo}
              compact={compact}
              haptics={haptics}
              onScene={onScene}
              className={spec.vertical ? 'flex-1' : undefined}
            />
          ) : (
            <div
              className="px-3 pb-3"
              style={{ minHeight: spec.vertical ? undefined : (compact ? spec.compact : spec.height) + 64 }}
            >
              {error ? (
                <InlineAlert tone="error" title="The records could not be loaded">
                  <p>{error}</p>
                  <Button type="button" size="xs" variant="outline" className="mt-2" onClick={retry}>
                    Try again
                  </Button>
                </InlineAlert>
              ) : (
                <InlineAlert loading>Loading the records</InlineAlert>
              )}
            </div>
          )}
        </section>
      </div>
    </MapSectionLayout>
  )
}

/** How much of the map the panel covers, from the foot. */
function insetOf(panel: HTMLElement, map: MapLibreMap) {
  return Math.round(map.getContainer().getBoundingClientRect().bottom - panel.getBoundingClientRect().top)
}

/** Over a button on an iPhone: the tap lands on a switch's label, so the phone ticks as it does for its own. */
function TapSwitch() {
  return (
    <label aria-hidden className="absolute inset-0">
      <input
        ref={(input) => input?.setAttribute('switch', '')}
        type="checkbox"
        tabIndex={-1}
        className="invisible absolute size-px"
        onClick={(event) => event.stopPropagation()}
      />
    </label>
  )
}

/** Publish the panel's height as the shared timeline does, so the map's own corners stack above it. */
function useTimelineHeight(panel: React.RefObject<HTMLElement | null>, height: number, active: boolean) {
  useLayoutEffect(() => {
    const parent = panel.current?.parentElement
    if (!parent || !height || !active) return
    const targets = mapCornerTargets(parent)
    for (const target of targets)
      target.style.setProperty('--map-timeline-height', `calc(${Math.ceil(height)}px + 0.5rem)`)
    return () => {
      for (const target of targets) target.style.removeProperty('--map-timeline-height')
    }
  }, [panel, height, active])
}

function Tuning({
  id,
  knobs,
  labels,
  settings,
  onChange,
}: {
  id: TimelineId
  knobs: Setting[]
  labels?: Partial<Record<Setting, string>>
  settings: Settings
  onChange: (settings: Settings) => void
}) {
  if (!knobs.length) return null
  const own = Object.fromEntries(knobs.map((name) => [name, settings[name]]))
  return (
    <SidebarSection title="Tuning">
      <div className="space-y-3">
        {knobs.map((name) => {
          const knob = KNOBS[name]
          const label = labels?.[name] ?? knob.label
          return (
            <div key={name}>
              <div className="mb-1.5 flex justify-between text-sm">
                <span>{label}</span>
                <span className="tabular-nums text-muted-foreground">{knob.format(settings[name])}</span>
              </div>
              <Slider
                aria-label={label}
                min={knob.min}
                max={knob.max}
                step={knob.step}
                value={[settings[name]]}
                onValueChange={([value]) => onChange({ ...settings, [name]: value })}
              />
            </div>
          )
        })}
        <div className="flex gap-2">
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() =>
              onChange({ ...settings, ...Object.fromEntries(knobs.map((name) => [name, DEFAULT_SETTINGS[name]])) })
            }
          >
            Reset
          </Button>
          <CopyButton
            text={JSON.stringify({ timeline: id, ...own }, null, 2)}
            className={buttonVariants({ size: 'xs', variant: 'outline' })}
          >
            Copy settings
          </CopyButton>
        </div>
      </div>
    </SidebarSection>
  )
}
