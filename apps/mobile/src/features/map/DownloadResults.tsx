import { FieldGroup, ListItem } from '@expo/ui'
import { mapApp } from '@/lib/mapApps/catalogue'
import { RowIcon, ROW_ICONS } from '../../components/native/RowIcon'
import { Supporting } from '../../components/native/Supporting'
import type { Workspace } from '../../maps/useMapWorkspace'
import type { Area } from '../../offline/area'

export function matchingDownloads(areas: readonly Area[], term: string) {
  return areas.filter(
    (area) => area.name.toLowerCase().includes(term) || mapApp(area.mode).title.toLowerCase().includes(term),
  )
}

export function DownloadResults({ w, areas }: { w: Pick<Workspace, 'useArea'>; areas: readonly Area[] }) {
  if (!areas.length) return null
  return (
    <FieldGroup.Section title="Downloads">
      {areas.map((area, index) => (
        <ListItem
          key={area.id}
          testID={'saved-copy-' + index}
          leading={<RowIcon name={ROW_ICONS.offline} />}
          supportingText={
            <Supporting>
              {area.mode === 'projects' && area.records
                ? new Date(area.savedAt).toLocaleDateString() + (area.tiles ? ' · Includes streets' : '')
                : mapApp(area.mode).title}
            </Supporting>
          }
          onPress={() => w.useArea(area)}
        >
          {area.name}
        </ListItem>
      ))}
    </FieldGroup.Section>
  )
}
