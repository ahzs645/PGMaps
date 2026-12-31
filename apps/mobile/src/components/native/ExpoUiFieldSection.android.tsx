/**
 * `@expo/ui`'s Android `FieldGroup.Section` (58.2.0, `src/universal/FieldGroup/FieldSection.android.tsx`,
 * MIT), drawn so a row is never a card inside a card. Metro serves this file in its place on Android
 * (`metro.config.js`); iOS keeps SwiftUI's section.
 *
 * The original wraps every row that is not literally a `ListItem` in a Compose `ListItem` on the
 * section's colour. So a `BareRow`, which on iOS has no background, drew its cards inside a grey
 * card, and a component that renders `ListItem`s drew each as a second item inside the first. Here:
 * - a `ListItem` is the row, as in the original;
 * - a `BareRow` has no card, as on iOS (`inCard` keeps one);
 * - a platform control, or text, sits in the row's card, as in the original;
 * - an app component gets the row's card until a `ListItem` it renders claims the row
 *   (`ExpoUiListItem.android.tsx`), and then that item is the row.
 * A row that pads its content says so (`InsetRowContext`), so a `Picker` in it adds no padding.
 * Content beside a claiming `ListItem` is wrapped in `RowContent`, which then draws its own card.
 * Recheck this copy against the original when `@expo/ui` is upgraded.
 */
