import type { AreaExplorerLevelDef, ProjectAreaExplorerWorkspaceDef } from '@/lib/projectAreaExplorer'
import type { SceneLayer } from '@/lib/mapApps/projectScene'
import {
  areaTableColumns,
  areaRows,
  cardValue,
  classCounts,
  classOf,
  distinctValues,
  filterAreaRows,
  formatValue,
  isHatched,
  OTHER_CLASS,
  sortAreaRows,
  summaryFigure,
  type AreaRow,
} from '@/maps/project-areas/areaModel'
import type { ResultTableData } from '@/lib/mapApps/resultTable'
import type { Choice, Filters } from './linkedViews'
import type { PaintedLayer } from './sources'

export type AreaPanel = {
  level: AreaExplorerLevelDef
  rows: AreaRow[]
  colour: AreaExplorerLevelDef['colourBy'][number]
  hatchIds: string[]
  hatchShown: boolean
  classes: { label: string; color: string; count: number; value: string; hidden: boolean }[]
  filtered: boolean
  from?: string
}

export function areaDetail(row: AreaRow, level: AreaExplorerLevelDef) {
  return level.fields.flatMap((field) => {
    const value = field.card && cardValue(row, field)
    if (!value) return []
    const amount = field.amount && formatValue(row.properties[field.amount], 'hectares')
    return [[field.label, value, amount].filter(Boolean).join(' · ')]
  })
}

export function areaTable({ rows, level }: AreaPanel): ResultTableData {
  const fields = areaTableColumns(level)
  return {
    layers: [level.label],
    columns: fields.map((f) => ({ id: f.id, label: f.header, width: f.numeric ? 128 : 172, numeric: f.numeric })),
    rows: rows.map((row) => ({
      place: { title: row.name, layer: level.label, detail: [] },
      missing: undefined,
      color: undefined,
      band: undefined,
      cells: fields.map((field) => field.read(row)),
    })),
  }
}

export function areaDrill(workspace: ProjectAreaExplorerWorkspaceDef, area: AreaPanel, row: AreaRow) {
  const drill = area.level.drill
  const target = workspace.levels.find((l) => l.id === drill?.level)
  if (!drill || !target) return
  const colour = target.colourBy.find((c) => c.id === area.colour.id) ?? target.colourBy[0]
  return {
    id: target.id + '-' + colour.property,
    filters: { drillLevel: area.level.id, drillName: row.name, drillValue: String(row.properties[drill.value] ?? '') },
  }
}

export function areaLayer(
  workspace: ProjectAreaExplorerWorkspaceDef,
  level: AreaExplorerLevelDef,
  source: GeoJSON.FeatureCollection,
  style: SceneLayer,
  filters: Filters,
): PaintedLayer {
  const colour = level.colourBy.find((c) => c.property === style.category?.property) ?? level.colourBy[0]
  const all = areaRows(source, level)
  const controls: Choice[] = level.filters.map((f) => {
    const values = distinctValues(all, f.property)
    return {
      key: f.property,
      title: f.label,
      labels: [f.allLabel, ...values],
      values: ['', ...values],
      selected: values.includes(filters[f.property]) ? filters[f.property] : '',
    }
  })
  const selected = Object.fromEntries(controls.filter((c) => c.selected).map((c) => [c.key, c.selected]))
  const from = workspace.levels.find((l) => l.id === filters.drillLevel)?.drill
  const drill = from?.level === level.id ? { property: from.property, value: filters.drillValue } : undefined
  const counted = filterAreaRows(all, level, {
    colour,
    filters: selected,
    query: filters.query ?? '',
    hidden: new Set(),
    drill,
  })
  const counts = classCounts(counted, colour)
  const classes = [
    ...colour.classes,
    ...(counts.has(OTHER_CLASS) ? [{ label: 'Other', color: colour.otherColor, value: OTHER_CLASS }] : []),
  ].map((c) => ({ ...c, count: counts.get(c.value) ?? 0, hidden: filters['hide:' + c.value] === '1' }))
  const hidden = new Set(classes.filter((c) => c.hidden).map((c) => c.value))
  const rows = sortAreaRows(
    counted.filter((row) => !hidden.has(classOf(row, colour)?.value ?? OTHER_CLASS)),
    level.sort,
  )
  const byProperties = new Map(source.features.map((f) => [f.properties, f]))
  const features = rows.map((row) => ({
    ...byProperties.get(row.properties)!,
    properties: {
      [level.idProperty]: row.id,
      [level.nameProperty]: row.name,
      [colour.property]: row.properties[colour.property],
      areaDetail: areaDetail(row, level).join('\n'),
    },
  }))
  const hatch = colour.hatch
  const hatchIds = hatch && filters.hatch !== 'off' ? rows.filter((r) => isHatched(r, hatch)).map((r) => r.id) : []
  return {
    style: { ...style, layer: { ...style.layer, selectionDetailProperty: 'areaDetail' } },
    source: { ...source, features },
    controls,
    area: {
      level,
      rows,
      colour,
      hatchIds,
      hatchShown: filters.hatch !== 'off',
      classes,
      filtered: !!(filters.query || hidden.size || Object.keys(selected).length),
      from: drill ? filters.drillName : undefined,
    },
    search: level.search.placeholder,
    summary: level.summary.map((item) => item.label + ' · ' + summaryFigure(rows, item)).join('\n'),
    legend: [
      ...classes.filter((c) => !c.hidden).map(({ label, color }) => ({ label, color })),
      ...(hatch && hatchIds.length ? [{ label: hatch.label, color: hatch.color }] : []),
    ],
  }
}
