import { useState } from 'react'
import type { NetworkSlopes } from './campusGround'
import { SlopeKey } from './WalkSlope'
import { Layers } from 'lucide-react'
import { CheckboxField, SelectField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { ExternalLink } from '@/components/ui/text-button'
import { MapLineLayer, MapFillLayer, MapCircleLayer } from '@/components/ui/map-layers'
import overlapUrl from './unbc-road-overlaps.geojson?url'
import roadsUrl from './unbc-roads.geojson?url'
import winterUrl from './unbc-winter.geojson?url'

const snow = [
  ['#ef324b', 'Residences, childcare, Library ramps and stairs, McCaffray south'],
  ['#ffbe00', 'Sport Centre west, parking sidewalks, Lot C, bus stop to west entrance'],
  ['#1ab862', 'Bus loop to University Way, Library drop-off and childcare paths'],
  ['#00badd', 'Remaining walks, exits, fire lanes and hydrants'],
]
const roads = [
  ['road', '#7751cb', 'University Way, Ring Road, Ceremonial Road and Residence Court'],
  ['parking', '#4477b5', 'Parking aisles'],
  ['loop', '#c93d89', 'Ceremonial Loop · one-way bus area'],
  ['service', '#95714a', 'Driveways and service access'],
  ['track', '#71717a', 'Ring Road track sections · check access'],
]
const roadColor = ['match', ['get', 'category'], ...roads.flatMap(([id, color]) => [id, color]), '#71717a']
const snowColor = ['match', ['get', 'priority'], ...snow.flatMap(([color], i) => [i + 1, color]), '#00badd']
const facilities = 'https://www.unbc.ca/facilities/snow-and-ice-removal'

export function useAccessLayers() {
  const [priority, setPriority] = useState('off')
  const [vehicles, setVehicles] = useState(false)
  const [overlaps, setOverlaps] = useState(false)
  // On from the start: how steep a path is matters before which path it is.
  const [slope, setSlope] = useState(true)
  return { slope, setSlope, priority, setPriority, vehicles, setVehicles, overlaps, setOverlaps }
}
type Access = ReturnType<typeof useAccessLayers>
export function AccessLayers({ access: { priority, vehicles, overlaps }, walk }: { access: Access; walk: boolean }) {
  const show = ['==', ['get', 'priority'], Number(priority)]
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
      {priority !== 'off' && (
        <MapFillLayer
          data={winterUrl}
          layerOrder={15}
          fillColor={snowColor}
          fillOpacity={priority === 'all' ? 0.74 : ['case', show, 0.83, 0]}
          lineColor={snowColor}
          lineOpacity={1}
          lineWidth={priority === 'all' ? 2 : ['case', show, 2.5, 0]}
          interactive={false}
        />
      )}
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
  return (
    <SidebarSection icon={Layers} title="Campus layers" className="space-y-3">
      {walk && <CheckboxField label="Path slope" checked={slope} onCheckedChange={setSlope} />}
      {walk && slope && slopes && <SlopeKey metres={slopes.metres} />}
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
              19 red points are possible crossings. Five grey points are shallow overlaps. Check markings and curb cuts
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
        {snow.map(([color], i) => (
          <option key={color} value={String(i + 1)}>
            Priority {i + 1}
          </option>
        ))}
      </SelectField>
      {priority !== 'off' && (
        <div className="space-y-2 text-xs leading-5">
          {snow.map(
            ([color, description], i) =>
              (priority === 'all' || priority === String(i + 1)) && (
                <div key={color} className="flex gap-2">
                  <span className="mt-1 size-3 shrink-0 rounded-sm" style={{ backgroundColor: color }} />
                  <span>
                    <strong>P{i + 1}</strong> · {description}
                  </span>
                </div>
              ),
          )}
          <p>
            Crews may clear and sand P1 and P2 repeatedly before P3. The 2019 bands are approximate. They include stairs
            and service areas. Current conditions and step-free access are unknown.
          </p>
          <ExternalLink href={facilities}>UNBC Facilities · 2019 snow priorities</ExternalLink>
        </div>
      )}
    </SidebarSection>
  )
}
