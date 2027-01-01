import { hazardById, type HazardId, type HazardOptions, type HazardStatus } from './catalog'
import { CWFIS_CITATION, CWFIS_URL } from './fireDanger'
import { DAY, HOUR, utc, type HazardFeed, type HazardRecord } from './records'

export interface HazardView {
  id: HazardId
  source: string
  records: HazardRecord[]
  status: HazardStatus
}

export type Result = HazardFeed | 'error' | undefined

/** Age is measured against the provider's publication clock, never a replay clock. */
const MAX_AGE: Record<Exclude<HazardId, 'fire-danger'>, number> = {
  earthquakes: HOUR / 2,
  hotspots: DAY,
  wildfires: DAY * 2,
  'fire-perimeters': DAY * 3,
  'warnings-ca': HOUR,
  'warnings-us': HOUR,
  'warnings-no': HOUR,
  fronts: DAY,
  hurricanes: 12 * HOUR,
  'tropical-axes': 8 * HOUR,
}

/** The weekly feed is a fixed snapshot. Filter by origin time in (start, end]
 * so neither a stale response nor an old archive drifts with the wall clock. */
function selectEarthquakes(feed: HazardFeed, options: HazardOptions, now: number): HazardView {
  const { source, asOf } = feed
  const end = options.time ?? asOf
  const hours = options.quakeHours ?? 168
  const minimum = options.minMagnitude ?? 2.5
  const first = asOf - 7 * DAY
  const start = Math.max(first, end - hours * HOUR)
  const outside = end <= first || end > asOf
  const clipped = !outside && start > end - hours * HOUR
  const records = outside
    ? []
    : feed.records.filter(
        ({ from, magnitude }) =>
          from !== undefined && from > start && from <= end && magnitude !== undefined && magnitude >= minimum,
      )
  const count = records.length
  const old = !feed.archive && now - asOf > MAX_AGE.earthquakes
  const range = hours === 168 ? '7 d' : hours + ' h'
  const period = clipped ? 'Partial ' + range + ' · ' + utc(start) + ' to ' + utc(end) : range + ' through ' + utc(end)
  let message =
    end > asOf
      ? 'Observations only · USGS coverage ends ' + utc(asOf)
      : outside
        ? 'Outside the USGS week ending ' + utc(asOf)
        : (count ? '' : 'No matches · ') + period
  if (feed.partial) message = 'Incomplete feed · ' + message
  if (old) message = 'Older report · ' + message
  // sceneCredits adds the provider timestamp separately. Keep the filtered
  // frame's own end when it differs and flag a truncated historical window.
  const credit = source + ' · M' + minimum.toFixed(1) + '+ · ' + (end === asOf ? range : period)
  return {
    id: 'earthquakes',
    source,
    records,
    status: {
      state: old || feed.partial || clipped ? 'stale' : count ? 'ready' : 'empty',
      asOf,
      count,
      message,
      credit,
    },
  }
}

export function selectHazards(id: HazardId, feed: Result, options: HazardOptions, now: number): HazardView {
  const info = hazardById(id)
  if (!feed || feed === 'error') {
    return {
      id,
      records: [],
      source: info.source,
      status: {
        state: feed ? 'error' : 'loading',
        count: 0,
        asOf: null,
        message: feed ? `${info.source} unavailable` : `Reading ${info.source}…`,
      },
    }
  }
  const { asOf, source, archive } = feed
  // No CWFIS issue time exists in the relay. Keep the dated reference
  // independent of replay frames and out of all UTC observation captions.
  if (id === 'fire-danger') {
    return {
      id,
      source,
      records: feed.records,
      status: {
        state: 'stale',
        count: feed.records.length,
        asOf: null,
        message: (feed.partial ? 'Partial coverage · ' : '') + (feed.note ?? info.description),
        credit: source + ' · ' + CWFIS_CITATION + ' ' + CWFIS_URL,
      },
    }
  }
  if (id === 'earthquakes') return selectEarthquakes(feed, options, now)
  const at = options.time ?? now
  const latestOnly = id === 'wildfires' || id === 'fire-perimeters'
  const latestLayer = latestOnly && Math.abs(at - now) > HOUR
  const beyondSource = at > now + HOUR / 2 && id === 'hotspots'
  const records = archive
    ? feed.records
    : latestLayer || beyondSource
      ? []
      : feed.records.filter((item) => {
          // An undated report can be inspected in a latest-only feed, but
          // cannot be placed on the clock of an unrelated historical replay.
          if (!latestOnly && options.time !== null && item.from === undefined) return false
          if (id.startsWith('warnings-') && at > now && item.until === undefined) return false
          // MET's current list includes alerts already issued for events
          // starting later. A linked clock selects the event interval.
          const futureNotice = id === 'warnings-no' && options.time === null
          if (!futureNotice && item.from !== undefined && item.from > at) return false
          if (item.until !== undefined && item.until <= at) return false
          if (id === 'warnings-us' && options.tornadoOnly && !item.tornado) return false
          return true
        })
  const count = records.length
  const old = !archive && now - asOf > MAX_AGE[id]
  let message = feed.note ?? ''
  if (latestLayer) message = 'Current fires only · return to latest'
  else if (beyondSource) message = 'No forecast for observations'
  else if (!count && options.time !== null && feed.records.length > 0) message = 'No coverage at this frame'
  else if (id === 'warnings-no')
    message = count
      ? options.time === null
        ? 'Current and upcoming notices'
        : 'Warnings active at this frame'
      : 'No matching notices'
  else if (!message && !count) {
    message =
      options.time !== null
        ? 'No coverage at this frame'
        : id === 'hurricanes'
          ? 'No current NHC tracks or areas'
          : id === 'warnings-us' && options.tornadoOnly
            ? 'No tornado alerts in this feed'
            : 'No matching reports'
  }
  if (!message)
    message = id === 'fronts' ? 'Daily chart' : id.startsWith('warnings-') ? 'Alert areas' : 'Mapped features'
  if (feed.partial) message = count ? 'Partial coverage · ' + message : 'Incomplete feed · check source'
  if (old) message = 'Older report · ' + message
  return {
    id,
    source,
    records,
    status: { state: old || feed.partial ? 'stale' : count ? 'ready' : 'empty', asOf, count, message },
  }
}
