import { defineTableSource } from '@/components/map/useMapTable'
import { textColumn, numberColumn } from '@/components/map/tableColumns'
import type { Atlas, RecordRow } from './model'

export function tableSource(atlas: Atlas, id: string, label: string, rows: RecordRow[]) {
  return defineTableSource<RecordRow>({
    id,
    label,
    rows,
    getRowId: (r) => r.id,
    getRowCenter: id === 'names' ? undefined : (r) => r.point ?? null,
    exportFileName: 'road-radio-' + id + '.csv',
    columns: [
      textColumn('name', 'Name', (r) => r.name),
      textColumn('channel', 'Label', (r) => r.channel),
      textColumn('mhz', 'ISED MHz', (r) => atlas.channels.get(r.channel)?.mhz),
      textColumn('status', 'Review', (r) => r.status),
      textColumn('type', 'Type', (r) => r.kind),
      textColumn('district', 'District', (r) => atlas.districts.get(r.district)?.name),
      textColumn('date', 'Date', (r) => r.date),
      textColumn('sheet', 'Map', (r) => r.sheet?.name),
      textColumn('exclusion', 'Excluded within', (r) => atlas.channels.get(r.channel)?.exclusion),
      textColumn('alternate', 'Other label', (r) => r.alternate),
      textColumn('alternateMhz', 'Other ISED MHz', (r) => r.alternate && atlas.channels.get(r.alternate)?.mhz),
      textColumn('printed', 'Printed MHz', (r) => r.printed),
      textColumn('evidence', 'Evidence', (r) => r.evidence),
      textColumn('notes', 'Notes', (r) => r.note),
      textColumn('source', 'Source', (r) => r.sheet?.url),
      textColumn('copy', 'Other edition', (r) => r.sheet?.alternate),
      numberColumn<RecordRow>('lng', 'Longitude', (r) => r.point?.[0] ?? null),
      numberColumn<RecordRow>('lat', 'Latitude', (r) => r.point?.[1] ?? null),
      textColumn('limits', 'Use', (r) =>
        r.status === 'Personal note'
          ? 'Personal observation only'
          : r.point
            ? 'Printed text position only. Follow posted signs.'
            : 'Planning record only. Follow posted signs.',
      ),
    ],
  })
}
