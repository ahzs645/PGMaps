import { projectLayerSection, layerSymbol } from '@/lib/mapApps/projectLegend'
import { readStoryLocation } from '@/lib/mapApps/links'
import { StyledSelect } from '@/components/ui/styled-select'
import { sceneKey, localizeStory, storyLocale } from '@pgmaps/geo-toolkit/stories/storyLanguage'
import { StoryLanguageProvider, useStoryLanguage } from '@pgmaps/geo-toolkit/stories/StoryLanguageProvider'
import {
  chapterSwipe,
  readingChapter,
  READING_LINE_FRACTION,
  storyLayout,
  storyPlaces,
  storyPin,
  storyMotion,
} from '@/lib/mapApps/storyNavigation'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { WorkspaceProvider } from '@pgmaps/geo-toolkit/workspace/workspace-context'
import { useSceneStoryController } from '@pgmaps/geo-toolkit/stories/useSceneStoryController'
import { ArrowDown, BookOpen, ChevronLeft, ChevronRight, Hand, Layers, RotateCcw } from 'lucide-react'
import type * as MapLibreGL from 'maplibre-gl'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ClimateStatus } from './StoryClimateLayers'
import { storySourceKey } from './storySources'
import { useStorySources } from './useStorySources'
import { StorySourceInfo } from './StorySourceInfo'
import { storyPublicationSources } from './storyPublication'
import { SceneCard } from './SceneCard'
import { SidecarStory } from './layouts/SidecarStory'
import { StoryComparison } from './StoryComparison'
import { SceneStepButton, SceneStepper } from './SceneStepper'

import { MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { ProjectBackButton } from '@/components/projects/ProjectBackButton'
import { ProjectHeader } from '@/components/projects/ProjectHeader'
import { Button } from '@/components/ui/button'
import { Map, MapControls, MapMarker, MarkerContent, MarkerPopup } from '@/components/ui/map'
import { MapCircleLayer, MapFillLayer, MapPmtilesFillLayer } from '@/components/ui/map-layers'
import { LegendItem, MapLegendPanel, MapLegendSection } from '@/components/ui/map-panels'
import { MapPopupCard } from '@/components/ui/map-popup-card'
import { MAP_STYLES } from '@/components/ui/map-styles'
import { useIsMobile } from '@/hooks/useIsMobile'
import { escapeHtml } from '@/lib/escapeHtml'
import { type ProjectPackage, type ProjectSceneDef, type ProjectStoryWorkspaceDef } from '@/lib/projectPackages'
import { useStoryMapWebMCP } from '@/lib/projectWebMCP'
import { cn } from '@/lib/utils'
import { buildLegend, paneZoomOffset, resolveLayer, sameLayerSet, sameStoryCamera } from './storyScene'
import { observationZoomHint } from '@/lib/mapApps/observationTiles'
import type { ReadonlyRef } from '@/lib/readonlyRef'

/** Crossfade duration when scene changes swap map layers. */
const LAYER_FADE_MS = 300
const StoryClimateLayers = lazy(() => import('./StoryClimateLayers'))
/** Initial mute window after the stepper starts a programmatic scroll. */
const PROGRAMMATIC_SCROLL_MS = 300
/** A muted scroll keeps extending the mute until events stop for this long. */
const SCROLL_SETTLE_MS = 160
/**
 * The authored `map.minZoom` says how far a reader may pinch out; it is not a
 * statement about how the renderer may frame a scene. So when the pane fit
 * needs to go below it, lower the floor by exactly that much rather than let a
 * story arrive cropped on a phone — otherwise every author would have to
 * anticipate every screen size in the JSON. Only ever lowers, so it can never
 * yank the camera the way raising a floor does.
 */
function allowZoomFloor(map: MapLibreGL.Map, zoom: number) {
  if (zoom < map.getMinZoom()) map.setMinZoom(zoom)
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

/**
 * Single-line text that marquee-scrolls when it overflows its container,
 * instead of truncating. The strip holds two copies of the text so the
 * -50% keyframe loops seamlessly; the duration scales with text length.
 */
function TickerText({ text, className }: { text: string; className?: string }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLSpanElement>(null)
  const [overflowing, setOverflowing] = useState(false)

  useLayoutEffect(() => {
    const container = containerRef.current
    const span = textRef.current
    if (!container || !span) return
    setOverflowing(span.scrollWidth > container.clientWidth + 1)
  }, [text])

  return (
    <div ref={containerRef} className={cn('overflow-hidden whitespace-nowrap', className)}>
      <div
        className={cn('inline-flex max-w-none', overflowing && 'story-peek-ticker')}
        style={overflowing ? { animationDuration: `${Math.max(6, text.length * 0.35)}s` } : undefined}
      >
        <span ref={textRef} className={cn(overflowing && 'pr-10')}>
          {text}
        </span>
        {overflowing && (
          <span aria-hidden="true" className="pr-10">
            {text}
          </span>
        )}
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Narrative sidebar                                                          */
/* -------------------------------------------------------------------------- */

function StoryNarrative({
  project,
  scenes,
  activeSceneIndex,
  accent,
  scrollRef,
  cardRefs,
  onBack,
  onSelectScene,
  onStepScene,
}: {
  project: ProjectPackage
  scenes: ProjectSceneDef[]
  activeSceneIndex: number
  accent: string
  scrollRef: ReadonlyRef<HTMLDivElement>
  cardRefs: React.MutableRefObject<Array<HTMLElement | null>>
  onBack: () => void
  onSelectScene: (index: number) => void
  onStepScene: (direction: number) => void
}) {
  const { messages: m, locale } = useStoryLanguage()
  return (
    <aside className="flex h-full min-h-0 flex-col border-r bg-background">
      <div className="shrink-0 border-b p-3">
        <ProjectBackButton label={locale.startsWith('fr') ? m.all : undefined} onBack={onBack} />

        <ProjectHeader
          className="mt-3"
          title={project.title}
          subtitle={`${project.region} · ${scenes.length} ${locale.startsWith('fr') ? 'scènes' : 'scenes'}`}
          icon={BookOpen}
          iconStyle={{ backgroundColor: accent }}
        />

        {/* Scene stepper — keyboard/pointer alternative to scrolling. */}
        <SceneStepper
          className="mt-3"
          variant="progress"
          activeIndex={activeSceneIndex}
          count={scenes.length}
          accent={accent}
          onStep={onStepScene}
        />
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto scroll-smooth">
        <header className="border-b bg-muted/20 px-4 py-5">
          <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: accent }}>
            {locale.startsWith('fr') ? 'Récit cartographique' : 'Map story'}
          </div>
          <p className="mt-2 text-sm leading-6 text-foreground">{project.summary}</p>
          <div className="mt-3 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            Scroll to move through the story
            <ArrowDown className="h-3.5 w-3.5" />
          </div>
        </header>

        <div className="space-y-3 p-3 pb-[40vh]">
          {scenes.map((scene, index) => (
            <article
              key={sceneKey(scene)}
              ref={(node) => {
                cardRefs.current[index] = node
              }}
              data-scene-index={index}
              className="scroll-m-4"
            >
              <SceneCard
                onNavigate={onSelectScene}
                sceneLabels={scenes.map(sceneKey)}
                activeLabel={scenes[activeSceneIndex] ? sceneKey(scenes[activeSceneIndex]) : ''}
                variant="panel"
                scene={scene}
                index={index}
                active={index === activeSceneIndex}
                accent={accent}
                onSelect={() => onSelectScene(index)}
              />
            </article>
          ))}
        </div>
      </div>
    </aside>
  )
}

/* -------------------------------------------------------------------------- */
/* Alternate story layouts                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Mapbox/MapLibre storytelling-template layout: the map is a fullscreen
 * backdrop and chapter cards scroll over it, with scroll position driving the
 * active scene. Cards align left on wide screens and collapse to center on
 * phones, as the template does below its mobile breakpoint.
 *
 * On desktop the scroll layer only claims the pointer where a card actually
 * is, so the map behind stays pannable — the template does the same with
 * `pointer-events: none` on its story container. A wheel over the exposed map
 * is forwarded to the story scroller (and map scroll-zoom is switched off in
 * `ProjectStoryMap`), so scrolling still moves the story wherever the cursor
 * sits. Touch keeps the old full-layer capture: a phone has no wheel, and a
 * pass-through would hand every story swipe to the map.
 */
function ScrollyStory({
  project,
  scenes,
  activeSceneIndex,
  accent,
  onBack,
  onSelectScene,
  onStepScene,
  scrollRef,
  cardRefs,
  exploringMap,
  onExploreMap,
  chrome,
  children,
}: {
  project: ProjectPackage
  scenes: ProjectSceneDef[]
  activeSceneIndex: number
  accent: string
  onBack: () => void
  onSelectScene: (index: number) => void
  onStepScene: (direction: number) => void
  scrollRef: ReadonlyRef<HTMLDivElement>
  cardRefs: React.MutableRefObject<Array<HTMLElement | null>>
  exploringMap: boolean
  onExploreMap: (exploring: boolean) => void
  chrome: React.ReactNode
  children: React.ReactNode
}) {
  const { messages: m, locale } = useStoryLanguage()
  const progress = scenes.length > 0 ? ((activeSceneIndex + 1) / scenes.length) * 100 : 0
  const mapLayerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const layer = mapLayerRef.current
    if (!layer) return
    // Non-passive: the wheel belongs to the story, not to the page or the map.
    const onWheel = (event: WheelEvent) => {
      const scroller = scrollRef.current
      if (!scroller || exploringMap) return
      event.preventDefault()
      scroller.scrollTop += event.deltaY
    }
    layer.addEventListener('wheel', onWheel, { passive: false })
    return () => layer.removeEventListener('wheel', onWheel)
  }, [scrollRef, exploringMap])

  return (
    <div className="relative h-full min-h-0 overflow-hidden">
      <div ref={mapLayerRef} className="absolute inset-0">
        {children}
      </div>

      <div
        ref={scrollRef}
        aria-hidden={exploringMap || undefined}
        className={cn(
          'absolute inset-0 z-10 overflow-y-auto overscroll-contain md:pointer-events-none',
          exploringMap && 'invisible pointer-events-none',
        )}
      >
        <header className="flex min-h-[55svh] items-end justify-center px-4 pb-[10svh] pt-24 md:justify-start md:pl-12">
          <div className="pointer-events-auto w-full max-w-md rounded-lg border bg-background/90 p-5 shadow-lg backdrop-blur md:max-w-lg md:p-6">
            <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: accent }}>
              {locale.startsWith('fr') ? 'Récit cartographique' : 'Map story'}
            </div>
            <h1 className="mt-1 text-xl font-bold leading-tight text-foreground md:text-2xl">{project.title}</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground md:text-base md:leading-7">{project.summary}</p>
            <div className="mt-3 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              Scroll to move through the story
              <ArrowDown className="h-3.5 w-3.5" />
            </div>
          </div>
        </header>

        {scenes.map((scene, index) => {
          const active = index === activeSceneIndex
          return (
            <section
              key={sceneKey(scene)}
              className="flex min-h-[85svh] items-center justify-center px-4 md:justify-start md:pl-12"
            >
              <article
                ref={(node) => {
                  cardRefs.current[index] = node
                }}
                data-scene-index={index}
                className={cn(
                  'pointer-events-auto w-full max-w-md transition-opacity duration-300 md:max-w-lg',
                  active ? 'opacity-100' : 'opacity-45',
                )}
              >
                <SceneCard
                  onNavigate={onSelectScene}
                  sceneLabels={scenes.map(sceneKey)}
                  activeLabel={scenes[activeSceneIndex] ? sceneKey(scenes[activeSceneIndex]) : ''}
                  variant="overlay"
                  scene={scene}
                  index={index}
                  active={active}
                  accent={accent}
                  onSelect={() => onSelectScene(index)}
                />
              </article>
            </section>
          )
        })}

        <footer className="flex min-h-[45svh] items-start justify-center px-4 pb-[30svh] pt-10 md:justify-start md:pl-12">
          <div className="pointer-events-auto w-full max-w-md rounded-lg border bg-background/90 p-4 text-xs leading-5 text-muted-foreground shadow-lg backdrop-blur md:max-w-lg md:text-sm md:leading-6">
            {project.sourceNote}
          </div>
        </footer>
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 h-1 bg-muted/40">
        <div
          className="h-full transition-[width] duration-300"
          style={{ width: `${progress}%`, backgroundColor: accent }}
        />
      </div>
      <ProjectBackButton
        label={locale.startsWith('fr') ? m.all : undefined}
        onBack={onBack}
        className="absolute left-3 top-3 z-20 hidden bg-background/90 backdrop-blur md:inline-flex"
      />
      <Button
        variant="outline"
        size="lg"
        className="absolute bottom-4 left-3 z-30 shadow-md md:hidden px-4"
        aria-pressed={exploringMap}
        onClick={() => onExploreMap(!exploringMap)}
      >
        {exploringMap ? m.read : m.explore}
      </Button>
      {/* Long stories are a lot of wheel on a desktop screen; the stepper jumps
          a scene at a time without giving up the scroll-driven reading. */}
      <SceneStepper
        variant="compact"
        activeIndex={activeSceneIndex}
        count={scenes.length}
        onStep={onStepScene}
        className="absolute left-3 top-14 z-20 hidden rounded-md border bg-background/90 px-1 py-1 shadow-sm backdrop-blur md:flex"
      />
      {/* The legend belongs on phones too — a choropleth story is unreadable
          without it. It sits in the corner the centered card lane leaves free
          and starts collapsed there, so it costs a pill-sized bite of map. */}
      <div className="pointer-events-none absolute inset-0 z-20">{chrome}</div>
    </div>
  )
}
/**
 * KnightLab StoryMapJS layout: map on top, a slide pane below with arrow
 * gutters at its edges, dot navigation, keyboard arrows, and horizontal
 * swipe on touch. Slides step discretely; the camera flies between them.
 *
 * The pane sizes itself to the story rather than to a fixed fraction of the
 * viewport: every slide is rendered stacked in one grid cell, so the cell is
 * as tall as the longest slide and the pane height never changes as the
 * reader steps (a pane that resized per slide would resize the map under it).
 * A cap keeps the map's share of the screen; past it the pane scrolls, and a
 * fade at its foot says so.
 */
