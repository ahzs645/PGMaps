import { useMemo } from 'react'
import { Atom } from 'effect/reactivity'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { shownRead } from '@/lib/state/results'
import { originalStemsAtom, matchedStemsAtom, propertyStemsAtom } from '../../state/web/stems'
import type { InventoryData } from '../types'
import type { Fits } from './scan'

export interface StemScans {
  fits?: Fits
  checked: boolean
  imported: number
  busy: boolean
  error: string
  check?: () => void
  load: (file: File, selected: string) => void
  clearImported: () => void
  cancel: () => void
  reset: () => void
}

// Property and saved inventories can both be mounted while opening a property.
// Each owns a separate matched-file run, and only the saved page owns the core scan.
export function useMatchedStems(owner: object | null, inventory?: InventoryData): StemScans {
  const [state, run] = useOwnedRun(inventory ? matchedStemsAtom : propertyStemsAtom)
  const { data, error } = shownRead(state)
  const fits = data?.owner === owner ? data.fits : undefined
  return {
    fits,
    checked: false,
    imported: Object.keys(fits ?? {}).length,
    busy: state.waiting,
    error,
    load: (file, selected) => {
      if (owner)
        run({
          owner,
          previous: fits,
          job: { file, selected, ids: inventory?.crowns.features.map((t) => t.properties.id) },
        })
    },
    clearImported: () => run(Atom.Reset),
    cancel: () => run(Atom.Interrupt),
    reset: () => run(Atom.Reset),
  }
}

export function useStemScans(inventory: InventoryData): StemScans {
  const [state, run] = useOwnedRun(originalStemsAtom)
  const { data, error } = shownRead(state)
  const saved = data?.owner === inventory ? data.fits : undefined
  const matched = useMatchedStems(inventory, inventory)
  const fits = useMemo(() => (matched.fits ? { ...saved, ...matched.fits } : saved), [saved, matched.fits])
  return {
    ...matched,
    fits,
    checked: !!saved,
    busy: state.waiting || matched.busy,
    error: matched.error || error,
    check: () =>
      run({
        owner: inventory,
        job: {
          scope: {
            run_id: inventory.run_id,
            source_sha256: inventory.source_sha256,
            trees: inventory.crowns.features,
          },
        },
      }),
    cancel: () => (state.waiting ? run(Atom.Interrupt) : matched.cancel()),
    reset: () => {
      run(Atom.Reset)
      matched.reset()
    },
  }
}
