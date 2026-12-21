import type { SpecialistTool } from '../../outdoors/SpecialistWorkspace'
import { DatedImageryControls } from '../../outdoors/DatedImagery'
import { RegionalControls, type Regional } from '../../outdoors/RegionalLayers'
import { ForestReview } from '../../forestry/ForestReview'
import { ExtraControls } from '../../maps/ExtraControls'
import { explorerOptions } from '../../maps/mapExtras'
import { PackLayers } from '../../offline/PackLayers'
import type { FieldSurface } from '../../maps/fieldSurface'
import { BoundaryControls } from '../../maps/BoundaryControls'
import { LegendDisplay } from '../../maps/Legend'
import { BareRow } from '../../components/native/BareRow'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { Image, useWindowDimensions, View } from 'react-native'
import { useState, useRef, type ReactNode } from 'react'
import { basemapThumbnailUrl, PLAIN_MAP_RASTER_TILES, THUMBNAIL_ZOOM } from '@/lib/geo/basemapThumbnail'
import {
  accents,
  cityView,
  basemaps,
  mapActions,
  mapAppearances,
  rasterFor,
  reference,
  type Basemap,
  type MapAction,
  type MapPreferences,
} from '@/lib/mapApps/controls'
import { Sheet } from '../../components/native/Sheet'
import { ROW_ICONS, RowIcon } from '../../components/native/RowIcon'
import { Supporting } from '../../components/native/Supporting'
import { SegmentedPicker } from '../../components/native/SegmentedPicker'
import { useTheme } from '../../components/theme'
import { ForecastControls } from '../../weather/ForecastControls'
import type { Workspace } from '../../maps/useMapWorkspace'

const icons = {
  point: ROW_ICONS.place,
  photo: ROW_ICONS.camera,
  line: { ios: 'point.topleft.down.to.point.bottomright.curvepath', android: 'timeline' },
  polygon: { ios: 'pentagon', android: 'pentagon' },
} as const

export function AddSheet({
  visible,
  close,
  create,
  gps,
  notes,
}: {
  visible: boolean
  close(): void
  create(action: MapAction): void
  gps?: () => void
  notes(): void
}) {
  return (
    <Sheet visible={visible} title="Add to map" onClose={close}>
      <FieldGroup.Section>
        {mapActions.map(({ id, title, hint }) => (
          <ListItem
            key={id}
            testID={'add-' + id}
            leading={<RowIcon name={icons[id]} />}
            supportingText={<Supporting>{hint}</Supporting>}
            onPress={() => create(id)}
          >
            {title}
          </ListItem>
        ))}
        {gps ? (
          <ListItem onPress={gps} leading={<RowIcon name={ROW_ICONS.gps} />}>
            Record at my location
          </ListItem>
        ) : null}
      </FieldGroup.Section>
      <FieldGroup.Section>
        <ListItem onPress={notes} leading={<RowIcon name={ROW_ICONS.photos} />}>
          Field notes and photos
        </ListItem>
      </FieldGroup.Section>
    </Sheet>
  )
}

function Thumbnail({ base, dark }: { base: Basemap; dark: boolean }) {
  const [failed, fail] = useState(false)
  const preview = (tiles: string) => ({ uri: basemapThumbnailUrl(tiles, cityView.lng, cityView.lat, THUMBNAIL_ZOOM) })
  if (failed) return <RowIcon name={ROW_ICONS.online} />
  const source = rasterFor(base)?.tiles ?? PLAIN_MAP_RASTER_TILES[dark ? 'dark' : 'light']
  return (
    <View style={{ width: 56, height: 40, borderRadius: 8, overflow: 'hidden' }}>
      <Image source={preview(source)} style={{ width: 56, height: 40 }} onError={() => fail(true)} />
      {base === 'hybrid' ? (
        <Image source={preview(reference.tiles)} style={{ position: 'absolute', width: 56, height: 40 }} />
      ) : null}
    </View>
  )
}

function check(on: boolean) {
  return on ? <RowIcon name={ROW_ICONS.selected} /> : undefined
}

export function DatasetLayers({ w, options = false }: { w: Workspace; options?: boolean }) {
  const labels =
    options && w.extras.explorer
      ? w.layers.filter((layer) => !explorerOptions.some((o) => o.label === layer))
      : w.layers
  return (
    <>
      {labels.length ? (
        <FieldGroup.Section title="Data layers">
          {labels.map((label) => (
            <ListItem key={label} trailing={check(!w.hidden.includes(label))} onPress={() => w.toggleLayer(label)}>
              {label}
            </ListItem>
          ))}
        </FieldGroup.Section>
      ) : null}
      {options ? <ExtraControls w={w} /> : null}
    </>
  )
}

