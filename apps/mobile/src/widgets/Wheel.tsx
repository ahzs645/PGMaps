import { FieldGroup, ListItem, RNHostView, Text } from '@expo/ui'
import { useEffect, useState, type ReactNode } from 'react'
import { AccessibilityInfo, ActivityIndicator, Pressable, useWindowDimensions, View } from 'react-native'
import type { WheelChoice, WheelSound } from '@/lib/mapApps/wheel'
import { haptic } from '../components/haptics'
import WheelDOM from './WheelDOM'
import { BareRow } from '../components/native/BareRow'
import { wheelSounds } from './wheelSounds'

type Props = {
  children: ReactNode
  visible: boolean
  sound: WheelSound
  again: boolean
  entries: WheelChoice[]
  spinning: boolean
  onStart(): void
  onFinish(id: string): void
  onReset(): void
}

/** The host owns the choice list and winner. Its canvas only sees display labels and opaque ids. */
export function Wheel({ children, visible, again, entries, spinning, sound, onStart, onFinish, onReset }: Props) {
  const [ready, setReady] = useState(false)
  const [reduce, setReduce] = useState<boolean>()
  const [failed, setFailed] = useState(false)
  const size = Math.min(310, Math.max(170, useWindowDimensions().width - 90))
  useEffect(() => {
    let live = true
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      if (live) setReduce(v)
    })
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      setReady(false)
      onReset()
      setReduce(enabled)
    })
    return () => {
      live = false
      listener.remove()
    }
  }, [onReset])
  useEffect(() => {
    if ((ready && !spinning) || reduce || entries.length < 2 || failed) return
    const timer = setTimeout(
      () => {
        setFailed(true)
        onReset()
      },
      spinning ? 10500 : 9000,
    )
    return () => clearTimeout(timer)
  }, [ready, spinning, onReset, reduce, entries.length, failed])
  const animated = !failed && reduce === false
  // The wheel lives in the same native row as its section switch. Keep the
  // web view attached while browsing Options or Places, even with no matches.
  const draw = visible && entries.length > 0
  const canvas = draw && entries.length > 1 && animated
  useEffect(() => {
    if (animated && sound !== 'off') void wheelSounds().catch(() => {})
  }, [animated, sound])
  function start() {
    if (!entries.length || spinning) return
    haptic.press()
    if (animated && entries.length > 1 && ready) onStart()
    else onFinish(entries[Math.floor(Math.random() * entries.length)].id)
  }
  return (
    <FieldGroup.Section>
      <BareRow>
        {children}
        {animated ? (
          <RNHostView matchContents={{ vertical: true }}>
            <View
              style={{
                height: canvas ? size + 14 : 0,
                paddingTop: canvas ? 14 : 0,
                overflow: 'hidden',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {/* Keep touch handling in the host. The scaled canvas button can be smaller than a finger. */}
              <View
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{ width: size, height: size }}
              >
                <WheelDOM
                  dom={{
                    style: { width: size, height: size },
                    scrollEnabled: false,
                    // The user's press lands in the native host, outside the canvas.
                    mediaPlaybackRequiresUserAction: false,
                    unstable_useExpoModulesBridge: false,
                  }}
                  sound={sound}
                  loadSounds={wheelSounds}
                  choices={JSON.stringify(entries)}
                  spinning={spinning}
                  onReady={async () => setReady(true)}
                  onFinish={async (id) => onFinish(id)}
                />
              </View>
              {!ready && canvas ? (
                <ActivityIndicator accessibilityLabel="Preparing wheel" size="large" style={{ position: 'absolute' }} />
              ) : null}
              {ready && canvas ? (
                <Pressable
                  testID="spin-wheel-centre"
                  accessibilityRole="button"
                  accessibilityLabel={again ? 'Spin wheel again' : 'Spin wheel'}
                  accessibilityState={{ disabled: spinning, busy: spinning }}
                  disabled={spinning}
                  onPress={start}
                  style={{ position: 'absolute', top: 14 + (size - 80) / 2, width: 80, height: 80 }}
                />
              ) : null}
            </View>
          </RNHostView>
        ) : null}
      </BareRow>
      {draw && (!canvas || !ready) ? (
        <ListItem testID="spin-wheel" onPress={start}>
          {entries.length === 1 ? 'Choose this place' : 'Pick without animation'}
        </ListItem>
      ) : null}
      {draw && failed ? <Text>The animation is unavailable. You can still draw a name.</Text> : null}
    </FieldGroup.Section>
  )
}
