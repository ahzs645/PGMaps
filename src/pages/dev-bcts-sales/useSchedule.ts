import { useEffect, useState } from 'react'
import { loadLayer, type Layer, type Shape } from './data'

// A failed reference layer must not take the list or the sales charts down.
export function useLayer<K extends Layer>(layer: K, revision: number) {
  const [state, setState] = useState<{ rows: Shape<K>[]; loaded?: Date; error?: string; revision: number }>({
    rows: [],
    revision: -1,
  })
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    loadLayer(layer, signal)
      .then((rows) => {
        if (!signal.aborted) setState({ rows, loaded: new Date(), revision })
      })
      .catch((error) => {
        if (!signal.aborted)
          setState((previous) => ({
            ...previous,
            error: error instanceof Error ? error.message : 'Unavailable',
            revision,
          }))
      })
    return () => controller.abort()
  }, [layer, revision])
  return { ...state, loading: state.revision !== revision }
}
