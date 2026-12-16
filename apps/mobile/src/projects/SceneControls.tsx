import { FieldGroup, ListItem, Text } from '@expo/ui'
import { useEffectEvent, useEffect, useMemo, useState, useRef } from 'react'
import { useWindowDimensions } from 'react-native'
import { layerKey } from './legend'
import { StoryLegend } from './StoryLegend'
import { sceneLayers, sceneCamera } from '@/lib/mapApps/projectScene'
import { Swatch } from '../maps/Legend'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import type { View } from '../offline/area'
import type { ToolProps } from '../tools/registry'
import { ProjectViewer } from './ProjectViewer'
import { useLiveAction } from '../components/useLiveAction'
import { recordAction } from './explorerData'
import { useSheetSearch } from '../components/native/Sheet'
import { ProjectFeatures } from './ProjectFeatures'
import { MediaPanel } from './MediaPanel'
import { ModelEditor } from './ModelEditor'
import { visibleRankings } from '@/maps/scorebuilder/lib/visibleRankings'
import { baseEdits, computeScores } from './model'
import { foodTermVisible } from './indexPoints'
import { projectArea, projectFrame } from './projectFrame'
import {
  BC_ENVIRO_SCREEN_MAP_OPTION_GROUPS,
  BC_ENVIRO_SCREEN_DEFAULT_COLOR_BINS,
  BC_ENVIRO_SCREEN_MAX_COLOR_BINS,
  BC_ENVIRO_SCREEN_MIN_COLOR_BINS,
} from '@/maps/scorebuilder/lib/bcEnviroScreenMapView'
import { archivable, archiveMap, type StoredMap } from './archive'
import { Keep, Menu } from '../tools/controls'
import { SeriesChart } from '../widgets/SeriesChart'
import { selectedScene, comparisonViews, chapterViews, type Book } from './book'
import { SceneSources, type Frame } from './sources'
import { reader, withBase } from '../maps/source'
import { observationZoomHint } from '@/lib/mapApps/observationTiles'

type Props = {
  suspended?: boolean
  compact: boolean
  book: Book
  host: ToolProps
  index: number
  go: (n: number) => void
  guide: Extract<import('../offline/toolSnapshots').ToolSnapshot, { kind: 'projects' }>
}
type Settings = { chapter: number; choice: number; hidden: string[]; filters?: Record<string, string>; view?: View }
const variables = BC_ENVIRO_SCREEN_MAP_OPTION_GROUPS.flatMap((g) => g.options)
const binOptions = Array.from(
  { length: BC_ENVIRO_SCREEN_MAX_COLOR_BINS - BC_ENVIRO_SCREEN_MIN_COLOR_BINS + 1 },
  (_, i) => String(i + BC_ENVIRO_SCREEN_MIN_COLOR_BINS),
)
export function SaveProject({ host, guide, copy }: Pick<Props, 'host' | 'guide'> & { copy?: StoredMap }) {
  return (
    <Keep
      host={host}
      label={guide.story.facts?.story ? 'Save story offline' : 'Save project guide offline'}
      snapshot={guide}
    >
      {copy ? (
        <ListItem
          testID="keep-project-map"
          leading={<RowIcon name={ROW_ICONS.update} />}
          onPress={() => host.keep({ ...guide, map: copy })}
        >
          Save this map and guide offline
        </ListItem>
      ) : null}
    </Keep>
  )
}

