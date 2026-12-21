import { FieldGroup, ListItem, Text } from '@expo/ui'
import { type ReactNode, useState, useEffect, useMemo, useRef } from 'react'
import { useWindowDimensions } from 'react-native'
import { storyMotion } from '@/lib/mapApps/storyNavigation'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { ProjectViewer } from './ProjectViewer'
import { ProjectFeatures } from './ProjectFeatures'
import { StoryLegend } from './StoryLegend'
import { Menu } from '../components/native/Menu'
import { useLiveAction } from '../components/useLiveAction'
import type { SceneAction } from './reading'
import type { ToolProps } from '../tools/registry'
import { downloadedView, offlineMapSummary, storedPresentation, type StoredMap, type ComparisonMode } from './archive'
import { sceneSize } from './sceneSize'

const NONE: number[] = []

type Props = {
  compact: boolean
  saved: StoredMap
  host: ToolProps
  index: number
  go: (n: number) => void
  sceneActionRef: React.RefObject<SceneAction | undefined>
  jumpRef: React.RefObject<((choice?: number) => void) | null>
}

// Keep the saved frame and its visibility choices mounted while reading.
export function DownloadedScene({
  children,
  ...props
}: Props & { children: (controls: ReactNode, choice: number) => ReactNode }) {
  const { saved, index, go, sceneActionRef } = props
  const [position, setPosition] = useState<{ chapter: number; choice: number; mode: ComparisonMode }>()
  if (position && position.chapter !== index) setPosition(undefined)
  const choice = position?.choice ?? (index === saved.chapter ? (saved.choice ?? 0) : 0)
  const mode = position?.mode ?? 'split'
  const choose = useLiveAction((chapter: number, choice: number) => {
    if (chapter !== index) go(chapter)
    setPosition({ chapter, choice, mode: 'split' })
  })
  useEffect(() => {
    sceneActionRef.current = choose
    return () => {
      sceneActionRef.current = undefined
    }
  }, [sceneActionRef, choose])
  const controls = useDownloadedScene(props, choice, mode, (next) =>
    setPosition({ chapter: index, choice, mode: next }),
  )
  return children(controls, choice)
}

function useDownloadedScene(
  { compact, saved, host, index, go, jumpRef, sceneActionRef }: Props,
  choice: number,
  mode: ComparisonMode,
  setMode: (mode: ComparisonMode) => void,
) {
  const [viewerClosed, closeViewer] = useState(false)
  const [hiddenByChapter, set] = useState<Record<string, number[]>>({})
  const key = index + '-' + mode
  const hidden = hiddenByChapter[key] ?? NONE
  const { showProject, preview, reader } = host
  const { width, height } = sceneSize(useWindowDimensions(), reader)
  const view = useMemo(
    () => downloadedView(saved, index, choice, mode, width, height),
    [saved, index, choice, mode, width, height],
  )
  const frame = view?.frame
  const pair = view?.pair
  const publish = reader?.showComparison
  const split = !!pair && mode === 'split'
  useEffect(() => {
    if (!pair || !split || !publish) return
    publish({ kind: 'comparison', saved: pair })
    return () => publish(undefined)
  }, [publish, pair, split])
  const visible = useMemo(
    () =>
      frame && {
        ...frame,
        layers: frame.layers.filter((_, i) => !hidden.includes(i)),
        sceneLegend: hidden.length ? undefined : frame.sceneLegend,
      },
    [frame, hidden],
  )
  useEffect(() => {
    showProject(split && publish ? undefined : visible)
    return () => showProject()
  }, [visible, showProject, split, publish])
  // Opening the download already restores its camera. Only move it when
  // navigating chapters, never when an inspection or layer toggle rerenders.
  const previous = useRef(saved.chapter + '-split')
  const record = host.places[0]
  useEffect(() => {
    if (previous.current === key) return
    previous.current = key
    if (!view?.camera) return
    const options = storedPresentation(record)?.options
    preview(options ? { ...view.camera, motion: storyMotion(options, false) } : view.camera)
  }, [key, view, preview, record])
  if (compact)
    return !frame && host.storyTools && !reader?.minimized ? (
      <Text>Text only · This map needs a connection.</Text>
    ) : null
  if (!view || !frame || !visible)
    return (
      <FieldGroup.Section>
        <Text>
          {saved.chapter === index ? 'This stop has no downloaded map.' : 'This chapter has no downloaded map.'}
        </Text>
        <ListItem
          onPress={() => {
            if (saved.chapter === index) {
              sceneActionRef.current?.(index, saved.choice ?? 0)
              jumpRef.current?.(saved.choice ?? 0)
            } else go(saved.chapter)
            reader?.showTools(false)
          }}
        >
          {'Go to downloaded map · ' + saved.title}
        </ListItem>
      </FieldGroup.Section>
    )
  const credit = [...new Set(frame.layers.map((l) => l.credit ?? l.style.layer.attribution).filter(Boolean))].join(
    ' · ',
  )
  const comparison = pair ? (
    <FieldGroup.Section title="Downloaded comparison">
      <Menu
        testID="offline-map-view"
        title="Map view"
        options={['Compare maps', ...pair.labels]}
        value={mode === 'split' ? 0 : mode === 'left' ? 1 : 2}
        onChange={(i) => {
          setMode(i === 1 ? 'left' : i === 2 ? 'right' : 'split')
          reader?.showTools(false)
        }}
      />
      <FieldGroup.SectionFooter>
        <Text>Drag the divider to compare the maps or select a side to adjust its layers.</Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  ) : null
  if (split && pair)
    return (
      <>
        {comparison}
        {!publish ? <ProjectViewer display={{ kind: 'comparison', saved: pair }} /> : null}
        {pair.frames.map((f, i) => (
          <FieldGroup.Section key={i} title={pair.labels[i]}>
            <Text>{f.layers.map((l) => l.style.label).join(', ')}</Text>
          </FieldGroup.Section>
        ))}
      </>
    )
  return (
    <>
      {comparison}
      {frame.display ? (
        <ProjectViewer display={frame.display} initiallyOpen={!viewerClosed} onDismiss={() => closeViewer(true)} />
      ) : null}
      {visible.explorer ? <ProjectFeatures frame={visible} host={host} /> : null}
      <FieldGroup.Section title="Downloaded map">
        <Text>{view.title}</Text>
        <Text>{'Tap features to inspect them. ' + offlineMapSummary(saved)}</Text>
        {frame.layers.map(({ style }, i) => (
          <ListItem
            key={i}
            testID={'offline-layer-' + i}
            trailing={hidden.includes(i) ? undefined : <RowIcon name={ROW_ICONS.selected} />}
            onPress={() =>
              set((current) => {
                const h = current[key] ?? NONE
                return { ...current, [key]: h.includes(i) ? h.filter((n) => n !== i) : [...h, i] }
              })
            }
          >
            {style.label}
          </ListItem>
        ))}
        {index === saved.chapter && (saved.omitted || saved.excluded?.length) ? (
          <Text>
            {Array.isArray(saved.excluded) && saved.excluded.length
              ? 'Excluded · ' + saved.excluded.join(', ')
              : 'Some layers could not be saved.'}
          </Text>
        ) : null}
        {credit ? (
          <FieldGroup.SectionFooter>
            <Text>{credit}</Text>
          </FieldGroup.SectionFooter>
        ) : null}
      </FieldGroup.Section>
      <StoryLegend frame={visible} />
    </>
  )
}
