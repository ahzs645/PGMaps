import { Component, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'

interface Props {
  children: ReactNode
  /** Told when the map fails and when Retry mounts it again, so map-only commands can say why they are off. */
  onAvailableChange?: (available: boolean) => void
  /** What still works without the map (a registry command's button), shown under the message. */
  actions?: ReactNode
}

interface State {
  error: Error | null
}

/** A map startup failure must leave the road's other views and controls available. */
export class PlanViewBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error('The plan map could not start.') }
  }

  // A closed plan pane holds no failed map: opening it again tries a new one.
  componentWillUnmount() {
    if (this.state.error) this.props.onAvailableChange?.(true)
  }

  componentDidCatch() {
    this.props.onAvailableChange?.(false)
  }

  private retry = () => {
    this.setState({ error: null })
    this.props.onAvailableChange?.(true)
  }

  render() {
    const error = this.state.error
    if (!error) return this.props.children
    const reason = /webgl|gpuinitialization/i.test(`${error.name} ${error.message}`)
      ? 'WebGL 2 graphics are unavailable in this browser, so the plan map cannot start.'
      : 'The plan map could not start.'
    return (
      <div
        role="alert"
        data-testid="road-plan-unavailable"
        className="flex h-full min-h-0 flex-col items-center justify-center gap-3 overflow-auto p-6 text-center"
      >
        <h3 className="text-sm font-semibold">Plan map unavailable</h3>
        <p className="max-w-md text-sm text-muted-foreground">{reason}</p>
        <p className="max-w-md text-xs text-muted-foreground">
          You can continue using the profile, section, data and design controls.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button size="sm" variant="outline" onClick={this.retry}>
            Retry map
          </Button>
          {this.props.actions}
        </div>
      </div>
    )
  }
}
