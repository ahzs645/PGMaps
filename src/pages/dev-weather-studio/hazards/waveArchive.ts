import { EARTH_RADIUS_KM } from '@/lib/geo'
import { HOUR, utc, type HazardRecord, type Row } from './records'
import { tropicalBulletin } from './tropicalArchive'

// NHC Atlantic Tropical Weather Discussions, public archive via Iowa State.
// Keys are nominal UTC YYYYMMDDHHmm in <key>-KNHC-AXNT20-TWDAT. Each excerpt
// comes from the TROPICAL WAVES section. Line wrapping has been normalized.
// The groups are our manual matches, never NHC identifiers. Preserve gaps
// where the text gives two longitudes, only a place name or only a nearby low.
type Group = 'atlantic' | 'antilles' | 'africa' | 'caribbean'
type Report = [group: Group, west: number, north: number, south: number | null, excerpt: string]
const reports: Record<string, Report[]> = {
  '202410081205': [
    [
      'atlantic',
      30.5,
      18,
      null,
      'An eastern Atlantic tropical wave is west of the Cabo Verde Islands near 30.5W from 18N southward, and moving westward around 10 kt.',
    ],
    [
      'antilles',
      55,
      17,
      null,
      'A central Atlantic tropical wave is near 55W from 17N southward, and moving westward around 10 kt.',
    ],
  ],
  '202410081805': [
    [
      'atlantic',
      31,
      18,
      null,
      'An Atlantic Ocean tropical wave is along 31W, from 18N southward, moving westward 10 knots.',
    ],
  ],
  '202410090005': [
    [
      'atlantic',
      32,
      18,
      4,
      'A tropical wave is in the E Atlantic from 04N to 18N with axis near 32W, moving westward 10 knots.',
    ],
    [
      'antilles',
      58,
      17,
      7,
      'A tropical wave is E of the Lesser Antilles from 07N to 17N with axis near 58W, moving westward 10 knots.',
    ],
  ],
  '202410090605': [
    [
      'atlantic',
      34,
      17,
      null,
      'An eastern Atlantic tropical wave is near 34W from 17N southward, and moving westward at 10 to 15 kt.',
    ],
    [
      'antilles',
      57,
      17,
      null,
      'Another tropical wave is east of the Lesser Antilles near 57W from 17N southward, and moving westward at 5 to 10 kt.',
    ],
  ],
  '202410091205': [
    [
      'atlantic',
      35,
      19,
      null,
      'An eastern Atlantic tropical wave is near 35W from 19N southward, and moving westward at 10 to 15 kt.',
    ],
    [
      'antilles',
      58,
      17,
      null,
      'Another tropical wave is east of the Lesser Antilles near 58W from 17N southward, and moving westward at 5 to 10 kt.',
    ],
  ],
  '202410091805': [
    [
      'atlantic',
      36,
      15,
      null,
      'An eastern Atlantic tropical wave is along 36W, south of 15N, moving westward at 10-15 kt.',
    ],
    [
      'antilles',
      60,
      16,
      null,
      'A tropical wave is approaching the Lesser Antilles, located along 60W, south of 16N, moving westward at 10-15 kt.',
    ],
  ],
  '202410100005': [
    [
      'atlantic',
      37,
      14,
      2,
      'A tropical wave is in the central Atlantic extending from 02N to 14N with axis near 37W, moving westward at 10-15 kt.',
    ],
    [
      'antilles',
      61,
      16,
      null,
      'A tropical wave is just E of the Windward Islands, located along 61W, south of 16N, moving westward at 10-15 kt.',
    ],
  ],
  '202410100605': [
    [
      'atlantic',
      39,
      14,
      null,
      'A central Atlantic tropical wave is near 39W from 14N southward, and moving westward around 10 kt.',
    ],
  ],
  '202410101205': [
    [
      'atlantic',
      40,
      15,
      null,
      'A central Atlantic tropical wave is near 40W from 15N southward, and moving westward around 10 kt.',
    ],
  ],
  '202410101805': [
    [
      'africa',
      18,
      20,
      9,
      'A new tropical wave emerged off the coast of Africa this morning. The axis of this wave is analyzed along 18W from 09N to 20N. … This system is estimated to be moving westward to west-northwest at 15 to 20 kt.',
    ],
    [
      'atlantic',
      41,
      16,
      5,
      'A central Atlantic tropical wave has is axis along 41W from 05N to 16N. It is moving westward at 10 to 15 kt.',
    ],
    [
      'antilles',
      63,
      17,
      null,
      'An eastern Caribbean tropical wave has its axis along 63W south of 17N into eastern Venezuela. It is moving westward at about 10 kt.',
    ],
  ],
  '202410110005': [
    [
      'atlantic',
      43,
      13,
      3,
      'A tropical wave is in the central Atlantic extending from 03N to 13N with axis near 43W, moving westward at 10 to 15 kt.',
    ],
  ],
  '202410110605': [
    [
      'africa',
      22,
      18,
      null,
      'A far eastern Atlantic tropical wave is near 22W from 18N southward through a 1006 mb low near 14N22W. it is moving west at 15 to 20 kt.',
    ],
    [
      'atlantic',
      44,
      13,
      null,
      'A central Atlantic tropical wave is near 44W from 13N southward, and moving west at 10 to 15 kt.',
    ],
  ],
  '202410111205': [
    [
      'africa',
      23,
      18,
      null,
      'A far eastern Atlantic tropical wave is near 23W from 18N southward through a 1006 mb low near 14N23W, moving west at 15 kt.',
    ],
    [
      'atlantic',
      45,
      13,
      null,
      'A central Atlantic tropical wave is near 45W from 13N southward, and moving west at 10 to 15 kt.',
    ],
  ],
  '202410111805': [
    [
      'africa',
      25,
      10,
      8,
      'An eastern Atlantic tropical wave, co-located with AL94, is along 25W from 08N to 10N and moving westward at 10-15 kt.',
    ],
    [
      'atlantic',
      47,
      12,
      null,
      'A central Atlantic tropical wave is near 47W from 12N southward, moving westward at 10-15 kt.',
    ],
  ],
  '202410120005': [
    [
      'africa',
      26,
      20,
      7,
      'A far eastern Atlantic tropical wave that passes through Al94 is along 26W from 07N to 20N. It is moving westward near 15 kt.',
    ],
    [
      'atlantic',
      49,
      14,
      5,
      'A central Atlantic tropical wave has its axis along is near 49W from 05N to 14N, moving westward at 10-15 kt.',
    ],
  ],
  '202410120605': [
    [
      'atlantic',
      53,
      14,
      null,
      'A central Atlantic tropical wave is along 53W, south of 14N, moving westward at 10-15 kt.',
    ],
    [
      'caribbean',
      72,
      17,
      null,
      'A western Caribbean Sea tropical wave is along 72W, south of 17N, moving westward at 10-15 kt.',
    ],
  ],
  '202410121205': [
    [
      'atlantic',
      54,
      15,
      null,
      'A central Atlantic tropical wave is along 54W, south of 15N, moving westward at 10-15 kt.',
    ],
    [
      'caribbean',
      73,
      18,
      null,
      'A western Caribbean Sea tropical wave is along 73W, south of 18N, moving westward at 10-15 kt.',
    ],
  ],
  '202410121805': [
    ['africa', 30, 22, null, 'A tropical wave is along 30W, south of 22N, moving westward at 10-15 kt.'],
    [
      'atlantic',
      56,
      15,
      null,
      'A central Atlantic tropical wave is along 56W, south of 15N, moving westward at 10-15 kt.',
    ],
    [
      'caribbean',
      75,
      18,
      null,
      'A weak central Caribbean tropical wave is along 75W, south of 18N, moving westward at an uncertain 10-15 kt.',
    ],
  ],
  '202410130005': [
    [
      'africa',
      30,
      23,
      10,
      'An eastern Atlantic tropical wave has its axis along 30W from 10N to 23N. Low pressure of 1009 mb is along the wave near 18N. This system is moving westward at 10-15 kt.',
    ],
    [
      'caribbean',
      75,
      18,
      null,
      'A weak central Caribbean tropical wave is along 75W south of 18N to inland northwest Colombia, moving westward around 10 kt.',
    ],
  ],
  '202410130605': [
    [
      'africa',
      31,
      23,
      null,
      'An eastern Atlantic tropical wave (AL94) is along 31W, south of 23N. A 1009 mb low pressure is along the wave near 18N. This system is moving westward at 10-15 kt.',
    ],
    [
      'atlantic',
      58,
      18,
      null,
      'A central Atlantic tropical wave is along 58W, south of 18N, moving westward at 10-15 kt.',
    ],
    [
      'caribbean',
      76,
      18,
      null,
      'A central Caribbean tropical wave is along 76W, south of 18N, moving westward at 10-15 kt.',
    ],
  ],
}

