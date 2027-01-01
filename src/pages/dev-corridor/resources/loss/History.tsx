import { useId } from 'react'
import { FigureMenu } from '@/components/FigureMenu'
import { usePictureLight } from '@/lib/theme/picture'
import { SECTION_TIP, sectionFigure, type Layer } from '@/lib/section'
import { CorridorPlot } from '../../shell/CorridorPlot'
import { inks, lostThrough, years, type Summary } from './grid'
import { ha } from './Overview'

export function LossHistory({
  summary,
  year,
  onYear,
}: {
  summary: Summary
  year: number
  onYear: (year: number) => void
}) {
  const light = usePictureLight()
  const instructions = useId()
  const title = 'Annual BC tree cover loss above 30% canopy in 2000'
  const annual = years.map((x, i) => ({ x, y: summary.lossHa[i] }))
  const layers: Layer[] = annual.map((point, i) => ({
    kind: 'stems',
    color: point.x === year ? (light ? '#1f2937' : '#f8fcff') : inks[i],
    opacity: point.x > year ? 0.45 : 1,
    size: 10,
    points: [point],
  }))
  const rules = [{ x: year, color: '#ffffff', size: 1.5, print: '#1f2937' }]
  const describe = (x: number) =>
    x === 2000 ? '2000 · ' + ha(summary.canopyHa) + ' baseline' : x + ' · ' + ha(summary.lossHa[x - 2001]) + ' lost'
  return (
    <>
      <p>
        <span>
          {year === 2000 ? '2000 baseline' : 'BC loss in ' + year} ·{' '}
          {ha(year === 2000 ? summary.canopyHa : summary.lossHa[year - 2001])}
        </span>
        {year > 2000 && <span>Since 2000 · {ha(lostThrough(summary, year))}</span>}
      </p>
      <FigureMenu
        build={() => ({
          ...sectionFigure({
            title,
            description:
              'PGMaps Landsat estimate, BC NTS land outline, all causes. Hansen/UMD/Google/USGS/NASA, Global Forest Change v1.13, CC BY 4.0 https://creativecommons.org/licenses/by/4.0/',
            unit: 'ha',
            xLabel: 'Year of loss',
            x: [2000, 2025],
            layers: [{ kind: 'stems', name: 'Tree cover loss', color: '#276497', points: annual }],
            rules: [{ ...rules[0], label: describe(year) }],
          }),
          source: 'Contains information licensed under the Open Government Licence – Canada.',
        })}
      >
        <span id={instructions} className="sr-only">
          Use the left and right arrows to inspect annual losses. Press Enter or Space to select a year on the map.
        </span>
        <CorridorPlot
          label={title}
          describedBy={instructions}
          className="has-[:focus-visible]:bg-white/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-white/60"
          layers={layers}
          x={[1999.5, 2025.5]}
          y={[0, Math.max(...summary.lossHa) * 1.06]}
          inset={{ left: 9, right: 9, top: 2, bottom: 18 }}
          height={76}
          rules={rules}
          xAxis={{ ticks: [2000, 2005, 2010, 2015, 2020, 2025].map((value) => ({ value, label: String(value) })) }}
          yAxis={{ ticks: [] }}
          stops={[2000, ...years]}
          describe={(x) => describe(x ?? year)}
          tip={describe}
          tipClassName={SECTION_TIP}
          onSelect={onYear}
        />
      </FigureMenu>
    </>
  )
}
