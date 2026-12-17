import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Focus, Minus, Plus, Route } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useRead } from '@/lib/state/web/hooks'
import { interiorAtom } from './state/web'
import { interiorScene } from './interiorScene'
import type { DrawingFloor } from './interiorDrawing'

export default function InteriorExplorer({ code, back }: { code: string; back: () => void }) {
  const { data, error, retry } = useRead(interiorAtom)
  const building = data?.buildings.find((b) => b.code === code)
  const [level, setLevel] = useState('')
  const [arrival, setArrival] = useState('')
  const [mode, setMode] = useState<'3d' | 'plan'>('3d')
  const floor =
    building?.floors.find((f) => f.id === level) ??
    building?.floors.find((f) => f.name === 'Main') ??
    building?.floors[0]
  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b bg-background p-2">
        <Button size="sm" variant="outline" onClick={back}>
          <ArrowLeft />
          {code === '14' ? 'Exterior' : 'Campus'}
        </Button>
        <SegmentedControl
          label="Interior view"
          variant="solid"
          size="sm"
          fullWidth={false}
          value={mode}
          onChange={setMode}
          options={[
            { label: '3D', value: '3d' },
            { label: 'Plan', value: 'plan' },
          ]}
        />
        {building && floor && (
          <SegmentedControl
            label="Drawing level"
            variant="solid"
            size="sm"
            fullWidth={false}
            value={floor.id}
            onChange={(value) => {
              setArrival('')
              setLevel(value)
            }}
            options={building.floors.map((f) => ({ value: f.id, label: f.name.split(' and ')[0] }))}
          />
        )}
      </div>
      {error || (data && !floor) ? (
        <InlineAlert title="Local interior unavailable" tone="warning">
          This review needs the private Reviter export on a loopback development server. Outdoor directions are still
          available.{' '}
          <Button size="xs" onClick={retry}>
            Retry
          </Button>
        </InlineAlert>
      ) : floor ? (
        <FloorReview
          key={floor.id}
          floor={floor}
          plan={mode === 'plan'}
          arrival={arrival}
          floors={building!.floors}
          go={(floorId, id) => {
            setLevel(floorId)
            setArrival(id)
          }}
        />
      ) : (
        <p role="status" className="p-4">
          Opening local drawings…
        </p>
      )}
    </div>
  )
}

const boundary = { assumed: 'Assumed outline', single: 'Drawing outline', shared: 'Shared area', point: 'Label only' }
function FloorReview({
  floor,
  plan,
  arrival,
  floors,
  go,
}: {
  floor: DrawingFloor
  plan: boolean
  arrival: string
  floors: DrawingFloor[]
  go: (floorId: string, id: string) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const scene = useRef<ReturnType<typeof interiorScene> | null>(null)
  const [selection, setSelection] = useState(-1)
  const [link, setLink] = useState(arrival)
  const select = (index: number) => {
    setLink('')
    setSelection(index)
  }
  const stop = floor.connections?.find((c) => c.id === link)
  const target = (id: string) => floors.find((f) => f.id === id)?.name.split(' and ')[0]
  const [unavailable, setUnavailable] = useState(false)
  const active = floor.rooms[selection]
  const sketch = selection === -2
  useEffect(() => {
    const element = host.current!
    try {
      scene.current = interiorScene(
        element,
        floor,
        plan,
        Array.from(element.querySelectorAll<HTMLElement>('[data-room]')),
      )
    } catch {
      queueMicrotask(() => setUnavailable(true))
    }
    return () => {
      scene.current?.dispose()
      scene.current = null
    }
  }, [floor, plan])
  useEffect(() => {
    scene.current?.focus(selection, sketch, link)
  }, [selection, sketch, plan, link])
  return (
    <>
      <div className="flex flex-wrap items-end gap-2 bg-background px-3 pb-2 pt-1">
        <div className="min-w-0 max-w-sm flex-1">
          <SelectField
            label="Find a room"
            value={String(sketch ? -1 : selection)}
            onChange={(e) => select(Number(e.target.value))}
          >
            <option value="-1">All {floor.rooms.length} labels</option>
            {floor.rooms
              .map((r, i) => ({ ...r, i }))
              .sort((a, b) => a.number.localeCompare(b.number))
              .map((r) => (
                <option key={r.i} value={String(r.i)}>
                  {r.number}
                  {r.name && ' · ' + r.name}
                </option>
              ))}
          </SelectField>
        </div>
        {floor.traces.length > 0 && (
          <Button
            size="sm"
            variant={sketch ? 'default' : 'outline'}
            aria-pressed={sketch}
            onClick={() => select(sketch ? -1 : -2)}
          >
            <Route />
            {floor.traces[0].label}
          </Button>
        )}
      </div>
      {!!floor.connections?.length && (
        <div className="flex items-end gap-2 bg-background px-3 pb-2">
          <div className="min-w-0 max-w-sm flex-1">
            <SelectField
              label="Stairs and elevators"
              value={link}
              onChange={(e) => {
                setLink(e.target.value)
                setSelection(-1)
              }}
            >
              <option value="">Inspect assumed floor links</option>
              {floor.connections.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.title} → {target(c.to)}
                </option>
              ))}
            </SelectField>
          </div>
          {stop && (
            <Button size="sm" onClick={() => go(stop.to, stop.id)}>
              Go to {target(stop.to)}
            </Button>
          )}
        </div>
      )}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div className="absolute inset-0" ref={host}>
          {floor.rooms.map((room, i) => (
            <Button
              data-room={room.number}
              size="xs"
              key={i}
              aria-label={room.number + ' ' + room.name}
              aria-pressed={selection === i}
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-md px-1.5 text-[10px] shadow-sm"
              variant={selection === i ? 'default' : 'outline'}
              onClick={() => select(selection === i ? -1 : i)}
            >
              {room.number}
            </Button>
          ))}
        </div>
        {unavailable && (
          <div className="absolute inset-0 bg-background p-4" role="alert">
            Enable WebGL to view this drawing.
          </div>
        )}
        <div className="absolute bottom-3 right-3 flex rounded-lg bg-background shadow">
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Fit level"
            onClick={() => {
              select(-1)
              scene.current?.focus(-1, false)
            }}
          >
            <Focus />
          </Button>
          <Button size="icon-xs" variant="ghost" aria-label="Zoom in" onClick={() => scene.current?.zoom(1.4)}>
            <Plus />
          </Button>
          <Button size="icon-xs" variant="ghost" aria-label="Zoom out" onClick={() => scene.current?.zoom(1 / 1.4)}>
            <Minus />
          </Button>
        </div>
      </div>
      <p className="border-t bg-background px-3 py-2 text-xs text-muted-foreground" role="status">
        {stop
          ? 'Assumed ' + stop.kind + ' · ' + stop.reason + ' Access unverified.'
          : sketch
            ? 'Proposed entrance to reception · Check in before continuing. Verify on site.'
            : active
              ? [active.number, active.name, boundary[active.boundary], active.assumption].filter(Boolean).join(' · ')
              : floor.name + ' · Drawing review · Heights and access unverified'}
      </p>
    </>
  )
}
