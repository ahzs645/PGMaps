import { DRAG_HELP } from '@/lib/three/stage'
import { useMemo, useState } from 'react'
import { Crosshair, MapPin, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SearchPalette } from '@/components/ui/search-palette'
import { DialogShell } from '@/components/ui/dialog-shell'
import { formatNumber } from '@/lib/format'
import { pointInRings } from '@/lib/geo/pointInRing'
import { ZoneRules } from './ZoneRules'
import { areaHa, focusOf, itemTitle, itemDetail, makeSearch } from './features'
import { DEPTH_SCALE, depthText, NETWORKS, networkOf, pathLength, toGeo, type Selection } from './cityModel'
import type { CityData } from './sceneData'
import { AtAddress } from './PermitLayer'
import { Departures, type StopTimes } from './StopTimes'
import { placeDetails, BIKEWAYS } from './amenities'
import { pgDay } from '@/lib/pgTime'
import { ARCHIVE_SOURCE } from './history'
import type { PermitSite } from './state/permitSites'

export function FindPlace({ data, close, go }: { data: CityData; close: () => void; go: (s: Selection) => void }) {
  const [query, setQuery] = useState('')
  const search = useMemo(() => makeSearch(data), [data])
  return (
    <SearchPalette
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
      title="Find in Prince George"
      description="Named buildings, civic addresses, streets, parks and stops in the scene"
      placeholder="Try City Hall or 5th Ave"
      query={query}
      onQueryChange={setQuery}
      items={search(query)}
      getKey={({ kind, index }) => kind + '-' + index}
      onPick={(s) => {
        close()
        go(s)
      }}
      renderOption={(s) => (
        <span className="flex flex-col">
          <b className="text-sm font-medium">{itemTitle(data, s)}</b>
          <small className="text-xs text-muted-foreground">{itemDetail(data, s)}</small>
        </span>
      )}
    />
  )
}

const m = (n: number | null) => (n === null ? 'Unknown' : formatNumber(n, { maximumFractionDigits: 1 }) + ' m')
function details(data: CityData, { kind, index }: Selection, now: number) {
  switch (kind) {
    case 'archive': {
      const b = data.archive![index]
      return {
        source: 'Statistics Canada · ODB v3 · ' + b.id,
        rows: [
          ['Inventory download', ARCHIVE_SOURCE.downloaded],
          ['Height', m(b.height)],
          ['Footprint', formatNumber(Math.round(b.area)) + ' m²'],
        ],
        note: 'Source survey dates are unknown. Changes in coverage or mapping methods can change a building outline.',
      }
    }
    case 'buildings': {
      const b = data.buildings[index]
      return {
        source: 'City building outlines · ' + b.id,
        rows: [
          ['Type', b.kind],
          ['Height', m(b.height)],
          ['Recorded ground', m(b.ground)],
          ['Footprint', formatNumber(Math.round(b.area)) + ' m²'],
          [
            'Parcel year',
            b.year ?? (data.buildings.some((row) => row.year !== null) ? 'Unknown' : 'Unavailable in this edition'),
          ],
          ['Zoning', b.zone || 'Unknown'],
          [
            'OCP flood hazard',
            data.flood.some(({ rings }) => pointInRings(...b.at, rings)) ? 'Label point inside' : 'Label point outside',
          ],
        ],
        note: 'A parcel year can refer to another structure or a rebuild. Zoning and hazard areas give planning context only.',
      }
    }
    case 'main': {
      const a = data.mains[index]
      return {
        source: 'City · ' + NETWORKS[networkOf(a)].label,
        rows: [
          ['Mapped length', m(pathLength(a.path))],
          ['Material', a.material || 'Unknown'],
          ['Diameter', a.diameter === null ? 'Unknown' : a.diameter + ' mm'],
          ['Installed', a.year ?? 'Unknown'],
          ['Depth', depthText(a) ?? 'Not recorded'],
        ],
        note:
          (a.depth
            ? 'Depth is from the ground at the manholes to the inside bottom of the pipe, from the City’s elevations.' +
              (a.kind === 'sanitary'
                ? ' The model draws it ' + DEPTH_SCALE + ' times deeper.'
                : ' The model draws storm drains on one tier.')
            : 'Its height in the model only separates the systems.') +
          ' Length is within this scene. Do not use for locating or digging.',
      }
    }
    case 'trees': {
      const tree = data.trees[index]
      return {
        source: 'City park tree inventory',
        rows: [['Height', m(tree.height)]],
        note: 'Symbols mark inventory locations. Crown sizes are illustrative.',
      }
    }
    case 'roads': {
      const road = data.roads[index]
      return {
        source: 'City transportation network',
        rows: [
          ['Type', road.kind],
          ['Section length', m(pathLength(road.path))],
        ],
      }
    }
    case 'flood': {
      const area = data.flood[index]
      return {
        source: 'City · 2025 Official Community Plan',
        rows: [
          ['Mapped area in scene', areaHa(area.rings).toFixed(2) + ' ha'],
          ['Includes mapped water', area.riverHa.toFixed(2) + ' ha'],
          ['Building labels inside', formatNumber(area.labels)],
        ],
        note: 'Counts use the full current inventory. A label inside this planning area cannot establish actual flooding, depth or risk for a building.',
      }
    }
    case 'parks':
    case 'zones':
      return {
        source: kind === 'zones' ? 'City zoning bylaw 7850' : 'City parks',
        rows: [['Visible area', areaHa(data[kind][index].rings).toFixed(2) + ' ha']],
      }
    case 'places':
      return placeDetails(data.places[index], pgDay(now))
    case 'bikeways': {
      const path = data.bikeways![index]
      return {
        source: 'City active transportation network',
        rows: [
          ['Type', BIKEWAYS[path.kind]],
          ['Mapped section', m(pathLength(path.path))],
        ],
        note: 'Sections can overlap. This inventory includes shoulders and shared lanes. Check signs and local conditions.',
      }
    }
    case 'addresses':
      return {
        source: 'City civic address points',
        rows: [['Location', 'Parcel label']],
        note: 'A civic label marks a parcel. It may fall outside a building.',
      }
  }
}
export function Inspect({
  data,
  now,
  item,
  permits,
  times,
  reveal,
  close,
  go,
}: {
  data: CityData
  now: number
  item: Selection
  permits: PermitSite[]
  times: StopTimes
  reveal?: () => void
  close: () => void
  go: () => void
}) {
  const { source, rows, note } = details(data, item, now)
  const zone =
    item.kind === 'buildings'
      ? data.buildings[item.index].zone
      : item.kind === 'zones'
        ? data.zones[item.index].code
        : ''
  const site = item.kind === 'addresses' ? permits.find((site) => site.index === item.index) : null
  const [lng, lat] = toGeo(focusOf(data, item), data.origin)
  return (
    <article className="city-record">
      <header className="city-panel-title">
        <MapPin size={15} />
        <h2>{itemTitle(data, item)}</h2>
        <Button size="icon-xs" touchSize="sm" variant="ghost" aria-label="Close record" onClick={close}>
          <X size={16} />
        </Button>
      </header>
      {times && <Departures times={times} reveal={reveal} />}
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="city-record-source">
        {source} · Scene {data.asOf}
      </p>
      {note && <p>{note}</p>}
      {zone && <ZoneRules code={zone} />}
      {site && <AtAddress site={site} />}
      <Button variant="secondary" size="xs" touchSize="sm" onClick={go} title="Centre on this feature">
        <Crosshair size={13} /> {lat.toFixed(5)}° N · {(-lng).toFixed(5)}° W
      </Button>
    </article>
  )
}
const cityLicence =
  'https://gishub.princegeorge.ca/portal/sharing/rest/content/items/fd1682fc05e043b39ef39e3c3ee7a31c/data'
