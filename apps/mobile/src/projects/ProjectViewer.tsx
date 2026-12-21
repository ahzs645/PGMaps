import { FieldGroup, Host, ListItem, RNHostView, Switch, Text, Slider } from '@expo/ui'
import { Form } from '../components/native/Form'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AccessibilityInfo, Modal, View, useWindowDimensions } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { LinkedAtlas } from './LinkedAtlas'
import { prepareAtlas, type AtlasData } from '@pgmaps/atlas/model'
import { flightDestinations, normalizeGlobeMap } from '@/lib/mapApps/projectMaps'
import { controls, defaults, flightColors, labelModes, modes } from '@/lib/mapApps/flightStyle'
import { accents } from '@/lib/mapApps/controls'
import { Menu } from '../tools/controls'
import { useTheme } from '../components/theme'
import { Sheet } from '../components/native/Sheet'
import { SegmentedPicker } from '../components/native/SegmentedPicker'
import { FlightGlobe } from './FlightGlobe'
import { ProjectComparison, type Comparison } from './ProjectComparison'
import type { ProjectDisplay } from './sources'

type Globe = Extract<ProjectDisplay, { kind: 'globe' }>
const colors = ['Default', ...accents.map((a) => a.label)]
type Changes = { filters: Record<string, string>; hidden?: string[] }
type OnChange = (changes: Changes) => void
function GlobeView({ display, changed }: { display: Globe; changed: OnChange }) {
  const { width, height } = useWindowDimensions()
  const { dark, tint } = useTheme()
  const palette = ['', ...accents.map((a) => a[dark ? 'dark' : 'light'])]
  const { airports } = display.config
  const [hub, from] = useState(airports.find((a) => a.code === display.hub) ?? airports[0])
  const [selected, to] = useState(display.destination ?? '')
  const [spin, rotate] = useState(false)
  const [playing, play] = useState(false)
  const [mode, animate] = useState(0)
  const [labels, label] = useState(0)
  const [style, adjust] = useState(defaults)
  const [routesOn, showRoutes] = useState(display.routes)
  const [airportsOn, showAirports] = useState(display.airports)
  const [flat, flatten] = useState(false)
  const [land, landTint] = useState(0)
  const [line, lineTint] = useState(0)
  const [expanded, expand] = useState(false)
  useEffect(() => {
    let mounted = true
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      if (mounted) play(!v)
    })
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => {
      if (v) {
        play(false)
        rotate(false)
      }
    })
    return () => {
      mounted = false
      sub.remove()
    }
  }, [])
  const destinations = flightDestinations(airports, hub)
  const chosen = destinations.find((a) => a.code === selected)
  const routes = chosen ? [chosen] : destinations
  useEffect(() => {
    changed({
      filters: { hub: hub.code, destination: selected },
      hidden: [...(routesOn ? [] : ['routes']), ...(airportsOn ? [] : ['airports'])],
    })
  }, [changed, hub.code, selected, routesOn, airportsOn])
  const landscape = width > height
  const color = flightColors(dark)
  const surface = {
    hub,
    routes,
    selected: chosen?.code ?? '',
    flat,
    spin,
    playing,
    mode: modes[mode],
    labels: labelModes[labels],
    style,
    onZoom: (scale: number) => adjust((s) => (s.scale === scale ? s : { ...s, scale })),
    showRoutes: routesOn,
    showAirports: airportsOn,
    routeColor: palette[line] || color.routeColor,
    landColor: palette[land] || tint,
  }
  return (
    <View style={{ flex: 1, flexDirection: landscape ? 'row' : 'column' }}>
      <View style={landscape ? { width: '50%' } : { height: Math.min(width, height * 0.44) }}>
        <FlightGlobe key={hub.code + selected} {...surface} />
      </View>
      <Host seedColor={tint} style={{ flex: 1 }}>
        <Form>
          <FieldGroup.Section>
            <Text>
              {hub.city +
                ' → ' +
                (chosen
                  ? chosen.city + ' · ' + Math.round(chosen.distance).toLocaleString() + ' km'
                  : routes.length + ' destinations')}
            </Text>
            <Menu
              title="Departure airport"
              options={airports.map((a) => 'From · ' + a.city + ' (' + a.code + ')')}
              value={airports.indexOf(hub)}
              onChange={(i) => {
                from(airports[i])
                to('')
              }}
            />
            <Menu
              title="Destination"
              options={['All destinations', ...destinations.map((a) => 'To · ' + a.city + ' (' + a.code + ')')]}
              value={chosen ? destinations.indexOf(chosen) + 1 : 0}
              onChange={(i) => to(destinations[i - 1]?.code ?? '')}
            />
            <SegmentedPicker<'globe' | 'flat'>
              label="Projection"
              options={[
                { label: 'Globe', value: 'globe' },
                { label: 'Flat map', value: 'flat' },
              ]}
              value={flat ? 'flat' : 'globe'}
              onChange={(next) => flatten(next === 'flat')}
            />
            {mode !== 2 && routesOn ? <Switch label="Animate routes" value={playing} onValueChange={play} /> : null}
            {!flat ? <Switch label="Auto-rotate" value={spin} onValueChange={rotate} /> : null}
            <FieldGroup.SectionFooter>
              <Text>
                {(flat ? 'Drag to pan. ' : 'Drag to rotate. ') +
                  'Pinch to zoom. ' +
                  'Distances follow great circles. Land · Natural Earth via World Atlas.'}
              </Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
          <FieldGroup.Section title="Appearance">
            <Menu
              title="Route animation"
              options={modes.map((m) => 'Animation · ' + m)}
              value={mode}
              onChange={animate}
            />
            <Menu title="Labels" options={labelModes.map((m) => 'Labels · ' + m)} value={labels} onChange={label} />
            <Switch label="Routes" value={routesOn} onValueChange={showRoutes} />
            <Switch label="Airports" value={airportsOn} onValueChange={showAirports} />
            <ListItem onPress={() => expand(!expanded)}>
              {expanded ? 'Hide display settings' : 'Display settings'}
            </ListItem>
            {expanded ? (
              <>
                <Menu
                  title="Route colour"
                  options={colors.map((c) => 'Routes · ' + c)}
                  value={line}
                  onChange={lineTint}
                />
                <Menu title="Land colour" options={colors.map((c) => 'Land · ' + c)} value={land} onChange={landTint} />
                {controls
                  .filter(([k]) => k !== 'mapSamples' && (k !== 'speed' || mode !== 2) && (k !== 'trail' || mode === 0))
                  .flatMap(([k, title, min, max, step]) => [
                    <Text key={k + '-label'}>{title + ' · ' + style[k]}</Text>,
                    <Slider
                      key={k}
                      value={style[k]}
                      min={min}
                      max={max}
                      step={step}
                      onValueChange={(n) => adjust((prev) => ({ ...prev, [k]: Number(n.toFixed(3)) }))}
                    />,
                  ])}
              </>
            ) : null}
          </FieldGroup.Section>
        </Form>
      </Host>
    </View>
  )
}

