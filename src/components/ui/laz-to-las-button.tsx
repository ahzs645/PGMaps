/**
 * "Save as LAS…" for a LAZ file the person has picked: the save dialog opens in the click, then the
 * points are decoded chunk by chunk in workers and written in order (`src/lib/lidar/lazToLasRun.ts`),
 * with progress and Cancel. Where the browser has a save dialog (Chrome, Edge) the file goes straight
 * to disk at any size; elsewhere it is held and downloaded, up to `STREAM_MEMORY_LIMIT_BYTES`.
 */
import { useEffect, useRef, useState } from 'react'
import { FileOutput } from 'lucide-react'
import { Button, type ButtonProps } from '@/components/ui/button'
import { DEFAULT_LOCALE, formatBytes } from '@/lib/format'
import { TextButton } from '@/components/ui/text-button'
import { convertLazToLas } from '@/lib/lidar/lazToLasRun'
import { cn } from '@/lib/utils'

type State =
  | { status: 'idle' }
  | { status: 'running'; read: number; total: number }
  | { status: 'done'; fileName: string; points: number; bytes: number; downloaded: boolean }
  | { status: 'failed'; message: string }

export function LazToLasButton({
  file,
  className,
  size = 'xs',
  variant = 'outline',
}: { file: File; className?: string } & Pick<ButtonProps, 'size' | 'variant'>) {
  const [state, setState] = useState<State>({ status: 'idle' })
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const start = () => {
    const controller = new AbortController()
    abort.current = controller
    // No await before the run: it opens the save dialog first thing, inside the click's activation.
    const run = convertLazToLas(file, {
      signal: controller.signal,
      onProgress: ({ read, total }) => setState({ status: 'running', read, total }),
    })
    setState({ status: 'running', read: 0, total: 0 })
    run.then(
      (result) =>
        setState(
          result
            ? {
                status: 'done',
                fileName: result.fileName,
                points: result.points,
                bytes: result.bytes,
                downloaded: result.kind === 'memory',
              }
            : { status: 'idle' },
        ),
      (error) =>
        setState(
          (error as { name?: string })?.name === 'AbortError'
            ? { status: 'idle' }
            : {
                status: 'failed',
                message: error instanceof Error ? error.message : 'The file could not be converted.',
              },
        ),
    )
  }
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-x-2 gap-y-1', className)} role="status">
      {state.status === 'running' ? (
        <>
          <span className="text-2xs tabular-nums text-muted-foreground">
            {state.total ? `Writing LAS… ${Math.floor((100 * state.read) / state.total)}%` : 'Writing LAS…'}
          </span>
          <TextButton onClick={() => abort.current?.abort()}>Cancel</TextButton>
        </>
      ) : (
        <Button size={size} variant={variant} onClick={start} aria-label={`Save ${file.name} as LAS`}>
          <FileOutput aria-hidden="true" />
          Save as LAS…
        </Button>
      )}
      {state.status === 'done' && (
        <span className="text-2xs text-muted-foreground">
          {state.downloaded ? 'Downloaded' : 'Saved'} {state.fileName}: {state.points.toLocaleString(DEFAULT_LOCALE)}{' '}
          points, {formatBytes(state.bytes)}.
        </span>
      )}
      {state.status === 'failed' && <span className="text-2xs text-destructive">{state.message}</span>}
    </span>
  )
}
