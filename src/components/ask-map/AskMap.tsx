import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Maximize2, Minimize2, Play, Sparkles, X } from 'lucide-react'
import { useMediaQuery } from '@pgmaps/geo-toolkit/workspace/useMediaQuery'
import { Button } from '@/components/ui/button'
import { Map, type MapRef } from '@/components/ui/map'
import { useElementSize } from '@/hooks/useElementSize'
import { useIsMobile } from '@/hooks/useIsMobile'
import { suggestNext } from '@/lib/askMap/examples'
import type { Annotation, Box, LayerId, Position } from '@/lib/askMap/types'
import { AskComposer } from './AskComposer'
import { AskLayers } from './AskLayers'
import { AskThread } from './AskThread'
import { MapAnnotations, useFrameAnnotations, type MapInsets } from './MapAnnotations'
import { useAskMap } from './useAskMap'
import { useAskMapTools } from './useAskMapTools'
import './ask-map.css'

export interface AskMapProps {
  center: Position
  zoom: number
  /** Questions to offer before the first one. */
  examples: readonly string[]
  /** A conversation to play from start to end, one question after the other. */
  tour?: readonly string[]
  /** Asked as soon as the map is there (a shared link). */
  initialQuestion?: string
  /** Each question as it is sent, and null when the conversation ends. */
  onAsk?: (question: string | null) => void
}

/** One keystroke of an example typing itself in. */
const KEY_MS = 16
/** Between an answer and the tour's next question: time to read it and look. */
const TOUR_PAUSE_MS = 4200
const GAP = 16
/** The phone sheet's most, as a share of the page (`max-height` in ask-map.css). */
const PHONE_SHEET = 0.52

/** Flies to one annotation; inside the map, where the camera is. */
function AnnotationFlight({ target, insets, calm }: { target: Annotation | null; insets: MapInsets; calm: boolean }) {
  const frame = useFrameAnnotations(insets, calm)
  useEffect(() => {
    if (target) frame([target], target.kind === 'place' ? 14 : 12)
  }, [target, frame])
  return null
}

