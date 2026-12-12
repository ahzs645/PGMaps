import { FieldGroup, ListItem, Picker, Text } from '@expo/ui'
import { Progress } from '../components/native/Progress'
import { checkSummary } from './progress'
import { Alert } from 'react-native'
import { useEffect, useMemo, useState } from 'react'
import type { Place } from '@/lib/mapApps/places'
import { mapApp } from '@/lib/mapApps/catalogue'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { Supporting } from '../components/native/Supporting'
import type { Workspace } from '../maps/useMapWorkspace'
import { sizeLabel, type Area } from './area'
import { DownloadAction } from './DownloadPanels'
import { availableSpace, downloadFiles, readArea } from './files'
import { useUpdateChecks } from './useUpdateChecks'
import { dataDate, inventory, type DataDate, type InventoryOrder } from './inventory'

export function DownloadsLink({ w }: { w: Workspace }) {
  const { areas } = w.downloads
  const bytes = areas.reduce((n, a) => n + a.bytes, 0)
  return (
    <FieldGroup.Section>
      <ListItem
        testID="manage-downloads"
        leading={<RowIcon name={ROW_ICONS.offline} />}
        onPress={() => w.setPanel('downloads')}
        supportingText={
          <Supporting>
            {areas.length
              ? areas.length +
                (areas.length === 1 ? ' download' : ' downloads') +
                ' · ' +
                sizeLabel(bytes) +
                ' on this device'
              : 'Offline maps, schedules and data'}
          </Supporting>
        }
      >
        Downloads
      </ListItem>
      <DownloadAction w={w} />
    </FieldGroup.Section>
  )
}

