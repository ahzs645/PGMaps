import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useSetUrlParams } from '@/hooks/useUrlState'
import type { BcerGasUnit } from '@/lib/bcer/types'

export type BcerView = 'wells' | 'dashboard' | 'operators' | 'areas' | 'formations'

/** Moves between the explorer's views; every pick lives in the URL so it can be shared. */
export function useBcerNav() {
  const [params] = useSearchParams()
  const row = params.get('row')
  const setParams = useSetUrlParams()
  const go = useCallback(
    (view: BcerView, params: Record<string, string | null> = {}) =>
      setParams({ view: view === 'wells' ? null : view, ...params }),
    [setParams],
  )
  return {
    view: go,
    well: useCallback(
      (waNum: number | null) => {
        const well = waNum == null ? null : String(waNum)
        // A previous table row would reopen its well on reload after a new map or profile pick.
        go('wells', { well, row: row === well ? row : null })
      },
      [go, row],
    ),
    operator: useCallback((id: number | null) => go('operators', { operator: id == null ? null : String(id) }), [go]),
    area: useCallback((code: number | null) => go('areas', { area: code == null ? null : String(code) }), [go]),
    formation: useCallback(
      (code: number | null) => go('formations', { formation: code == null ? null : String(code) }),
      [go],
    ),
  }
}

export type BcerNav = ReturnType<typeof useBcerNav>

const UNIT_KEY = 'pgmaps-bcer-gas-unit'
const UNITS: readonly BcerGasUnit[] = ['km3', 'mcf', 'kmcf']

function storedUnit(): BcerGasUnit {
  try {
    const value = window.localStorage.getItem(UNIT_KEY)
    return UNITS.includes(value as BcerGasUnit) ? (value as BcerGasUnit) : 'km3'
  } catch {
    return 'km3'
  }
}

/** The gas unit, kept across wells and visits as the BCER workbook keeps one presentation unit. */
export function useGasUnit(): [BcerGasUnit, (unit: BcerGasUnit) => void] {
  const [unit, setUnit] = useState<BcerGasUnit>(storedUnit)
  useEffect(() => {
    try {
      window.localStorage.setItem(UNIT_KEY, unit)
    } catch {
      // Private mode: the choice lasts for this visit.
    }
  }, [unit])
  return [unit, setUnit]
}
