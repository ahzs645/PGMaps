import { useLayoutEffect, useRef, useState } from 'react'
import { BareRow } from './BareRow'
import { FilterSearch } from './FilterSearch'
import { SidePanel } from './SidePanel'
import { usePreview } from '../../dev/usePreview'
import {
  VStack,
  ProgressView,
  Text,
  HStack,
  BottomSheet,
  Button,
  Form,
  Group,
  Host,
  NavigationStack,
  Menu,
  Toolbar,
  ToolbarItem,
} from '@expo/ui/swift-ui'
import {
  font,
  animation,
  Animation,
  controlSize,
  disabled,
  accessibilityLabel,
  labelStyle,
  interactiveDismissDisabled,
  navigationBarTitleDisplayMode,
  onGeometryChange,
  padding,
  fixedSize,
  lineLimit,
  minimumScaleFactor,
  multilineTextAlignment,
  navigationTitle,
  presentationBackground,
  type PresentationDetent,
  presentationBackgroundInteraction,
  presentationDetents,
  presentationDragIndicator,
  scrollDisabled,
  scrollDismissesKeyboard,
  buttonStyle,
  scrollEdgeEffectStyle,
  onScrollPhaseChange,
  searchable,
  listSectionSpacing,
  tint,
} from '@expo/ui/swift-ui/modifiers'
import { useReduceMotion } from '../useMapMotion'
import { MapDark, useTheme } from '../theme'
import { FormLeadContext, useFormLead } from './formLead'
import type { SheetProps } from './Sheet.types'

export { useNativeState as useSheetSearch } from '@expo/ui/swift-ui'
export const tableUsesSheet = true
export const supportsPeek = true
export type { SheetProps } from './Sheet.types'

/** What SwiftUI leaves for the title of a first section that has none, less the space every section keeps. */
const UNTITLED_GAP = -26

/**
 * iOS: a SwiftUI sheet holding a navigation stack, so the title, the close button and the
 * confirming action are the system's own bar, and the content is a `Form`. At half height the map
 * behind stays live, as the system's own map sheets leave theirs. SwiftUI moves the form clear of
 * the keyboard itself.
 */
