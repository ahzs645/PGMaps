import { FieldGroup, Picker, Text } from '@expo/ui'
import { useEffect, useState } from 'react'
import { formatLitterName } from '@/maps/pgdata/litterStyle'
import type { MapBounds } from '@/lib/mapApps/places'
import { DensityToggle } from './DensityToggle'
import { allLitter, litterInView } from './litter'
import type { Workspace } from './useMapWorkspace'

export function LitterControls({ w }: { w: Workspace }) {
  const [bounds, setBounds] = useState<MapBounds>()
  const view = w.currentView
  useEffect(() => {
    let current = true
    void view()
      ?.then((v) => {
        if (current) setBounds(v.bounds)
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [view])
  const data = w.extras.litter
  if (!data) return null
  const { items, reports } = litterInView(w.results, bounds)
  return (
    <FieldGroup.Section title="OpenLitterMap">
      <Picker
        testID="litter-category"
        accessibilityLabel="Category"
        selectedValue={data.selection.category}
        onValueChange={(category: string) => data.set({ ...allLitter, category })}
      >
        <Picker.Item label="All categories" value={allLitter.category} />
        {data.categories.map((c) => (
          <Picker.Item key={c} label={formatLitterName(c)} value={c} />
        ))}
      </Picker>
      <Picker
        testID="litter-object"
        accessibilityLabel="Object"
        selectedValue={data.selection.object}
        onValueChange={(object: string) => data.set((s) => ({ ...s, object }))}
      >
        <Picker.Item label="All objects" value={allLitter.object} />
        {data.objects.map((o) => (
          <Picker.Item key={o} label={formatLitterName(o)} value={o} />
        ))}
      </Picker>
      <DensityToggle
        id="litter-density"
        label="Item density heatmap"
        enabled={w.extras.heat}
        toggle={data.toggleHeat}
      />
      <DensityToggle
        id="litter-hexes"
        label="Hexagons by item count"
        enabled={data.hexesOn}
        toggle={data.toggleHexes}
      />
      {w.extras.heat || data.hexesOn ? (
        <DensityToggle id="litter-points" label="Show reports" enabled={data.points} toggle={data.togglePoints} />
      ) : null}
      <Text>
        {(bounds ? 'In view' : 'All results') +
          ' · ' +
          reports.toLocaleString() +
          ' reports · ' +
          items.toLocaleString() +
          ' items'}
      </Text>
      <FieldGroup.SectionFooter>
        <Text>
          Each point is one report. The heatmap gives more weight to reports with more items. Hexagons add up the items
          inside them and get smaller as you zoom in.
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
