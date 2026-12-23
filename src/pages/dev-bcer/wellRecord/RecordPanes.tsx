import { useRef } from 'react'
import { DASHBOARD_QUERY, DashboardWorkspace, useDashboardLayout } from '@/components/ui/dashboard-workspace'
import { TileViewPane } from '@/components/ui/tile-view-pane'
import { useTileView } from '@/components/ui/tiled-workspace'
import { useElementSize } from '@/hooks/useElementSize'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useSizeFold } from '@/hooks/useSizeFold'
import { Panel } from '../charts'
import {
  BCER_RECORD,
  RECORD_LAYOUTS,
  RECORD_SHORT_FOLD,
  RECORD_TALL_FOLD,
  recordColumns,
  recordPaneId,
  type RecordPane,
  type RecordSection,
} from '../recordWorkspace'
import type { RecordView } from './recordView'

type RecordViews = Record<string, RecordView>

/** A section's panels as resizable panes that fill what the record's header leaves. */
export function RecordPanes({
  section,
  views,
  narrow,
}: {
  section: RecordSection
  views: RecordViews
  /** The record is too narrow for two columns. */
  narrow: boolean
}) {
  const layout = useDashboardLayout(BCER_RECORD)
  const frame = useRef<HTMLDivElement>(null)
  const { height } = useElementSize(frame)
  const short = useSizeFold(height, RECORD_SHORT_FOLD)
  const tall = !useSizeFold(height, RECORD_TALL_FOLD, true)
  // Stacked, the panes set the height, so it cannot choose them.
  const stacked = !useMediaQuery(DASHBOARD_QUERY)
  const layouts = RECORD_LAYOUTS[section]
  const wanted = narrow || stacked ? 'narrow' : short ? 'short' : tall ? 'tall' : 'wide'
  const shape = layouts[wanted] ? wanted : 'wide'
  const arrangement = layouts[shape] ?? layouts.wide
  return (
    <div ref={frame} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <DashboardWorkspace
        columns={recordColumns(section, arrangement)}
        layout={layout}
        storageSuffix={`:${section}:${shape}`}
        contents={Object.fromEntries(
          arrangement.flat().map((pane) => {
            const id = recordPaneId(section, pane)
            return [id, <SectionPane key={`${shape}:${id}`} id={id} pane={pane} views={views} />]
          }),
        )}
      />
    </div>
  )
}

function SectionPane({ id, pane, views }: { id: string; pane: RecordPane; views: RecordViews }) {
  const options = pane.views.map((value) => ({ value, ...views[value] }))
  const first = options.find((view) => !view.empty) ?? options[0]
  const [value, choose] = useTileView(BCER_RECORD.namespace, 'record', id, options, first.value)
  return (
    <TileViewPane
      className="p-2.5"
      label={`Show in ${pane.label}`}
      views={options}
      value={value}
      onChange={(next) => choose(next)}
    />
  )
}

/** The same panels on paper: every view of the section, whichever is picked on screen. */
export function RecordPrint({ views }: { views: RecordViews }) {
  return (
    <div className="mt-2 grid grid-flow-row-dense grid-cols-2 gap-2">
      {Object.entries(views).map(([id, view]) => (
        <Panel
          key={id}
          title={view.title}
          aside={view.aside}
          className={view.kind === 'table' ? 'col-span-2' : 'break-inside-avoid'}
        >
          <div className={view.kind === 'chart' ? 'flex h-60 flex-col' : undefined}>{view.content}</div>
        </Panel>
      ))}
    </div>
  )
}
