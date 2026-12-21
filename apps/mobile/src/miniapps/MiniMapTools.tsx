import { FieldGroup, ListItem, Text } from '@expo/ui'
import { useDeferredValue, useMemo, useRef, useState, type ReactNode } from 'react'
import type { MiniAppLayer, MiniAppManifest } from '@/lib/mapApps/miniApp'
import { miniMapRowColour } from '@/lib/mapApps/miniMapStyle'
import {
  miniMapDistance,
  miniMapDifficulty,
  miniMapProfile,
  miniMapSearchRow,
  miniMapRowTitle,
  searchMiniMap,
  type MiniMapRow,
} from '@/lib/mapApps/miniMapIndex'
import type { DisplayedColumns, ResultRow, ResultSort, TableSource } from '@/lib/mapApps/resultTable'
import { orderRows } from '@/lib/mapApps/table'
import { RoundButton } from '../components/MapChrome'
import { Sheet, useSheetSearch } from '../components/native/Sheet'
import { Supporting } from '../components/native/Supporting'
import { ResultGrid } from '../features/map/ResultGrid'
import { TableSources } from '../features/map/TableSources'
import { Swatch } from '../maps/Legend'
import { readMiniMapIndex, type SavedMiniApp } from './files'

import { terrainRows, type TerrainCache } from '@/lib/mapApps/trailTerrain'

type Props = {
  sourceRatings: boolean
  terrain: TerrainCache
  app: SavedMiniApp
  hidden: string[]
  onSelect(row: MiniMapRow): void
  renderButtons?(search: ReactNode, table: ReactNode): ReactNode
}
type Mode = 'search' | 'table'
type Index = MiniMapRow[] | 'missing' | 'failed'
const empty: MiniMapRow[] = []
const columns: DisplayedColumns = [
  { index: 0, id: 'name', label: 'Name', width: 152 },
  { index: 2, id: 'length', label: 'Distance', width: 82, numeric: true },
  { index: 3, id: 'difficulty', label: 'Difficulty', width: 100 },
  { index: 1, id: 'layer', label: 'Layer', width: 134 },
  { index: 4, id: 'region', label: 'Region', width: 160 },
  { index: 5, id: 'activities', label: 'Activities', width: 200 },
  { index: 6, id: 'source', label: 'Source', width: 175 },
  { index: 7, id: 'quality', label: 'Quality', width: 140 },
]

const profileColumns: DisplayedColumns = [...columns, { index: 8, id: 'profile', label: 'Profile', width: 155 }]
const symbol = (layer: MiniAppLayer) => (layer.geometry === 'polygon' ? 'area' : layer.geometry)

// The grid is virtualized. Keep just references for offscreen rows, and the
// original feature for selection even when names repeat or a column is sorted.
class GridRow implements ResultRow {
  constructor(
    readonly record: MiniMapRow,
    readonly layer: MiniAppLayer,
    readonly manifest: MiniAppManifest,
    readonly sourceRatings: boolean,
  ) {}
  get color() {
    return miniMapRowColour(this.layer, this.record, this.sourceRatings) ?? this.layer.color
  }
  get place() {
    return { title: miniMapRowTitle(this.record, this.manifest), layer: this.layer.label, detail: [] }
  }
  // Sorting visits every record. Compute only the requested key for those
  // rows, leaving profile and rating formatting to the visible cells.
  value(index: number) {
    const r = this.record
    switch (index) {
      case 0:
        return miniMapRowTitle(r, this.manifest)
      case 1:
        return this.layer.label
      case 2:
        return r.trail?.distance || r.lengthM || null
      case 3:
        return miniMapDifficulty(r, this.sourceRatings) || null
      case 4:
        return r.region || null
      case 5:
        return r.activities || null
      case 6:
        return r.source || null
      case 7:
        return r.quality || null
      case 8:
        return miniMapProfile(r) || null
      default:
        return null
    }
  }
  get cells() {
    return Array.from({ length: profileColumns.length }, (_, index) => this.value(index))
  }
}

