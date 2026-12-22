import { Measure } from '@/lib/chartMarks'
import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'
import { EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { useMemo } from 'react'
import { BarChart3, Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CollapsibleSection, SidebarSection, KeyValueRows } from '@/components/ui/map-panels'
import { downloadText } from '@/lib/download'
import { formatNumber } from '@/lib/format'
import { gridCSV, sampleSize, type Tile } from './surveys'

const ranges = ['<0.5', '0.5–5', '5–10', '10–15', '15–20', '20–25', '25–30', '30–35', '35–40', '40+']
function histogram(tile: Tile) {
  const counts = tile.scans.map(() => Array<number>(10).fill(0))
  for (let i = 0; i < 40000; i++) {
    const a = tile.scans[0].canopy[i],
      b = tile.scans[1].canopy[i]
    if (a < 0 || b < 0) continue
    ;[a, b].forEach((h, j) => {
      counts[j][h < 50 ? 0 : h <= 500 ? 1 : Math.min(9, Math.floor(h / 500) + 1)]++
    })
  }
  return counts
}
export function SurveyStats({ tile }: { tile: Tile }) {
  const counts = useMemo(() => histogram(tile), [tile])
  const max = Math.max(...counts.flat())
  return (
    <>
      <SidebarSection
        title="Cell heights"
        subtitle={formatNumber(tile.cells) + ' shared cells · 1 m grid'}
        icon={BarChart3}
        actions={
          <Button
            size="sm"
            variant="outline"
            title="Download cell heights as CSV"
            onClick={() => downloadText(gridCSV(tile), 'plumas-' + tile.id + '-heights.csv', 'text/csv')}
          >
            <Download />
            CSV
          </Button>
        }
      >
        <TableFrame>
          <EngineeringTable compact className="w-full text-right text-xs tabular-nums">
            <thead>
              <tr>
                <th className="text-left font-normal text-muted-foreground">Cell maximum</th>
                <th>
                  <span className="mr-1 inline-block size-2 rounded-sm bg-teal-600" />
                  2018
                </th>
                <th>
                  <span className="mr-1 inline-block size-2 rounded-sm bg-orange-500" />
                  2021
                </th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['high', 'Above 5 m', '%'],
                  ['low', '0.5 to 5 m', '%'],
                  ['p95', '95th percentile', ' m'],
                ] as const
              ).map(([key, label, unit]) => (
                <tr key={key} className="border-b">
                  <th className="py-2 text-left font-normal">{label}</th>
                  {tile.scans.map((s) => (
                    <td key={s.project} className="font-medium">
                      {s[key].toFixed(1)}
                      {unit}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </EngineeringTable>
        </TableFrame>

        <FigureMenu
          build={() =>
            plots.bars(
              'Maximum height by survey (m)',
              'Cells (%)',
              ranges,
              counts.map((row, j) => ({
                name: tile.scans[j].project,
                color: j ? '#f97316' : '#0d9488',
                values: row.map((n) => (tile.cells ? (100 * n) / tile.cells : null)),
              })),
            )
          }
        >
          <div className="mt-4 flex items-end gap-1" aria-label="Share of cells by maximum height">
            {ranges.map((bin, i) => {
              const text =
                bin +
                ' m · ' +
                counts.map((v, j) => (j ? '2021 ' : '2018 ') + ((100 * v[i]) / tile.cells).toFixed(1) + '%').join(' · ')
              return (
                <div key={bin} title={text} className="flex h-16 flex-1 items-end gap-px">
                  <span className="sr-only">{text}</span>
                  {counts.map((v, j) => (
                    <Measure
                      vertical
                      value={v[i]}
                      min={0}
                      max={max}
                      key={j}
                      className={`flex-1 rounded-t-sm ${j ? 'bg-orange-500' : 'bg-teal-600'}`}
                    />
                  ))}
                </div>
              )
            })}
          </div>
          <div className="flex justify-between border-t pt-1 text-[11px] text-muted-foreground">
            <span>0 m</span>
            <span>20 m</span>
            <span>40+ m</span>
          </div>
        </FigureMenu>
        <p className="mt-3 text-xs text-muted-foreground">
          All retained points contribute to these figures. Different flight seasons and sampling densities can also
          change the heights.
        </p>
      </SidebarSection>
      <CollapsibleSection contentClassName="px-3 pb-4" label="Sources and methods">
        <div className="space-y-3 break-words text-xs leading-relaxed text-muted-foreground">
          <p>
            USGS 3DEP · Plumas County, California. Dates come from GPS times in the original returns. The later project
            name refers to 2022.
          </p>
          {tile.scans.map((s) => (
            <div key={s.project}>
              <a
                className="break-all font-medium text-primary underline"
                href={`https://usgs-lidar-public.s3.amazonaws.com/${s.project}/ept.json`}
                target="_blank"
                rel="noreferrer"
              >
                {s.project}
              </a>
              <p>{s.days.join(' · ')} UTC</p>
              <p>
                {formatNumber(s.total)} retained returns · {s.trees.length} original peaks
              </p>
            </div>
          ))}
          <KeyValueRows
            variant="grid"
            rows={[
              {
                label: 'Centre',
                value: tile.site
                  .slice()
                  .reverse()
                  .map((x) => x.toFixed(5))
                  .join(', '),
              },
              { label: 'Display origin', value: tile.z + ' m' },
              { label: 'Median ground shift', value: tile.residual + ' m' },
            ]}
          />
          <p>
            The cloud shows {formatNumber(sampleSize)} sampled points per survey, coloured by height above local ground.
            The low band includes branches and other objects. Height alone cannot identify shrubs.
          </p>
          <p>
            Each terrain surface interpolates class 2 ground within 5 m of observed support. We keep classes 1 and 2
            between −1 m and 75 m, clamping negative heights to zero. Tree shapes illustrate local peaks. Their species
            and stem locations are unverified.
          </p>
          <p>
            Height change subtracts the 2018 maximum from the 2021 maximum, with blank cells where either survey lacks
            support. CSV coordinates are approximate metres east and north of the tile centre. The ground shift is the
            median 2021 minus 2018 terrain difference. Check alignment before drawing conclusions about small changes or
            fire effects.
          </p>
        </div>
      </CollapsibleSection>
    </>
  )
}
