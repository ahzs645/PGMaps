import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { PictureScale } from '@/components/ui/map-scale-bar'
import { useElementSize } from '@/hooks/useElementSize'
import type { CityData, XY } from './sceneData'
import { mountCity, type CityScene, type Drawing } from './scene'
import type { CityStart, Relief, Selection } from './cityModel'

export function useScene(
  data: CityData,
  grid: Relief,
  start: CityStart,
  drawing: Drawing,
  onPick: (item: Selection | null, at: XY, pin: boolean) => void,
  recordOpen: boolean,
) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const labels = useRef<HTMLDivElement>(null)
  const tip = useRef<HTMLDivElement>(null)
  const scale = useRef<PictureScale>(null)
  const heading = useRef<HTMLButtonElement>(null)
  const scene = useRef<CityScene | null>(null)
  const [error, setError] = useState(false)
  const [version, restart] = useState(0)
  const [stage, host] = useState<HTMLDivElement | null>(null)
  const { width, height } = useElementSize(stage)
  const lift = recordOpen ? Math.min(height * 0.29, 208) : 0
  const picked = useEffectEvent(onPick)
  const layout = useEffectEvent(() => {
    scene.current?.resize(width, height, lift)
    scene.current?.draw(drawing)
  })
  useEffect(() => {
    const fail = () => setError(true)
    const c = canvas.current
    if (!c || !labels.current || !tip.current || !heading.current) return
    // Give the status and page controls a chance to paint before building the vertex buffers.
    const dom = {
      canvas: c,
      labels: labels.current,
      tip: tip.current,
      heading: heading.current,
      scale: (metresPerPixel: number) => scale.current?.(metresPerPixel),
    }
    const frame = requestAnimationFrame(() => {
      try {
        scene.current = mountCity(dom, data, grid, start, picked, fail)
        layout()
      } catch (cause) {
        console.error('Could not display the city', cause)
        fail()
      }
    })
    return () => {
      cancelAnimationFrame(frame)
      scene.current?.dispose()
      scene.current = null
    }
  }, [data, grid, start, version])
  useEffect(() => {
    scene.current?.resize(width, height, lift)
  }, [width, height, lift])
  useEffect(() => {
    scene.current?.draw(drawing)
  }, [drawing])
  return {
    scene,
    canvas,
    labels,
    tip,
    scale,
    heading,
    host,
    error,
    version,
    retry() {
      setError(false)
      restart((v) => v + 1)
    },
  }
}
