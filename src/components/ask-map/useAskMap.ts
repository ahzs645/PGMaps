import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AskError, loadLayer, type LayerItem } from '@/lib/askMap/sources'
import { planQuestion } from '@/lib/askMap/intent'
import { runPlan, type ToolContext } from '@/lib/askMap/tools'
import type { Annotation, AskMemory, AskReply, LayerId, Plan, ReplyStep } from '@/lib/askMap/types'

export interface Turn {
  id: number
  question: string
  status: 'running' | 'done' | 'stopped' | 'failed'
  steps: ReplyStep[]
  reply?: AskReply
  error?: string
}

export interface AskMapState {
  turns: Turn[]
  running: boolean
  annotations: Annotation[]
  /** Changes with every new set of annotations, so the drawing starts over. */
  drawing: number
  layers: Partial<Record<LayerId, LayerItem[]>>
  memory: AskMemory
}

const EMPTY: AskMapState = { turns: [], running: false, annotations: [], drawing: 0, layers: {}, memory: {} }
/** A layer read again within this long comes from memory. */
const LAYER_FRESH_MS = 5 * 60_000
/** An answer that needed no download still shows what it did, for this long. */
const MIN_TURN_MS = 700
/** The map starts drawing this long before the words arrive. */
const WORDS_AFTER_MAP_MS = 450
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * One conversation with a map. `ask` reads a question with the built-in rules; `run` takes a plan somebody else made (an
 * agent through WebMCP, a language model) and shows it in the same thread. A new question stops the one before it.
 */
export function useAskMap(view: () => ToolContext['view'], calm: boolean) {
  const [state, setState] = useState<AskMapState>(EMPTY)
  const latest = useRef(state)
  useLayoutEffect(() => {
    latest.current = state
  }, [state])
  const running = useRef<AbortController | null>(null)
  const nextId = useRef(1)
  const layerCache = useRef(new Map<LayerId, { at: number; items: Promise<LayerItem[]> }>())

  const readLayer = useCallback((layer: LayerId) => {
    const known = layerCache.current.get(layer)
    if (known && Date.now() - known.at < LAYER_FRESH_MS) return known.items
    // Not tied to one question's signal: the layer outlives the question that turned it on.
    const items = loadLayer(layer, { fetch: window.fetch.bind(window) })
    layerCache.current.set(layer, { at: Date.now(), items })
    items.catch(() => layerCache.current.delete(layer))
    return items
  }, [])

  const stop = useCallback(() => {
    running.current?.abort()
    running.current = null
    setState((was) => ({
      ...was,
      running: false,
      turns: was.turns.map((turn) => (turn.status === 'running' ? { ...turn, status: 'stopped' } : turn)),
    }))
  }, [])

  const run = useCallback(
    async (question: string, plan: Plan): Promise<AskReply | null> => {
      stop()
      const controller = new AbortController()
      running.current = controller
      const { signal } = controller
      const id = nextId.current++
      const patch = (change: Partial<Turn>) =>
        setState((was) => ({
          ...was,
          turns: was.turns.map((turn) => (turn.id === id ? { ...turn, ...change } : turn)),
        }))
      const steps: ReplyStep[] = []
      setState((was) => ({ ...was, running: true, turns: [...was.turns, { id, question, status: 'running', steps }] }))
      const started = Date.now()
      const finish = (change: Partial<Turn>) => {
        if (signal.aborted) return
        running.current = null
        patch(change)
        setState((was) => ({ ...was, running: false }))
      }
      try {
        const reply = await runPlan(plan, {
          fetch: window.fetch.bind(window),
          signal,
          memory: latest.current.memory,
          view: view(),
          readLayer,
          onStep: (step) => {
            if (signal.aborted) return
            steps.push(step)
            patch({ steps: [...steps] })
          },
        })
        const layers: AskMapState['layers'] = {}
        for (const [layer, on] of Object.entries(reply.layers ?? {}) as [LayerId, boolean][])
          layers[layer] = on ? await readLayer(layer) : undefined
        if (!calm) await wait(Math.max(0, MIN_TURN_MS - (Date.now() - started)))
        if (signal.aborted) return null
        setState((was) => ({
          ...was,
          memory: reply.memory,
          layers: { ...was.layers, ...layers },
          ...(reply.annotations && { annotations: reply.annotations, drawing: was.drawing + 1 }),
        }))
        if (!calm && reply.annotations?.length) await wait(WORDS_AFTER_MAP_MS)
        finish({ status: 'done', reply })
        return reply
      } catch (error) {
        if (signal.aborted) return null
        const known = error instanceof AskError
        if (!known) console.error('Ask the map failed', error)
        finish({ status: 'failed', error: known ? error.message : 'Something went wrong reading that. Try again.' })
        return null
      }
    },
    [stop, view, readLayer, calm],
  )

  const ask = useCallback((question: string) => run(question, planQuestion(question, latest.current.memory)), [run])

  const clearAnnotations = useCallback(
    () => setState((was) => ({ ...was, annotations: [], drawing: was.drawing + 1 })),
    [],
  )
  const hideLayer = useCallback(
    (layer: LayerId) => setState((was) => ({ ...was, layers: { ...was.layers, [layer]: undefined } })),
    [],
  )
  /** A fresh conversation on a bare map. */
  const reset = useCallback(() => {
    stop()
    setState((was) => ({ ...EMPTY, drawing: was.drawing + 1 }))
  }, [stop])

  useEffect(() => () => running.current?.abort(), [])

  return useMemo(
    () => ({ ...state, ask, run, stop, clearAnnotations, hideLayer, reset }),
    [state, ask, run, stop, clearAnnotations, hideLayer, reset],
  )
}

export type AskMapSession = ReturnType<typeof useAskMap>
