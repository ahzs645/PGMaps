import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { ProjectBackButton } from '@/components/projects/ProjectBackButton'
import { Button } from '@/components/ui/button'
import { Map, MapControls, type MapRef } from '@/components/ui/map'
import { MapGoTo } from '@/components/ui/map-go-to'
import { InlineAlert, MapSidebarShell, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { TabBar } from '@/components/ui/tab-bar'
import { GalleryIdentifyClicks } from '@/components/layer-gallery/GalleryIdentifyClicks'
import { GalleryLegendList } from '@/components/layer-gallery/GalleryLegendList'
import { GalleryMapLayers } from '@/components/layer-gallery/GalleryMapLayers'
import { LayerGalleryDialog } from '@/components/layer-gallery/LayerGalleryDialog'
import { GalleryIdentifyControl, LayerRow } from '@/components/layer-gallery/LayerGalleryPanel'
import { useGalleryIdentify } from '@/components/layer-gallery/useGalleryIdentify'
import { useLayerGallery, type LayerGalleryState } from '@/components/layer-gallery/useLayerGallery'
import { powerPlaces as places } from '@/lib/mapApps/bcPower'
import { withBase } from '@/lib/dataUrl'
import { desktopBridge } from '@/lib/desktop/bridge'
import { placeZoom } from '@/lib/geo/placeSearch'
import { galleryLayer } from '@/lib/layerGallery/catalogue'
import { firstSymbolLayerId } from '@/lib/layerGallery/order'
import { defaultChoice } from '@/lib/layerGallery/selection'
import type { GalleryLayer } from '@/lib/layerGallery/types'
import type { ProjectLayerDef } from '@/lib/projectTypes'
import { ToolState } from '@/lib/state/web/ToolState'
import { useRead } from '@/lib/state/web/hooks'
import { powerSourcesAtom } from './state/sources'

const prefix = 'bc-gallery-'
const offers = (layer: GalleryLayer) => layer.id.startsWith('power-') || layer.id === 'transmission-lines'
const tabs = [
  { value: 'layers', label: 'Layers' },
  { value: 'sources', label: '48 sources' },
] as const
type Props = { onBack: () => void; layers: ProjectLayerDef[] }

function Sources({ gallery, show }: { gallery: LayerGalleryState; show: (layer: GalleryLayer) => void }) {
  const [query, setQuery] = useState('')
  const { data, error, retry } = useRead(powerSourcesAtom)
  const matches = data?.sources.filter((s) =>
    [s.id, s.title, s.provider, s.use, s.browser, s.tested, s.endpoint, s.notes, s.rights]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  return (
    <SidebarSection title="Source comparison">
      <SearchInput
        icon
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onClear={() => setQuery('')}
        placeholder="Source, licence or CORS result"
      />
      {error && (
        <InlineAlert tone="error">
          {error}{' '}
          <button type="button" onClick={retry}>
            Retry
          </button>
        </InlineAlert>
      )}
      {data && (
        <p className="mt-2 text-xs text-muted-foreground">
          {matches?.length} of {data.sources.length} · Checked {data.checked}. Browser results apply to the tested
          resource. Reuse terms are separate.
        </p>
      )}
      <div className="divide-y text-xs">
        {matches?.map((s) => (
          <details key={s.id} className="py-2">
            <summary className="cursor-pointer font-medium leading-5">
              <span className="mr-1 text-muted-foreground">{s.id}</span>
              {s.title}
              <span className="block pl-4 font-normal text-muted-foreground">
                {s.use}
                {s.layers.length > 0 && ` · ${s.layers.length} map ${s.layers.length === 1 ? 'layer' : 'layers'}`}
              </span>
            </summary>
            <div className="space-y-2 pt-2 leading-relaxed">
              <a className="text-link underline" target="_blank" rel="noreferrer" href={s.url}>
                {s.provider} ↗
              </a>
              <p>
                {s.tested} · {s.browser} · {new URL(s.endpoint).hostname}
              </p>
              <p>{s.notes}</p>
              <p className="text-muted-foreground">{s.rights}</p>
              {s.more && (
                <a className="text-link underline" target="_blank" rel="noreferrer" href={s.more}>
                  Further information ↗
                </a>
              )}
              {s.layers.map((key) => {
                const layer = galleryLayer('power-' + key)
                if (!layer || layer.access.kind !== 'snapshot') return null
                const added = gallery.has(layer.id)
                return (
                  <div key={key} className="rounded-md border p-2">
                    <div className="font-medium">{layer.label}</div>
                    <div className="mt-1 flex items-center justify-between">
                      <Button variant="outline" size="xs" disabled={!added && gallery.full} onClick={() => show(layer)}>
                        {added ? 'View on map' : 'Add and view'}
                      </Button>
                      <a className="text-link underline" href={withBase(layer.access.path)} download>
                        GeoJSON.gz
                      </a>
                    </div>
                    {!added && gallery.full && <p>Remove a layer to make room.</p>}
                  </div>
                )
              })}
            </div>
          </details>
        ))}
      </div>
    </SidebarSection>
  )
}

function PowerMap({ onBack, layers }: Props) {
  const mapRef = useRef<MapRef>(null)
  const [tab, setTab] = useState<'layers' | 'sources'>('layers')
  const [zoom, setZoom] = useState<number>(places[0].zoom)
  const [browse, setBrowse] = useState(false)
  const gallery = useLayerGallery(
    'bc-power',
    layers.flatMap((item) => {
      const layer = galleryLayer(item.id)
      return item.checked && layer && offers(layer) ? [defaultChoice(layer)] : []
    }),
  )
  const identify = useGalleryIdentify(gallery.entries)
  const voltage = gallery.entries.find(
    (e) => e.choice.visible && e.layer.access.kind === 'snapshot' && e.layer.access.palette === 'voltage',
  )
  function show(layer: GalleryLayer) {
    if (gallery.has(layer.id)) gallery.update(layer.id, { visible: true })
    else gallery.add(layer)
    if (layer.preview) mapRef.current?.flyTo({ center: layer.preview.at, zoom: layer.preview.zoom })
    setTab('layers')
  }
  const sidebar = (
    <MapSidebarShell
      className={MAP_SIDEBAR_CLASS}
      back={<ProjectBackButton onBack={onBack} />}
      title="BC Power"
      subtitle="Electricity infrastructure · British Columbia"
    >
      <div className="border-b p-3">
        <TabBar
          label="Power map"
          idPrefix="bc-power"
          value={tab}
          options={tabs}
          onChange={setTab}
          className="[&>[role=tab]]:flex-1 [&>[role=tab]]:justify-center"
        />
      </div>
      {tab === 'sources' ? (
        <Sources gallery={gallery} show={show} />
      ) : (
        <>
          <SidebarSection title="Explore">
            <MapGoTo
              placeholder="Place or coordinates"
              onGo={(p) => mapRef.current?.flyTo({ center: [p.lng, p.lat], zoom: placeZoom(p) })}
            />
            <div className="my-2 flex flex-wrap gap-1">
              {places.map((p) => (
                <Button
                  key={p.label}
                  size="xs"
                  variant="outline"
                  onClick={() => mapRef.current?.flyTo({ center: [...p.center], zoom: p.zoom })}
                >
                  {p.label}
                </Button>
              ))}
            </div>
            <GalleryIdentifyControl entries={gallery.entries} identify={identify} />
          </SidebarSection>
          <SidebarSection title="Map layers">
            <Button variant="outline" size="sm" onClick={() => setBrowse(true)}>
              <Plus /> Add power layers
            </Button>
            {gallery.full && <InlineAlert>Remove a layer before adding another.</InlineAlert>}
            <ul className="mt-2 divide-y text-xs">
              {gallery.entries.map((entry, index) => (
                <LayerRow
                  key={entry.layer.id}
                  entry={entry}
                  index={index}
                  count={gallery.entries.length}
                  zoom={zoom}
                  gallery={gallery}
                />
              ))}
            </ul>
            {desktopBridge() && (
              <p className="text-xs text-muted-foreground">
                Expand a supported layer to switch from its saved snapshot to current BCDataMapper data.
              </p>
            )}
          </SidebarSection>
          {voltage && (
            <SidebarSection title="Reported voltage">
              <GalleryLegendList layer={voltage.layer} style={voltage.choice.style} />
              <p className="text-xs text-muted-foreground">
                Colour shows the highest OSM voltage on each way. The province withholds voltage.
              </p>
            </SidebarSection>
          )}
          <SidebarSection title="Coverage">
            <div className="space-y-2 text-xs leading-relaxed text-muted-foreground">
              <p>
                The December 2026 BC extract includes features across the border. Records from different sources can
                overlap. Use a utility locate before digging.
              </p>
              <p>
                ©{' '}
                <a
                  className="text-link underline"
                  href="https://www.openstreetmap.org/copyright"
                  target="_blank"
                  rel="noreferrer"
                >
                  OpenStreetMap contributors · ODbL
                </a>{' '}
                via Geofabrik. Download the separate layers under BC02 in Sources.
              </p>
              <div className="flex flex-wrap gap-3">
                <Link className="text-link underline" to="/dev/corridor?view=prince-george">
                  3D corridor
                </Link>
                <a
                  className="text-link underline"
                  href="https://openinframap.org/#10/53.92/-122.75"
                  target="_blank"
                  rel="noreferrer"
                >
                  OpenInfraMap ↗
                </a>
              </div>
            </div>
          </SidebarSection>
        </>
      )}
    </MapSidebarShell>
  )
  return (
    <MapSectionLayout
      desktopSidebarWidth={360}
      mobileInitialSheetState="collapsed"
      mobilePeekTitle="BC Power"
      mobilePeekSubtitle="Layers and sources"
      sidebar={sidebar}
    >
      <Map
        ref={mapRef}
        center={[...places[0].center]}
        zoom={places[0].zoom}
        minZoom={3}
        onMoveEnd={(e) => setZoom(Math.floor(e.zoom))}
        controls={<MapControls showZoom showCompass showLocate />}
      >
        <GalleryMapLayers
          entries={gallery.entries}
          prefix={prefix}
          anchor={firstSymbolLayerId}
          onPick={identify.takePick}
        />
        <GalleryIdentifyClicks prefix={prefix} identify={identify} />
      </Map>
      <LayerGalleryDialog gallery={gallery} open={browse} onOpenChange={setBrowse} offers={offers} />
    </MapSectionLayout>
  )
}

export default function BcPower(props: Props) {
  return (
    <ToolState>
      <PowerMap {...props} />
    </ToolState>
  )
}
