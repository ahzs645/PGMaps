import { FieldGroup, ListItem, Text } from '@expo/ui'
import { useState, useEffect, useMemo } from 'react'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { Swatch } from '../maps/Legend'
import type { ToolProps } from '../tools/registry'
import type { StoredMap } from './archive'

export function DownloadedScene({
  saved,
  host,
  index,
  go,
}: {
  saved: StoredMap
  host: ToolProps
  index: number
  go: (n: number) => void
}) {
  const [hidden, set] = useState<number[]>([])
  const { frame, chapter, title } = saved
  const { showProject } = host
  const visible = useMemo(
    () => ({ ...frame, layers: frame.layers.filter((_, i) => !hidden.includes(i)) }),
    [frame, hidden],
  )
  useEffect(() => {
    if (index === chapter) showProject(visible)
    return () => showProject()
  }, [index, chapter, visible, showProject])
  if (index !== chapter)
    return (
      <FieldGroup.Section>
        <ListItem onPress={() => go(chapter)}>{'Go to downloaded map · ' + title}</ListItem>
      </FieldGroup.Section>
    )
  const credit = [...new Set(frame.layers.map((l) => l.credit ?? l.style.layer.attribution).filter(Boolean))].join(
    ' · ',
  )
  return (
    <>
      <FieldGroup.Section title="Downloaded map">
        <Text>{title}</Text>
        <Text>Tap features to inspect them. Only the saved view is included.</Text>
        {frame.layers.map(({ style }, i) => (
          <ListItem
            key={i}
            testID={'offline-layer-' + i}
            trailing={hidden.includes(i) ? undefined : <RowIcon name={ROW_ICONS.selected} />}
            onPress={() => set((h) => (h.includes(i) ? h.filter((n) => n !== i) : [...h, i]))}
          >
            {style.label}
          </ListItem>
        ))}
        {saved.omitted ? <Text>Streaming archives were excluded.</Text> : null}
        {credit ? (
          <FieldGroup.SectionFooter>
            <Text>{credit}</Text>
          </FieldGroup.SectionFooter>
        ) : null}
      </FieldGroup.Section>
      {visible.layers.some((l) => l.legend?.length) ? (
        <FieldGroup.Section title="Legend">
          {visible.layers
            .flatMap((l) => l.legend ?? [])
            .map((item, i) => (
              <ListItem key={i} leading={<Swatch color={item.color} />}>
                {item.label}
              </ListItem>
            ))}
        </FieldGroup.Section>
      ) : null}
    </>
  )
}
