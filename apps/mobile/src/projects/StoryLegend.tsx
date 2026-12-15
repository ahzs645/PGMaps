import { FieldGroup, ListItem } from '@expo/ui'
import { CompactLegend, Swatch } from '../maps/Legend'
import type { Frame } from './sources'
import { storyKey } from './legend'

export function StoryLegend({ frame }: { frame: Frame }) {
  const entries = storyKey(frame)
  if (!entries.length) return null
  return (
    <FieldGroup.Section title="Legend">
      {entries.map((entry, i) => (
        <ListItem key={i} leading={<Swatch color={entry.color} symbol={entry.symbol} />}>
          {entry.label}
        </ListItem>
      ))}
    </FieldGroup.Section>
  )
}

export function StoryMapKey({ frame, height }: { frame: Frame; height: number }) {
  const entries = storyKey(frame)
  if (!entries.length) return null
  return (
    <CompactLegend
      testID="story-legend"
      label={frame.chapter === undefined ? 'Project legend' : 'Chapter ' + (frame.chapter + 1) + ' legend'}
      entries={entries}
      maxHeight={Math.max(78, Math.min(228, height - 200))}
    />
  )
}
