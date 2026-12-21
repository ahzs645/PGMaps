import { FieldGroup, ListItem, RNHostView, Switch, Text } from '@expo/ui'
import { Text as RNText, View } from 'react-native'
import { useMemo } from 'react'
import { TERRAIN_OVERLAYS, terrainLegend, type TerrainOverlay } from '@/lib/offlinePacks/terrain'
import { TERRAIN_CREDIT } from '@/lib/offlinePacks/model'
import { ROW_ICONS, RowIcon } from '../components/native/RowIcon'
import { canRaiseTerrain } from '../maps/useNativeTerrain'
import { useTheme } from '../components/theme'
import type { Workspace } from '../maps/useMapWorkspace'
import { folder } from './files'
import { readManifest } from './packFiles'
import { RowContent } from '../components/native/RowContent'

const check = (on: boolean) => (on ? <RowIcon name={ROW_ICONS.selected} /> : undefined)

export function PackLayers({ w, online }: { w: Pick<Workspace, 'downloads'>; online: boolean }) {
  if (online && !canRaiseTerrain) return null
  return (
    <FieldGroup.Section title="Terrain">
      {canRaiseTerrain && (
        <Switch
          testID="terrain-3d"
          label="3D terrain"
          value={w.downloads.raised}
          onValueChange={w.downloads.raiseTerrain}
        />
      )}
      {online ? (
        <FieldGroup.SectionFooter>
          <Text>Elevation streams from Mapterhorn. Drag with two fingers to tilt the map.</Text>
        </FieldGroup.SectionFooter>
      ) : (
        <SavedLayers w={w} />
      )}
    </FieldGroup.Section>
  )
}

function SavedLayers({ w }: { w: Pick<Workspace, 'downloads'> }) {
  const theme = useTheme()
  const area = w.downloads.offline
  const { terrain, setTerrain } = w.downloads
  const sources = area?.pack?.sources ?? []
  const range = useMemo(() => {
    if (!area?.pack) return
    try {
      return readManifest(folder(area.id))?.resources.find((r) => r.source === 'elevation')?.range
    } catch {
      return
    }
  }, [area?.id, area?.pack])
  if (!area || !sources.includes('elevation')) return null
  const overlays = TERRAIN_OVERLAYS.filter((o) => sources.includes(o.needs))
  const legend = terrainLegend(terrain.overlay, range)
  const pick = (overlay: TerrainOverlay) =>
    setTerrain({ ...terrain, overlay: terrain.overlay === overlay ? 'none' : overlay })
  return (
    <>
      <RowContent>
        <Switch
          testID="terrain-hillshade"
          label="Hillshade"
          value={terrain.hillshade}
          onValueChange={(hillshade) => setTerrain({ ...terrain, hillshade })}
        />
      </RowContent>
      {overlays.map((o) => (
        <ListItem
          key={o.value}
          testID={'terrain-' + o.value}
          trailing={check(terrain.overlay === o.value)}
          onPress={() => pick(o.value)}
        >
          {o.label}
        </ListItem>
      ))}
      {legend.length ? (
        <RowContent>
          <RNHostView matchContents={{ vertical: true }}>
            <View style={{ gap: 6, paddingVertical: 2 }} testID="terrain-legend">
              {legend.map((entry) => (
                <View key={entry.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: 4,
                      backgroundColor: entry.color,
                      borderWidth: entry.color.startsWith('rgba(0, 0, 0, 0)') ? 1 : 0,
                      borderColor: theme.secondaryLabel,
                    }}
                  />
                  <RNText style={{ color: theme.label, fontSize: 15 }}>{entry.label}</RNText>
                </View>
              ))}
            </View>
          </RNHostView>
        </RowContent>
      ) : null}
      <FieldGroup.SectionFooter>
        <Text>
          {(terrain.overlay === 'slope' || terrain.overlay === 'aspect'
            ? 'Shown from zoom 10, computed from about 20 m elevation tiles: a guide, not a field measurement. '
            : '') + TERRAIN_CREDIT}
        </Text>
      </FieldGroup.SectionFooter>
    </>
  )
}