import * as Universal from '@expo/ui'
import { FieldGroup, ListItem, type FieldSectionProps, type ListItemProps } from '@expo/ui'
import * as Compose from '@expo/ui/jetpack-compose'
import { Column, ListItem as ComposeListItem, Text, useMaterialColors } from '@expo/ui/jetpack-compose'
import { background, clickable, clip, fillMaxWidth, padding, Shapes } from '@expo/ui/jetpack-compose/modifiers'
import {
  Children,
  Fragment,
  cloneElement,
  isValidElement,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'
import { BareRow } from './BareRow'
import type { BareRowProps } from './BareRow.types'
import { InsetRowContext, RowClaimedContext, SectionRowContext, type SectionRow } from './sectionRow'

type Position = 'only' | 'leading' | 'middle' | 'trailing'

function position(index: number, count: number): Position {
  if (count === 1) return 'only'
  if (index === 0) return 'leading'
  return index === count - 1 ? 'trailing' : 'middle'
}

// Material 3's connected list: fully rounded at the section's ends, slightly between rows.
function shape(at: Position) {
  const full = 20
  const small = 4
  const top = at === 'only' || at === 'leading' ? full : small
  const bottom = at === 'only' || at === 'trailing' ? full : small
  return Shapes.RoundedCorner({ topStart: top, topEnd: top, bottomStart: bottom, bottomEnd: bottom })
}

// Read at render: this module loads while `@expo/ui`'s index is still being evaluated.
let platformTypes: Set<unknown> | undefined
function isPlatformControl(type: unknown) {
  platformTypes ??= new Set([...Object.values(Universal), ...Object.values(Compose)])
  return typeof type === 'string' || platformTypes.has(type)
}

function slots(children: ReactNode) {
  let header: ReactNode
  let footer: ReactNode
  const rows: ReactNode[] = []
  const walk = (node: ReactNode) =>
    Children.forEach(node, (child) => {
      if (child == null || typeof child === 'boolean') return
      if (isValidElement(child) && child.type === Fragment)
        return walk((child.props as { children?: ReactNode }).children)
      if (isValidElement(child) && child.type === FieldGroup.SectionHeader)
        header = (child.props as { children?: ReactNode }).children
      else if (isValidElement(child) && child.type === FieldGroup.SectionFooter)
        footer = (child.props as { children?: ReactNode }).children
      else rows.push(child)
    })
  walk(children)
  return { header, footer, rows }
}

/** An app component's row: the row's card until a `ListItem` inside claims the row. */
function ComponentRow({ children, at, color }: { children: ReactNode; at: Position; color: string }) {
  const [claims, setClaims] = useState(0)
  const row = useMemo<SectionRow>(
    () => ({
      containerColor: color,
      claim: () => {
        setClaims((n) => n + 1)
        return () => setClaims((n) => n - 1)
      },
    }),
    [color],
  )
  // One element type either way, so the component is never remounted when its row is claimed.
  return (
    <Column
      verticalArrangement={{ spacedBy: 2 }}
      modifiers={[fillMaxWidth(), clip(shape(at)), ...(claims ? [] : [background(color), padding(16, 12, 16, 12)])]}
    >
      <SectionRowContext.Provider value={row}>
        <RowClaimedContext.Provider value={claims > 0}>
          <InsetRowContext.Provider value={!claims}>{children}</InsetRowContext.Provider>
        </RowClaimedContext.Provider>
      </SectionRowContext.Provider>
    </Column>
  )
}

export function FieldSection({ children, title, hidden, titleUppercase = false }: FieldSectionProps) {
  const colors = useMaterialColors()
  if (hidden) return null
  const { header, footer, rows } = slots(children)
  const headerNode =
    header ??
    (title ? (
      <Text
        color={colors.onSurfaceVariant}
        style={{ typography: 'titleMedium', letterSpacing: titleUppercase ? 0.5 : undefined }}
      >
        {titleUppercase ? title.toUpperCase() : title}
      </Text>
    ) : null)
  const color = colors.surfaceContainer
  return (
    // A row of this section is not a row of a section the form is inside.
    <SectionRowContext.Provider value={null}>
      <InsetRowContext.Provider value={false}>
        <RowClaimedContext.Provider value={false}>
          <Column verticalArrangement={{ spacedBy: 4 }} modifiers={[fillMaxWidth()]}>
            {headerNode ? <Column modifiers={[padding(16, 0, 16, 8)]}>{headerNode}</Column> : null}
            {rows.length ? (
              <Column verticalArrangement={{ spacedBy: 2 }} modifiers={[fillMaxWidth()]}>
                {rows.map((child, index) => {
                  const at = position(index, rows.length)
                  // A row's own key, or its place: prefixed so an unkeyed row cannot take a sibling's key.
                  const key = isValidElement(child) && child.key != null ? 'key:' + child.key : 'at:' + index
                  if (isValidElement(child) && child.type === ListItem) {
                    const item = child as ReactElement<ListItemProps>
                    const { onPress, modifiers, colors: itemColors } = item.props
                    return cloneElement(item, {
                      key,
                      onPress: undefined,
                      colors: { containerColor: color, ...itemColors },
                      // Clip before `clickable` so the ripple follows the rounded row.
                      modifiers: [
                        fillMaxWidth(),
                        clip(shape(at)),
                        ...(onPress ? [clickable(onPress)] : []),
                        ...(modifiers ?? []),
                      ],
                    })
                  }
                  if (isValidElement(child) && child.type === BareRow && !(child.props as BareRowProps).inCard)
                    return (
                      <Column key={key} modifiers={[fillMaxWidth()]}>
                        {child}
                      </Column>
                    )
                  if (isValidElement(child) && !isPlatformControl(child.type))
                    return (
                      <ComponentRow key={key} at={at} color={color}>
                        {child}
                      </ComponentRow>
                    )
                  return (
                    <ComposeListItem
                      key={key}
                      colors={{ containerColor: color }}
                      modifiers={[fillMaxWidth(), clip(shape(at))]}
                    >
                      <ComposeListItem.HeadlineContent>
                        <InsetRowContext.Provider value>{child}</InsetRowContext.Provider>
                      </ComposeListItem.HeadlineContent>
                    </ComposeListItem>
                  )
                })}
              </Column>
            ) : null}
            {footer ? <Column modifiers={[padding(16, 4, 16, 0)]}>{footer}</Column> : null}
          </Column>
        </RowClaimedContext.Provider>
      </InsetRowContext.Provider>
    </SectionRowContext.Provider>
  )
}