export function LayersSheet({
  regional,
  draw,
  openSpecialist,
  surface,
  visible,
  close,
  w,
  prefs,
  change,
  localName,
  dark,
  appearance,
  showNotes,
  toggleNotes,
  showPacks,
  togglePacks,
  downloads,
}: {
  visible: boolean
  close(): void
  w: Workspace
  prefs: MapPreferences
  change(patch: MapPreferences): void
  localName?: string
  surface: FieldSurface
  regional: Regional
  openSpecialist(tool: SpecialistTool): void
  draw?: (kind: 'line' | 'polygon') => void
  dark: boolean
  appearance: ReactNode
  showNotes: boolean
  toggleNotes(): void
  showPacks: boolean
  togglePacks(): void
  downloads(): void
}) {
  const theme = useTheme()
  const pending = useRef<SpecialistTool | undefined>(undefined)
  const { height } = useWindowDimensions()
  const [settings, setSettings] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const survey = surface.live && regional.survey
  if (!visible && (settings || expanded)) {
    setSettings(false)
    setExpanded(false)
  }
  return (
    <Sheet
      visible={visible}
      onClose={close}
      onDismiss={() => {
        regional.setSurvey(undefined)
        if (pending.current) openSpecialist(pending.current)
        pending.current = undefined
      }}
      expanded={expanded}
      onExpand={setExpanded}
      compactHeight={survey ? Math.min(370, Math.round(height * 0.4)) : undefined}
      title={survey ? 'Forestry tools' : settings ? 'Appearance' : 'Map layers'}
      action={
        survey
          ? { label: 'Layers', onPress: () => regional.setSurvey(undefined) }
          : { label: settings ? 'Layers' : 'Appearance', onPress: () => setSettings(!settings) }
      }
    >
      {survey ? (
        <ForestReview
          survey={survey}
          planning={regional.planning}
          focus={([lng, lat], z) => {
            setExpanded(false)
            w.toolInputs.preview({ lng, lat, z })
          }}
          online={(tool) => {
            pending.current = tool
            close()
          }}
        />
      ) : settings ? (
        <>
          {appearance}
          <LegendDisplay w={w} />
          <FieldGroup.Section title="App appearance">
            <BareRow>
              <SegmentedPicker
                label="App appearance"
                options={mapAppearances}
                value={prefs.appAppearance ?? 'system'}
                onChange={(appAppearance) => change({ appAppearance })}
              />
            </BareRow>
          </FieldGroup.Section>
          <FieldGroup.Section title="Accent colour">
            {accents.map(({ value, label, light, dark: night }) => (
              <ListItem
                key={value}
                leading={
                  <View
                    style={{ backgroundColor: theme.dark ? night : light, width: 22, height: 22, borderRadius: 11 }}
                  />
                }
                trailing={check(value === (prefs.accent ?? 'blue'))}
                onPress={() => change({ accent: value })}
              >
                {label}
              </ListItem>
            ))}
          </FieldGroup.Section>
        </>
      ) : (
        <>
          <FieldGroup.Section title={w.visibleMiniMap ? 'Mini map' : 'Basemap'}>
            {localName ? (
              <ListItem
                leading={<RowIcon name={ROW_ICONS.offline} />}
                trailing={check(true)}
                supportingText={
                  <Supporting>
                    {w.visibleMiniMap ? 'Layers follow Explore' : 'Local map · Online styles are paused'}
                  </Supporting>
                }
              >
                {localName}
              </ListItem>
            ) : visible ? (
              basemaps.map(({ value, label }) => (
                <ListItem
                  key={value}
                  testID={'basemap-' + value}
                  leading={<Thumbnail base={value} dark={dark} />}
                  trailing={check(value === (prefs.baseLayer ?? 'streets'))}
                  supportingText={
                    <Supporting>
                      {
                        {
                          streets: 'Roads and places',
                          satellite: 'Aerial imagery',
                          hybrid: 'Imagery with place labels',
                          terrain: 'Topographic map',
                        }[value]
                      }
                    </Supporting>
                  }
                  onPress={() => change({ baseLayer: value })}
                >
                  {label}
                </ListItem>
              ))
            ) : null}
            <ListItem leading={<RowIcon name={ROW_ICONS.update} />} onPress={downloads}>
              Offline maps
            </ListItem>
            <FieldGroup.SectionFooter>
              <Text>
                {w.visibleMiniMap
                  ? 'Use the legend in Explore to change visible layers.'
                  : localName
                    ? 'Return to an online map to switch styles.'
                    : 'Imagery and terrain need a connection. Offline downloads use streets.'}
              </Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
          {surface.terrain && <PackLayers w={w} online={surface.online} />}
          {!w.visibleMiniMap && <BoundaryControls w={w} onBrowse={() => setExpanded(true)} />}
          {surface.live && <ForecastControls />}
          {surface.live && <DatedImageryControls state={regional.imagery} />}
          {surface.live && (
            <RegionalControls
              regional={regional}
              openReview={() => {
                regional.startSurvey()
                setExpanded(false)
              }}
              draw={draw}
              open={(tool) => {
                pending.current = tool
                close()
              }}
              expand={() => setExpanded(true)}
            />
          )}
          <FieldGroup.Section title="Show on map">
            <ListItem onPress={toggleNotes} trailing={check(showNotes)}>
              Field notes and photos
            </ListItem>
            {w.inField ? (
              <ListItem onPress={togglePacks} trailing={check(showPacks)}>
                Field packs
              </ListItem>
            ) : null}
          </FieldGroup.Section>
          {!w.inField && !w.projectFrame && (w.layers.length || w.extras.network || w.extras.explorer) ? (
            <DatasetLayers w={w} options />
          ) : null}
        </>
      )}
    </Sheet>
  )
}