function SearchResults({
  sourceRatings,
  rows,
  manifest,
  hidden,
  pick,
  message,
}: {
  rows: MiniMapRow[]
  sourceRatings: boolean
  manifest: MiniAppManifest
  hidden: string[]
  pick(row: MiniMapRow): void
  message: string
}) {
  const [limit, setLimit] = useState(20)
  if (!rows.length)
    return (
      <FieldGroup.Section>
        <Text>{message}</Text>
      </FieldGroup.Section>
    )
  return (
    <FieldGroup.Section title={rows.length.toLocaleString() + (rows.length === 1 ? ' result' : ' results')}>
      {rows.slice(0, limit).map((row, i) => {
        const layer = manifest.layers.find((l) => l.id === row.layer)!
        const { detail, distance } = miniMapSearchRow(row, layer.label, hidden.includes(row.layer))
        return (
          <ListItem
            key={row.id}
            testID={'mini-map-result-' + i}
            leading={
              <Swatch color={miniMapRowColour(layer, row, sourceRatings) ?? layer.color} symbol={symbol(layer)} />
            }
            supportingText={detail ? <Supporting>{detail}</Supporting> : undefined}
            trailing={distance ? <Supporting>{distance}</Supporting> : undefined}
            onPress={() => pick(row)}
          >
            {miniMapRowTitle(row, manifest)}
          </ListItem>
        )
      })}
      {rows.length > limit ? <ListItem onPress={() => setLimit(limit + 20)}>More results</ListItem> : null}
    </FieldGroup.Section>
  )
}

function IndexSheet({
  sourceRatings,
  mode,
  index,
  app: { manifest },
  hidden,
  done,
}: Pick<Props, 'app' | 'hidden' | 'sourceRatings'> & {
  mode: Mode
  index?: Index
  done(row?: MiniMapRow): void
}) {
  const [visible, show] = useState(true)
  const pending = useRef<MiniMapRow | undefined>(undefined)
  const [sort, setSort] = useState<ResultSort>()
  const jump = useRef<(index: number) => void>(null)
  const [layerId, chooseLayer] = useState<string>()
  const anchor = useRef({ row: 0, field: 1 })
  const input = useSheetSearch('')
  const [text, filter] = useState('')
  const query = useDeferredValue(text.trim())
  const table = mode === 'table'
  const indexed = Array.isArray(index)
  const fields = useMemo(() => {
    if (!table || !Array.isArray(index)) return columns
    // Build the field menu once per scope, independent of the current query.
    // In particular, parking has no trail difficulty or length.
    const records = layerId ? index.filter((row) => row.layer === layerId) : index
    const present = [
      true,
      !layerId && manifest.layers.length > 1,
      records.some((r) => r.trail?.distance || r.lengthM),
      records.some((r) => r.difficulty || r.trail?.route || r.trail?.profile),
      records.some((r) => r.region),
      records.some((r) => r.activities),
      records.some((r) => r.source),
      records.some((r) => r.quality),
      records.some((r) => r.trail?.profile),
    ]
    return profileColumns.filter((column) => present[column.index])
  }, [table, index, layerId, manifest])
  const matches = useMemo(() => {
    if (!Array.isArray(index)) return empty
    if (query) return searchMiniMap(index, query, sourceRatings)
    return hidden.length ? index.filter((item) => !hidden.includes(item.layer)) : index
  }, [index, query, hidden, sourceRatings])
  const layers = useMemo(() => new Map(manifest.layers.map((layer) => [layer.id, layer])), [manifest])
  const sources = useMemo<Array<TableSource & { id: string }>>(() => {
    if (!table) return []
    const counts = new Map<string, number>()
    // Even zero-result layers stay selectable while filtering.
    for (const { id } of manifest.layers) if (query || !hidden.includes(id) || id === layerId) counts.set(id, 0)
    for (const row of matches) counts.set(row.layer, (counts.get(row.layer) ?? 0) + 1)
    return manifest.layers.flatMap((layer) =>
      counts.has(layer.id)
        ? [
            {
              id: layer.id,
              kind: 'layer' as const,
              label: layer.label,
              color: layer.color,
              symbol: symbol(layer),
              count: counts.get(layer.id)!,
            },
          ]
        : [],
    )
  }, [table, matches, manifest, hidden, layerId, query])
  const selected = sources.find((s) => s.id === layerId)
  const rows = useMemo(() => {
    if (!table) return []
    const records = layerId ? matches.filter((row) => row.layer === layerId) : matches
    return records.map((record) => new GridRow(record, layers.get(record.layer)!, manifest, sourceRatings))
  }, [table, layerId, matches, layers, manifest, sourceRatings])
  const ordered = useMemo(
    () => (sort ? orderRows(rows, (r) => r.value(sort.index), sort.direction) : rows),
    [rows, sort],
  )

  function pick(row: MiniMapRow) {
    pending.current = row
    show(false)
  }
  function select(source?: TableSource) {
    anchor.current = { row: 0, field: 1 }
    jump.current?.(fields[1]?.index ?? 0)
    chooseLayer(sources.find((s) => s === source)?.id)
    setSort(undefined)
  }
  const message = !index
    ? 'Loading map records…'
    : index === 'missing'
      ? 'This ZIP has no search index. Import an updated mini map ZIP to search and use the map table.'
      : index === 'failed'
        ? 'Could not read the map index. Reopen this tool to retry or import the ZIP again.'
        : query
          ? 'No matching records. Try another name or activity.'
          : hidden.length
            ? 'No visible records. Show a layer in the legend or search all layers.'
            : 'This mini map has no records.'
  return (
    <Sheet
      visible={visible}
      title={table ? 'Map table' : 'Search this map'}
      full={!table}
      ownsScroll={table}
      menu={
        table && indexed && fields.length > 1
          ? {
              label: 'Table fields',
              items: fields.slice(1).map(({ index, label }) => ({ label, onPress: () => jump.current?.(index) })),
            }
          : undefined
      }
      onClose={() => show(false)}
      onDismiss={() => done(pending.current)}
      search={
        indexed
          ? {
              value: input,
              prompt: table ? 'Search table' : 'Search all layers',
              hasText: !!text,
              onChange: filter,
            }
          : undefined
      }
      titleContent={
        table && indexed ? (
          <TableSources
            options={manifest.layers.length === 1 ? [] : sources}
            selected={selected}
            title={
              manifest.layers.length === 1
                ? manifest.layers[0].label
                : query || !hidden.length
                  ? 'All layers'
                  : 'Shown layers'
            }
            status={rows.length.toLocaleString() + (rows.length === 1 ? ' record' : ' records')}
            total={matches.length}
            onScope={() => {}}
            select={select}
          />
        ) : undefined
      }
    >
      {table ? (
        <ResultGrid
          rows={ordered}
          columns={fields}
          jumpToField={jump}
          formatValue={(id, value) => (id === 'length' ? miniMapDistance({ lengthM: value }) : value)}
          sort={sort}
          onSort={setSort}
          anchor={anchor}
          onSelect={(row) => {
            if (row instanceof GridRow) pick(row.record)
          }}
          emptyMessage={message}
        />
      ) : (
        <SearchResults
          key={query}
          rows={matches}
          manifest={manifest}
          hidden={hidden}
          pick={pick}
          message={message}
          sourceRatings={sourceRatings}
        />
      )}
    </Sheet>
  )
}

