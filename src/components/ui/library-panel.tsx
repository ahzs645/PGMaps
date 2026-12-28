/**
 * The personal library as a panel (docs/library-and-sharing.md): folders, lists, search, filter and
 * sort; select items to show them on the map; rename, move, delete; share a list as a link or a
 * file; import a link or a file. Opt-in and shared: a page puts it in its sidebar and draws what
 * `onShow` hands it with `MapLibraryLayer`. Importing previews first and saving is one optional
 * click: the person can look at a share on the map without keeping it.
 */
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Download,
  Eye,
  FileUp,
  Footprints,
  Hexagon,
  Link2,
  ListPlus,
  MapPin,
  Route as RouteIcon,
  Share2,
  StickyNote,
  X,
} from 'lucide-react'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { ActionMenu, type ActionMenuItem } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FileButton } from '@/components/ui/file-button'
import { FORM_INPUT_CLASS, StyledSelect } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useClipboardText } from '@/hooks/useClipboardText'
import { downloadText } from '@/lib/download'
import { TrailBrowser, type useTrailWorkspace } from './library-trails'
import { isViewpoint, VIEWPOINT } from '@/lib/library/trailItems'
import { trailAddress } from '@/lib/library/links/trailDownload'
import { itemsToGeoJson } from '@/lib/library/files'
import { libraryGpx } from '@/lib/library/gpxExport'
import {
  LIBRARY_KINDS,
  LIBRARY_KIND_LABELS,
  MAX_NOTES_LENGTH,
  itemLabel,
  listItems,
  visitSummary,
  type LibraryItem,
  type LibraryKind,
  type LibraryList,
  type LibraryRecords,
} from '@/lib/library/model'
import { LIBRARY_SORTS, LIBRARY_SORT_LABELS, queryItems, type LibrarySort } from '@/lib/library/query'
import { describeImport, listShareFile, shareFileName, shareList } from '@/lib/library/share'
import { itemStats } from '@/lib/library/stats'
import type { LibraryStore } from '@/lib/library/store'
import {
  pendingFromFile,
  pendingFromAddress,
  useLibraryRecords,
  type PendingImport,
} from '@/lib/library/web/useLibrary'
import { webLibrary } from '@/lib/library/web/indexedDbBackend'
import { listToShare } from '@/lib/library/privacy'
import { describeLeftOut, isPrivate } from '@/lib/share/privacy'
import { useSharePrivacy } from '@/hooks/useSharePrivacy'
import { PhoneCode } from '@/components/ui/phone-code'
import { SharePrivacyControl } from '@/components/ui/share-privacy'
import { cn } from '@/lib/utils'
import type { MapLibraryItem } from './map-library-layer'

const KIND_ICONS: Record<LibraryKind, typeof MapPin> = {
  route: RouteIcon,
  track: Footprints,
  area: Hexagon,
  waypoint: MapPin,
  note: StickyNote,
}

const ALL = '__all'
const TOP = '__top'

export interface LibraryPanelProps {
  trailTools?: ReturnType<typeof useTrailWorkspace>
  startOnTrails?: boolean
  store?: LibraryStore
  /** `[lng, lat]` for the Nearest sort, usually the map's centre. */
  near?: [number, number]
  /** Draw these on the map (`MapLibraryLayer`); an empty array clears it. */
  onShow: (items: MapLibraryItem[], label: string) => void
  /** A page's own action on a list, such as "Open in planner". */
  listAction?: { label: string; onSelect: (list: LibraryList, items: LibraryItem[]) => void }
  /** A share opened from the page's address, waiting for the person. */
  incoming?: PendingImport | null
  onIncomingDone?: () => void
  className?: string
}

function kmText(metres: number) {
  return metres >= 10000 ? `${(metres / 1000).toFixed(0)} km` : `${(metres / 1000).toFixed(1)} km`
}

function itemDetail(item: LibraryItem, folders: ReadonlyMap<string, string>): string {
  const parts: string[] = [LIBRARY_KIND_LABELS[item.kind]]
  const stats = itemStats(item)
  if (stats) {
    parts.push(kmText(stats.lengthMetres))
    if (stats.gainMetres != null) parts.push(`+${Math.round(stats.gainMetres)} m`)
  }
  if (item.folderId && folders.get(item.folderId)) parts.push(folders.get(item.folderId)!)
  if (item.tags.length) parts.push(item.tags.map((t) => `#${t}`).join(' '))
  if (item.visits?.length) parts.push(visitSummary(item.visits))
  return parts.join(' · ')
}

