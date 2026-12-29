import { FieldGroup, ListItem, RNHostView, Text } from '@expo/ui'
import { Asset } from 'expo-asset'
import { File } from 'expo-file-system'
import * as Location from 'expo-location'
import { useState, type ComponentProps, type ReactNode } from 'react'
import { Linking, View, Vibration, type GestureResponderEvent } from 'react-native'
import Svg, { Path, Circle } from 'react-native-svg'
import terrain from '@/lib/library/bc-relief.zip'
import { HikeTools, type MapProps } from '@/lib/library/hooks/HikeTools'
import { useRouteMap } from '@/lib/library/hooks/useRouteMap'
import type { TripDevice, TripProps } from '@/lib/library/hooks/useHikeTrip'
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
          altitude: c.altitude ?? undefined,
        }),
      () => error('GPS unavailable. Check location settings.'),
    )
    return () => sub.remove()
  },
  warn: () => {
    haptic.warn()
    Vibration.vibrate(400)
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
export function FieldHikeTools(props: TripProps) {
  return <HikeTools {...props} ui={ui} device={device} />
}
