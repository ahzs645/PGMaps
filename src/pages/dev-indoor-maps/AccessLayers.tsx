import { useMemo, useState } from 'react'
import type { NetworkSlopes } from './campusGround'
import { SlopeKey } from './WalkSlope'
import { Layers } from 'lucide-react'
import { CheckboxField, SelectField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { ExternalLink } from '@/components/ui/text-button'
import { MapLineLayer, MapCircleLayer } from '@/components/ui/map-layers'
import { useRead } from '@/lib/state/web/hooks'
import type { SnowPriority } from './pathEditsFile'
import { isRoad, snowColours, snowCovers, snowLines, snowPage, snowPriorities } from './snow'
import { SnowLayers } from './SnowLayers'
import { snowRoadsAtom, snowRoadsIdle } from './state/web'
import type { Walking } from './walking'
import overlapUrl from './unbc-road-overlaps.geojson?url'
import roadsUrl from './unbc-roads.geojson?url'

const roads = [
  ['road', '#7751cb', 'University Way, Ring Road, Ceremonial Road and Residence Court'],
  ['parking', '#4477b5', 'Parking aisles'],
  ['loop', '#c93d89', 'Ceremonial Loop · one-way bus area'],
  ['service', '#95714a', 'Driveways and service access'],
  ['track', '#71717a', 'Ring Road track sections · check access'],
]
const roadColor = ['match', ['get', 'category'], ...roads.flatMap(([id, color]) => [id, color]), '#71717a']

export function useAccessLayers() {
  const [priority, setPriority] = useState('off')
  const [vehicles, setVehicles] = useState(false)
  const [overlaps, setOverlaps] = useState(false)
  // On from the start: how steep a path is matters before which path it is.
  const [slope, setSlope] = useState(true)
  return { slope, setSlope, priority, setPriority, vehicles, setVehicles, overlaps, setOverlaps }
}
type Access = ReturnType<typeof useAccessLayers>
export function AccessLayers({
  access: { priority, vehicles, overlaps },
  walk,
  network,
  edges,
}: {
  access: Access
  walk: boolean
  network: Walking
  /** The paths as this map draws them, by stretch. */
  edges: GeoJSON.FeatureCollection<GeoJSON.LineString>
}) {
  const { snow } = network
  const cleared = priority !== 'off' && !!snow
  const onRoads = cleared && Object.keys(snow.sections).some(isRoad)
  const { data: snowRoads } = useRead(onRoads ? snowRoadsAtom : snowRoadsIdle)
  const lines = useMemo(() => {
    if (!cleared) return undefined
    const drawn = new Map(edges.features.map((f) => [f.properties?.id as string, f.geometry.coordinates]))
    return snowLines(network, snow, snowRoads, (edge) => drawn.get(edge))
  }, [cleared, network, snow, snowRoads, edges])
  return (
    <>
      {vehicles && (
        <>
          <MapLineLayer
            sourceKey="unbc-roads"
            data={roadsUrl}
            layerOrder={11}
            width={7}
            color="#ffffff"
            opacity={0.9}
            interactive={false}
          />
          <MapLineLayer
            sourceKey="unbc-roads"
            data={roadsUrl}
            layerOrder={12}
            width={4}
            color={roadColor}
            opacity={1}
            interactive={false}
          />
        </>
      )}
      {walk && vehicles && overlaps && (
        <MapCircleLayer
          data={overlapUrl}
          layerOrder={29}
          radius={5}
          strokeColor="#fff"
          strokeWidth={2}
          color={['case', ['>=', ['get', 'angle_deg'], 45], '#a10842', '#314655']}
          hoverHtml={(props) =>
            Number(props.angle_deg) >= 45
              ? 'Possible road crossing · Check for a crosswalk'
              : 'Shallow intersection · Check alignment'
          }
        />
      )}
      {lines && <SnowLayers data={lines} only={priority === 'all' ? undefined : (Number(priority) as SnowPriority)} />}
    </>
  )
}

export function AccessPanel({
  access: { slope, setSlope, priority, setPriority, vehicles, setVehicles, overlaps, setOverlaps },
  walk,
  slopes,
}: {
  access: Access
  walk: boolean
  slopes?: NetworkSlopes
}) {
  // Both colour the same lines, so one gives way.
  const snowy = priority !== 'off'
  return (
    <SidebarSection icon={Layers} title="Campus layers" className="space-y-3">
      {walk && (
        <CheckboxField
          label="Path slope"
          description={snowy ? 'Comes back when snow clearing is off.' : undefined}
          checked={slope && !snowy}
          disabled={snowy}
          onCheckedChange={setSlope}
        />
      )}
      {walk && slope && !snowy && slopes && <SlopeKey metres={slopes.metres} />}
      <CheckboxField label="Roads and parking aisles" checked={vehicles} onCheckedChange={setVehicles} />
      {vehicles && (
        <div className="space-y-2 text-xs leading-5">
          {roads.map(([id, color, label]) => (
            <div key={id} className="flex gap-2">
              <span style={{ backgroundColor: color }} className="mt-2 h-1 w-5 shrink-0 rounded-full" />
              {label}
            </div>
          ))}
          <p>
            Vehicle reference only. Follow signs for bus areas, restricted drives and fire lanes. Keep cars off
            sidewalks. Winter parking closes from 1 to 7:30 a.m.
          </p>
          {walk && (
            <CheckboxField label="Flag walking and road overlaps" checked={overlaps} onCheckedChange={setOverlaps} />
          )}
          {walk && overlaps && (
            <p>
              20 red points are possible crossings. Six grey points are shallow overlaps. Check markings and curb cuts
              on site.
            </p>
          )}
          <ExternalLink href="https://www.unbc.ca/parking/driver-responsibility">
            UNBC driving and parking rules
          </ExternalLink>
          <div>
            <ExternalLink href="https://www.openstreetmap.org/copyright">
              © OpenStreetMap contributors · ODbL
            </ExternalLink>
          </div>
        </div>
      )}
      <SelectField label="Snow clearing priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
        <option value="off">Off</option>
        <option value="all">All four priorities</option>
        {snowPriorities.map((p) => (
          <option key={p} value={String(p)}>
            Priority {p}
          </option>
        ))}
      </SelectField>
      {snowy && (
        <div className="space-y-2 text-xs leading-5">
          {snowPriorities.map(
            (p) =>
              (priority === 'all' || priority === String(p)) && (
                <div key={p} className="flex gap-2">
                  <span
                    style={{ backgroundColor: snowColours[p].line, color: snowColours[p].text }}
                    className="mt-0.5 h-4 shrink-0 rounded px-1 text-center font-bold leading-4"
                  >
                    P{p}
                  </span>
                  <span>{snowCovers[p]}</span>
                </div>
              ),
          )}
          <p>Lower numbers are cleared first. Crews may clear and sand P1 and P2 again before P3.</p>
          <ExternalLink href={snowPage}>UNBC Facilities · Snow and ice removal</ExternalLink>
        </div>
      )}
    </SidebarSection>
  )
}