function previewItems(pending: PendingImport): MapLibraryItem[] {
  const entries = pending.kind === 'share' ? pending.plan.entries.map((e) => e.item) : pending.items
  return entries.map((item, index) => ({
    id: `preview-${index}`,
    kind: item.kind,
    title: item.title ?? '',
    geometry: (item.geometry ?? null) as MapLibraryItem['geometry'],
    ...(item.colour ? { colour: item.colour } : {}),
  }))
}

/** A share or file waiting for the person: what it holds, "Show on map", and saving as one optional click. */
export function LibraryImportPreview({
  pending,
  onShow,
  onSave,
  onDismiss,
  busy,
}: {
  pending: PendingImport
  onShow: () => void
  onSave: () => void
  onDismiss: () => void
  busy?: boolean
}) {
  const title = pending.kind === 'share' ? pending.plan.shared.name : pending.name
  const count = pending.kind === 'share' ? pending.plan.entries.length : pending.items.length
  const summary =
    pending.kind === 'share'
      ? describeImport(pending.plan)
      : `${count} ${count === 1 ? 'item' : 'items'}${pending.skipped ? ` · ${pending.skipped} could not be read` : ''}`
  const names = (pending.kind === 'share' ? pending.plan.entries.map((e) => e.item) : pending.items).slice(0, 6)
  return (
    <div className="rounded-lg border border-primary/40 bg-accent/30 p-3" data-testid="library-import-preview">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
            {pending.kind === 'share' ? 'Shared list' : 'File'}
          </div>
          <div className="truncate text-sm font-semibold">{title}</div>
          <div className="mt-0.5 text-xs text-muted-foreground">{summary}</div>
        </div>
        <Button variant="ghost" size="icon-xs" aria-label="Dismiss" onClick={onDismiss}>
          <X />
        </Button>
      </div>
      {pending.kind === 'share' && pending.plan.shared.description && (
        <p className="mt-2 whitespace-pre-line text-xs">{pending.plan.shared.description}</p>
      )}
      <ul className="mt-2 space-y-0.5 text-xs">
        {names.map((item, index) => {
          const Icon = KIND_ICONS[item.kind]
          return (
            <li key={index} className="flex items-center gap-1.5 truncate">
              <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="truncate">{item.title || LIBRARY_KIND_LABELS[item.kind]}</span>
            </li>
          )
        })}
        {count > names.length && <li className="text-muted-foreground">+ {count - names.length} more</li>}
      </ul>
      <p className="mt-2 text-2xs leading-4 text-muted-foreground">
        A share is a copy: saving adds it to this browser's library. Nothing is sent anywhere.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="xs" variant="outline" onClick={onShow}>
          <Eye /> Show on map
        </Button>
        <Button size="xs" onClick={onSave} disabled={busy} data-testid="library-import-save">
          {pending.kind === 'share' && pending.plan.replaces ? 'Update my copy' : 'Save to library'}
        </Button>
      </div>
    </div>
  )
}

