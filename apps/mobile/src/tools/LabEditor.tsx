import { DEFAULT_PERMUTATIONS } from '@/maps/scorebuilder/lib/spatialAutocorrelation'
import {
  CLUSTER_COLORS,
  CLUSTER_LABELS,
  moranScatterPoints,
  describeGlobalPattern,
  describeResidualPattern,
} from '@/maps/scorebuilder/lib/spatialPatternView'
import { Column, FieldGroup, Switch, ListItem, Picker, RNHostView, Slider, Text } from '@expo/ui'
import { useState } from 'react'
import { Text as Label, View } from 'react-native'
import Svg, { Circle, Line } from 'react-native-svg'
import { cameraFor } from '@/lib/mapApps/places'
import { bothPerLandArea, describeAssociation, type CorrelationResult } from '@/maps/scorebuilder/lib/correlation'
import { formatMetricValue, getMetricDescription, getMetricLabel } from '@/maps/scorebuilder/lib/metrics'
import type { ScoreMetricKey } from '@/maps/scorebuilder/types'
import { SegmentedPicker } from '../components/native/SegmentedPicker'
import { Supporting } from '../components/native/Supporting'
import { useTheme } from '../components/theme'
import { labDate, labDefaults } from '../maps/labs'
import type { Workspace } from '../maps/useMapWorkspace'
import { ModelEditor } from '../projects/ModelEditor'
import { LensMapExport } from '../projects/LensMapExport'
import { SeriesChart } from '../widgets/SeriesChart'
import { RowContent } from '../components/native/RowContent'

function MetricPicker({
  label,
  options,
  value,
  change,
}: {
  label: string
  options: ScoreMetricKey[]
  value: ScoreMetricKey
  change: (value: ScoreMetricKey) => void
}) {
  return (
    <Column spacing={4}>
      <Supporting>{label}</Supporting>
      <Picker accessibilityLabel={label} selectedValue={value} onValueChange={change}>
        {options.map((k) => (
          <Picker.Item key={k} value={k} label={getMetricLabel(k)} />
        ))}
      </Picker>
      <Supporting>{getMetricDescription(value)}</Supporting>
    </Column>
  )
}

function ScatterPlot({
  points,
  index,
  slope,
  intercept,
  horizontal,
  vertical,
  summary,
  centred = false,
}: {
  points: { x: number; y: number; regionId: string; color?: string }[]
  index: number
  slope: number
  intercept: number
  horizontal: string
  vertical: string
  summary: string
  centred?: boolean
}) {
  const theme = useTheme()
  const picked = points[index]
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y)
  const xMin = Math.min(...xs),
    xMax = Math.max(...xs),
    yMin = Math.min(...ys),
    yMax = Math.max(...ys)
  const x = (n: number) => 8 + (284 * (n - xMin)) / (xMax - xMin || 1)
  const y = (n: number) => 146 - (138 * (n - yMin)) / (yMax - yMin || 1)

  const axisX = centred ? x(0) : 8,
    axisY = centred ? y(0) : 146
  return (
    <RNHostView matchContents={{ vertical: true }}>
      <View accessible accessibilityLabel={summary} style={{ gap: 4 }}>
        <Label style={{ color: theme.secondaryLabel }}>{'↑ ' + vertical}</Label>
        <Svg width="100%" height={160} viewBox="0 0 300 154">
          <Line x1={axisX} y1={8} x2={axisX} y2={146} stroke={theme.tint} opacity={0.45} />
          <Line x1={8} y1={axisY} x2={292} y2={axisY} stroke={theme.tint} opacity={0.45} />
          <Line
            x1={8}
            x2={292}
            y1={y(slope * xMin + intercept)}
            y2={y(slope * xMax + intercept)}
            stroke={theme.tint}
            strokeWidth={1.5}
          />
          {points.map((p) => (
            <Circle
              key={p.regionId}
              cx={x(p.x)}
              cy={y(p.y)}
              r={3.4}
              fill={p.color ?? theme.tint}
              opacity={p.color ? 1 : 0.55}
            />
          ))}
          <Circle cx={x(picked.x)} cy={y(picked.y)} r={6} fill="none" stroke={theme.tint} strokeWidth={2} />
        </Svg>
        <Label style={{ color: theme.secondaryLabel, textAlign: 'right' }}>{horizontal + ' →'}</Label>
      </View>
    </RNHostView>
  )
}