const STEP = 6 * HOUR
const START = Date.UTC(2024, 9, 8, 15)
const END = Date.UTC(2024, 9, 13, 12)

function readings(time: number) {
  const issue = tropicalBulletin(time, 'AT')
  if (!issue || !(issue.issued <= time && time < issue.issued + STEP && issue.analysis <= issue.issued)) return []
  const key = issue.product.slice(0, 12)
  // The 12 Oct 0605 text says 0600 analysis and imagery through 0555.
  // Keep its named positions without assigning a different time or motion.
  const ambiguous = key === '202410120605'
  return (reports[key] ?? []).map(([group, west, north, south, excerpt]) => {
    const motion = excerpt.match(/\bmoving (.+)\.$/)?.[1] ?? ''
    // Fail closed on direction spans and qualified "uncertain" speeds.
    const match = motion.match(/^west(?:ward)? (?:(?:at|around|about|near) )*(\d+)(?:(?: to |-)(\d+))? (?:kt|knots)$/)
    const speeds = !match || ambiguous ? [] : match.slice(1).filter(Boolean).map(Number)
    return { ...issue, group, west, north, south, excerpt, motion, speeds, ambiguous }
  })
}

type Reading = ReturnType<typeof readings>[number]
const limit = ({ west, north }: Reading) => [-west, north]
const position = ({ west, north }: Reading) => west + '°W · ' + north + '°N'

