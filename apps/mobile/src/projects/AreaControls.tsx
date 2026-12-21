import { useMemo, useState, useRef } from 'react'
import { Alert, Modal, View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { Button, FieldGroup, ListItem, RNHostView, Switch, Text } from '@expo/ui'
import { displayedColumns, tableSelection, type ResultSort } from '@/lib/mapApps/resultTable'
import { fillTemplate, formatValue } from '@/maps/project-areas/areaModel'
import { focusViews } from '@/maps/project-areas/focusLegendModel'
import { ResultGrid } from '../features/map/ResultGrid'
import { resultCsv, resultWorkbook } from '../features/map/tableExport'
import { shareTable } from '../features/map/shareTable'
import { useTheme } from '../components/theme'
import { Sheet, useSheetSearch } from '../components/native/Sheet'
import { SegmentedPicker } from '../components/native/SegmentedPicker'
import { FlexibleRow } from '../components/native/FlexibleRow'
import { Supporting } from '../components/native/Supporting'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { Swatch } from '../maps/Legend'
import type { Frame } from './sources'
import type { FilterChange } from './RecordResults'
import { areaDetail, areaTable, type AreaPanel } from './areaData'

type AreaProps = { panel: AreaPanel; frame: Frame }

function AreaTable({ panel, frame, close }: AreaProps & { close(): void }) {
  const { tableSurface } = useTheme()
  const [query, change] = useState('')
  const value = useSheetSearch('')
  const [sort, setSort] = useState<ResultSort>()
  const [sharing, busy] = useState(false)
  const anchor = useRef({ row: 0, field: 1 })
  const table = useMemo(() => areaTable(panel), [panel])
  const columns = useMemo(() => displayedColumns(table), [table])
  const rows = useMemo(() => tableSelection(table, query, '', sort, columns), [table, query, sort, columns])
  async function share(excel: boolean) {
    if (sharing || !rows.length) return
    busy(true)
    try {
      const data = excel
        ? await resultWorkbook(rows, columns, panel.level.label, () => new Promise((resolve) => setTimeout(resolve, 0)))
        : resultCsv(rows, columns)
      await shareTable(panel.level.id, data)
    } catch (error) {
      Alert.alert('Could not prepare the table', String(error))
    } finally {
      busy(false)
    }
  }
  return (
    <Modal animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
      <SafeAreaProvider style={{ backgroundColor: tableSurface }}>
        <Sheet
          visible
          fullScreen
          ownsScroll
          onClose={close}
          search={{ value, prompt: 'Search table', onChange: change, hasText: !!query }}
          title={sharing ? 'Preparing table…' : panel.level.label + ' · ' + rows.length.toLocaleString()}
          menu={{
            label: 'Table options',
            items: [
              { label: 'Share CSV', onPress: () => share(false), disabled: !rows.length || sharing },
              { label: 'Share Excel', onPress: () => share(true), disabled: !rows.length || sharing },
            ],
          }}
        >
          <ResultGrid
            anchor={anchor}
            rows={rows}
            columns={columns}
            sort={sort}
            onSort={setSort}
            formatValue={(id, n) =>
              formatValue(n, panel.level.fields.find((field) => field.property === id)?.format ?? 'number')
            }
            onSelect={(row) => {
              const selected = panel.rows[table.rows.findIndex((r) => r === row)]
              if (selected) frame.selectArea?.(selected.id)
              close()
            }}
            emptyMessage="No matching areas"
          />
        </Sheet>
      </SafeAreaProvider>
    </Modal>
  )
}

export function AreaCard({ panel, frame, onDrill }: AreaProps & { onDrill?: () => void }) {
  const focus = frame.areaFocus
  const [expanded, expand] = useState(false)
  if (!focus) return null
  const { row, answer, notes } = focus
  const views = focusViews(answer.state)
  return (
    <FieldGroup.Section title={panel.level.singular}>
      <FlexibleRow trailing={<Button variant="text" label="Close" onPress={() => frame.selectArea?.()} />}>
        <Text>{row.name}</Text>
      </FlexibleRow>
      {panel.level.drill && onDrill ? (
        <ListItem testID="area-drill" onPress={onDrill}>
          View operating areas
        </ListItem>
      ) : null}
      {views.length > 1 ? (
        <SegmentedPicker
          testID="area-focus-view"
          label="Colour this area by"
          options={views}
          value={focus.view}
          onChange={focus.change}
        />
      ) : null}
      {notes.map((note) => (
        <Supporting key={note}>{note}</Supporting>
      ))}
      {answer.state.ground ? <Supporting>Tap the map for flight years and listed density.</Supporting> : null}
      {answer.state.status === 'error' || answer.state.groundError ? (
        <ListItem onPress={focus.retry}>Retry LiDAR coverage</ListItem>
      ) : null}
      <ListItem onPress={() => expand(!expanded)}>
        {expanded ? 'Hide area details' : 'Area details and flights'}
      </ListItem>
      {expanded ? (
        <>
          {areaDetail(row, panel.level).map((line) => (
            <Text key={line}>{line}</Text>
          ))}
          {panel.level.lists.map((list) => {
            const items = row.properties[list.property]
            return Array.isArray(items) && items.length ? (
              <Text key={list.property}>
                {[
                  list.label,
                  ...items.map((item) => fillTemplate(list.text, [item, row.properties], { encode: false })),
                ].join('\n')}
              </Text>
            ) : null
          })}
        </>
      ) : null}
    </FieldGroup.Section>
  )
}

export function AreaOptions({
  panel,
  frame,
  onFilter,
  onBack,
}: AreaProps & { onFilter: FilterChange; onBack?: () => void }) {
  const [open, show] = useState(false)
  const [classes, expand] = useState(false)
  return (
    <FieldGroup.Section>
      {panel.from && onBack ? <ListItem onPress={onBack}>{'Back to ' + panel.from}</ListItem> : null}
      <ListItem testID="area-table" onPress={() => show(true)}>
        Table and exports
      </ListItem>
      {open ? (
        <RNHostView matchContents={{ vertical: true }}>
          <View>
            <AreaTable frame={frame} panel={panel} close={() => show(false)} />
          </View>
        </RNHostView>
      ) : null}
      <ListItem onPress={() => expand(!classes)}>{classes ? 'Hide class filters' : 'Filter classes'}</ListItem>
      {classes ? (
        <>
          {panel.classes.map((c) => (
            <ListItem
              key={c.value}
              leading={<Swatch color={c.color} symbol="area" />}
              trailing={c.hidden ? undefined : <RowIcon name={ROW_ICONS.selected} />}
              onPress={() => onFilter({ ['hide:' + c.value]: c.hidden ? '' : '1' })}
            >
              {c.label + ' · ' + c.count.toLocaleString()}
            </ListItem>
          ))}
          {panel.colour.hatch ? (
            <Switch
              label={panel.colour.hatch.label}
              value={panel.hatchShown}
              onValueChange={(v) => onFilter({ hatch: v ? '' : 'off' })}
            />
          ) : null}
        </>
      ) : null}
    </FieldGroup.Section>
  )
}