function SlidesStory({
  project,
  scenes,
  activeSceneIndex,
  accent,
  swipeHint,
  onBack,
  onStepScene,
  onSelectScene,
  chrome,
  children,
}: {
  project: ProjectPackage
  scenes: ProjectSceneDef[]
  activeSceneIndex: number
  accent: string
  swipeHint: 'off' | 'fullscreen' | 'pane'
  onBack: () => void
  onStepScene: (direction: number) => void
  onSelectScene: (index: number) => void
  chrome: React.ReactNode
  children: React.ReactNode
}) {
  const { messages: m, locale } = useStoryLanguage()
  const narrativeRef = useRef<HTMLDivElement>(null)
  const dotsRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    narrativeRef.current?.scrollTo({ top: 0 })
    dotsRef.current?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [activeSceneIndex])
  const isMobile = useIsMobile()
  const touchStartRef = useRef<{ x: number; y: number } | null>(null)
  const [swipeHintDismissed, setSwipeHintDismissed] = useState(false)
  const showSwipeHint = swipeHint !== 'off' && isMobile && !swipeHintDismissed

  const handleSwipe = useCallback(
    (start: { x: number; y: number } | null, touch: { clientX: number; clientY: number }) => {
      if (!start) return false
      const dx = touch.clientX - start.x
      const dy = touch.clientY - start.y
      // A mostly-horizontal swipe advances the slide; vertical stays a scroll.
      const direction = chapterSwipe(dx, dy)
      if (direction) {
        onStepScene(direction)
        return true
      }
      return false
    },
    [onStepScene],
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        event.defaultPrevented ||
        target?.closest('input, textarea, select, button, a, [contenteditable], [role=dialog], .maplibregl-map')
      )
        return
      if (event.key === 'ArrowRight') onStepScene(1)
      if (event.key === 'ArrowLeft') onStepScene(-1)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onStepScene])

  const compactHint = swipeHint === 'pane'
  const swipeHintOverlay = showSwipeHint ? (
    <div
      role="dialog"
      aria-label={m.swipe}
      className={cn(
        'absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/70 px-8 text-center',
        compactHint ? 'gap-3' : 'gap-4',
      )}
      onClick={() => setSwipeHintDismissed(true)}
      onTouchStart={(event) => {
        const touch = event.touches[0]
        touchStartRef.current = { x: touch.clientX, y: touch.clientY }
      }}
      onTouchEnd={(event) => {
        const start = touchStartRef.current
        touchStartRef.current = null
        // A swipe on the overlay both advances and dismisses; a plain tap
        // falls through to the click handler and just dismisses.
        handleSwipe(start, event.changedTouches[0])
        setSwipeHintDismissed(true)
      }}
    >
      <div className="flex items-center gap-4 text-white">
        <ChevronLeft className={cn('opacity-80', compactHint ? 'h-6 w-6' : 'h-8 w-8')} />
        <Hand className={compactHint ? 'h-10 w-10' : 'h-14 w-14'} />
        <ChevronRight className={cn('opacity-80', compactHint ? 'h-6 w-6' : 'h-8 w-8')} />
      </div>
      <div className={cn('font-semibold text-white', compactHint ? 'text-base' : 'text-xl')}>{m.swipe}</div>
      <button
        type="button"
        onClick={() => setSwipeHintDismissed(true)}
        className={cn(
          'mt-1 rounded-md bg-white font-bold text-slate-900 shadow-lg transition-colors hover:bg-slate-100',
          compactHint ? 'px-8 py-1.5 text-xs' : 'px-10 py-2 text-sm',
        )}
      >
        OK
      </button>
    </div>
  ) : null

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="relative min-h-0 flex-1">
        {children}
        <ProjectBackButton
          label={locale.startsWith('fr') ? m.all : undefined}
          onBack={onBack}
          className="absolute left-3 top-3 z-20 hidden bg-background/90 backdrop-blur md:inline-flex"
        />
        <div className="pointer-events-none absolute inset-x-0 top-3 z-10 hidden justify-center md:flex">
          <div className="max-w-md truncate rounded-md border bg-background/90 px-3 py-1 text-xs font-semibold text-foreground shadow-sm backdrop-blur">
            {project.title}
          </div>
        </div>
        <div className="pointer-events-none absolute inset-0 z-20">{chrome}</div>
      </div>

      <div
        className="relative flex max-h-[58svh] shrink-0 flex-col border-t bg-background md:max-h-[58%]"
        onTouchStart={(event) => {
          const touch = event.touches[0]
          touchStartRef.current = { x: touch.clientX, y: touch.clientY }
        }}
        onTouchEnd={(event) => {
          const start = touchStartRef.current
          touchStartRef.current = null
          handleSwipe(start, event.changedTouches[0])
        }}
      >
        <button
          type="button"
          onClick={() => onStepScene(-1)}
          disabled={activeSceneIndex === 0}
          aria-label={m.previous}
          className="absolute inset-y-0 left-0 z-10 flex w-10 items-center justify-center border-r bg-muted/20 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-30 md:w-16"
        >
          <ChevronLeft className="h-6 w-6" />
        </button>
        <button
          type="button"
          onClick={() => onStepScene(1)}
          disabled={activeSceneIndex >= scenes.length - 1}
          aria-label={m.next}
          className="absolute inset-y-0 right-0 z-10 flex w-10 items-center justify-center border-l bg-muted/20 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-30 md:w-16"
        >
          <ChevronRight className="h-6 w-6" />
        </button>

        <div className="relative flex min-h-0 flex-1 flex-col">
          <div ref={narrativeRef} className="min-h-0 flex-1 overflow-y-auto px-12 py-4 md:px-24 md:py-6">
            {/* One grid cell, every slide stacked in it: the cell is as tall as
                the longest slide, so stepping never resizes the pane. */}
            <div className="mx-auto grid max-w-2xl">
              {scenes.map((slide, index) => (
                <SceneCard
                  key={sceneKey(slide)}
                  onNavigate={onSelectScene}
                  sceneLabels={scenes.map(sceneKey)}
                  activeLabel={scenes[activeSceneIndex] ? sceneKey(scenes[activeSceneIndex]) : ''}
                  variant="slide"
                  scene={slide}
                  index={index}
                  active={index === activeSceneIndex}
                  accent={accent}
                />
              ))}
            </div>
          </div>
          {/* Fade at the foot of the pane: on a short viewport the tallest
              slide outgrows the cap, and nothing else says there is more. */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-background to-transparent" />
        </div>

        <div className="flex items-center justify-center gap-2 border-t px-12 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] pt-2 md:px-4">
          <div
            ref={dotsRef}
            className="flex min-w-0 items-center gap-2 overflow-x-auto"
            onTouchStart={(event) => event.stopPropagation()}
            onTouchEnd={(event) => event.stopPropagation()}
          >
            {scenes.map((item, index) => (
              <button
                key={sceneKey(item)}
                type="button"
                onClick={() => onSelectScene(index)}
                aria-label={`${m.go} ${index + 1}`}
                aria-current={index === activeSceneIndex ? 'step' : undefined}
                className="flex h-6 w-6 shrink-0 items-center justify-center"
              >
                <span
                  className={cn(
                    'h-2 w-2 rounded-full transition-colors',
                    index === activeSceneIndex ? '' : 'bg-muted-foreground/30',
                  )}
                  style={index === activeSceneIndex ? { backgroundColor: accent } : undefined}
                />
              </button>
            ))}
          </div>
          <span className="ml-1 shrink-0 text-xs tabular-nums text-muted-foreground">
            {activeSceneIndex + 1}/{scenes.length}
          </span>
        </div>

        {swipeHint === 'pane' && swipeHintOverlay}
      </div>

      {swipeHint === 'fullscreen' && swipeHintOverlay}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Story map                                                                  */
/* -------------------------------------------------------------------------- */

function StoryMapRuntime({
  source,
  languageControl,
  project,
  config,
  onBack,
}: {
  project: ProjectPackage
  config: ProjectStoryWorkspaceDef
  source: ProjectPackage
  languageControl: React.ReactNode
  onBack: () => void
}) {
  const { locale, messages: m } = useStoryLanguage()
  const scenes = project.scenes
  const accent = config.accent
  const options = config.options
  const presentation = storyLayout(
    options,
    scenes.some((scene) => scene.presentation),
  )
  const isMobile = useIsMobile()
  const [exploringMap, setExploringMap] = useState(false)
  const exploringMapRef = useRef(false)
  useEffect(() => {
    exploringMapRef.current = exploringMap
  }, [exploringMap])
  const [mapActionActive, setMapActionActive] = useState(false)
  const actionCameraRef = useRef<ProjectSceneDef['camera']>(undefined)
  const resizeHandlerRef = useRef<(() => void) | null>(null)

  const mapRef = useRef<MapLibreGL.Map | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const cardRefs = useRef<Array<HTMLElement | null>>([])
  const programmaticScrollUntilRef = useRef(0)
  /** Scene a stepper click is scrolling toward; null when the reader drives. */
  const pendingSceneRef = useRef<number | null>(null)
  const activeSceneIndexRef = useRef(0)

  const sceneController = useSceneStoryController(scenes, config.layers, {
    accent,
    initialLayerIds: project.layers.filter((layer) => layer.checked).map((layer) => layer.id),
  })
  const { activeSceneIndex, visibleLayerIds, selectScene, setVisibleLayers, setLayerVisibility } = sceneController
  const [sidebarWidth, setSidebarWidth] = useState(380)
  const [selection, setSelectedFeature] = useState<{
    layerId: string
    id: string
    title: string
    layerLabel: string
    properties?: Record<string, unknown>
    detail?: string
  } | null>(null)

  const selectedLayer = config.layers.find((layer) => layer.id === selection?.layerId)
  const selectedFeature =
    selection && selectedLayer && selection.properties
      ? {
          ...selection,
          layerLabel: project.layers.find((layer) => layer.id === selection.layerId)?.label ?? selection.layerLabel,
          title: String(
            selection.properties[selectedLayer.selectionTitleProperty ?? selectedLayer.labelProperty] ?? selection.id,
          ),
          detail: selectedLayer.selectionDetailProperty
            ? String(selection.properties[selectedLayer.selectionDetailProperty] ?? '')
            : undefined,
        }
      : selection
  const activeScene = scenes[activeSceneIndex]
  const visibleLayers = useMemo(
    () => config.layers.filter((layer) => visibleLayerIds.has(layer.id)),
    [config.layers, visibleLayerIds],
  )
  const [climateStatus, setClimateStatus] = useState<ClimateStatus | null>(null)
  const [climateRetry, setClimateRetry] = useState(0)
  const [displayedClimateLayers, setDisplayedClimateLayers] = useState<ReturnType<typeof resolveLayer>[]>([])
  const [readDirection, setReadDirection] = useState(1)
  const displayClimate = useCallback(
    (layers: ReturnType<typeof resolveLayer>[]) => {
      setDisplayedClimateLayers(layers)
      setSelectedFeature((current) =>
        config.layers.some((l) => l.id === current?.layerId && l.format === 'climate-grid') ? null : current,
      )
    },
    [config.layers],
  )
  const geoJsonLayers = useMemo(
    () => visibleLayers.filter((layer) => !layer.format || layer.format === 'geojson'),
    [visibleLayers],
  )
  const { sources, retry: retrySources } = useStorySources(geoJsonLayers, true)
  const pendingLayers = geoJsonLayers.filter(
    (layer) => !sources.has(storySourceKey(layer)) || sources.get(storySourceKey(layer))?.status === 'loading',
  )
  const failedLayers = geoJsonLayers.filter((layer) => sources.get(storySourceKey(layer))?.status === 'error')

  const sceneCamera = useCallback(
    (map: MapLibreGL.Map | null | undefined, index: number) => {
      const camera =
        (index === activeSceneIndexRef.current ? actionCameraRef.current : undefined) ?? source.scenes[index]?.camera
      if (!camera) return null
      const offset =
        map && options.cameraFit === 'auto' ? paneZoomOffset(map.getContainer().getBoundingClientRect()) : 0
      return {
        center: camera.center,
        zoom: Math.min(config.map.maxZoom, camera.zoom + offset),
        bearing: camera.bearing ?? 0,
        pitch: camera.pitch ?? 0,
      }
    },
    [config.map.maxZoom, options.cameraFit, source.scenes],
  )

  const attachMap = useCallback(
    (instance: MapLibreGL.Map | null) => {
      if (mapRef.current && resizeHandlerRef.current) mapRef.current.off('resize', resizeHandlerRef.current)
      mapRef.current = instance
      if (!instance) return
      const fitResizedPane = () => {
        if (options.layout !== 'sidecar' || options.cameraFit !== 'auto' || exploringMapRef.current) return
        const fitted = sceneCamera(instance, activeSceneIndexRef.current)
        if (fitted) {
          allowZoomFloor(instance, fitted.zoom)
          instance.jumpTo(fitted)
        }
      }
      resizeHandlerRef.current = fitResizedPane
      instance.on('resize', fitResizedPane)
      // Scrolly hands the wheel to the story; a map that also zoomed on wheel
      // would fight it. Every other layout keeps the standard behaviour.
      if (options.layout === 'scrolly' || options.layout === 'sidecar') instance.scrollZoom.disable()
      else instance.scrollZoom.enable()
      // The opening camera is a plain prop, set before the pane had a size.
      // Re-fit it now that one exists, so scene 1 is framed like every scene
      // after it. The style is still loading here, so nothing visibly moves.
      const opening = sceneCamera(instance, activeSceneIndexRef.current)
      if (opening) {
        allowZoomFloor(instance, opening.zoom)
        instance.jumpTo(opening)
      }
    },
    [options.layout, options.cameraFit, sceneCamera],
  )

  // NB: `Map` here is the map component, so use a record rather than a global Map.
  const layerLabels = useMemo(
    () => Object.fromEntries(project.layers.map((layer) => [layer.id, layer.label])) as Record<string, string>,
    [project.layers],
  )

  const resolvedLayers = useMemo(
    () => config.layers.map((layer) => resolveLayer(layer, layerLabels[layer.id] ?? layer.id, activeScene, accent)),
    [accent, activeScene, config.layers, layerLabels],
  )
  const publication = useMemo(
    () => storyPublicationSources(resolvedLayers, visibleLayerIds, activeScene, sources, project.title),
    [resolvedLayers, visibleLayerIds, activeScene, sources, project.title],
  )
  const climateLayers = useMemo(
    () =>
      resolvedLayers.filter(
        (resolved) => resolved.layer.format === 'climate-grid' && visibleLayerIds.has(resolved.layer.id),
      ),
    [resolvedLayers, visibleLayerIds],
  )
  const hasClimate = config.layers.some((layer) => layer.format === 'climate-grid')
  const readAhead = useMemo(() => {
    const index = activeSceneIndex + readDirection
    const next = scenes[index]
    if (!next || !sameLayerSet(visibleLayerIds, activeScene?.visibleLayerIds ?? [])) return null
    return {
      layers: config.layers
        .filter((layer) => layer.format === 'climate-grid' && next.visibleLayerIds.includes(layer.id))
        .map((layer) => resolveLayer(layer, layerLabels[layer.id] ?? layer.id, next, accent)),
      camera: (map: MapLibreGL.Map) => sceneCamera(map, index),
    }
  }, [
    activeSceneIndex,
    readDirection,
    scenes,
    activeScene,
    visibleLayerIds,
    config.layers,
    layerLabels,
    accent,
    sceneCamera,
  ])
  // Retained climate data keeps its own labels and bins until the overlay swaps.
  const retainingClimate =
    displayedClimateLayers.length > 0 &&
    !sameLayerSet(
      new Set(displayedClimateLayers.map((l) => l.layer.id)),
      climateLayers.map((l) => l.layer.id),
    )
  const legendLayers = useMemo(
    () =>
      retainingClimate
        ? [...displayedClimateLayers, ...resolvedLayers.filter((l) => l.layer.format !== 'climate-grid')]
        : resolvedLayers,
    [retainingClimate, resolvedLayers, displayedClimateLayers],
  )

  // The layers panel only covers what the scene uses (plus anything the reader
  // toggled on themselves) — layers from other scenes would just be noise.
  // Building the legend from the listed set rather than the visible set keeps a
  // toggled-off layer's entries around (dimmed) so it can be toggled back on.
  const legendEntries = useMemo(() => {
    const sceneLayerIds = new Set(activeScene?.visibleLayerIds ?? [])
    const listedIds = new Set(
      legendLayers
        .map((resolved) => resolved.layer.id)
        .filter(
          (id) =>
            sceneLayerIds.has(id) || visibleLayerIds.has(id) || displayedClimateLayers.some((l) => l.layer.id === id),
        ),
    )
    return buildLegend(retainingClimate ? undefined : activeScene, legendLayers, listedIds, accent)
  }, [accent, activeScene, legendLayers, visibleLayerIds, displayedClimateLayers, retainingClimate])

  // The layers the panel lists: the scene's own, anything the reader turned on,
  // and a climate layer still drawn while the next one loads.
  const listedLegendLayers = legendLayers.filter(
    (resolved) =>
      activeScene?.visibleLayerIds.includes(resolved.layer.id) ||
      visibleLayerIds.has(resolved.layer.id) ||
      (retainingClimate && resolved.layer.format === 'climate-grid'),
  )

  const activePlaces = useMemo(() => {
    return storyPlaces(config.places, activeScene?.placeIds)
  }, [activeScene, config.places])

  // Opening on the first scene's camera means no post-load jump when the story starts.
  const initialCamera = scenes[0]?.camera ?? { center: config.map.center, zoom: config.map.zoom }

  const mapStyles = useMemo(() => {
    if (config.map.basemap === 'light') return { light: MAP_STYLES.light, dark: MAP_STYLES.light }
    if (config.map.basemap === 'dark') return { light: MAP_STYLES.dark, dark: MAP_STYLES.dark }
    return MAP_STYLES
  }, [config.map.basemap])

  const sceneOverridden =
    mapActionActive || (activeScene ? !sameLayerSet(visibleLayerIds, activeScene.visibleLayerIds) : false)

  const applyScene = useCallback(
    (index: number, { force = false } = {}) => {
      const scene = scenes[index]
      if (!scene) return
      // Scroll events re-derive the scene every frame; re-applying the active
      // one would restart the camera ease and stomp manual layer toggles.
      if (!force && index === activeSceneIndexRef.current) return
      if (index !== activeSceneIndexRef.current) setReadDirection(index > activeSceneIndexRef.current ? 1 : -1)
      activeSceneIndexRef.current = index
      selectScene(index, true)
      actionCameraRef.current = undefined
      setMapActionActive(false)
      setSelectedFeature(null)

      const map = mapRef.current
      const camera = sceneCamera(map, index)
      if (!map || !camera) return
      allowZoomFloor(map, camera.zoom)
      const center = map.getCenter()
      if (
        !map.isMoving() &&
        sameStoryCamera(
          {
            center: [center.lng, center.lat],
            zoom: map.getZoom(),
            bearing: map.getBearing(),
            pitch: map.getPitch(),
          },
          camera,
        )
      )
        return
      const { sceneTransition, sceneTransitionMs } = storyMotion(options, false)
      if (prefersReducedMotion() || sceneTransition === 'jump') map.jumpTo(camera)
      else if (sceneTransition === 'fly') map.flyTo({ ...camera, duration: sceneTransitionMs })
      else map.easeTo({ ...camera, duration: sceneTransitionMs })
    },
    [options, sceneCamera, scenes, selectScene],
  )

  // Scrolls only the narrative container. scrollIntoView would also scroll
  // every scrollable ancestor, which on mobile drags the page itself while the
  // sheet is collapsed and wrecks the fixed map layout.
  const scrollCardToReadingLine = useCallback(
    (index: number, behavior: ScrollBehavior) => {
      const root = scrollRef.current
      const card = cardRefs.current[index]
      if (!root || !card) return
      const rootRect = root.getBoundingClientRect()
      const cardRect = card.getBoundingClientRect()
      // Put the card midpoint on the same reading line used by pickIndex.
      // Centering in the pane puts short cards below that line and can cause a
      // completed button-driven scroll to select the preceding chapter.
      const top =
        cardRect.top -
        rootRect.top +
        root.scrollTop +
        (options.layout === 'sidecar'
          ? -root.clientHeight * 0.1
          : cardRect.height / 2 - root.clientHeight * READING_LINE_FRACTION)
      root.scrollTo({ top: Math.max(0, top), behavior })
    },
    [options.layout],
  )

  const applyMapAction = useCallback(
    (action: NonNullable<ProjectSceneDef['mapActions']>[number]) => {
      setVisibleLayers(action.visibleLayerIds.filter((id) => config.layers.some((layer) => layer.id === id)))
      setSelectedFeature(null)
      setMapActionActive(true)
      if (!action.camera) return
      actionCameraRef.current = action.camera
      const map = mapRef.current
      const camera = sceneCamera(map, activeSceneIndexRef.current)
      if (!map || !camera) return
      allowZoomFloor(map, camera.zoom)
      const { sceneTransition, sceneTransitionMs } = storyMotion(options, true)
      if (prefersReducedMotion() || sceneTransition === 'jump') map.jumpTo(camera)
      else map.easeTo({ ...camera, duration: sceneTransitionMs })
    },
    [config.layers, sceneCamera, options, setVisibleLayers],
  )

  // Scroll position drives the active scene: the card under the reading line
  // wins. A single trigger line keeps the mapping deterministic for cards of
  // any height — intersection-ratio thresholds can never fire for cards taller
  // than the observed band, and flip-flop at card boundaries.
  useEffect(() => {
    if (presentation.paged) return
    const root = scrollRef.current
    if (!root) return
    let frame = 0
    let settleTimer = 0

    const pickIndex = () => {
      const rootRect = root.getBoundingClientRect()
      return readingChapter(
        cardRefs.current.map((card) => card?.getBoundingClientRect()),
        rootRect.top,
        rootRect.height,
      )
    }

    const pickAndApply = () => {
      frame = 0
      if (performance.now() < programmaticScrollUntilRef.current) return
      // The reader is driving; any pending stepper target is obsolete.
      pendingSceneRef.current = null
      const index = pickIndex()
      if (index >= 0) applyScene(index)
    }

    const settle = () => {
      const target = pendingSceneRef.current
      if (target == null) {
        programmaticScrollUntilRef.current = 0
        pickAndApply()
        return
      }
      // A stepper scroll can be cut short (another click, a busy main
      // thread); converge on the clicked scene rather than re-deriving from
      // wherever the aborted scroll happened to stop.
      if (pickIndex() !== target) {
        programmaticScrollUntilRef.current = performance.now() + PROGRAMMATIC_SCROLL_MS
        scrollCardToReadingLine(target, 'auto')
        return
      }
      pendingSceneRef.current = null
      programmaticScrollUntilRef.current = 0
    }

    const handleScroll = () => {
      const now = performance.now()
      if (now < programmaticScrollUntilRef.current) {
        // A stepper-driven smooth scroll sweeps past intermediate cards.
        // Honouring those would drag the story back and fight rapid clicks,
        // so keep muting until events stop, then confirm the landing card.
        programmaticScrollUntilRef.current = now + SCROLL_SETTLE_MS
        window.clearTimeout(settleTimer)
        settleTimer = window.setTimeout(settle, SCROLL_SETTLE_MS + 20)
        return
      }
      if (!frame) frame = requestAnimationFrame(pickAndApply)
    }

    root.addEventListener('scroll', handleScroll, { passive: true })
    return () => {
      root.removeEventListener('scroll', handleScroll)
      if (frame) cancelAnimationFrame(frame)
      window.clearTimeout(settleTimer)
    }
  }, [applyScene, scrollCardToReadingLine, presentation.paged, scenes])

  const goToScene = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(scenes.length - 1, index))
      const smooth = !prefersReducedMotion()
      pendingSceneRef.current = clamped
      programmaticScrollUntilRef.current = performance.now() + PROGRAMMATIC_SCROLL_MS
      applyScene(clamped, { force: true })
      scrollCardToReadingLine(clamped, smooth ? 'smooth' : 'auto')
    },
    [applyScene, scenes.length, scrollCardToReadingLine],
  )

  // Reading links survive scrolling and a reload. A locale change only realigns
  // the text. Reapplying the scene would discard zoom, layer choices and selection.
  const [start] = useState(() => {
    const { scene } = readStoryLocation(location.search)
    return scene ? source.scenes.findIndex((item) => item.id === scene) : -1
  })
  const trackChapter = options.sectionUrl || !!source.translations || start >= 0
  const restored = useRef(start <= 0)
  const align = useCallback(
    (index: number) => {
      pendingSceneRef.current = index
      programmaticScrollUntilRef.current = performance.now() + PROGRAMMATIC_SCROLL_MS
      scrollCardToReadingLine(index, 'auto')
    },
    [scrollCardToReadingLine],
  )
  useLayoutEffect(() => {
    if (restored.current) return
    // The sidecar needs its final viewport and card measurements before scrolling.
    const frame = requestAnimationFrame(() => {
      restored.current = true
      applyScene(start)
      align(start)
    })
    return () => cancelAnimationFrame(frame)
  }, [start, applyScene, align])
  const previousLocale = useRef(locale)
  useLayoutEffect(() => {
    if (previousLocale.current !== locale) align(activeSceneIndexRef.current)
    previousLocale.current = locale
  }, [align, locale])
  useLayoutEffect(() => {
    const root = scrollRef.current
    if (!root || options.layout !== 'sidecar' || !trackChapter) return
    let width = root.clientWidth
    const resize = new ResizeObserver(() => {
      if (width === root.clientWidth) return
      width = root.clientWidth
      if (restored.current && width > 0) align(activeSceneIndexRef.current)
    })
    resize.observe(root)
    return () => resize.disconnect()
  }, [align, options.layout, trackChapter])
  useEffect(() => {
    if (!restored.current || !trackChapter || !activeScene?.id || activeSceneIndexRef.current !== activeSceneIndex)
      return
    const url = new URL(location.href)
    url.searchParams.set('scene', activeScene.id)
    if (source.translations) url.searchParams.set('lang', locale)
    if (url.href !== location.href) history.replaceState(history.state, '', url)
  }, [locale, activeSceneIndex, activeScene?.id, trackChapter, source.translations])

  // Step from the ref, not render state: two quick clicks can both fire
  // before the re-render from the first one commits.
  const stepScene = useCallback((direction: number) => goToScene(activeSceneIndexRef.current + direction), [goToScene])

  const toggleLayer = useCallback((layerId: string) => setLayerVisibility(layerId, 'toggle'), [setLayerVisibility])

  useStoryMapWebMCP({
    project,
    activeSceneIndex,
    visibleLayerIds,
    goToScene,
    setLayerVisibility,
  })

  const mapCanvas = (
    <StoryComparison
      enabled={Boolean(activeScene?.comparison)}
      primaryMapRef={mapRef}
      resolvedLayers={resolvedLayers.filter(
        (resolved) =>
          visibleLayerIds.has(resolved.layer.id) && activeScene?.comparison?.rightLayerIds.includes(resolved.layer.id),
      )}
      sources={sources}
      styles={mapStyles}
      labels={{ left: activeScene?.comparison?.leftLabel ?? '', right: activeScene?.comparison?.rightLabel ?? '' }}
    >
      <Map
        ref={attachMap}
        // Localized stories already announce each pending source in the active language.
        showLoadingOverlay={!source.defaultLocale}
        className="h-full w-full"
        center={initialCamera.center}
        zoom={initialCamera.zoom}
        minZoom={config.map.minZoom}
        maxZoom={config.map.maxZoom}
        styles={mapStyles}
        // A story steers the camera from its scenes; the status bar and camera keys would fight it.
        essentials={
          options.mapControls === 'hidden'
            ? false
            : {
                statusBar: false,
                cameraKeys: false,
                contextMenu: false,
                toolsHidden: !!activeScene?.comparison || (options.layout === 'scrolly' && isMobile && !exploringMap),
              }
        }
        // 'hidden' removes the zoom/compass controls. Scrolly keeps them on
        // desktop only, where the story layer lets the pointer through to the
        // map; on a phone the card lane covers the map and they would be dead
        // chrome over the story.
        controls={
          presentation.hideControls ? null : options.layout === 'scrolly' ? (
            <MapControls
              position="top-right"
              showZoom
              showCompass
              className={cn(!exploringMap && 'max-md:hidden')}
              mobilePosition="bottom-right"
            />
          ) : undefined
        }
      >
        {hasClimate && (
          <Suspense fallback={null}>
            <StoryClimateLayers
              layers={climateLayers}
              storyLayers={config.layers}
              retry={climateRetry}
              onStatus={setClimateStatus}
              onSelect={setSelectedFeature}
              onDisplay={displayClimate}
              readAhead={readAhead}
            />
          </Suspense>
        )}
        {resolvedLayers
          .filter(
            (resolved) =>
              visibleLayerIds.has(resolved.layer.id) &&
              resolved.layer.format !== 'climate-grid' &&
              (!activeScene?.comparison || activeScene.comparison.leftLayerIds.includes(resolved.layer.id)),
          )
          .map((resolved) => {
            const sourceKey = JSON.stringify([storySourceKey(resolved.layer), resolved.layer.idProperty])
            const uniqueSource =
              visibleLayers.filter((layer) => storySourceKey(layer) === storySourceKey(resolved.layer)).length === 1
            const renderKey = uniqueSource ? sourceKey : resolved.layer.id
            const source = sources.get(storySourceKey(resolved.layer))
            if (resolved.layer.format !== 'pmtiles' && source?.status !== 'ready' && source?.status !== 'tiles')
              return null
            const layerData = source?.status === 'ready' ? source.data : resolved.layer.data
            const selectFeature = (id: string, _event: unknown, properties: Record<string, unknown>) =>
              setSelectedFeature({
                layerId: resolved.layer.id,
                properties,
                id,
                title: String(properties[resolved.layer.selectionTitleProperty ?? resolved.layer.labelProperty] ?? id),
                layerLabel: resolved.label,
                detail: resolved.layer.selectionDetailProperty
                  ? String(properties[resolved.layer.selectionDetailProperty] ?? '') || undefined
                  : undefined,
              })
            const hoverHtml = (properties: Record<string, unknown>) =>
              `<div class="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground shadow-md">
              <div class="font-semibold">${escapeHtml(properties[resolved.layer.labelProperty])}</div>
              <div class="mt-0.5 text-muted-foreground">${escapeHtml(resolved.label)}</div>
            </div>`

            if (resolved.layer.geometry === 'point') {
              return (
                <MapCircleLayer
                  layerOrder={config.layers.findIndex((layer) => layer.id === resolved.layer.id)}
                  key={renderKey}
                  sourceKey={JSON.stringify([storySourceKey(resolved.layer), resolved.layer.idProperty])}
                  data={source?.status === 'tiles' ? source.tiles : layerData}
                  idProperty={resolved.layer.idProperty}
                  color={resolved.fillColor}
                  opacity={resolved.fillOpacity}
                  radius={resolved.layer.circleRadius ?? 5.5}
                  strokeColor={resolved.lineColor}
                  strokeWidth={resolved.lineWidth}
                  visible={visibleLayerIds.has(resolved.layer.id)}
                  filter={resolved.filter as never}
                  selectedId={selectedFeature?.layerId === resolved.layer.id ? selectedFeature.id : null}
                  onFeatureClick={activeScene?.comparison ? undefined : selectFeature}
                  hoverHtml={activeScene?.comparison ? undefined : hoverHtml}
                />
              )
            }

            if (resolved.layer.format === 'pmtiles' && resolved.layer.sourceLayer) {
              return (
                <MapPmtilesFillLayer
                  layerOrder={config.layers.findIndex((layer) => layer.id === resolved.layer.id)}
                  key={resolved.layer.id}
                  url={resolved.layer.data}
                  sourceLayer={resolved.layer.sourceLayer}
                  idProperty={resolved.layer.idProperty}
                  fillColor={resolved.fillColor}
                  fillOpacity={resolved.fillOpacity}
                  lineColor={resolved.lineColor}
                  lineOpacity={resolved.lineOpacity}
                  lineWidth={resolved.lineWidth}
                  visible={visibleLayerIds.has(resolved.layer.id)}
                  filter={resolved.filter}
                  selectedId={selectedFeature?.layerId === resolved.layer.id ? selectedFeature.id : null}
                  onFeatureClick={activeScene?.comparison ? undefined : selectFeature}
                  hoverHtml={activeScene?.comparison ? undefined : hoverHtml}
                />
              )
            }

            return (
              <MapFillLayer
                layerOrder={config.layers.findIndex((layer) => layer.id === resolved.layer.id)}
                key={renderKey}
                sourceKey={sourceKey}
                data={layerData}
                idProperty={resolved.layer.idProperty}
                fillColor={resolved.fillColor}
                fillOpacity={resolved.fillOpacity}
                lineColor={resolved.lineColor}
                lineOpacity={resolved.lineOpacity}
                lineWidth={resolved.lineWidth}
                visible={visibleLayerIds.has(resolved.layer.id)}
                filter={resolved.filter as never}
                fadeMs={LAYER_FADE_MS}
                selectedId={selectedFeature?.layerId === resolved.layer.id ? selectedFeature.id : null}
                onFeatureClick={activeScene?.comparison ? undefined : selectFeature}
                hoverHtml={activeScene?.comparison ? undefined : hoverHtml}
              />
            )
          })}

        {activePlaces.map((place) => (
          <MapMarker key={place.id} longitude={place.coordinates[0]} latitude={place.coordinates[1]} anchor="bottom">
            <MarkerContent>
              <div className="flex flex-col items-center">
                <div
                  className="whitespace-nowrap rounded-md bg-foreground px-2 py-1 font-semibold text-background shadow-lg"
                  style={{ marginBottom: storyPin.gap, fontSize: storyPin.labelSize, lineHeight: '16px' }}
                >
                  {place.label}
                </div>
                <div
                  className="rounded-full border-white shadow-lg"
                  style={{
                    width: storyPin.diameter,
                    height: storyPin.diameter,
                    borderWidth: storyPin.border,
                    backgroundColor: place.color ?? accent,
                  }}
                />
              </div>
            </MarkerContent>
            <MarkerPopup closeButton>
              <div className="w-52">
                <div className="text-sm font-semibold text-foreground">{place.label}</div>
                {place.note && <p className="mt-1 text-xs leading-5 text-muted-foreground">{place.note}</p>}
              </div>
            </MarkerPopup>
          </MapMarker>
        ))}
      </Map>
    </StoryComparison>
  )

  const mapChrome = (
    <>
      <span hidden data-field-scene={activeScene?.id} />
      <StorySourceInfo project={project} source={source} publication={publication} />
      {climateLayers.length > 0 && climateStatus && (
        <div
          data-testid="climate-status"
          data-selection={climateStatus.selection}
          data-preloaded={Boolean(climateStatus.preloaded)}
          data-status={climateStatus.status}
          data-cells={climateStatus.cells}
          className={
            climateStatus.status === 'ready' || retainingClimate
              ? 'sr-only'
              : 'pointer-events-auto absolute left-3 top-28 z-20 max-w-[min(20rem,calc(100%-6rem))] rounded-lg border bg-background/95 p-3 text-xs shadow-md md:top-24'
          }
        >
          <p role={climateStatus.status === 'error' ? 'alert' : 'status'}>{climateStatus.message}</p>
          {climateStatus.status === 'error' && (
            <Button
              variant="outline"
              size="field"
              touchSize="lg"
              className="mt-2"
              onClick={() => setClimateRetry((value) => value + 1)}
            >
              Retry climate layers
            </Button>
          )}
        </div>
      )}
      {(pendingLayers.length > 0 || failedLayers.length > 0) && (
        <div className="pointer-events-auto absolute left-3 top-28 z-20 max-w-[min(20rem,calc(100%-6rem))] rounded-lg border bg-background/95 p-3 text-xs shadow-md md:top-24">
          {pendingLayers.length > 0 && (
            <p role="status">
              {m.loading} {pendingLayers.map((layer) => layerLabels[layer.id] ?? layer.id).join(', ')}…
            </p>
          )}
          {failedLayers.length > 0 && (
            <div role="alert">
              <p>
                {m.failed} {failedLayers.map((layer) => layerLabels[layer.id] ?? layer.id).join(', ')}.
              </p>
              <Button variant="outline" size="field" touchSize="lg" className="mt-2" onClick={retrySources}>
                {m.retry}
              </Button>
            </div>
          )}
        </div>
      )}
      {selectedFeature && (
        <div
          className={cn(
            'pointer-events-none absolute inset-x-3 top-16 z-20 flex justify-center',
            options.layout !== 'sidecar' && 'md:top-3',
          )}
        >
          <MapPopupCard
            className="pointer-events-auto max-h-[min(60vh,32rem)] w-full max-w-md rounded-lg border bg-background/95 px-3 py-2.5 shadow-lg backdrop-blur"
            title={selectedFeature.title}
            subtitle={selectedFeature.layerLabel}
            onClose={() => setSelectedFeature(null)}
            closeLabel={m.closeSelection}
          >
            {selectedFeature.detail && (
              <div className="max-h-[min(42vh,22rem)] overflow-y-auto whitespace-pre-line border-t pt-2 text-xs leading-5 text-muted-foreground">
                {selectedFeature.detail}
              </div>
            )}
          </MapPopupCard>
        </div>
      )}

      <MapLegendPanel
        title={m.layers}
        description={
          retainingClimate
            ? 'Updating map · previous climate layer shown'
            : geoJsonLayers.some((layer) => sources.get(storySourceKey(layer))?.status === 'tiles')
              ? observationZoomHint
              : undefined
        }
        icon={<Layers className="h-3.5 w-3.5" />}
        // The scrolly/slides layouts hang the chrome in a pointer-events-none
        // overlay, so the panel re-enables its own pointer events. In slides
        // mode the phone-sized map pane keeps its zoom controls bottom-right,
        // so the legend moves to the opposite corner there.
        className={cn(
          'story-map-legend pointer-events-auto',
          (options.layout === 'slides' || options.layout === 'sidecar') &&
            'flex max-h-[calc(100%-8rem)] flex-col max-md:left-3 max-md:right-auto md:max-h-[calc(100%-4rem)] [&>div:first-child]:shrink-0',
          // Scrolly's card lane spans a phone's full width, so the bottom
          // corners are card territory; the legend takes the top corner the
          // cards never reach, clear of the floating mobile toolbar.
          options.layout === 'scrolly' && 'max-md:bottom-auto max-md:top-16',
        )}
        collapsible
        width="fit"
        // 'auto' collapses on mobile, where the expanded panel would cover
        // most of a phone-sized map.
        defaultCollapsed={presentation.legend}
        contentClassName={cn(
          'space-y-3',
          (options.layout === 'slides' || options.layout === 'sidecar') && 'min-h-0 overflow-y-auto',
        )}
        actions={
          sceneOverridden ? (
            <button
              type="button"
              onClick={() => applyScene(activeSceneIndex, { force: true })}
              className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <RotateCcw className="h-3 w-3" />
              {m.resetShort}
            </button>
          ) : null
        }
      >
        {/* One row pitch for every row, single layer or category, with a small gap between layers. */}
        <div className="space-y-1">
          {listedLegendLayers.map((resolved) => {
            const entries = legendEntries.filter((entry) => entry.layerId === resolved.layer.id)
            const group = projectLayerSection(resolved, entries)
            const shape = layerSymbol(resolved)
            const swatchShape = shape === 'line' ? 'line' : shape === 'point' ? 'circle' : 'square'
            const active =
              visibleLayerIds.has(resolved.layer.id) || (retainingClimate && resolved.layer.format === 'climate-grid')
            const locked = retainingClimate && resolved.layer.format === 'climate-grid'
            if (!group.title) {
              return (
                <LegendItem
                  key={resolved.layer.id}
                  color={group.entries[0].color}
                  swatch={!entries.length ? categorySwatch(resolved.category?.colors) : undefined}
                  label={resolved.label}
                  swatchShape={swatchShape}
                  active={active}
                  disabled={locked}
                  onClick={() => toggleLayer(resolved.layer.id)}
                  className={cn(LEGEND_ROW, active && LEGEND_ROW_ACTIVE)}
                />
              )
            }
            return (
              <div key={resolved.layer.id} className="border-t border-border pt-2 first:border-t-0 first:pt-0">
                <button
                  type="button"
                  aria-pressed={active}
                  disabled={locked}
                  onClick={() => toggleLayer(resolved.layer.id)}
                  className={cn(
                    'flex w-full items-center rounded px-1 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    LEGEND_ROW,
                    active ? LEGEND_ROW_ACTIVE : 'text-muted-foreground line-through',
                  )}
                >
                  <span>{group.title}</span>
                </button>
                <MapLegendSection columns={1} scroll={legendEntries.length > 12}>
                  {entries.map((entry) => (
                    <LegendItem
                      key={entry.key}
                      color={entry.color}
                      label={entry.label}
                      swatchShape={swatchShape}
                      active={active}
                      className="min-h-6 px-1 text-xs text-muted-foreground"
                    />
                  ))}
                </MapLegendSection>
              </div>
            )
          })}
          {listedLegendLayers.some((resolved) => visibleLayerIds.has(resolved.layer.id)) &&
            legendEntries
              .filter((entry) => !entry.layerId)
              .map((entry) => (
                <LegendItem
                  key={entry.key}
                  color={entry.color}
                  label={entry.label}
                  swatchShape="circle"
                  className="min-h-6 px-1 text-xs text-muted-foreground"
                />
              ))}
        </div>
      </MapLegendPanel>
    </>
  )

  if (options.layout === 'sidecar') {
    return (
      <SidecarStory
        languageControl={languageControl}
        project={project}
        scenes={scenes}
        activeSceneIndex={activeSceneIndex}
        accent={accent}
        options={options}
        onBack={onBack}
        onSelectScene={goToScene}
        onStepScene={stepScene}
        scrollRef={scrollRef}
        cardRefs={cardRefs}
        exploringMap={exploringMap}
        onExploreMap={setExploringMap}
        onMapAction={applyMapAction}
        chrome={mapChrome}
      >
        {mapCanvas}
      </SidecarStory>
    )
  }

  if (options.layout === 'scrolly') {
    return (
      <ScrollyStory
        exploringMap={isMobile && exploringMap}
        onExploreMap={setExploringMap}
        project={project}
        scenes={scenes}
        activeSceneIndex={activeSceneIndex}
        accent={accent}
        onBack={onBack}
        onSelectScene={goToScene}
        onStepScene={stepScene}
        scrollRef={scrollRef}
        cardRefs={cardRefs}
        chrome={mapChrome}
      >
        {mapCanvas}
      </ScrollyStory>
    )
  }

  if (options.layout === 'slides') {
    return (
      <SlidesStory
        project={project}
        scenes={scenes}
        activeSceneIndex={activeSceneIndex}
        accent={accent}
        swipeHint={presentation.hint}
        onBack={onBack}
        onStepScene={stepScene}
        onSelectScene={goToScene}
        chrome={mapChrome}
      >
        {mapCanvas}
      </SlidesStory>
    )
  }

  return (
    <MapSectionLayout
      sidebar={
        <StoryNarrative
          project={project}
          scenes={scenes}
          activeSceneIndex={activeSceneIndex}
          accent={accent}
          scrollRef={scrollRef}
          cardRefs={cardRefs}
          onBack={onBack}
          onSelectScene={goToScene}
          onStepScene={stepScene}
        />
      }
      desktopSidebarWidth={sidebarWidth}
      onDesktopSidebarWidthChange={setSidebarWidth}
      mobileInitialSheetState={presentation.panel}
      showMobileSheetChevron={!presentation.ticker}
      mobileCollapsedVisibleHeight={presentation.excerpt ? 128 : 68}
      showMobilePeek
      mobilePeek={
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-1.5">
            <div className="min-w-0 flex-1 text-left">
              {presentation.ticker ? (
                <TickerText
                  key={activeSceneIndex}
                  text={activeScene?.title ?? project.title}
                  className="text-xs font-semibold text-foreground"
                />
              ) : (
                <div className="truncate text-xs font-semibold text-foreground">
                  {activeScene?.title ?? project.title}
                </div>
              )}
              <div className="truncate text-xs text-muted-foreground">
                {activeSceneIndex + 1}/{scenes.length} · {activeScene?.focus ?? project.region}
              </div>
            </div>
            {/* stopPropagation keeps taps from starting a sheet drag or toggle. */}
            <SceneStepButton
              direction={-1}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation()
                stepScene(-1)
              }}
              disabled={activeSceneIndex === 0}
              className="size-8 rounded-full border border-border"
            />
            <SceneStepButton
              direction={1}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation()
                stepScene(1)
              }}
              disabled={activeSceneIndex >= scenes.length - 1}
              className="size-8 rounded-full border border-border"
            />
          </div>
          {presentation.excerpt && activeScene?.text && (
            <p className="mt-1.5 line-clamp-3 text-xs leading-5 text-muted-foreground">{activeScene.text}</p>
          )}
        </div>
      }
    >
      {mapCanvas}
      {mapChrome}
    </MapSectionLayout>
  )
}

