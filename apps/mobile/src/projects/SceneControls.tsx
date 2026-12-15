import { FieldGroup, ListItem, Text } from '@expo/ui'
import { useEffectEvent, useEffect, useMemo, useState, useRef } from 'react'
import { useWindowDimensions } from 'react-native'
import { withStoryKey, layerKey } from './legend'
import { StoryLegend } from './StoryLegend'
import { sceneLayers, sceneCamera, scenePlaces } from '@/lib/mapApps/projectScene'
import { Swatch } from '../maps/Legend'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import type { View } from '../offline/area'
import type { ToolProps } from '../tools/registry'
import { ProjectFeatures } from './ProjectFeatures'
import { MediaPanel } from './MediaPanel'
import { ModelEditor } from './ModelEditor'
import { visibleRankings } from '@/maps/scorebuilder/lib/visibleRankings'
import { baseEdits, computeScores, scoreMap, factorMap } from './model'
import { archivable, archiveMap, type StoredMap } from './archive'
import { Keep, Menu } from '../tools/controls'
import { SeriesChart } from '../widgets/SeriesChart'
import { chapterViews, type Book } from './book'
import { SceneSources, type Frame } from './sources'
import { reader } from '../maps/source'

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
  const scores = useMemo(() => (book.model ? computeScores(book.model, edits) : undefined), [book, edits])
  const results = useMemo(() => scores && visibleRankings(scores, !includeSparse), [scores, includeSparse])
  const window = useWindowDimensions()
  const pane = host.reader?.frame
  const width = pane ? pane.width - pane.left : window.width
  const height = pane ? Math.max(1, pane.bottom - 100) : window.height * 0.44
  const choices = useMemo(() => chapterViews(book, index), [book, index])
  const [settings, set] = useState<Settings>()
  const active = useMemo<Settings>(
    () => (settings?.chapter === index ? settings : { chapter: index, choice: 0, hidden: [] }),
    [settings, index],
  )
  const view = choices[active.choice] ?? choices[0]
  const scene = view.scene ?? book.scenes[index]
  const sources = useMemo(() => new SceneSources(book), [book])
  const [retry, again] = useState(0)
  const [last, finish] = useState<{ title: string; frame: Frame; settings: Settings }>()
  const [error, fail] = useState<string>()
  const { showProject, preview } = host
  const authored = useMemo(() => sceneCamera(book, scene, view, width, height), [book, scene, view, width, height])
  const target = host.reader?.area ?? authored
  const visible = useMemo(() => sceneLayers(book, scene, view.ids), [book, scene, view])
  const styles = useMemo(() => visible.filter((s) => !active.hidden.includes(s.layer.id)), [visible, active])
  const fine = styles.some((s) => s.layer.climate?.minZoom || s.layer.webMap)
  useEffect(() => () => showProject(), [showProject])
  // Moving the sheet changes camera padding even when the authored zoom is unchanged.
  // Wait for chapter data, but never re-read a source just because the reader changed height.
  const shown = useRef<{ target: NonNullable<typeof target>; width: number; height: number; choice: number }>(undefined)
  const readTarget = useEffectEvent(() => authored)
  const exploring = host.reader?.exploring
  useEffect(() => {
    const old = shown.current
    // Resizing the sheet must not undo a pan. A new chapter or explicit
    // area selection returns camera control to the reader.
    if (exploring?.current && old && old.choice === active.choice) return
    if (!target || active.view || (old && last?.settings !== active)) return
    if (
      old &&
      old.width === width &&
      old.height === height &&
      old.target.lat === target.lat &&
      old.target.lng === target.lng &&
      old.target.z === target.z
    )
      return
    shown.current = { target, width, height, choice: active.choice }
    preview(target)
  }, [target, active, last, preview, width, height, exploring])
  useEffect(() => {
    fail(undefined)
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(() => {
      controller.abort()
      fail('The map took too long to load.')
    }, 45000)
    // Fine-grid reads are deliberately bounded to a view chosen by the reader.
    const target = readTarget()
    const arc = styles.some((s) => s.layer.webMap)
    const dx = arc ? 0.006 : 0.55,
      dy = arc ? 0.004 : 0.35
    const area =
      active.view ??
      (target
        ? {
            camera: target,
            bounds: [target.lng - dx, target.lat - dy, target.lng + dx, target.lat + dy] as View['bounds'],
          }
        : undefined)
    void sources
      .load(reader(signal), styles, area, active.filters)
      .then((layers) => {
        if (signal.aborted) return
        const display = layers.map((l) => {
          if (!book.model || !results || !l.source) return l
          if (l.style.layer.measure?.property !== 'indexScore') return factorMap(book.model, l)
          const { fillColor, readings, legend } = scoreMap(results, l.source, l.style.layer.idProperty, book.model)
          return { ...l, style: { ...l.style, fillColor }, readings, legend }
        })
        const frame = {
          chapter: story ? active.chapter : undefined,
          explorer: book.explorer,
          ...withStoryKey(scene, book.workspace.accent, display),
          pins: scenePlaces(book, scene),
        }
        finish({ frame, title: scene.label + ' · ' + view.label, settings: active })
        showProject(frame)
      })
      .catch((e) => {
        if (!signal.aborted) fail(e instanceof Error ? e.message : 'Map unavailable.')
      })
      .finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [active, book, scene, sources, showProject, styles, retry, view, results, story])
  const current = last?.settings === active ? last.frame : undefined
  const interaction = scene.interaction
  const bars = interaction?.type === 'bars' && interaction.items.every((i) => typeof i.share === 'number')
  const jump = (label: string) => {
    const n = book.scenes.findIndex((s) => s.label === label)
    if (n >= 0) go(n)
  }
  const count = current?.layers.reduce((sum, l) => sum + (l.source?.features.length ?? 0), 0) ?? 0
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
  if (compact) return host.reader?.minimized ? null : editor
  return (
    <>
      {editor}
      {story && !book.model ? save : null}
      {last && book.explorer && last.settings.chapter === index && last.settings.choice === active.choice ? (
        <ProjectFeatures
          key={last.settings.choice}
          query={last.settings.filters?.query}
          frame={last.frame}
          host={host}
          onFilter={(filters) =>
            set((s) => {
              const current = s?.chapter === index ? s : active
              return { ...current, filters: { ...current.filters, ...filters } }
            })
          }
        />
      ) : null}
      <FieldGroup.Section title={story ? 'Chapter map' : 'Project map'}>
        {choices.length > 1 ? (
          <Menu
            title="Map view"
            options={choices.map((v) => (!story && v.label === 'Chapter view' ? 'Default view' : v.label))}
            value={active.choice}
            onChange={(choice) => set({ chapter: index, choice, hidden: [] })}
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
        {current && current.layers.some((l) => !l.source) ? (
          <Text>Streaming tiles require a connection and are excluded from downloads.</Text>
        ) : null}
        {book.notice ? <Text>{book.notice}</Text> : null}
        {credit ? (
          <FieldGroup.SectionFooter>
            <Text>{credit}</Text>
          </FieldGroup.SectionFooter>
        ) : null}
      </FieldGroup.Section>
      {media?.length ? <MediaPanel key={index} items={media} /> : null}
      {book.model || !story ? save : null}
      {current ? <StoryLegend frame={current} /> : null}
      {interaction && bars ? (
        <SeriesChart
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
