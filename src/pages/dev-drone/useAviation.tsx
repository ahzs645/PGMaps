import { useMemo, useRef, useState, type RefObject } from 'react'
import { Compass, ExternalLink, Layers, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LayerListItem, LayerSwatch } from '@/components/ui/layer-list-item'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { SelectField } from '@/components/ui/form-field'
import type { MapRef } from '@/components/ui/map'
import { featureCollectionBounds } from '@/lib/geo'
import {
  AIRPORTS_URL,
  PLACE_TYPES,
  nearest,
  overlaps,
  parsePlaces,
  parseZones,
  type Places,
  type Zones,
} from './aviation'
import type { Site } from './weather'
import { useFeed, useSnapshot } from './useFeed'
import { BcCredit } from './useReferences'

const loadPlaces = async (r: Response) => parsePlaces(await r.text())

export function useAviation(site: Site, map: RefObject<MapRef | null>) {
  const [source, setSource] = useState('community')
  const community = useFeed(source === 'community' ? AIRPORTS_URL : null, loadPlaces)
  const provincial = useSnapshot<Places>(source === 'bc' ? 'airports.geojson' : null)
  const airports = source === 'bc' ? provincial : community
  const [visible, setVisible] = useState({ airport: true, heliport: true })
  const [file, setFile] = useState<{ name: string; data: Zones }>()
  const [category, setCategory] = useState('')
  const [error, setError] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const places = useMemo<Places>(
    () => ({
      type: 'FeatureCollection',
      features: airports.data?.features.filter((f) => visible[f.properties.kind]) ?? [],
    }),
    [airports.data, visible],
  )
  const nearby = useMemo(() => nearest(places, site), [places, site])
  const zones = useMemo<Zones>(
    () => ({
      type: 'FeatureCollection',
      features: file?.data.features.filter((f) => !category || f.properties.category === category) ?? [],
    }),
    [file, category],
  )
  const categories = useMemo(() => [...new Set(file?.data.features.map((f) => f.properties.category))], [file])
  const matches = useMemo(() => (file ? overlaps(file.data, site) : []), [file, site])

  async function loadFile(file: File) {
    try {
      if (file.size > 10 * 1024 * 1024) throw Error('File too large')
      const data = parseZones(await file.text())
      setFile({ name: file.name, data })
      setCategory('')
      setError(false)
    } catch {
      setError(true)
    }
  }

  const sidebar = (
    <>
      <SidebarSection title="Nearby aviation sites" icon={Compass} className="space-y-2">
        <SelectField label="Sites source" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="community">OurAirports · community</option>
          <option value="bc">BC Airports · historical</option>
        </SelectField>
        {(['airport', 'heliport'] as const).map((kind) => (
          <LayerListItem
            key={kind}
            title={PLACE_TYPES[kind].label}
            visible={visible[kind]}
            onVisibleChange={(next) => setVisible((prev) => ({ ...prev, [kind]: next }))}
            swatch={<LayerSwatch shape="point" color={PLACE_TYPES[kind].color} />}
          />
        ))}
        {airports.loading && <InlineAlert loading>Loading B.C. aviation sites…</InlineAlert>}
        {airports.failed && (
          <InlineAlert tone="error">
            Aviation sites unavailable.{' '}
            <button className="underline" onClick={airports.refresh}>
              Retry
            </button>
          </InlineAlert>
        )}
        {nearby.map((p) => (
          <button
            key={p.id}
            onClick={() => map.current?.easeTo({ center: [p.lng, p.lat], zoom: 12 })}
            title={p.name}
            className="flex w-full items-center justify-between gap-2 rounded px-1 py-1.5 text-left text-xs hover:bg-muted"
          >
            <span className="truncate">
              <strong>{p.id}</strong> · {p.name}
            </span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {p.km.toFixed(1)} km · {p.degrees}°
            </span>
          </button>
        ))}
        <p className="text-xs leading-5 text-muted-foreground">
          Closest visible sites in B.C. by distance and true bearing from the pin.{' '}
          {source === 'bc' ? (
            'Provincial inventory uses older records from 1990–2014 or undated sources. Check current facility status.'
          ) : (
            <>
              <a className="underline" href="https://ourairports.com/countries/CA/BC/" target="_blank" rel="noreferrer">
                OurAirports
              </a>{' '}
              is community maintained and may be incomplete.
            </>
          )}
        </p>
        {source === 'bc' && <BcCredit />}
      </SidebarSection>
      <SidebarSection title="Local zones and places" icon={Layers} className="space-y-3">
        <p className="text-xs leading-5 text-muted-foreground">
          Import GeoJSON points or polygons with name and category fields. You can filter local records such as service
          centres and reported interference. Files stay in this browser.
        </p>
        <input
          type="file"
          hidden
          aria-label="Zone GeoJSON"
          accept=".json,.geojson"
          ref={input}
          onChange={(event) => {
            const item = event.target.files?.[0]
            if (item) void loadFile(item)
            event.target.value = ''
          }}
        />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => input.current?.click()}>
            <Upload />
            {file ? 'Replace' : 'Import zones'}
          </Button>
          {file && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const box = featureCollectionBounds(zones)
                  if (box) map.current?.fitBounds(box, { padding: 64, maxZoom: 15 })
                }}
              >
                Zoom to zones
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setFile(undefined)
                  setError(false)
                }}
              >
                Remove
              </Button>
            </>
          )}
        </div>
        {error && (
          <InlineAlert tone="error">
            Import failed. Choose a GeoJSON feature or collection of WGS84 points or closed polygons up to 10 MB.{' '}
            {file && 'The previous file is still active.'}
          </InlineAlert>
        )}
        {file && (
          <>
            <p className="flex items-center gap-2 text-xs">
              <LayerSwatch color="#b45309" shape="fill" />
              <span className="truncate">{file.name}</span> · {zones.features.length} shown
            </p>
            {categories.length > 1 && (
              <SelectField label="Visible category" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">All categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </SelectField>
            )}
            <InlineAlert tone={matches.length ? 'warning' : 'info'}>
              Pin overlaps {matches.length} imported {matches.length === 1 ? 'zone' : 'zones'} across all categories.{' '}
              {matches
                .map((m) => m.properties.name)
                .slice(0, 5)
                .join(', ')}
            </InlineAlert>
          </>
        )}
        <a
          className="inline-flex items-center gap-1 text-xs font-medium underline"
          href="https://www.navcanada.ca/en/flight-planning/drone-flight-planning.aspx"
          target="_blank"
          rel="noreferrer"
        >
          NAV CANADA flight planning <ExternalLink size={13} />
        </a>
      </SidebarSection>
    </>
  )
  return { places, zones, matches, sidebar }
}
