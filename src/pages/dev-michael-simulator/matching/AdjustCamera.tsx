import { RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DisclosureCard } from '@/components/ui/disclosure'
import { NumberField, StyledSelect } from '@/components/ui/form-field'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { haversineKm } from '@/lib/geo'
import { formatDecimalDegrees } from '@/lib/geo/coordinateFormat'
import type { PhotoPose } from '@/lib/photoMatching/photoPose'
import { alongLeg, legs, locate } from '../core/route'
import { stops } from '../core/trip'
import type { Elevations } from '../state/trip'
import { across, eyeHeight, focalAt, moveAlong, moveTo } from './camera'
import { north, east, south, west } from './terrainElevation'

type Props = {
  pose: PhotoPose
  grid: Elevations
  leg: number
  edit: (pose: PhotoPose, leg?: number) => void
  reset: () => void
}

export function AdjustCamera({ pose, grid, leg, edit, reset }: Props) {
  const fraction = alongLeg(leg, [pose.lng, pose.lat])
  const onLeg = locate(leg, fraction)
  const offKm = haversineKm(pose.lat, pose.lng, onLeg.lat, onLeg.lng)
  const set = (changes: Partial<PhotoPose>) => edit({ ...pose, ...changes })
  const field = (label: string, key: 'bearing' | 'pitch' | 'roll' | 'hfov', min: number, max: number) => {
    const n = key === 'hfov' ? across(pose) : pose[key]
    return (
      <NumericRangeField
        label={label}
        min={min}
        max={max}
        step={0.1}
        unit="°"
        value={n}
        display={n.toFixed(1) + '°'}
        onChange={(value) => set(key === 'hfov' ? { focalPx: focalAt(pose.width, value) } : { [key]: value })}
      />
    )
  }
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Camera</h3>
        <Button size="xs" touchSize="default" variant="outline" onClick={reset}>
          <RotateCcw />
          Reset to route
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {field('Heading', 'bearing', 0, 360)}
        {field('Lens across', 'hfov', 3, 150)}
        {field('Tilt', 'pitch', -90, 90)}
        {field('Roll', 'roll', -90, 90)}
      </div>
      <DisclosureCard title="Move camera" summary={formatDecimalDegrees(pose.lng, pose.lat, 3)}>
        <label className="flex min-w-0 flex-col gap-1">
          Place at a stop
          <StyledSelect
            aria-label="Place at a stop"
            placeholder="Choose a stop"
            searchPlaceholder="Find a town, camp or repair"
            value=""
            onValueChange={(value) => {
              const index = Number(value)
              edit(moveAlong(pose, grid, index, 1), index)
            }}
          >
            {stops.map((s, i) => (
              <option key={s.id} value={i}>
                {s.name}
              </option>
            ))}
          </StyledSelect>
        </label>
        {legs[leg].length > 0 && !legs[leg].transfer && (
          <>
            <NumericRangeField
              label="Along this leg"
              value={fraction * 100}
              min={0}
              max={100}
              step={0.1}
              unit="%"
              display={(fraction * 100).toFixed(1) + '%'}
              onChange={(value) => edit(moveAlong(pose, grid, leg, value / 100))}
            />
            <p className="text-xs text-muted-foreground">
              From {stops[leg - 1]?.name} to {stops[leg].name}.
              {offKm > 0.1 ? ' Moving this slider returns to the route.' : ''}
            </p>
          </>
        )}
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            label="Longitude"
            value={pose.lng}
            min={west}
            max={east}
            step={0.001}
            precision={5}
            updateOn="commit"
            onValueChange={(lng) => edit(moveTo(pose, grid, { lng, lat: pose.lat }))}
          />
          <NumberField
            label="Latitude"
            value={pose.lat}
            min={south}
            max={north}
            step={0.001}
            precision={5}
            updateOn="commit"
            onValueChange={(lat) => edit(moveTo(pose, grid, { lng: pose.lng, lat }))}
          />
        </div>
        <NumberField
          label="Eye height above ground"
          unit="m"
          value={eyeHeight(pose, grid)}
          min={0.1}
          max={5000}
          step={0.1}
          precision={1}
          updateOn="commit"
          onValueChange={(height) => set({ altitudeMeters: grid.at(pose.lng, pose.lat) + height })}
        />
        <p className="text-xs text-muted-foreground">
          USGS 3DEP terrain at this spot is approximately {Math.round(grid.at(pose.lng, pose.lat)).toLocaleString()} m
          above sea level.
        </p>
      </DisclosureCard>
    </>
  )
}