export function Sources({ data, close }: { data: CityData; close: () => void }) {
  const count = data.buildings.filter((b) => b.year !== null).length
  return (
    <DialogShell title="Prince George live city" subtitle="Sources, coverage and controls" onClose={close}>
      <div className="city-notes">
        <h3>Explore the city</h3>
        <p>
          {DRAG_HELP} Scroll or pinch to zoom. Move the lens or tap to place it. Point at a layer in the list to pick it
          out, or right-click it for more options. Select a feature for its public record. Overview reveals the networks
          everywhere. Surface closes the cutaway.
        </p>
        <p>
          Press H for home, T for top view, + or − to zoom, / to search and Escape to close. Shift-click to pin the lens
          at a point or press P to pin or release it. Press F for a presentation or choose Presentation view from the
          Prince George menu. Start Orbit to turn slowly around the target. Touch or scroll the model to stop. Reduced
          motion gives 15° steps. A shared link restores the view and visible selection. It opens still and checks
          current conditions.
        </p>
        <h3>8 × 8 km · assembled {data.asOf}</h3>
        <p>
          Contains information licensed under the{' '}
          <a href={cityLicence} target="_blank" rel="noreferrer">
            Open Government License – City of Prince George
          </a>
          . PGMaps clipped and projected the{' '}
          <a
            href="https://gishub.princegeorge.ca/server/rest/services/GroupMapServices"
            target="_blank"
            rel="noreferrer"
          >
            City GIS layers
          </a>{' '}
          and joined labels and attributes. Each survey has its own date.
        </p>
        <p>
          Flat roofs represent {formatNumber(data.buildings.length)} current footprints with{' '}
          {formatNumber(data.buildings.filter((b) => b.height !== null).length)} reported heights. The other footprints
          stay flat. Only complete outlines are shown.{' '}
          {count ? (
            <>
              BC Assessment supplies matched parcel improvement years for {formatNumber(count)} buildings. Earlier years
              filter today's outlines. Undated buildings stay visible. Demolished buildings and prior shapes are
              unknown.
            </>
          ) : (
            'Parcel improvement years are unavailable in this edition.'
          )}
        </p>
        <p>
          Years shows current sections by reported installation year. The chart counts every network, even when hidden.
          Undated sections of visible networks stay grey. Retired lines and former alignments are unknown.
        </p>
        <p>
          Utility colours separate local water distribution, trunk water transmission, storm and sanitary mains.
          Sanitary sewers with a recorded depth follow it, drawn {DEPTH_SCALE} times deeper: the City lists the invert,
          the inside bottom of the pipe, and the ground at each manhole. The rest, all water and nearly all storm
          drains, are on schematic tiers. This is an incomplete public display. Never use it for locating services,
          engineering or excavation. Lights and tree sizes are symbols. Street fixture marks show a 25 m square with one
          or more records. Their positions are generalized to the middle of that square. The 2025 Official Community
          Plan flood hazard layer does not show current flooding.
        </p>
        <h3>Building comparison</h3>
        <p>
          Compare displays the{' '}
          <a href={ARCHIVE_SOURCE.url} target="_blank" rel="noreferrer">
            {ARCHIVE_SOURCE.title}
          </a>{' '}
          in amber on the left. {ARCHIVE_SOURCE.note} The current City inventory appears in blue on the right. The
          camera, terrain and other layers stay fixed. Shadows are off during comparison. A missing outline alone cannot
          establish construction or demolition.
        </p>
        <p>{ARCHIVE_SOURCE.credit}</p>
        <h3>Addresses and permits</h3>
        <p>
          Search includes {formatNumber(data.addresses.length)}{' '}
          <a
            target="_blank"
            rel="noreferrer"
            href="https://www.arcgis.com/home/item.html?id=11e68cd901a24c8887ab7af79ddded7b"
          >
            City civic labels
          </a>
          . Turn on Issued permits to request street numbers, names and work types for the last 90 days. Only a unique
          number and street match within this view gets a marker. A stem represents the combined reported value at that
          label on a capped square-root scale. Missing values add no height. A permit is not evidence of completed work.
        </p>
        {data.completions && (
          <p>
            Years → New permits uses the{' '}
            <a
              href="https://www.arcgis.com/home/item.html?id=049db296451a4ec29d3de58858de871a"
              target="_blank"
              rel="noreferrer"
            >
              City of Prince George Building Permit Applications
            </a>{' '}
            marked NEW and completed from 2012 to {data.completions.asOf}. Of {formatNumber(data.completions.citywide)}{' '}
            citywide files, {formatNumber(data.completions.records.length)} matched a unique civic label in the scene.
            Pink stems count those files through the selected year. The City records permit completion dates. One label
            may cover multiple files or structures, including mobile homes. A completion date cannot establish the year
            a structure was built.
          </p>
        )}
        <h3>Places and travel</h3>
        <p>
          The City supplies bus stop locations and facilities, public art, park amenities, junctions and cycling
          sections. Route labels, departure times and onward paths come from the{' '}
          <a href="https://www.bctransit.com/open-data/" target="_blank" rel="noreferrer">
            BC Transit schedule
          </a>{' '}
          covering 29 December 2026 to 24 April 2027. Route 12 first appears in this schedule on 4 January 2027. A stop
          shows up to three more scheduled pickups today, using the current Prince George clock even when previewing
          daylight. The line follows the scheduled trip inside the scene. Actual arrivals, detours and cancellations are
          unknown. Parking details come from the{' '}
          <a
            href="https://www.princegeorge.ca/city-services/bylaw-enforcement/parking"
            target="_blank"
            rel="noreferrer"
          >
            City parking guide
          </a>{' '}
          checked on 29 December 2026. Consult the{' '}
          <a
            href="https://www.princegeorge.ca/community-culture/heritage/heritage-register-properties"
            target="_blank"
            rel="noreferrer"
          >
            City heritage register
          </a>{' '}
          for listed properties. A listing does not guarantee public access. EV locations are from the{' '}
          <a
            href="https://developer.nlr.gov/docs/transportation/alt-fuel-stations-v1/"
            target="_blank"
            rel="noreferrer"
          >
            NLR Alternative Fuel Stations
          </a>{' '}
          May 2026 inventory, subject to{' '}
          <a href="https://developer.nlr.gov/terms/" target="_blank" rel="noreferrer">
            NLR terms
          </a>
          . Verify service, hours and availability before visiting.
        </p>
        <h3>Terrain and time</h3>
        <p>
          <a target="_blank" rel="noreferrer" href="https://registry.opendata.aws/terrain-tiles/">
            AWS Terrain Tiles
          </a>{' '}
          (SRTM and CDEM) supply approximate relief, sampled at 20 m from roughly 22.5 m pixels. City elevations in
          feature records may differ. The outer 24 km of terrain uses a coarser 100 m grid for the skyline. Roof shadows
          and street lighting are illustrative. Use the terrain profile for context only.
        </p>
        <p>
          Light follows today's sun in Prince George. Previewing the sun or filtering by year leaves current conditions
          unchanged. Expand a reading for its provider, coverage and observation time. Feeds can lag or fail. Always
          check the issuing agency for safety advice.
        </p>
      </div>
    </DialogShell>
  )
}
