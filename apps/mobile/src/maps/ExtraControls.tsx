import { WalkabilityControls } from './WalkabilityControls'
import { SurfaceControls } from './SurfaceControls'
import { IcbcControls, WarsControls } from './CollisionControls'
import { FloodControls } from './FloodControls'
import { WaterControls } from './WaterControls'
import { CategoryFilter } from './CategoryFilter'
import { AssessmentControls } from './AssessmentControls'
import { CarrierControls } from './CarrierCoverage'
import { AssessmentHistory, Amendments } from '../tools/AssessmentHistory'
import { OptionalMenu } from '../components/native/Menu'
import { RECENCY_OPTIONS, type Recency } from '@/maps/enmods/snapshot'
import { LitterControls } from './LitterControls'
import { WellControls } from './WellControls'
import { DensityToggle } from './DensityToggle'
import { FoodTimelineControls } from '../features/explore/food-safety/FoodTimelineControls'
import { AirControls } from './AirControls'
import { TransitFilters } from './TransitControls'
import { FieldGroup, ListItem, Text, Picker, Switch } from '@expo/ui'
import { mapTimeline } from '@/lib/mapApps/mapTimelines'
import { useState } from 'react'
import { ReportDates } from '../tools/ReportDates'
import { coverageSwatches, networkLabels, siteSwatches } from '@/maps/networks/networkLegend'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { Supporting } from '../components/native/Supporting'
import { Swatch } from './Legend'
import { explorerOptions } from './mapExtras'
import type { Workspace } from './useMapWorkspace'

const checked = (active: boolean) => (active ? <RowIcon name={ROW_ICONS.selected} /> : undefined)

