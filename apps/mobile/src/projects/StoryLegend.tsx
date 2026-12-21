import { FieldGroup, ListItem } from '@expo/ui'
import { CompactLegend, Swatch } from '../maps/Legend'
import type { Frame } from './sources'
import { storySections } from './legend'

export function StoryLegend({ frame }: { frame: Frame }) {
  const sections = storySections(frame)
  return (
    <>
      {sections.map(({ title, entries }, index) => (
        <FieldGroup.Section key={index} title={title || (sections.length === 1 ? 'Legend' : 'Map layers')}>
          {entries.map((entry, i) => (
            <ListItem key={i} leading={<Swatch color={entry.color} symbol={entry.symbol} />}>
              {entry.detail ? entry.label + ' · ' + entry.detail : entry.label}
            </ListItem>
          ))}
        </FieldGroup.Section>
      ))}
    </>
  )
}

export function StoryMapKey({
  frame,
  height,
  initiallyExpanded,
}: {
  frame: Frame
  height: number
  initiallyExpanded?: boolean
}) {
  const sections = storySections(frame)
  if (!sections.length) return null
  return (
    <CompactLegend
      initiallyExpanded={initiallyExpanded}
      testID="story-legend"
      label={frame.chapter === undefined ? 'Project legend' : 'Chapter ' + (frame.chapter + 1) + ' legend'}
      sections={sections}
      maxHeight={Math.max(78, Math.min(228, height - 200))}
    />
  )
}
