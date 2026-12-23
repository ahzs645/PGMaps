import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

/**
 * A well record's sections on the road tool's tiled workspace. The record is itself a pane beside the
 * well table, so each section has a two-column arrangement and a one-column one for a narrow record,
 * and related panels share a pane behind a choice in its title bar.
 */

export const RECORD_SECTIONS = [
  { value: 'overview', label: 'Overview' },
  { value: 'production', label: 'Production' },
  { value: 'analytics', label: 'Peers & decline' },
  { value: 'completions', label: 'Completions' },
  { value: 'gas', label: 'Gas analysis' },
  { value: 'drilling', label: 'Drilling' },
  { value: 'casings', label: 'Casings' },
  { value: 'payZones', label: 'Pay zones' },
  { value: 'abandonment', label: 'Abandonment' },
] as const

export type RecordSection = (typeof RECORD_SECTIONS)[number]['value']

/** One column below this record width: two would each be too narrow for a chart or a table. */
export const RECORD_COLUMNS_FOLD = { foldBelow: 520, unfoldFrom: 560 }
/** Under this height below the header, one pane a column: two would each be too short to read. */
export const RECORD_SHORT_FOLD = { foldBelow: 400, unfoldFrom: 430 }
/** Under this height a column has two panes at most. */
export const RECORD_TALL_FOLD = { foldBelow: 540, unfoldFrom: 580 }

/** A pane and the views it offers; the first with anything in it shows until another is picked. */
export interface RecordPane {
  id: string
  /** Names the pane's boundary and its choice of views. */
  label: string
  views: readonly string[]
  size?: number
  min?: number
  stackedHeight: number
}

export type RecordArrangement = readonly (readonly RecordPane[])[]

interface SectionLayouts {
  /** Two columns of two panes. */
  wide: RecordArrangement
  /** Two columns of one pane, in a short window. */
  short?: RecordArrangement
  /** Two columns with the height for a third pane. */
  tall?: RecordArrangement
  /** One column: a narrow record, and the stack on a phone. */
  narrow: RecordArrangement
}

/** One table filling the section. */
const single = (id: string, label: string): SectionLayouts => {
  const arrangement = [[{ id, label, views: [id], stackedHeight: 420 }]]
  return { wide: arrangement, narrow: arrangement }
}

/** Two wide tables, one above the other, or side by side in a short window. */
const pair = (first: RecordPane, second: RecordPane): SectionLayouts => ({
  wide: [[first, second]],
  short: [[first], [second]],
  narrow: [[first, second]],
})

const GAS_CHARTS = ['monthly', 'daily', 'calendar', 'fiscal']
const TABLES = ['months', 'fiscalRows', 'calendarRows']
const CONTEXT = ['operators', 'timeline', 'coverage']
const WELL_LISTS = ['similar', 'topArea', 'topFormation']

