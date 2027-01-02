import { useRef, useState } from 'react'

/** How one kind of local JSON file is read. `code` is the layer's own bundle, loaded when a file is first asked for. */
export interface FileKind<T, C> {
  maxBytes: (code: C) => number
  tooBig: string
  badJson: string
  unreadable: string
  code: () => Promise<C>
  parse: (code: C, raw: unknown) => T
  example: (code: C) => T
}
export interface OpenFile<T, C> {
  data: T
  code: C
  /** False for the built-in example. */
  local: boolean
}

/**
 * A file opened in this tab. It is never uploaded, and a file that cannot be read leaves the last one open.
 * `from` names the row that asked, for a file that feeds more than one layer.
 */
export function useLayerFile<T, C>(kind: FileKind<T, C>, opened: (file: OpenFile<T, C>, from?: string) => void) {
  const [file, setFile] = useState<OpenFile<T, C> | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const latest = useRef(0)
  async function read(local: boolean, data: (code: C) => T | Promise<T>, from?: string) {
    const id = ++latest.current
    setBusy(true)
    setError('')
    try {
      const code = await kind.code().catch(() => {
        throw Error('This layer could not be loaded. Check the connection and try again.')
      })
      const next = { data: await data(code), code, local }
      if (id !== latest.current) return
      setFile(next)
      opened(next, from)
    } catch (e) {
      if (id === latest.current)
        setError(e instanceof SyntaxError ? kind.badJson : e instanceof Error ? e.message : kind.unreadable)
    } finally {
      if (id === latest.current) setBusy(false)
    }
  }
  return {
    file,
    error,
    busy,
    open: (source: Pick<File, 'size' | 'text'>, from?: string) =>
      read(
        true,
        async (code) => {
          if (source.size > kind.maxBytes(code)) throw Error(kind.tooBig)
          return kind.parse(code, JSON.parse(await source.text()))
        },
        from,
      ),
    example: (from?: string) => read(false, kind.example, from),
    close() {
      latest.current++
      setFile(null)
      setError('')
      setBusy(false)
    },
    dismiss: () => setError(''),
  }
}