/** Host chrome and viewport presentation for the extracted alternate story layouts. */
/**
 * Every layer row in the story legend, single or grouped, is the same size: the layers shown are bold,
 * the ones turned off are muted and struck through. Category entries under a group are muted, their swatches in line with every other row.
 */
const LEGEND_ROW = 'min-h-6 py-0.5 text-xs touch:min-h-11'

/**
 * A categorized layer listed without its categories (a scene legend that keys it
 * elsewhere) shows a split dot of its first colours rather than its fallback fill,
 * which may be drawn nowhere on the map.
 */
function categorySwatch(colors: Record<string, string> | undefined) {
  const palette = [...new Set(Object.values(colors ?? {}))].slice(0, 4)
  if (palette.length < 2) return undefined
  const step = 100 / palette.length
  const stops = palette.map((color, index) => `${color} ${index * step}% ${(index + 1) * step}%`).join(', ')
  return <span className="h-2.5 w-2.5 rounded-full" style={{ background: `conic-gradient(${stops})` }} />
}
const LEGEND_ROW_ACTIVE = 'font-semibold text-foreground'

type ReaderProps = { project: ProjectPackage; config: ProjectStoryWorkspaceDef; onBack: () => void }
const preferenceKey = 'story-language'

function requestedLanguage() {
  const explicit = readStoryLocation(location.search).lang
  if (explicit) return explicit
  try {
    return localStorage.getItem(preferenceKey) || navigator.language
  } catch {
    return navigator.language
  }
}

