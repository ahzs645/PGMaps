import { arcFeatures } from './transport'
import {
  HOUR,
  latest,
  number,
  quantity,
  text,
  timestamp,
  utc,
  type HazardFeed,
  type HazardRecord,
  type Props,
  type Shape,
} from './records'

const SUMMARY =
  'https://mapservices.weather.noaa.gov/tropical/rest/services/tropical/NHC_tropical_weather_summary/MapServer'

export const NHC_WIND_BANDS = [
  { color: '#65ddf0', knots: 34 },
  { color: '#ffd673', knots: 50 },
  { color: '#ff697e', knots: 64 },
].map((band) => ({ ...band, label: band.knots + ' kt' }))

// Watch-Warning (8) renderer codes from NOAA's summary service. A warning line
// describes a stretch of coastline, rather than the inland extent of hazards.
const COASTAL = new Map([
  ['HWA', ['Hurricane watch', '#ff8ac0']],
  ['HWR', ['Hurricane warning', '#ff384e']],
  ['TWA', ['Tropical storm watch', '#ffe66f']],
  ['TWR', ['Tropical storm warning', '#65b7ff']],
])

/** The hurricane scale applies only to tropical cyclones. Wind speeds in the
 * NHC point products are the maximum sustained one-minute wind in knots. */
export function hurricaneCategory(wind: number) {
  return wind >= 137 ? 5 : wind >= 113 ? 4 : wind >= 96 ? 3 : wind >= 83 ? 2 : wind >= 64 ? 1 : 0
}

export function cycloneColor(wind: number) {
  return ['#70e8e8', '#ffe477', '#ffae64', '#ff735a', '#f55789', '#db83ff'][hurricaneCategory(wind)]
}

// NHC uses both compact UTC date-time groups and local advisory labels.
function positionTime(p: Props) {
  const code = String(p.validtime ?? p.dtg ?? '')
  const match = code.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})?$/)
  if (match) {
    const [, year, month, day, hour, minute = '00'] = match
    const iso = year + '-' + month + '-' + day + 'T' + hour + ':' + minute
    const ms = timestamp(iso + ':00Z')
    if (ms !== undefined && new Date(ms).toISOString().startsWith(iso)) return utc(ms)
  }
  return text(p.fldatelbl) || text(p.datelbl) || text(p.validtime)
}

