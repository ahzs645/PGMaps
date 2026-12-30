import { useEffect, useMemo, useState } from 'react'
import { cityGrid } from './grid'
import { loadCity } from './sites'
import type { CityLocation, CitySite, CityScenario, CityGrid } from './types'
import { lastTick, type CityRequest, type Simulation } from './scenario'

export function useSite(location: CityLocation) {
  const [result, setResult] = useState<{ location: CityLocation; site?: CitySite; error?: string }>()
  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    loadCity(location, signal)
      .then((site) => {
        if (!signal.aborted) setResult({ location, site })
      })
      .catch((error) => {
        if (!signal.aborted)
          setResult({ location, error: error instanceof Error ? error.message : 'The city map could not be loaded.' })
      })
    return () => controller.abort()
  }, [location])
  const current = result?.location === location ? result : undefined
  const site = current?.site
  const grid = useMemo(() => (site ? cityGrid(site) : null), [site])
  return { site, grid, error: current?.error }
}

const quake = { mode: 'quake' } as const
export function useSimulation(grid: CityGrid | null, s: CityScenario) {
  const { mode, direction, rain, loss } = s
  const request = useMemo<CityRequest | null>(() => {
    if (!grid || mode === 'quake') return null
    return mode === 'wind' ? { mode, grid, direction } : { mode, grid, rain, loss }
  }, [grid, mode, direction, rain, loss])
  const [result, setResult] = useState<{ request: CityRequest; data?: Simulation; error?: string }>()
  useEffect(() => {
    if (!request) return
    let worker: Worker | undefined
    const fail = () => {
      worker?.terminate()
      setResult({
        request,
        error: 'The browser could not calculate this scenario. Choose another setting or reload the site.',
      })
    }
    // A new direction invalidates the field. Background speed only scales it.
    const start = setTimeout(() => {
      try {
        worker = new Worker(new URL('./scenario.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = ({ data }: MessageEvent<Simulation>) => {
          setResult({ request, data })
          worker?.terminate()
        }
        worker.onerror = fail
        worker.onmessageerror = fail
        worker.postMessage(request)
      } catch {
        fail()
      }
    }, 100)
    return () => {
      clearTimeout(start)
      worker?.terminate()
    }
  }, [request])
  if (grid && mode === 'quake') return { data: quake, error: undefined }
  return result?.request === request ? result : { data: undefined, error: undefined }
}

export function useCityClock(mode: CityScenario['mode'], ready: boolean) {
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [rate, setRate] = useState(1)
  const [time, setTime] = useState(0)
  const end = lastTick(mode)
  useEffect(() => {
    if (!ready || !playing) return
    let previous = performance.now()
    let handle: number
    function animate(ms: number) {
      const dt = ms - previous
      if (dt > 1000 / 30) {
        setTime((t) => (t + (Math.min(dt, 300) * rate) / 1000) % end)
        previous = ms
      }
      handle = requestAnimationFrame(animate)
    }
    handle = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(handle)
  }, [end, playing, rate, ready])
  function seek(t: number) {
    setPlaying(false)
    setTime(Math.max(0, Math.min(end, t)))
  }
  return { time, end, rate, setRate, seek, setTime, playing, setPlaying }
}
export type CityClock = ReturnType<typeof useCityClock>
