import { Component } from 'react'
import type { ReactNode, ErrorInfo } from 'react'
import { chunkFailureMessage, isChunkLoadError, type ChunkFailureOutcome } from '@/lib/offline/chunkReload'
import { recoverFromChunkError } from '@/lib/offline/chunkReloadBrowser'

interface Props {
  children: ReactNode
  fallback?: ReactNode
}

interface State {
  hasError: boolean
  /** Set when the error was a built file that did not load (`chunkReload.ts`). */
  chunk: ChunkFailureOutcome['kind'] | 'reloading' | null
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, chunk: null }

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { hasError: true, chunk: isChunkLoadError(error) ? 'reloading' : null }
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    // Other errors appear in browser devtools automatically. A file that did not load cannot be
    // tried again in this document (the browser keeps the failed import), so "Try again" would fail
    // the same way: reload once instead, or say why not.
    if (!isChunkLoadError(error)) return
    void recoverFromChunkError().then((outcome) => {
      this.setState({ chunk: outcome.kind === 'reload' ? 'reloading' : outcome.kind })
    })
  }

  render() {
    if (this.state.hasError) {
      const { chunk } = this.state
      if (chunk !== null) {
        const message = chunkFailureMessage(chunk)
        return (
          <div className="flex flex-col items-center justify-center h-screen gap-4 p-8 text-center">
            <h1 className="text-2xl font-bold">{message.title}</h1>
            <p className="max-w-prose text-muted-foreground">{message.body}</p>
            {chunk !== 'reloading' && (
              <button
                className="px-4 py-2 rounded-md bg-primary text-primary-foreground hover:bg-primary/90"
                onClick={() => window.location.reload()}
              >
                Reload page
              </button>
            )}
          </div>
        )
      }
      return (
        this.props.fallback ?? (
          <div className="flex flex-col items-center justify-center h-screen gap-4 p-8 text-center">
            <h1 className="text-2xl font-bold">Something went wrong</h1>
            <p className="text-muted-foreground">An unexpected error occurred while loading this page.</p>
            <button
              className="px-4 py-2 rounded-md bg-primary text-primary-foreground hover:bg-primary/90"
              onClick={() => this.setState({ hasError: false, chunk: null })}
            >
              Try again
            </button>
          </div>
        )
      )
    }
    return this.props.children
  }
}
