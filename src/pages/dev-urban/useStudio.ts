import { useEffect, useRef, useState } from 'react'
import { buildingChange, createFootprintClipper } from '@pgmaps/geo-toolkit/planning'
import { commitEdit, editHistory, redoEdit, undoEdit } from '@pgmaps/geo-toolkit/projects'
import { CIVIC_BOUNDS, ROOF_BOUNDS, loadCivic, loadContext, loadDowntown, loadRoofs } from './data'
import { boundsPolygon, createStudy, intersectionAreaM2 } from './study'
import { readScenario } from './validation'
import type { ContextData, SiteBuilding, UrbanScenario } from './types'

const INITIAL: UrbanScenario = {
  site: boundsPolygon(ROOF_BOUNDS),
  baseline: [],
  proposed: [],
  floorHeightM: 3.2,
  corridor: null,
}

function studioSnapshots() {
  // One cache per workspace. All published inventories and geometries are immutable.
  const clip = createFootprintClipper(intersectionAreaM2)
  return (scenario: UrbanScenario) => ({ scenario, study: createStudy(scenario, clip) })
}
function sameInventory(a: SiteBuilding[], b: SiteBuilding[]) {
  return (
    a === b ||
    (a.length === b.length &&
      a.every(
        (record, i) => record === b[i] || (record.id === b[i].id && buildingChange(record, b[i]) === 'unchanged'),
      ))
  )
}

function unchanged(a: UrbanScenario, b: UrbanScenario) {
  return (
    a.floorHeightM === b.floorHeightM &&
    (a.site === b.site || JSON.stringify(a.site.coordinates) === JSON.stringify(b.site.coordinates)) &&
    (a.corridor === b.corridor || JSON.stringify(a.corridor) === JSON.stringify(b.corridor)) &&
    (a.fixedStreets === b.fixedStreets || JSON.stringify(a.fixedStreets) === JSON.stringify(b.fixedStreets)) &&
    sameInventory(a.baseline, b.baseline) &&
    sameInventory(a.proposed, b.proposed)
  )
}

function errorText(reason: unknown) {
  return reason instanceof Error ? reason.message : 'The study could not be updated.'
}

const inventories = { campus: loadRoofs, downtown: loadDowntown, civic: loadCivic }
export type StudioExample = keyof typeof inventories | 'empty'

export function useStudio(needContext: boolean) {
  const [snapshot] = useState(studioSnapshots)
  const [history, setHistory] = useState(() => editHistory(snapshot(INITIAL)))
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [context, setContext] = useState<ContextData | null>(null)
  const [unavailable, setUnavailable] = useState<(keyof ContextData)[]>([])
  const [retry, setRetry] = useState(0)
  const request = useRef<symbol | null>(null)
  const { scenario, study } = history.current

  useEffect(() => {
    if (!needContext) return
    let cancelled = false
    loadContext()
      .then(({ data, unavailable }) => {
        if (cancelled) return
        setContext(data)
        setUnavailable(unavailable)
      })
      .catch(() => {
        if (!cancelled) setUnavailable(['streets', 'trees', 'stops', 'parks', 'cycling'])
      })
    return () => {
      cancelled = true
    }
  }, [retry, needContext])

  function replace(next: UrbanScenario, reset = false) {
    const parsed = readScenario(next, scenario)
    // A repeated field commit should preserve a redo branch after an undo.
    const value = !reset && unchanged(scenario, parsed) ? history.current : snapshot(parsed)
    request.current = null
    setLoading(false)
    setError('')
    setHistory((current) => (reset ? editHistory(value) : commitEdit(current, value)))
  }

  function navigateHistory(direction: 'undo' | 'redo') {
    request.current = null
    setLoading(false)
    setError('')
    setHistory(direction === 'undo' ? undoEdit : redoEdit)
  }

  function commit(next: UrbanScenario) {
    try {
      replace(next)
      return true
    } catch (reason) {
      setError(errorText(reason))
      return false
    }
  }

  useEffect(() => {
    const key = Symbol()
    request.current = key
    loadRoofs()
      .then((buildings) => {
        if (key !== request.current) return
        const initial = readScenario({ ...INITIAL, baseline: buildings, proposed: buildings })
        setHistory(editHistory(snapshot(initial)))
      })
      .catch((reason) => {
        if (key === request.current) setError(`${errorText(reason)} Draw your own buildings or open another inventory.`)
      })
      .finally(() => {
        if (key === request.current) setLoading(false)
      })
    return () => {
      request.current = null
    }
  }, [snapshot])

  async function example(key: StudioExample) {
    const token = Symbol()
    request.current = token
    setLoading(true)
    setError('')
    try {
      const buildings = key === 'empty' ? [] : await inventories[key]()
      if (token !== request.current) return false
      const site = key === 'empty' ? scenario.site : boundsPolygon(key === 'campus' ? ROOF_BOUNDS : CIVIC_BOUNDS)
      replace({ ...scenario, site, baseline: buildings, proposed: buildings, corridor: null, fixedStreets: [] })
      return true
    } catch (reason) {
      if (token === request.current) setError(errorText(reason))
      return false
    } finally {
      if (token === request.current) setLoading(false)
    }
  }

  return {
    study,
    scenario,
    loading,
    error,
    setError,
    commit,
    replace,
    example,
    context,
    unavailable,
    retry: () => setRetry((n) => n + 1),
    undo: history.past.length ? () => navigateHistory('undo') : undefined,
    redo: history.future.length ? () => navigateHistory('redo') : undefined,
  }
}
