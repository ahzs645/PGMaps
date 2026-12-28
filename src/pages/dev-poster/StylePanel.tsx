import type { Map as MapLibreMap } from 'maplibre-gl'
import { RotateCcw } from 'lucide-react'
import { CheckboxField } from '@/components/ui/form-field'
import { TextButton } from '@/components/ui/text-button'
import { ToolSubsection } from '@/components/ui/tool-section'
import { cn } from '@/lib/utils'
import { zoneFromLongitude, type PosterCity } from '@pgmaps/poster-studio/cities'
import { POSTER_THEMES } from '@pgmaps/poster-studio/themes'
import { Choice, Dropdown, Note, PlaceSearch, Range } from './controls'
import { BUILDINGS_ZOOM, PLACES, slug, type PosterSettings } from './settings'

// The zoom level the OpenMapTiles data starts carrying points of interest at.
const POI_ZOOM = 14
const STREET_ZOOM = 15

export function StylePanel({
  settings,
  update,
  city,
  customCity,
  onCity,
  map,
  zoom,
}: {
  settings: PosterSettings
  update: (patch: Partial<PosterSettings>) => void
  city: PosterCity
  customCity: PosterCity | null
  onCity: (city: PosterCity, bounds?: [number, number, number, number]) => void
  map: MapLibreMap | null
  zoom: number
}) {
  const places = customCity ? [...PLACES, customCity] : PLACES
  const real = city.source === 'openfreemap'
  return (
    <>
      <Dropdown
        label="City"
        value={city.id}
        options={places.map((entry) => ({
          id: entry.id,
          label: entry.source === 'openfreemap' ? entry.name : `${entry.name} (made up, works offline)`,
        }))}
        onChange={(id) => {
          const next = places.find((entry) => entry.id === id)
          if (next) onCity(next)
        }}
      />
      <PlaceSearch
        label="Find another city"
        placeholder="Smithers, Kyoto, Lisbon…"
        cities
        onPick={(place) =>
          onCity(
            {
              id: `place-${slug(place.label)}`,
              name: place.name,
              subtitle: place.label.split(', ').slice(1).join(', ') || place.country || '',
              center: place.center,
              zoom: 11.8,
              source: 'openfreemap',
              timeZone: zoneFromLongitude(place.center[0]),
              approximateZone: true,
            },
            place.bounds,
          )
        }
      />
      <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Theme">
        {POSTER_THEMES.map((entry) => {
          const chosen = entry.id === settings.themeId
          return (
            <button
              key={entry.id}
              type="button"
              aria-pressed={chosen}
              onClick={() => update({ themeId: entry.id })}
              className={cn(
                'flex flex-col items-start gap-1 rounded-md border p-2 text-left text-xs transition-colors hover:bg-accent',
                chosen && 'border-primary bg-primary/10',
              )}
            >
              <span className="flex" aria-hidden>
                {[entry.land, entry.water, entry.roadMajor, entry.roadMotorway].map((colour, index) => (
                  <i
                    key={index}
                    className="-mr-1 size-4 rounded-full border border-foreground/20"
                    style={{ background: colour }}
                  />
                ))}
              </span>
              <span className="font-medium">{entry.label}</span>
              <span className="text-2xs text-muted-foreground">{entry.tagline}</span>
            </button>
          )
        })}
      </div>
      <Choice<'0' | '1' | '2'>
        label="Street detail"
        value={String(settings.detail) as '0' | '1' | '2'}
        options={[
          { id: '0', label: 'Standard' },
          { id: '1', label: 'Fine' },
          { id: '2', label: 'Finest' },
        ]}
        onChange={(value) => {
          const detail = Number(value)
          // Twice the layout size is one zoom level more, so the frame keeps the same area.
          map?.setZoom(map.getZoom() + detail - settings.detail)
          update({ detail })
        }}
      />
      {real && (
        <ToolSubsection title="On the map">
          <CheckboxField
            label="Relief shading"
            checked={settings.relief}
            onCheckedChange={(on) => update({ relief: on === true })}
          />
          <CheckboxField
            label="Place names"
            checked={settings.placeLabels}
            onCheckedChange={(on) => update({ placeLabels: on === true })}
          />
          <CheckboxField
            label="Road names"
            checked={settings.roadLabels}
            onCheckedChange={(on) => update({ roadLabels: on === true })}
          />
          <CheckboxField
            label="Points of interest"
            checked={settings.poiLabels}
            onCheckedChange={(on) => update({ poiLabels: on === true })}
          />
          {settings.poiLabels && zoom < POI_ZOOM && (
            <Note>
              Points of interest show from neighbourhood level.{' '}
              <TextButton onClick={() => map?.jumpTo({ zoom: POI_ZOOM + 0.5 })}>Zoom in</TextButton>
            </Note>
          )}
        </ToolSubsection>
      )}
      <ToolSubsection title="Perspective">
        <Range label="Tilt" unit="°" min={0} max={60} value={settings.pitch} onChange={(pitch) => update({ pitch })} />
        <Range
          label="Rotation"
          unit="°"
          min={-180}
          max={180}
          value={settings.bearing}
          onChange={(bearing) => update({ bearing })}
        />
        <CheckboxField
          label="3D buildings"
          checked={settings.buildings3d}
          onCheckedChange={(on) => {
            const buildings3d = on === true
            // The data has no buildings at a whole-city framing: go where there is something to raise.
            if (buildings3d && map && map.getZoom() < BUILDINGS_ZOOM) map.jumpTo({ zoom: STREET_ZOOM })
            update({ buildings3d, ...(buildings3d && settings.pitch < 20 ? { pitch: 50 } : {}) })
          }}
        />
        {settings.buildings3d && zoom < BUILDINGS_ZOOM && (
          <Note>
            Buildings appear from street level.{' '}
            <TextButton onClick={() => map?.jumpTo({ zoom: STREET_ZOOM })}>Zoom in</TextButton>
          </Note>
        )}
        {(settings.pitch !== 0 || settings.bearing !== 0) && (
          <TextButton onClick={() => update({ pitch: 0, bearing: 0 })}>
            <RotateCcw className="mr-1 inline h-3 w-3" aria-hidden />
            Reset the angle
          </TextButton>
        )}
      </ToolSubsection>
    </>
  )
}
