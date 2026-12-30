import { useCallback, useEffect, useRef, useState } from 'react'
import { downloadText } from '@/lib/download'
import { bookmark, tour, type Bookmark } from './cameras'
import { decodeTour, encodeTour } from './tourFile'
import type { PresentationOptions } from './types'

export function useTour(options: PresentationOptions) {
  const { mode } = options
  const map = mode === 'map' ? options.map : null
  const [views, setViews] = useState<Record<PresentationOptions['mode'], Bookmark[]>>({ map: [], storm: [] })
  const [choice, setChoice] = useState(0)
  const [timings, setTimings] = useState({ map: 5, storm: 5 })
  const [touring, setTouring] = useState(false)
  const [error, setError] = useState('')
  const active = useRef<(() => void) | null>(null)
  const pending = useRef(0)
  const stops = views[mode]
  const selected = Math.min(choice, stops.length - 1)
  const seconds = timings[mode]

  function setSeconds(value: number) {
    setTimings((current) => ({ ...current, [mode]: value }))
  }

  const stopTour = useCallback(() => {
    active.current?.()
    active.current = null
    setTouring(false)
  }, [])
  useEffect(
    () => () => {
      pending.current++
      stopTour()
      setError('')
    },
    [map, mode, stopTour],
  )

  function add() {
    stopTour()
    const view = bookmark(options)
    if (!view) {
      setError('Wait for the camera to load and try again.')
      return
    }
    setError('')
    setViews({ ...views, [mode]: [...stops, view] })
    setChoice(stops.length)
  }

  function remove() {
    stopTour()
    setViews({ ...views, [mode]: stops.filter((_, i) => i !== selected) })
  }

  function rename(caption: string) {
    setViews({ ...views, [mode]: stops.map((view, i) => (i === selected ? { ...view, caption } : view)) })
  }

  function saveFile() {
    downloadText(encodeTour(stops, seconds), 'pgmaps-' + mode + '-tour.json', 'application/json')
  }

  async function loadFile(file: File) {
    const ticket = ++pending.current
    try {
      if (file.size > 1024 * 1024) throw new Error('Choose a tour file smaller than 1 MB.')
      const loaded = decodeTour(await file.text(), mode)
      if (ticket !== pending.current) return
      stopTour()
      setViews((all) => ({ ...all, [mode]: [...all[mode], ...loaded.stops] }))
      if (!stops.length) setSeconds(loaded.seconds)
      setChoice(stops.length)
      setError('')
    } catch (reason) {
      if (ticket === pending.current) setError(reason instanceof Error ? reason.message : 'Cannot load this tour.')
    }
  }

  function play(route: Bookmark[]) {
    stopTour()
    if (!bookmark(options)) {
      setError('Wait for the camera to load and try again.')
      return
    }
    setError('')
    setTouring(route.length > 1)
    active.current = tour(
      options,
      route,
      seconds,
      () => {
        active.current = null
        setTouring(false)
      },
      route.length > 1 ? setChoice : undefined,
    )
  }

  const caption = touring ? stops[selected]?.caption?.trim() : undefined
  return {
    add,
    remove,
    rename,
    saveFile,
    loadFile,
    play,
    error,
    stops,
    selected,
    setChoice,
    seconds,
    setSeconds,
    touring,
    stopTour,
    caption,
  }
}
