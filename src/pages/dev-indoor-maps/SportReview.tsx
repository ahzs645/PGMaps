import { useState } from 'react'
import { ArrowLeft, Building2, DoorOpen, Footprints, Layers, Route } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { SelectField } from '@/components/ui/form-field'
import { ToggleRow } from '@/components/ui/toggle-row'
import { ZoomablePreview } from '@/components/ui/picture-preview'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useRead } from '@/lib/state/web/hooks'
import { sportPlansAtom } from './state/web'
import { sportGap, sportName } from './sportCentre'
import { distanceText } from './walking'
import terrain from './trail-terrain.json'

export function SportPanel({
  close,
  plans,
  change,
  explore,
  directions,
  example,
  excluded,
  toggle,
}: {
  close: () => void
  plans: boolean
  change: () => void
  explore: () => void
  directions: () => void
  example?: () => void
  excluded: boolean
  toggle: () => void
}) {
  return (
    <>
      <SidebarSection title={sportName} icon={Building2} className="space-y-3">
        <p className="text-sm text-muted-foreground">Building 14 · Charles Jago Northern Sport Centre</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={close}>
            <ArrowLeft /> Campus
          </Button>
          {import.meta.env.DEV && (
            <>
              <Button size="sm" onClick={explore}>
                <Building2 />
                Explore interior
              </Button>
              <Button size="sm" variant="outline" onClick={change}>
                <Layers />
                {plans ? 'Show exterior' : 'Review floor plans'}
              </Button>
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={excluded} onClick={directions}>
            <Route />
            Directions
          </Button>
          {example && (
            <Button variant="outline" size="sm" disabled={excluded} onClick={example}>
              <Footprints />
              From Bookstore
            </Button>
          )}
        </div>
        <p className="text-xs leading-5 text-muted-foreground">
          The 3D view uses the July 2024 LiDAR surface and City outline 187677. Low roofs include the covered approach.
        </p>
      </SidebarSection>
      <SidebarSection title="L02 to the main level" icon={DoorOpen} className="space-y-3">
        <div className="text-sm font-medium">14-200 · Estimated approach · {distanceText(sportGap)}</div>
        <p className="text-xs leading-5 text-muted-foreground">
          The trace ends under the canopy. Modelled ground there is about {terrain.ground.n0009.toFixed(1)} m CGVD2013
          and may be interpolated.
        </p>
        <InlineAlert title="Confirm the entrance" tone="warning">
          The brochure lists an accessible facility. Check the door location, grade, sill and public access on site.
          Routes stop outside.
        </InlineAlert>
        <ToggleRow label="Exclude 14-200 from routes" active={excluded} onClick={toggle} />
      </SidebarSection>
      <SidebarSection title="Floor guide" icon={Layers} className="space-y-2 text-sm">
        <p>
          <strong>Lower</strong> · Field house and three basketball courts
        </p>
        <p>
          <strong>Main</strong> · Lobby, reception and two squash courts
        </p>
        <p>
          <strong>Upper</strong> · Three-lane 280 m track overlooking the courts and field house
        </p>
        <p className="text-xs text-muted-foreground">
          Northern Sport Centre facilities brochure, July 2024, pp. 1–2. Indoor circulation awaits review.
        </p>
      </SidebarSection>
    </>
  )
}

export function SportPlans({ back }: { back: () => void }) {
  const { data, error, retry } = useRead(sportPlansAtom)
  const [level, setLevel] = useState('Main')
  const [room, setRoom] = useState('')
  const plan = data?.find((p) => p.name === level)
  const selected = plan?.labels.find((label) => label.number === room)
  const bounds = selected ? [selected.at[0] - 1300, selected.at[1] - 1100, 2600, 2200] : plan?.bounds
  return (
    <div className="absolute inset-x-0 bottom-0 top-14 flex flex-col gap-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={back}>
          <ArrowLeft />
          Exterior
        </Button>
        {data && (
          <SegmentedControl
            label="Sport Centre level"
            fullWidth={false}
            className="bg-background"
            value={level}
            onChange={(value) => {
              setLevel(value)
              setRoom('')
            }}
            options={data.map((p) => ({ label: p.name, value: p.name }))}
          />
        )}
        {plan && (
          <div className="w-72 max-w-full">
            <SelectField label="Room on this level" value={room} onChange={(event) => setRoom(event.target.value)}>
              <option value="">All {plan.labels.length} labels</option>
              {plan.labels.map((l) => (
                <option key={l.number} value={l.number}>
                  {l.number} · {l.name}
                </option>
              ))}
            </SelectField>
          </div>
        )}
      </div>
      {error ? (
        <InlineAlert tone="warning" title="Local drawings unavailable">
          These plans require the private file and a loopback dev server. You can still explore the exterior.{' '}
          <Button size="xs" onClick={retry}>
            Retry
          </Button>
        </InlineAlert>
      ) : !plan ? (
        <p role="status">Opening local plans…</p>
      ) : (
        <ZoomablePreview
          title="Sport Centre plan"
          wheel="zoom"
          resetKey={level + room}
          className="min-h-0 flex-1"
          stageClassName="bg-white"
          toolbarStart={
            <span className="text-xs font-semibold">
              {level} · {room || '14'}
            </span>
          }
        >
          <svg
            viewBox={bounds?.join(' ')}
            className="h-full w-full"
            role="img"
            aria-label={level + ' level · ' + (selected?.name ?? 'all rooms')}
          >
            <path d={plan.walls} fill="none" stroke="#284961" strokeWidth={1.1} vectorEffect="non-scaling-stroke" />
            {plan.labels.map((label) => {
              const [x, y] = label.at
              const active = room === label.number
              const size = selected ? 42 : 90
              return (
                <g
                  key={label.number}
                  transform={'translate(' + x + ' ' + y + ')'}
                  className="cursor-pointer"
                  onClick={() => setRoom(active ? '' : label.number)}
                >
                  <title>
                    {label.number} · {label.name}
                  </title>
                  <rect
                    width={size * 4.4}
                    height={size * 1.48}
                    x={-size * 2.2}
                    y={-size * 0.74}
                    rx={size / 4}
                    fill={active ? '#ad4309' : '#e0f5f2'}
                  />
                  <text
                    fill={active ? 'white' : '#064e50'}
                    fontWeight="bold"
                    fontSize={size}
                    textAnchor="middle"
                    dominantBaseline="central"
                  >
                    {label.number}
                  </text>
                </g>
              )
            })}
          </svg>
        </ZoomablePreview>
      )}
      <p className="text-xs text-muted-foreground">
        Private drawing review · No indoor directions{level === 'Upper' ? ' · Open to the courts below' : ''}
      </p>
    </div>
  )
}
