import { toCsv } from '@pgmaps/geo-toolkit/export'
import { downloadText } from '@/lib/download'
import { NAZKO, type Cloud } from '../cloud'
import type { TilePair } from '../tileMetrics'

export function downloadPairs(pairs: TilePair[], cloud: Pick<Cloud, 'id' | 'crs' | 'source'>) {
  const rows = pairs.flatMap(({ fm, sat }) =>
    [fm, sat].map((p, i) => ({
      model: i ? 'SegmentAnyTree' : 'ForestMamba',
      crs: 'EPSG:' + cloud.crs,
      tile_size_m: 20,
      ...p,
      source: '3Dtrees ' + (cloud.id === NAZKO ? '3794' : cloud.id) + ' · Irwin · doi.org/' + cloud.source,
    })),
  )
  downloadText(
    toCsv(Object.keys(rows[0]), rows, { quote: 'needed' }),
    cloud.id + '-' + pairs.length + '-tiles-fm-sat.csv',
    'text/csv',
  )
}