function SpatialPlot({ w }: { w: Workspace }) {
  const [cursor, choose] = useState(0)
  const summary = w.lab?.pattern.summary
  if (!w.lab || !summary?.local || !summary.global) return null
  const points = moranScatterPoints(summary.local).map((p) => ({
    ...p,
    regionId: p.id,
    color: CLUSTER_COLORS[p.cluster],
  }))
  const index = Math.min(cursor, points.length - 1)
  const picked = points[index]
  const region = w.lab.input.spatial.find((r) => r.id === picked.id)
  const focus = region && cameraFor(region.feature.geometry)
  const label = [
    region?.name,
    CLUSTER_LABELS[picked.cluster],
    'Value ' + picked.x.toFixed(2),
    'Neighbour mean ' + picked.y.toFixed(2),
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <>
      <RowContent>
        <ScatterPlot
          summary={label}
          points={points}
          index={index}
          slope={summary.global.I}
          intercept={0}
          horizontal="Standardised value"
          vertical="Neighbour mean"
          centred
        />
        <Text>{label}</Text>
        <Slider
          testID="moran-region"
          min={0}
          max={points.length - 1}
          step={1}
          value={index}
          onValueChange={(v) => choose(Math.round(v))}
        />
      </RowContent>
      {focus ? <ListItem onPress={() => w.toolInputs.preview(focus)}>Show area on map</ListItem> : null}
    </>
  )
}

