import { HOUR, utc, type HazardRecord } from './records'
type Basin = 'AT' | 'EP'
// October 2024 KNHC discussion DDHH and quoted surface analysis DDHH.
// The 12 Oct 0605 Atlantic discussion explicitly cites 0600.
const SLOTS: Record<Basin, [number, number][]> = {
  AT: [
    [812, 806],
    [818, 812],
    [900, 818],
    [906, 900],
    [912, 906],
    [918, 912],
    [1000, 918],
    [1006, 1000],
    [1012, 1006],
    [1018, 1012],
    [1100, 1018],
    [1106, 1100],
    [1112, 1106],
    [1118, 1112],
    [1200, 1118],
    [1206, 1206],
    [1212, 1206],
    [1218, 1212],
    [1300, 1218],
    [1306, 1300],
  ],
  EP: [
    [810, 806],
    [822, 818],
    [910, 906],
    [922, 918],
    [1010, 1006],
    [1022, 1018],
    [1110, 1106],
    [1210, 1206],
    [1310, 1306],
  ],
}
function october(ddhh: number, minutes = 0) {
  return Date.UTC(2024, 9, Math.floor(ddhh / 100), ddhh % 100, minutes)
}
export function tropicalBulletin(time: number, basin: Basin) {
  const row = SLOTS[basin].find(([key]) => time >= october(key, 5) && time < october(key, 5) + 6 * HOUR)
  if (!row) return
  const [key, observed] = row
  const product =
    '202410' + String(key).padStart(4, '0') + '05-KNHC-' + (basin === 'AT' ? 'AXNT20-TWDAT' : 'AXPZ20-TWDEP')
  return {
    key,
    issued: october(key, 5),
    analysis: october(observed),
    product,
    url: 'https://mesonet.agron.iastate.edu/p.php?pid=' + product,
  }
}

type Position = [longitude: number, latitude: number]
type Analysis = { trough?: Position[]; itcz?: Position[][]; note?: string }

// Manually checked against the monsoon trough / ITCZ paragraphs of the
// linked bulletins. Preserve branches, gaps and named transition points.
// End at the last explicit coordinate even when an axis extends "beyond".
const AXES: Partial<Record<number, Analysis>> = {
  812: {
    trough: [
      [-16, 13],
      [-29.5, 6],
    ],
    note: 'NHC reported no Atlantic ITCZ in this analysis.',
  },
  810: {
    trough: [
      [-104, 18],
      [-106, 19],
      [-125, 10],
      [-137, 10],
      [-140, 11],
    ],
  },
  818: {
    trough: [
      [-30, 4],
      [-38, 6],
    ],
    itcz: [
      [
        [-38, 6],
        [-48, 7],
        [-53, 8],
      ],
    ],
  },
  822: {
    trough: [
      [-87, 12],
      [-107, 19],
      [-120, 9],
      [-138, 8],
      [-140, 8],
    ],
  },
  906: {
    itcz: [
      [
        [-21, 7],
        [-32, 7],
      ],
      [
        [-36, 5],
        [-48, 9],
      ],
    ],
    note: 'Only one trough coordinate was specified. The two ITCZ segments remain separate.',
  },
  910: {
    trough: [
      [-87.5, 13],
      [-94.5, 14],
      [-115, 10],
      [-134, 10],
      [-140, 9],
    ],
  },
  918: {
    trough: [
      [-17, 15],
      [-30, 7],
      [-38, 5],
    ],
    itcz: [
      [
        [-38, 5],
        [-49, 7],
        [-59, 9],
      ],
    ],
  },
  922: {
    trough: [
      [-86, 11],
      [-104, 14],
      [-116, 11],
      [-127, 8],
    ],
    itcz: [
      [
        [-127, 8],
        [-140, 9],
      ],
    ],
  },
  1006: {
    trough: [
      [-23, 10],
      [-32, 8],
    ],
    itcz: [
      [
        [-32, 8],
        [-50, 8],
      ],
      [
        [-40, 7],
        [-58, 10],
      ],
    ],
    note: 'The two ITCZ segments overlap in longitude in the NHC discussion.',
  },
  1010: {
    trough: [
      [-72, 11.5],
      [-87, 12.5],
      [-114, 12],
      [-121, 10],
    ],
    itcz: [
      [
        [-121, 10],
        [-125, 9],
        [-140, 10],
      ],
    ],
  },
  1018: {
    // TWDAT describes the trough through the 1008 hPa low. The tropical
    // waves section places that low on the 18°W wave at 14°N.
    trough: [
      [-17, 14.5],
      [-18, 14],
      [-33, 9],
    ],
    itcz: [
      [
        [-33, 9],
        [-39, 7],
      ],
      [
        [-41, 7],
        [-57, 9],
      ],
    ],
  },
  1022: {
    trough: [
      [-87, 12],
      [-93, 11],
      [-116, 10],
      [-123, 8],
    ],
    itcz: [
      [
        [-123, 8],
        [-134, 10],
        [-140, 10],
      ],
    ],
  },
  1106: {
    itcz: [
      [
        [-32, 9],
        [-43, 8],
      ],
      [
        [-45, 7],
        [-56, 6],
      ],
    ],
    note: 'One Atlantic trough longitude lacks a direction. That trough is omitted.',
  },
  1110: {
    trough: [
      [-86, 11],
      [-95, 10],
      [-110, 9],
      [-124, 9],
    ],
    itcz: [
      [
        [-124, 9],
        [-140, 11],
      ],
    ],
  },
  1206: {
    trough: [
      [-17, 14],
      [-27, 16],
      [-38, 8],
    ],
    note: 'The 06:05 UTC discussion cites a 06:00 UTC analysis.',
  },
  1210: {
    trough: [
      [-73, 11],
      [-83, 12],
      [-107, 8],
      [-124, 8.5],
    ],
    itcz: [
      [
        [-124, 8.5],
        [-131, 9.5],
        [-140, 9],
      ],
    ],
  },
  1306: {
    trough: [
      [-17, 15],
      [-31, 18],
      [-45, 9],
    ],
    itcz: [
      [
        [-45, 9],
        [-57, 13],
      ],
    ],
  },
  1310: {
    trough: [
      [-73, 11],
      [-82, 11],
      [-101, 8],
      [-110, 8],
      [-120, 7.5],
    ],
    itcz: [
      [
        [-120, 7.5],
        [-130, 9],
        [-140, 8],
      ],
    ],
  },
}

export function tropicalAnalysis(time: number, basin: Basin): HazardRecord[] {
  const bulletin = tropicalBulletin(time, basin)
  if (!bulletin) return []
  const data = AXES[bulletin.key]
  if (!data) return []
  const { analysis, issued, url } = bulletin
  const area = basin === 'AT' ? 'Atlantic' : 'Eastern Pacific'
  const segment = (title: string, color: string, coordinates: Position[]): HazardRecord => ({
    title,
    label: title,
    subtitle: area + ' · NHC surface analysis',
    geometry: { type: 'LineString', coordinates },
    color,
    from: analysis,
    rows: [
      ['Analysis', utc(analysis)],
      ['Discussion', utc(issued)],
    ],
    note: data.note ?? 'Retrospective analysis. Straight segments join the coordinates in this discussion.',
    url,
  })
  return [
    ...(data.trough ? [segment('Monsoon trough', '#34d399', data.trough)] : []),
    ...(data.itcz ?? []).map((line) => segment('ITCZ', '#51d9f8', line)),
  ]
}
