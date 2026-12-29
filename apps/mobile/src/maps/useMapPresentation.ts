import { useEffect, useRef, useState, type RefObject } from 'react'
import { useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { mapFrame, panelWidth } from '@/lib/mapApps/interaction'
import type { MapCamera } from '@/lib/mapApps/links'
import type { ViewportBounds } from '@/lib/featureBounds'
import { useLiveAction } from '../components/useLiveAction'
import type { FieldMapHandle } from '../components/FieldMap'
import type { Comparison } from '../projects/ProjectComparison'
import type { StoryLayout } from '@/lib/mapApps/storyNavigation'
import { storyViewport, type PanelHeight, type StoryTour, type ReadingMode } from '../projects/reading'
import { supportsPeek, tableUsesSheet } from '../components/native/Sheet'
import type { Panel } from '../navigation/routes'

export function useMapPresentation(
  map: RefObject<FieldMapHandle | null>,
  panel: Panel | null,
  context: string,
  toolPreview: boolean,
  story: boolean,
  narrative: boolean,
) {
  const { width, height } = useWindowDimensions()
  const safe = useSafeAreaInsets()
  const available = panelWidth(width, height)
  const [split, setSplit] = useState(Math.min(width, height) >= 700)
  const [expanded, setExpanded] = useState(false)
  const [rest, setRest] = useState<{ height: number; top: number }>()
  const [bounds, setBounds] = useState<ViewportBounds>()
  const sequence = useRef(0)
  const isTable = panel === 'table'
  const [fromTable, remember] = useState(false)
  const returning = fromTable && (panel === 'detail' || panel === 'tool' || panel === 'matches')
  // A manual area choice belongs to the current chapter. The next chapter
  // resumes the authored camera, including when both chapters share a view.
  const [{ chapter, area }, setPosition] = useState<{ chapter?: number; area?: MapCamera }>({})
  const exploring = useRef(false)
  const followStory = useLiveAction(() => {
    exploring.current = false
  })
  const go = useLiveAction((chapter?: number) => {
    followStory()
    setPosition({ chapter })
  })
  const [tour, showTour] = useState<StoryTour>()
  const [comparison, showComparison] = useState<Comparison>()
  const [tools, showTools] = useState(false)
  const [layout, configure] = useState<StoryLayout & { articleOnly?: boolean }>()
  const [continuous, readContinuously] = useState(false)
  const [slideHeight, measureSlides] = useState(0)
  const [detent, resize] = useState<PanelHeight>()
  const [preferred, prefer] = useState<ReadingMode>('half')
  const [override, choose] = useState<ReadingMode | 'strip'>()
  // A download preview temporarily replaces the reader. Keep the chapter,
  // area of interest and sheet height in case the user returns to it.
  const preservePosition = story || panel === 'download'
  useEffect(() => {
    if (!preservePosition) {
      go(undefined)
      showTools(false)
      configure(undefined)
      readContinuously(false)
      resize(undefined)
      measureSlides(0)
      prefer('half')
      choose(undefined)
    }
  }, [preservePosition, go])
  const mode = override === 'strip' ? 'half' : (override ?? preferred)
  const storyPane = story && width >= 680 ? available || Math.floor(width * 0.46) : 0
  const peek = story && !storyPane && supportsPeek && height > width
  const minimized = peek && !layout?.articleOnly && override === 'strip'
  // The native toolbar sits below the grabber. Leave equal room under its controls.
  const stripHeight = 78
  const stage =
    peek && narrative
      ? storyViewport(height, safe.top, minimized, tools, layout, continuous, detent, safe.bottom, slideHeight)
      : undefined
  const sideWidth =
    storyPane || (split && (isTable || panel === 'search' || panel === 'detail' || panel === 'matches') ? available : 0)
  const preview =
    isTable ||
    panel === 'search' ||
    panel === 'detail' ||
    panel === 'matches' ||
    panel === 'legend' ||
    (panel === 'tool' && toolPreview)
  // Where the sheet cannot peek (Android), a story is read in the half-height sheet like a preview,
  // so its chapters frame the map above it.
  const storySheet = story && !storyPane && !peek
  const aboveSheet = (preview || storySheet) && (!isTable || tableUsesSheet) && height > width
  const top = minimized
    ? height - stripHeight - safe.bottom
    : rest?.height === height
      ? rest.top
      : (height - safe.top) / 2
  const frame = mapFrame(width, height, sideWidth, stage?.bottom ?? (aboveSheet ? top : undefined))
  const capture = useLiveAction(() => {
    const id = ++sequence.current
    void map.current
      ?.visibleBounds()
      .then((next) => {
        if (id === sequence.current) setBounds(next)
      })
      .catch(() => {
        /* Keep All available if a map is not ready yet. */
      })
  })
  const measure = useLiveAction((y: number) => {
    if (!Number.isFinite(y) || width > height) return
    // SwiftUI also reports every drag frame. These should move the scale only.
    // Changing the resting frame here would change which records are visible.
    if (isTable && !sideWidth && rest?.height === height) {
      map.current?.followTable(y)
      return
    }
    if (y < height * 0.4 || y > height * 0.54) return
    const top = Math.round(y)
    if (isTable && !fromTable && !expanded && rest?.height !== height && !sideWidth) setBounds(undefined)
    setRest((prev) => (prev?.height === height && prev.top === top ? prev : { height, top }))
  })
  const reading = isTable || returning
  useEffect(() => {
    if (!reading) {
      sequence.current++
      setBounds(undefined)
      setExpanded(false)
      remember(false)
    }
  }, [reading])
  useEffect(() => {
    sequence.current++
    setBounds(undefined)
    remember(false)
    setExpanded(false)
  }, [context])
  // Expanding, returning from a row and rotating to read more columns
  // preserve the query. A gesture or explicit layout switch starts a new one.
  useEffect(() => {
    if (isTable && !bounds) capture()
  }, [isTable, bounds, capture, context])
  return {
    frame,
    reader: story
      ? {
          chapter,
          comparison,
          showComparison,
          tour,
          showTour,
          stage,
          configure,
          measureSlides,
          readContinuously,
          resize,
          tools,
          showTools,
          minimized,
          exploring,
          followStory,
          area,
          focusArea: (area: MapCamera, position: ReadingMode = 'half') => {
            followStory()
            setPosition({ chapter, area })
            if (peek) choose(position)
          },
          go,
          prefer,
          mode,
          choose,
          frame,
          peek: peek
            ? {
                minimized,
                stripHeight,
                onChange: () => choose('strip'),
              }
            : undefined,
        }
      : undefined,
    preview,
    sideWidth,
    canSplit: !!available,
    expanded,
    setExpanded,
    measure,
    returning,
    reading,
    bounds,
    rememberTable: () => remember(true),
    onGesture: () => {
      if (story) exploring.current = true
      if (isTable) capture()
    },
    toggleSplit: () => {
      setSplit((value) => !value)
      setBounds(undefined)
    },
  }
}
