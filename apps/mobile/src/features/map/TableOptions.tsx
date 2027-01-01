import { FieldGroup, ListItem, Picker, Switch, Text } from '@expo/ui'
import { useMemo, useState } from 'react'
import { columnStats } from '@/lib/featureAttributes'
import { allColumns, type DisplayedColumns, type TableLayout, type ResultRow } from '@/lib/mapApps/resultTable'
import { Supporting } from '../../components/native/Supporting'

export const tablePages = [
  { value: 'rows', label: 'Rows' },
  { value: 'columns', label: 'Columns' },
  { value: 'summary', label: 'Summary' },
] as const

export function ColumnOptions({
  columns,
  layout,
  save,
  busy,
}: {
  columns: DisplayedColumns
  layout: TableLayout
  save: (layout: TableLayout) => void
  busy: boolean
}) {
  const choices = columns.slice(1)
  const shown = choices.filter((c) => !layout.hidden.includes(c.id))
  const first = shown.find((c) => c.id === layout.first)?.id
  return (
    <>
      {shown.length > 1 ? (
        <FieldGroup.Section title="First column after Name">
          <Picker
            accessibilityLabel="First column after Name"
            selectedValue={first ?? ''}
            onValueChange={(id: string) => save({ hidden: layout.hidden, first: id || undefined })}
          >
            <Picker.Item label="Default order" value="" />
            {shown.map((c) => (
              <Picker.Item key={c.id} label={c.label} value={c.id} />
            ))}
          </Picker>
        </FieldGroup.Section>
      ) : null}
      <FieldGroup.Section title="Visible columns">
        {choices.map((c) => (
          <Switch
            key={c.id}
            testID={'show-column-' + c.id}
            label={c.label}
            value={!layout.hidden.includes(c.id)}
            disabled={busy}
            onValueChange={(on) =>
              save({
                first: !on && c.id === layout.first ? undefined : layout.first,
                hidden: on ? layout.hidden.filter((id) => id !== c.id) : [...layout.hidden, c.id],
              })
            }
          />
        ))}
        <ListItem testID="reset-columns" onPress={busy ? undefined : () => save(allColumns)}>
          Restore default columns
        </ListItem>
        <FieldGroup.SectionFooter>
          <Text>
            Name stays pinned. Search, summary and exported files use the visible columns. Choices are saved on this
            device for this map and layer.
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
    </>
  )
}

export function ColumnSummary({ columns, rows }: { columns: DisplayedColumns; rows: ResultRow[] }) {
  const [id, select] = useState('')
  const column = columns.find((c) => c.id === id) ?? columns.find((c) => c.numeric) ?? columns[0]
  const stats = useMemo(
    () =>
      columnStats(
        rows.map((row) => ({ properties: { value: row.cells[column.index] } })),
        { key: 'value', type: column.numeric ? 'numeric' : 'text' },
        5,
      ),
    [rows, column],
  )
  const counts = [
    ['With a value', stats.count],
    ['Missing', stats.missing],
    ['Distinct', stats.distinct],
  ] as const
  const numbers = [
    ['Minimum', stats.min],
    ['Median', stats.median],
    ['Average', stats.mean],
    ['Maximum', stats.max],
    ['Sum', stats.sum],
  ] as const
  return (
    <>
      <FieldGroup.Section title={rows.length.toLocaleString() + ' matching ' + (rows.length === 1 ? 'row' : 'rows')}>
        <Picker selectedValue={column.id} onValueChange={select} accessibilityLabel="Summary column">
          {columns.map((c) => (
            <Picker.Item key={c.id} value={c.id} label={c.label} />
          ))}
        </Picker>
        {[...counts, ...(column.numeric ? numbers : [])].map(([label, value]) =>
          value == null ? null : (
            <ListItem
              key={label}
              trailing={<Text>{value.toLocaleString(undefined, { maximumFractionDigits: 5 })}</Text>}
            >
              {label}
            </ListItem>
          ),
        )}
      </FieldGroup.Section>
      {!column.numeric && stats.topValues.length ? (
        <FieldGroup.Section title="Most frequent">
          {stats.topValues.map(({ value, count }) => (
            <ListItem key={value} trailing={<Supporting>{count.toLocaleString()}</Supporting>}>
              {value}
            </ListItem>
          ))}
        </FieldGroup.Section>
      ) : null}
    </>
  )
}
