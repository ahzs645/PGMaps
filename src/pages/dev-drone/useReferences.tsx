import { useMemo, useState } from 'react'
import { MapPinned } from 'lucide-react'
import { LayerListItem, LayerSwatch } from '@/components/ui/layer-list-item'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { SelectField } from '@/components/ui/form-field'
import { MapFillLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml, mapPopupHtml } from '@/components/ui/map-tooltip-card'
import { AIRSPACE_TYPES, selectAirspace, overlaps, type Volumes, type Parks } from './aviation'
import { useSnapshot } from './useFeed'
import type { Site } from './weather'

function label(p: Record<string, unknown>) {
  return {
    title: String(p.name),
    subtitle: p.detail + ' · ' + p.lower + ' – ' + p.upper,
    lines: p.byNotam ? ['Mentions NOTAM · verify status'] : [],
    footer: 'Historical · openAIP · ' + p.updated,
  }
}
function parkLabel(p: Record<string, unknown>) {
  return { title: String(p.name), subtitle: 'BC Parks · check permit requirements' }
}

const color = [
  'match',
  ['get', 'category'],
  'restricted',
  AIRSPACE_TYPES.restricted.color,
  'danger',
  AIRSPACE_TYPES.danger.color,
  AIRSPACE_TYPES.class.color,
]
const parkColor = '#047857'
const keys = Object.keys(AIRSPACE_TYPES) as (keyof typeof AIRSPACE_TYPES)[]

export function BcCredit() {
  return (
    <p className="text-xs text-muted-foreground">
      Contains information licensed under the{' '}
      <a
        target="_blank"
        rel="noreferrer"
        className="underline"
        href="https://www2.gov.bc.ca/gov/content/data/policy-standards/data-policies/open-data/open-government-licence-bc"
      >
        Open Government Licence – British Columbia
      </a>
      .
    </p>
  )
}

