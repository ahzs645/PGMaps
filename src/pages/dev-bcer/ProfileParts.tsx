import { useMemo, type ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import type { MapTableSource } from '@/components/map/useMapTable'
import { Button } from '@/components/ui/button'
import {
  DASHBOARD_QUERY,
  DashboardActions,
  DashboardLayoutPicker,
  DashboardWorkspace,
  useDashboardLayout,
  type DashboardLayout,
} from '@/components/ui/dashboard-workspace'
import { InlineAlert } from '@/components/ui/map-panels'
import { ResizableSplit } from '@/components/ui/resizable-split'
import { EmptyHint, ListState } from '@/components/ui/result-list'
import { StatGroup, type StatItem } from '@/components/ui/stat-group'
import { TileViewPane } from '@/components/ui/tile-view-pane'
import { TilePane, useTileView } from '@/components/ui/tiled-workspace'
import { formatValue, sortWells } from '@/lib/bcer/data'
import type { BcerResource } from '@/lib/bcer/load'
import type { BcerWell } from '@/lib/bcer/types'
import { ColumnChart, RankedChart, type ChartPoint, type RankedPoint } from './charts'
import type { BcerNav } from './nav'
import {
  PROFILE_COLUMNS,
  PROFILE_WORDS,
  PROFILE_WORKSPACES,
  type ProfileKind,
  type ProfilePane,
} from './profileWorkspace'
import { BcerTable, WellTable } from './WellTable'

export type ProfileLayout = DashboardLayout<ProfilePane, 'all'>

/** Bars offered in a ranking; its pane draws the leading ones it has room for. */
export const RANKING_ROWS = 25
const BREAKDOWN_ROWS = 12

export interface IndexItem {
  key: string
  title: string
  subtitle?: string
  wells: number
  gas: number
}

/** What a failed read shows in its pane, with a way to try again. */
export function LoadFailed({ title, message, retry }: { title?: string; message: string; retry: () => void }) {
  return (
    <InlineAlert tone="error" title={title}>
      {message}
      <Button variant="outline" size="sm" className="ml-2" onClick={retry}>
        Retry
      </Button>
    </InlineAlert>
  )
}

/**
 * The operators, areas and formations tabs: the full list beside a ranking of its largest, or beside
 * the chosen one's profile. The list stays in place, and keeps its scroll, as profiles open and close.
 */
export function ProfileView({
  kind,
  items,
  loading,
  failed,
  selectedKey,
  onSelect,
  ranking,
  actions,
  children,
}: {
  kind: ProfileKind
  items: readonly IndexItem[]
  loading: boolean
  /** Shown in place of the list when it could not be read. */
  failed?: ReactNode
  selectedKey: string | null
  onSelect: (key: string) => void
  /** What fills the rest while nothing is chosen. */
  ranking: ReactNode
  /** Header controls that belong to an open profile. */
  actions?: ReactNode
  /** The chosen profile. */
  children: (layout: ProfileLayout) => ReactNode
}) {
  const words = PROFILE_WORDS[kind]
  const config = PROFILE_WORKSPACES[kind]
  const layout = useDashboardLayout(config)
  const open = selectedKey != null
  return (
    <>
      {open && (
        <DashboardActions>
          {actions}
          <DashboardLayoutPicker config={config} layout={layout} label={`${words.title} layout`} />
        </DashboardActions>
      )}
      <ResizableSplit
        direction="row"
        splitQuery={DASHBOARD_QUERY}
        // The list is wide beside one chart and gives way to a profile's panes; each keeps its own size.
        storageKey={layout.storageKey(open ? 'profile' : 'ranking')}
        className="min-h-0 flex-1"
        panes={[
          {
            id: 'index',
            label: `list of ${words.many}`,
            size: open ? 0.5 : 0.72,
            min: 240,
            stackedHeight: 380,
            // With nothing chosen, the list is the way in.
            hidden: open && layout.hidden.includes('index'),
            content: failed ?? (
              <ProfileIndex items={items} selectedKey={selectedKey} onSelect={onSelect} kind={kind} loading={loading} />
            ),
          },
          {
            id: 'profile',
            label: open ? 'profile' : 'ranking',
            min: 560,
            stackedHeight: open ? 'auto' : 480,
            content: open ? children(layout) : ranking,
          },
        ]}
      />
    </>
  )
}

export interface ProfileRanking {
  data: readonly RankedPoint[]
  color: string
  /** Names the chart and its exports. */
  label: string
  /** "area": what a bar opens. */
  opens: ProfileKind
  onSelect: (key: string) => void
}

/** One operator, area or formation, once its file has been read. */
export interface ProfileRecord {
  /** "Operator 1001 · CNRL" */
  eyebrow: string
  name: string
  figures: readonly StatItem[]
  /** Its largest area, formation or operator. */
  leads: ReadonlyArray<{ label: string; value: string | null }>
  gas?: { data: readonly ChartPoint[]; unit: string; label: string }
  leaders: ProfileRanking
  breakdown: ProfileRanking
  orientation: { data: ReadonlyArray<{ orientation: string; count: number }>; label: string }
  wells: readonly BcerWell[]
  fileName: string
}

const BREAKDOWN_VIEWS = [{ value: 'breakdown' }, { value: 'orientation' }] as const
const BREAKDOWN_TABS: Record<ProfileKind, string> = { operator: 'Formations', area: 'Formations', formation: 'Areas' }

/** A profile: its name and figures above panes of its gas, wells and rankings. */
export function Profile<Detail>({
  kind,
  resource,
  read,
  label,
  onClose,
  layout,
  nav,
}: {
  kind: ProfileKind
  resource: BcerResource<Detail>
  read: (detail: Detail) => ProfileRecord
  /** The article's accessible name. */
  label: (record: ProfileRecord) => string
  onClose: () => void
  layout: ProfileLayout
  nav: BcerNav
}) {
  const words = PROFILE_WORDS[kind]
  const [view, setView] = useTileView(
    PROFILE_WORKSPACES[kind].namespace,
    layout.storageId,
    'breakdown',
    BREAKDOWN_VIEWS,
    'breakdown',
  )
  const back = (
    <Button
      variant="ghost"
      size="icon-field"
      className="shrink-0"
      aria-label={`All ${words.many}`}
      title={`Back to all ${words.many}`}
      onClick={onClose}
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
    </Button>
  )
  if (resource.loading || !resource.data)
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 rounded-xl border bg-card p-3">
        <div>{back}</div>
        {resource.loading ? (
          <ListState loading />
        ) : (
          <LoadFailed
            title={`No profile for this ${words.one}`}
            message={resource.error ?? `The export has no file for this ${words.one}.`}
            retry={resource.retry}
          />
        )}
      </div>
    )

  const record = read(resource.data)
  const { gas } = record
  const leads = record.leads.filter((lead) => lead.value)
  const contents: Partial<Record<ProfilePane, ReactNode>> = {
    gas: gas && (
      <TilePane title="Gas by fiscal year" aside={gas.unit}>
        {() =>
          gas.data.length ? (
            <ColumnChart height="fill" data={gas.data} color="#0ea5e9" unit={gas.unit} label={gas.label} angle={35} />
          ) : (
            <EmptyHint>No fiscal-year production.</EmptyHint>
          )
        }
      </TilePane>
    ),
    wells: <ProfileWells wells={record.wells} nav={nav} fileName={record.fileName} />,
    leaders: (
      <TilePane title={words.leaders} aside="wells" help={`Pick a bar to open the ${record.leaders.opens}.`}>
        {() => <ProfileRankedChart {...record.leaders} />}
      </TilePane>
    ),
    breakdown: (
      <TileViewPane
        label="Wells ranked by"
        value={view}
        onChange={setView}
        views={[
          {
            value: 'breakdown',
            label: BREAKDOWN_TABS[kind],
            title: words.breakdown,
            aside: 'wells',
            help: `Pick a bar to open the ${record.breakdown.opens}.`,
            content: <ProfileRankedChart key="breakdown" {...record.breakdown} />,
          },
          {
            value: 'orientation',
            label: 'Orientation',
            title: 'Wells by orientation',
            aside: 'wells',
            content: (
              <RankedChart
                key="orientation"
                height="fill"
                data={record.orientation.data.map((item) => ({
                  key: item.orientation,
                  label: item.orientation,
                  value: item.count,
                  color: item.orientation.startsWith('H') ? '#f97316' : '#2563eb',
                }))}
                color="#f97316"
                unit="wells"
                label={record.orientation.label}
              />
            ),
          },
        ]}
      />
    ),
  }
  return (
    <article aria-label={label(record)} className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-card px-3 py-2">
        <div className="flex min-w-0 flex-1 basis-56 items-center gap-2">
          {back}
          <div className="min-w-0">
            <h2 className="text-base font-semibold leading-tight">{record.name}</h2>
            <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs leading-tight text-muted-foreground">
              {[record.eyebrow, ...leads.map((lead) => `${lead.label} ${lead.value}`)].map((text) => (
                <span key={text}>{text}</span>
              ))}
            </p>
          </div>
        </div>
        <StatGroup
          className="min-w-0 flex-1 basis-96 flex-wrap"
          items={record.figures.map((item) => ({
            ...item,
            valueClassName: 'text-sm workspace-desktop:text-sm',
          }))}
        />
      </header>
      <DashboardWorkspace columns={PROFILE_COLUMNS[kind]} contents={contents} layout={layout} />
    </article>
  )
}

