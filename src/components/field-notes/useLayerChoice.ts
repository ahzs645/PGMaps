import { useEffect, useRef, useState } from 'react'
import type { ChooseLayers, ImportLayer } from '@/lib/fieldNotes/packageReader'

export function useLayerChoice() {
  const [layers, show] = useState<ImportLayer[]>()
  const [selected, set] = useState<string[]>([])
  const pending = useRef<((names: string[]) => void) | undefined>(undefined)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      pending.current?.([])
    }
  }, [])
  const choose: ChooseLayers = (items) =>
    new Promise((resolve) => {
      if (!mounted.current) return resolve([])
      pending.current?.([])
      pending.current = resolve
      set(items.filter((l) => !l.problem).map((l) => l.name))
      show(items)
    })
  function finish(names: string[]) {
    pending.current?.(names)
    pending.current = undefined
    show(undefined)
  }
  return {
    choose,
    review: layers && {
      layers,
      selected,
      toggle: (name: string) =>
        set((names) => (names.includes(name) ? names.filter((v) => v !== name) : [...names, name])),
      cancel: () => finish([]),
      accept: () => finish(selected),
    },
  }
}