export function useReferences(site: Site) {
  const [visible, setVisible] = useState({ class: true, danger: true, restricted: true })
  const [ground, setGround] = useState(true)
  const [parksOn, setParksOn] = useState(false)
  const air = useSnapshot<Volumes>('airspace.geojson.gz')
  const parks = useSnapshot<Parks>(parksOn ? 'parks.geojson.gz' : null)
  const volumes = useMemo(() => selectAirspace(air.data, ground), [air.data, ground])
  const drawn = useMemo<Volumes>(
    () => ({
      type: 'FeatureCollection',
      features: volumes.features.filter(
        ({ properties: p }) => p.category !== 'fir' && p.category !== 'airway' && visible[p.category],
      ),
    }),
    [volumes, visible],
  )
  const matched = useMemo(() => overlaps(volumes, site), [volumes, site])
  const land = useMemo(() => (parks.data ? overlaps(parks.data, site) : []), [parks.data, site])
  const layers = (
    <>
      {parks.data && (
        <MapFillLayer
          layerOrder={3}
          data={parks.data}
          fillColor={parkColor}
          fillOpacity={0.17}
          lineColor={parkColor}
          lineWidth={1.5}
          hoverHtml={(p) => mapTooltipHtml(parkLabel(p))}
          clickHtml={(p) => mapPopupHtml(parkLabel(p))}
        />
      )}
      <MapFillLayer
        layerOrder={3.1}
        data={drawn}
        fillColor={color}
        lineColor={color}
        fillOpacity={0.13}
        lineWidth={1.8}
        hoverHtml={(p) => mapTooltipHtml(label(p))}
        clickHtml={(p) => mapPopupHtml(label(p))}
      />
    </>
  )
  const summary = (
    <>
      {air.data && (
        <p className="mt-1 border-t pt-1 text-muted-foreground">
          Historical · openAIP · {ground ? 'ground' : 'all floors'}
          {matched.length > 0 ? ' · ' + matched.length + ' at pin' : ''}
        </p>
      )}
      {air.failed && <p className="mt-1">Historical airspace unavailable</p>}
      {land.length > 0 && <p className="mt-1 font-medium">BC Parks overlap · check permits</p>}
    </>
  )
  const sidebar = (
    <SidebarSection title="Historical airspace" icon={MapPinned} className="space-y-2">
      <InlineAlert tone="warning">
        B.C. region · community records from 2023. Use NAV Drone for current airspace. No live activation or clearance
        information.
      </InlineAlert>
      <SelectField
        label="Airspace floors"
        value={ground ? 'ground' : 'all'}
        onChange={(e) => setGround(e.target.value === 'ground')}
      >
        <option value="ground">Starts at ground level</option>
        <option value="all">All floors, including high altitude</option>
      </SelectField>
      {keys.map((k) => (
        <LayerListItem
          key={k}
          title={AIRSPACE_TYPES[k].label}
          visible={visible[k]}
          onVisibleChange={(on) => setVisible((prev) => ({ ...prev, [k]: on }))}
          swatch={<LayerSwatch shape="fill" color={AIRSPACE_TYPES[k].color} />}
        />
      ))}
      {air.loading && <InlineAlert loading>Loading reference airspace…</InlineAlert>}
      {air.failed && (
        <InlineAlert tone="error">
          Airspace unavailable.{' '}
          <button className="underline" onClick={air.refresh}>
            Retry
          </button>
        </InlineAlert>
      )}
      {air.data && (
        <div className="space-y-2 rounded-lg border p-3 text-xs">
          <p className="font-medium">Pin overlaps · {matched.length} across shown and hidden categories</p>
          {matched.map(({ properties: p }) => (
            <div key={p.id}>
              <strong>{p.name}</strong>
              <p>
                {p.detail} · {p.lower} – {p.upper}
              </p>
              <p className="text-muted-foreground">
                {p.updated}
                {p.byNotam ? ' · Mentions NOTAM, check status' : ''}
              </p>
            </div>
          ))}
          <p className="text-muted-foreground">
            Horizontal footprints for the selected floors. Activation and planned altitude are not evaluated.
          </p>
        </div>
      )}
      <p className="text-xs leading-5 text-muted-foreground">
        Regional selection with normalized labels. ©{' '}
        <a
          className="underline"
          target="_blank"
          rel="noreferrer"
          href="https://www.openaip.net/data/exports?country=CA"
        >
          OpenAIP contributors, Garrecht Avionik GmbH
        </a>{' '}
        ·{' '}
        <a
          className="underline"
          target="_blank"
          rel="noreferrer"
          href="https://creativecommons.org/licenses/by-nc/4.0/"
        >
          CC BY-NC 4.0
        </a>
      </p>
      <LayerListItem
        title="BC Parks & protected areas"
        visible={parksOn}
        onVisibleChange={setParksOn}
        swatch={<LayerSwatch shape="fill" color={parkColor} />}
      />
      <p className="text-xs leading-5 text-muted-foreground">
        Optional 10 MB layer. These land boundaries flag{' '}
        <a
          className="underline"
          href="https://bcparks.ca/park-use-permits/activities-that-need-authorization/"
          target="_blank"
          rel="noreferrer"
        >
          BC Parks permit requirements
        </a>
        . Other land restrictions may apply.
      </p>
      {parks.loading && <InlineAlert loading>Loading protected areas…</InlineAlert>}
      {parks.failed && (
        <InlineAlert tone="error">
          Protected areas unavailable.{' '}
          <button className="underline" onClick={parks.refresh}>
            Retry
          </button>
        </InlineAlert>
      )}
      {parks.data && (
        <>
          <p className="text-xs font-medium">
            Protected areas at pin · {land.length} {land.map((f) => f.properties.name).join(', ')}
          </p>
          <BcCredit />
        </>
      )}
    </SidebarSection>
  )
  return { layers, sidebar, summary }
}
