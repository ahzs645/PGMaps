import { Ruler } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NumberField, SelectField } from '@/components/ui/form-field'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
import { digits } from './look'
import { edgesOf, MOST_ZONES, zoneDefaults, type ZoneSettings } from './settings'

/** The shortest zone a person may make, metres. */
const LEAST_M = 1
const tenth = (value: number) => Math.round(value * 10) / 10

/** Where the zones begin and end. Runs are only counted again, so an edge can be moved to see how much it matters. */
export function ZonesButton({
  length,
  zones,
  onZones,
  zone,
  onZone,
}: {
  length: number
  zones: ZoneSettings
  onZones: (zones: ZoneSettings) => void
  /** The zone picked in the panes, from 0. */
  zone: number
  onZone: (zone: number) => void
}) {
  const edges = edgesOf(length, zones)
  const last = edges.length - 2
  const at = Math.min(zone, last)
  const [from, to] = [edges[at], edges[at + 1]]
  const even = (more: Partial<ZoneSettings>) => onZones({ ...zones, ...more, moved: null })
  const move = (index: number, metres: number) =>
    onZones({ ...zones, moved: edges.map((edge, each) => (each === index ? metres : edge)) })
  const field = 'commit' as const
  return (
    <ToolbarPopover
      label="Zones along the creek"
      caption="Zones"
      icon={<Ruler className="size-4" aria-hidden />}
      width={300}
      align="end"
      buttonSize="sm"
    >
      <div className="space-y-3 p-2.5">
        <div className="grid grid-cols-2 gap-x-3 gap-y-2">
          <NumberField
            label="Equal zones"
            min={1}
            max={MOST_ZONES}
            value={zones.count}
            updateOn={field}
            onValueChange={(count) => even({ count: Math.round(count), shift: 0 })}
          />
          <NumberField
            label="Moved down by (m)"
            min={0}
            max={Math.floor(length / zones.count)}
            value={tenth(zones.shift)}
            updateOn={field}
            onValueChange={(shift) => even({ shift })}
          />
        </div>
        <SelectField label="Zone" value={String(at)} onChange={(event) => onZone(Number(event.target.value))}>
          {edges.slice(1).map((end, index) => (
            <option key={index} value={String(index)}>
              {index + 1}: {digits(edges[index])} to {digits(end)} m
            </option>
          ))}
        </SelectField>
        <div className="grid grid-cols-2 gap-x-3 gap-y-2">
          <NumberField
            label="Starts at (m)"
            min={at ? Math.ceil(edges[at - 1] + LEAST_M) : 0}
            max={Math.floor(to - LEAST_M)}
            value={tenth(from)}
            disabled={at === 0}
            updateOn={field}
            onValueChange={(metres) => move(at, metres)}
          />
          <NumberField
            label="Ends at (m)"
            min={Math.ceil(from + LEAST_M)}
            max={at === last ? tenth(length) : Math.floor(edges[at + 2] - LEAST_M)}
            value={tenth(to)}
            disabled={at === last}
            updateOn={field}
            onValueChange={(metres) => move(at + 1, metres)}
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button
            size="xs"
            variant="outline"
            disabled={to - from < 2 * LEAST_M || last >= MOST_ZONES}
            onClick={() =>
              onZones({ ...zones, moved: [...edges.slice(0, at + 1), (from + to) / 2, ...edges.slice(at + 1)] })
            }
          >
            Cut in half
          </Button>
          <Button
            size="xs"
            variant="outline"
            disabled={at === last}
            onClick={() => onZones({ ...zones, moved: edges.filter((_, index) => index !== at + 1) })}
          >
            Join to the next
          </Button>
          <Button size="xs" variant="outline" onClick={() => onZones({ ...zoneDefaults(), follow: zones.follow })}>
            Start over
          </Button>
        </div>
      </div>
    </ToolbarPopover>
  )
}
