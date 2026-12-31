import { useMemo, useState } from 'react'
import { Locate, Map, MapPin } from 'lucide-react'
import { openStreetMapLocator } from '@pgmaps/geo-toolkit/geocoding'
import { SearchPalette } from '@/components/ui/search-palette'
import { SearchResultContent } from '@/components/ui/search-combobox'
import { Button } from '@/components/ui/button'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { readStatus, settledSuccess } from '@/lib/state/results'
import { citySite, CITY_HALL, type Site } from './model'
import { searchCity, siteFor, inCity } from './site'
import { searchAtom } from './state/web'
import type { Diagram } from './useDiagram'

const bookmarks = [
  citySite(CITY_HALL, 'City Hall'),
  citySite([117.5, 124.9], 'Wood Innovation and Design Centre'),
  citySite([-194.7, 400.2], 'Civic Centre'),
  citySite([-1221.3, 482.5], 'University Hospital'),
  citySite([-67.3, 573.5], 'Connaught Hill'),
  citySite([725.8, 1117], 'Lheidli T’enneh Memorial Park'),
  citySite([1087, -694], 'Cottonwood Island'),
]
export function coordinates(query: string) {
  const pair = query.trim().match(/^([+-]?\d{1,2}(?:\.\d+)?)\s*[, ]\s*([+-]?\d{1,3}(?:\.\d+)?)$/)
  if (!pair || Math.abs(+pair[1]) > 89.9 || Math.abs(+pair[2]) > 180) return
  return { lat: +pair[1], lng: +pair[2] }
}
type Result = { site: Site; category: string }
export function LocationPicker({ d }: { d: Diagram }) {
  const [request, read] = useOwnedRun(searchAtom)
  const [query, search] = useState('')
  const [asked, ask] = useState('')
  const text = query.trim()
  const { loading, error } = readStatus(request)
  const found = settledSuccess(request)
  const results = useMemo(() => {
    const coords = coordinates(text)
    const results: Result[] = []
    if (coords) {
      const { lng, lat } = coords
      if (Math.abs(lat) < 85)
        results.push({
          site: siteFor('Custom site', lng, lat),
          category: inCity(coords) ? 'Prince George inventory' : 'OpenStreetMap context',
        })
      results.push({ site: siteFor('Custom site', lng, lat, 'blank'), category: 'Blank study · Solar only' })
      return results
    }
    const local = d.source.city ? searchCity(d.source.city, text) : []
    for (const site of [...bookmarks.filter((s) => s.name.toLowerCase().includes(text.toLowerCase())), ...local])
      if (!results.some((v) => v.site.name === site.name)) results.push({ site, category: 'Prince George' })
    if (!text && (d.p.site.source !== 'blank' || Math.abs(d.p.site.lat) < 85)) {
      const { site } = d.p
      results.push({
        site: siteFor(site.name, site.lng, site.lat, site.source === 'blank' ? undefined : 'blank'),
        category: site.source === 'blank' ? 'Load mapped surroundings' : 'Keep this location · Blank site',
      })
    }
    if (text && asked === text && found)
      for (const item of found)
        if (Math.abs(item.lat) < 85) {
          results.push({ site: siteFor(item.name, item.lng, item.lat), category: openStreetMapLocator.credit })
        }
    return results
  }, [d.source.city, d.p, text, asked, found])
  return (
    <SearchPalette
      open
      onOpenChange={(open) => {
        if (!open) d.dialog(null)
      }}
      title="Change location"
      description="Pick a Prince George site, paste latitude and longitude, or request a worldwide address search."
      query={query}
      onQueryChange={search}
      placeholder="Place, address or latitude, longitude"
      items={results}
      getGroup={(r) => r.category}
      getKey={(_, i) => i}
      onPick={(r) => d.site(r.site)}
      renderOption={({ site }) => (
        <SearchResultContent
          title={site.name}
          icon={site.source === 'blank' ? <Locate /> : <MapPin />}
          detail={site.lat.toFixed(5) + ', ' + site.lng.toFixed(5) + ' · ' + site.zone}
        />
      )}
      status={
        <div className="sd-location-info">
          {!d.flat && (
            <Button variant="outline" size="sm" onClick={() => d.dialog('map')}>
              <Map /> Choose on map
            </Button>
          )}
          <span>Local suggestions stay on this device. World search sends your query to OpenStreetMap.</span>
          {text.length >= 3 && !coordinates(text) && (
            <Button
              variant="outline"
              size="sm"
              disabled={!!asked && loading}
              onClick={() => {
                ask(text)
                read(text)
              }}
            >
              {!!asked && loading ? 'Searching…' : 'Search worldwide'}
            </Button>
          )}
          {asked === text && error && <span role="alert">{error}</span>}
        </div>
      }
      empty={
        asked === text && found
          ? 'No address found. Try decimal coordinates.'
          : 'Use world search or enter a coordinate pair, such as 53.9128, -122.7454.'
      }
    />
  )
}
