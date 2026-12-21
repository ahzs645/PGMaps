import { useContext, useLayoutEffect, useRef, type ComponentRef } from 'react'
import { PageActive } from './FullScreen'
import { Button, HStack, Image, TextField } from '@expo/ui/swift-ui'
import {
  accessibilityLabel,
  autocorrectionDisabled,
  background,
  buttonStyle,
  labelStyle,
  controlSize,
  font,
  foregroundStyle,
  frame,
  padding,
  shapes,
  textFieldStyle,
} from '@expo/ui/swift-ui/modifiers'
import { PlatformColor } from 'react-native'
import { filterControlHeight } from '../theme'
import type { FilterSearchProps } from './FilterSearch.types'

/** Shared search field for tables and pushed pages. */
export function FilterSearch({ value, prompt, onChange, testID, hasText, regular, autoFocus }: FilterSearchProps) {
  // The library stays mounted offscreen. SwiftUI otherwise restores the
  // last text field's focus (and the keyboard) when switching back.
  const input = useRef<ComponentRef<typeof TextField>>(null)
  const focused = useRef(false)
  const active = useContext(PageActive)
  useLayoutEffect(() => {
    // A concurrent native pop may have already removed the input.
    if (!active && focused.current) void input.current?.blur().catch(() => {})
  }, [active])
  return (
    <HStack
      spacing={6}
      modifiers={[
        controlSize('regular'),
        padding({ horizontal: 11 }),
        background(PlatformColor('tertiarySystemFill'), shapes.capsule()),
      ]}
    >
      <Image systemName="magnifyingglass" size={regular ? 17 : 13} modifiers={[foregroundStyle('secondary')]} />
      <TextField
        ref={input}
        autoFocus={autoFocus}
        onFocusChange={(value) => {
          focused.current = value
        }}
        testID={testID}
        text={value}
        placeholder={prompt}
        onTextChange={onChange}
        modifiers={[
          textFieldStyle('plain'),
          frame({ minHeight: regular ? 44 : filterControlHeight }),
          autocorrectionDisabled(),
          font({ textStyle: regular ? 'body' : 'footnote' }),
          accessibilityLabel(prompt),
        ]}
      />
      {hasText ? (
        <Button
          label="Clear search"
          systemImage="xmark.circle.fill"
          modifiers={[
            buttonStyle('plain'),
            labelStyle('iconOnly'),
            foregroundStyle('secondary'),
            accessibilityLabel('Clear search'),
          ]}
          onPress={() => {
            value.set('')
            onChange('')
          }}
        />
      ) : null}
    </HStack>
  )
}
