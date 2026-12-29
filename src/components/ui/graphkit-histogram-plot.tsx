import { CartesianChart } from '@/components/CartesianChart'
import type { HistogramPlotProps } from './value-histogram'

/** GraphKit numeric axes with pointer, touch and keyboard inspection, including empty bins. */
export function GraphKitHistogramPlot({
  histogram: h,
  height,
  label,
  markers: shown,
  unit,
  formatValue,
  barColor,
}: HistogramPlotProps) {
  return (
    <>
      <CartesianChart
        height={height + 35}
        label={label}
        histogram={{
          domain: h.domain,
          markers: shown.map((m) => ({
            value: m.value,
            label: `${m.label} ${formatValue(m.value)}`,
            dashed: m.tone === 'muted',
          })),
        }}
        labels={h.bins.map((b) => `${formatValue(b.from)}–${formatValue(b.to)}`)}
        formatX={formatValue}
        valueGutter={30}
        integerTicks
        barFraction={0.92}
        series={[
          {
            id: 'count',
            kind: 'bar',
            label: unit,
            color: 'hsl(var(--primary))',
            colors: barColor && h.bins.map(barColor),
            values: h.bins.map((b) => b.count),
          },
        ]}
      />
      {shown.length > 0 && (
        <figcaption className="text-xs text-muted-foreground">
          {shown.map((marker) => `${marker.label} ${formatValue(marker.value)}`).join(' · ')}
        </figcaption>
      )}
    </>
  )
}
