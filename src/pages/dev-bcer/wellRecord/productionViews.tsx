import {
  GAS_UNIT_LABELS,
  LIQUID_UNIT_LABELS,
  condensate,
  daysOnProduction,
  liquidUnit,
  monthlyDaily,
  monthlyGas,
  oil,
  yearlyDaily,
  yearlyGas,
} from '@/lib/bcer/data'
import type { BcerGasUnit, BcerWellDetail } from '@/lib/bcer/types'
import { ColumnChart, GroupedColumnChart, SeriesChart } from '../charts'
import { RecordTable } from '../RecordTable'
import { DAILY_COLOR, GAS_COLOR } from './colors'
import { chartView, type RecordView } from './recordView'

export function productionViews(well: BcerWellDetail, unit: BcerGasUnit): Record<string, RecordView> {
  const waNum = well.overview.waNum
  const gasLabel = GAS_UNIT_LABELS[unit]
  const liquids = LIQUID_UNIT_LABELS[liquidUnit(unit)]
  const months = well.productionSeries.filter((point) => point.gasVolumeKm3 !== null || point.avgDailyKm3 !== null)
  const monthly = months.map((point) => ({
    label: point.periodLabel,
    gas: monthlyGas(point, unit),
    daily: monthlyDaily(point, unit),
  }))
  const calendar = well.calendarYearSeries
    .filter((row) => row.gasKm3 !== null)
    .map((row) => ({ label: row.calendarYear, value: yearlyGas(row, unit) }))
  const fiscal = well.fiscalYearSeries
    .filter((row) => row.gasKm3 !== null)
    .map((row) => ({ label: row.fiscalYear, value: yearlyGas(row, unit) }))
  const liquidRows = well.fiscalYearSeries
    .filter((row) => row.oilM3 !== null || row.condensateM3 !== null)
    .map((row) => ({ label: row.fiscalYear, oil: oil(row, unit), condensate: condensate(row, unit) }))

  return {
    monthly: chartView(
      { label: 'Monthly', title: 'Monthly gas production', aside: gasLabel },
      monthly.length,
      'No monthly production.',
      <SeriesChart
        height="fill"
        data={monthly}
        xKey="label"
        lines={[{ key: 'gas', name: 'Gas', color: GAS_COLOR }]}
        unit={gasLabel}
        label="Monthly gas production"
      />,
    ),
    daily: chartView(
      { label: 'Average daily', title: 'Average daily gas', aside: `${gasLabel}/day` },
      monthly.length,
      'No monthly production.',
      <SeriesChart
        height="fill"
        data={monthly}
        xKey="label"
        lines={[{ key: 'daily', name: 'Average daily', color: DAILY_COLOR }]}
        unit={`${gasLabel}/day`}
        label="Average daily gas by month"
      />,
    ),
    calendar: chartView(
      { label: 'Calendar year', title: 'Calendar-year gas', aside: gasLabel },
      calendar.length,
      'No calendar-year production.',
      <ColumnChart height="fill" data={calendar} color="#06b6d4" unit={gasLabel} label="Gas by calendar year" />,
    ),
    fiscal: chartView(
      { label: 'Fiscal year', title: 'Fiscal-year gas', aside: gasLabel },
      fiscal.length,
      'No fiscal-year production.',
      <ColumnChart height="fill" data={fiscal} color="#0ea5e9" unit={gasLabel} label="Gas by fiscal year" angle={30} />,
    ),
    liquids: chartView(
      { label: 'Liquids', title: 'Fiscal-year liquids', aside: liquids },
      liquidRows.length,
      'No oil or condensate reported.',
      <GroupedColumnChart
        height="fill"
        data={liquidRows}
        bars={[
          { key: 'oil', name: `Oil (${liquids})`, color: '#eab308' },
          { key: 'condensate', name: `Condensate (${liquids})`, color: '#ef4444' },
        ]}
        unit={liquids}
        label="Oil and condensate by fiscal year"
      />,
    ),
    months: {
      kind: 'table',
      label: 'Monthly table',
      title: 'Monthly detail',
      help: `Gas in ${gasLabel}, average daily gas in ${gasLabel}/day, and days on production.`,
      content: (
        <RecordTable
          fill
          rows={months.map((point) => ({
            month: point.periodLabel,
            month_on_production: point.periodIndex,
            gas: monthlyGas(point, unit),
            average_daily: monthlyDaily(point, unit),
            days_on_production: daysOnProduction(point.gasVolumeKm3, point.avgDailyKm3),
          }))}
          label="Monthly production"
          empty="No monthly production rows."
          fileName={`well-${waNum}-monthly-production`}
        />
      ),
    },
    fiscalRows: {
      kind: 'table',
      label: 'Fiscal-year table',
      title: 'Fiscal years',
      help: `Gas in ${gasLabel}, liquids in ${liquids}, average daily gas in ${gasLabel}/day.`,
      content: (
        <RecordTable
          fill
          rows={well.fiscalYearSeries.map((row) => ({
            fiscal_year: row.fiscalYear,
            gas: yearlyGas(row, unit),
            oil: oil(row, unit),
            condensate: condensate(row, unit),
            average_daily: yearlyDaily(row, unit),
            days_on_production: daysOnProduction(row.gasKm3, row.avgDailyKm3),
          }))}
          label="Fiscal-year production"
          empty="No fiscal-year rows."
          fileName={`well-${waNum}-fiscal-year`}
        />
      ),
    },
    calendarRows: {
      kind: 'table',
      label: 'Calendar-year table',
      title: 'Calendar years',
      help: `Gas in ${gasLabel}, average daily gas in ${gasLabel}/day.`,
      content: (
        <RecordTable
          fill
          rows={well.calendarYearSeries.map((row) => ({
            calendar_year: row.calendarYear,
            gas: yearlyGas(row, unit),
            average_daily: yearlyDaily(row, unit),
            days_on_production: daysOnProduction(row.gasKm3, row.avgDailyKm3),
          }))}
          label="Calendar-year production"
          empty="No calendar-year rows."
          fileName={`well-${waNum}-calendar-year`}
        />
      ),
    },
  }
}
