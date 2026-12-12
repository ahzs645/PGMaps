import { FieldGroup, ListItem, Text } from '@expo/ui'
import { useEffect, useMemo, useState, useRef } from 'react'
import { useWindowDimensions } from 'react-native'
import { sceneLayers, sceneKey, sceneCamera, scenePlaces } from '@/lib/mapApps/projectScene'
import { Swatch } from '../maps/Legend'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import type { View } from '../offline/area'
import type { ToolProps } from '../tools/registry'
import { MediaPanel } from './MediaPanel'
import { ModelEditor } from './ModelEditor'
import { baseEdits, computeScores, scoreMap } from './model'
import { archiveMap } from './archive'
import { Menu } from '../tools/controls'
import { SeriesChart } from '../widgets/SeriesChart'
import { chapterViews, type Book } from './book'
import { SceneSources, type Frame } from './sources'
import { reader } from '../maps/source'

type Props = {
  book: Book
  host: ToolProps
  index: number
  go: (n: number) => void
  guide: Extract<import('../offline/toolSnapshots').ToolSnapshot, { kind: 'projects' }>
}
type Settings = { chapter: number; choice: number; hidden: string[]; view?: View }
export function SceneControls({ book, host, index, go, guide }: Props) {
  const slug = guide.story.project!
  const [edits, change] = useState(host.models?.[slug] ?? baseEdits)
  const results = useMemo(() => (book.model ? computeScores(book.model, edits) : undefined), [book, edits])
  const { width, height } = useWindowDimensions()
  const choices = useMemo(() => chapterViews(book, index), [book, index])
  const [settings, set] = useState<Settings>()
  const active = useMemo(
    () => (settings?.chapter === index ? settings : { chapter: index, choice: 0, hidden: [] }),
    [settings, index],
  )
  const view = choices[active.choice] ?? choices[0]
  const scene = view.scene ?? book.scenes[index]
  const sources = useMemo(() => new SceneSources(), [book])
  const [retry, again] = useState(0)
  const [last, finish] = useState<{ title: string; frame: Frame; settings: Settings }>()
  const [error, fail] = useState<string>()
  const { showProject, preview } = host
  const target = useMemo(() => sceneCamera(book, scene, view, width, height * 0.44), [book, scene, view, width, height])
  const visible = useMemo(() => sceneLayers(book, scene, view.ids), [book, scene, view])
  const styles = useMemo(() => visible.filter((s) => !active.hidden.includes(s.layer.id)), [visible, active])
  const fine = styles.some((s) => s.layer.climate?.minZoom || s.layer.webMap)
  useEffect(() => () => showProject(), [showProject])
  // With an existing map, wait for the new data before moving to its camera.
  const shownTarget = useRef<typeof target>(undefined)
  useEffect(() => {
    if (target && !shownTarget.current) {
      shownTarget.current = target
      preview(target)
    }
  }, [target, preview])
  useEffect(() => {
    fail(undefined)
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(() => {
      controller.abort()
      fail('The map took too long to load.')
    }, 45000)
    // Fine-grid reads are deliberately bounded to a view chosen by the reader.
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
      .load(reader(signal), styles, area)
      .then((layers) => {
        if (signal.aborted) return
        const display = layers.map((l) => {
          if (!results || !l.source || l.style.layer.measure?.property !== 'indexScore') return l
          const { fillColor, readings } = scoreMap(results, l.source, l.style.layer.idProperty)
          return { ...l, style: { ...l.style, fillColor }, readings }
        })
        const frame = { layers: display, pins: scenePlaces(book, scene) }
        finish({ frame, title: scene.label + ' · ' + view.label, settings: active })
        showProject(frame)
        if (target && shownTarget.current !== target) {
          const old = shownTarget.current
          shownTarget.current = target
          if (!active.view && (!old || old.lat !== target.lat || old.lng !== target.lng || old.z !== target.z))
            preview(target)
        }
      })
      .catch((e) => {
        if (!signal.aborted) fail(e instanceof Error ? e.message : 'Map unavailable.')
      })
      .finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [active, book, scene, sources, showProject, styles, target, retry, view, preview, results])
  const current = last?.settings === active ? last.frame : undefined
  const interaction = scene.interaction
  const bars = interaction?.type === 'bars' && interaction.items.every((i) => typeof i.share === 'number')
  const jump = (label: string) => {
    const n = book.scenes.findIndex((s) => s.label === label)
    if (n >= 0) go(n)
  }
  const key = sceneKey(scene, styles, book.workspace.accent)
  const count = current?.layers.reduce((sum, l) => sum + (l.source?.features.length ?? 0), 0) ?? 0
  const credit = [...new Set(current?.layers.map((l) => l.credit ?? l.style.layer.attribution).filter(Boolean))].join(
    ' · ',
  )
  const copy = useMemo(
    () =>
      current && last
        ? archiveMap(index, last.title, {
            ...current,
            layers: current.layers.map((l) => ({
              ...l,
              legend: l.legend ?? key.filter((k) => k.layerId === l.style.layer.id),
            })),
          })
        : undefined,
    [current, last, index, key],
  )
  const media = book.media?.[index]
  if (!book.workspace.layers.length && !interaction && !book.notice && !media?.length) return null
  return (
    <>
      <FieldGroup.Section title="Chapter map">
        {choices.length > 1 ? (
          <Menu
            title="Map view"
            options={choices.map((v) => v.label)}
            value={active.choice}
            onChange={(choice) => set({ chapter: index, choice, hidden: [] })}
          />
        ) : null}
        {!current ? (
          <Text>
            {[error ?? 'Loading map…', last ? 'Showing previous view · ' + last.title : ''].filter(Boolean).join(' ')}
          </Text>
        ) : null}
        {error ? <ListItem onPress={() => again((n) => n + 1)}>Retry map</ListItem> : null}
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
        {current && styles.length ? (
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
              preview(target)
            }}
          >
            Return to chapter view
          </ListItem>
        ) : null}
        {visible.map(({ layer: l, label }, i) => (
          <ListItem
            key={l.id}
            testID={'chapter-layer-' + i}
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
        ))}
        {copy ? (
          <ListItem testID="keep-project-map" onPress={() => host.keep({ ...guide, map: copy })}>
            Save this map and guide offline
          </ListItem>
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
      {book.model && results ? (
        <ModelEditor
          model={book.model}
          results={results}
          host={host}
          slug={slug}
          edits={edits}
          change={change}
          layer={current?.layers.find((l) => l.style.layer.measure?.property === 'indexScore')}
        />
      ) : null}
      {current && styles.length && key.length ? (
        <FieldGroup.Section title="Legend">
          {current.layers
            .flatMap((l) => l.legend ?? [])
            .concat(key.filter((k) => !current.layers.some((l) => l.legend && l.style.layer.id === k.layerId)))
            .map((k, i) => (
              <ListItem key={i} leading={<Swatch color={k.color} />}>
                {k.label}
              </ListItem>
            ))}
        </FieldGroup.Section>
      ) : null}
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
