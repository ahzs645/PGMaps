import { RNHostView, Text } from '@expo/ui'
import { View, Text as NativeText } from 'react-native'
import Svg, { Circle, Ellipse, Path, Text as Label } from 'react-native-svg'
import {
  ancestorIds,
  radialHierarchyLayout,
  selectedDots,
} from '../../../../packages/geo-toolkit/src/stories/diagrams/storyDiagrams'
import type { StoryItem } from './documents'
import { useTheme } from '../components/theme'
import { Menu } from '../tools/controls'

type DiagramItem = Extract<StoryItem, { type: 'diagram' }>
export function StoryDiagram({
  item,
  selected,
  choose,
  width,
  inline,
}: {
  item: DiagramItem
  selected: string | null
  choose: (id: string | null) => void
  width: number
  inline?: boolean
}) {
  const theme = useTheme()
  const { diagram, categories } = item
  const palette = new Map(categories.map((c) => [c.id, c.color]))
  const counts = new Map<string, number>()
  let chart, caption
  if (diagram.type === 'category-dots') {
    const step = diagram.steps.find((s) => s.id === item.stepId)
    const region = step?.region
    const included = new Set(selectedDots(diagram.points, step).map((p) => p.id))
    for (const p of diagram.points)
      if (included.has(p.id)) counts.set(p.categoryId, (counts.get(p.categoryId) ?? 0) + 1)
    caption = [
      diagram.mode === 'illustrative' ? 'Illustrative data' : 'Measured data',
      diagram.unit,
      step?.label,
      included.size + ' / ' + diagram.points.length + ' dots',
    ]
      .filter(Boolean)
      .join(' · ')
    chart = (
      <Svg width={width} height={width * 0.8} viewBox="0 0 500 400">
        {diagram.points.map((p) => (
          <Circle
            key={p.id}
            cx={20 + p.x * 460}
            cy={20 + p.y * 360}
            r={7}
            fill={palette.get(p.categoryId)}
            stroke={p.categoryId === selected ? theme.label : 'none'}
            strokeWidth={3}
            opacity={included.has(p.id) && (!selected || p.categoryId === selected) ? 1 : 0.15}
            onPress={() => choose(p.categoryId)}
          />
        ))}
        {region ? (
          <Ellipse
            cx={20 + region.x * 460}
            cy={20 + region.y * 360}
            rx={region.radius * 460}
            ry={region.radius * 360}
            fill="none"
            stroke={theme.label}
            strokeDasharray="6 4"
          />
        ) : null}
      </Svg>
    )
  } else {
    const layout = radialHierarchyLayout(diagram.nodes)
    const id = diagram.nodes.find((n) => n.categoryId === selected)?.id ?? null
    const path = ancestorIds(diagram.nodes, id)
    chart = (
      <Svg width={width} height={width * 0.84} viewBox="-325 -270 650 540">
        {layout.links.map((l) => (
          <Path
            key={l.id}
            d={l.path}
            stroke={theme.label}
            fill="none"
            opacity={path.has(l.id) ? 1 : 0.25}
            strokeWidth={path.has(l.id) ? 5 : 2}
          />
        ))}
        {layout.nodes.map((n) => (
          <Circle
            key={n.id}
            cx={n.x}
            cy={n.y}
            r={n.id === id ? 24 : 19}
            stroke={n.id === id ? theme.label : 'none'}
            strokeWidth={4}
            fill={palette.get(n.categoryId ?? '') ?? theme.tint}
            onPress={() => choose(n.categoryId ?? null)}
          />
        ))}
        {layout.nodes.map((n) => (
          <Label
            key={n.id}
            x={n.x}
            y={n.y + (n.y >= 0 ? 50 : -30)}
            textAnchor="middle"
            fill={theme.label}
            fontSize={22}
          >
            {n.label}
          </Label>
        ))}
      </Svg>
    )
  }
  if (inline)
    return (
      <View style={{ gap: 6 }}>
        <NativeText style={{ color: theme.label }}>{diagram.description}</NativeText>
        {chart}
        {caption ? <NativeText style={{ color: theme.secondaryLabel }}>{caption}</NativeText> : null}
      </View>
    )
  return (
    <>
      <Text>{diagram.description}</Text>
      <RNHostView matchContents>
        <View style={{ width }}>{chart}</View>
      </RNHostView>
      {caption ? <Text>{caption}</Text> : null}
      <Menu
        title="Diagram category"
        value={categories.findIndex((c) => c.id === selected) + 1}
        options={[
          'All categories',
          ...categories.map((c) => c.label + (counts.size ? ' (' + (counts.get(c.id) ?? 0) + ')' : '')),
        ]}
        onChange={(i) => choose(categories[i - 1]?.id ?? null)}
      />
    </>
  )
}