export const RECORD_LAYOUTS: Record<RecordSection, SectionLayouts> = {
  overview: {
    short: [
      [{ id: 'well', label: 'well summary', views: ['summary', 'locations', 'fracTypes'], stackedHeight: 320 }],
      [{ id: 'facts', label: 'snapshots', views: ['snapshot', 'pay', 'recentGas', 'extremes'], stackedHeight: 260 }],
    ],
    wide: [
      [
        { id: 'summary', label: 'well summary', views: ['summary'], size: 1.2, stackedHeight: 320 },
        { id: 'activity', label: 'activity tables', views: ['locations', 'fracTypes'], stackedHeight: 220 },
      ],
      [
        { id: 'snapshot', label: 'snapshots', views: ['snapshot', 'pay'], stackedHeight: 240 },
        { id: 'samples', label: 'gas tables', views: ['recentGas', 'extremes'], stackedHeight: 220 },
      ],
    ],
    tall: [
      [
        { id: 'summary', label: 'well summary', views: ['summary'], size: 1.35, stackedHeight: 320 },
        { id: 'activity', label: 'activity tables', views: ['locations', 'fracTypes'], stackedHeight: 220 },
      ],
      [
        { id: 'production', label: 'production snapshot', views: ['snapshot'], stackedHeight: 220 },
        { id: 'pay', label: 'pay zone snapshot', views: ['pay'], size: 0.95, stackedHeight: 220 },
        { id: 'samples', label: 'gas tables', views: ['recentGas', 'extremes'], stackedHeight: 220 },
      ],
    ],
    narrow: [
      [
        { id: 'summary', label: 'snapshots', views: ['summary', 'snapshot', 'pay'], size: 1.3, stackedHeight: 340 },
        {
          id: 'tables',
          label: 'record tables',
          views: ['locations', 'fracTypes', 'recentGas', 'extremes'],
          stackedHeight: 240,
        },
      ],
    ],
  },
  production: {
    short: [
      [{ id: 'months', label: 'monthly gas and tables', views: ['monthly', 'daily', ...TABLES], stackedHeight: 320 }],
      [{ id: 'years', label: 'yearly charts', views: ['liquids', 'fiscal', 'calendar'], stackedHeight: 300 }],
    ],
    wide: [
      [
        { id: 'monthly', label: 'monthly gas charts', views: ['monthly', 'daily'], stackedHeight: 300 },
        {
          id: 'tables',
          label: 'production tables',
          views: TABLES,
          stackedHeight: 340,
        },
      ],
      [
        { id: 'yearly', label: 'yearly gas charts', views: ['fiscal', 'calendar'], stackedHeight: 300 },
        { id: 'liquids', label: 'liquids', views: ['liquids'], stackedHeight: 300 },
      ],
    ],
    narrow: [
      [
        { id: 'gas', label: 'gas charts', views: GAS_CHARTS, stackedHeight: 320 },
        {
          id: 'detail',
          label: 'liquids and production tables',
          views: ['liquids', ...TABLES],
          stackedHeight: 340,
        },
      ],
    ],
  },
  analytics: {
    short: [
      [{ id: 'decline', label: 'decline', views: ['curve', 'standing', 'cumulative'], stackedHeight: 320 }],
      [{ id: 'lists', label: 'peers and history', views: [...WELL_LISTS, ...CONTEXT], stackedHeight: 380 }],
    ],
    wide: [
      [
        { id: 'decline', label: 'decline curve', views: ['curve'], stackedHeight: 300 },
        { id: 'figures', label: 'peer and decline figures', views: ['standing', 'cumulative'], stackedHeight: 240 },
      ],
      [
        { id: 'wells', label: 'well lists', views: WELL_LISTS, size: 1.15, stackedHeight: 360 },
        { id: 'context', label: 'area and history', views: CONTEXT, stackedHeight: 300 },
      ],
    ],
    tall: [
      [
        { id: 'decline', label: 'decline curve', views: ['curve'], size: 1.4, stackedHeight: 300 },
        { id: 'standing', label: 'peer figures', views: ['standing'], stackedHeight: 240 },
        { id: 'cumulative', label: 'cumulative gas', views: ['cumulative'], size: 0.95, stackedHeight: 220 },
      ],
      [
        { id: 'wells', label: 'well lists', views: WELL_LISTS, size: 1.15, stackedHeight: 360 },
        { id: 'context', label: 'area and history', views: CONTEXT, stackedHeight: 300 },
      ],
    ],
    narrow: [
      [
        { id: 'decline', label: 'decline', views: ['curve', 'standing', 'cumulative'], stackedHeight: 320 },
        {
          id: 'lists',
          label: 'peers and history',
          views: [...WELL_LISTS, ...CONTEXT],
          stackedHeight: 380,
        },
      ],
    ],
  },
  completions: pair(
    { id: 'fracSummary', label: 'frac summary', views: ['fracSummary'], size: 0.8, stackedHeight: 240 },
    { id: 'fracDescriptions', label: 'frac descriptions', views: ['fracDescriptions'], stackedHeight: 380 },
  ),
  gas: {
    short: [
      [{ id: 'composition', label: 'gas composition', views: ['composition'], stackedHeight: 360 }],
      [{ id: 'samples', label: 'gas samples', views: ['screening', 'every'], stackedHeight: 380 }],
    ],
    wide: [
      [{ id: 'composition', label: 'gas composition', views: ['composition'], stackedHeight: 360 }],
      [
        { id: 'screening', label: 'latest sample figures', views: ['screening'], stackedHeight: 260 },
        { id: 'every', label: 'every sample', views: ['every'], stackedHeight: 380 },
      ],
    ],
    narrow: [
      [
        { id: 'latest', label: 'latest sample', views: ['composition', 'screening'], size: 1.3, stackedHeight: 360 },
        { id: 'every', label: 'every sample', views: ['every'], stackedHeight: 380 },
      ],
    ],
  },
  drilling: pair(
    { id: 'events', label: 'drilling events', views: ['events'], stackedHeight: 260 },
    { id: 'survey', label: 'directional survey', views: ['survey'], stackedHeight: 380 },
  ),
  casings: single('casings', 'casings'),
  payZones: single('payZones', 'pay zones'),
  abandonment: single('abandonment', 'abandonment'),
}

const paneId = (section: RecordSection, pane: RecordPane) => `record-${section}-${pane.id}`

/** The arrangement's columns, each pane named for its section so no two sections share a pane. */
export function recordColumns(section: RecordSection, arrangement: RecordArrangement): TileColumnSpec[] {
  return arrangement.map((panes, index) => ({
    id: `record-${section}-column-${index + 1}`,
    label: panes.map((pane) => pane.label).join(', '),
    min: 240,
    panes: panes.map((pane) => ({
      id: paneId(section, pane),
      label: pane.label,
      size: pane.size,
      min: pane.min ?? 110,
      stackedHeight: pane.stackedHeight,
    })),
  }))
}
export { paneId as recordPaneId }

/** Sizes and picked views are remembered under this name. A record has one preset and no panel picker. */
export const BCER_RECORD: TiledWorkspaceConfig<string, 'record'> = {
  namespace: 'bcer-record',
  defaultPreset: 'record',
  panes: [],
  presets: [{ id: 'record', label: 'Well record', hidden: [], thumbnail: ['', '', '', ''] }],
}
