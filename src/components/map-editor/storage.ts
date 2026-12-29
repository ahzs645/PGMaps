import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { strFromU8, strToU8, zlibSync, Unzlib } from 'fflate'
import Dexie from 'dexie'
import {
  SHARE_FRAGMENT,
  tokenEnvelope,
  envelopeToken,
  shareLink,
  shareFileText,
  ShareTooLargeError,
  type ShareEnvelope,
} from '@/lib/share/envelope'
import { toBase64Url, fromBase64Url } from '@/lib/bytes'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import { downloadText } from '@/lib/download'
import { type Design, id, legacyDesign, parseDesign, sample, serializeEditorMap } from './document'

const MAX_LINK = 95000
const MAX_DATA = 32 * 1024 * 1024
const SAVE_ERROR = 'Browser storage is unavailable. Download the JSON to keep your changes.'
export function encodeDesign(doc: Design) {
  const text = JSON.stringify(doc)
  if (text.length > MAX_DATA) return null
  const data = strToU8(text)
  if (data.length > MAX_DATA) return null
  const bytes = zlibSync(data, { level: 6 })
  if ((bytes.length * 4) / 3 > MAX_LINK) return null
  return toBase64Url(bytes)
}

export function decodeDesign(code: string) {
  if (!code || code.length > MAX_LINK) throw Error('Invalid design link')
  const data = fromBase64Url(code)
  let size = 0
  const parts: Uint8Array[] = []
  const decoder = new Unzlib((chunk) => {
    size += chunk.length
    if (size > MAX_DATA) throw Error('Shared design exceeds the size limit')
    parts.push(chunk)
  })
  for (let i = 0; i < data.length; i += 4096) decoder.push(data.subarray(i, i + 4096), i + 4096 >= data.length)
  const out = new Uint8Array(size)
  let n = 0
  for (const chunk of parts) {
    out.set(chunk, n)
    n += chunk.length
  }
  return parseDesign(JSON.parse(strFromU8(out)))
}

// A local edit address also reads Design Lab snapshots saved before the common share format.
const designEnvelope = (doc: Design): ShareEnvelope<'map-design', Design> => ({ v: 1, kind: 'map-design', data: doc })
export function downloadSharedDesign(doc: Design) {
  try {
    downloadText(shareFileText(designEnvelope(doc)), 'design.pgmaps.json', 'application/json')
  } catch {
    // Large images may take a design over the shared-file cap. A native backup has no such cap.
    downloadText(JSON.stringify(serializeEditorMap(doc)), 'pgmap.json', 'application/json')
  }
}
export function designURL(doc: Design, mode: 'view' | 'edit' | 'embed' = 'view', scale = 1) {
  const u = new URL(location.href)
  u.hash = ''
  for (const key of ['design', 'draft', 'view', 'embed', 'scale', 'layout']) u.searchParams.delete(key)
  if (mode === 'edit') {
    const code = encodeDesign(doc)
    if (!code) return null
    u.hash = 'studio=' + code
    return u.href
  }
  try {
    const envelope = designEnvelope(doc)
    if (mode === 'view') return shareLink(envelope, u.origin)
    u.searchParams.set('embed', '1')
    if (scale !== 1) u.searchParams.set('scale', String(scale))
    u.hash = SHARE_FRAGMENT + envelopeToken(envelope, u.href.length)
    return u.href
  } catch (error) {
    if (error instanceof ShareTooLargeError) return null
    throw error
  }
}

type LocalSnapshot = { key: string; doc: Design; updated: number }
let db: Dexie | undefined
function snapshots() {
  if (!db) {
    db = new Dexie('PGMapsDesignLab')
    db.version(1).stores({ designs: 'key,updated' })
  }
  return db.table<LocalSnapshot, string>('designs')
}
export const recentDesigns = () => snapshots().orderBy('updated').reverse().limit(15).toArray()
type History = { doc: Design; past: Design[]; future: Design[]; group?: string; at?: number }
type Action =
  | { type: 'undo' | 'redo' }
  | { type: 'edit'; change: (d: Design) => Design; group?: string; at: number }
  | { type: 'load'; doc: Design }
