import fraser from './radar-volume/fraser.json'
import { imageryCredit } from './imagery/catalogue'
import { hazardById } from './hazards/catalog'
import type { StudioState } from './studio'
import { dateLabel } from './time'
import type { StudioLayers } from './useStudioLayers'

/** Keep acquisition times on recordings when overlays differ from the master clock. */
export function sceneCredits(state: StudioState, layers: StudioLayers) {
  const { clock, run, frame, imagery, images, hazards, air, cams, shownTime: time } = layers
  const names = new Set<string>()
  function add(name: string, valid?: number | null, daily = false) {
    const stamp =
      valid != null && valid !== time
        ? ' · ' + (daily ? dateLabel(valid, 'utc', 'date') + ' UTC' : dateLabel(valid, 'utc'))
        : ''
    names.add(name + stamp)
  }
  if (clock === 'volume') {
    if (layers.velocity && layers.radar.volume?.velocity)
      add('Radial velocity · ' + layers.radar.volume.velocity.angle.toFixed(1) + '° sweep')
    add(
      state.radar.kind === 'file'
        ? 'Local Level II file'
        : state.radar.site === 'MRMS'
          ? fraser.credit
          : 'Gridded from NOAA NEXRAD Level II via Unidata',
    )
    const tops = state.view === 'storm' && state.storm.cloudTops ? layers.volume?.companion : null
    if (tops) add('NOAA ' + tops.site + ' · Cloud tops', Date.parse(tops.startTime))
  }
  if (layers.marine.frame) add('NOAA GFS · 8 Oct 2024 12 UTC · 10 m marine convergence', layers.marine.frame.time)
  if (run && (clock === 'forecast' || frame)) add(run.attribution, frame?.time)
  if (frame && layers.visibleFields.scalar === 'ivt') {
    add('PGMaps estimated IVT' + (layers.visibleFields.rivers ? ' · experimental atmospheric river screening' : ''))
  }
  if (frame && layers.visibleFields.scalar === 'pressureAnomaly')
    add('ERA5 1990–2019 · Google WeatherBench 2 · Contains modified Copernicus Climate Change Service information 2024')
  if (state.view === 'storm' && state.volumeSource === 'forecast')
    add(
      layers.volume?.atmosphere ? 'Relative humidity · interpolated by PGMaps' : 'Illustrative forecast reconstruction',
    )
  const surface = state.view === 'storm' && state.storm.wind && layers.volume?.surfaceFlow
  if (surface)
    add(
      surface.provider + ' · 10 m wind' + (surface.gust ? ' and surface gusts' : ' · regridded by PGMaps'),
      surface.time,
    )
  if (layers.satelliteSource || layers.cloudCase) add('NOAA GOES ABI · Retrieved cloud-top heights')
  if (state.view === 'map' && frame && layers.visibleFields.wind !== 'off' && frame.level !== 'surface')
    add('Wind · ' + frame.level + ' hPa')
  const placesOnMap = state.view === 'map' && state.base.labels && state.base.style === 'atlas'
  const placesInVolume = state.view === 'storm' && state.storm.places
  if (placesOnMap || (placesInVolume && (layers.volume?.site === 'HRDPS' || layers.volume?.site === 'MRMS')))
    add('NRCan CGNDB · Contains information licensed under the Open Government Licence – Canada.')
  if (
    placesOnMap ||
    (placesInVolume &&
      (layers.volume?.site === 'KTBW' || layers.volume?.site === 'KTLX' || layers.volume?.site === 'MRMS'))
  )
    add(
      'US Census Bureau 2024 Gazetteer' + (layers.volume?.site === 'MRMS' || placesOnMap ? ' · USGS Mount Baker' : ''),
    )
  if (state.view === 'map') {
    for (const item of images) {
      const status = imagery[item.id]
      const displayed = status?.shown?.time ?? (status?.state === 'ready' ? status.time : null)
      if (displayed == null || !state.imagery[item.id]) continue
      const credit =
        item.provider === 'EUMETSAT'
          ? '©EUMETSAT ' + new Date(displayed).getUTCFullYear() + ' · CC BY 4.0'
          : item.group === 'Land observations' || item.provider.startsWith('ECCC')
            ? imageryCredit(item, displayed)
            : item.provider
      add(credit, displayed, item.source.service === 'gibs' && item.source.daily)
    }
    if (cams.frame && state.cams) add(cams.attribution, cams.time)
    if (state.air) add(air.status.message)
    if (state.modelledSmoke && layers.modelledSmoke.status.state === 'ready') add(layers.modelledSmoke.status.credit)
    if (state.airArchive && layers.airArchive.status.state === 'ready')
      add('AQMap archive · ' + layers.airArchive.status.message)
    if (layers.ocean) add(layers.ocean)
    for (const id of state.hazards) {
      const status = hazards.statuses[id]
      if (!status || status.count === 0 || !['ready', 'stale'].includes(status.state)) continue
      add(status.credit ?? hazardById(id).source, status.asOf)
    }
  }
  return [...names].join(' · ')
}
