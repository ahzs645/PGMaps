import { strFromU8, unzipSync } from 'fflate'
import { fromByteArray, toByteArray } from 'base64-js'
import { runIndoorWorker } from '@pgmaps/geo-toolkit/indoor'
import type { Campus } from '@/pages/dev-indoor-maps/campus'
import { readGraph } from '@/pages/dev-indoor-maps/routeGraph'
import type { RouteWorker } from '@/pages/dev-indoor-maps/ruledRoute'

// The public module resolves two workers and six drawings against import.meta.url.
// Give each an absolute URL owned by this document, including on a file: origin.
export function visitorModule(bytes: Uint8Array, makeUrl: (bytes: Uint8Array, mime: string) => string, protocol = '') {
  const files = unzipSync(bytes)
  let source = strFromU8(files['campus.js'])
  const drawings: Record<string, Uint8Array> = {}
  let routeWorker: string | undefined
  let routeText = ''
  const required = new Set(['scene', 'route', 'campus', 'B', '1', '2', '3', '4'])
  for (const [name, data] of Object.entries(files)) {
    if (name === 'campus.js' || name === 'NOTICE.txt') continue
    const match = /^assets\/(?:(scene|route)\.worker-[\w-]+\.js|(campus|[1-4B])-[\w-]+\.bin)$/.exec(name)
    if (!match || !required.delete(match[1] || match[2]) || !data.length || !source.includes(name))
      throw Error('Unexpected campus asset.')
    // On a file origin the scene worker's same-origin fetch cannot read a
    // drawing blob created by the page. Keep both workers as module URLs.
    const asset = name.endsWith('.js')
      ? makeUrl(data, 'text/javascript')
      : protocol === 'file:'
        ? 'data:application/octet-stream;base64,' + fromByteArray(data)
        : makeUrl(data, 'application/octet-stream')
    if (match[2]) drawings[match[2]] = data
    if (match[1] === 'route') {
      routeWorker = asset
      routeText = strFromU8(data)
    }
    source = source.replaceAll(name, asset)
  }
  if (required.size || !files['NOTICE.txt']?.length) throw Error('Missing campus asset.')
  return { source, drawings, routeWorker, routeText, notices: strFromU8(files['NOTICE.txt']) }
}

export async function openVisitor(data: string, signal: AbortSignal) {
  const urls: string[] = []
  function url(part: BlobPart, type: string) {
    const href = URL.createObjectURL(new Blob([part], { type }))
    urls.push(href)
    return href
  }
  signal.throwIfAborted()
  const script = document.createElement('script')
  signal.addEventListener(
    'abort',
    () => {
      script.remove()
      for (const href of urls) URL.revokeObjectURL(href)
    },
    { once: true },
  )
  const { source, notices, drawings, routeWorker, routeText } = visitorModule(
    toByteArray(data),
    (bytes, type) => url(new Uint8Array(bytes), type),
    location.protocol,
  )
  // A script module preserves the visitor's import.meta.url and worker semantics.
  // Metro would try to resolve a dynamic import at build time.
  const target = script as HTMLScriptElement & { campus?: Campus }
  script.type = 'module'
  script.id = 'unbc-visitor'
  script.src = url(
    'import * as visitor from ' +
      JSON.stringify(url(source, 'text/javascript')) +
      ';document.getElementById("unbc-visitor").campus=visitor.campus',
    'text/javascript',
  )
  await new Promise<void>((resolve, reject) => {
    script.onload = () => resolve()
    script.onerror = () => reject(Error('Unable to open the campus viewer.'))
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    document.head.append(script)
  })
  const campus = target.campus
  if (campus?.version !== 2 || campus.manifest.id !== 'unbc') throw Error('Unsupported campus viewer.')
  return { campus, notices, drawings, worker: routeWorker ? packagedWorker(routeWorker, routeText) : undefined }
}

/** The package's own route worker, which the web page also asks through a copy that has the campus rules in it. */
function packagedWorker(url: string, text: string): RouteWorker {
  return {
    url,
    text,
    graph: readGraph(text),
    async run(copy, input, signal) {
      const script = URL.createObjectURL(new Blob([copy], { type: 'text/javascript' }))
      try {
        return await runIndoorWorker(() => new Worker(script, { type: 'module' }), input, signal)
      } finally {
        URL.revokeObjectURL(script)
      }
    },
  }
}
