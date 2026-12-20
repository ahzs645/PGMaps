import { useState } from 'react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { PatchClassChart } from './PatchClassChart'
import { CalculationTable } from '@/components/ui/calculation-results'
import { SelectField } from '@/components/ui/form-field'
import { ToolDisclosure } from '@/components/ui/tool-section'
import { table } from '../forest-patches/project'
import { archive } from './archive'
import { publishedUnit, type PublishedUnit } from './observations'

const signed = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1, signDisplay: 'exceptZero' })
const data = archive.map((a) => {
  const published = publishedUnit(a.district, a.ndu)!
  return {
    ...a,
    target: published.target,
    years: published.observations.map((o) => ({
      year: o.year,
      rows: o.shares.map((board, i) => ({
        label: table.labels[i],
        board,
        model: a.shares[o.year][i],
        delta: a.shares[o.year][i] - board,
      })),
    })),
  }
})

export function ArchivedChecks({ unit }: { unit: PublishedUnit }) {
  const [choice, setChoice] = useState(() =>
    String(
      Math.max(
        0,
        data.findIndex((d) => d.ndu === unit.ndu && d.district === unit.district),
      ),
    ),
  )
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const [band, setBand] = useState(0)
  const [year, setYear] = useState('2018')
  const selected = data[Number(choice)]
  const caption = selected.district + ' · ' + selected.ndu + ' · ' + year
  const row = selected.years.find((y) => String(y.year) === year)!
  const higher = data.filter((d) => d.years.every((y) => y.rows[band].delta > 0)).length
  const lower = data.filter((d) => d.years.every((y) => y.rows[band].delta < 0)).length
  return (
    <ToolDisclosure
      label="Explore 12 historical comparisons"
      help="The 24 November 2026 reconstruction uses harvests only, whole patches and a 5 km margin. The Board used different records. The rounded archive cannot tell us exact unclassified hectares. Run the baseline check for measured areas."
    >
      <div className="space-y-2 text-xs" data-testid="historical-checks">
        <p>Harvest-only reconstruction · 2018 used revised 2017 guidance.</p>
        <SelectField label="Historical patch class" value={String(band)} onValueChange={(v) => setBand(Number(v))}>
          {table.labels.map((label, i) => (
            <option key={label} value={String(i)}>
              {label}
            </option>
          ))}
        </SelectField>
        <p>
          Model higher in both years in <strong>{higher} of 12</strong> units. Lower in both in <strong>{lower}</strong>
          .
        </p>
        <CalculationTable
          caption="PGMaps minus Board · percentage points"
          rows={data}
          rowKey={(d) => d.district + d.ndu}
          columns={[
            {
              label: 'District / sub-unit',
              render: (d) => (
                <button
                  type="button"
                  className="whitespace-normal text-left hover:underline aria-pressed:font-semibold aria-pressed:text-primary"
                  aria-pressed={d === data[Number(choice)]}
                  onClick={() => setChoice(String(data.indexOf(d)))}
                >
                  {d.ndu}
                  <br />
                  {d.district}
                </button>
              ),
            },
            ...[0, 1].map((i) => ({
              label: i ? '2018' : '2015',
              render: (d: (typeof data)[number]) => signed.format(d.years[i].rows[band].delta),
            })),
          ]}
        />
        <SelectField label="Historical year" value={year} onValueChange={setYear}>
          <option value="2015">2015</option>
          <option value="2018">2018</option>
        </SelectField>
        <SegmentedControl<'chart' | 'table'>
          label="Historical comparison view"
          size="sm"
          value={view}
          onChange={setView}
          options={[
            { value: 'chart', label: 'Chart' },
            { value: 'table', label: 'Table' },
          ]}
        />
        {view === 'chart' ? (
          <>
            <p className="font-medium">{caption}</p>
            <PatchClassChart
              label="Historical shares and Table 7 target"
              labels={table.labels}
              metric="share"
              series={[
                { name: 'Board', values: row.rows.map((r) => r.board) },
                { name: 'PGMaps', values: row.rows.map((r) => r.model) },
                { name: 'Target', values: selected.target },
              ]}
            />
          </>
        ) : (
          <CalculationTable
            caption={caption}
            rows={row.rows}
            rowKey={(r) => r.label}
            columns={[
              { label: 'Size', render: (r) => r.label },
              { label: 'Board', render: (r) => r.board + '%' },
              { label: 'PGMaps', render: (r) => r.model + '%' },
              { label: 'Points', render: (r) => signed.format(r.delta) },
            ]}
          />
        )}
      </div>
    </ToolDisclosure>
  )
}
