import { Column, FieldGroup, Picker, Row, Spacer } from '@expo/ui'
import { ResultGrid } from './ResultGrid'
import { Supporting } from '../../components/native/Supporting'
import type { SheetProps } from '../../components/native/Sheet.types'
import { useEffect, useMemo, useState } from 'react'
import { Alert, useWindowDimensions } from 'react-native'
import type { ViewportBounds } from '@/lib/featureBounds'
import * as Sharing from 'expo-sharing'
import { resultCsv, resultWorkbook } from './tableExport'
import { ColumnOptions, ColumnSummary, tablePages } from './TableOptions'
import { SegmentedPicker } from '../../components/native/SegmentedPicker'
import {
  allColumns,
  displayedColumns,
  resultSearchIndex,
  type TableLayout,
  resultTable,
  tableInView,
  tableSelection,
  type ResultSort,
  type ResultRow,
} from '@/lib/mapApps/resultTable'
import type { Workspace } from '../../maps/useMapWorkspace'
import { writeExport } from '../../storage/expoStorage'

const emptyTable = resultTable([], [])
const scopes = [
  { value: 'all', label: 'All' },
  { value: 'visible', label: 'Visible' },
] as const

/** The sheet menu and all three sections use the same selection, including offscreen rows. */
export function useResultTable(w: Workspace, query: string) {
  const visible = w.panel === 'table'
  const { width, height } = useWindowDimensions()
  const wide = width > height && width >= 640
  const [scope, setScope] = useState<'all' | 'visible'>('all')
  const [bounds, setBounds] = useState<ViewportBounds>()
  const currentView = w.currentView
  const [layer, choose] = useState('')
  const [sort, setSort] = useState<ResultSort>()
  const [section, changeSection] = useState<(typeof tablePages)[number]['value']>('rows')
  const [saving, setSaving] = useState(false)
  const [sharing, setSharing] = useState<'csv' | 'xlsx'>()
  useEffect(() => {
    choose('')
    setSort(undefined)
    changeSection('rows')
    setScope('all')
    setBounds(undefined)
    if (!visible) return
    // Snapshot the map the user opened the table from. Rotation can change
    // the hidden map's bounds but must not change the records being reviewed.
    let active = true
    void currentView()
      ?.then(({ bounds }) => {
        if (active) setBounds(bounds)
      })
      .catch(() => {
        // The map may not be ready. All results remain usable.
      })
    return () => {
      active = false
    }
  }, [visible, w.app.id, w.offline?.id, currentView])
  const all = useMemo(
    () => (visible ? resultTable(w.results, w.toolInputs.places, w.colours) : emptyTable),
    [visible, w.results, w.toolInputs.places, w.colours],
  )
  const located = useMemo(() => all.rows.some((row) => row.place.geometry), [all])
  const inView = scope === 'visible' && located
  const table = useMemo(() => (inView && bounds ? tableInView(all, bounds) : all), [all, bounds, inView])
  const currentLayer = table.layers.includes(layer) ? layer : ''
  const layout = w.tableLayout(currentLayer) ?? allColumns
  const columns = useMemo(() => displayedColumns(table, layout), [table, layout])
  const searching = !!query.trim()
  const index = useMemo(() => (searching ? resultSearchIndex(table, columns) : undefined), [searching, table, columns])
  const rows = useMemo(
    () => tableSelection(table, query, currentLayer, sort, columns, index),
    [table, query, currentLayer, sort, columns, index],
  )
  async function save(layout: TableLayout) {
    if (saving) return
    setSaving(true)
    try {
      await w.saveTableLayout(currentLayer, layout)
      if (sort && layout.hidden.includes(table.columns[sort.index]?.id)) setSort(undefined)
    } catch (error) {
      Alert.alert('Could not save columns', String(error))
    } finally {
      setSaving(false)
    }
  }
  if (!visible) return
  const period = w.colours?.period || (w.colours?.bands ? w.colours.subtitle : '')
  function select(row: ResultRow) {
    const guide = row.place.project && w.tools?.find((t) => t.accepts?.(row.place))
    if (guide) w.openTool(guide, row.place)
    else w.inspect(row.place)
  }
  async function share(format: 'csv' | 'xlsx') {
    if (sharing || !rows.length) return
    setSharing(format)
    try {
      if (!(await Sharing.isAvailableAsync())) throw Error('Sharing is unavailable on this device.')
      const excel = format === 'xlsx'
      const data = excel
        ? await resultWorkbook(
            rows,
            columns,
            currentLayer || w.app.title,
            () => new Promise((resolve) => setTimeout(resolve, 0)),
          )
        : resultCsv(rows, columns)
      const uri = await writeExport(w.app.id + '-table-' + Date.now() + '.' + format, data)
      await Sharing.shareAsync(uri, {
        mimeType: excel ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv',
        UTI: excel ? 'org.openxmlformats.spreadsheetml.sheet' : 'public.comma-separated-values-text',
        dialogTitle: 'Share table',
      })
    } catch (error) {
      Alert.alert('Could not share the table', String(error))
    } finally {
      setSharing(undefined)
    }
  }

  const menu: SheetProps['menu'] = {
    label: 'Table options',
    items: [
      { label: 'Results', onPress: () => w.setPanel('results') },
      { label: 'Share CSV', onPress: () => share('csv'), disabled: !!sharing || !rows.length },
      { label: 'Share Excel', onPress: () => share('xlsx'), disabled: !!sharing || !rows.length },
    ],
  }
  const count = rows.length.toLocaleString() + (rows.length === 1 ? ' record' : ' records')
  const status = sharing ? (sharing === 'csv' ? 'Preparing CSV…' : 'Preparing Excel…') : count
  const sections = (
    <SegmentedPicker<(typeof tablePages)[number]['value']>
      label="Table view"
      value={section}
      options={tablePages}
      onChange={changeSection}
    />
  )
  const content = (
    <>
      <Column spacing={8} style={{ paddingHorizontal: 16, paddingVertical: wide ? 4 : 8 }}>
        <Row spacing={12} alignment="center">
          {located && bounds ? (
            <Column style={{ width: 156 }}>
              <SegmentedPicker<'all' | 'visible'>
                label="Map extent"
                value={scope}
                options={scopes}
                onChange={setScope}
              />
            </Column>
          ) : null}
          {wide ? <Column style={{ width: 280 }}>{sections}</Column> : null}
          <Spacer />
          <Column alignment="end">
            <Supporting>{status}</Supporting>
            {period ? <Supporting>{period}</Supporting> : null}
          </Column>
        </Row>
        {wide ? null : sections}
        {table.layers.length > 1 ? (
          <Picker
            accessibilityLabel="Table layer"
            selectedValue={currentLayer}
            onValueChange={(value: string) => {
              setSort(undefined)
              choose(value)
            }}
          >
            <Picker.Item label="All layers" value="" />
            {table.layers.map((item) => (
              <Picker.Item key={item} label={item} value={item} />
            ))}
          </Picker>
        ) : null}
      </Column>
      {section === 'rows' ? (
        <ResultGrid
          rows={rows}
          columns={columns}
          sort={sort}
          onSort={setSort}
          onSelect={select}
          emptyMessage={
            inView && !table.rows.length
              ? 'No records in this map view. Choose All to see every result.'
              : 'No matching records'
          }
        />
      ) : (
        <FieldGroup>
          {section === 'columns' ? (
            <ColumnOptions columns={displayedColumns(table)} layout={layout} busy={saving} save={save} />
          ) : (
            <ColumnSummary columns={columns} rows={rows} />
          )}
        </FieldGroup>
      )}
    </>
  )
  return { menu, content }
}
