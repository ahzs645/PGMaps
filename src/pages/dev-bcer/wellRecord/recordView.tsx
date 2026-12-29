import type { ReactNode } from 'react'
import { EmptyHint } from '@/components/ui/result-list'
import type { TileView } from '@/components/ui/tile-view-pane'

/** One panel of a record's section, drawn in a pane on screen and in full on paper. */
export interface RecordView extends Omit<TileView, 'value'> {
  /** What it is, for its size on paper: a chart gets a height, a table the page's width. */
  kind: 'chart' | 'facts' | 'table'
  /** This well has nothing for it, so its pane opens on another view. */
  empty?: boolean
}

/** Figures or label/value rows in a pane, scrolling there if the pane is made too short for them. */
export function PaneFacts({ children }: { children: ReactNode }) {
  return <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
}

/** A chart, or why there is none. */
export function chartView(
  view: Omit<RecordView, 'kind' | 'content' | 'empty'>,
  rows: number,
  empty: string,
  chart: ReactNode,
): RecordView {
  return rows
    ? { ...view, kind: 'chart', content: chart }
    : { ...view, kind: 'facts', empty: true, content: <EmptyHint>{empty}</EmptyHint> }
}
