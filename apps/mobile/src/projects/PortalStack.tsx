import { FieldGroup, ListItem, Slider, Switch, Text } from '@expo/ui'
import { changeProjectLayer, portalOpacity, portalStack } from '@/lib/mapApps/projectPortal'
import type { Package } from './book'

export function PortalStack({
  project,
  ids,
  change,
  opacity,
  adjust,
  reset,
}: {
  project: Package
  ids: string[]
  change: (ids: string[]) => void
  opacity: number
  adjust: (n: number) => void
  reset: () => void
}) {
  const visible = new Set(ids)
  const { top, rasters } = portalStack(project.portalMap!, visible)
  const enabled = project.layers.filter((l) => !l.locked)
  const count = enabled.filter((l) => visible.has(l.id)).length
  return (
    <FieldGroup.Section title={'Map stack · ' + count + ' of ' + enabled.length}>
      {rasters.length ? (
        <>
          {rasters.length > 1 ? <Text>{'On top · ' + project.layers.find((l) => l.id === top?.id)?.label}</Text> : null}
          <Text>{'Raster opacity · ' + opacity + '%'}</Text>
          <Slider {...portalOpacity} value={opacity} onValueChange={adjust} />
        </>
      ) : null}
      {enabled.map((l) => (
        <Switch
          key={l.id}
          label={l.label}
          value={visible.has(l.id)}
          onValueChange={(on) => change([...changeProjectLayer(project.layers, visible, l.id, on ? 'show' : 'hide')])}
        />
      ))}
      <ListItem onPress={reset}>Reset map stack</ListItem>
    </FieldGroup.Section>
  )
}
