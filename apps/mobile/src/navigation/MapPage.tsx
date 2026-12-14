import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Animated, Easing, StyleSheet, View } from 'react-native'
import { Column, FieldGroup, Spacer } from '@expo/ui'
import { PageStack } from '../components/native/PageStack'
import type { PageName } from './routes'
import { BareRow } from '../components/native/BareRow'
import { PageActive } from '../components/native/FullScreen'
import { Sheet, type SheetProps } from '../components/native/Sheet'
import { useReduceMotion } from '../components/useMapMotion'
import { useTheme } from '../components/theme'

type PageProps = Pick<SheetProps, 'title' | 'children' | 'search' | 'menu' | 'onClose' | 'onPageScroll'> & {
  tabHeight?: number
}

// A native full-screen destination, with space for the one persistent navigation bar.
export type Destination = PageProps & { name: PageName }

export function MapPage({
  destinations = [],
  overMap,
  ...root
}: PageProps & { destinations?: Destination[]; overMap?: boolean }) {
  return (
    <PageStack
      overMap={overMap}
      destinations={destinations.map(({ name, ...props }, i) => ({
        name,
        onBack: props.onClose,
        content: page(props, 'subpage', i ? destinations[i - 1].title : root.title),
      }))}
      onClose={root.onClose}
    >
      {page(root, root.tabHeight === undefined ? 'search' : 'tab')}
    </PageStack>
  )
}

function page({ tabHeight, children, ...props }: PageProps, kind: SheetProps['page'], backTitle?: string) {
  return (
    <Sheet {...props} visible page={kind} backTitle={backTitle}>
      {children}
      {/* Reserve space at the end of the list, never outside the scroll view. */}
      {tabHeight ? (
        <FieldGroup.Section>
          <BareRow>
            <Column style={{ height: tabHeight }}>
              <Spacer />
            </Column>
          </BareRow>
        </FieldGroup.Section>
      ) : null}
    </Sheet>
  )
}

/** Use one opaque base and one fading layer. Fading both lists at once exposes
 * the background halfway through a switch. Optionally keep both lists warm offscreen. */
export function MapPageTransition({
  browser,
  saved,
  overMap,
  warm,
}: {
  browser: ReactNode
  saved: ReactNode
  overMap?: boolean
  warm?: { maps: ReactNode; saved: ReactNode }
}) {
  const reduced = useReduceMotion()
  const theme = useTheme()
  return (
    <Fade reduced={reduced} active={!!(browser || saved)}>
      {browser || saved || warm ? (
        <View style={{ flex: 1, backgroundColor: overMap ? 'transparent' : theme.tableSurface }}>
          <Fade reduced={reduced} tab="base" active={!!browser}>
            {browser ?? warm?.maps}
          </Fade>
          <Fade reduced={reduced} tab="overlay" active={!!saved}>
            {saved ?? warm?.saved}
          </Fade>
        </View>
      ) : null}
    </Fade>
  )
}

// Keep the native lists' scroll positions between tab switches. Inactive pages
// receive no touches, accessibility focus, or hardware back events.
function Fade({
  children,
  reduced,
  tab,
  active,
}: {
  children: ReactNode
  reduced: boolean
  tab?: 'base' | 'overlay'
  active: boolean
}) {
  const parentActive = useContext(PageActive)
  const base = tab === 'base'
  const [opacity] = useState(() => new Animated.Value(active || base ? 1 : 0))
  const last = useRef<ReactNode>(null)
  const [present, setPresent] = useState(active)
  useLayoutEffect(() => {
    if (children) last.current = children
  }, [children])
  useLayoutEffect(() => {
    const dismiss = () => {
      if (tab) return
      last.current = null
      setPresent(false)
    }
    if (active) setPresent(true)
    if (base) return
    if (reduced) {
      opacity.setValue(active ? 1 : 0)
      if (!active) dismiss()
      return
    }
    const animation = Animated.timing(opacity, {
      toValue: active ? 1 : 0,
      duration: tab ? 150 : 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
      isInteraction: false,
    })
    animation.start(({ finished }) => {
      if (finished && !active) dismiss()
    })
    return () => animation.stop()
  }, [active, base, opacity, reduced, tab])
  if (!children && !present) return null
  return (
    <Animated.View
      needsOffscreenAlphaCompositing={!base}
      style={[StyleSheet.absoluteFill, { opacity }]}
      pointerEvents={active ? 'auto' : 'none'}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
    >
      <PageActive value={parentActive && active}>{children ?? last.current}</PageActive>
    </Animated.View>
  )
}