export function SceneControls({ suspended, compact, book, host, index, go, guide }: Props) {
  const story = !!guide.story.facts?.story
  const slug = guide.story.project!
  const [edits, change] = useState(host.models?.[slug] ?? baseEdits)
  const [includeSparse, setIncludeSparse] = useState(false)
  const [variable, selectVariable] = useState(0)
  const [bins, selectBins] = useState(BC_ENVIRO_SCREEN_DEFAULT_COLOR_BINS)
  const scores = useMemo(() => (book.model ? computeScores(book.model, edits) : undefined), [book, edits])
  const results = useMemo(() => scores && visibleRankings(scores, !includeSparse), [scores, includeSparse])
  const window = useWindowDimensions()
  const pane = host.reader?.frame
  const width = pane ? pane.width - pane.left : window.width
  const height = pane ? Math.max(1, pane.bottom - 100) : window.height * 0.44
  const choices = useMemo(() => chapterViews(book, index), [book, index])
  const [settings, set] = useState<Settings>()
  const hidden = book.hiddenByChapter?.[index] ?? book.initiallyHidden
  const active = useMemo<Settings>(
    () => (settings?.chapter === index ? settings : { chapter: index, choice: 0, hidden: hidden ?? [] }),
    [settings, index, hidden],
  )
  const view = choices[active.choice] ?? choices[0]
  const [category, selectCategory] = useState<string | null>(null)
  const scene = useMemo(() => selectedScene(book, index, view, category), [book, index, view, category])
  const comparison = useMemo(() => comparisonViews(book, index, category), [book, index, category])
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
    set({ ...active, filters: {} })
    search.set('')
  })
  const focusRecord = useLiveAction((id: string) => {
    updateFilters((filters) => recordAction(filters, 'focus', id))
    host.reader?.choose('half')
  })
  const [updatingGrid, updating] = useState(false)
  const [retry, again] = useState(0)
  const [last, finish] = useState<{ title: string; frame: Frame; settings: Settings }>()
  const [error, fail] = useState<string>()
  const { showProject, preview } = host
  const authored = useMemo(() => sceneCamera(book, scene, view, width, height), [book, scene, view, width, height])
  const target = host.reader?.area ?? authored
  const foodVisible = !book.model || foodTermVisible(book.model, edits)
  const visible = useMemo(
    () => sceneLayers(book, scene, view.ids).filter((l) => foodVisible || l.layer.id !== 'food-facilities'),
    [book, scene, view, foodVisible],
  )
  const styles = useMemo(() => visible.filter((s) => !active.hidden.includes(s.layer.id)), [visible, active])
  const fine = styles.some((s) => s.layer.climate?.minZoom || s.layer.webMap)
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
  const readTarget = useEffectEvent(() => authored)
  const exploring = host.reader?.exploring
  useEffect(() => {
    const old = shown.current
    // Resizing the sheet must not undo a pan. A new chapter or explicit
    // area selection returns camera control to the reader.
    if (exploring?.current && old?.chapter === active.chapter && old.choice === active.choice) return
    if (!target || active.view || (old && last?.settings !== active)) return
    if (
      old &&
      old.chapter === active.chapter &&
      old.width === width &&
      old.height === height &&
      old.target.lat === target.lat &&
      old.target.lng === target.lng &&
      old.target.z === target.z
    )
      return
    shown.current = { target, width, height, chapter: active.chapter, choice: active.choice }
    preview(target)
  }, [target, active, last, preview, width, height, exploring])
  useEffect(() => {
    fail(undefined)
    updating(styles.some((s) => s.layer.id === 'mobility-grid') && !!shown.current)
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(() => {
      controller.abort()
      fail('The map took too long to load.')
      updating(false)
    }, 45000)
    // Fine-grid reads are deliberately bounded to a view chosen by the reader.
    const target = readTarget()
    const area = active.view ?? projectArea(styles, target)
    void sources
      .load(reader(signal), styles, area, active.filters, edits)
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
        if (warnings.length) fail(warnings.join(' '))
        showProject(frame)
      })
      .catch((e) => {
        if (!signal.aborted) fail(e instanceof Error ? e.message : 'Map unavailable.')
      })
      .finally(() => {
        clearTimeout(timer)
        if (!signal.aborted) updating(false)
      })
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
    sources,
    showProject,
    styles,
    retry,
    view,
    results,
    story,
    variable,
    bins,
    edits,
  ])
  const current = last?.settings === active ? last.frame : undefined
  const interaction = scene.interaction
  const bars = interaction?.type === 'bars' && interaction.items.every((i) => typeof i.share === 'number')
  const jump = (label: string) => {
    const n = book.scenes.findIndex((s) => s.label === label)
    if (n >= 0) go(n)
  }
  const count = current?.layers.reduce((sum, l) => sum + (l.tiles?.count ?? l.source?.features.length ?? 0), 0) ?? 0
  const credit = [...new Set(current?.layers.map((l) => l.credit ?? l.style.layer.attribution).filter(Boolean))].join(
    ' · ',
  )
  const copy = useMemo(
    () => (current && last ? archiveMap(index, last.title, current) : undefined),
    [current, last, index],
  )
  if (suspended) return null
  const media = book.media?.[index]
  const save = !compact ? <SaveProject host={host} guide={guide} copy={copy} /> : null
  if (!book.workspace.layers.length && !interaction && !book.notice && !media?.length) return save
  const status =
    !current || error ? (
      <>
        <Text>
          {[error ?? 'Loading map…', !current && last ? 'Showing previous view · ' + last.title : '']
            .filter(Boolean)
            .join(' ')}
        </Text>
        {error ? <ListItem onPress={() => again((n) => n + 1)}>Retry map</ListItem> : null}
      </>
    ) : null
  // Keep the map and its request alive as the sheet contracts to the chapter controls.
  const editor =
    book.model && results ? (
      <ModelEditor
        key="model-editor"
        updatingGrid={updatingGrid}
        compact={compact}
        model={book.model}
        results={results}
        includeSparse={includeSparse}
        onIncludeSparse={setIncludeSparse}
        host={host}
        slug={slug}
        edits={edits}
        change={change}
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
    choices.length > 1 ? (
      <Menu
        title="Map view"
        options={choices.map((v) => (!story && v.label === 'Chapter view' ? 'Default view' : v.label))}
        value={active.choice}
        onChange={(choice) => set({ chapter: index, choice, hidden: hidden ?? [] })}
      />
    ) : null
  if (compact)
    return host.reader?.minimized ? null : (
      <>
        {error ? <FieldGroup.Section>{status}</FieldGroup.Section> : null}
        {editor}
        {enviroControls}
      </>
    )
  return (
    <>
      {comparison.map((views, pair) => (
        <ProjectViewer
          key={pair}
          display={{
            kind: 'comparison',
            book,
            views,
            label: comparison.length > 1 ? 'Compare · ' + views[0].label : undefined,
          }}
        />
      ))}
      {current?.display ? <ProjectViewer display={current.display} /> : null}
      {enviroControls}
      {editor}
      {story && !book.model ? save : null}
      {book.explorer && menu ? <FieldGroup.Section>{menu}</FieldGroup.Section> : null}
      {last && book.explorer && last.settings.chapter === index && last.settings.choice === active.choice ? (
        <ProjectFeatures
          key={last.settings.choice}
          frame={last.frame}
          host={host}
          onFilter={updateFilters}
          onReset={resetFilters}
        />
      ) : null}
      <FieldGroup.Section title={story ? 'Chapter map' : 'Project map'}>
        {!book.explorer ? menu : null}
        {book.editorial ? (
          <Menu
            title="Map category"
            options={['All categories', ...book.editorial.categories.map((c) => c.label)]}
            value={book.editorial.categories.findIndex((c) => c.id === category) + 1}
            onChange={(i) => selectCategory(book.editorial?.categories[i - 1]?.id ?? null)}
          />
        ) : null}
        {status}
        {fine ? (
          <ListItem
            testID="load-cells"
            onPress={async () => {
              try {
                const view = await host.currentView()
                if (view) set({ ...active, view })
                else fail('Wait for the map to finish moving.')
              } catch {
                fail('Wait for the map to finish moving.')
              }
            }}
          >
            {styles.some((s) => s.layer.webMap) ? 'Load ArcGIS features in this view' : 'Load cells in this view'}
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
                : 'Tap the map for details'}
          </Text>
        ) : null}
        {target ? (
          <ListItem
            testID="reset-chapter-map"
            onPress={() => {
              if (fine && active.view) set({ ...active, view: undefined })
              if (book.explorer && authored) {
                go(index)
                preview(authored)
              } else preview(target)
            }}
          >
            {story ? 'Return to chapter view' : 'Reset map view'}
          </ListItem>
        ) : null}
        {visible.map((style, i) => {
          const { layer: l, label } = style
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
        {current?.layers.some((l) => l.source && !archivable(l)) ? (
          <Text>Live boundaries are excluded from downloads.</Text>
        ) : null}
        {current?.layers.some((l) => l.tiles) ? <Text>{observationZoomHint}</Text> : null}
        {current && current.layers.some((l) => !l.source && !l.tiles) ? (
          <Text>Streaming tiles require a connection and are excluded from downloads.</Text>
        ) : null}
        {book.notice ? <Text>{book.notice}</Text> : null}
        {credit ? (
          <FieldGroup.SectionFooter>
            <Text>{credit}</Text>
          </FieldGroup.SectionFooter>
        ) : null}
      </FieldGroup.Section>
      {media?.length ? <MediaPanel selected={category} choose={selectCategory} key={index} items={media} /> : null}
      {book.model || !story ? save : null}
      {current ? <StoryLegend frame={current} /> : null}
      {interaction && bars ? (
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
            interaction.items.findIndex((i) => i.sceneLabel === scene.label),
          )}
          onSelect={(i) => jump(interaction.items[i].sceneLabel)}
          caption={interaction.description}
        />
      ) : null}
      {interaction ? (
        <FieldGroup.Section title={bars ? 'Explore results' : interaction.title}>
          {interaction.description && !bars ? <Text>{interaction.description}</Text> : null}
          {interaction.items.map((item, i) => (
            <ListItem key={i} testID={'scene-choice-' + i} onPress={() => jump(item.sceneLabel)}>
              {[item.group, item.label, item.detail].filter(Boolean).join(' · ')}
            </ListItem>
          ))}
        </FieldGroup.Section>
      ) : null}
    </>
  )
}