/** The map's timeline, which then stands above the tab bar. */
function TimelineSwitch({ w }: { w: Workspace }) {
  const { timeline } = w
  if (!timeline) return null
  return (
    <FieldGroup.Section title="Timeline">
      <Switch testID="map-timeline" label="Show timeline" value={timeline.open} onValueChange={timeline.toggle} />
      <FieldGroup.SectionFooter>
        <Text>{mapTimeline(timeline.id).shows}</Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}

export function ExtraControls({ w }: { w: Workspace }) {
  return (
    <>
      <TimelineSwitch w={w} />
      <MapOptions w={w} />
    </>
  )
}

/** The full catalogue stays in Layers so the five starting rows do not bury search results. */
function MapOptions({ w }: { w: Workspace }) {
  const { network, overlay, explorer, heat } = w.extras
  const [dates, showDates] = useState(false)
  const visits = w.extras.monitoring
  if (w.app.id === 'assessment')
    return (
      <>
        <AssessmentControls w={w} />
        <Amendments w={w} />
        <AssessmentHistory w={w} />
      </>
    )
  if (visits)
    return (
      <FieldGroup.Section title="Latest field visit">
        <Picker
          testID="monitoring-visits"
          accessibilityLabel="Latest field visit"
          selectedValue={visits.recency}
          onValueChange={(value: Recency) => visits.setRecency(value)}
        >
          {RECENCY_OPTIONS.map(({ value, label }) => (
            <Picker.Item key={value} value={value} label={label} />
          ))}
        </Picker>
        <FieldGroup.SectionFooter>
          <Text>
            Search by location, permit number or holder. EnMoDS shows visit and observation counts. Sample results are
            unavailable.
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
    )
  if (w.extras.icbc) return <IcbcControls state={w.extras.icbc} timeline={w.timeline} />
  if (w.extras.wars) return <WarsControls state={w.extras.wars} timeline={w.timeline} />
  if (w.extras.water) return <WaterControls state={w.extras.water} />
  if (w.extras.flood) return <FloodControls state={w.extras.flood} />
  if (w.extras.walkability) return <WalkabilityControls state={w.extras.walkability} />
  if (w.extras.surface) return <SurfaceControls state={w.extras.surface} />
  if (w.extras.litter) return <LitterControls w={w} />
  if (w.app.id === 'bcer') return <WellControls w={w} />
  if (w.extras.crime)
    return (
      <>
        <FieldGroup.Section title="Property crime">
          <DensityToggle id="crime-heat" label="Report density heatmap" enabled={heat} toggle={w.extras.crime.toggle} />
          <FieldGroup.SectionFooter>
            <Text>{w.note || 'Historical incidents only.'}</Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
        {w.extras.categories ? (
          <CategoryFilter
            id="crime"
            title="Incident category"
            state={w.extras.categories}
            footer={w.results.length.toLocaleString() + ' reports match.'}
          />
        ) : null}
      </>
    )
  if (w.app.id === 'air') return <AirControls w={w} />
  if (w.extras.food) return <FoodTimelineControls w={w} />
  if (w.extras.transit) return <TransitFilters transit={w.extras.transit} />
  if (network)
    return (
      <>
        <FieldGroup.Section title={networkLabels.coverage}>
          {overlay ? (
            coverageSwatches.map(({ label: tech, color, symbol }) => {
              const source = overlay.technologies.find((item) => item.tech === tech)
              if (!source) return null
              const { year } = source
              return (
                <ListItem
                  key={tech}
                  testID={'coverage-' + tech}
                  leading={<Swatch color={color} symbol={symbol} />}
                  trailing={checked(!overlay.hiddenTech.includes(tech))}
                  onPress={() => network.toggleTechnology(tech)}
                >
                  {tech + (year ? ' · ' + year : '')}
                </ListItem>
              )
            })
          ) : network.failed ? (
            <ListItem onPress={network.retry}>Coverage unavailable · Retry</ListItem>
          ) : (
            <Text>Loading reported coverage…</Text>
          )}
          <FieldGroup.SectionFooter>
            <Text>
              The CRTC snapshot combines carriers. ISED filters affect cell sites only. Actual service varies.
            </Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
        <CarrierControls state={network.carriers} />
        {w.layers.length ? (
          <FieldGroup.Section title={networkLabels.sites}>
            {network.siteChoices.map(({ key, label, options }) => (
              <OptionalMenu
                key={key}
                testID={'network-' + key}
                title={label}
                placeholder={label + ' · All'}
                options={options.map((o) => ({ ...o, label: label + ' · ' + o.label }))}
                value={network.siteFilter[key]}
                onChange={(value) => network.setSiteFilter((old) => ({ ...old, [key]: value }))}
              />
            ))}
            {siteSwatches.map(({ id, label, color, symbol }) => (
              <ListItem
                key={id}
                leading={<Swatch color={color} symbol={symbol} />}
                trailing={checked(!network.hiddenOperators.includes(id))}
                onPress={() => network.toggleOperator(id)}
              >
                {network.hiddenOperators.includes(id)
                  ? label
                  : label + ' · ' + (w.siteCounts?.get(id) ?? 0).toLocaleString()}
              </ListItem>
            ))}
            {network.hiddenOperators.length || Object.values(network.siteFilter).some(Boolean) ? (
              <ListItem onPress={network.resetSites}>Reset site filters</ListItem>
            ) : null}
            <FieldGroup.SectionFooter>
              <Text>
                {w.results.length.toLocaleString() +
                  ' matching sites. Each operator at a shared site adds a wedge. Contains information licensed under the Open Government Licence – Canada (ISED).'}
              </Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
        ) : (
          <FieldGroup.Section>
            <ListItem onPress={w.retry}>Retry cell sites</ListItem>
          </FieldGroup.Section>
        )}
      </>
    )
  if (!explorer) return null
  const { range, loads } = explorer
  return (
    <>
      <FieldGroup.Section title="Explorer">
        <DensityToggle
          id="explorer-heatmap"
          enabled={heat}
          toggle={explorer.toggleHeat}
          label="Point density heatmap"
        />
        <ListItem onPress={() => showDates(!dates)} trailing={checked(dates)}>
          {range.from || range.to ? (range.from || 'Start') + ' – ' + (range.to || 'Today') : 'Filter by date'}
        </ListItem>
      </FieldGroup.Section>
      {dates ? (
        <ReportDates
          range={range}
          setRange={explorer.setRange}
          hint="Matches food inspections, crime reports and wildlife accidents. Other layers stay visible."
        />
      ) : null}
      <FieldGroup.Section title="Additional online layers">
        {explorerOptions.map(({ id, label, color, source, geometryType }) => {
          const load = loads[id]
          const visible = !!load?.places && !w.hidden.includes(label)
          const supporting = load?.error || (load && !load.places ? 'Loading… Tap to cancel.' : load?.note || source)
          return (
            <ListItem
              key={id}
              testID={'explorer-layer-' + id}
              leading={<Swatch color={color} symbol={geometryType === 'polygon' ? 'area' : geometryType} />}
              trailing={checked(visible)}
              supportingText={<Supporting>{supporting}</Supporting>}
              onPress={() => {
                if (load?.places) w.toggleLayer(label)
                else {
                  if (w.hidden.includes(label)) w.toggleLayer(label)
                  explorer.request(id)
                }
              }}
            >
              {label}
            </ListItem>
          )
        })}
        <FieldGroup.SectionFooter>
          <Text>Loads on selection. Downloads include only the five starting layers.</Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
    </>
  )
}
