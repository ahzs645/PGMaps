import { KeyValueRows } from '@/components/ui/map-panels'
import { EmptyHint } from '@/components/ui/result-list'
import { StatGroup } from '@/components/ui/stat-group'
import {
  GAS_ANALYSIS_LABELS,
  GAS_UNIT_LABELS,
  LIQUID_UNIT_LABELS,
  cleanText,
  condensate,
  formatValue,
  fracTypeRows,
  gasExtremes,
  gasRecord,
  latestFiscalYear,
  liquidUnit,
  oil,
  orientationLabel,
  payZoneSummary,
  wellTitle,
  yearlyDaily,
  yearlyGas,
} from '@/lib/bcer/data'
import type { BcerGasUnit, BcerWellDetail } from '@/lib/bcer/types'
import { RecordTable } from '../RecordTable'
import { PaneFacts, type RecordView } from './recordView'

const range = ([max, min]: [number | null, number | null]) =>
  max === null && min === null ? '—' : `${formatValue(max)} / ${formatValue(min)}`

export function overviewViews(well: BcerWellDetail, unit: BcerGasUnit): Record<string, RecordView> {
  const overview = well.overview
  const latest = latestFiscalYear(well.fiscalYearSeries)
  const pay = payZoneSummary(well.payZones)
  const liquids = LIQUID_UNIT_LABELS[liquidUnit(unit)]
  const gasLabel = GAS_UNIT_LABELS[unit]
  return {
    summary: {
      kind: 'facts',
      label: 'Summary',
      title: 'Well summary',
      content: (
        <PaneFacts>
          <KeyValueRows
            valueMaxWidth={null}
            rows={[
              { label: 'WA number', value: String(overview.waNum) },
              { label: 'Well name', value: wellTitle(overview) },
              { label: 'Operator', value: cleanText(overview.operator) || '—' },
              overview.operatorAbbr?.trim()
                ? { label: 'Operator abbreviation', value: overview.operatorAbbr.trim() }
                : null,
              overview.wellClassification ? { label: 'Classification', value: overview.wellClassification } : null,
              { label: 'UWI', value: (overview.uwiList ?? []).join(', ') || '—' },
              { label: 'Area', value: cleanText(overview.areaDesc) || '—' },
              { label: 'Formation', value: cleanText(overview.formDesc) || '—' },
              { label: 'Orientation', value: orientationLabel(overview.orientation) },
              {
                label: 'Surface location',
                value:
                  overview.surfLat != null && overview.surfLon != null
                    ? `${overview.surfLat.toFixed(5)}, ${overview.surfLon.toFixed(5)}`
                    : '—',
              },
              overview.grid ? { label: 'Grid', value: overview.grid } : null,
            ]}
          />
        </PaneFacts>
      ),
    },
    snapshot: {
      kind: 'facts',
      label: 'Production',
      title: 'Production snapshot',
      aside: latest?.fiscalYear ?? 'No fiscal-year rows',
      content: latest ? (
        <PaneFacts>
          <StatGroup
            variant="tiles"
            size="sm"
            columns={2}
            items={[
              { label: `Gas (${gasLabel})`, value: formatValue(yearlyGas(latest, unit)) },
              { label: `Oil (${liquids})`, value: formatValue(oil(latest, unit)) },
              { label: `Condensate (${liquids})`, value: formatValue(condensate(latest, unit)) },
              { label: `Average daily (${gasLabel})`, value: formatValue(yearlyDaily(latest, unit)) },
            ]}
          />
        </PaneFacts>
      ) : (
        <EmptyHint>No fiscal-year production rows.</EmptyHint>
      ),
    },
    pay: {
      kind: 'facts',
      label: 'Pay zone',
      title: 'Pay zone snapshot',
      content: pay ? (
        <PaneFacts>
          <KeyValueRows
            valueMaxWidth={null}
            rows={[
              { label: 'Deepest pay (top)', value: pay.topDepth === null ? '—' : `${formatValue(pay.topDepth, 1)} m` },
              { label: 'Pay type', value: pay.payType ?? '—' },
              { label: 'Porosity (max / min)', value: range(pay.porosity) },
              { label: 'Saturation (max / min)', value: range(pay.saturation) },
              { label: 'Lithology', value: pay.lithology ?? '—' },
            ]}
          />
        </PaneFacts>
      ) : (
        <EmptyHint>No pay zone rows.</EmptyHint>
      ),
    },
    locations: {
      kind: 'table',
      label: 'Locations',
      title: 'Location of activity',
      content: (
        <RecordTable
          fill
          rows={well.activityLocations.map((row) => ({
            uwi_order: row.uwiOrder,
            uwi: row.uwi,
            area_code: row.areaCode,
            area_desc: row.areaDesc,
            form_code: row.formCode,
            form_desc: row.formDesc,
          }))}
          label="Location of activity"
          empty="No UWI activity rows."
        />
      ),
    },
    fracTypes: {
      kind: 'table',
      label: 'Frac types',
      title: 'Frac type summary',
      content: (
        <RecordTable
          fill
          rows={fracTypeRows(well.fracSummary)}
          label="Frac type summary"
          empty="No frac summary rows."
        />
      ),
    },
    recentGas: {
      kind: 'table',
      label: 'Recent gas',
      title: 'Most recent gas analyses',
      content: (
        <RecordTable
          fill
          rows={well.recentGasAnalysis.map(gasRecord)}
          label="Most recent gas analyses"
          labels={GAS_ANALYSIS_LABELS}
          empty="No gas analysis rows."
        />
      ),
    },
    extremes: {
      kind: 'table',
      label: 'CO₂ and H₂S',
      title: 'CO₂ and H₂S across all samples',
      content: (
        <RecordTable
          fill
          rows={gasExtremes(well.gasAnalysis)}
          label="Gas extremes"
          labels={{ co2_max: 'CO₂ max', co2_min: 'CO₂ min', h2s_max: 'H₂S max', h2s_min: 'H₂S min' }}
          empty="No gas analysis rows."
        />
      ),
    },
  }
}