export function history(state: History, a: Action): History {
  const { doc, past, future } = state
  if (a.type === 'load') return { doc: a.doc, past: [], future: [] }
  if (a.type === 'undo' && past.length)
    return { doc: past[past.length - 1], past: past.slice(0, -1), future: [doc, ...future] }
  if (a.type === 'redo' && future.length) return { doc: future[0], past: [...past, doc], future: future.slice(1) }
  if (a.type !== 'edit') return state
  const next = a.change(doc)
  if (next === doc) return state
  if (a.group === 'camera') return { ...state, doc: next }
  const merge = a.group && a.group === state.group && a.at - (state.at ?? 0) < 600
  return { doc: next, past: merge ? past : [...past.slice(-39), doc], future: [], group: a.group, at: a.at }
}
function initial() {
  const url = new URL(location.href)
  const code = url.hash.startsWith('#studio=') ? url.hash.slice(8) : null
  const legacy = url.searchParams.get('design')
  // A layout shortcut chooses the starter map only. A saved map owns its layout.
  const layout = url.searchParams.get('layout')
  try {
    if (url.hash.startsWith(SHARE_FRAGMENT)) {
      const shared = tokenEnvelope(url.hash.slice(SHARE_FRAGMENT.length))
      if (shared.kind !== 'map-design') throw Error('Expected a Design Lab map.')
      return { doc: parseDesign(shared.data), error: '', local: null }
    }
    return {
      doc:
        code !== null
          ? decodeDesign(code)
          : legacy
            ? legacyDesign(legacy)
            : sample(layout === 'cards' || layout === 'classic' ? layout : 'story'),
      error: '',
      local: !code && !legacy ? url.searchParams.get('draft') : null,
    }
  } catch {
    return {
      doc: sample(),
      error: 'This link could not be read. Showing the example. Open a saved JSON file to recover the design.',
      local: null,
    }
  }
}
export function useDocument() {
  const [start] = useState(initial)
  const [state, send] = useReducer(history, { doc: start.doc, past: [], future: [] })
  const { doc } = state
  const [key, setKey] = useState(() => start.local || id())
  const [pending, setPending] = useState(Boolean(start.local))
  const [message, notify] = useState(start.error)
  const [saved, setSaved] = useState(doc)
  const [saveFailed, setSaveFailed] = useState(false)
  const [autosave, toggleSave] = useState(() => {
    try {
      return localStorage.getItem('design.autosave') !== 'off'
    } catch {
      return true
    }
  })
  const [localOnly, setLocalOnly] = useState(!!start.local)
  const [revision, bump] = useReducer((n) => n + 1, 0)
  const [editing, setEditing] = useState(false)
  const edit = useCallback((change: (d: Design) => Design, group?: string) => {
    send({ type: 'edit', change, group, at: Date.now() })
    setEditing(true)
  }, [])
  useEffect(() => {
    if (!start.local) return
    let live = true
    snapshots()
      .get(start.local)
      .then((row) => {
        if (!row) throw Error()
        const restored = parseDesign(row.doc)
        if (live) {
          send({ type: 'load', doc: restored })
          setSaved(restored)
        }
      })
      .catch(() => {
        if (live) {
          notify('Local draft unavailable on this device. Showing the example.')
          setKey(id())
        }
      })
      .finally(() => {
        if (live) setPending(false)
      })
    return () => {
      live = false
    }
  }, [start])
  const lastRevision = useRef(0)
  useEffect(() => {
    if (!editing || pending) return
    const manual = revision !== lastRevision.current
    if (!manual && !autosave) return
    let current = true
    let started = false
    const save = async () => {
      if (started) return
      started = true
      lastRevision.current = revision
      try {
        await snapshots().put({ key, doc, updated: Date.now() })
        keepStoragePersistent()
      } catch {
        if (current) {
          setSaveFailed(true)
          notify(SAVE_ERROR)
        }
        return
      }
      if (!current) return
      setSaved(doc)
      setSaveFailed(false)
      notify((msg) => (msg === SAVE_ERROR ? '' : msg))
      // A failed address update must not prevent recovery through Recent designs.
      try {
        const url = designURL(doc, 'edit')
        const local = new URL(location.href)
        local.hash = ''
        for (const k of ['design', 'view', 'embed', 'scale', 'layout']) local.searchParams.delete(k)
        local.searchParams.set('draft', key)
        window.history.replaceState(window.history.state, '', url ?? local.href)
        setLocalOnly(!url)
        if (manual)
          notify(url ? 'Design saved in this browser.' : 'Saved on this device. Use JSON to transfer large designs.')
      } catch {
        setLocalOnly(true)
        notify('Saved locally. The address could not be updated. Use Files → Recent designs to reopen this map.')
      }
    }
    const t = setTimeout(save, manual ? 0 : 120)
    const flush = () => {
      clearTimeout(t)
      save()
    }
    window.addEventListener('pagehide', flush)
    return () => {
      clearTimeout(t)
      current = false
      window.removeEventListener('pagehide', flush)
    }
  }, [autosave, doc, editing, key, pending, revision])
  useEffect(() => {
    if (saved === doc) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [doc, saved])
  return {
    doc,
    edit,
    notify,
    message,
    saved,
    saveFailed,
    pending,
    localOnly,
    autosave,
    setAutosave: (v: boolean) => {
      toggleSave(v)
      try {
        localStorage.setItem('design.autosave', v ? 'on' : 'off')
      } catch {
        notify('Preferences unavailable in this browser.')
      }
    },
    undo: () => send({ type: 'undo' }),
    redo: () => send({ type: 'redo' }),
    canUndo: !!state.past.length,
    canRedo: !!state.future.length,
    save: () => {
      setEditing(true)
      bump()
    },
    open: (next: Design) => {
      setKey(id())
      edit(() => next)
      notify('Opened a new copy. Undo returns to the previous design.')
    },
    download: () => downloadText(JSON.stringify(serializeEditorMap(doc), null, 2), 'pgmap.json', 'application/json'),
  }
}
