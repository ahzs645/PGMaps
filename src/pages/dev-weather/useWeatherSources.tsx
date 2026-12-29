/**
 * The weather page's sources beyond GeoMet: NOAA's US mosaic, a NEXRAD site's scan, ECCC's
 * per-site images, surface stations and city forecasts. Their switches, reads and choices in one
 * place, handed to the page as map props, layer switches and sidebar sections.
 */
import { useMemo, useState, type ReactNode } from 'react'
import type { MapLayerSwitch } from '@/components/map-layers/LayerTree'
import { timeAtOrBefore } from '@/lib/weather/geomet'
import type { NexradKind } from '@/lib/weather/nexrad'
import type { SiteImageKind } from '@/lib/weather/ecccSites'
import { useNexradScan } from './nexradScan'
import type { RasterRequest } from './WeatherMapLayers'
import type { WeatherPointsProps } from './WeatherPoints'
import { CitySection, NexradSection, SiteImagesSection, StationsSection } from './WeatherSourcesSections'
import { useCityForecasts, useMosaicTimes, useObservations } from './weatherFeeds'

const swatch = (colour: string, round = true) => (
  <span className={round ? 'size-2.5 rounded-full' : 'size-2.5 rounded-sm'} style={{ backgroundColor: colour }} />
)

export function useWeatherSources({ at, following }: { at: string | null; following: boolean }) {
  const [showMosaic, setShowMosaic] = useState(false)
  const [showNexrad, setShowNexrad] = useState(false)
  const [nexradSite, setNexradSite] = useState('KATX')
  const [nexradKind, setNexradKind] = useState<NexradKind>('reflectivity')
  const [showImages, setShowImages] = useState(false)
  const [imageSite, setImageSite] = useState('CASPG')
  const [imageKind, setImageKind] = useState<SiteImageKind>('dpqpeSnow')
  const [accessible, setAccessible] = useState(false)
  const [showStations, setShowStations] = useState(false)
  const [stationId, setStationId] = useState<string | null>(null)
  const [showCities, setShowCities] = useState(false)
  const [cityId, setCityId] = useState<string | null>(null)
  // The last site picked on the map, for its ring.
  const [pickedSite, setPickedSite] = useState<string | null>(null)

  const mosaicTimes = useMosaicTimes(showMosaic)
  const mosaicTime = useMemo(() => {
    const times = mosaicTimes.data ?? []
    return at ? timeAtOrBefore(times, at) : (times.at(-1) ?? null)
  }, [at, mosaicTimes.data])
  const usMosaic: RasterRequest | null = showMosaic && mosaicTime ? { layer: 'usMosaic', time: mosaicTime } : null

  const nexrad = useNexradScan(showNexrad ? { site: nexradSite, kind: nexradKind, at: following ? null : at } : null)
  const observations = useObservations(showStations)
  const cities = useCityForecasts(showCities)
  const stations = observations.data?.stations ?? null
  const selectedStation = stations?.find((station) => station.id === stationId) ?? null
  const selectedCity = cities.data?.find((city) => city.id === cityId) ?? null

  const points: WeatherPointsProps = {
    sites: showNexrad || showImages,
    selectedSite: pickedSite ?? (showNexrad ? `nexrad:${nexradSite}` : showImages ? `eccc:${imageSite}` : null),
    onSite: (network, code) => {
      setPickedSite(`${network}:${code}`)
      if (network === 'eccc') {
        setImageSite(code)
        setShowImages(true)
      } else {
        setNexradSite(code)
        setShowNexrad(true)
      }
    },
    stations: showStations ? stations : null,
    selectedStation: stationId,
    onStation: setStationId,
    cities: showCities ? cities.data : null,
    selectedCity: cityId,
    onCity: setCityId,
  }

  const switchOf = (
    key: string,
    name: string,
    description: string,
    visible: boolean,
    set: (visible: boolean) => void,
    extra: Partial<MapLayerSwitch> = {},
  ): MapLayerSwitch => ({ key, name, description, visible, onVisibleChange: set, alone: true, ...extra })

  const layers: { us: MapLayerSwitch[]; ground: MapLayerSwitch[] } = {
    us: [
      switchOf(
        'nexrad',
        'NEXRAD site scan',
        'One US radar’s lowest tilt, decoded in the browser: reflectivity, Doppler velocity or a dual-polarisation product.',
        showNexrad,
        setShowNexrad,
        { status: showNexrad ? (nexrad.loading && !nexrad.scan ? 'Loading…' : nexradSite) : undefined },
      ),
      switchOf(
        'usmosaic',
        'US radar mosaic',
        'NOAA’s quality-controlled reflectivity mosaic for the lower 48 and Alaska, every 2 minutes, under ECCC’s radar.',
        showMosaic,
        setShowMosaic,
        { status: showMosaic && mosaicTimes.loading && !mosaicTimes.data ? 'Loading…' : undefined },
      ),
      switchOf(
        'siteimages',
        'ECCC radar site images',
        'ECCC’s per-site scans every 6 minutes, as the pictures it publishes, in the sidebar.',
        showImages,
        setShowImages,
        { status: showImages ? imageSite : undefined },
      ),
    ],
    ground: [
      switchOf(
        'stations',
        'Surface observations',
        'ECCC and partner weather stations (SWOB), the latest hour, coloured by temperature.',
        showStations,
        (visible) => {
          setShowStations(visible)
          if (!visible) setStationId(null)
        },
        {
          status:
            showStations && stations
              ? `${stations.length}`
              : showStations && observations.loading
                ? 'Loading…'
                : undefined,
          swatch: swatch('#4ade80'),
        },
      ),
      switchOf(
        'cities',
        'City forecasts',
        'ECCC’s forecasts and current conditions for the places it forecasts for.',
        showCities,
        (visible) => {
          setShowCities(visible)
          if (!visible) setCityId(null)
        },
        {
          status:
            showCities && cities.data ? `${cities.data.length}` : showCities && cities.loading ? 'Loading…' : undefined,
          swatch: swatch('#ffffff'),
        },
      ),
    ],
  }

  const sections: ReactNode = (
    <>
      {showNexrad && (
        <NexradSection
          site={nexradSite}
          onSite={(site) => {
            setNexradSite(site)
            setPickedSite(`nexrad:${site}`)
          }}
          kind={nexradKind}
          onKind={setNexradKind}
          state={nexrad}
          following={following}
        />
      )}
      {showImages && (
        <SiteImagesSection
          site={imageSite}
          onSite={(site) => {
            setImageSite(site)
            setPickedSite(`eccc:${site}`)
          }}
          kind={imageKind}
          onKind={setImageKind}
          accessible={accessible}
          onAccessible={setAccessible}
          at={at}
        />
      )}
      {showStations && (
        <StationsSection
          count={stations?.length ?? 0}
          hour={observations.data?.hour ?? null}
          readAt={observations.readAt}
          loading={observations.loading}
          error={observations.error}
          selected={selectedStation}
        />
      )}
      {showCities && (
        <CitySection
          count={cities.data?.length ?? 0}
          readAt={cities.readAt}
          loading={cities.loading}
          error={cities.error}
          selected={selectedCity}
        />
      )}
    </>
  )

  return {
    usMosaic,
    mosaicTimes: mosaicTimes.data,
    mosaicError: showMosaic ? mosaicTimes.error : null,
    nexradScan: showNexrad ? nexrad.scan : null,
    nexradKind: showNexrad ? nexradKind : null,
    nexradSite,
    stationsShown: showStations,
    points,
    layers,
    sections,
  }
}
