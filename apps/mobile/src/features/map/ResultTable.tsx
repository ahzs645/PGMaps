import { TableSources } from './TableSources'
import { Column, FieldGroup } from '@expo/ui'
import { ResultGrid } from './ResultGrid'
import { Supporting } from '../../components/native/Supporting'
import type { SheetProps } from '../../components/native/Sheet.types'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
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
  tableSources,
  type TableSource,
  tableSelection,
  type ResultSort,
  type ResultRow,
} from '@/lib/mapApps/resultTable'
import type { Workspace } from '../../maps/useMapWorkspace'
import { writeExport } from '../../storage/expoStorage'

const emptyTable = resultTable([], [])
// Once the title identifies the layer, lead with useful per-feature details.
// Keep the layer available for exports and respect saved column choices.
const detailsFirst: TableLayout = { hidden: [], first: 'details' }
const scopes = [
  { value: 'all', label: 'All' },
  { value: 'visible', label: 'Visible' },
] as const

/** The sheet menu and all three sections use the same selection, including offscreen rows. */
export function useResultTable(w: Workspace, query: string) {
  const visible = w.panel === 'table'
  const { width, height } = useWindowDimensions()
  const { presentation } = w
  const anchor = useRef({ row: 0, field: 1 })
  const compactPanel = !!presentation.sideWidth && height < 540
  const safe = useSafeAreaInsets()
  // Keep filters out of the navigation bar. iOS adds a second glass surround there.
  const wide = !presentation.sideWidth && width > height && width - safe.left - safe.right >= 640
  const [scope, setScope] = useState<'all' | 'visible'>('all')
  const bounds = w.tableBounds
  const [source, choose] = useState<Pick<TableSource, 'kind' | 'label'>>()
  const [sort, setSort] = useState<ResultSort>()
  const [section, changeSection] = useState<(typeof tablePages)[number]['value']>('rows')
  const [saving, setSaving] = useState(false)
  const [sharing, setSharing] = useState<'csv' | 'xlsx'>()
  useEffect(() => {
    anchor.current = { row: 0, field: 1 }
    choose(undefined)
    setSort(undefined)
    changeSection('rows')
    setScope('all')
  }, [presentation.reading, w.app.id, w.offline?.id])
  const all = useMemo(
    () => (presentation.reading ? resultTable(w.results, w.toolInputs.places, w.colours) : emptyTable),
    [presentation.reading, w.results, w.toolInputs.places, w.colours],
  )
  const located = useMemo(() => all.rows.some((row) => row.place.geometry), [all])
  const inView = scope === 'visible' && located
  const table = useMemo(() => (inView && bounds ? tableInView(all, bounds) : all), [all, bounds, inView])
  const sources = useMemo(() => tableSources(table, w.colours), [table, w.colours])
  const selected = sources.find((s) => s.kind === source?.kind && s.label === source.label)
  const currentLayer = selected?.kind === 'layer' ? selected.label : ''
  const layout =
    w.tableLayout(currentLayer) ?? (currentLayer && table.columns[1]?.id === 'layer' ? detailsFirst : allColumns)
  const columns = useMemo(() => displayedColumns(table, layout), [table, layout])
  const searching = !!query.trim()
  const index = useMemo(() => (searching ? resultSearchIndex(table, columns) : undefined), [searching, table, columns])
  const rows = useMemo(
    () => tableSelection(table, query, selected ?? '', sort, columns, index),
    [table, query, selected, sort, columns, index],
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
    w.selectResult(row.place)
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
            selected?.label || w.app.title,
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
      ...(compactPanel
        ? tablePages
            .filter((page) => page.value !== section)
            .map((page) => ({ label: page.label, onPress: () => changeSection(page.value) }))
        : []),
      ...(presentation.canSplit
        ? [
            {
              label: presentation.sideWidth ? 'Full-width table' : 'Show beside map',
              onPress: presentation.toggleSplit,
            },
          ]
        : []),
      { label: 'Results', onPress: () => w.setPanel('results') },
      ...(located
        ? [
            {
              label: 'Fit rows on map',
              onPress: () => w.fitResults(rows.map((row) => row.place)),
              disabled: !rows.some((row) => row.place.geometry),
            },
          ]
        : []),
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
  const title = selected?.label ?? (table.layers.length === 1 ? table.layers[0] : 'All layers')
  const titleContent = (
    <TableSources
      options={sources}
      selected={selected}
      title={table.layers.length === 1 ? table.layers[0] : 'All layers'}
      metric={w.colours?.title}
      status={status}
      total={table.rows.length}
      visibleOnly={located && bounds ? inView : undefined}
      onScope={(on) => setScope(on ? 'visible' : 'all')}
      select={(next) => {
        if (selected === next) return
        setSort(undefined)
        anchor.current = { row: 0, field: 1 }
        choose(next ? { kind: next.kind, label: next.label } : undefined)
      }}
    />
  )
  const searchAccessory = (
    <>
      {located && bounds ? (
        <Column style={{ width: Math.min(156, Math.round((presentation.sideWidth || width) * 0.41)) }}>
          <SegmentedPicker<'all' | 'visible'> label="Map extent" value={scope} options={scopes} onChange={setScope} />
        </Column>
      ) : null}
      {wide ? <Column style={{ width: 280 }}>{sections}</Column> : null}
    </>
  )
  const content = (
    <>
      {!compactPanel && !wide ? (
        <Column spacing={8} style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
          {sections}
          {period && presentation.expanded ? <Supporting>{period}</Supporting> : null}
        </Column>
      ) : null}
      {section === 'rows' ? (
        <ResultGrid
          anchor={anchor}
          rows={rows}
          columns={columns}
          sort={sort}
          onSort={setSort}
          onSelect={select}
          emptyMessage={
            inView && !searching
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
  return { menu, title, titleContent, searchAccessory, content }
}