/** Compare only consecutive six-hour analyses already published by this frame.
 * Never bridge a missing report, duplicate analysis or eastward correction.
 * An abrupt change in the axis length also breaks the endpoint trail. */
function history(current: Reading) {
  const track = [current]
  while (track.length < 5) {
    const latest = track[0]
    const previous = readings(latest.issued - STEP).find((item) => item.group === current.group)
    if (
      !previous ||
      previous.ambiguous ||
      latest.ambiguous ||
      latest.analysis - previous.analysis !== STEP ||
      previous.west >= latest.west ||
      Math.abs(previous.north - latest.north) > 5
    )
      break
    track.unshift(previous)
  }
  return track
}

/** Constant due-west heading at the reported northern latitude. Each knot
 * travels one nautical mile per hour. The reported speeds stay distinct. */
function project(item: Reading) {
  const kmPerDegree = (Math.PI / 180) * EARTH_RADIUS_KM * Math.cos((item.north * Math.PI) / 180)
  return item.speeds.map((speed) => item.west + (6 * speed * 1.852) / kmPerDegree)
}

function range(west: number[]) {
  return west.map((value) => value.toFixed(1)).join('–') + '°W'
}

function estimates(item: Reading): HazardRecord[] {
  const west = project(item)
  if (!west.length) return []
  const rows: Row[] = [
    ['Surface analysis', utc(item.analysis)],
    ['Nominal discussion', utc(item.issued)],
    ['Reported motion', item.motion],
    ['Start', position(item)],
    ['Estimate at', utc(item.analysis + STEP)],
    ['After 6 hours', range(west) + ' · ' + item.north + '°N'],
  ]
  const base = {
    motionEstimate: true,
    color: '#ff94ed',
    from: item.analysis,
    title: 'Experimental wave motion',
    subtitle: 'PGMaps · historical estimate',
    rows,
    url: item.url,
    note:
      'PGMaps moves the northern limit due west for six hours from the analysis, holding latitude and reported speeds constant. Each dot represents a reported speed. The estimate can end before the bulletin time. NHC did not issue this estimate.\n\n“' +
      item.excerpt +
      '”',
  }
  const ends = west.map((longitude) => [-longitude, item.north])
  const points: HazardRecord[] = ends.map((coordinates, i) => ({
    ...base,
    geometry: { type: 'Point', coordinates },
    radius: 3,
    label: i === ends.length - 1 ? '+6 h' : undefined,
    rows: [...rows, ['This dot', item.speeds[i] + ' kt']],
  }))
  return [{ ...base, geometry: { type: 'LineString', coordinates: [limit(item), ...ends] }, line: 'dashed' }, ...points]
}

/** Independent NHC analyses available on the Milton replay clock. No later
 * bulletin contributes positions, continuity or the prior-step comparison. */
export function waveArchive(time: number, showMotion = false): HazardRecord[] {
  if (!(time >= START && time <= END)) return []
  const records: HazardRecord[] = []
  for (const item of readings(time)) {
    const { north, west, south, analysis, issued, url } = item
    const track = history(item)
    const previous = track[track.length - 2]
    const rows: Row[] = [
      ['Surface analysis', utc(analysis)],
      ['Nominal discussion', utc(issued)],
      ['Northern limit', position(item)],
      ['Southern limit', south === null ? 'Unspecified' : south + '°N'],
      ['Reported motion', item.motion],
    ]
    if (previous) {
      records.push({
        geometry: { type: 'LineString', coordinates: track.map(limit) },
        color: '#ffd295',
        from: analysis,
        title: 'Wave history',
        subtitle: 'PGMaps · matched northern limits',
        rows: track.map((entry) => [utc(entry.analysis)!, position(entry)]),
        note: 'PGMaps links northern limits from consecutive NHC analyses. Latitude can change when the wave length changes. The line does not trace a storm centre.',
        url: previous.url,
      })
      if (showMotion && previous.speeds.length) {
        rows.push(
          ['Previous analysis', utc(previous.analysis)],
          ['Previous motion', previous.motion],
          ['PGMaps prior +6 h estimate', range(project(previous))],
          ['Reported at +6 h', west + '°W'],
        )
      }
    }
    const title = south === null ? 'Wave endpoint' : 'Tropical wave'
    const caution = item.ambiguous
      ? 'The analysis and discussion are only five minutes apart. Timing is uncertain. No projection is shown.'
      : !item.speeds.length
        ? 'The stated motion is uncertain. No projection is shown.'
        : ''
    records.push({
      geometry:
        south === null
          ? { type: 'Point', coordinates: limit(item) }
          : {
              type: 'LineString',
              coordinates: [
                [-west, south],
                [-west, north],
              ],
            },
      title,
      label: title,
      from: analysis,
      subtitle: 'Atlantic · NHC analysis',
      rows,
      note: [caution, '“' + item.excerpt + '”'].filter(Boolean).join('\n\n'),
      color: '#f3aa64',
      url,
    })
    if (showMotion) records.push(...estimates(item))
  }
  return records
}
