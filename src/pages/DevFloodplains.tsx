/**
 * Floodplain change (research page): the stac-floodplains-bc catalogue's 2017-2023 land-cover
 * change for each watershed group's floodplain, read as tiles from its public COGs, drift's
 * transition summary counted in the browser from the full-resolution raster, and flooded's valley
 * confinement run on the fly for the area in view. Findings: `docs/research/ng-floodplain.md`.
 */
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Waves } from 'lucide-react'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { SelectField } from '@/components/ui/form-field'
import { Map, MapControls, type MapRef } from '@/components/ui/map'
import { InlineAlert, KeyValueRows, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import {
  FLOODPLAIN_CATALOGUE_PAGE,
  floodplainSearchUrl,
  parseFloodplainSearch,
  type FloodplainItem,
} from '@/lib/floodplain/stac'
import { ChangeSummary } from './dev-floodplains/ChangeSummary'
import {
  FitToItem,
  FloodplainLayers,
  FloodplainLegend,
  LOOK_LABELS,
  LOOK_SHORT,
  type MapLook,
  type ValleyPicture,
} from './dev-floodplains/FloodplainLayers'
import { ValleyDelineation } from './dev-floodplains/ValleyDelineation'

const DEFAULT_WSG = 'NECR'
const LOOKS = (Object.keys(LOOK_LABELS) as MapLook[]).map((value) => ({ value, label: LOOK_SHORT[value] }))
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const km2 = (v: number | null) => (v == null ? '—' : `${v.toLocaleString('en-CA', { maximumFractionDigits: 1 })} km²`)

type Catalogue =
  | { state: 'loading' }
  | { state: 'ready'; items: FloodplainItem[] }
  | { state: 'error'; message: string }

function useCatalogue(): Catalogue {
  const [catalogue, setCatalogue] = useState<Catalogue>({ state: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    fetch(floodplainSearchUrl(), { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw Error(`The catalogue answered ${response.status}.`)
        return response.json()
      })
      .then((body: unknown) => setCatalogue({ state: 'ready', items: parseFloodplainSearch(body) }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setCatalogue({ state: 'error', message: error instanceof Error ? error.message : 'The catalogue failed.' })
      })
    return () => controller.abort()
  }, [])
  return catalogue
}

export default function DevFloodplains() {
  const catalogue = useCatalogue()
  const [params, setParams] = useSearchParams()
  const wsg = (params.get('wsg') ?? DEFAULT_WSG).toUpperCase()
  const [look, setLook] = useState<MapLook>('change')
  const [visible, setVisible] = useState(true)
  const [valley, setValley] = useState<ValleyPicture | null>(null)
  const [map, setMap] = useState<MapRef | null>(null)
  const items = useMemo(() => (catalogue.state === 'ready' ? catalogue.items : []), [catalogue])
  const item = items.find((i) => i.wsg === wsg) ?? null

  const chooseGroup = (code: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.set('wsg', code)
        return next
      },
      { replace: true },
    )

  const sidebar = (
    <MapSidebarShell
      className={MAP_SIDEBAR_CLASS}
      title="Floodplain change"
      subtitle="Land cover 2017 → 2023 on BC floodplains, and valley floors delineated in the browser."
      icon={Waves}
    >
      <SidebarSection title="Watershed group">
        {catalogue.state === 'loading' && <InlineAlert loading>Reading the catalogue</InlineAlert>}
        {catalogue.state === 'error' && <InlineAlert tone="error">{catalogue.message}</InlineAlert>}
        {catalogue.state === 'ready' && (
          <SelectField label="Group" value={item?.wsg ?? ''} onChange={(event) => chooseGroup(event.target.value)}>
            {!item && <option value="">Choose a group</option>}
            {items.map((i) => (
              <option key={i.wsg} value={i.wsg}>
                {i.wsg}
                {i.region ? ` (${capital(i.region)})` : ''}
              </option>
            ))}
          </SelectField>
        )}
        {catalogue.state === 'ready' && !item && (
          <InlineAlert tone="warning">The catalogue has no group {wsg}.</InlineAlert>
        )}
        {item && (
          <KeyValueRows
            className="mt-2"
            variant="divided"
            rows={[
              { key: 'ff', label: 'Floodplain (flood factor 4)', value: km2(item.published.floodplainKm2.ff04) },
              { key: 'ff6', label: 'Valley bottom (flood factor 6)', value: km2(item.published.floodplainKm2.ff06) },
            ]}
          />
        )}
      </SidebarSection>
      <SidebarSection title="Map">
        <SegmentedControl<MapLook> label="Show" size="sm" value={look} options={LOOKS} onChange={setLook} />
      </SidebarSection>
      <SidebarSection title="Tree change, counted here">
        <ChangeSummary key={item?.id ?? 'none'} item={item} />
      </SidebarSection>
      <SidebarSection title="Delineate valley floors">
        <ValleyDelineation map={map} onPicture={setValley} />
      </SidebarSection>
      <SidebarSection>
        <p className="text-xs text-muted-foreground">
          Data:{' '}
          <a className="underline" href={FLOODPLAIN_CATALOGUE_PAGE} target="_blank" rel="noreferrer">
            stac-floodplains-bc
          </a>{' '}
          (New Graph Environment, CC BY 4.0), derived from Impact Observatory&apos;s 10 m annual land cover (CC BY 4.0,
          modified), MRDEM-30 (OGL-Canada) and the BC Freshwater Atlas (OGL-BC). Methods ported from flooded and drift
          (MIT).
        </p>
      </SidebarSection>
    </MapSidebarShell>
  )

  return (
    <MapSectionLayout
      desktopSidebarWidth={360}
      mobileInitialSheetState="collapsed"
      mobilePeekTitle={item ? `Floodplain change · ${item.wsg}` : 'Floodplain change'}
      mobilePeekSubtitle={LOOK_LABELS[look]}
      sidebar={sidebar}
    >
      <div className="relative h-full" data-testid="floodplain-map">
        <Map
          ref={setMap}
          center={[-124.2, 53.9]}
          zoom={7}
          controls={<MapControls position="top-right" className="top-16 md:top-2" />}
        >
          <FitToItem item={item} />
          <FloodplainLayers item={item} look={look} visible={visible} valley={valley} />
          <FloodplainLegend
            look={look}
            valley={!!valley}
            visible={visible}
            onToggleVisible={() => setVisible((v) => !v)}
          />
        </Map>
      </div>
    </MapSectionLayout>
  )
}
