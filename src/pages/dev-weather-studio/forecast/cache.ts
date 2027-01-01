import type { MiltonWindRun } from './milton'
import type { NativeSlice } from './nativeGrid'
import type { ForecastRun } from './types'

interface ForecastGrids {
  live: Map<string, { run: ForecastRun; expires: number }>
  replay?: ForecastRun
  interior?: ForecastRun
  bcReplay?: ForecastRun
  milton?: MiltonWindRun
  native?: { key: string; run: ForecastRun; slices: NativeSlice[] }
  hrdps?: { key: string; expires: number; run: ForecastRun }
}

let grids: ForecastGrids = { live: new Map() }
let users = 0

/** Each loader captures its cache before awaiting data. A late completion
 * from a closed studio cannot repopulate the next visit's cache. */
export function forecastGrids() {
  return grids
}

/** Count mounted studios, including ones temporarily displaying the city.
 * Wait for same-turn remounts (including React Strict Mode) before releasing. */
export function retainForecastGrids() {
  users++
  let released = false
  return () => {
    if (released) return
    released = true
    if (--users === 0) {
      queueMicrotask(() => {
        if (users === 0) grids = { live: new Map() }
      })
    }
  }
}