/** A plain map you can ask: the answer is traced, lettered and labelled on it. */
export function AskMap({ center, zoom, examples, tour, initialQuestion, onAsk }: AskMapProps) {
  const calm = useMediaQuery('(prefers-reduced-motion: reduce)')
  const phone = useIsMobile()
  const [map, setMap] = useState<MapRef | null>(null)
  const panel = useRef<HTMLElement>(null)
  const size = useElementSize(panel)
  const root = useRef<HTMLDivElement>(null)
  const stage = useElementSize(root)
  const [docked, setDocked] = useState(false)
  const [draft, setDraft] = useState('')
  const [highlighted, setHighlighted] = useState<string | null>(null)
  const [target, setTarget] = useState<Annotation | null>(null)
  const [touring, setTouring] = useState(false)
  const typing = useRef<AbortController | null>(null)

  const view = useCallback((): { center: Position; bounds: Box } => {
    if (!map) return { center, bounds: [center[0] - 10, center[1] - 6, center[0] + 10, center[1] + 6] }
    const [at, bounds] = [map.getCenter(), map.getBounds()]
    return {
      center: [at.lng, at.lat],
      bounds: [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()],
    }
  }, [map, center])
  const session = useAskMap(view, calm)
  const { turns, running, annotations, drawing, layers, memory, ask, stop, clearAnnotations, hideLayer, reset } =
    session
  useAskMapTools(session)

  const send = useCallback(
    (question: string) => {
      setDraft('')
      setHighlighted(null)
      onAsk?.(question)
      return ask(question)
    },
    [ask, onAsk],
  )

  /** Give up whatever is typing itself or playing. */
  const interrupt = useCallback(() => {
    typing.current?.abort()
    typing.current = null
    setTouring(false)
  }, [])

  const typeThenSend = useCallback(
    async (questions: readonly string[]) => {
      interrupt()
      const controller = new AbortController()
      typing.current = controller
      const { signal } = controller
      const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
      setTouring(questions.length > 1)
      for (const [index, question] of questions.entries()) {
        if (index) await wait(TOUR_PAUSE_MS)
        for (let length = 2; !calm && !signal.aborted && length < question.length; length += 2) {
          setDraft(question.slice(0, length))
          await wait(KEY_MS * 2)
        }
        if (signal.aborted) return
        setDraft(question)
        if (!calm) await wait(180)
        if (signal.aborted) return
        const reply = await send(question)
        if (signal.aborted || !reply) break
      }
      if (typing.current === controller) interrupt()
    },
    [calm, interrupt, send],
  )
  useEffect(() => () => typing.current?.abort(), [])

  const asked = useRef(false)
  useEffect(() => {
    if (!map || !initialQuestion || asked.current) return
    const timer = setTimeout(() => {
      asked.current = true
      void typeThenSend([initialQuestion])
    }, 0)
    return () => clearTimeout(timer)
  }, [map, initialQuestion, typeThenSend])

  const dock = docked && !phone
  const insets = useMemo<MapInsets>(() => {
    // The sheet grows as the answer arrives, after the camera has left: frame for the height it can reach. The site's own
    // title and search float over the top.
    if (phone) return { top: 104, right: 0, bottom: stage.height * PHONE_SHEET + GAP, left: 0 }
    return { top: 0, right: 0, bottom: 0, left: dock ? 0 : size.width + GAP }
  }, [phone, dock, size.width, stage.height])

  const layersOn = (Object.keys(layers) as LayerId[]).filter((layer) => layers[layer])
  const next = useMemo(
    () =>
      running || touring
        ? []
        : suggestNext(
            memory,
            turns.map(({ question }) => question),
          ),
    [running, touring, memory, turns],
  )
  const started = turns.length > 0
  const suggestion = (question: string) => (
    <button key={question} type="button" className="ask-suggestion" onClick={() => void typeThenSend([question])}>
      {question}
    </button>
  )

  return (
    <div
      ref={root}
      className="ask-map bg-background text-foreground"
      data-layout={dock ? 'docked' : phone ? 'phone' : 'floating'}
    >
      <div className="ask-stage">
        <Map ref={setMap} center={center} zoom={zoom} loader="spinner">
          <AskLayers layers={layers} />
          {annotations.length > 0 && (
            <MapAnnotations
              key={drawing}
              annotations={annotations}
              insets={insets}
              calm={calm}
              highlighted={highlighted}
              onHighlight={setHighlighted}
              onSelect={setTarget}
            />
          )}
          <AnnotationFlight target={target} insets={insets} calm={calm} />
        </Map>
        {annotations.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="ask-clear rounded-full border border-border shadow-md"
            style={{ '--ask-covered': `${insets.left}px` } as React.CSSProperties}
            onClick={clearAnnotations}
          >
            Clear annotations
          </Button>
        )}
      </div>

      <section
        ref={panel}
        data-map-chrome=""
        aria-label="Ask the map"
        className="ask-panel border-border bg-card text-card-foreground"
        data-started={started || undefined}
      >
        <header className="ask-header">
          {!started && <Sparkles className="ask-spark" aria-hidden="true" />}
          <h1 title={started ? turns[0].question : undefined}>{started ? turns[0].question : 'Ask the map'}</h1>
          {started && (
            <>
              {!phone && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={dock ? 'Float the panel' : 'Dock the panel'}
                  title={dock ? 'Float the panel' : 'Dock the panel'}
                  onClick={() => setDocked(!dock)}
                >
                  {dock ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="End the conversation"
                title="End the conversation"
                onClick={() => {
                  interrupt()
                  reset()
                  onAsk?.(null)
                  setDraft('')
                  setDocked(false)
                }}
              >
                <X className="size-4" />
              </Button>
            </>
          )}
        </header>
        {started && (
          <AskThread
            turns={turns}
            links={{
              live: annotations,
              highlighted,
              onHighlight: setHighlighted,
              onSelect: (one) => setTarget({ ...one }),
            }}
          >
            {next.length > 0 && <div className="ask-suggestions">{next.map(suggestion)}</div>}
          </AskThread>
        )}
        <AskComposer
          value={draft}
          onChange={(value) => {
            if (typing.current) interrupt()
            setDraft(value)
          }}
          onSend={() => {
            if (!draft.trim()) return
            interrupt()
            void send(draft.trim())
          }}
          running={running || touring}
          onStop={() => {
            interrupt()
            stop()
            setDraft('')
          }}
          layers={layersOn}
          onHideLayer={hideLayer}
        />
        {!started && (
          <div className="ask-welcome">
            <div className="ask-suggestions">
              {tour && (
                <button type="button" className="ask-suggestion ask-tour" onClick={() => void typeThenSend(tour)}>
                  <Play aria-hidden="true" />
                  Play a road trip, seven questions long
                </button>
              )}
              {examples.map(suggestion)}
            </div>
            <p className="ask-note text-muted-foreground">
              Read by built-in rules, not a language model. Place names you type are looked up on OpenStreetMap.
            </p>
          </div>
        )}
      </section>
    </div>
  )
}