export function ProjectStoryMap(props: ReaderProps) {
  const [preferred, setPreferred] = useState(requestedLanguage)
  const locale = storyLocale(props.project, preferred)
  const choose = (value: string) => {
    setPreferred(value)
    try {
      localStorage.setItem(preferenceKey, value)
    } catch {
      /* URL still records this choice. */
    }
  }
  return (
    <StoryLanguageProvider locale={locale}>
      <StoryReader key={props.project.slug} {...props} choose={choose} />
    </StoryLanguageProvider>
  )
}

function StoryReader({ project: source, config, choose, onBack }: ReaderProps & { choose: (locale: string) => void }) {
  const { locale, dir, messages } = useStoryLanguage()
  const project = useMemo(() => localizeStory(source, locale), [source, locale])
  const languages = [source.defaultLocale ?? 'en', ...Object.keys(source.translations ?? {})]
  const control = languages.length > 1 && (
    <StyledSelect
      aria-label={messages.language}
      className="h-9 w-auto shrink-0 rounded-md border bg-background px-2 text-xs text-foreground"
      value={locale}
      onValueChange={choose}
    >
      {languages.map((tag) => (
        <option key={tag} lang={tag} value={tag}>
          {new Intl.DisplayNames(tag, { type: 'language' }).of(tag) ?? tag}
        </option>
      ))}
    </StyledSelect>
  )
  useEffect(() => {
    const root = document.documentElement
    const previous = [root.lang, root.dir]
    root.lang = locale
    root.dir = dir
    return () => {
      ;[root.lang, root.dir] = previous
    }
  }, [dir, locale])
  const props = {
    source,
    project,
    onBack,
    config: project.workspace?.type === 'story-map' ? project.workspace : config,
    languageControl: control,
  }
  return (
    <>
      {config.options.layout !== 'sidecar' && control && (
        <div lang={locale} dir={dir} className="absolute top-3 left-1/2 z-30 -translate-x-1/2">
          {control}
        </div>
      )}
      <StoryLayout {...props} />
    </>
  )
}

function StoryLayout(props: {
  source: ProjectPackage
  languageControl: React.ReactNode
  project: ProjectPackage
  config: ProjectStoryWorkspaceDef
  onBack: () => void
}) {
  const { resolvedTheme } = useTheme()
  if (props.config.options.layout === 'panel') return <StoryMapRuntime {...props} />
  return (
    <WorkspaceProvider
      theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
      eventTarget={typeof window === 'undefined' ? undefined : window}
      placement="viewport"
      responsive="viewport"
      toolbar={
        typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('[data-map-mobile-toolbar="true"]')
      }
      onDialogOpenChange={(hidden) =>
        window.dispatchEvent(new CustomEvent('pgmaps:mobile-toolbar-visibility', { detail: { hidden } }))
      }
    >
      <StoryMapRuntime {...props} />
    </WorkspaceProvider>
  )
}
