import { inspectionPeriod } from './foodView'
import type { MapAppId } from './catalogue'
import { facilityInfo } from './facility'
import { cameraFor, point, type Place } from './places'
import { distanceLabel } from './proximity'

// Only a known visitor destination may hand coordinates to a routing app.
// A feature's search position (e.g. a property centroid) is not a destination.
export function destinationFor(p: Place) {
  const g = p.geometry
  if (!g) return
  const name = p.title
  if (p.layer === 'Parks' && (g.type === 'Polygon' || g.type === 'MultiPolygon')) {
    const centre = cameraFor(g)
    if (centre) return { name, lng: centre.lng, lat: centre.lat, hint: 'Park centre · check entrances' }
    return
  }
  if (p.layer === 'Trails' && g.type === 'LineString') {
    const start = g.coordinates[0]
    if (start && point(start[0], start[1]))
      return { name, lng: start[0], lat: start[1], hint: 'Start of mapped segment · check access' }
    return
  }
  if (g.type !== 'Point') return
  const [lng, lat] = g.coordinates
  if (!point(lng, lat)) return
  if (p.layer === 'Chargers') {
    const access = p.facts?.charger?.access ?? p.detail.find((v) => /^(private|public)$/i.test(v))
    if (access?.toLowerCase() !== 'public') return
  } else if (!['Food', 'Stops', 'Amenities', 'Parks'].includes(p.layer)) return
  return { name, lng, lat }
}

type Profile = { section: string; primary?: string[]; note?: string; limit?: number }
const profiles: Record<MapAppId, Profile> = {
  explorer: { section: 'Place details' },
  food: { section: 'Facility details' },
  parks: { section: 'Park details' },
  transit: { section: 'Stop details', primary: ['scheduled weekday trips', 'Shelter or exchange'] },
  ev: {
    section: 'Station information',
    primary: ['DC fast', 'Level 2'],
    note: 'Check availability before travelling.',
  },
  projects: { section: 'Project information', limit: 1 },
  air: { section: 'Station information', primary: ['PM2.5'], limit: 1 },
  heatShade: { section: 'Site information', primary: ['Species', 'Height (m)'] },
  water: {
    section: 'Water system',
    primary: ['Facility rating'],
    limit: 1,
    note: 'Confirm the serving system and current notices with the issuer.',
  },
  flood: {
    section: 'Station information',
    primary: ['Reading', 'Return period'],
    note: 'Check the issuing agency for current notices.',
  },
  drought: { section: 'Earlier reports', limit: 1 },
  monitoring: { section: 'Monitoring site', primary: ['Last visit', 'Visits'] },
  canue: { section: 'Monthly PM2.5', limit: 1 },
  openLitterMap: { section: 'Reported items', primary: ['Items', 'Recorded'] },
  census: { section: 'Housing', primary: ['Population', 'People per km²'] },
  crime: { section: 'Report information', limit: 1 },
  walkability: { section: 'Local infrastructure', primary: ['Balanced score'], limit: 1 },
  network: { section: 'Site information', primary: ['Operators', 'Technologies'] },
  icbc: { section: 'Collision records', primary: ['Reports', 'Year'] },
  wars: { section: 'Wildlife report', primary: ['Recorded', 'Animals'] },
  assessment: { section: 'Assessment breakdown', primary: ['Assessed ($)'], limit: 1 },
  parcelmap: { section: 'Parcel information', primary: ['Owner category'] },
  bcer: { section: 'Well information' },
  remediation: {
    section: 'Registry files',
    primary: ['Address', 'Site'],
    note: 'Registry location only. Verify site conditions and extent.',
  },
  index: { section: 'Score details' },
  density: { section: 'Density measures' },
  correlate: { section: 'Paired measures' },
}

const unique = (values: (string | undefined)[]) => [...new Set(values.filter((v): v is string => !!v))]
function money(line: string) {
  return line.replace(
    /^(.+) \(\$\) · (\d+(?:\.\d+)?)$/,
    (_, key, n) => key + ' · $' + Number(n).toLocaleString('en-CA'),
  )
}

