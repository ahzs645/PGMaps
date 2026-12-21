import { MAX_MINI_APP_BYTES, miniAppUrl } from './miniApp'

export const driveNotice = 'Google Drive may skip virus scans for large files. Only download ZIPs you trust.'

export function isDriveLink(url: URL) {
  return (
    url.origin === 'https://drive.google.com' ||
    (url.origin === 'https://drive.usercontent.google.com' && url.pathname === '/download')
  )
}

// Show and share the original URL. Build the download separately, carrying
// only the file ID and optional resource key, never an account or redirect.
export function miniMapLink(raw: string, allowLocalhost = false, developmentOrigin?: string) {
  const url = miniAppUrl(raw, allowLocalhost, developmentOrigin)
  const parsed = new URL(url)
  if (!isDriveLink(parsed)) return { url }
  const { pathname, searchParams } = parsed
  const file = /^\/file\/(?:u\/\d+\/)?d\/([\w-]+)(?:\/view|\/preview)?\/?$/.exec(pathname)
  const id = /^\/(open|uc|download)\/?$/.test(pathname) ? searchParams.get('id') : file?.[1]
  const key = searchParams.get('resourcekey') ?? searchParams.get('resourceKey')
  if (!id || !/^[\w-]+$/.test(id) || (key !== null && !/^[\w-]+$/.test(key)))
    throw Error('Copy the Google Drive link to an individual mini map ZIP. Folder links can’t be imported.')

  const driveDownload = 'https://drive.usercontent.google.com/download?id=' + id + '&export=download'
  return { url, driveDownload: key ? driveDownload + '&resourcekey=' + key : driveDownload }
}

// The same streaming contract for Expo and the browser (including Desktop).
// A phone writes each chunk to disk, while the browser collects a Blob.
type Download = (
  url: string,
  options: { signal: AbortSignal; redirect: 'error'; credentials: 'omit' },
) => Promise<{
  status: number
  redirected: boolean
  headers: Headers
  body: {
    getReader(): {
      read(): Promise<{ done: true } | { done: false; value: Uint8Array<ArrayBuffer> }>
      cancel(): Promise<void>
    }
  } | null
}>

// Only call after the person sees the Drive notice and chooses to download.
// Drive's preview and scan pages are HTML. Never follow a form or redirect.
export async function downloadMiniMap(
  { url, driveDownload }: ReturnType<typeof miniMapLink>,
  fetch: Download,
  signal: AbortSignal,
  limit: string,
  write: (chunk: Uint8Array<ArrayBuffer>, received: number) => void | Promise<void>,
) {
  const message = driveDownload
    ? 'Google Drive couldn’t provide the ZIP. Check that anyone with the link can download it, or save the file and choose Open ZIP.'
    : 'Could not download this map. Use a direct ZIP link that works without signing in, or choose Open ZIP.'
  const check = () => {
    if (signal.aborted) throw Error('Import cancelled.')
  }
  check()
  const response = await fetch(driveDownload ? driveDownload + '&confirm=t' : url, {
    signal,
    redirect: 'error',
    credentials: 'omit',
  }).catch(() => {
    check()
    throw Error(message)
  })
  const reader = response.body?.getReader()
  if (!reader) throw Error(message)
  try {
    if (
      response.status !== 200 ||
      response.redirected ||
      /^text\/html\b/i.test(response.headers.get('content-type') ?? '')
    )
      throw Error(message)
    if (Number(response.headers.get('content-length')) > MAX_MINI_APP_BYTES) throw Error(limit)
    let received = 0
    for (;;) {
      check()
      const chunk = await reader.read()
      check()
      if (chunk.done) break
      received += chunk.value.byteLength
      if (received > MAX_MINI_APP_BYTES) throw Error(limit)
      await write(chunk.value, received)
    }
    if (!received) throw Error(message)
  } finally {
    await reader.cancel().catch(() => {})
  }
}
