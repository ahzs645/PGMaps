import { createContext, useContext, useEffect, useEffectEvent, useState, type ReactNode } from 'react'
import { LayoutAnimation, StyleSheet, Text } from 'react-native'
import { useMapTheme } from './theme'

const Expanded = createContext(false)

// The workspace outlives every map and tab. Start after the iOS permission
// prompt and never reset the countdown on navigation or foregrounding.
export function MapCreditSession({
  ready,
  reduced,
  children,
}: {
  ready: boolean
  reduced: boolean
  children: ReactNode
}) {
  const [collapsed, collapse] = useState(false)
  const finish = useEffectEvent(() => {
    if (!reduced) LayoutAnimation.configureNext(LayoutAnimation.create(240, 'easeInEaseOut', 'opacity'))
    collapse(true)
  })
  useEffect(() => {
    if (!ready || collapsed) return
    const timer = setTimeout(finish, 5000)
    return () => clearTimeout(timer)
  }, [ready, collapsed])
  return <Expanded value={ready && !collapsed}>{children}</Expanded>
}

// The right edge and the icon stay fixed as the glass shrinks to a circle.
export function MapCredits() {
  const expanded = useContext(Expanded)
  const theme = useMapTheme()
  if (!expanded) return null
  return (
    <Text maxFontSizeMultiplier={1.25} style={[styles.label, { color: theme.label }]}>
      {'© OpenMapTiles\n© OpenStreetMap'}
    </Text>
  )
}

const styles = StyleSheet.create({
  label: { paddingLeft: 16, fontSize: 12, textAlign: 'right' },
})
