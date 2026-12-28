import { View } from './ui'
import { Glyph } from './Art'
const icons = {
  sliders:
    'M3 6h4m4 0h10M3 18h10m4 0h4M3 12h12m4 0h2M7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0M15 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  search: 'M4 10a6 6 0 1 1 12 0 6 6 0 1 1-12 0M15 15l6 6',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14',
  down: 'm6 9 6 6 6-6',
  left: 'm15 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
  reset: 'M3 10a9 9 0 1 1 1.7 7M3 4v6h6',
  expand: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
  collapse: 'M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  cross:
    'M12 1v5m0 12v5M1 12h5m12 0h5M3.7 12a8.3 8.3 0 1 0 16.6 0 8.3 8.3 0 1 0-16.6 0M11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0',
  pin: 'M9 4h8M10 4l-1 7-3 3v1h12v-1l-3-3-1-7M12 15v6',
  close: 'M6 6l12 12M6 18 18 6',
  link: 'M10 13a4.5 4.5 0 0 0 6.6.5l3.3-3.3a4.5 4.5 0 0 0-6.4-6.4l-1.9 2M14 11a4.5 4.5 0 0 0-6.6-.5l-3.3 3.3a4.5 4.5 0 0 0 6.4 6.4l1.9-2',
  help: 'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M9.2 9a3 3 0 0 1 5.9.5c0 2.5-3.1 2.3-3.1 4.8M12 17h.01',
  info: 'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M12 11v5M12 7.5v.1',
  mouse: 'M5 9a7 7 0 0 1 14 0v6a7 7 0 0 1-14 0zM12 6v4',
  move: 'M12 2v20M2 12h20M9 5l3-3 3 3M19 9l3 3-3 3M5 9l-3 3 3 3M9 19l3 3 3-3',
  check: 'm4 12 5 5 11-11',
  touch: 'M8 12V5a2 2 0 0 1 4 0v6-2a2 2 0 0 1 4 0v3-1a2 2 0 0 1 4 0v5l-2 5H9l-5-7c-1-2 1-3 2-2l2 2z',
  marker: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0M9 10a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
}
export type IconName = keyof typeof icons
export function Icon({ name, color = '#dde3ec', size = 18 }: { name: IconName; color?: string; size?: number }) {
  return <Glyph d={icons[name]} size={size} color={color} />
}
export function Logo({ size = 36 }) {
  return (
    <View style={{ width: size, height: size }}>
      {['#13818b', '#24c5bd', '#6ffae1'].map((color, i) => (
        <View key={color} style={{ position: 'absolute', top: 0, left: 0 }}>
          <Glyph
            fill
            d={
              i === 2
                ? 'M.5 6.9 12 1l11.5 5.9L12 12.8z'
                : i === 1
                  ? 'M.5 12 4 10.2l8 4.1 8-4.1 3.5 1.8L12 18z'
                  : 'M.5 17.2 4 15.4l8 4.1 8-4.1 3.5 1.8L12 23z'
            }
            size={size}
            color={color}
          />
        </View>
      ))}
    </View>
  )
}