/** An item's journal: check in now, with a note, and the visits before it. */
function LibraryJournal({
  item,
  busy,
  onCheckIn,
  onRemove,
}: {
  item: LibraryItem
  busy: boolean
  onCheckIn: (note: string) => Promise<void>
  onRemove: (at: string) => void
}) {
  const [note, setNote] = useState('')
  return (
    <div className="w-full space-y-2 border-t border-border pt-2 text-xs" data-testid="library-journal">
      <form
        className="space-y-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          void onCheckIn(note).then(() => setNote(''))
        }}
      >
        <textarea
          className={cn(FORM_INPUT_CLASS, 'min-h-14 text-xs')}
          value={note}
          maxLength={MAX_NOTES_LENGTH}
          placeholder="A note for this visit"
          aria-label={`Note for a visit to ${itemLabel(item)}`}
          onChange={(event) => setNote(event.target.value)}
        />
        <Button size="xs" type="submit" variant="outline" disabled={busy}>
          Check in now
        </Button>
      </form>
      {item.visits?.length ? (
        <ul className="space-y-1.5">
          {item.visits.map((visit) => (
            <li key={visit.at} className="flex items-start gap-1.5">
              <div className="min-w-0 flex-1">
                <div className="text-2xs text-muted-foreground">{new Date(visit.at).toLocaleString()}</div>
                {visit.note && <p className="whitespace-pre-line">{visit.note}</p>}
              </div>
              <ConfirmRemoveButton
                label="Delete this visit"
                question="Delete this visit?"
                confirmLabel="Delete"
                onConfirm={() => onRemove(visit.at)}
              />
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-2xs text-muted-foreground">
        Your journal stays on this device. Links and exports leave it out.
      </p>
    </div>
  )
}

export function LibraryPanel({
  store: given,
  trailTools,
  startOnTrails,
  near,
  onShow,
  listAction,
  incoming,
  onIncomingDone,
  className,
}: LibraryPanelProps) {
  const store = useMemo(() => given ?? webLibrary(), [given])
  const { records, error: loadError } = useLibraryRecords(store)
  const [view, setView] = useState<'items' | 'lists' | 'trails'>(trailTools && startOnTrails ? 'trails' : 'items')
  const [text, setText] = useState('')
  const [kind, setKind] = useState<LibraryKind | typeof ALL>(ALL)
  const [folder, setFolder] = useState<string>(ALL)
  const [sort, setSort] = useState<LibrarySort>('updated')
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [openListId, setOpenListId] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null)
  const [message, setMessage] = useState<{ tone: 'info' | 'error' | 'success'; text: ReactNode } | null>(null)
  const [localPending, setLocalPending] = useState<PendingImport | null>(null)
  const [pasted, setPasted] = useState('')
  const [busy, setBusy] = useState(false)
  const [newName, setNewName] = useState('')
  const [journalId, setJournalId] = useState<string | null>(null)
  const { copy } = useClipboardText()
  const [privacy] = useSharePrivacy()

  const pending = localPending ?? incoming ?? null
  const folders = useMemo(() => records?.folders ?? [], [records])
  const folderNames = useMemo(() => new Map(folders.map((f) => [f.id, f.name])), [folders])
  const lists = useMemo(() => records?.lists ?? [], [records])
  const openList = lists.find((list) => list.id === openListId) ?? null

  const run = useCallback(async (work: () => Promise<ReactNode | void>) => {
    setBusy(true)
    try {
      const done = await work()
      setMessage(done ? { tone: 'success', text: done } : null)
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setBusy(false)
    }
  }, [])

  const items = useMemo(() => {
    if (!records) return []
    return queryItems(records.items, {
      text,
      kinds: kind === ALL ? undefined : [kind],
      folderId: folder === ALL ? undefined : folder === TOP ? null : folder,
      sort: sort === 'distance' && !near ? 'updated' : sort,
      near,
    })
  }, [records, text, kind, folder, sort, near])

  const selectedItems = useMemo(
    () => (records?.items ?? []).filter((item) => selected.has(item.id)),
    [records, selected],
  )

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const show = (shown: LibraryItem[], label: string) => {
    onShow(shown, label)
    setMessage(shown.length ? null : { tone: 'info', text: 'Nothing to show.' })
  }

  const dismissPending = () => {
    setLocalPending(null)
    if (!localPending) onIncomingDone?.()
    onShow([], '')
  }

  const savePending = () =>
    run(async () => {
      if (!pending || !records) return
      let list: LibraryList
      if (pending.kind === 'share') list = await store.importList(pending.plan)
      else {
        const saved = await store.save(pending.items, { dedupe: true })
        list = await store.createList(pending.name, { itemIds: saved.map((s) => s.item.id) })
      }
      const fresh = await store.records()
      setLocalPending(null)
      if (pending === incoming) onIncomingDone?.()
      const savedItems = listItems(list, fresh.items)
      const inTrails =
        view === 'trails' && savedItems.some((i) => i.kind === 'route' || i.kind === 'track' || isViewpoint(i))
      setView(inTrails ? 'trails' : 'lists')
      setOpenListId(inTrails ? null : list.id)
      show(savedItems, list.name)
      return `Saved “${list.name}” to your library.`
    })

  const readFiles = (files: File[]) =>
    run(async () => {
      const file = files[0]
      if (!file || !records) return
      if (file.size > 8 * 1024 * 1024) throw Error('Choose a file up to 8 MB.')
      const next = pendingFromFile(
        file.name,
        new Uint8Array(await file.arrayBuffer()),
        records,
        new Date().toISOString(),
      )
      setLocalPending(next)
      onShow(previewItems(next), next.kind === 'share' ? next.plan.shared.name : next.name)
    })

  const readPasted = () =>
    run(async () => {
      if (!records || !pasted.trim()) return
      const link = trailAddress(pasted)
      try {
        const next = await pendingFromAddress(pasted.trim(), records)
        setLocalPending(next)
        setPasted('')
        onShow(previewItems(next), next.kind === 'share' ? next.plan.shared.name : next.name)
      } catch (error) {
        if (!link || !(error instanceof TypeError)) throw error
        throw Error(
          'This site could not be read directly. Open the source, then import its GPX file or saved hiking page.',
        )
      }
    })

  const shareListLink = (list: LibraryList) =>
    run(async () => {
      if (!records) return
      const shareId = await store.shareId(list.id)
      const shared = listToShare(list, await store.records(), shareId, privacy)
      if (!shared.items.length) throw Error('A private copy of this list has nothing in it to share.')
      const share = shareList(shared.list, shared, shared.shareId)
      if (share.kind === 'file') {
        setMessage({
          tone: 'info',
          text: 'This list is too large for a link. Download the file and send that instead.',
        })
        return
      }
      const copied = await copy(share.link)
      return (
        <span>
          {copied ? 'Link copied.' : 'Copy the link:'}{' '}
          {share.toleranceM > 0 &&
            `Lines were simplified by ${share.toleranceM} m to fit a link; send the file for full detail. `}
          {describeLeftOut(shared.left)}
          {!copied && (
            <input
              readOnly
              className={cn(FORM_INPUT_CLASS, 'mt-1 text-xs')}
              value={share.link}
              aria-label="Share link"
              onFocus={(event) => event.currentTarget.select()}
            />
          )}
          <PhoneCode link={share.link} />
        </span>
      )
    })

  const shareListFile = (list: LibraryList) =>
    run(async () => {
      const shareId = await store.shareId(list.id)
      const shared = listToShare(list, await store.records(), shareId, privacy)
      if (!shared.items.length) throw Error('A private copy of this list has nothing in it to share.')
      const file = listShareFile(shared.list, shared, shared.shareId)
      downloadText(file.text, file.name, 'application/json')
      return `Saved ${file.name}. Anyone who opens it in PGMaps gets a copy. ${describeLeftOut(shared.left)}`
    })

  const exportGpx = (selection: LibraryItem[], name: string) => {
    const { file, message } = libraryGpx(selection, name, privacy)
    setMessage(message ? { tone: 'info', text: message } : null)
    if (file) downloadText(file.text, file.name, file.mimeType)
  }

  const exportGeoJson = (list: LibraryList, records: LibraryRecords) => {
    const { items: shown, left } = listToShare(list, records, list.shareId ?? list.id, privacy)
    const leftOut = describeLeftOut(left)
    if (!shown.length) {
      setMessage({ tone: 'info', text: `Nothing to export. ${leftOut}` })
      return
    }
    if (leftOut) setMessage({ tone: 'info', text: leftOut })
    const base = shareFileName(list.name).replace(/\.pgmaps\.json$/, '')
    downloadText(
      `${JSON.stringify(itemsToGeoJson(shown, list.name), null, 1)}\n`,
      `${base}.geojson`,
      'application/geo+json',
    )
  }

  const moveItems = (ids: string[], folderId: string | null) =>
    run(async () => {
      await store.move(ids, folderId)
      return ids.length > 1 ? `Moved ${ids.length} items.` : undefined
    })

  const addItemsToList = (ids: string[], listId: string | 'new') =>
    run(async () => {
      if (listId === 'new') {
        const list = await store.createList(newName.trim() || 'New list', { itemIds: ids })
        setNewName('')
        return `Made the list “${list.name}”.`
      }
      const list = await store.addToList(listId, ids)
      return `Added to “${list.name}”.`
    })

  const itemMenu = (item: LibraryItem): ActionMenuItem[] => [
    { id: 'show', label: 'Show on map', onSelect: () => show([item], itemLabel(item)) },
    { id: 'gpx', label: 'Export GPX', disabled: !item.geometry, onSelect: () => exportGpx([item], itemLabel(item)) },
    ...(item.kind === 'waypoint'
      ? [
          {
            id: 'viewpoint',
            label: isViewpoint(item) ? 'Remove viewpoint label' : 'Mark as viewpoint',
            onSelect: () =>
              run(async () => {
                const tags = isViewpoint(item)
                  ? item.tags.filter((t) => t !== VIEWPOINT.toLowerCase())
                  : [VIEWPOINT, ...item.tags]
                await store.update(item.id, { tags })
                return 'Updated ' + itemLabel(item) + '.'
              }),
          },
        ]
      : []),
    { id: 'rename', label: 'Rename', onSelect: () => setRenaming({ id: item.id, value: item.title }) },
    {
      id: 'journal',
      label: 'Journal',
      description: 'When you were here, and notes only you see.',
      onSelect: () => setJournalId((open) => (open === item.id ? null : item.id)),
    },
    { type: 'label', id: 'move-label', label: 'Move to' },
    {
      id: 'move-top',
      label: 'Top level',
      radio: true,
      checked: item.folderId === null,
      onSelect: () => moveItems([item.id], null),
    },
    ...folders.map((f) => ({
      id: `move-${f.id}`,
      label: f.name,
      radio: true,
      checked: item.folderId === f.id,
      onSelect: () => moveItems([item.id], f.id),
    })),
    { type: 'separator', id: 'sep' },
    ...lists.map((list) => ({
      id: `add-${list.id}`,
      label: `Add to “${list.name}”`,
      disabled: list.itemIds.includes(item.id),
      onSelect: () => addItemsToList([item.id], list.id),
    })),
    { id: 'add-new', label: 'Add to a new list', onSelect: () => addItemsToList([item.id], 'new') },
    { type: 'separator', id: 'sep2' },
    {
      id: 'delete',
      label: 'Delete',
      tone: 'danger',
      onSelect: () =>
        run(async () => {
          await store.delete([item.id])
          setSelected((s) => new Set([...s].filter((id) => id !== item.id)))
          return `Deleted “${itemLabel(item)}”.`
        }),
    },
  ]

  const renameRow = (id: string, save: (value: string) => Promise<unknown>) =>
    renaming?.id === id ? (
      <form
        className="flex min-w-0 flex-1 gap-1"
        onSubmit={(event) => {
          event.preventDefault()
          const value = renaming.value
          setRenaming(null)
          void run(async () => void (await save(value)))
        }}
      >
        <input
          autoFocus
          className={cn(FORM_INPUT_CLASS, 'py-1 text-xs')}
          value={renaming.value}
          aria-label="New name"
          onChange={(event) => setRenaming({ id, value: event.target.value })}
          onKeyDown={(event) => event.key === 'Escape' && setRenaming(null)}
        />
        <Button size="xs" type="submit">
          Save
        </Button>
      </form>
    ) : null

  const itemRow = (item: LibraryItem, extra?: ReactNode) => {
    const Icon = KIND_ICONS[item.kind]
    return (
      <li
        key={item.id}
        className={cn(
          'flex flex-wrap items-center gap-2 rounded-md border px-2 py-1.5',
          selected.has(item.id) ? 'border-primary/60 bg-accent/40' : 'border-border',
        )}
        data-testid="library-item"
      >
        <input
          type="checkbox"
          className="size-3.5 shrink-0 accent-primary"
          checked={selected.has(item.id)}
          onChange={() => toggle(item.id)}
          aria-label={`Select ${itemLabel(item)}`}
        />
        <Icon className="size-4 shrink-0" style={{ color: item.colour ?? undefined }} aria-hidden="true" />
        {renameRow(item.id, (value) => store.update(item.id, { title: value })) ?? (
          <button
            type="button"
            className="min-w-0 flex-1 text-left"
            onClick={() => show([item], itemLabel(item))}
            title="Show on map"
          >
            <div className="truncate text-xs font-medium">{itemLabel(item)}</div>
            <div className="truncate text-2xs text-muted-foreground">{itemDetail(item, folderNames)}</div>
          </button>
        )}
        {extra}
        <ActionMenu label={`Options for ${itemLabel(item)}`} items={itemMenu(item)} />
        {journalId === item.id && (
          <LibraryJournal
            item={item}
            busy={busy}
            onCheckIn={(note) => run(async () => void (await store.checkIn(item.id, note)))}
            onRemove={(at) => void run(async () => void (await store.removeVisit(item.id, at)))}
          />
        )}
      </li>
    )
  }

  const listDetail = (list: LibraryList, records: LibraryRecords) => {
    const ordered = listItems(list, records.items)
    return (
      <div className="space-y-3" data-testid="library-list-detail">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon-xs" aria-label="Back to lists" onClick={() => setOpenListId(null)}>
            <ArrowLeft />
          </Button>
          {renameRow(list.id, (value) => store.updateList(list.id, { name: value })) ?? (
            <button
              type="button"
              className="min-w-0 flex-1 truncate text-left text-sm font-semibold"
              onClick={() => setRenaming({ id: list.id, value: list.name })}
              title="Rename"
            >
              {list.name}
            </button>
          )}
          <ConfirmRemoveButton
            label={`Delete the list ${list.name}`}
            question="Delete this list?"
            detail="Its items stay in your library."
            confirmLabel="Delete"
            onConfirm={() =>
              void run(async () => {
                await store.deleteList(list.id)
                setOpenListId(null)
                return `Deleted the list “${list.name}”.`
              })
            }
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button size="xs" variant="outline" onClick={() => show(ordered, list.name)} disabled={!ordered.length}>
            <Eye /> Show on map
          </Button>
          <Button
            size="xs"
            variant="outline"
            onClick={() => shareListLink(list)}
            disabled={!ordered.length || busy}
            data-testid="library-share-link"
          >
            <Link2 /> Copy link
          </Button>
          <ActionMenu
            label={`Share or export ${list.name}`}
            trigger={
              <span className="inline-flex items-center gap-1 text-xs">
                <Share2 className="size-3.5" /> More
              </span>
            }
            triggerClassName="h-7 rounded-md border border-input px-2"
            items={[
              {
                id: 'file',
                label: 'Download share file',
                description: 'A .pgmaps.json copy anyone can open in PGMaps.',
                onSelect: () => shareListFile(list),
              },
              { id: 'geojson', label: 'Export GeoJSON', onSelect: () => exportGeoJson(list, records) },
              { id: 'gpx', label: 'Export GPX', onSelect: () => exportGpx(ordered, list.name) },
            ]}
          />
          {listAction && (
            <Button size="xs" onClick={() => listAction.onSelect(list, ordered)} disabled={!ordered.length}>
              {listAction.label}
            </Button>
          )}
        </div>
        <SharePrivacyControl />
        {list.shareId && !isPrivate(privacy) && (
          <p className="text-2xs text-muted-foreground">
            Shared copies of this list update in place when people open a newer link.
          </p>
        )}
        {ordered.length ? (
          <ol className="space-y-1.5">
            {ordered.map((item, index) =>
              itemRow(
                item,
                <span className="flex shrink-0 items-center">
                  <Button
                    variant="ghost"
                    size="icon-2xs"
                    aria-label={`Move ${itemLabel(item)} up`}
                    disabled={index === 0}
                    onClick={() => void run(async () => void (await store.moveInList(list.id, item.id, index - 1)))}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-2xs"
                    aria-label={`Move ${itemLabel(item)} down`}
                    disabled={index === ordered.length - 1}
                    onClick={() => void run(async () => void (await store.moveInList(list.id, item.id, index + 1)))}
                  >
                    <ArrowDown />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-2xs"
                    aria-label={`Take ${itemLabel(item)} out of the list`}
                    onClick={() => void run(async () => void (await store.removeFromList(list.id, [item.id])))}
                  >
                    <X />
                  </Button>
                </span>,
              ),
            )}
          </ol>
        ) : (
          <p className="text-xs text-muted-foreground">Add items from the Items tab (⋯ → Add to).</p>
        )}
      </div>
    )
  }

  const trailLink = trailAddress(pasted)
  const imports = (
    <div className="space-y-1.5 border-b border-border pb-3">
      <div className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">Import</div>
      <div className="flex flex-wrap gap-1.5">
        <FileButton
          label="Import a file into the library"
          accept=".json,.geojson,.gpx,.kml,.fit,.tcx,.html,.htm"
          disabled={busy || !records}
          size="xs"
          onFiles={readFiles}
        >
          <FileUp /> {view === 'trails' ? 'Open GPX or shared list' : 'GPX, KML, GeoJSON, FIT, TCX or share file'}
        </FileButton>
      </div>
      <form
        className="flex gap-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          void readPasted()
        }}
      >
        <input
          className={cn(FORM_INPUT_CLASS, 'py-1 text-xs')}
          placeholder="GPX, trail page or share link"
          aria-label="Paste a share link"
          value={pasted}
          onChange={(event) => setPasted(event.target.value)}
        />
        <Button size="xs" type="submit" variant="outline" disabled={busy || !records || !pasted.trim()}>
          <Download /> {busy && pasted ? 'Opening…' : 'Open'}
        </Button>
      </form>
      {trailLink && (
        <p className="text-2xs text-muted-foreground">
          <a className="font-medium text-primary underline" target="_blank" rel="noreferrer" href={trailLink.url}>
            Open source
          </a>{' '}
          if the browser blocks this link. Import the downloaded GPX{trailLink.article ? ' or the saved HTML page' : ''}{' '}
          above.
        </p>
      )}
    </div>
  )

  return (
    <div className={cn('space-y-3', className)} data-testid="library-panel">
      {pending && (
        <LibraryImportPreview
          pending={pending}
          busy={busy}
          onShow={() =>
            onShow(previewItems(pending), pending.kind === 'share' ? pending.plan.shared.name : pending.name)
          }
          onSave={savePending}
          onDismiss={dismissPending}
        />
      )}
      {loadError && (
        <InlineAlert tone="error" title="The library could not be opened">
          {loadError}
        </InlineAlert>
      )}
      {message && <InlineAlert tone={message.tone}>{message.text}</InlineAlert>}

      {!trailTools?.active && (
        <SegmentedControl
          label="Library view"
          size="sm"
          value={view}
          onChange={(next) => {
            setView(next)
            setOpenListId(null)
          }}
          options={[
            { value: 'items', label: `Items${records ? ` (${records.items.length})` : ''}` },
            { value: 'lists', label: `Lists${records ? ` (${records.lists.length})` : ''}` },
            ...(trailTools ? [{ value: 'trails' as const, label: 'Trails' }] : []),
          ]}
        />
      )}
      {trailTools && !pending && view !== 'trails' && imports}
      {view === 'trails' && trailTools && records && !pending && (
        <TrailBrowser
          imports={imports}
          tools={trailTools}
          records={records}
          store={store}
          busy={busy}
          run={run}
          show={show}
          exportGpx={exportGpx}
        />
      )}

      {view === 'items' && (
        <div className="space-y-2">
          <input
            type="search"
            className={FORM_INPUT_CLASS}
            placeholder="Search names, notes and #tags"
            aria-label="Search the library"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <div className="grid grid-cols-3 gap-1.5">
            <StyledSelect
              aria-label="Kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as LibraryKind | typeof ALL)}
            >
              <option value={ALL}>All kinds</option>
              {LIBRARY_KINDS.map((k) => (
                <option key={k} value={k}>
                  {LIBRARY_KIND_LABELS[k]}
                </option>
              ))}
            </StyledSelect>
            <StyledSelect aria-label="Folder" value={folder} onChange={(e) => setFolder(e.target.value)}>
              <option value={ALL}>All folders</option>
              <option value={TOP}>Top level</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </StyledSelect>
            <StyledSelect aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as LibrarySort)}>
              {LIBRARY_SORTS.filter((s) => s !== 'distance' || near).map((s) => (
                <option key={s} value={s}>
                  {LIBRARY_SORT_LABELS[s]}
                </option>
              ))}
            </StyledSelect>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <ActionMenu
              label="Folders"
              align="start"
              trigger={<span className="text-xs">Folders…</span>}
              triggerClassName="h-7 rounded-md border border-input px-2"
              items={[
                {
                  id: 'new',
                  label: 'New folder',
                  onSelect: () =>
                    run(async () => {
                      const f = await store.createFolder(newName.trim() || 'New folder')
                      setNewName('')
                      setFolder(f.id)
                      return `Made the folder “${f.name}”.`
                    }),
                },
                folder !== ALL &&
                  folder !== TOP && {
                    id: 'rename',
                    label: `Rename “${folderNames.get(folder) ?? ''}”`,
                    onSelect: () => setRenaming({ id: folder, value: folderNames.get(folder) ?? '' }),
                  },
                folder !== ALL &&
                  folder !== TOP && {
                    id: 'delete',
                    label: `Delete “${folderNames.get(folder) ?? ''}”`,
                    description: 'Its items move to the top level.',
                    tone: 'danger',
                    onSelect: () =>
                      run(async () => {
                        await store.deleteFolder(folder)
                        setFolder(ALL)
                      }),
                  },
              ]}
            />
            <input
              className={cn(FORM_INPUT_CLASS, 'w-36 flex-1 py-1 text-xs')}
              placeholder="Name for a new folder or list"
              aria-label="Name for a new folder or list"
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
            />
          </div>
          {renaming && folderNames.has(renaming.id) && (
            <div className="flex items-center gap-1">
              {renameRow(renaming.id, (value) => store.renameFolder(renaming.id, value))}
            </div>
          )}

          <SharePrivacyControl />
          {selected.size > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-md bg-secondary px-2 py-1.5 text-xs">
              <span className="font-medium">{selected.size} selected</span>
              <Button size="2xs" variant="outline" onClick={() => show(selectedItems, `${selected.size} items`)}>
                <Eye /> Show
              </Button>
              <Button
                size="2xs"
                variant="outline"
                onClick={() =>
                  exportGpx(
                    selectedItems,
                    selectedItems.length === 1 ? itemLabel(selectedItems[0]) : 'PGMaps selection',
                  )
                }
              >
                <Download /> Export GPX
              </Button>
              <ActionMenu
                label="Add selected to a list"
                trigger={
                  <span className="inline-flex items-center gap-1">
                    <ListPlus className="size-3.5" /> List
                  </span>
                }
                triggerClassName="h-6 rounded-md border border-input bg-background px-2"
                items={[
                  ...lists.map((list) => ({
                    id: list.id,
                    label: list.name,
                    onSelect: () => addItemsToList([...selected], list.id),
                  })),
                  { id: 'new', label: 'New list', onSelect: () => addItemsToList([...selected], 'new') },
                ]}
              />
              <ActionMenu
                label="Move selected to a folder"
                trigger={<span>Move</span>}
                triggerClassName="h-6 rounded-md border border-input bg-background px-2"
                items={[
                  { id: 'top', label: 'Top level', onSelect: () => moveItems([...selected], null) },
                  ...folders.map((f) => ({ id: f.id, label: f.name, onSelect: () => moveItems([...selected], f.id) })),
                ]}
              />
              <ConfirmRemoveButton
                label="Delete the selected items"
                question={`Delete ${selected.size} ${selected.size === 1 ? 'item' : 'items'}?`}
                detail="They leave every list too."
                confirmLabel="Delete"
                onConfirm={() =>
                  void run(async () => {
                    await store.delete([...selected])
                    setSelected(new Set())
                  })
                }
              />
              <Button size="2xs" variant="ghost" onClick={() => setSelected(new Set())}>
                Clear
              </Button>
            </div>
          )}

          {records && !records.items.length ? (
            <p className="text-xs leading-5 text-muted-foreground">
              Nothing saved yet. Save a route, area or waypoint from a planner, or import a GPX, KML or GeoJSON file.
            </p>
          ) : (
            <ul className="space-y-1.5">{items.map((item) => itemRow(item))}</ul>
          )}
          {records && records.items.length > 0 && !items.length && (
            <p className="text-xs text-muted-foreground">Nothing matches.</p>
          )}
        </div>
      )}

      {view === 'lists' && records && (
        <div className="space-y-2">
          {openList ? (
            listDetail(openList, records)
          ) : (
            <>
              <form
                className="flex gap-1.5"
                onSubmit={(event) => {
                  event.preventDefault()
                  void run(async () => {
                    const list = await store.createList(newName.trim() || 'New list', {
                      itemIds: [...selected],
                    })
                    setNewName('')
                    setOpenListId(list.id)
                  })
                }}
              >
                <input
                  className={cn(FORM_INPUT_CLASS, 'py-1 text-xs')}
                  placeholder="New list name"
                  aria-label="New list name"
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                />
                <Button size="xs" type="submit" variant="outline">
                  <ListPlus /> New list
                </Button>
              </form>
              {lists.length ? (
                <ul className="space-y-1.5">
                  {lists
                    .slice()
                    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
                    .map((list) => {
                      const count = listItems(list, records.items).length
                      return (
                        <li key={list.id}>
                          <button
                            type="button"
                            className="w-full rounded-md border border-border px-2 py-1.5 text-left hover:bg-accent"
                            onClick={() => setOpenListId(list.id)}
                            data-testid="library-list"
                          >
                            <div className="truncate text-xs font-medium">{list.name}</div>
                            <div className="text-2xs text-muted-foreground">
                              {count} {count === 1 ? 'item' : 'items'}
                              {list.folderId && folderNames.get(list.folderId)
                                ? ` · ${folderNames.get(list.folderId)}`
                                : ''}
                              {list.shareId ? ' · shared' : ''}
                            </div>
                          </button>
                        </li>
                      )
                    })}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No lists yet. A list keeps items in your order and can be shared.
                </p>
              )}
            </>
          )}
        </div>
      )}

      {!trailTools && imports}
    </div>
  )
}
