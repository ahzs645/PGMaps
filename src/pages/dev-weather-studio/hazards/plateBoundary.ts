import { EARTH_RADIUS_KM as R, haversineKm } from '@/lib/geo'
import type { Linework } from './earthquakeContext'

// PB2002 Code / PlateName legend. P. Bird, Hugo Ahlenius / Nordpil, ODC-By 1.0.
// https://github.com/fraxen/tectonicplates/blob/master/GeoJSON/PB2002_plates.json
const names: Record<string, string> = {
  AF: 'Africa',
  AM: 'Amur',
  AN: 'Antarctica',
  AP: 'Altiplano',
  AR: 'Arabia',
  AS: 'Aegean Sea',
  AT: 'Anatolia',
  AU: 'Australia',
  BH: 'Birds Head',
  BR: 'Balmoral Reef',
  BS: 'Banda Sea',
  BU: 'Burma',
  CA: 'Caribbean',
  CL: 'Caroline',
  CO: 'Cocos',
  CR: 'Conway Reef',
  EA: 'Easter',
  EU: 'Eurasia',
  FT: 'Futuna',
  GP: 'Galapagos',
  IN: 'India',
  JF: 'Juan de Fuca',
  JZ: 'Juan Fernandez',
  KE: 'Kermadec',
  MA: 'Mariana',
  MN: 'Manus',
  MO: 'Maoke',
  MS: 'Molucca Sea',
  NA: 'North America',
  NB: 'North Bismarck',
  ND: 'North Andes',
  NH: 'New Hebrides',
  NI: "Niuafo'ou",
  NZ: 'Nazca',
  OK: 'Okhotsk',
  ON: 'Okinawa',
  PA: 'Pacific',
  PM: 'Panama',
  PS: 'Philippine Sea',
  RI: 'Rivera',
  SA: 'South America',
  SB: 'South Bismarck',
  SC: 'Scotia',
  SL: 'Shetland',
  SO: 'Somalia',
  SS: 'Solomon Sea',
  SU: 'Sunda',
  SW: 'Sandwich',
  TI: 'Timor',
  TO: 'Tonga',
  WL: 'Woodlark',
  YA: 'Yangtze',
}

const radians = Math.PI / 180
type XY = GeoJSON.Position

function angle(a: XY, b: XY) {
  return haversineKm(a[1], a[0], b[1], b[0]) / R
}

function bearing(a: XY, b: XY) {
  const d = (b[0] - a[0]) * radians
  const la = a[1] * radians,
    lb = b[1] * radians
  return Math.atan2(Math.sin(d) * Math.cos(lb), Math.cos(la) * Math.sin(lb) - Math.sin(la) * Math.cos(lb) * Math.cos(d))
}

/** Perpendicular great-circle distance when the foot lies on the short arc.
 * Otherwise use the closer endpoint. This also handles a date-line crossing. */
function segmentDistance(p: XY, a: XY, b: XY) {
  const length = angle(a, b)
  const distance = angle(a, p)
  if (!length) return distance * R
  const offset = bearing(a, p) - bearing(a, b)
  const along = Math.atan2(Math.sin(distance) * Math.cos(offset), Math.cos(distance))
  if (along <= 0 || along >= length) return Math.min(distance, angle(b, p)) * R
  return R * Math.asin(Math.min(1, Math.abs(Math.sin(distance) * Math.sin(offset))))
}

export function nearestBoundary(position: XY, lines: Linework) {
  let closest = Infinity
  let code = ''
  for (const { geometry, properties } of lines.features) {
    const paths = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates
    for (const path of paths)
      for (let i = 1; i < path.length; i++) {
        const km = segmentDistance(position, path[i - 1], path[i])
        if (km < closest) {
          closest = km
          code = properties.label
        }
      }
  }
  if (!code) return null
  return {
    km: closest,
    code,
    names: code
      .split('-')
      .map((key) => names[key] ?? key)
      .join(' and '),
  }
}
