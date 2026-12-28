// Restrict stand-ins to the missing host view and native APIs. Keep MapLibre's
// published JS (GeoJSONSource, Layer, style conversion, filters) in the bundle.
const RN = globalThis.openPeachRN
import { createElement } from 'react'
import normalize from '@react-native/normalize-colors'
export const {
  View,
  Platform,
  StyleSheet,
  Image,
  Text,
  Alert,
  useWindowDimensions,
  Pressable,
  findNodeHandle,
  PermissionsAndroid,
  NativeModules,
  UIManager,
  Easing,
  Linking,
} = RN
export const Animated = {
  ...RN.Animated,
  ValueXY: class extends RN.Animated.Value {},
  createAnimatedComponent: (v) => v,
}
export function processColor(css) {
  const rgba = normalize(css)
  if (rgba == null) throw Error('Unexpected native color ' + css)
  return ((rgba << 24) | (rgba >>> 8)) >>> 0
}
export const codegenNativeCommands = () => ({})
export const TurboModuleRegistry = {
  getEnforcing(name) {
    if (!name.startsWith('MLRN')) throw Error('Unsupported native module ' + name)
    return new Proxy(
      {},
      {
        get(_, method) {
          throw Error('No native implementation for ' + name + '.' + String(method))
        },
      },
    )
  },
}
export const codegenNativeComponent = (name) => (props) => {
  if (name !== 'MLRNGeoJSONSource' && name !== 'MLRNLayer') throw Error('Unexpected host view ' + name)
  globalThis.probe.set(props.id, { name, ...props })
  return createElement(RN.View, { testID: props.id }, props.children)
}
