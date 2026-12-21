import { storyMotion } from '@/lib/mapApps/storyNavigation'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { type ReactNode, useCallback, useEffectEvent, useEffect, useMemo, useState, useRef } from 'react'
import { useWindowDimensions } from 'react-native'
import { sceneSize } from './sceneSize'
import { layerKey } from './legend'
import { StoryLegend } from './StoryLegend'
import { sceneLayers, sceneCamera } from '@/lib/mapApps/projectScene'
import { Swatch } from '../maps/Legend'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import type { MapCamera } from '@/lib/mapApps/links'
import type { View } from '../offline/area'
import { archiveDocument } from '../offline/storyMedia'
import type { ToolProps } from '../tools/registry'
import { ProjectViewer } from './ProjectViewer'
import { useLiveAction } from '../components/useLiveAction'
import { recordAction } from './explorerData'
import { RESEARCH_BOUNDARY } from '@/maps/project-explorer/adapters/researchMap'
import { useSheetSearch } from '../components/native/Sheet'
import { ProjectFeatures } from './ProjectFeatures'
import { useAreaFrame } from './useAreaFrame'
import { areaDrill } from './areaData'
import { MediaPanel } from './MediaPanel'
import { ModelEditor } from './ModelEditor'
import { visibleRankings } from '@/maps/scorebuilder/lib/visibleRankings'
import { computeScores } from './model'
import { airTermVisible, foodTermVisible } from './indexPoints'
import { useProjectStudy } from './useProjectStudy'
import { portalFrame, projectArea, projectFrame } from './projectFrame'
import { initialPortalOpacity } from '@/lib/mapApps/projectPortal'
import { PortalStack } from './PortalStack'
import { climateSummary } from './climate'
import { comparisonViewport, fitsBuildingQuery, followBuildings } from './arcgis'
import { storyLinks, storyPair, type SceneAction } from './reading'
import {
  BC_ENVIRO_SCREEN_MAP_OPTION_GROUPS,
  BC_ENVIRO_SCREEN_DEFAULT_COLOR_BINS,
  BC_ENVIRO_SCREEN_MAX_COLOR_BINS,
  BC_ENVIRO_SCREEN_MIN_COLOR_BINS,
} from '@/maps/scorebuilder/lib/bcEnviroScreenMapView'
import {
  archiveComparison,
  type ComparisonCapture,
  archiveMap,
  archivePresentation,
  archiveViews,
  excludedLayers,
  offlineLayerSummary,
  offlineMapSummary,
  type StoredMap,
} from './archive'
import { Keep, Menu } from '../tools/controls'
import { SeriesChart } from '../widgets/SeriesChart'
import { selectedScene, comparisonViews, chapterViews, type Book } from './book'
import { SceneSources, type Frame } from './sources'
import { reader, withBase } from '../maps/source'
import { observationZoomHint } from '@/lib/mapApps/observationTiles'

/** A chapter's choices can change while scrolling an editorial story. A
 * SwiftUI single-selection menu may still be open for the previous chapter. */
