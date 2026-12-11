import { useEffect, useRef, useState, type ElementRef, type ReactNode } from 'react'
import { Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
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

/**
 * How much of the screen's foot the iOS keyboard covers, in points, or 0. Android resizes the window
 * itself, so it stays 0 there.
 */
/** Points kept above a field scrolled into view, for the label over it. */
const FIELD_LABEL_ROOM = 44

function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0)
  useEffect(() => {
    if (Platform.OS !== 'ios') return
    const show = Keyboard.addListener('keyboardWillShow', (event) => setHeight(event.endCoordinates.height))
    const hide = Keyboard.addListener('keyboardWillHide', () => setHeight(0))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  return height
}

export function Sheet(props: { visible: boolean; title: string; onClose(): void; children: ReactNode; footer?: ReactNode }) {
  // iOS lays the keyboard over the sheet: the note field and the footer's Save button sat behind it
  // while typing. The sheet's foot is padded by the keyboard's own height (a page sheet ends at the
  // screen's foot; KeyboardAvoidingView measured from the sheet's top and came up about 60 points
  // short), and the field being typed in is scrolled into what is left to see.
  const keyboard = useKeyboardHeight()
  const scroll = useRef<ElementRef<typeof ScrollView>>(null)
  useEffect(() => {
    if (!keyboard) return
    // Read the field once the sheet has been laid out above the keyboard: the keyboard's notice
    // arrives before the field reports its focus.
    const timer = setTimeout(() => {
      const focused = TextInput.State.currentlyFocusedInput()
      const inner = scroll.current?.getInnerViewRef()
      // Its own place in the sheet's content, so the field (and its label above it) comes to the top
      // of what is left to see, whatever the footer's height.
      if (focused && inner)
        focused.measureLayout(
          inner,
          (_x, y) => scroll.current?.scrollTo({ y: Math.max(0, y - FIELD_LABEL_ROOM), animated: true }),
          () => {},
        )
    }, 150)
    return () => clearTimeout(timer)
  }, [keyboard])
  return (
    <Modal visible={props.visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={props.onClose}>
      <SafeAreaView
        style={[styles.sheet, keyboard ? { paddingBottom: keyboard } : null]}
        edges={keyboard ? ['top'] : ['top', 'bottom']}
      >
        <View style={styles.sheetHead}>
          <Text style={styles.sheetTitle} accessibilityRole="header">
            {props.title}
          </Text>
          <Button label="Close" onPress={props.onClose} />
        </View>
        <ScrollView
          ref={scroll}
          contentContainerStyle={styles.sheetBody}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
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
