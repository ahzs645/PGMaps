import { useState } from 'react'
import { SeriesLegend } from '@pgmaps/geo-toolkit/ui/series-controls'
import { toCsv } from '@pgmaps/geo-toolkit/export'
import { captureChartSvg, ChartViewport, SizedChart } from '@pgmaps/geo-toolkit/visualizations/react'
import { FullscreenPanel } from '@/components/ui/fullscreen-panel'
import { StatGroup } from '@/components/ui/stat-group'
import { downloadBlob, downloadText } from '@/lib/download'
import { clearance, track, type Frame } from './voyage'
import { Profile } from './Profile'
import { VesselSection } from './VesselSection'
import { series } from './profileData'

type Reading = { frame: Frame; draught: number }

function chartDownloads(draught: number, visible: string[]) {
  return [
    {
      id: 'svg',
      disabled: !visible.length,
      label: 'Download SVG',
      onSelect(panel: HTMLElement) {
        const plot = panel.querySelector<HTMLElement>('.voyage-chart')!
        const snapshot = captureChartSvg(plot, {
          title: 'Scheldt to Kallo Lock · Simulation',
          subtitle: `Draught ${draught.toFixed(1)} m · Not for navigation`,
          includeOverlays: true,
          series: series
            .filter((item) => visible.includes(item.id))
            .map(({ id, label }) => {
              const line = plot.querySelector(`[data-series="${id}"] [data-graphkit="line"]`)!
              return { id, label, color: getComputedStyle(line).stroke }
            }),
        })
        downloadBlob(snapshot.blob, 'voyage-profile.svg')
      },
    },
    {
      id: 'csv',
      label: 'Download readings (CSV)',
      onSelect() {
        const csv = toCsv<Frame>(
          [
            { header: 'Clip time (s)', key: 'time' },
            { header: 'Charted depth below LAT (m)', key: 'depth' },
            { header: 'Water level above LAT (m)', value: (p) => p.level.toFixed(2) },
            { header: 'Draught (m)', value: () => draught },
            { header: 'Simulated clearance (m)', value: (p) => clearance(p, draught).toFixed(2) },
          ],
          track,
        )
        downloadText(csv, 'voyage-simulation.csv', 'text/csv')
      },
    },
  ]
}

export default function Clearance({ frame, draught, seek }: Reading & { seek: (time: number) => void }) {
  const value = clearance(frame, draught)
  const [visible, setVisible] = useState<string[]>(() => series.map((item) => item.id))
  function toggle(id: string) {
    setVisible((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))
  }
  return (
    <FullscreenPanel
      title="Under-keel clearance"
      className="voyage-clearance flex min-h-0 flex-col text-card-foreground max-sm:p-2"
      compact
      actions={
        <strong className={value <= 0 ? 'text-lg text-danger' : 'text-lg text-success'}>{value.toFixed(1)} m</strong>
      }
      help="Click or drag on the plot to seek. Toggle the lines to compare clearance, charted depth and water level in metres. Time follows the accelerated clip. The CSV includes all reconstructed readings at the selected draught."
      menuActions={chartDownloads(draught, visible)}
    >
      {(fullscreen) => (
        <>
          <SeriesLegend
            items={series.map((item) => ({ ...item, visible: visible.includes(item.id) }))}
            onToggle={toggle}
            label="Voyage readings"
          />
          <ChartViewport
            className="voyage-chart relative min-h-[92px] flex-1 basis-0"
            minHeight={1}
            initialHeight={110}
          >
            {(height) => (
              <SizedChart height={height}>
                {(width) => (
                  <Profile
                    width={width}
                    height={height}
                    frame={frame}
                    draught={draught}
                    seek={seek}
                    visible={visible}
                  />
                )}
              </SizedChart>
            )}
          </ChartViewport>
          {fullscreen && (
            <StatGroup
              className="mb-3"
              items={[
                { label: 'Water level', value: '+' + frame.level.toFixed(1) + ' m' },
                { label: 'Depth', value: frame.depth.toFixed(1) + ' m' },
                { label: 'Draught', value: draught.toFixed(1) + ' m' },
              ]}
            />
          )}
          <VesselSection frame={frame} draught={draught} />
        </>
      )}
    </FullscreenPanel>
  )
}
