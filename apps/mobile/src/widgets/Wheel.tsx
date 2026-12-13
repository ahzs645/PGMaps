import { FieldGroup, ListItem, RNHostView, Text } from '@expo/ui'
import { useEffect, useState } from 'react'
import { AccessibilityInfo, Pressable, useWindowDimensions, View } from 'react-native'
import type { WheelChoice, WheelSound } from '@/lib/mapApps/wheel'
import { haptic } from '../components/haptics'
import WheelDOM from './WheelDOM'
import { wheelSounds, type WheelSounds } from './wheelSounds'

type Props = {
  sound: WheelSound
  title: string
  again: boolean
  entries: WheelChoice[]
  spinning: boolean
  onStart(): void
  onFinish(id: string): void
  onReset(): void
}

/** The host owns the choice list and winner. Its canvas only sees display labels and opaque ids. */
export function Wheel({ title, again, entries, spinning, sound, onStart, onFinish, onReset }: Props) {
  const [ready, setReady] = useState(false)
  const [reduce, setReduce] = useState<boolean>()
  const [failed, setFailed] = useState(false)
  const [sounds, setSounds] = useState<WheelSounds>()
  const size = Math.min(310, Math.max(170, useWindowDimensions().width - 90))
  useEffect(() => {
    let live = true
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      if (live) setReduce(v)
    })
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce)
    return () => {
      live = false
      listener.remove()
    }
  }, [])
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
  const animated = entries.length > 1 && !failed && reduce === false
  useEffect(() => {
    if (!animated || sound === 'off') return
    let live = true
    void wheelSounds().then(
      (audio) => {
        if (live) setSounds(audio)
      },
      () => {
        // A missing audio asset must never prevent a draw.
      },
    )
    return () => {
      live = false
    }
  }, [animated, sound])
  function start() {
    if (!entries.length || spinning) return
    haptic.press()
    if (animated && ready) onStart()
    else onFinish(entries[Math.floor(Math.random() * entries.length)].id)
  }
  return (
    <FieldGroup.Section title={title}>
      {animated ? (
        <RNHostView matchContents={{ vertical: true }}>
          <View style={{ height: size, alignItems: 'center', justifyContent: 'center' }}>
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
                sounds={sound === 'off' ? undefined : sounds}
                choices={JSON.stringify(entries)}
                spinning={spinning}
                onReady={async () => setReady(true)}
                onFinish={async (id) => onFinish(id)}
              />
            </View>
            <Pressable
              testID="spin-wheel-centre"
              accessibilityRole="button"
              accessibilityLabel={again ? 'Spin wheel again' : 'Spin wheel'}
              accessibilityState={{ disabled: !ready || spinning, busy: spinning }}
              disabled={!ready || spinning}
              onPress={start}
              style={{ position: 'absolute', width: 80, height: 80 }}
            />
          </View>
        </RNHostView>
      ) : null}
      <ListItem testID="spin-wheel" onPress={spinning ? undefined : start}>
        {spinning
          ? 'Spinning…'
          : animated && ready
            ? again
              ? 'Spin again'
              : 'Spin the wheel'
            : entries.length === 1
              ? 'Choose this place'
              : 'Pick without animation'}
      </ListItem>
      {failed ? <Text>The animation is unavailable. You can still draw a name.</Text> : null}
    </FieldGroup.Section>
  )
}
