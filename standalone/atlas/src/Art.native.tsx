import { memo, useId } from 'react'
import Svg, { Defs, G, LinearGradient, Path, Rect, Stop, Text } from 'react-native-svg'
import { fills } from './model'
import { strokes, type ArtProps, type GlyphProps, type ShadeProps } from './drawing'

// Batch equal color tracts into a single native path, preserving holes.
export const MapArt = memo(function MapArt({ scene, index }: ArtProps) {
  const { width, height, s, left, top } = scene
  return (
    <Svg width={width} height={height}>
      <G transform={`matrix(${s} 0 0 ${s} ${-left * s} ${-top * s})`}>
        {fills(scene, index).map(({ color, path }) => (
          <Path key={color} d={path} fill={color} fillRule="evenodd" />
        ))}
        {strokes(scene).map(({ path, color, opacity, width }, i) =>
          path ? (
            <Path
              key={i}
              d={path}
              fill="none"
              stroke={color}
              strokeWidth={width / s}
              strokeOpacity={opacity}
              strokeLinejoin="round"
            />
          ) : null,
        )}
      </G>
      {scene.labels.map(({ name, x, y, big }) => (
        <G key={name}>
          <Text
            x={x}
            y={y + 4}
            textAnchor="middle"
            fontSize={big ? 12 : 10}
            stroke="#12192f"
            strokeOpacity={0.65}
            strokeWidth={2.2}
          >
            {name}
          </Text>
          <Text x={x} y={y + 4} textAnchor="middle" fontSize={big ? 12 : 10} fill="#fff">
            {name}
          </Text>
        </G>
      ))}
    </Svg>
  )
})
export function Glyph({ d, color, size, fill }: GlyphProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d={d}
        fill={fill ? color : 'none'}
        stroke={color}
        strokeWidth={fill ? 0 : 1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  )
}
export function Shade({ colors, vertical }: ShadeProps) {
  const id = 'grad' + useId().replace(/[^a-z0-9]/gi, '')
  return (
    <Svg width="100%" height="100%" style={{ position: 'absolute' }}>
      <Defs>
        <LinearGradient id={id} x1="0" x2={vertical ? '0%' : '100%'} y1="0" y2={vertical ? '100%' : '0%'}>
          {colors.map((color, i) => (
            <Stop
              key={i}
              offset={i / (colors.length - 1)}
              stopColor={color.substring(0, 7)}
              stopOpacity={color.length === 9 ? parseInt(color.slice(7), 16) / 255 : 1}
            />
          ))}
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  )
}