function Scatter({ series, locate }: { series: CorrelationResult; locate: (id: string) => void }) {
  const [cursor, choose] = useState(0)
  const { stats, points } = series
  if (!stats)
    return (
      <FieldGroup.Section>
        <Text>Choose two measures with observations in the same areas.</Text>
      </FieldGroup.Section>
    )
  const { xMax, yMax, slope, intercept, pearson, spearman, rSquared, metricX, metricY } = stats
  const i = Math.min(cursor, points.length - 1)
  const picked = points[i]
  const association = describeAssociation(pearson, spearman)
  const summary =
    points.length +
    ' areas · Pearson r ' +
    pearson.toFixed(3) +
    ' · Spearman ρ ' +
    spearman.toFixed(3) +
    ' · R² ' +
    rSquared.toFixed(3)
  return (
    <FieldGroup.Section title="Relationship">
      <Text>{summary}</Text>
      <ScatterPlot
        summary={summary}
        points={points}
        index={i}
        slope={slope}
        intercept={intercept}
        horizontal={getMetricLabel(metricX) + ' · ' + formatMetricValue(metricX, xMax, true)}
        vertical={getMetricLabel(metricY) + ' · ' + formatMetricValue(metricY, yMax, true)}
      />
      <Text>
        {picked.regionName +
          ' · ' +
          formatMetricValue(metricX, picked.x, true) +
          ' × ' +
          formatMetricValue(metricY, picked.y, true)}
      </Text>
      <Slider
        testID="correlation-region"
        min={0}
        max={points.length - 1}
        step={1}
        value={i}
        onValueChange={(n) => choose(Math.round(n))}
      />
      <ListItem onPress={() => locate(picked.regionId.split(':').at(-1)!)}>Show area on map</ListItem>
      <FieldGroup.SectionFooter>
        <Text>
          {[
            association.strength + ' association.',
            association.note,
            bothPerLandArea(metricX, metricY) &&
              'Both measures are divided by land area, so small areas read high on both and this looks stronger than it is.',
            'Correlation does not establish cause.',
          ]
            .filter(Boolean)
            .join(' ')}
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}

export function LabEditor({ w }: { w: Workspace }) {
  if (!w.lab) return null
  const { selection, change, pattern, input, unsupported } = w.lab
  const { summary, residualPattern } = pattern
  return (
    <>
      {unsupported ? (
        <FieldGroup.Section title="Shared model">
          <Text>
            This selection uses an area, measure or scoring method outside the Field dataset. The starting model is
            shown.
          </Text>
        </FieldGroup.Section>
      ) : null}
      <LabControls w={w} />
      <FieldGroup.Section title="Spatial pattern">
        <Switch
          testID="lab-clusters"
          label="Map local clusters"
          value={selection.clusters}
          onValueChange={(clusters) => change({ clusters })}
        />
        {selection.clusters ? (
          <>
            {input.kind === 'correlate' ? (
              <SegmentedPicker
                label="Cluster measure"
                value={selection.clusterVariable}
                options={[
                  { value: 'x', label: 'Horizontal' },
                  { value: 'y', label: 'Vertical' },
                  { value: 'residual', label: 'Residuals' },
                ]}
                onChange={(clusterVariable) => change({ clusterVariable })}
              />
            ) : null}
            <Switch
              testID="lab-fdr"
              label="Control false discoveries at 5%"
              value={selection.fdr}
              onValueChange={(fdr) => change({ fdr })}
            />
            <Text>
              {pattern.variableLabel +
                ' · ' +
                (summary?.global
                  ? describeGlobalPattern(summary.global)
                  : 'Not enough neighbouring areas with distinct measurements.')}
            </Text>
            <SpatialPlot w={w} />
            {residualPattern && selection.clusterVariable !== 'residual' ? (
              <Text>{describeResidualPattern(residualPattern)}</Text>
            ) : null}
            <FieldGroup.SectionFooter>
              <Text>
                {'PGMaps-derived · ' +
                  (summary?.analysedCount ?? 0) +
                  ' areas · ' +
                  DEFAULT_PERMUTATIONS +
                  ' permutations. Areas without readings or neighbours are excluded.'}
              </Text>
            </FieldGroup.SectionFooter>
          </>
        ) : null}
      </FieldGroup.Section>
    </>
  )
}

function LabControls({ w }: { w: Workspace }) {
  const [rank, choose] = useState(0)
  if (!w.lab) return null
  const { input, selection, change, result } = w.lab
  const { edits, sparse, density, x, y, style } = selection
  function locate(id: string) {
    const p = result.places.find((p) => p.facts?.lab?.id === id)
    const centre = p?.geometry && cameraFor(p.geometry)
    if (centre) w.toolInputs.preview(centre)
  }
  if (input.kind === 'index')
    return (
      <ModelEditor
        key={input.model.slug}
        captured={labDate}
        compact={false}
        model={w.lab.model}
        originalModel={input.model}
        regions={input.spatial}
        clusters={w.lab.pattern.exportColumns}
        clusterLegend={w.lab.pattern.imageLegend}
        edits={edits}
        change={(edits) => change({ edits })}
        results={result.ranking}
        includeSparse={sparse}
        onIncludeSparse={(sparse) => change({ sparse })}
        host={w.toolInputs}
        slug={input.model.slug}
        locate={locate}
      />
    )
  if (input.kind === 'density') {
    const rows = result.places
      .filter((p) => p.facts?.lab?.value != null)
      .sort((a, b) => b.facts!.lab!.value! - a.facts!.lab!.value!)
      .slice(0, 10)
    return (
      <>
        <FieldGroup.Section title="Density Lab">
          <MetricPicker
            label="Density measure"
            options={input.density}
            value={density}
            change={(density) => {
              choose(0)
              change({ density })
            }}
          />
          {density !== labDefaults.density ? (
            <ListItem onPress={() => change(labDefaults)}>Reset measure</ListItem>
          ) : null}
        </FieldGroup.Section>
        {rows.length ? (
          <SeriesChart
            title="Highest densities"
            categorical
            names={[getMetricLabel(density)]}
            dates={rows.map((p) => p.title)}
            first={rows.map((p) => p.facts!.lab!.value)}
            unit={rows[0].facts!.lab!.axis!.unit}
            index={Math.min(rank, rows.length - 1)}
            onSelect={(i) => {
              choose(i)
              locate(rows[i].facts!.lab!.id!)
            }}
            caption="Select a bar to locate an area in the study region."
          />
        ) : null}
        <LensMapExport w={w} />
      </>
    )
  }
  return (
    <>
      <FieldGroup.Section title="Correlation Lab">
        <MetricPicker
          label="Horizontal measure"
          options={input.available.filter((k) => k !== y)}
          value={x}
          change={(x) => change({ x })}
        />
        <MetricPicker
          label="Vertical measure"
          options={input.available.filter((k) => k !== x)}
          value={y}
          change={(y) => change({ y })}
        />
        <ListItem testID="swap-measures" onPress={() => change({ x: y, y: x })}>
          Swap axes
        </ListItem>
        <SegmentedPicker
          label="Map colours"
          value={style}
          options={[
            { value: 'bivariate', label: 'Both measures' },
            { value: 'residual', label: 'Residuals' },
          ]}
          onChange={(style) => change({ style, clusters: false })}
        />
        <Supporting>
          {style === 'residual'
            ? 'Blue areas fall below the fitted line. Red areas are above it.'
            : 'The map groups each measure into low, middle and high thirds.'}
        </Supporting>
        <ListItem onPress={() => change(labDefaults)}>Reset comparison</ListItem>
      </FieldGroup.Section>
      {result.correlation ? <Scatter key={x + '-' + y} series={result.correlation} locate={locate} /> : null}
      <LensMapExport w={w} />
    </>
  )
}
