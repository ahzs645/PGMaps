import { FieldGroup, ListItem, RNHostView, Text } from '@expo/ui'
import { Asset } from 'expo-asset'
import { File } from 'expo-file-system'
import * as Location from 'expo-location'
import { useState, type ComponentProps, type ReactNode } from 'react'
import { Linking, View, Vibration, type GestureResponderEvent } from 'react-native'
import Svg, { Path, Circle, Text as SvgText } from 'react-native-svg'
import pack0 from '@/lib/library/bc-topo-0.zip'
import pack1 from '@/lib/library/bc-topo-1.zip'
import pack2 from '@/lib/library/bc-topo-2.zip'
import pack3 from '@/lib/library/bc-topo-3.zip'
import terrain from '@/lib/library/bc-relief.zip'
import { HikeTools, type MapProps } from '@/lib/library/hooks/HikeTools'
import { useRouteMap } from '@/lib/library/hooks/useRouteMap'
import type { TripDevice, TripProps } from '@/lib/library/hooks/useHikeTrip'
import type { useTracking } from '../location/Tracking'
import { recordingLimit } from '../field/survey'
import { itemLine } from '@/lib/library/stats'
import { startWalk } from '@/lib/routeTools/hikeNavigation'
import { validAltitude } from '../location/useLocation'
import { Input } from '../field/Fields'
import { haptic } from '../components/haptics'

const device: TripDevice = {
  watch: async (accept, error) => {
    if (!(await Location.requestForegroundPermissionsAsync()).granted) throw Error()
    const sub = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.High, distanceInterval: 2, timeInterval: 3000 },
      ({ timestamp, coords: c }) =>
        accept({
          at: timestamp,
          point: [c.longitude, c.latitude],
          accuracy: c.accuracy ?? Infinity,
          altitude: validAltitude(c.altitude, c.altitudeAccuracy) ?? undefined,
        }),
      () => error('GPS unavailable. Check location settings.'),
    )
    return () => sub.remove()
  },
  warn: () => {
    haptic.warn()
    Vibration.vibrate(400)
  },
  topo: async (part) => {
    const asset = await Asset.fromModule([pack0, pack1, pack2, pack3][part]).downloadAsync()
    if (!asset.localUri) throw Error('Detailed terrain unavailable.')
    return new File(asset.localUri).bytes()
  },
  terrain: async () => {
    const asset = await Asset.fromModule(terrain).downloadAsync()
    if (!asset.localUri) throw Error('Terrain map unavailable.')
    return new File(asset.localUri).bytes()
  },
}
export function RouteMap(props: MapProps) {
  const m = useRouteMap(props)
  const [size, resize] = useState(1)
  const xy = (e: GestureResponderEvent): [number, number] => [
    e.nativeEvent.locationX / size,
    e.nativeEvent.locationY / size,
  ]
  return (
    <>
      <RNHostView matchContents={{ vertical: true }}>
        <View
          style={{ width: '100%', aspectRatio: 1, backgroundColor: '#ecf1e8' }}
          onLayout={(e) => resize(e.nativeEvent.layout.width)}
          onStartShouldSetResponder={(e) => m.start(...xy(e))}
          onResponderMove={(e) => m.update(...xy(e))}
          onResponderRelease={(e) => m.update(...xy(e), true)}
          onResponderTerminationRequest={() => false}
          onResponderTerminate={m.cancel}
        >
          <Svg width="100%" height="100%" viewBox={m.viewBox} pointerEvents="none">
            {m.paths.map((v, i) => (
              <Path key={i} fill="none" {...v} />
            ))}
            {m.labels.map(({ x, y, z }, i) => (
              <SvgText
                key={'z' + i}
                x={x}
                y={y}
                textAnchor="middle"
                fill="#40331f"
                fontSize={2.2 / props.zoom}
                fontWeight="bold"
                stroke="#fffbe8"
                strokeWidth={0.12 / props.zoom}
              >
                {String(z)}
              </SvgText>
            ))}
            {m.dots.map((v, i) => (
              <Circle key={i} {...v} />
            ))}
          </Svg>
        </View>
      </RNHostView>
      <Text>{m.label}</Text>
    </>
  )
}
function Group({ title, children }: { title: string; children: ReactNode }) {
  return <FieldGroup.Section title={title}>{children}</FieldGroup.Section>
}
export const ui: ComponentProps<typeof HikeTools>['ui'] = {
  Group,
  Text: ({ children, warning }) => <Text>{(warning ? '⚠ ' : '') + children}</Text>,
  Action: ({ children, go, active }) => <ListItem onPress={go}>{(active ? '✓ ' : '') + children}</ListItem>,
  Field: ({ value, label, set }) => <Input key={label} initial={value} label={label} change={set} />,
  Map: RouteMap,
  link: (url) => void Linking.openURL(url),
}
export function FieldHikeTools({ tracking, ...props }: TripProps & { tracking: ReturnType<typeof useTracking> }) {
  const { session: s, busy, endpoint } = tracking
  const { item } = props
  const owner = s?.walk?.library
  const active =
    s && owner?.id === item.id && owner.hash === item.contentHash
      ? {
          walk: s.navigation ?? startWalk(),
          count: s.count,
          km: s.km,
          elapsed: s.elapsed,
          paused: !!s.stopped,
          issue: s.problem,
          busy,
          canResume: s.count < recordingLimit,
          pause: tracking.pause,
          resume: tracking.resume,
          discard: tracking.clear,
          save: (complete: boolean) => tracking.finishTrail(props, complete),
        }
      : undefined
  const reason = s
    ? 'Another track is open. Finish it in Measurements first.'
    : endpoint
      ? 'Disconnect the external receiver before recording with phone GPS.'
      : undefined
  const start = () => {
    const line = itemLine(item)
    if (line && !reason && !busy)
      tracking.start({
        kind: 'route',
        name: item.title,
        path: line.points,
        forks: [],
        library: { id: item.id, hash: item.contentHash },
      })
  }
  return (
    <HikeTools
      {...props}
      background={{ active, reason, start: reason || busy ? undefined : start }}
      ui={ui}
      device={device}
    />
  )
}
