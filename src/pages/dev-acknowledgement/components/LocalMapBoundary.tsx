import { Component, type ReactNode } from 'react'
import { EmptyHint } from '@/components/ui/result-list'

/** A browser without WebGL loses the map, not the page. */
export class LocalMapBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <EmptyHint className="m-3">
        The map needs WebGL, which this browser has turned off. Address search and every source still work.
      </EmptyHint>
    )
  }
}