// Resolve mixed Explorer layers the same way as opening their individual maps.
// Keep unknown fields, including older snapshots that have no structured facts.
export function featureDetails(mode: MapAppId, p: Place, km?: number, measurement?: string) {
  const layer = p.layer
  const id =
    mode !== 'explorer'
      ? mode
      : layer === 'Food'
        ? 'food'
        : layer === 'Stops' || layer === 'Routes'
          ? 'transit'
          : ['Amenities', 'Trails', 'Parks'].includes(layer)
            ? 'parks'
            : 'explorer'
  const profile = profiles[id]
  const title = layer === 'Forest' && /^\d+$/.test(p.title) ? 'Forest area ' + p.title : p.title
  const area = p.geometry?.type === 'Polygon' || p.geometry?.type === 'MultiPolygon'
  const distance = km === undefined ? undefined : km === 0 && area ? 'In this area' : distanceLabel(km) + ' away'
  if (id === 'food') {
    const info = facilityInfo(p, km)
    const shown = inspectionPeriod(p)
    return {
      title,
      subtitle: info.location,
      primary: shown
        ? ['Hazard rating · ' + shown.rating + ' · ' + shown.label]
        : info.rating
          ? ['Hazard rating · ' + info.rating]
          : [],
      section: profile.section,
      more: unique([
        ...info.legacy,
        shown && info.rating ? 'Latest reported rating · ' + info.rating : undefined,
        info.category && info.category !== 'Restaurant' ? 'Facility type · ' + info.category : undefined,
      ]),
      note: undefined,
    }
  }
  const lines = unique(p.detail.map((line) => (id === 'assessment' ? money(line) : line))).filter(
    (v) => v !== title && v !== layer,
  )
  const context: string[] = []
  const preferred: string[] = []
  let { section, note } = profile
  const take = (into: string[], value?: string) => {
    if (!value) return
    into.push(value)
    const index = lines.indexOf(value)
    if (index >= 0) lines.splice(index, 1)
  }
  switch (id) {
    case 'canue':
      if (layer.startsWith('CANUE · ')) section = 'Monthly readings'
      break
    case 'parks':
      section = layer === 'Trails' ? 'Trail conditions' : layer === 'Amenities' ? 'Amenity details' : section
      // Park datasets commonly split one classification into 'Nature' and 'Park'.
      if (layer === 'Parks' && lines[1] === 'Park' && lines[0] && !lines[0].endsWith('Park')) {
        context.push(lines.splice(0, 2).join(' '))
      } else take(context, lines[0])
      break
    case 'transit':
      if (layer === 'Routes') section = 'Destinations'
      else
        take(
          context,
          lines.find((v) => v.startsWith('Stop ')),
        )
      break
    case 'ev': {
      const access = p.facts?.charger?.access ?? lines.find((v) => /^(public|private)$/i.test(v))
      if (access) {
        take(context, access)
        context[0] = access === 'public' ? 'Public charging' : access === 'private' ? 'Private access' : access
      }
      const plugs = p.facts?.charger?.connectors.join(', ')
      if (plugs) take(preferred, plugs)
      break
    }
    case 'air':
      take(
        context,
        lines.find((v) => !v.includes('PM2.5')),
      )
      break
    case 'flood':
      if (lines.length > 1) take(context, lines.at(-1))
      if (lines.length > 1) take(context, lines[0])
      break
    case 'water':
      // An area shaded by its facilities is served by many systems.
      if (p.geometry && p.geometry.type !== 'Point') [section, note] = ['Area', undefined]
      take(
        context,
        lines.find((v) => !v.startsWith('Facility rating')),
      )
      break
    case 'crime':
      take(context, p.facts?.day)
      break
    case 'projects':
      take(context, lines[0])
      take(context, p.facts?.guide?.updated)
      break
    case 'bcer':
      take(context, p.legendLabel)
      break
    case 'heatShade':
      if (layer === 'Facilities') note = 'Facility hours and public access are unconfirmed.'
      if (layer === 'Forest') note = 'Tree cover indicates potential shade.'
      break
    case 'parcelmap': {
      const warning = lines.find((v) => v.startsWith('Research only'))
      if (warning) {
        note = warning
        lines.splice(lines.indexOf(warning), 1)
      }
      break
    }
  }
  const emphasis =
    profile.primary?.flatMap((key) => lines.filter((v) => v.startsWith(key + ' · ') || v.endsWith(key))) ?? []
  // Historical map colours change the total. Building and land figures in
  // the archive are current and must not be read as that year's breakdown.
  if (id === 'assessment' && measurement) {
    const current = lines.map((line) => (/^(Assessed|Land|Building) · /.test(line) ? 'Current ' + line : line))
    return {
      title,
      subtitle: unique([layer, distance]).join(' · '),
      primary: [measurement],
      section,
      more: current,
      note,
    }
  }
  const ordered = unique([measurement, ...preferred, ...emphasis, ...lines])
  const count = (profile.limit ?? 2) + (measurement ? 1 : 0) + (preferred.length ? 1 : 0)
  const subtitle = unique([context.length ? undefined : layer, ...context, distance]).join(' · ')
  return { title, subtitle, primary: ordered.slice(0, count), section, more: ordered.slice(count), note }
}

export function resultSubtitle(mode: MapAppId, place: Place, km?: number, measurement?: string) {
  const info = featureDetails(mode, place, undefined, measurement)
  return unique([
    distanceLabel(km),
    place.layer,
    info.subtitle && info.subtitle !== place.layer ? info.subtitle : info.primary[0],
  ]).join(' · ')
}