function contents(a: Area) {
  return [
    a.records ? a.records.toLocaleString() + (a.records === 1 ? ' record' : ' records') : '',
    a.tiles ? a.tiles.toLocaleString() + ' tiles' : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
export function DownloadManager({ w }: { w: Workspace }) {
  const { areas, remove, offline } = w.downloads
  const { checks, running, refresh, batch } = useUpdateChecks(areas, !!offline, w.downloads.checks)
  const updated = areas.filter((a) => checks.get(a.id)?.changed).length
  const [order, sort] = useState<InventoryOrder>('new')
  const [opened, expand] = useState<string>()
  const [now, tick] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => tick(new Date()), 60000)
    return () => clearInterval(timer)
  }, [])
  // Recover dates from older downloads lazily, one at a time, while the manager is open.
  const [legacyDates, setDates] = useState<Record<string, DataDate>>({})
  useEffect(() => {
    let cancelled = false
    async function loadDates() {
      const updates: Record<string, DataDate> = {}
      for (const a of areas) {
        if (cancelled) return
        if (!a.records || a.dataDate || !['air', 'transit', 'crime', 'drought'].includes(a.mode)) continue
        try {
          const when = dataDate((await readArea(a)).places)
          if (when) updates[a.id] = when
        } catch {
          /* The detail panel shows missing files and lets the user remove the entry. */
        }
      }
      if (!cancelled && Object.keys(updates).length) setDates(updates)
    }
    void loadDates()
    return () => {
      cancelled = true
    }
  }, [areas])
  const { rows, review, bytes } = useMemo(
    () =>
      inventory(
        areas.map((a) => (legacyDates[a.id] ? { ...a, dataDate: legacyDates[a.id] } : a)),
        now,
        order,
        checks,
      ),
    [areas, now, order, legacyDates, checks],
  )
  const free = useMemo(() => availableSpace(), [areas, now])
  const item = rows.find(({ area }) => area.id === opened)
  const files = useMemo(() => (item ? downloadFiles(item.area) : undefined), [item])
  // Look up only the open guide. Older downloads may predate guide metadata.
  const area = areas.find((a) => a.id === opened)
  const [guide, setGuide] = useState<{ area: Area; place: Place }>()
  useEffect(() => {
    if (area?.mode !== 'projects' || !area.records) return
    let cancelled = false
    void readArea(area)
      .then(({ places }) => {
        if (!cancelled && places[0]?.project) setGuide({ area, place: places[0] })
      })
      .catch(() => {
        /* An unreadable guide can still be removed or replaced from the catalogue. */
      })
    return () => {
      cancelled = true
    }
  }, [area])
  const project = guide && guide.area === area ? guide.place : undefined
  function confirm(a: Area) {
    Alert.alert(
      'Remove ' + a.name + '?',
      'This frees ' + sizeLabel(a.bytes) + '. Field notes, photos and favourites stay on this device.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => void remove(a) },
      ],
    )
  }
  if (item) {
    const a = item.area
    const checked = checks.get(a.id)
    return (
      <>
        <FieldGroup.Section>
          <ListItem
            testID="back-downloads"
            leading={<RowIcon name={ROW_ICONS.offline} />}
            onPress={() => expand(undefined)}
          >
            All downloads
          </ListItem>
        </FieldGroup.Section>
        <FieldGroup.Section title={mapApp(a.mode).title}>
          <Text textStyle={{ fontSize: 19, fontWeight: '600' }}>{a.name}</Text>
          <Text>{contents(a) + ' · ' + sizeLabel(a.bytes)}</Text>
          {files ? (
            <ListItem
              testID="open-download"
              leading={<RowIcon name={ROW_ICONS.open} />}
              onPress={() => w.useArea(a, w.inField && !!a.tiles && !a.records)}
            >
              Open offline
            </ListItem>
          ) : (
            <Text>Missing download files. Reopen the online map to save a new copy.</Text>
          )}
          <ListItem
            testID="live-download"
            leading={<RowIcon name={ROW_ICONS.online} />}
            onPress={() =>
              w.open(
                a.mode,
                a.camera,
                project
                  ? { mode: a.mode, camera: a.camera, title: project.title, project: project.project }
                  : undefined,
              )
            }
          >
            {project ? 'View online project' : 'View online map'}
          </ListItem>
        </FieldGroup.Section>
        <FieldGroup.Section title="Data freshness">
          {batch && !offline ? (
            <>
              <Text>{'Checking for updates · ' + batch.done + ' of ' + batch.total}</Text>
              <Progress value={batch.done / batch.total} />
            </>
          ) : checked ? (
            <>
              <Text textStyle={{ fontWeight: '600' }}>{checked.label}</Text>
              <Text>{checked.detail}</Text>
              <Text>{'Checked ' + new Date(checked.at).toLocaleString()}</Text>
            </>
          ) : (
            <Text>{running ? 'Checking versions…' : 'No version check yet.'}</Text>
          )}
          <Text textStyle={{ fontWeight: '600' }}>{item.label}</Text>
          {project?.facts?.guide?.updated ? <Text>{'Project edition · ' + project.facts.guide.updated}</Text> : null}
          {item.source ? <Text>{item.source}</Text> : null}
          <Text>{'Downloaded ' + new Date(a.savedAt).toLocaleString()}</Text>
          {a.note ? <Text>{a.note}</Text> : null}
          <FieldGroup.SectionFooter>
            <Text>Snapshots stay as downloaded. To update, open the online map and save a new copy.</Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
        <FieldGroup.Section title="Storage">
          {files?.records ? <Text>{'Data · ' + sizeLabel(files.records)}</Text> : null}
          {files?.basemap ? <Text>{'Basemap and labels · ' + sizeLabel(files.basemap)}</Text> : null}
          <ListItem testID="remove-download" onPress={() => confirm(a)}>
            Remove download…
          </ListItem>
        </FieldGroup.Section>
      </>
    )
  }
  return (
    <>
      <FieldGroup.Section title="Storage on this device">
        <ListItem
          leading={<RowIcon name={ROW_ICONS.offline} />}
          supportingText={
            <Supporting>
              {[
                areas.length + (areas.length === 1 ? ' download' : ' downloads'),
                free != null ? sizeLabel(free) + ' available' : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </Supporting>
          }
        >
          {sizeLabel(bytes) + ' used'}
        </ListItem>
        {areas.length ? (
          offline ? (
            <Text>Version checks pause while using an offline map.</Text>
          ) : batch ? (
            <>
              <ListItem
                testID="checking-updates"
                leading={<RowIcon name={ROW_ICONS.update} />}
                supportingText={<Supporting>{batch.done + ' of ' + batch.total + ' checked'}</Supporting>}
              >
                Checking for updates…
              </ListItem>
              <Progress value={batch.done / batch.total} />
            </>
          ) : (
            <ListItem
              testID="refresh-check"
              leading={<RowIcon name={ROW_ICONS.update} />}
              supportingText={
                checks.size ? <Supporting>{checkSummary(areas.map((a) => checks.get(a.id)))}</Supporting> : undefined
              }
              onPress={refresh}
            >
              Check for updates
            </ListItem>
          )
        ) : null}
        <DownloadAction w={w} />
      </FieldGroup.Section>
      {areas.length ? (
        <FieldGroup.Section title="Offline maps and data">
          <Picker
            accessibilityLabel="Order downloads"
            selectedValue={order}
            onValueChange={(value: InventoryOrder) => {
              sort(value)
              expand(undefined)
            }}
          >
            <Picker.Item value="new" label="Newest first" />
            <Picker.Item value="old" label="Oldest first" />
            <Picker.Item value="size" label="Largest first" />
            <Picker.Item value="updates" label={'Updates available (' + updated + ')'} />
            <Picker.Item value="review" label={'Review age (' + review + ')'} />
          </Picker>
          {!rows.length ? (
            <Text>{order === 'updates' ? 'No updates detected.' : 'No downloads need review.'}</Text>
          ) : null}
          {rows.map(({ area: a, label, review: check }, i) => (
            <ListItem
              key={a.id}
              testID={'download-' + i}
              leading={<RowIcon name={check ? ROW_ICONS.restart : a.tiles ? ROW_ICONS.place : ROW_ICONS.open} />}
              trailing={offline?.id === a.id ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
              supportingText={
                <Supporting>
                  {sizeLabel(a.bytes) +
                    ' · ' +
                    (checks.get(a.id)?.changed ? 'Update available' : label + (check ? ' · Review' : ''))}
                </Supporting>
              }
              onPress={() => expand(a.id)}
            >
              {a.name}
            </ListItem>
          ))}
          <FieldGroup.SectionFooter>
            <Text>
              Review flags past timetables, station readings at least 24 hours old and other downloads after 30 days.
              Save dates may be newer than source data.
            </Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
      ) : (
        <FieldGroup.Section>
          <Text>
            Download the current view or save a profile, station history, schedule, story or report trend from its tool.
          </Text>
        </FieldGroup.Section>
      )}
    </>
  )
}
