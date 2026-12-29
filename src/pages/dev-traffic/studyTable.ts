import { useMemo } from 'react'
import { defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import type { Study } from './model'

type SurveyRow = Study & { count?: number; periods?: number }
export function useStudyTable(items: SurveyRow[], id: string, choose: (id: string) => void, measure?: string) {
  const sources = useMemo(
    () =>
      items.length
        ? [
            defineTableSource<SurveyRow>({
              id: 'surveys',
              label: measure ?? 'Surveys',
              rows: items,
              shape: 'point',
              color: '#6551c9',
              columns: [
                textColumn('name', 'Intersection', (s) => s.title, { width: 280 }),
                textColumn('date', 'Survey date', (s) => s.day),
                ...(measure
                  ? [
                      numberColumn<SurveyRow>('observed', measure, (s) => s.count),
                      numberColumn<SurveyRow>('periods', '15 min periods', (s) => s.periods),
                    ]
                  : []),
                textColumn('source', 'Source', (s) => s.source),
                textColumn('id', 'Survey ID', (s) => s.id),
                numberColumn('lat', 'Latitude', (s) => s.lat, { format: (n) => n.toFixed(5) }),
                numberColumn('lon', 'Longitude', (s) => s.lon, { format: (n) => n.toFixed(5) }),
              ],
              getRowId: (r) => r.id,
              getRowCenter: (r) => [r.lon, r.lat],
            }),
          ]
        : [],
    [items, measure],
  )
  return useMapTable({
    sources,
    selectedRowId: id,
    onSelectRow: (r: SurveyRow) => choose(r.id),
    flyOnSelect: false,
    inlineButton: true,
    buttonText: null,
    url: false,
  })
}