function StoryViews({
  choices,
  selected,
  choose,
}: {
  choices: ReturnType<typeof chapterViews>
  selected: number
  choose: (index: number) => void
}) {
  const [expanded, expand] = useState(false)
  const current = choices[selected] ? selected : 0
  return (
    <>
      <ListItem
        testID="project-map-view"
        supportingText={choices[current].label}
        trailing={
          <RowIcon
            tone="muted"
            name={
              expanded ? { ios: 'chevron.up', android: 'expand_less' } : { ios: 'chevron.down', android: 'expand_more' }
            }
          />
        }
        onPress={() => expand(!expanded)}
      >
        Map view
      </ListItem>
      {expanded &&
        choices.map(({ label }, i) => (
          <ListItem
            key={i}
            testID={'project-map-view-' + i}
            trailing={i === current ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
            onPress={() => {
              expand(false)
              choose(i)
            }}
          >
            {label}
          </ListItem>
        ))}
    </>
  )
}

type Props = {
  initialStoryChoice?: number
  sceneActionRef: React.RefObject<SceneAction | undefined>
  category: string | null
  selectCategory: (next: string | null) => void
  suspended?: boolean
  compact: boolean
  book: Book
  host: ToolProps
  index: number
  go: (n: number) => void
  guide: Extract<import('../offline/toolSnapshots').ToolSnapshot, { kind: 'projects' }>
}
type Settings = {
  chapter: number
  solo?: boolean
  choice: number
  hidden: string[]
  filters?: Record<string, string>
  view?: View
  stack?: string[]
}
const variables = BC_ENVIRO_SCREEN_MAP_OPTION_GROUPS.flatMap((g) => g.options)
const binOptions = Array.from(
  { length: BC_ENVIRO_SCREEN_MAX_COLOR_BINS - BC_ENVIRO_SCREEN_MIN_COLOR_BINS + 1 },
  (_, i) => String(i + BC_ENVIRO_SCREEN_MIN_COLOR_BINS),
)
export function SaveProject({
  host,
  guide,
  copy,
  book,
  frame,
  comparing,
  capture,
  index,
  choice,
  paused,
}: Pick<Props, 'host' | 'guide'> & {
  copy?: StoredMap
  book?: Book
  frame?: Frame
  comparing?: boolean
  capture?: ComparisonCapture
  index?: number
  choice?: number
  paused?: string
}) {
  const story = !!guide.story.facts?.story
  const presentation = useMemo(() => (story && book ? archivePresentation(book) : undefined), [story, book])
  const document = useMemo(() => (story && book ? archiveDocument(book) : undefined), [story, book])
  const media = !!document?.assets.length
  const snapshot = { ...guide, presentation, document }
  const pair = useMemo(() => {
    if (!comparing || !capture || !book || index == null || choice == null) return
    const step = book.steps?.[index]?.findIndex((s) => s.type === 'text' && s.follow === choice && s.pair != null)
    return archiveComparison(
      index,
      book.scenes[index].title,
      choice,
      capture,
      step != null && step >= 0 ? step : undefined,
    )
  }, [comparing, capture, book, index, choice])
  const map = useMemo(() => {
    const scene = comparing ? pair?.map : copy && { ...copy, choice }
    return scene && story && book ? archiveViews(scene, book) : scene
  }, [copy, story, book, choice, comparing, pair])
  const excluded = pair?.excluded ?? (!map && frame ? excludedLayers(frame) : [])
  return (
    <Keep
      host={host}
      label={media ? 'Save story and media offline' : story ? 'Save story text offline' : 'Save project guide offline'}
      snapshot={snapshot}
    >
      {media && book ? (
        <ListItem
          testID="keep-project-text"
          leading={<RowIcon name={ROW_ICONS.update} />}
          onPress={() => host.keep({ ...snapshot, document: archiveDocument(book, false) })}
        >
          Save story text only
        </ListItem>
      ) : null}
      {map ? (
        <ListItem
          testID="keep-project-map"
          leading={<RowIcon name={ROW_ICONS.update} />}
          onPress={() => host.keep({ ...snapshot, map, comparisonBounds: capture?.bounds })}
        >
          {map.comparison ? 'Save both maps and story offline' : 'Save this map and guide offline'}
        </ListItem>
      ) : null}
      <FieldGroup.SectionFooter>
        <Text>
          {[
            media
              ? 'Includes all chapters and eligible media within the 40 MB limit. External links need a connection.'
              : story
                ? 'Story text includes all chapters. External links need a connection.'
                : 'Project maps are saved separately from the guide. Links need a connection.',
            comparing && !capture ? 'Both maps must finish loading before saving.' : '',
            comparing && capture && !map
              ? 'This comparison needs a connection. Choose one side under Map view to check what can be saved.'
              : '',
            map ? offlineMapSummary(map) + '\n' + offlineLayerSummary(map) : '',
            excluded.length ? 'Excluded · ' + excluded.join(', ') : '',
            paused ? 'Zoom in to include ' + paused + '.' : '',
          ]
            .filter(Boolean)
            .join('\n')}
        </Text>
      </FieldGroup.SectionFooter>
    </Keep>
  )
}

// Retain the active map, request and layer choices while the native reader
// switches between its article and the form containing the tools.
export function SceneControls({
  initialStoryChoice,
  children,
  suspended: external,
  compact,
  book: publishedBook,
  host,
  index,
  go,
  guide,
  sceneActionRef,
  category,
  selectCategory,
}: Props & { children: (controls: ReactNode, choice: number) => ReactNode }) {
  const story = !!guide.story.facts?.story
  const slug = guide.story.project!
  const { book, sourceModel, model, edits, setEdits, saved } = useProjectStudy(publishedBook, host.models?.[slug])
  const [includeSparse, setIncludeSparse] = useState(false)
  const [variable, selectVariable] = useState(0)
  const [bins, selectBins] = useState(BC_ENVIRO_SCREEN_DEFAULT_COLOR_BINS)
  const scores = useMemo(() => (model ? computeScores(model, edits) : undefined), [model, edits])
  const results = useMemo(() => scores && visibleRankings(scores, !includeSparse), [scores, includeSparse])
  const window = useWindowDimensions()
  const { width, height } = sceneSize(window, host.reader)
  const choices = useMemo(() => chapterViews(book, index), [book, index])
  const [viewerClosed, closeViewer] = useState(false)
  const [settings, set] = useState<Settings | undefined>(() =>
    story && initialStoryChoice != null && choices[initialStoryChoice]
      ? {
          chapter: index,
          choice: initialStoryChoice,
          hidden: book.hiddenByChapter?.[index] ?? book.initiallyHidden ?? [],
        }
      : host.datasets && book.explorer === 'census'
        ? { chapter: index, choice: 0, hidden: [], filters: { datasets: host.datasets } }
        : undefined,
  )
  // Leave an alternate story view behind when changing chapters. The next
  // visit starts at the authored view, even when neither chapter has a map.
  if (story && settings && settings.chapter !== index) set(undefined)
  const hidden = book.hiddenByChapter?.[index] ?? book.initiallyHidden
  const active = useMemo<Settings>(
    () => (settings?.chapter === index ? settings : { chapter: index, choice: 0, hidden: hidden ?? [] }),
    [settings, index, hidden],
  )
  const view = choices[active.choice] ?? choices[0]
  const portal = book.project?.portalMap
  const workspace = book.project?.workspace
  const areaWorkspace = workspace?.type === 'area-explorer' ? workspace : undefined
  const [parentArea, rememberArea] = useState<{ settings: Settings; camera?: MapCamera }>()
  const [shading, shade] = useState<number>(RESEARCH_BOUNDARY.opacity)
  const [opacity, adjustOpacity] = useState(() => initialPortalOpacity(portal))
  const ids = active.stack ?? view.ids
  const chooseView = useLiveAction((chapter: number, choice: number, follow?: boolean) => {
    if (follow && index === chapter && active.choice === choice && !active.solo) return
    if (!book.scenes[chapter] || !chapterViews(book, chapter)[choice]) return
    if (chapter !== index) go(chapter)
    set({ chapter, choice, solo: !follow, hidden: book.hiddenByChapter?.[chapter] ?? book.initiallyHidden ?? [] })
    if (!follow && host.reader?.mode === 'full') host.reader.choose('half')
  })
  useEffect(() => {
    sceneActionRef.current = chooseView
    return () => {
      sceneActionRef.current = undefined
    }
  }, [sceneActionRef, chooseView])
  const scene = useMemo(() => selectedScene(book, index, view, category), [book, index, view, category])
  const comparison = useMemo(() => comparisonViews(book, index, category), [book, index, category])
  const publish = host.reader?.showComparison
  const pair = story && publish && !active.solo ? storyPair(book, index, active.choice) : undefined
  const inline = pair == null ? undefined : comparison[pair]
  const [captured, setCapture] = useState<{ views: NonNullable<typeof inline>; pair: ComparisonCapture }>()
  const capture = useCallback(
    (pair?: ComparisonCapture) => {
      setCapture((old) => (inline && pair ? { views: inline, pair } : old?.views === inline ? undefined : old))
    },
    [inline],
  )
  const suspended = external || !!inline
  useEffect(() => {
    if (!publish || external || !inline) return
    publish({ kind: 'comparison', book, views: inline, capture })
    return () => publish(undefined)
  }, [publish, external, inline, book, capture])
  const sources = useMemo(() => new SceneSources(book, withBase), [book])
  function updateFilters(
    changes: Record<string, string> | ((filters: Record<string, string>) => Record<string, string>),
  ) {
    set((s) => {
      const current = s?.chapter === index ? s : active
      const filters = current.filters ?? {}
      return { ...current, filters: { ...filters, ...(typeof changes === 'function' ? changes(filters) : changes) } }
    })
  }
  // The search drawer belongs to the project sheet. Keep the native field
  // alive while the filtered map is repainted and cancel stale reads on a switch.
  const search = useSheetSearch('')
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const restoreSearch = useEffectEvent(() => search.set(active.filters?.query ?? ''))
  useEffect(() => {
    restoreSearch()
    return () => clearTimeout(pending.current)
  }, [search, index, active.choice])
  const searchChanged = useLiveAction((query: string) => {
    clearTimeout(pending.current)
    if (!query) updateFilters({ query })
    else pending.current = setTimeout(() => updateFilters({ query }), 200)
  })
  const resetFilters = useLiveAction(() => {
    clearTimeout(pending.current)
    const { drillLevel, drillName, drillValue } = active.filters ?? {}
    set({ ...active, filters: drillLevel ? { drillLevel, drillName, drillValue } : {} })
    search.set('')
  })
  const focusRecord = useLiveAction((id: string) => {
    updateFilters((filters) => recordAction(filters, book.explorer === 'pins' ? 'preview' : 'focus', id))
    host.reader?.choose('half')
  })
  const [retry, again] = useState(0)
  const [last, finish] = useState<{ title: string; frame: Frame; settings: Settings }>()
  const { showProject, preview } = host
  const single =
    active.solo &&
    !!book.comparison?.[index]?.some((pair) => pair.includes(active.choice)) &&
    !!book.workspace.layers.find((layer) => layer.webMap && view.ids.includes(layer.id))
  const authored = useMemo(() => {
    const camera = sceneCamera(book, scene, view, width, height)
    return single && camera ? comparisonViewport(camera, window.width, window.height).camera : camera
  }, [book, scene, view, width, height, single, window.width, window.height])
  const target = host.reader?.area ?? authored
  const foodVisible = !book.model || foodTermVisible(book.model, edits)
  const airVisible = !model || airTermVisible(model, edits)
  const visible = useMemo(
    () =>
      sceneLayers(book, scene, ids).filter(
        (l) => (foodVisible || l.layer.id !== 'food-facilities') && (airVisible || l.layer.id !== 'air-monitors'),
      ),
    [book, scene, ids, foodVisible, airVisible],
  )
  const styles = useMemo(() => visible.filter((s) => !active.hidden.includes(s.layer.id)), [visible, active])
  // Keep errors and progress tied to the requested layers while the map
  // retains the last complete frame. Discard stale warnings on a new request.
  const request = useMemo(
    () => ({ styles, edits, bins, results, variable, retry, suspended }),
    [styles, edits, bins, results, variable, retry, suspended],
  )
  const [response, settle] = useState<{ request: typeof request; error?: string }>()
  const report = useCallback((error?: string) => settle({ request, error }), [request])
  const error = response?.request === request ? response.error : undefined
  const updatingGrid = !!last && response?.request !== request && styles.some((s) => s.layer.id === 'mobility-grid')
  const arc = styles.find((s) => s.layer.webMap)?.layer.id
  const arcLayers = arc ? last?.frame.layers.filter((l) => l.style.layer.id === arc) : undefined
  // Pure raster maps stream through MapLibre without feature queries.
  const watchArc = !!arc && (!arcLayers?.length || arcLayers.some((s) => s.source))
  const tooWide = !!(watchArc && active.view && !fitsBuildingQuery(active.view.bounds))
  const climate = styles.find((s) => s.layer.climate)
  const zoomGate = climate?.layer.climate?.minZoom
  const { observeProjectPan } = host
  const setArea = useLiveAction((view: View) => set({ ...active, view }))
  // Only gestures move the read window. Scripted chapter cameras, sheet
  // resizing and the second map of a comparison must not feed it back.
  useEffect(() => {
    if (!observeProjectPan || suspended) return
    if (watchArc) {
      const follow = followBuildings(setArea)
      const unsubscribe = observeProjectPan(follow.update)
      return () => {
        unsubscribe()
        follow.dispose()
      }
    }
    if (!zoomGate) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const unsubscribe = observeProjectPan((view, moving) => {
      clearTimeout(timer)
      if (!moving) timer = setTimeout(() => setArea(view), 180)
    })
    return () => {
      clearTimeout(timer)
      unsubscribe()
    }
  }, [active.chapter, active.choice, active.hidden, arc, watchArc, observeProjectPan, setArea, zoomGate, suspended])
  useEffect(() => () => showProject(), [showProject])
  // Moving the sheet changes camera padding even when the authored zoom is unchanged.
  // Wait for chapter data, but never re-read a source just because the reader changed height.
  const shown = useRef<{
    target: NonNullable<typeof target>
    width: number
    height: number
    chapter: number
    choice: number
  }>(undefined)
  const readTarget = useEffectEvent(() =>
    single && authored ? comparisonViewport(authored, window.width, window.height) : projectArea(styles, authored),
  )
  const exploring = host.reader?.exploring
  const followStory = host.reader?.followStory
  useEffect(() => {
    if (suspended) return
    const old = shown.current
    // Resizing the sheet must not undo a pan. A new chapter or explicit
    // area selection returns camera control to the reader.
    if (exploring?.current && old?.chapter === active.chapter && old.choice === active.choice) return
    if (!target || active.view || (old && last?.settings !== active)) return
    if (
      old &&
      old.chapter === active.chapter &&
      old.choice === active.choice &&
      old.width === width &&
      old.height === height &&
      old.target.lat === target.lat &&
      old.target.lng === target.lng &&
      old.target.z === target.z
    )
      return
    // A pan belongs to its stop. Once a different stop has loaded, let the
    // reader recenter it when the article returns from the expanded map.
    if (old && (old.chapter !== active.chapter || old.choice !== active.choice)) followStory?.()
    shown.current = { target, width, height, chapter: active.chapter, choice: active.choice }
    const options = book.workspace.options
    const motion =
      story && options?.sceneTransition && options.sceneTransitionMs != null && !host.reader?.area
        ? storyMotion(
            { sceneTransition: options.sceneTransition, sceneTransitionMs: options.sceneTransitionMs },
            active.choice !== 0,
          )
        : undefined
    preview(motion ? { ...target, motion } : target)
  }, [
    target,
    active,
    last,
    preview,
    width,
    height,
    exploring,
    followStory,
    suspended,
    story,
    book.workspace.options,
    host.reader?.area,
  ])
  useEffect(() => {
    if (suspended || tooWide) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(() => {
      controller.abort()
      report('The map took too long to load.')
    }, 45000)
    // Fine-grid reads are deliberately bounded to a view chosen by the reader.
    const area = active.view ?? readTarget()
    const paused = zoomGate && area && area.camera.z < zoomGate
    void sources
      .load(reader(signal), paused ? styles.filter((l) => !l.layer.climate) : styles, area, active.filters, edits)
      .then((layers) => {
        if (signal.aborted) return
        const prompt = layers.find((layer) => layer.search)?.search
        const frame = {
          search: prompt ? { value: search, prompt, onChange: searchChanged } : undefined,
          chapter: story ? active.chapter : undefined,
          explorer: book.explorer,
          selectCategory: book.editorial
            ? (layer: string, properties: GeoJSON.GeoJsonProperties) => {
                const key = book.editorial?.properties[layer]
                const value = key && String(properties?.[key])
                if (value && book.editorial?.categories.some((c) => c.id === value)) {
                  selectCategory(value)
                  return true
                }
                return false
              }
            : undefined,
          focusRecord: book.explorer === 'locations' || book.explorer === 'pins' ? focusRecord : undefined,
          display: sources.display(active.filters, active.hidden),
          ...projectFrame(book, scene, layers, results, variables[variable].value, bins),
        }
        finish({ frame, title: scene.label + ' · ' + view.label, settings: active })
        const warnings = layers.flatMap((l) => (l.warning ? [l.warning] : []))
        if (layers.some((layer) => layer.missingRaster)) warnings.push('Some original map imagery is unavailable.')
        report(warnings.length ? warnings.join(' ') : undefined)
        if (!portal && !areaWorkspace && book.explorer !== 'locations') showProject(frame)
      })
      .catch((e) => {
        if (!signal.aborted) report(e instanceof Error ? e.message : 'Map unavailable.')
      })
      .finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [
    active,
    book,
    scene,
    search,
    searchChanged,
    focusRecord,
    selectCategory,
    sources,
    showProject,
    portal,
    areaWorkspace,
    zoomGate,
    styles,
    report,
    suspended,
    tooWide,
    view,
    results,
    story,
    variable,
    bins,
    edits,
  ])
  const areaFrame = useAreaFrame(areaWorkspace ? last?.frame : undefined, host)
  const current = useMemo(() => {
    if (last?.settings !== active) return
    if (last.frame.explorer === 'locations') {
      const layers = last.frame.layers.map((l) =>
        l.style.layer.id === 'watershed' ? { ...l, style: { ...l.style, fillOpacity: shading } } : l,
      )
      return { ...last.frame, layers }
    }
    return areaFrame ?? (portal ? portalFrame(last.frame, portal, opacity) : last.frame)
  }, [last, active, portal, opacity, areaFrame, shading])
  useEffect(() => {
    if (current && (portal || areaFrame || current.explorer === 'locations')) showProject(current)
  }, [portal, areaFrame, current, showProject])
  const interaction = scene.interaction && { ...scene.interaction, items: storyLinks(book.scenes, scene.interaction) }
  const bars = interaction?.type === 'bars' && interaction.items.every((i) => typeof i.share === 'number')
  const count = current?.layers.reduce((sum, l) => sum + (l.tiles?.count ?? l.source?.features.length ?? 0), 0) ?? 0
  const credit = [...new Set(current?.layers.map((l) => l.credit ?? l.style.layer.attribution).filter(Boolean))].join(
    ' · ',
  )
  const copy = useMemo(
    () => (current && last ? archiveMap(index, last.title, current) : undefined),
    [current, last, index],
  )
  const display = (controls: ReactNode) => children(controls, active.choice)
  if (external) return display(null)
  const showing = last?.frame.layers.find((l) => l.style.layer.climate)
  const paused = zoomGate && (active.view?.camera.z ?? authored?.z ?? 0) < zoomGate
  const period = showing && climateSummary(showing.style, showing.source)
  const gridInfo = climate ? (
    <Text>
      {paused
        ? 'Zoom in to level ' + zoomGate + ' to see climate cells.'
        : !current && period
          ? 'Showing previous grid · ' + period
          : (period ?? climateSummary(climate))}
    </Text>
  ) : null
  const media = book.media?.[index]
  const ready =
    !inline &&
    !tooWide &&
    response?.request === request &&
    (!error || current?.layers.some((l) => l.warning || l.missingRaster))
  const save = !compact ? (
    <SaveProject
      host={host}
      guide={guide}
      book={book}
      comparing={!!inline}
      capture={inline && captured?.views === inline ? captured.pair : undefined}
      index={index}
      choice={active.choice}
      paused={paused ? climate?.label : undefined}
      frame={ready ? current : undefined}
      copy={ready ? copy : undefined}
    />
  ) : null
  if (!book.workspace.layers.length && !interaction && !book.notice && !media?.length) return display(save)
  const status =
    !current || error ? (
      <>
        <Text>
          {[
            tooWide
              ? 'Zoom in to load building details.'
              : (error ?? (watchArc && active.view ? 'Updating buildings…' : 'Loading map…')),
            !current && last ? 'Showing previous view · ' + last.title : '',
          ]
            .filter(Boolean)
            .join(' ')}
        </Text>
        {error ? (
          <ListItem
            onPress={() => {
              sources.retryMissingImagery()
              again((n) => n + 1)
            }}
          >
            Retry map
          </ListItem>
        ) : null}
      </>
    ) : null
  // Keep the map and its request alive as the sheet contracts to the chapter controls.
  const editor =
    model && results && publishedBook.model ? (
      <ModelEditor
        key="model-editor"
        updatingGrid={updatingGrid}
        compact={compact}
        model={model}
        publishedModel={sourceModel}
        originalModel={publishedBook.model}
        saved={saved}
        results={results}
        includeSparse={includeSparse}
        onIncludeSparse={setIncludeSparse}
        host={host}
        slug={slug}
        edits={edits}
        change={(next) => {
          if (next.boundary !== edits.boundary) {
            set(undefined)
            finish(undefined)
            shown.current = undefined
            setIncludeSparse(false)
            selectVariable(0)
          }
          setEdits(next)
        }}
        layer={current?.layers.find((l) => l.style.layer.measure?.property === 'indexScore')}
      />
    ) : null
  const enviroControls =
    results?.[0]?.bcEnviroScreen && styles.some((s) => s.layer.id === 'indexScore') ? (
      <FieldGroup.Section>
        <Menu title="Map variable" options={variables.map((v) => v.label)} value={variable} onChange={selectVariable} />
        <Menu
          title="Colour bins"
          options={binOptions}
          value={bins - BC_ENVIRO_SCREEN_MIN_COLOR_BINS}
          onChange={(i) => selectBins(i + BC_ENVIRO_SCREEN_MIN_COLOR_BINS)}
        />
      </FieldGroup.Section>
    ) : null
  const menu =
    choices.length <= 1 ? null : story ? (
      <StoryViews
        key={index}
        choices={choices}
        selected={active.choice}
        choose={(choice) => chooseView(index, choice)}
      />
    ) : (
      <Menu
        title="Map view"
        options={choices.map((v) => (v.label === 'Chapter view' ? 'Default view' : v.label))}
        value={choices[active.choice] ? active.choice : 0}
        onChange={(choice) => {
          const sameLevel = areaWorkspace?.levels.some((l) =>
            [choice, active.choice].every((i) => choices[i]?.ids[0]?.startsWith(l.id + '-')),
          )
          if (!sameLevel) rememberArea(undefined)
          const filters =
            sameLevel && active.filters
              ? Object.fromEntries(Object.entries(active.filters).filter(([key]) => !key.startsWith('hide:')))
              : undefined
          set({ chapter: index, choice, hidden: hidden ?? [], filters })
        }}
      />
    )
  if (inline)
    return display(
      compact ? null : (
        <>
          {save}
          <FieldGroup.Section title="Chapter map">{menu}</FieldGroup.Section>
        </>
      ),
    )
  if (compact && story && host.storyTools) {
    if (host.reader?.minimized) return display(null)
    if (error || tooWide)
      return display(
        <Text>{tooWide ? 'Zoom in to load building details.' : 'Map unavailable. Open Map tools to retry.'}</Text>,
      )
    return display(gridInfo)
  }
  if (compact)
    return display(
      host.reader?.minimized ? null : (
        <>
          {error || climate || (watchArc && status) ? (
            <FieldGroup.Section>
              {gridInfo}
              {status}
            </FieldGroup.Section>
          ) : null}
          {editor}
          {enviroControls}
        </>
      ),
    )
  return display(
    <>
      {comparison.map((views, pair) =>
        story && publish && book.steps?.[index]?.some((step) => step.type === 'text' && step.pair === pair) ? null : (
          <ProjectViewer
            key={pair}
            display={{
              kind: 'comparison',
              book,
              views,
              label: comparison.length > 1 ? 'Compare · ' + views[0].label : undefined,
            }}
          />
        ),
      )}
      {current?.display ? (
        <ProjectViewer
          display={current.display}
          slug={slug}
          initiallyOpen={!viewerClosed}
          onDismiss={(edits) => {
            closeViewer(true)
            if (edits)
              set({
                ...active,
                hidden: edits.hidden ?? active.hidden,
                filters: { ...active.filters, ...edits.filters },
              })
          }}
        />
      ) : null}
      {enviroControls}
      {editor}
      {story && !book.model ? save : null}
      {book.explorer && menu ? <FieldGroup.Section>{menu}</FieldGroup.Section> : null}
      {last && book.explorer && last.settings.chapter === index && last.settings.choice === active.choice ? (
        <ProjectFeatures
          key={last.settings.choice}
          frame={areaFrame ?? last.frame}
          boundary={
            book.explorer === 'locations' && visible.some((s) => s.layer.id === 'watershed')
              ? {
                  visible: !active.hidden.includes('watershed'),
                  shading,
                  shade,
                  toggle: (visible) =>
                    set({
                      ...active,
                      hidden: visible
                        ? active.hidden.filter((id) => id !== 'watershed')
                        : [...active.hidden, 'watershed'],
                    }),
                }
              : undefined
          }
          onDrill={
            areaWorkspace && areaFrame?.areaFocus
              ? () => {
                  const panel = areaFrame.layers.find((l) => l.area)?.area
                  const target =
                    panel && areaFrame.areaFocus && areaDrill(areaWorkspace, panel, areaFrame.areaFocus.row)
                  if (!target) return
                  const choice = choices.findIndex((v) => v.ids[0] === target.id)
                  if (choice < 0) return
                  rememberArea({ settings: active, camera: host.reader?.area })
                  set({ chapter: index, choice, hidden: [], filters: target.filters })
                }
              : undefined
          }
          onBack={
            parentArea
              ? () => {
                  set(parentArea.settings)
                  if (parentArea.camera) host.reader?.focusArea(parentArea.camera, 'half')
                  rememberArea(undefined)
                }
              : undefined
          }
          host={host}
          onFilter={updateFilters}
          onReset={resetFilters}
        />
      ) : null}
      {portal && book.project ? (
        <>
          {menu ? <FieldGroup.Section>{menu}</FieldGroup.Section> : null}
          <PortalStack
            project={book.project}
            ids={ids}
            opacity={opacity}
            adjust={adjustOpacity}
            change={(stack) => set({ ...active, stack })}
            reset={() => {
              set({ ...active, stack: undefined })
              adjustOpacity(initialPortalOpacity(portal))
            }}
          />
        </>
      ) : null}
      <FieldGroup.Section title={story ? 'Chapter map' : 'Project map'}>
        {!book.explorer && !portal ? menu : null}
        {book.editorial ? (
          <Menu
            title="Map category"
            options={['All categories', ...book.editorial.categories.map((c) => c.label)]}
            value={book.editorial.categories.findIndex((c) => c.id === category) + 1}
            onChange={(i) => selectCategory(book.editorial?.categories[i - 1]?.id ?? null)}
          />
        ) : null}
        {status}
        {gridInfo}
        {zoomGate ? (
          <ListItem
            testID="load-cells"
            onPress={async () => {
              try {
                const view = await host.currentView()
                if (view) set({ ...active, view })
                else report('Wait for the map to finish moving.')
              } catch {
                report('Wait for the map to finish moving.')
              }
            }}
          >
            Load cells in this view
          </ListItem>
        ) : null}
        {current?.pins.features.length ? (
          <Text>{current.pins.features.length + ' marked · Tap a pin for details'}</Text>
        ) : null}
        {!book.explorer && current && styles.length ? (
          <Text>
            {count
              ? count.toLocaleString() + ' features · Tap the map for details'
              : current.layers.some((l) => l.raster)
                ? 'Streaming imagery'
                : watchArc
                  ? 'No buildings in this area.'
                  : 'Tap the map for details'}
          </Text>
        ) : null}
        {target ? (
          <ListItem
            testID="reset-chapter-map"
            onPress={() => {
              if (story) {
                go(index)
                set(undefined)
                if (authored && active.choice === 0) preview(authored)
                return
              }
              if (zoomGate && active.view) set({ ...active, view: undefined })
              if (book.explorer && authored) {
                go(index)
                preview(authored)
              } else preview(target)
            }}
          >
            {story ? 'Return to chapter view' : 'Reset map view'}
          </ListItem>
        ) : null}
        {!portal &&
          visible.map((style, i) => {
            const { layer: l, label } = style
            if (book.explorer === 'locations' && l.id === 'watershed' && !active.hidden.includes('records')) return null
            const entry = layerKey(style)
            return (
              <ListItem
                key={l.id}
                testID={'chapter-layer-' + i}
                leading={<Swatch color={entry.color} symbol={entry.symbol} />}
                trailing={active.hidden.includes(l.id) ? undefined : <RowIcon name={ROW_ICONS.selected} />}
                onPress={() =>
                  set({
                    ...active,
                    hidden: active.hidden.includes(l.id)
                      ? active.hidden.filter((id) => id !== l.id)
                      : [...active.hidden, l.id],
                  })
                }
              >
                {label}
              </ListItem>
            )
          })}
        {current?.layers.some((l) => l.tiles) ? <Text>{observationZoomHint}</Text> : null}
        {book.notice ? <Text>{book.notice}</Text> : null}
        {credit ? (
          <FieldGroup.SectionFooter>
            <Text>{credit}</Text>
          </FieldGroup.SectionFooter>
        ) : null}
      </FieldGroup.Section>
      {media?.length ? <MediaPanel selected={category} choose={selectCategory} key={index} items={media} /> : null}
      {book.model || !story ? save : null}
      {current ? <StoryLegend frame={current} /> : arc && last ? <StoryLegend frame={last.frame} /> : null}
      {interaction?.items.length && bars ? (
        <SeriesChart
          categorical
          title={interaction.title}
          dates={interaction.items.map((i) => i.label)}
          first={interaction.items.map((i) => i.share! * 100)}
          names={['Share']}
          unit="%"
          minimum={0}
          maximum={100}
          index={Math.max(
            0,
            interaction.items.findIndex((i) => i.chapter === index),
          )}
          onSelect={(i) => go(interaction.items[i].chapter)}
          caption={interaction.description}
        />
      ) : null}
      {interaction?.items.length ? (
        <FieldGroup.Section title={bars ? 'Explore results' : interaction.title}>
          {interaction.description && !bars ? <Text>{interaction.description}</Text> : null}
          {interaction.items.map((item, i) => (
            <ListItem key={i} testID={'scene-choice-' + i} onPress={() => go(item.chapter)}>
              {[item.group, item.label, item.detail].filter(Boolean).join(' · ')}
            </ListItem>
          ))}
        </FieldGroup.Section>
      ) : null}
    </>,
  )
}
