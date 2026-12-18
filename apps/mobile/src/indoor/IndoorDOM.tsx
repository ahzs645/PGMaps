'use dom'

import { useEffect, useRef, useState } from 'react'
import type { DOMProps } from 'expo/dom'
import type { Floor, Visitor } from '@/pages/dev-indoor-maps/campus'
import { indoors, searchCampus, type Journey } from '@/pages/dev-indoor-maps/campusJourney'
import { drawingAppearance } from '@/pages/dev-indoor-maps/presentation'
import { visitorLabels } from '@/pages/dev-indoor-maps/roomLabels'
import { campusData, itinerary, loadCampus, located, solve } from './campus'
import { type SceneEvent, type Command } from './model'
import { openVisitor } from './visitor'

type Props = {
  dom?: DOMProps
  plan: boolean
  /** Dark appearance draws the whole drawing, paper included, through the shared filter. */
  dark: boolean
  query: string
  command?: { id: number; action: Command }
  load(): Promise<string>
  report(event: SceneEvent): Promise<void>
}

function mount(host: HTMLElement, campus: ReturnType<typeof loadCampus>, send: (event: SceneEvent) => void) {
  let route: Journey | undefined
  let request: AbortController | undefined
  let level: Floor = '1'
  let plan = false
  let guiding = false
  /** A followed step brings its own angle; the drawing's returns with the end of it. */
  function follow(next: boolean) {
    if (guiding === next) return
    guiding = next
    if (!next) view.setPlan(plan)
  }
  const view: Visitor = campus.mount(
    host,
    (status) => send({ type: 'status', status }),
    (place) => send({ type: 'pick', place: located(place) }),
    (next) => send({ type: 'floor', level: (level = next) }),
    (drawing) => send({ type: 'ready', data: campusData(campus, drawing) }),
    visitorLabels((floor, number) => campus.directory.pick(number, floor)?.description),
  )
  // The visitor marks its host `data-layer="interior"` once rooms are drawn rather than the outline.
  let rooms = false
  const layers = new MutationObserver(() => {
    const drawn = (host.querySelector<HTMLElement>('[data-layer]') ?? host).dataset.layer === 'interior'
    if (drawn !== rooms) send({ type: 'rooms', drawn: (rooms = drawn) })
  })
  layers.observe(host, { attributes: true, subtree: true, attributeFilter: ['data-layer'] })

  function clear() {
    request?.abort()
    request = undefined
    route = undefined
    view.clearRoute()
    follow(false)
  }
  return {
    dispose() {
      layers.disconnect()
      request?.abort()
      view.dispose()
      host.replaceChildren()
    },
    mode(value: boolean) {
      plan = value
      if (!guiding) view.setPlan(value)
    },
    search(query: string) {
      send({
        type: 'results',
        query,
        places: query.trim() ? searchCampus(campus, query).slice(0, 35).map(located) : [],
      })
    },
    async run({ id, action }: NonNullable<Props['command']>) {
      switch (action.type) {
        case 'route': {
          clear()
          const controller = new AbortController()
          request = controller
          try {
            const trip = await solve(campus, view, action.input, controller.signal)
            if (controller.signal.aborted) return
            if (!trip.steps.length) throw Error('Choose two different destinations.')
            route = trip
            trip.show()
            send({ type: 'route', id, trip: itinerary(trip, action.input) })
          } catch (error) {
            if (!controller.signal.aborted)
              send({ type: 'route', id, error: error instanceof Error ? error.message : 'No route available.' })
          }
          break
        }
        case 'show':
          route?.show(action.index, action.guide)
          follow(!!action.guide)
          break
        case 'clear':
          clear()
          break
        case 'path':
          send({ type: 'pick', place: campus.network.onEdge(action.edge, action.point) })
          break
        case 'fit':
          view.fit()
          break
        case 'floor':
          clear()
          // The floor already open may still be under the roofs, when only a closer view shows it.
          if (action.level === level && !rooms) view.zoom(2)
          view.setFloor(action.level)
          break
        case 'building':
          clear()
          view.focusBuilding(action.id)
          break
        case 'focus':
          clear()
          if (indoors(action.place)) view.focus(action.place.key)
          break
      }
    },
  }
}

export default function IndoorDOM({ load, report, plan, dark, query, command }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const [scene, setScene] = useState<ReturnType<typeof mount>>()
  const latest = useRef(report)
  latest.current = report
  const fail = (error: unknown) =>
    void latest.current({
      type: 'failure',
      message: error instanceof Error ? error.message : 'Unable to load the campus map.',
    })
  useEffect(() => {
    const lifetime = new AbortController()
    let current: ReturnType<typeof mount> | undefined
    const send = (event: SceneEvent) => {
      if (!lifetime.signal.aborted) void latest.current(event)
    }
    void load()
      .then((data) => openVisitor(data, lifetime.signal))
      .then(({ campus, notices }) => {
        if (lifetime.signal.aborted) return
        current = mount(host.current!, loadCampus(campus), send)
        send({ type: 'notices', text: notices })
        setScene(current)
      })
      .catch((error) => {
        if (!lifetime.signal.aborted) fail(error)
      })
    return () => {
      current?.dispose()
      lifetime.abort()
    }
  }, [])
  useEffect(() => scene?.mode(plan), [scene, plan])
  useEffect(() => scene?.search(query), [scene, query])
  const id = command?.id
  useEffect(() => {
    if (scene && command) void scene.run(command).catch(fail)
  }, [scene, id])
  const { paper, filter, surface } = drawingAppearance(dark)
  return (
    <>
      <style>{`body {margin:0;overflow:hidden;background:${surface}}`}</style>
      <div style={{ position: 'fixed', inset: 0, background: paper, filter }}>
        <div ref={host} style={{ position: 'absolute', inset: 0, overflow: 'hidden' }} />
      </div>
    </>
  )
}