export function Sheet(next: SheetProps) {
  // Keep the last content, title and detent until SwiftUI finishes sliding the sheet out. Its owner has
  // usually let go of them by then, and an empty form under another title would show on the way down.
  const last = useRef<SheetProps | null>(null)
  const [retained, retain] = useState(false)
  useLayoutEffect(() => {
    if (!next.visible) return
    last.current = next.sideWidth || next.page || next.fullScreen ? null : next
    // Leave the presenter mounted through the closing animation. A closed
    // form should never build its list of native rows on map and tab changes.
    retain(!next.page && !next.sideWidth && !next.fullScreen)
  }, [next])
  const props = !next.visible && retained && last.current ? last.current : next
  const theme = useTheme()
  const preview = usePreview()
  const reduced = useReduceMotion()
  const { lead, untitled } = useFormLead()
  if (!next.visible && !retained) return null
  // Keep project text readable over saturated choropleths in both appearances.
  // Every other sheet keeps the system's own background: glass at rest, solid once it is pulled up.
  const surface = props.ownsScroll
    ? theme.surface
    : props.reader
      ? ({ type: 'material', material: 'thick' } as const)
      : undefined
  const resting = props.compactHeight ? { height: props.compactHeight } : 'medium'
  const selected: PresentationDetent =
    props.full || props.expanded ? 'large' : props.peek?.minimized ? { height: props.peek.stripHeight } : resting
  const search =
    props.ownsScroll && props.search ? (
      <HStack spacing={8} modifiers={[padding({ horizontal: 16, top: 4, bottom: 8 })]}>
        <FilterSearch {...props.search} regular />
        {props.searchAccessory}
      </HStack>
    ) : null
  const drawer = props.page || props.ownsScroll ? undefined : props.search
  const contentModifiers = [
    navigationTitle(props.title),
    navigationBarTitleDisplayMode('inline'),
    // A page in a tab, a side panel and a full screen take the app's accent as a sheet does.
    tint(theme.tint),
    ...(drawer
      ? [
          searchable(drawer.value, {
            placement: 'navigationBarDrawer',
            prompt: drawer.prompt,
            onChange: (text) => {
              drawer.onChange(text)
            },
          }),
        ]
      : []),
  ]
  const projectTitle = (
    <Text
      modifiers={[
        font({ size: 15, weight: 'semibold' }),
        multilineTextAlignment('center'),
        lineLimit(2),
        fixedSize({ horizontal: false, vertical: true }),
        minimumScaleFactor(0.85),
      ]}
    >
      {props.title}
    </Text>
  )
  const searchRow = props.page && !props.onSearch ? props.search : undefined
  const body =
    props.ownsScroll || props.reader === 'story' ? (
      <VStack spacing={0} modifiers={contentModifiers}>
        {search}
        {props.children}
      </VStack>
    ) : (
      <Form
        modifiers={[
          ...contentModifiers,
          scrollDismissesKeyboard('interactively'),
          listSectionSpacing(10),
          ...(props.holdPosition !== undefined ? [scrollDisabled(props.holdPosition)] : []),
          ...(props.onPageScroll
            ? [
                onScrollPhaseChange((phase) => {
                  if (phase === 'interacting') props.onPageScroll?.()
                }),
              ]
            : []),
          // Use the system fade beneath the navigation bar on every scrolling form.
          scrollEdgeEffectStyle('soft', 'top'),
          ...(searchRow ? [padding({ top: -36 })] : []),
          // Under the system's search drawer the first section already sits close.
          ...(untitled && !searchRow && !drawer ? [padding({ top: UNTITLED_GAP })] : []),
        ]}
      >
        {/* SwiftUI can hide the search drawer after a pop. Keep search in
              the first row so the user can start typing without a pull-down. */}
        {searchRow ? (
          <BareRow>
            <FilterSearch {...searchRow} regular />
          </BareRow>
        ) : null}
        <FormLeadContext.Provider value={lead}>{props.children}</FormLeadContext.Provider>
      </Form>
    )
  const toolbar = (
    <Toolbar>
      {props.onSearch ? (
        <VStack
          spacing={0}
          modifiers={reduced ? [] : [animation(Animation.easeInOut({ duration: 0.24 }), !!props.search)]}
        >
          {props.search ? (
            <HStack modifiers={[padding({ horizontal: 16, top: 6, bottom: 6 })]}>
              <FilterSearch {...props.search} regular autoFocus />
            </HStack>
          ) : null}
          {body}
        </VStack>
      ) : (
        body
      )}
      <Toolbar.Content>
        {props.titleContent ? (
          <ToolbarItem placement="principal">
            {/* Keep the title and its nested layer sheet in one toolbar item. */}
            <HStack spacing={0}>{props.titleContent}</HStack>
          </ToolbarItem>
        ) : preview ? (
          <ToolbarItem placement="principal">
            <VStack spacing={0}>
              <Text modifiers={[font({ weight: 'semibold', size: 16 })]}>{props.title}</Text>
              <HStack spacing={4}>
                <ProgressView modifiers={[controlSize('mini')]} />
                <Text modifiers={[font({ size: 11 })]}>Updating preview</Text>
              </HStack>
            </VStack>
          </ToolbarItem>
        ) : props.peek?.minimized ? (
          <ToolbarItem placement="principal">
            <Button
              testID="expand-project"
              onPress={() => props.onExpand?.(false)}
              modifiers={[buttonStyle('plain'), accessibilityLabel('Expand ' + props.title)]}
            >
              {projectTitle}
            </Button>
          </ToolbarItem>
        ) : props.reader ? (
          <ToolbarItem placement="principal">{projectTitle}</ToolbarItem>
        ) : null}
        {!props.page ? (
          <ToolbarItem placement="cancellationAction">
            <Button role="close" onPress={props.onClose} />
          </ToolbarItem>
        ) : null}
        {props.onSearch ? (
          <ToolbarItem placement="topBarLeading">
            <Button
              label={props.search ? 'Close search' : 'Search maps'}
              systemImage={props.search ? 'xmark' : 'magnifyingglass'}
              modifiers={[labelStyle('iconOnly'), accessibilityLabel(props.search ? 'Close search' : 'Search maps')]}
              onPress={props.onSearch}
            />
          </ToolbarItem>
        ) : null}
        {props.addAction ? (
          <ToolbarItem placement="topBarTrailing">
            <Button
              label={props.addAction.label}
              systemImage="plus"
              modifiers={[labelStyle('iconOnly'), accessibilityLabel(props.addAction.label)]}
              onPress={props.addAction.onPress}
            />
          </ToolbarItem>
        ) : null}
        {props.reader && props.onShare ? (
          <ToolbarItem placement="topBarTrailing">
            <Button
              label="Share project"
              systemImage="square.and.arrow.up"
              modifiers={[labelStyle('iconOnly'), accessibilityLabel('Share project')]}
              onPress={props.onShare}
            />
          </ToolbarItem>
        ) : props.menu ? (
          <ToolbarItem placement="topBarTrailing">
            <Menu
              label={props.menu.label}
              systemImage="ellipsis"
              modifiers={[labelStyle('iconOnly'), accessibilityLabel(props.menu.label)]}
            >
              {props.menu.items.map((item) => (
                <Button
                  key={item.label}
                  label={item.label}
                  onPress={item.onPress}
                  modifiers={[disabled(!!item.disabled)]}
                />
              ))}
            </Menu>
          </ToolbarItem>
        ) : props.action ? (
          <ToolbarItem placement="confirmationAction">
            <Button
              label={props.action.label}
              onPress={props.action.onPress}
              modifiers={[disabled(!!props.action.disabled)]}
            />
          </ToolbarItem>
        ) : null}
      </Toolbar.Content>
    </Toolbar>
  )
  // Tab pages share their parent's native stack. Sheets and side panels own theirs.
  if (props.visible && props.page) return toolbar
  const content = (
    <MapDark value={undefined}>
      <NavigationStack>{toolbar}</NavigationStack>
    </MapDark>
  )
  const tinted = <Group modifiers={[tint(theme.tint)]}>{content}</Group>
  if (props.visible && props.fullScreen) return <Host style={{ flex: 1 }}>{tinted}</Host>
  if (props.visible && props.sideWidth)
    return (
      <SidePanel width={props.sideWidth}>
        <Host style={{ flex: 1 }}>{tinted}</Host>
      </SidePanel>
    )
  const sheet = (
    <BottomSheet
      isPresented={next.visible}
      onDismiss={() => {
        last.current = null
        retain(false)
        next.onDismiss?.()
      }}
      onIsPresentedChange={(presented) => {
        if (!presented && next.visible) next.onClose()
      }}
    >
      <Group
        modifiers={[
          // Selecting a row in an expanded table should reveal the feature above its detail sheet.
          presentationDetents(
            props.full || props.holdPosition
              ? [selected]
              : props.peek
                ? [{ height: props.peek.stripHeight }, 'medium', 'large']
                : [resting, 'large'],
            {
              selection: selected,
              onSelectionChange:
                props.peek || props.onExpand
                  ? (detent) => {
                      if (props.peek && typeof detent === 'object') {
                        if ('height' in detent && detent.height === props.peek.stripHeight) props.peek.onChange()
                      } else props.onExpand?.(detent === 'large')
                    }
                  : undefined,
            },
          ),
          ...(next.visible && next.onRest ? [onGeometryChange(({ y }) => next.onRest?.(y))] : []),
          presentationDragIndicator('visible'),
          ...(surface ? [presentationBackground(surface)] : []),
          presentationBackgroundInteraction(
            props.full || (props.holdPosition && props.expanded)
              ? 'automatic'
              : { type: 'enabledUpThrough', detent: resting },
          ),
          interactiveDismissDisabled(!!props.locked || !!props.holdPosition),
          // Pickers, links and the confirming action take the app's accent, as its map controls do.
          tint(theme.tint),
        ]}
      >
        {content}
      </Group>
    </BottomSheet>
  )
  return next.nested ? (
    sheet
  ) : (
    <Host style={{ position: 'absolute' }} pointerEvents="none">
      {sheet}
    </Host>
  )
}
