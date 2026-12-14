import type { ReactNode } from 'react'
import type { TextStyle, ViewStyle } from 'react-native'
import { Platform, Text, View, Pressable } from './ui'
import { Icon, type IconName } from './icons'
export const colors = {
  base: '#0b1016',
  line: '#28303a',
  button: '#151c25',
  white: '#f4f7fc',
  muted: '#a3aebb',
  teal: '#55ebdc',
}
export const row: ViewStyle = { flexDirection: 'row', alignItems: 'center' }
export const buttonBox: ViewStyle = {
  ...row,
  backgroundColor: colors.button,
  borderRadius: 9,
  borderWidth: 1,
  borderColor: colors.line,
}
export const font: TextStyle = Platform.OS === 'web' ? { fontFamily: '"Inter Variable", system-ui, sans-serif' } : {}
export function Label({ children, style, lines = 1 }: { children: ReactNode; style?: TextStyle; lines?: number }) {
  return (
    <Text numberOfLines={lines} style={[font, { fontSize: 14, fontWeight: '500', color: colors.white }, style]}>
      {children}
    </Text>
  )
}
type ButtonProps = {
  action: () => void
  label: string
  icon?: IconName
  size?: number
  iconSize?: number
  color?: string
  children?: ReactNode
  style?: ViewStyle
  disabled?: boolean
  testID?: string
}
export function Button({
  action,
  label,
  icon,
  size = 38,
  iconSize = 18,
  color,
  children,
  style,
  disabled,
  testID,
}: ButtonProps) {
  const attrs = Platform.OS === 'web' ? { title: label } : {}
  return (
    <Pressable
      {...attrs}
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={action}
      disabled={disabled}
      testID={testID}
      hitSlop={Platform.OS !== 'web' ? Math.max(0, (44 - size) / 2) : 0}
      style={(s) => [
        row,
        { height: size, borderRadius: 8, justifyContent: 'center', opacity: disabled ? 0.36 : 1 },
        !children && { width: size },
        style,
        (s as { hovered?: boolean }).hovered &&
          !disabled && { backgroundColor: style?.backgroundColor === colors.teal ? '#86fff2' : '#ffffff18' },
        s.pressed && { backgroundColor: style?.backgroundColor === colors.teal ? '#43c9be' : '#ffffff2c' },
      ]}
    >
      {icon && <Icon name={icon} size={iconSize} color={color} />}
      {children}
    </Pressable>
  )
}
export function Pager({
  page,
  pages,
  onPage,
  mobile,
}: {
  page: number
  pages: number
  onPage: (n: number) => void
  mobile: boolean
}) {
  const size = mobile ? 42 : 34
  return (
    <View style={{ ...row, gap: 3 }}>
      <Button icon="left" label="Previous maps" size={size} action={() => onPage((page + pages - 1) % pages)} />
      <Label style={{ minWidth: 50, textAlign: 'center', fontVariant: ['tabular-nums'], fontSize: 14 }}>
        {page + 1} / {pages}
      </Label>
      <Button icon="right" label="Next maps" size={size} action={() => onPage((page + 1) % pages)} />
    </View>
  )
}
