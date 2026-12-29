// Host surfaces that OpenPeach cannot draw. Keep Field's own screen, actions
// and state, and observe what the native parent sends to the Expo DOM view.
import { createElement } from 'react'
import { Pressable, Text, View } from 'react-native'
export const SafeAreaProvider = View
export const SafeAreaView = View
export const Host = View
export const Progress = View
export const RNHostView = View
export const Glass = View
export const MapEntry = View
export const FieldGroup = { Section: View }
export const haptic = { press() {} }
export const SymbolView = ({ size }) => <View style={{ width: size, height: size }} />
export const useTheme = () => ({ label: '#123', tableSurface: '#fff', tint: '#1877c0', onTint: '#fff' })
export const usePreview = () => false
export const useSheetSearch = () => ({ set() {} })
export function Sheet({ visible, children, search }) {
  globalThis.gallerySearch = search
  return visible ? children : null
}
export function ListItem({ testID, children, onPress }) {
  return (
    <Pressable testID={testID ?? children} onPress={onPress}>
      <Text>{children}</Text>
    </Pressable>
  )
}
export function Switch({ label, value, onValueChange }) {
  return (
    <Pressable testID={label} onPress={() => onValueChange(!value)}>
      <Text>{label}</Text>
    </Pressable>
  )
}
export default function TerrainDOM(props) {
  globalThis.terrainProps = props
  return createElement(View, { testID: 'terrain', style: { flex: 1 } })
}
export { Text }