function FourMaps({ data, slug, changed }: { data: AtlasData; slug?: string; changed: OnChange }) {
  const model = useMemo(() => {
    try {
      return prepareAtlas(data)
    } catch {
      return undefined
    }
  }, [data])
  return model ? (
    <LinkedAtlas
      model={model}
      slug={slug}
      onChange={(ids) => changed({ filters: { datasets: ids.join(','), indicator: '', compare: '' } })}
    />
  ) : (
    <Host>
      <Text>Atlas data is unavailable. Reopen the project to refresh it.</Text>
    </Host>
  )
}

function Viewer({
  display,
  close,
  slug,
}: {
  display: ProjectDisplay | Comparison
  slug?: string
  close: (edits?: Changes) => void
}) {
  const { tableSurface } = useTheme()
  // Only repaint the underlying guide when returning from the comparison.
  const draft = useRef<Changes | undefined>(undefined)
  const changed = useMemo(
    () => (value: Changes) => {
      draft.current = value
    },
    [],
  )
  const dismiss = () => close(draft.current)
  const [revision, reset] = useState(0)
  const [size, measure] = useState({ width: 0, height: 0 })
  const title = display.kind === 'comparison' ? 'Compare' : display.kind === 'globe' ? 'Flight paths' : 'Linked maps'
  return (
    <Modal animationType="slide" presentationStyle="fullScreen" onRequestClose={dismiss}>
      <SafeAreaProvider style={{ backgroundColor: tableSurface }}>
        <Sheet
          visible
          fullScreen
          ownsScroll
          title={title}
          onClose={dismiss}
          action={{
            label: 'Reset',
            onPress: () => {
              draft.current = undefined
              reset((n) => n + 1)
            },
          }}
        >
          <RNHostView
            onLayout={({
              nativeEvent: {
                layout: { width, height },
              },
            }) => measure({ width, height })}
          >
            <View collapsable={false} style={size}>
              {!size.width || !size.height ? null : display.kind === 'comparison' ? (
                <ProjectComparison key={revision} display={display} />
              ) : display.kind === 'atlas' ? (
                <FourMaps key={revision} data={display.data} slug={slug} changed={changed} />
              ) : (
                <GlobeView changed={changed} key={revision} display={display} />
              )}
            </View>
          </RNHostView>
        </Sheet>
      </SafeAreaProvider>
    </Modal>
  )
}
export function ProjectViewer({
  display,
  slug,
  initiallyOpen = false,
  onDismiss,
}: {
  display: ProjectDisplay | Comparison
  slug?: string
  initiallyOpen?: boolean
  onDismiss?: (edits?: Changes) => void
}) {
  const [open, show] = useState(initiallyOpen)
  if (display.kind === 'globe' && !normalizeGlobeMap(display.config)) return null
  return (
    <FieldGroup.Section>
      <ListItem testID={'project-' + display.kind} onPress={() => show(true)}>
        {display.kind === 'comparison'
          ? (display.label ?? 'Compare maps')
          : display.kind === 'globe'
            ? 'Explore 3D globe'
            : 'Compare four maps'}
      </ListItem>
      {open ? (
        <RNHostView matchContents={{ vertical: true }}>
          <View>
            <Viewer
              display={display}
              slug={slug}
              close={(edits) => {
                show(false)
                onDismiss?.(edits)
              }}
            />
          </View>
        </RNHostView>
      ) : null}
    </FieldGroup.Section>
  )
}
