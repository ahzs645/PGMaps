// The metric summary's row types, apart from the component so DOM-free files can name them
// (`metric-summary.tsx` re-exports them).
import type { StatItem } from '@/components/ui/stat-group'

/** How much of a row the summary shows. */
export type MetricLevel = 'hidden' | 'value' | 'detailed'

/** One row. `key` stays stable when its value, warning or wording changes. */
export interface MetricSummaryItem extends StatItem {
  key: string
  label: string
  /**
   * A short line under the label saying what the value is measured on or over, e.g. "perspective
   * scale" or "whole road". It is part of the row's name, so keep the label itself short.
   */
  qualifier?: string
  value: string
  note: string
  /**
   * Where the row starts until someone chooses: `hidden` offers an extra measurement in the settings
   * without taking room in the summary. Defaults to `value`.
   */
  defaultLevel?: MetricLevel
}
