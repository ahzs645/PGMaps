import type { ReactNode } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

export const colours = {
  ink: '#1b1d21',
  muted: '#5d636d',
  line: '#d6d9de',
  surface: '#ffffff',
  page: '#f4f5f7',
  accent: '#1f5fbf',
  danger: '#b3261e',
}

export function Button(props: {
  label: string
  onPress(): void
  kind?: 'primary' | 'plain' | 'danger'
  disabled?: boolean
  testID?: string
}) {
  const kind = props.kind ?? 'plain'
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!props.disabled }}
      testID={props.testID}
      disabled={props.disabled}
      onPress={props.onPress}
      style={({ pressed }) => [
        styles.button,
        kind === 'primary' && styles.primary,
        kind === 'danger' && styles.dangerButton,
        (pressed || props.disabled) && { opacity: props.disabled ? 0.4 : 0.7 },
      ]}
    >
      <Text style={[styles.buttonText, kind === 'primary' && styles.primaryText, kind === 'danger' && styles.dangerText]}>
        {props.label}
      </Text>
    </Pressable>
  )
}

export function Sheet(props: { visible: boolean; title: string; onClose(): void; children: ReactNode; footer?: ReactNode }) {
  return (
    <Modal visible={props.visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={props.onClose}>
      <SafeAreaView style={styles.sheet} edges={['top', 'bottom']}>
        <View style={styles.sheetHead}>
          <Text style={styles.sheetTitle} accessibilityRole="header">
            {props.title}
          </Text>
          <Button label="Close" onPress={props.onClose} />
        </View>
        <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
          {props.children}
        </ScrollView>
        {props.footer ? <View style={styles.sheetFoot}>{props.footer}</View> : null}
      </SafeAreaView>
    </Modal>
  )
}

export const styles = StyleSheet.create({
  button: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colours.line,
    backgroundColor: colours.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: { backgroundColor: colours.accent, borderColor: colours.accent },
  dangerButton: { borderColor: colours.danger },
  buttonText: { color: colours.ink, fontSize: 16, fontWeight: '600' },
  primaryText: { color: '#ffffff' },
  dangerText: { color: colours.danger },
  sheet: { flex: 1, backgroundColor: colours.page },
  sheetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colours.line,
  },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: colours.ink, flexShrink: 1 },
  sheetBody: { padding: 16, gap: 12 },
  sheetFoot: { padding: 16, gap: 8, borderTopWidth: 1, borderTopColor: colours.line, backgroundColor: colours.surface },
  label: { fontSize: 13, fontWeight: '700', color: colours.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  body: { fontSize: 15, color: colours.ink, lineHeight: 21 },
  muted: { fontSize: 14, color: colours.muted, lineHeight: 20 },
  card: { backgroundColor: colours.surface, borderRadius: 10, padding: 12, gap: 6, borderWidth: 1, borderColor: colours.line },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' },
  chip: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colours.line,
    backgroundColor: colours.surface,
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colours.ink, borderColor: colours.ink },
  chipText: { fontSize: 14, color: colours.ink, fontWeight: '600' },
  chipTextOn: { color: '#ffffff' },
  input: {
    minHeight: 110,
    borderWidth: 1,
    borderColor: colours.line,
    borderRadius: 8,
    padding: 10,
    fontSize: 16,
    backgroundColor: colours.surface,
    color: colours.ink,
    textAlignVertical: 'top',
  },
})

export function Chip(props: { label: string; on: boolean; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected: props.on }}
      onPress={props.onPress}
      style={[styles.chip, props.on && styles.chipOn]}
    >
      <Text style={[styles.chipText, props.on && styles.chipTextOn]}>{props.label}</Text>
    </Pressable>
  )
}
