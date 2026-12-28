import { useState } from 'react'
import { ListItem, Text } from '@expo/ui'
import { Alert } from 'react-native'
import * as Sharing from 'expo-sharing'
import { addProjectMap, mapBounds, mapSize, maxMaps, withoutMap, type ProjectMap } from '@/lib/fieldNotes/projectMaps'
import type { MapCamera } from '@/lib/mapApps/links'
import { writeExport } from '../storage/expoStorage'
import { Choice, Input } from './Fields'
import { discardProjectMap, fromArea, fromPage, pickProjectPdf, stageMap } from './projectMapFiles'
import type { ProjectProps } from './OfflineProject'
import { readDocument } from '../native/documents'
import { gridRange, gridSpacing } from '@/lib/fieldNotes/elevationGrid'
import { RasterProgress } from './SheetLibrary'
import { sheetLabel } from './sheets'
import { RowContent } from '../components/native/RowContent'

export function focusMap(m: ProjectMap): MapCamera {
  const [w, s, e, n] = mapBounds(m)
  const lat = (s + n) / 2
  return {
    lng: (w + e) / 2,
    lat,
    z: Math.max(1, Math.min(19, Math.log2(200 / Math.max(e - w, (n - s) / Math.cos((lat * Math.PI) / 180))))),
  }
}
export function ProjectBasemaps({ assets, state, set, show, busy, run, tiff }: ProjectProps) {
  const [open, toggle] = useState(false)
  const [resolution, setResolution] = useState('standard')
  const [page, number] = useState('1')
  const areas = state.areas?.filter((a) => a.tiles) ?? [],
    sheets = state.sheets ?? []
  const [choice, choose] = useState('')
  const options = [
    ...areas.map((a) => ({ value: a.id, label: 'Streets · ' + a.name })),
    ...sheets.map((s) => ({ value: s.id, label: sheetLabel(s) })),
  ]
  const id = choice || options[0]?.value
  const maps = assets.maps ?? []
  async function add(map?: ProjectMap) {
    if (!map) return
    const next = addProjectMap(assets, map)
    await stageMap(map)
    set(next)
    show(focusMap(map))
  }
  async function attach() {
    const area = areas.find((a) => a.id === id),
      sheet = sheets.find((s) => s.id === id)
    if (area) await add(await fromArea(area))
    else if (sheet) await add(await fromPage(sheet))
    else throw Error('Choose a saved street area, PDF sheet or GeoTIFF.')
  }
  function item(m: ProjectMap, i: number) {
    return (
      <ListItem
        key={'map-' + i}
        testID={'project-map-' + i}
        onPress={
          busy
            ? undefined
            : () => {
                set({ ...assets, activeMap: i })
                show(focusMap(m))
              }
        }
      >
        {(i === assets.activeMap ? '✓ ' : '') +
          m.name +
          (m.kind === 'geotiff' && m.elevation
            ? ' · ' + gridRange(m.elevation.grid) + ' · ' + gridSpacing(m.elevation.grid)
            : '') +
          (m.kind === 'pdf' ? ' · page ' + m.registration.page + (m.quadrants ? ' · high resolution' : '') : '') +
          ' · ' +
          (mapSize(m) / 1e6).toFixed(1) +
          ' MB'}
      </ListItem>
    )
  }
  return (
    <>
      <ListItem testID="project-maps" onPress={() => toggle(!open)}>
        {open ? 'Hide offline maps' : 'Offline maps · ' + maps.length}
      </ListItem>
      {open ? (
        <>
          {maps.map(item)}
          {(assets.activeMap ?? -1) >= 0 ? (
            <ListItem onPress={() => set({ ...assets, activeMap: -1 })}>Use device basemap</ListItem>
          ) : null}
          {maps.map((m, i) => (
            <ListItem
              key={'remove-map-' + i}
              onPress={
                busy
                  ? undefined
                  : () =>
                      Alert.alert(m.name, 'Remove this map from the current project?', [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Remove',
                          style: 'destructive',
                          onPress: () => {
                            set(withoutMap(assets, i))
                            discardProjectMap(m)
                          },
                        },
                      ])
              }
            >
              {'Remove map ' + (i + 1)}
            </ListItem>
          ))}
          {maps.map((m, i) =>
            m.kind === 'pdf' && m.source ? (
              <ListItem
                key={'pdf-' + i}
                onPress={() =>
                  void run(async () => {
                    const uri = await writeExport('Field-map-' + Date.now() + '.pdf', m.source!)
                    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' })
                  })
                }
              >
                {'Save original PDF · ' + m.name}
              </ListItem>
            ) : null,
          )}
          {maps.length < maxMaps ? (
            <>
              {options.length ? (
                <>
                  <RowContent>
                    <Choice label="Saved map" options={options} value={id} change={choose} />
                  </RowContent>
                  <ListItem testID="attach-map" onPress={busy ? undefined : () => void run(attach)}>
                    Add saved map
                  </ListItem>
                </>
              ) : null}
              <ListItem
                testID="add-project-tiff"
                onPress={busy ? undefined : () => void run(async () => add(await readDocument('tiff', tiff.render)))}
              >
                Add GeoTIFF…
              </ListItem>
              {tiff.task ? <RasterProgress task={tiff.task} /> : null}
              <RowContent>
                <Text>
                  GeoTIFFs and saved sheets include a registered image and any elevation samples. Adding a PDF file
                  below includes the entire original document.
                </Text>
                <Choice
                  label="PDF resolution"
                  options={[
                    { value: 'standard', label: 'Standard · up to 9 MP' },
                    { value: 'high', label: 'High · 4 tiles, up to 36 MP' },
                  ]}
                  value={resolution}
                  change={setResolution}
                />
                <Input label="PDF page number" max={2} initial={page} change={number} />
              </RowContent>
              <ListItem
                testID="add-project-pdf"
                onPress={
                  busy
                    ? undefined
                    : () => void run(async () => add(await pickProjectPdf(Number(page), resolution === 'high')))
                }
              >
                Add georeferenced PDF…
              </ListItem>
            </>
          ) : null}
        </>
      ) : null}
    </>
  )
}
