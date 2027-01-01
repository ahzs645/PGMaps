import { useEffect, useRef, useState } from 'react'
import { useWebMCPTools, requiredString } from '@/lib/webmcp'
import { downloadFigure, FORMATS, type ExportFormat } from './download'
import { report, type Figure, type FigureRequest } from './figure'

interface Outcome {
  figure?: Figure
  error?: string
}

/** Results are tied to the exact request. A stale preview is never downloadable. */
export function useFigure(request: FigureRequest | undefined) {
  const [response, setResponse] = useState<Outcome & { request: FigureRequest }>()
  const [busy, setBusy] = useState(false)
  const saving = useRef<AbortController | null>(null)
  useEffect(() => {
    if (!request) return
    let worker: Worker | undefined
    const timer = window.setTimeout(() => {
      try {
        worker = new Worker(new URL('./figure.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = ({ data }: MessageEvent<Outcome>) => {
          setResponse({ ...data, request })
          worker?.terminate()
        }
        worker.onerror = () => {
          setResponse({ request, error: 'Unable to render this map. Try a smaller layer.' })
          worker?.terminate()
        }
        worker.postMessage(request)
      } catch {
        setResponse({ request, error: 'The browser could not start the map renderer.' })
        worker?.terminate()
      }
    }, 140)
    return () => {
      saving.current?.abort()
      window.clearTimeout(timer)
      worker?.terminate()
    }
  }, [request])

  const { figure, error }: Outcome = !request
    ? { error: 'This layer is no longer available.' }
    : response?.request === request
      ? response
      : {}
  async function save(format: ExportFormat, signal?: AbortSignal) {
    if (!figure || saving.current) throw Error(error || 'Wait for the current preview to finish.')
    if (signal?.aborted) throw Error('Export cancelled.')
    const job = new AbortController()
    const cancel = () => job.abort()
    signal?.addEventListener('abort', cancel, { once: true })
    saving.current = job
    setBusy(true)
    try {
      return await downloadFigure(figure, format, job.signal)
    } finally {
      signal?.removeEventListener('abort', cancel)
      saving.current = null
      setBusy(false)
    }
  }
  useWebMCPTools([
    {
      name: 'read_publication_preview',
      title: 'Check the publication map',
      description:
        'Read preview status, coordinate bounds, print size, analysis parameters, class counts and warnings. Visually check the figure before export.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, untrustedContentHint: true, consequentialHint: false },
      execute: () =>
        figure ? { status: 'ready', ...report(figure) } : error ? { status: 'error', error } : { status: 'rendering' },
    },
    {
      name: 'export_publication_map',
      title: 'Download the publication map',
      description:
        'Download the current preview. QGZ and ZIP include the full filtered features and attributes. Only export data when requested. PDF and SVG retain vector paths and text. Choose pdf-raster to flatten the page.',
      inputSchema: {
        type: 'object',
        properties: { format: { type: 'string', enum: Object.keys(FORMATS) } },
        required: ['format'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, untrustedContentHint: true, consequentialHint: true },
      execute(input, { signal }) {
        const format = requiredString(input, 'format')
        if (!Object.prototype.hasOwnProperty.call(FORMATS, format)) throw Error('Choose a supported export format.')
        return save(format as ExportFormat, signal)
      },
    },
  ])
  return { figure, error, busy, save }
}
