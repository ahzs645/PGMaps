import { memo, type ComponentType } from 'react'
import { View, StyleSheet } from './ui'
import { MapArt, Shade } from './Art'
import { legendProps, type LegendProps } from './drawing'
import { Button, Label, row } from './Controls'
import Input from './Input'
import type { Control } from './gestures'
import { type Metric, format, screen, type Point, type Tract, type Scene, type Camera } from './model'

type CardProps = {
  Legend?: ComponentType<LegendProps>
  index: number
  control: Control
  scene: Scene
  cam: Camera
  tract?: Tract
  spot: Point
  pinned: boolean
  hideExpand: boolean
  focus: boolean
  expand: (n: number) => void
}

const textShadow = { textShadowOffset: { width: 0, height: 1 }, textShadowColor: '#080f1b', textShadowRadius: 5 }
const lightText = { color: '#11283b', textShadowColor: '#ffffff' }
const styles = StyleSheet.create({
  card: { overflow: 'hidden', backgroundColor: '#1a2033', borderRadius: 11 },
  title: { ...textShadow, fontSize: 14, fontWeight: '600', letterSpacing: -0.18, color: '#f8f9ff' },
  value: { ...textShadow, fontVariant: ['tabular-nums'], fontSize: 21, letterSpacing: -0.7, fontWeight: '700' },
  edge: { ...StyleSheet.absoluteFillObject, borderColor: '#e0edff26', borderWidth: 1, borderRadius: 11 },
  toggle: {
    position: 'absolute',
    top: 8,
    right: 8,
    borderRadius: 7,
    backgroundColor: '#0e162562',
    borderColor: '#ffffff35',
    borderWidth: 1,
  },
  halo: {
    width: 26,
    height: 26,
    borderRadius: 13,
    position: 'absolute',
    top: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#16ffed4a',
    borderWidth: 1,
    borderColor: '#5affefa6',
  },
  ring: {
    width: 16,
    height: 16,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2.2,
    borderColor: '#f2ffff',
    backgroundColor: '#00f7e7',
    boxShadow: '0 0 0 1px #006566, 0 0 8px 2px #00ffec',
  },
  dot: { width: 6, height: 6, borderRadius: 5, backgroundColor: '#004553' },
})
const Background = memo(function Background({
  index,
  cam,
  scene,
  control,
}: Pick<CardProps, 'index' | 'cam' | 'scene' | 'control'>) {
  const { x, y } = screen(scene.cam, cam, control.frame)
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        width: scene.width,
        height: scene.height,
        left: 0,
        top: 0,
        transform: [
          { translateX: x - scene.width / 2 },
          { translateY: y - scene.height / 2 },
          { scale: cam.zoom / scene.cam.zoom },
        ],
      }}
    >
      <MapArt scene={scene} index={index} />
    </View>
  )
})
function StandaloneLegend({ colors, minLabel, maxLabel, description, overlaySize }: LegendProps) {
  const focus = overlaySize === 'lg'
  const small = overlaySize === 'sm'
  const text = { fontSize: focus ? 13 : small ? 10 : 11, fontWeight: '600' as const }
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={description}
      style={{
        ...row,
        gap: 6,
        alignSelf: 'flex-start',
        maxWidth: '100%',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        backgroundColor: '#090f1dd4',
      }}
    >
      <Label style={text}>{minLabel}</Label>
      <View
        style={{
          width: focus ? 134 : small ? 36 : 74,
          flexShrink: 1,
          height: focus ? 8 : 6,
          borderRadius: 2,
          overflow: 'hidden',
        }}
      >
        <Shade colors={colors} />
      </View>
      <Label style={text}>{maxLabel}</Label>
    </View>
  )
}
const Chrome = memo(function Chrome({
  Legend = StandaloneLegend,
  light,
  m,
  focus,
  small,
  short,
}: {
  Legend?: ComponentType<LegendProps>
  light?: boolean
  m: Metric
  focus: boolean
  small: boolean
  short: boolean
}) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: focus ? 132 : short ? 82 : 104 }}>
        <Shade
          vertical
          colors={
            light
              ? ['#fffffff7', '#ffffffeb', '#ffffffad', '#ffffff35', '#ffffff00']
              : ['#080f1bf2', '#080f1bd2', '#080f1b80', '#080f1b20', '#080f1b00']
          }
        />
      </View>
      <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: short ? 39 : 64 }}>
        <Shade
          vertical
          colors={light ? ['#ffffff00', '#ffffff22', '#ffffff77'] : ['#080f1b00', '#080f1b22', '#070c1888']}
        />
      </View>
      <View
        style={{
          position: 'absolute',
          bottom: focus ? 20 : small || short ? 8 : 11,
          left: focus ? 18 : small ? 8 : 12,
          right: focus ? 18 : small ? 8 : 12,
          alignItems: 'flex-start',
        }}
      >
        <Legend {...legendProps(m, focus, small)} />
      </View>
      <View style={[styles.edge, light && { borderColor: '#223d552e' }]} />
    </View>
  )
})
const Expand = memo(function Expand({
  light,
  index,
  m,
  focus,
  expand,
  small,
}: {
  light?: boolean
  index: number
  m: Metric
  focus: boolean
  expand: (n: number) => void
  small: boolean
}) {
  return (
    <Button
      icon={focus ? 'collapse' : 'expand'}
      iconSize={focus ? 20 : small ? 15 : 16}
      size={focus ? 42 : small ? 32 : 30}
      color={light ? '#153244' : undefined}
      style={{
        ...styles.toggle,
        ...(light && { backgroundColor: '#ffffffbd', borderColor: '#223d5533' }),
        top: small ? 6 : 10,
        right: small ? 6 : 10,
      }}
      label={focus ? 'Return to grid' : 'Expand ' + m.title}
      action={() => expand(index)}
    />
  )
})
const Readout = memo(function Readout({
  light,
  m,
  small,
  short,
  value,
  focus,
}: {
  light?: boolean
  m: Metric
  small: boolean
  short: boolean
  value: string
  focus: boolean
}) {
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: focus ? 18 : small ? 9 : 13,
        top: focus ? 19 : small || short ? 9 : 12,
        right: focus ? 60 : small ? 37 : 46,
      }}
    >
      <Label
        lines={small ? 2 : 1}
        style={{ ...styles.title, ...(light && lightText), fontSize: focus ? 20 : small ? 12 : 14 }}
      >
        {m.title}
      </Label>
      <Label
        style={{
          ...styles.value,
          ...(light && lightText),
          fontSize: focus ? 33 : small ? (value.length > 10 ? 13 : 18) : short ? 19 : 22,
          marginTop: short ? 1 : 3,
          marginRight: small ? -27 : 0,
        }}
      >
        {value}
      </Label>
    </View>
  )
})
export default function Card({
  Legend,
  index,
  control,
  scene,
  cam,
  tract,
  spot,
  pinned,
  focus,
  expand,
  hideExpand,
}: CardProps) {
  const { w, h } = control.frame
  const small = w < 255,
    short = h < 158
  const m = scene.metrics[index],
    value = format(m, tract?.values[index] ?? null)
  return (
    <View
      testID={'card-' + index}
      style={[styles.card, scene.light && { backgroundColor: '#e3e8ee' }, { width: w, height: h }]}
    >
      <Background control={control} scene={scene} cam={cam} index={index} />
      <Chrome light={scene.light} Legend={Legend} m={m} focus={focus} small={small} short={short} />
      <Readout light={scene.light} m={m} small={small} short={short} value={value} focus={focus} />
      <View
        pointerEvents="none"
        testID="laser"
        style={[styles.halo, { transform: [{ translateX: spot.x - 13 }, { translateY: spot.y - 13 }] }]}
      >
        <View style={[styles.ring, pinned && { borderColor: '#082b33', backgroundColor: '#ffffff' }]}>
          <View style={[styles.dot, pinned && { backgroundColor: '#00a8aa' }]} />
        </View>
      </View>
      <Input control={control} label={m.title} />
      {!hideExpand && <Expand light={scene.light} m={m} index={index} focus={focus} expand={expand} small={small} />}
    </View>
  )
}
