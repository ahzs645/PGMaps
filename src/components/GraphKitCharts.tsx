import { ChartMarksProvider } from '@pgmaps/geo-toolkit/visualizations/react'
import type { ReactNode } from 'react'
import { liveMarks } from '@/lib/chartMarks'

/** React portals inherit the same renderer as the page that opened them. */
export function GraphKitCharts({ children }: { children: ReactNode }) {
  return <ChartMarksProvider value={liveMarks}>{children}</ChartMarksProvider>
}