export function MiniMapTools({ app, hidden, onSelect, renderButtons, terrain, sourceRatings }: Props) {
  const [mode, setMode] = useState<Mode>()
  const [index, setIndex] = useState<Index>()
  const enriched = useMemo(() => (Array.isArray(index) ? terrainRows(index, terrain) : index), [index, terrain])
  const loading = useRef(false)
  function open(next: Mode) {
    setMode(next)
    if (loading.current || (index && index !== 'failed')) return
    loading.current = true
    setIndex(undefined)
    void readMiniMapIndex(app)
      .then(
        (records) => setIndex(records ?? 'missing'),
        () => setIndex('failed'),
      )
      .finally(() => {
        loading.current = false
      })
  }
  const search = <RoundButton symbol="search" label="Search this map" onPress={() => open('search')} />
  const table = <RoundButton symbol="table" label="Map table" onPress={() => open('table')} />
  return (
    <>
      {renderButtons ? (
        renderButtons(search, table)
      ) : (
        <>
          {search}
          {table}
        </>
      )}
      {mode ? (
        <IndexSheet
          sourceRatings={sourceRatings}
          mode={mode}
          app={app}
          hidden={hidden}
          index={enriched}
          done={(row) => {
            setMode(undefined)
            if (row) onSelect(row)
          }}
        />
      ) : null}
    </>
  )
}