function ProfileRankedChart({ data, color, label, onSelect }: ProfileRanking) {
  return (
    <RankedChart
      height="fill"
      data={data.slice(0, BREAKDOWN_ROWS)}
      color={color}
      unit="wells"
      label={label}
      onSelect={onSelect}
    />
  )
}

/** A profile's wells start with the highest producers. Dashboard rankings keep their source order. */
function ProfileWells({ wells, nav, fileName }: { wells: readonly BcerWell[]; nav: BcerNav; fileName: string }) {
  const sorted = useMemo(() => sortWells(wells, 'high3YrProd'), [wells])
  return <WellTable fill wells={sorted} nav={nav} label="Wells" fileName={fileName} className="rounded-xl bg-card" />
}

function ProfileIndex({
  items,
  selectedKey,
  onSelect,
  kind,
  loading,
}: {
  items: readonly IndexItem[]
  selectedKey: string | null
  onSelect: (key: string) => void
  kind: ProfileKind
  loading: boolean
}) {
  const { title } = PROFILE_WORDS[kind]
  const source = useMemo<MapTableSource<IndexItem>>(
    () => ({
      id: kind,
      label: title,
      color: kind === 'formation' ? '#10b981' : '#06b6d4',
      rows: [...items].sort((a, b) => b.wells - a.wells),
      columns: [
        textColumn<IndexItem>('title', kind.charAt(0).toUpperCase() + kind.slice(1), (item) => item.title, {
          width: 164,
        }),
        numberColumn<IndexItem>('wells', 'Wells', (item) => item.wells, {
          width: 104,
          format: (value) => formatValue(value, 0),
        }),
        numberColumn<IndexItem>('gas', '3-yr gas (000 m³)', (item) => item.gas, {
          width: 150,
          format: (value) => formatValue(value, 0),
        }),
        ...(kind === 'operator' ? [textColumn<IndexItem>('abbr', 'Abbreviation', (item) => item.subtitle)] : []),
        numberColumn<IndexItem>('code', kind === 'operator' ? 'Operator ID' : 'Code', (item) => Number(item.key), {
          format: String,
        }),
      ],
      getRowId: (item) => item.key,
      status: loading ? 'loading' : 'ready',
      emptyMessage: `No ${title.toLowerCase()} match.`,
      exportFileName: `bcer-${title.toLowerCase()}`,
    }),
    [items, kind, loading, title],
  )
  return (
    <BcerTable
      source={source}
      selectedRowId={selectedKey}
      onSelect={(item) => onSelect(item.key)}
      className="min-h-0 flex-1 basis-0 rounded-xl bg-card"
    />
  )
}
