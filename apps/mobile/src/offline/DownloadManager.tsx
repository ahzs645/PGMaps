import { FieldGroup, ListItem, Picker, Text } from '@expo/ui'
import { DangerButton } from '../components/native/DangerButton'
import { Progress } from '../components/native/Progress'
import { checkSummary } from './progress'
import { Alert } from 'react-native'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Place } from '@/lib/mapApps/places'
import { mapApp } from '@/lib/mapApps/catalogue'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { Supporting } from '../components/native/Supporting'
import type { Workspace } from '../maps/useMapWorkspace'
import { firstZoom, offlineBasemap, sizeLabel, type Area } from './area'
import { DownloadAction, TransferStatus, type DownloadActionProps } from './DownloadPanels'
import { availableSpace, downloadFiles, readArea } from './files'
import { useUpdateChecks } from './useUpdateChecks'
import { PackDetail } from './PackDetail'
import { dataDate, freshness, inventory, type DataDate, type InventoryOrder } from './inventory'

export type DownloadsLinkProps = DownloadActionProps &
  Pick<Workspace, 'setPanel' | 'skiCopies' | 'openSki'> & {
    downloads: Pick<Workspace['downloads'], 'areas'>
  }
export function DownloadsLink({ w }: { w: DownloadsLinkProps }) {
  const { areas } = w.downloads
  const bytes = [...areas, ...w.skiCopies].reduce((n, a) => n + a.bytes, 0)
  const count = areas.length + w.skiCopies.length
  return (
    <FieldGroup.Section>
      <ListItem
        testID="manage-downloads"
        trailing={<RowIcon name={ROW_ICONS.forward} tone="muted" />}
        leading={<RowIcon name={ROW_ICONS.offline} />}
        onPress={() => w.setPanel('downloads')}
        supportingText={
          <Supporting>
            {count
              ? count + (count === 1 ? ' download' : ' downloads') + ' · ' + sizeLabel(bytes) + ' on this device'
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
// The list and its pushed detail share the same checks, sort and inventory.
export function useDownloadPages(w: Workspace) {
  const enabled = w.panel === 'downloads'
  const opened = w.downloadId
  const { areas, remove, offline } = w.downloads
  const { checks, running, refresh, batch } = useUpdateChecks(areas, !!offline, w.downloads.checks, enabled)
  const [order, sort] = useState<InventoryOrder>('new')
  const [now, tick] = useState(() => new Date())
  useEffect(() => {
    if (!enabled) return
    tick(new Date())
    const timer = setInterval(() => tick(new Date()), 60000)
    return () => clearInterval(timer)
  }, [enabled])
  // Recover dates from older downloads lazily, one at a time, while the manager is open.
  const [legacyDates, setDates] = useState<Record<string, DataDate>>({})
  useEffect(() => {
    if (!enabled) return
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
  }, [areas, enabled])
  const entries = useMemo(
    () => (enabled ? areas.map((a) => (legacyDates[a.id] ? { ...a, dataDate: legacyDates[a.id] } : a)) : []),
    [enabled, areas, legacyDates],
  )
  const summary = useMemo(
    () => (enabled ? inventory(entries, now, order, checks) : undefined),
    [enabled, entries, now, order, checks],
  )
  const free = useMemo(() => (enabled ? availableSpace() : undefined), [enabled, areas, now])
  // A check can move a download out of the Updates filter while its detail is open.
  const area = opened ? entries.find((a) => a.id === opened) : undefined
  const files = useMemo(() => (area ? downloadFiles(area) : undefined), [area])
  const depth = w.history?.path.length
  useEffect(() => {
    if (enabled && opened && !area && depth) w.popPage(depth - 1)
  }, [enabled, opened, area, depth, w.popPage])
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
  if (!summary) return
  if (w.downloads.progress) return { list: <TransferStatus w={w} name={w.downloads.jobName} /> }
  const { rows, review } = summary
  const count = areas.length + w.skiCopies.length
  const bytes = summary.bytes + w.skiCopies.reduce((n, h) => n + h.bytes, 0)
  const updated = areas.filter((a) => checks.get(a.id)?.changed).length
  let detail: ReactNode
  if (area) {
    const a = area
    const item = freshness(a, now)
    const backgrounds = a.tiles ? [] : areas.filter((entry) => entry.tiles && downloadFiles(entry))
    const automatic = !a.tiles && offlineBasemap({ ...a, basemapId: undefined }, backgrounds)
    const checked = checks.get(a.id)
    detail = (
      <>
        <FieldGroup.Section title={mapApp(a.mode).title}>
          <Text textStyle={{ fontSize: 19, fontWeight: '600' }}>{a.name}</Text>
          <Text>{contents(a) + ' · ' + sizeLabel(a.bytes)}</Text>
          {!a.tiles && a.coverage ? <Text>{a.coverage}</Text> : null}
          <Text>{'Downloaded ' + new Date(a.savedAt).toLocaleString()}</Text>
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
        {a.tiles ? (
          <FieldGroup.Section title="Street basemap">
            <Text>
              {(a.coverage ?? 'Map view') + (a.detail ? ' · Zoom ' + firstZoom(a.detail) + '–' + a.detail : '')}
            </Text>
            <Text>{'Saved edition · ' + (a.basemapVersion ?? 'Unknown')}</Text>
            {checked?.basemap?.edition ? <Text>{'Published edition · ' + checked.basemap.edition}</Text> : null}
          </FieldGroup.Section>
        ) : (
          <FieldGroup.Section title="Offline basemap">
            {backgrounds.length ? (
              <Picker
                accessibilityLabel="Offline basemap"
                selectedValue={a.basemapId ?? 'auto'}
                onValueChange={(id: string) => void w.downloads.chooseBasemap(a, id === 'auto' ? undefined : id)}
              >
                <Picker.Item label={'Automatic · ' + (automatic ? automatic.name : 'Plain background')} value="auto" />
                <Picker.Item label="Plain background" value="none" />
                {backgrounds.map((b) => (
                  <Picker.Item key={b.id} label={b.name} value={b.id} />
                ))}
              </Picker>
            ) : null}
            <ListItem onPress={() => w.prepareMap('explorer', true)}>Download basemap</ListItem>
            <FieldGroup.SectionFooter>
              <Text>Reuse a saved basemap across downloads. Streets appear only inside its coverage.</Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
        )}
        <PackDetail area={a} downloads={w.downloads} now={now} />
        <FieldGroup.Section title={a.records ? 'Data freshness' : 'Basemap updates'}>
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
          {offline ? (
            <Text>Return to an online map to check for updates.</Text>
          ) : !batch ? (
            <ListItem
              testID="check-download"
              leading={<RowIcon name={ROW_ICONS.update} />}
              onPress={() => refresh(a.id)}
            >
              Check for updates
            </ListItem>
          ) : null}
          {a.note ? <Text>{a.note}</Text> : null}
          <FieldGroup.SectionFooter>
            <Text>Snapshots stay as downloaded. To update, open the online map and save a new copy.</Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
        <FieldGroup.Section title="Storage">
          {files?.records ? <Text>{'Data · ' + sizeLabel(files.records)}</Text> : null}
          {files?.basemap ? <Text>{'Basemap and labels · ' + sizeLabel(files.basemap)}</Text> : null}
          {files?.pack ? <Text>{'Terrain and conditions · ' + sizeLabel(files.pack)}</Text> : null}
          <DangerButton label="Remove download…" testID="remove-download" onPress={() => confirm(a)} />
        </FieldGroup.Section>
      </>
    )
  }
  const list = (
    <>
      {w.downloads.pending.map((job) => (
        <FieldGroup.Section key={job.id} title="Paused download">
          <ListItem
            testID="resume-download"
            onPress={() => void w.downloads.resume(job.id)}
            supportingText={
              <Supporting>{job.done + ' of ' + job.total + ' tiles · ' + sizeLabel(job.bytes)}</Supporting>
            }
          >
            {'Resume ' + job.name}
          </ListItem>
          <DangerButton
            label="Discard partial files…"
            onPress={() =>
              Alert.alert('Discard partial download?', job.name, [
                { text: 'Keep', style: 'cancel' },
                { text: 'Discard', style: 'destructive', onPress: () => w.downloads.discard(job.id) },
              ])
            }
          />
        </FieldGroup.Section>
      ))}
      <FieldGroup.Section title="Storage on this device">
        <ListItem
          leading={<RowIcon name={ROW_ICONS.offline} />}
          supportingText={
            <Supporting>
              {[count + (count === 1 ? ' download' : ' downloads'), free != null ? sizeLabel(free) + ' available' : '']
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
              onPress={() => refresh()}
            >
              Check for updates
            </ListItem>
          )
        ) : null}
        <DownloadAction w={w} />
      </FieldGroup.Section>
      <SkiDownloads w={w} />
      {areas.length ? (
        <FieldGroup.Section title="Offline maps and data">
          <Picker accessibilityLabel="Order downloads" selectedValue={order} onValueChange={sort}>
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
              trailing={
                offline?.id === a.id ? (
                  <RowIcon name={ROW_ICONS.selected} />
                ) : (
                  <RowIcon name={ROW_ICONS.forward} tone="muted" />
                )
              }
              supportingText={
                <Supporting>
                  {new Date(a.savedAt).toLocaleDateString() +
                    ' · ' +
                    sizeLabel(a.bytes) +
                    ' · ' +
                    (checks.get(a.id)?.changed ? 'Update available' : label + (check ? ' · Review' : ''))}
                </Supporting>
              }
              onPress={() => w.showDownload(a.id)}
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
      ) : w.skiCopies.length ? null : (
        <FieldGroup.Section>
          <Text>
            Download the current view or save a profile, station history, schedule, story or report trend from its tool.
          </Text>
        </FieldGroup.Section>
      )}
    </>
  )
  return { list, detail }
}

export function SkiDownloads({ w, search = '' }: { w: Pick<Workspace, 'skiCopies' | 'openSki'>; search?: string }) {
  const copies = w.skiCopies.filter((h) => ('ski hills ' + h.name).toLowerCase().includes(search.toLowerCase()))
  if (!copies.length) return null
  return (
    <FieldGroup.Section title="Ski Hills">
      {copies.map((h) => (
        <ListItem
          key={h.id}
          testID={'saved-ski-' + h.id}
          leading={<RowIcon name={ROW_ICONS.offline} />}
          supportingText={<Supporting>{'Trail map, 3D terrain and ride · ' + sizeLabel(h.bytes)}</Supporting>}
          onPress={() => w.openSki(h.id)}
        >
          {h.name}
        </ListItem>
      ))}
      <FieldGroup.SectionFooter>
        <Text>Open a hill to ride it. Tap its name on the map to update or remove the saved copy.</Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