export function readCyclone(layer: number, feature: GeoJSON.Feature<Shape, Props>): HazardRecord[] {
  const { geometry, properties: p } = feature
  const issued = timestamp(p.idp_filedate)
  const basin = text(p.basin)
  if (layer === 3) {
    // The off-season service can retain an old area with zero chance.
    const probability = Number.parseFloat(String(p.prob7day))
    if (probability === 0) return []
    return [
      {
        geometry,
        from: issued,
        until: issued === undefined ? undefined : issued + 7 * 24 * HOUR,
        title: 'Potential development area',
        subtitle: basin,
        color: !Number.isFinite(probability)
          ? '#cbd5e1'
          : probability >= 70
            ? '#fa637c'
            : probability >= 40
              ? '#ffab5f'
              : '#fada5d',
        rows: [
          ['2-day chance', text(p.prob2day)],
          ['7-day chance', text(p.prob7day)],
          ['Product time', utc(issued)],
        ],
        note: 'Chance of tropical cyclone formation in this area.',
      },
    ]
  }
  const past = layer === 10 || layer === 11
  const wind = number(p.maxwind ?? p.intensity)
  const gust = number(p.gust)
  const pressure = number(p.mslp)
  const category = number(p.ssnum ?? p.ss)
  const lead = layer === 5 ? number(p.tau) : undefined
  const name = text(p.stormname) || text(p.stormid) || text(p.idp_source).split('_')[0] || 'Cyclone'
  if (layer === 16) {
    // Use the issued wind field polygon. The forecast radii in layer 15
    // represent different times and should never be stacked on this field.
    const threshold = NHC_WIND_BANDS.find((band) => band.knots === number(p.radii))
    if (!threshold || issued === undefined) return []
    const quadrants = [p.ne, p.se, p.sw, p.nw].map(number)
    return [
      {
        geometry,
        from: issued,
        until: issued + 6 * HOUR,
        title: name + ' · ' + threshold.label + ' wind radii',
        color: threshold.color,
        subtitle: basin,
        rows: [
          ['Advisory', text(p.advnum)],
          ['Product time', utc(issued)],
          ['Valid time', positionTime(p)],
          [
            'NE · SE · SW · NW',
            quadrants.every((q) => q !== undefined && q >= 0) ? quadrants.join(' · ') + ' nmi' : undefined,
          ],
        ],
        note: 'Maximum wind extent by quadrant at the advisory time. Winds can vary within each area.',
      },
    ]
  }
  if (layer === 8) {
    const watch = COASTAL.get(text(p.tcww))
    if (!watch || issued === undefined) return []
    const [label, color] = watch
    return [
      {
        geometry,
        from: issued,
        // NHC does not encode an expiry in this layer. Limit the segment to
        // one advisory cycle and direct readers to the full bulletin.
        until: issued + 6 * HOUR,
        title: name + ' · ' + label,
        color,
        label,
        subtitle: basin,
        rows: [
          ['Advisory', text(p.advisnum)],
          ['Product time', utc(issued)],
        ],
        note: 'Coastal segment only. Check the latest NHC bulletin for changes and inland impacts.',
      },
    ]
  }
  const type =
    layer === 7
      ? 'Forecast cone'
      : layer === 6
        ? 'Forecast track'
        : layer === 5
          ? lead === 0
            ? 'Advisory position'
            : 'Forecast position'
          : layer === 10
            ? 'Past position'
            : 'Past track'
  const color = wind !== undefined && wind >= 0 ? cycloneColor(wind) : past ? '#b7dffa' : '#e9a8ff'
  return [
    {
      geometry,
      from: issued,
      until: issued === undefined ? undefined : issued + 120 * HOUR,
      title: `${name} · ${type}`,
      subtitle: [text(p.stormtype), basin].filter(Boolean).join(' · '),
      color,
      radius: past ? 3.5 : 6,
      line: layer === 6 ? 'dashed' : undefined,
      label: lead === 0 ? name : lead !== undefined && lead > 0 && lead <= 120 ? '+' + lead + ' h' : undefined,
      rows: [
        ['Advisory', text(p.advisnum)],
        ['Product time', utc(issued)],
        ['Position time', positionTime(p)],
        ['Hurricane category', category !== undefined && category >= 1 && category <= 5 ? category : undefined],
        ['Sustained wind', wind !== undefined && wind > 0 ? quantity(wind, 'kt') : undefined],
        ['Gust', gust !== undefined && gust > 0 ? quantity(gust, 'kt') : undefined],
        ['Pressure', pressure !== undefined && pressure > 0 ? quantity(pressure, 'hPa') : undefined],
      ],
      note:
        layer === 7
          ? 'The cone represents uncertainty in the track of the centre. Dangerous conditions can extend far beyond it.'
          : undefined,
    },
  ]
}

export async function cyclones(signal: AbortSignal): Promise<HazardFeed> {
  // The summary service groups all storm wallets across the three NHC basins.
  const ids = [3, 5, 6, 7, 8, 10, 11, 16]
  const pages = await Promise.allSettled(ids.map((id) => arcFeatures(`${SUMMARY}/${id}`, signal)))
  if (pages.every((page) => page.status === 'rejected')) throw new Error('NHC unavailable')
  const records = pages.flatMap((page, index) =>
    page.status === 'fulfilled' ? page.value.items.flatMap((item) => readCyclone(ids[index], item)) : [],
  )
  return {
    records,
    source: 'NOAA NHC',
    asOf: latest(
      records.map((r) => r.from),
      Date.now(),
    ),
    partial: pages.some((p) => p.status === 'rejected' || p.value.partial),
  }
}
