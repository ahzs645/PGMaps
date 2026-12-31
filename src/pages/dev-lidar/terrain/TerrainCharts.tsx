import { useState } from 'react'
import { CartesianChart } from '@/components/CartesianChart'
import { FigureMenu } from '@/components/FigureMenu'
import { GraphKitHistogramPlot } from '@/components/ui/graphkit-histogram-plot'
import { SelectField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { ValueHistogram } from '@/components/ui/value-histogram'
import { linePanel, panelsFigure } from '@/lib/analysisFigures'
import { TERRAIN_LAYERS } from '@/lib/lidar/whiteboxTerrain'
import { ProfilePlot } from '../../../../vendor/graph-kit/src/react/ProfilePlot'
import type { TerrainResult } from './analysis'

export function TerrainCharts({ result }: { result: TerrainResult }) {
  const [metric, setMetric] = useState('slope')
  const choices = result.layers.filter(({ id }) => !['mask', 'code', 'order'].includes(TERRAIN_LAYERS[id][1]))
  const { id, histogram } = choices.find((v) => v.id === metric) ?? choices[0]
  const [title, unit] = TERRAIN_LAYERS[id]
  const { drainage } = result
  const profile = drainage?.profile
  const bands = drainage?.summary.hypsometry ?? []
  const points = profile?.distanceM.map((x, i) => ({ x, y: profile.elevationM[i] })) ?? []
  return (
    <>
      <SidebarSection title="Terrain distribution" subtitle="All supported cells in the analysis window">
        <SelectField label="Measure" value={id} onChange={(e) => setMetric(e.target.value)}>
          {choices.map(({ id }) => (
            <option key={id} value={id}>
              {TERRAIN_LAYERS[id].join(' · ')}
            </option>
          ))}
        </SelectField>
        <ValueHistogram
          histogram={histogram}
          height={112}
          unit="cells"
          label={title + ' (' + unit + ')'}
          plot={GraphKitHistogramPlot}
          formatValue={(v) => String(+v.toPrecision(3))}
          markers={id === 'aspect' ? [] : [{ value: histogram.mean, label: 'Mean (' + unit + ')' }]}
        />
      </SidebarSection>
      {drainage && (
        <>
          <SidebarSection
            title="Stream threshold"
            subtitle="Cells meeting each contributing area across the whole window"
          >
            <FigureMenu
              label="Stream threshold figure"
              build={() =>
                panelsFigure('Stream threshold', 'Contributing area (ha)', [
                  linePanel('Stream cells', 'cells', [
                    { label: 'Modelled network', points: drainage.tests.map(({ ha, cells }) => ({ x: ha, y: cells })) },
                  ]),
                ])
              }
            >
              <CartesianChart
                label="Stream cells by threshold in hectares"
                labels={drainage.tests.map((t) => t.ha + ' ha')}
                height={145}
                integerTicks
                valueGutter={45}
                series={[
                  {
                    id: 'cells',
                    label: 'Stream cells',
                    kind: 'bar',
                    color: '#0284c7',
                    values: drainage.tests.map((t) => t.cells),
                  },
                ]}
              />
            </FigureMenu>
          </SidebarSection>
          <SidebarSection
            title="Watershed area by elevation"
            subtitle={
              drainage.summary.truncated
                ? 'Partial watershed · coverage ends at a boundary or gap'
                : 'Contributing hectares at or above each ground elevation'
            }
          >
            {bands.length > 1 ? (
              <FigureMenu
                label="Watershed area by elevation figure"
                build={() =>
                  panelsFigure('Watershed area by elevation', 'Ground elevation (m)', [
                    linePanel('Area at or above', 'ha', [
                      { label: 'Watershed', points: bands.map((b) => ({ x: b.elevationM, y: b.areaHa })) },
                    ]),
                  ])
                }
              >
                <CartesianChart
                  label="Watershed hectares at or above ground elevation in metres"
                  labels={bands.map((b) => +b.elevationM.toFixed(2) + ' m')}
                  height={149}
                  valueGutter={45}
                  formatValue={(v) => +v.toFixed(4) + ' ha'}
                  series={[
                    {
                      id: 'area',
                      label: 'Area at or above',
                      kind: 'line',
                      color: '#0d9488',
                      values: bands.map((b) => b.areaHa),
                    },
                  ]}
                />
              </FigureMenu>
            ) : (
              <p className="text-xs text-muted-foreground">The contributing cells have only one elevation.</p>
            )}
          </SidebarSection>
          <SidebarSection
            title="Upstream profile"
            subtitle="Ground elevation along the longest D8 path, starting at the outlet"
          >
            {points.length > 1 ? (
              <FigureMenu
                label="Upstream profile figure"
                build={() =>
                  panelsFigure('Upstream profile', 'Distance from outlet (m)', [
                    linePanel('Ground elevation', 'm', [{ label: 'Bare earth', points }]),
                  ])
                }
              >
                <ProfilePlot
                  label="Bare-earth elevation by upstream distance"
                  title="Elevation"
                  color="#0d9488"
                  points={points}
                  height={149}
                  ends
                  snap
                  touchAction="none"
                  formatX={(v) => Math.round(v) + ' m'}
                  describe={(at) =>
                    at
                      ? Math.round(at.x) + ' m · ' + at.y?.toFixed(2) + ' m elevation'
                      : Math.round(points[points.length - 1].x) + ' m upstream'
                  }
                />
              </FigureMenu>
            ) : (
              <p className="text-xs text-muted-foreground">
                Only the outlet contributes here. Choose a cell on a modelled channel.
              </p>
            )}
          </SidebarSection>
        </>
      )}
      <p className="px-4 pb-4 text-xs text-muted-foreground">
        Right-click or hold a chart to edit and export its figure.
      </p>
    </>
  )
}
