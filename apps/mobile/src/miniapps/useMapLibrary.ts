import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Alert } from 'react-native'
import { haptic } from '../components/haptics'
import { useLiveAction } from '../components/useLiveAction'
import type { Workspace } from '../maps/useMapWorkspace'
import type { useInbox } from '../navigation/useInbox'
import { isIndoorDefault, miniDefault, type DefaultMap } from '../indoor/catalogue'
import type { useAppStore } from '../storage/useAppStore'
import type { Received } from '../library/receive'
import { removeMiniApp, savedMiniApps, type LibraryItem, type SavedMiniApp } from './files'

/** `file`: a ZIP sent from a computer, imported as soon as the sheet opens; `discard` frees it. */
export type MiniMapRequest = { url?: string; packageId?: string; file?: Received }
export type MapLibrary = {
  maps: SavedMiniApp[]
  current?: SavedMiniApp
  open(map: SavedMiniApp): void
  confirmRemove(entry: LibraryItem): void
  home?: DefaultMap
  makeDefault(map: DefaultMap): void
  show(request: MiniMapRequest): void
}

export function useMapLibrary(
  { state, update, setNotice }: ReturnType<typeof useAppStore>,
  workspace: Workspace,
  inbox: ReturnType<typeof useInbox>,
  show: MapLibrary['show'],
  browsing: boolean,
) {
  const [rows, setRows] = useState<LibraryItem[]>()
  const [failed, setFailed] = useState(false)
  const started = useRef(false)
  const home = state?.defaultMap
  const defaultKey = miniDefault(home)
  const maps = useMemo(() => (rows ?? []).filter((row): row is SavedMiniApp => 'manifest' in row), [rows])
  useEffect(() => {
    let active = true
    void savedMiniApps().then(
      (list) => {
        if (active) setRows(list)
      },
      () => {
        if (!active) return
        setRows([])
        setFailed(true)
        setNotice('Could not read saved mini maps. Reopen Field to try again.')
      },
    )
    return () => {
      active = false
    }
  }, [setNotice])

  const makeDefault = useLiveAction((map: DefaultMap) => {
    void update((s) => ({ ...s, defaultMap: map })).then(haptic.done, () => {
      Alert.alert('Could not save the default map', 'Try again after reopening Field.')
    })
  })
  const removeCopy = useLiveAction((key: string) => {
    try {
      removeMiniApp(key)
    } catch (error) {
      Alert.alert('Cannot remove mini map', String(error))
      return
    }
    if (workspace.miniMap?.key === key) workspace.closeMiniMap()
    if (defaultKey === key) makeDefault('explorer')
    setRows((previous) => previous?.filter((item) => item.key !== key))
  })
  const confirmRemove = useLiveAction((entry: LibraryItem) => {
    const title = 'issue' in entry ? 'the incomplete map' : entry.manifest.title
    const reset = defaultKey === entry.key ? ' Explorer will become your default map.' : ''
    haptic.warn()
    Alert.alert('Remove mini map?', 'Remove this copy of ' + title + ' from this device?' + reset, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removeCopy(entry.key) },
    ])
  })
  const launch = useEffectEvent(() => {
    if (!home || browsing || workspace.panel || inbox.pending) return
    if (typeof home === 'string') return void workspace.open(home)
    if (isIndoorDefault(home)) return workspace.openIndoor()
    if ('ski' in home) return workspace.openSki(home.ski)
    const direct = maps.find((map) => map.key === home.mini)
    if (direct) return workspace.openMiniMap(direct)
    if (!failed) makeDefault('explorer')
    void workspace.open('explorer')
  })
  // Resolve the initial link before choosing a map. Later preference edits only affect the next launch.
  useEffect(() => {
    if (started.current || !state || inbox.launch === 'pending' || (defaultKey && !rows)) return
    started.current = true
    if (inbox.launch === 'home') launch()
  }, [state, inbox.launch, defaultKey, rows])

  const current = workspace.visibleMiniMap
  const open = useLiveAction(workspace.openMiniMap)
  const catalogue: MapLibrary = useMemo(
    () => ({ maps, home, makeDefault, show, open, current, confirmRemove }),
    [maps, home, makeDefault, show, open, current, confirmRemove],
  )
  return {
    catalogue,
    rows,
    setRows,
    defaultKey,
    chooseDefault: (key?: string) => makeDefault(key ? { mini: key } : 'explorer'),
  }
}
