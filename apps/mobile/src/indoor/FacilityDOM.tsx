'use dom'

import { useEffect, useRef } from 'react'
import type { DOMProps } from 'expo/dom'
import type { FacilityLevel, FacilitySection } from '@/pages/dev-indoor-maps/facilityRoutes'
import { interiorScene, type StepCards } from '@/pages/dev-indoor-maps/interiorScene'
import { drawingAppearance } from '@/pages/dev-indoor-maps/presentation'
import { roomLabel } from '@/pages/dev-indoor-maps/roomLabels'
import { readFacilityFloors } from '@/pages/dev-indoor-maps/roomAreas'
import drawings from '@/pages/dev-indoor-maps/facility-floors.json?raw'
import cells from '@/pages/dev-indoor-maps/facility-cells.json?raw'
import { useLiveAction } from '../components/useLiveAction'

type Props = {
  dom?: DOMProps
  plan: boolean
  /** Dark appearance draws the whole drawing, paper and labels included, through the shared filter. */
  dark: boolean
  level: FacilityLevel
  room?: string
  section?: FacilitySection
  /** While a step is followed, what its cards cover. */
  cards?: StepCards
  reset: number
  pick(id: string): Promise<void>
  ready(error?: string): Promise<void>
}

// The pinned campus viewer has its own Three.js runtime. Load the secondary
// floor renderer only for buildings 11 and 14, in its own document.
const floors = readFacilityFloors(JSON.parse(drawings), JSON.parse(cells)).buildings.flatMap((b) => b.floors)

export default function FacilityDOM({ plan, dark, level, room, section, cards, reset, pick, ready }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const scene = useRef<ReturnType<typeof interiorScene> | undefined>(undefined)
  const choose = useLiveAction(pick)
  const report = useLiveAction(ready)
  // Expo serializes new objects on each update. Keep the camera when a sheet
  // opens, a search result arrives or a label changes outside the drawing.
  const trace = JSON.stringify(section)
  const covered = cards && cards.top + ' ' + cards.bottom
  const current = useLiveAction(() => ({ section, cards }))
  useEffect(() => {
    const element = host.current!
    try {
      const drawing = floors.find((f) => f.id === level)!
      const names = drawing.rooms.map((item) => roomLabel(item.number, item.name, true))
      const labels = drawing.rooms.map((item, i) => {
        const label = document.createElement('button')
        label.textContent = names[i].text
        label.dataset.rank = names[i].rank
        label.ariaLabel = item.number + ' ' + item.name
        label.onclick = () => void choose(item.number)
        element.append(label)
        return label
      })
      const { section, cards } = current()
      const walk = section?.arrival?.level === level ? section.arrival : section
      const points = walk?.level === level ? walk.points : undefined
      scene.current = interiorScene(
        element,
        { ...drawing, traces: points?.length ? [{ label: 'Walking route', points, rise: walk?.rise }] : [] },
        plan,
        labels,
        names,
      )
      scene.current.focus(
        drawing.rooms.findIndex((item) => item.number === room),
        !!points?.length,
        section?.transfer,
        cards,
      )
      void report()
    } catch {
      void report('The facility drawing could not be displayed.')
    }
    return () => {
      scene.current?.dispose()
      scene.current = undefined
      element.replaceChildren()
    }
  }, [level, plan, room, trace, covered, current, choose, report])
  const fitted = useRef(reset)
  useEffect(() => {
    if (reset !== fitted.current) scene.current?.focus(-1, false)
    fitted.current = reset
  }, [reset])
  const { paper, filter, surface } = drawingAppearance(dark)
  return (
    <>
      <style>{`
      body {margin:0;overflow:hidden;background:${surface}}
      canvas {width:100%;height:100%;display:block}
      button {position:absolute;transform:translate(-50%,-50%);background:white;color:#203f49;border:0;border-radius:6px;padding:4px 6px;font:600 12px system-ui;white-space:pre;transition:opacity .16s}
      button[data-rank=landmark] {font-weight:700;font-size:13px}
    `}</style>
      <div style={{ position: 'fixed', inset: 0, background: paper, filter }}>
        <div ref={host} style={{ position: 'absolute', inset: 0, overflow: 'hidden' }} />
      </div>
    </>
  )
}
